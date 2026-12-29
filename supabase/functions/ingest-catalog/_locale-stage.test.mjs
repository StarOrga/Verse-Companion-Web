// node --test supabase/functions/ingest-catalog/_locale-stage.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { promoteStaged, settleStaged, stagedKey, stagedLangs, stageLocale } from './_locale-stage.ts';
import { publishLocale } from './_locale-publish.ts';
import { indexKey, shardFor, shardKey } from './_locale-shards.ts';
import { keyFor } from '../../../cloudflare/assets-worker/src/index.js';

const B = '11111111-1111-4111-8111-111111111111';
const table = (n, tag = 'v') => Object.fromEntries(Array.from({ length: n }, (_, i) => [`ui_key_${i}`, `${tag}${i}`]));

/** The staging table and the bucket, as the function sees them. */
function world() {
  const rows = new Map(); // lang -> Map(key, value)
  const objects = new Map();
  const w = { rows, objects, finalized: false, log: [], clock: 1_800_000_000_000 };
  w.send = (lang, entries) => {
    if (!rows.has(lang)) rows.set(lang, new Map());
    for (const [k, v] of Object.entries(entries)) rows.get(lang).set(k, v);
  };
  w.left = (lang) => rows.get(lang)?.size ?? 0;
  w.deps = {
    exportLang: async (_b, lang) => Object.fromEntries(rows.get(lang) ?? []),
    putJson: async (key, body) => { w.log.push(`put ${key}`); objects.set(key, body); },
    readPublic: async (key) => (keyFor(`/${key}`) === key && objects.has(key) ? JSON.parse(objects.get(key)) : null),
    readBucket: async (key) => { if (!objects.has(key)) throw new Error('404'); return JSON.parse(objects.get(key)); },
    listKeys: async (prefix) => [...objects.keys()].filter((k) => k.startsWith(prefix)).sort(),
    deleteKey: async (key) => { objects.delete(key); },
    deleteRows: async (_b, lang) => { const n = w.left(lang); w.log.push(`delete ${lang}`); rows.delete(lang); return n; },
    isStaging: async () => !w.finalized,
    now: () => w.clock++,
  };
  /** A key as a client resolves it: index, then shard. undefined = the client sees nothing. */
  w.client = async (lang, key) => {
    const index = await w.deps.readPublic(indexKey(B, lang));
    if (!index) return undefined;
    return (await w.deps.readPublic(shardKey(B, lang, index.gen, shardFor(index, key))))?.[key];
  };
  return w;
}

describe('stageLocale', () => {
  it('moves a complete language out of the table and stays invisible until promoted', async () => {
    const w = world();
    w.send('en', table(500));
    assert.deepEqual(await stageLocale(w.deps, B, 'en', 500), { staged: true, count: 500, deleted: 500 });
    assert.equal(w.left('en'), 0);
    assert.equal(await w.client('en', 'ui_key_7'), undefined);
    assert.equal(await w.deps.readPublic(stagedKey(B, 'en')), null);
    assert.equal(w.objects.has(indexKey(B, 'en')), false);

    assert.deepEqual(await promoteStaged(w.deps, B), ['en']);
    assert.equal(await w.client('en', 'ui_key_7'), 'v7');
  });

  it('deletes the rows only after the marker is written', async () => {
    const w = world();
    w.send('en', table(10));
    await stageLocale(w.deps, B, 'en', 10);
    assert.ok(w.log.indexOf(`put ${stagedKey(B, 'en')}`) < w.log.indexOf('delete en'));
    assert.ok(w.log.indexOf(`put ${stagedKey(B, 'en')}`) > 0);
  });

  it('refuses a half-transferred language and touches nothing', async () => {
    const w = world();
    w.send('de', table(40));
    assert.deepEqual(await stageLocale(w.deps, B, 'de', 100), { staged: false, reason: 'incomplete' });
    assert.equal(w.left('de'), 40);
    assert.equal(w.objects.size, 0);
  });

  it('keeps the rows and writes no marker when a shard fails to upload', async () => {
    const w = world();
    w.send('en', table(20));
    const putJson = w.deps.putJson;
    w.deps.putJson = async () => { throw new Error('R2 503'); };
    await assert.rejects(stageLocale(w.deps, B, 'en', 20), /R2 503/);
    assert.equal(w.left('en'), 20);
    assert.deepEqual(await stagedLangs(w.deps, B), []);
    w.deps.putJson = putJson;
    assert.equal((await stageLocale(w.deps, B, 'en', 20)).staged, true);
  });

  it('keeps the rows when the public Worker does not serve the shard', async () => {
    const w = world();
    w.send('en', table(20));
    w.deps.readPublic = async () => null;
    assert.deepEqual(await stageLocale(w.deps, B, 'en', 20), { staged: false, reason: 'not_verified' });
    assert.equal(w.left('en'), 20);
    assert.deepEqual(await stagedLangs(w.deps, B), []);
  });

  it('finishes a delete that was cut off, on the retry', async () => {
    const w = world();
    w.send('en', table(50));
    const deleteRows = w.deps.deleteRows;
    w.deps.deleteRows = async () => { for (let i = 0; i < 30; i++) w.rows.get('en').delete(`ui_key_${i}`); throw new Error('killed'); };
    await assert.rejects(stageLocale(w.deps, B, 'en', 50), /killed/);
    assert.equal(w.left('en'), 20);
    w.deps.deleteRows = deleteRows;
    assert.deepEqual(await stageLocale(w.deps, B, 'en', 50), { staged: true, count: 50, deleted: 20 });
    await promoteStaged(w.deps, B);
    assert.equal(await w.client('en', 'ui_key_3'), 'v3');
  });

  it('never touches a published build, also when it was published while the call ran', async () => {
    const w = world();
    w.send('en', table(5));
    w.finalized = true;
    assert.deepEqual(await stageLocale(w.deps, B, 'en', 5), { staged: false, reason: 'not_staging' });
    assert.equal(w.objects.size, 0);

    w.finalized = false;
    const readPublic = w.deps.readPublic;
    w.deps.readPublic = async (k) => { w.finalized = true; return readPublic(k); };
    assert.deepEqual(await stageLocale(w.deps, B, 'en', 5), { staged: false, reason: 'not_staging' });
    assert.equal(w.left('en'), 5);
  });
});

describe('after an interrupted upload', () => {
  it('a replayed chunk of a staged language never replaces the whole one', async () => {
    const w = world();
    w.send('en', table(500));
    await stageLocale(w.deps, B, 'en', 500);
    w.send('en', { ui_key_498: 'v498', ui_key_499: 'v499' }); // the resumed run sends its last chunk again
    await promoteStaged(w.deps, B);
    w.finalized = true;
    const r = await settleStaged(w.deps, B, 'en');
    assert.deepEqual([r.verified, r.count, r.deleted], [true, 500, 2]);
    assert.equal(w.left('en'), 0);
    assert.equal(await w.client('en', 'ui_key_7'), 'v7');
  });

  it('an upload sent again from the start replaces the staged language as a whole', async () => {
    const w = world();
    w.send('en', table(500, 'old'));
    await stageLocale(w.deps, B, 'en', 500);
    w.send('en', table(501, 'new'));
    assert.equal((await stageLocale(w.deps, B, 'en', 501)).staged, true);
    await promoteStaged(w.deps, B);
    assert.equal(await w.client('en', 'ui_key_7'), 'new7');
    assert.equal(await w.client('en', 'ui_key_500'), 'new500');
  });
});

describe('finalize', () => {
  it('fails, and publishes nothing for the language, when a staged shard is gone', async () => {
    const w = world();
    w.send('en', table(5));
    await stageLocale(w.deps, B, 'en', 5);
    w.objects.delete([...w.objects.keys()].find((k) => !k.endsWith('staged.json')));
    await assert.rejects(promoteStaged(w.deps, B), /missing/);
    assert.equal(w.objects.has(indexKey(B, 'en')), false);
  });

  it('fails when the bucket cannot be read, instead of taking the language for not staged', async () => {
    const w = world();
    w.send('en', table(5));
    await stageLocale(w.deps, B, 'en', 5);
    w.deps.readBucket = async () => { throw new Error('R2 timeout'); };
    await assert.rejects(promoteStaged(w.deps, B), /R2 timeout/);
    await assert.rejects(settleStaged(w.deps, B, 'en'), /R2 timeout/);
  });

  it('can be repeated', async () => {
    const w = world();
    w.send('en', table(5));
    await stageLocale(w.deps, B, 'en', 5);
    await promoteStaged(w.deps, B);
    const puts = w.log.length;
    assert.deepEqual(await promoteStaged(w.deps, B), ['en']);
    assert.equal(w.log.length, puts);
  });

  it('an older uploader stages nothing: the rows publish exactly as before', async () => {
    const w = world();
    w.send('en', table(30));
    assert.deepEqual(await promoteStaged(w.deps, B), []);
    assert.equal(await settleStaged(w.deps, B, 'en'), null);
    const r = await publishLocale(w.deps, B, 'en', { deleteSource: true });
    assert.deepEqual([r.verified, r.deleted], [true, 30]);
    assert.equal(await w.client('en', 'ui_key_7'), 'v7');
  });
});
