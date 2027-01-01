// node --test supabase/functions/translate-orchestrator/_pack_store.test.mjs
// The translator's files with few calls: what is packed, when a packed copy counts, and that a run that dies loses nothing.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { groupOf, packStore } from './_pack_store.ts';

const B = '11111111-2222-4333-8444-555555555555';
const shard = (n, lang = 'en') => `codex-locale/${B}/${lang}/g1abcd/ui-${n}.json`;
const INDEX = `codex-locale/${B}/en/index.json`;
const tm = (hh) => `translation-tm/de/${hh}.json`;
const work = (n) => `translation-work/job1/rows-${n}.json`;

/** A bucket that lists MD5s like B2 and counts what it is asked. */
function bucket(files = {}, now = () => new Date('2026-12-31T12:00:00Z')) {
  const m = new Map(Object.entries(files).map(([k, v]) => [k, { body: Buffer.from(JSON.stringify(v)), at: now() }]));
  const n = { get: 0, list: 0, put: 0, del: 0 };
  return {
    m, n,
    keys: () => [...m.keys()].sort(),
    async get(k) { n.get++; return m.has(k) ? new Uint8Array(m.get(k).body) : null; },
    async put(k, body) { n.put++; m.set(k, { body: Buffer.from(body), at: now() }); },
    async delete(k) { n.del++; m.delete(k); },
    async list(p) {
      n.list++;
      return [...m].filter(([k]) => k.startsWith(p)).map(([key, o]) => ({
        key, size: o.body.length, etag: createHash('md5').update(o.body).digest('hex'), modified: o.at.toISOString(),
      }));
    },
  };
}
const reset = (b) => Object.assign(b.n, { get: 0, list: 0, put: 0, del: 0 });

describe('groupOf', () => {
  it('packs the TM by language, work by job, a table by build and language', () => {
    assert.deepEqual([tm('0a'), work(1), shard(1, 'pt-BR'), 'translation-work/learn-de/state.json', 'translation-work/cards/x.json'].map(groupOf),
      ['tm-de', 'work-job1', `table-${B}-pt-BR`, 'work-learn', 'work-learn']);
    assert.deepEqual([INDEX, 'translation-overlay/de/latest.json'].map(groupOf), [null, null]);
  });
});

describe('packStore', () => {
  it('a second run reads one pack per group instead of every file', async () => {
    const b = bucket({ [INDEX]: { i: 1 }, ...Object.fromEntries([0, 1, 2, 3].flatMap((i) => [[shard(i), { s: i }], [tm(`0${i}`), { t: i }]])) });
    const readAll = async (s) => {
      for (let round = 0; round < 3; round++) for (const i of [0, 1, 2, 3]) {
        assert.deepEqual(await s.getJson(shard(i)), { s: i });
        assert.deepEqual(await s.getJson(tm(`0${i}`)), { t: i });
        assert.deepEqual(await s.getJson(INDEX), { i: 1 });
      }
    };
    const first = packStore(b);
    await readAll(first);
    assert.deepEqual([b.n.get, b.n.list], [9, 1]);
    assert.deepEqual(await first.save(), { saved: 2, dropped: 0, failed: 0 });
    reset(b);
    const restored = [];
    const second = packStore(b, { onRestore: async (n) => { restored.push(n); } });
    await readAll(second);
    assert.deepEqual([b.n.get, b.n.list, restored.length], [3, 1, 2]);
    assert.deepEqual(await second.save(), { saved: 0, dropped: 0, failed: 0 });
  });

  it('a file that is not listed is not asked for', async () => {
    const b = bucket();
    const s = packStore(b);
    for (let i = 0; i < 5; i++) assert.equal(await s.getJson(`translation-work/learn-de/state${i}.json`), null);
    assert.deepEqual([b.n.get, b.n.list], [0, 1]);
  });

  it('a run that dies before save loses nothing: the pack is behind, the single file counts', async () => {
    const b = bucket({ [tm('00')]: { v: 'old' }, [tm('01')]: { v: 'same' } });
    const a = packStore(b);
    await a.getJson(tm('00'));
    await a.getJson(tm('01'));
    await a.save();
    const dies = packStore(b);
    await dies.putJson(tm('00'), { v: 'new' });
    await dies.putJson(work(1), { w: 1 });
    reset(b);
    const c = packStore(b);
    assert.deepEqual([await c.getJson(tm('00')), await c.getJson(tm('01')), await c.getJson(work(1))], [{ v: 'new' }, { v: 'same' }, { w: 1 }]);
    assert.equal(b.n.get, 3); // the pack, the newer TM file, the work file
  });

  it('a write is in the bucket before it counts, and a failed one is not remembered', async () => {
    const b = bucket({ [tm('00')]: { v: 1 } });
    const s = packStore(b);
    await s.getJson(tm('00'));
    const put = b.put;
    b.put = async () => { throw new Error('HTTP 503'); };
    await assert.rejects(s.putJson(tm('00'), { v: 2 }), /503/);
    assert.deepEqual(await s.getJson(tm('00')), { v: 1 });
    b.put = put;
    await s.putJson(tm('00'), { v: 2 });
    assert.deepEqual([await s.getJson(tm('00')), JSON.parse(b.m.get(tm('00')).body)], [{ v: 2 }, { v: 2 }]);
  });

  it('deleted files stay deleted, and the pack of a swept job goes', async () => {
    const b = bucket({ [work(1)]: { a: 1 }, [work(2)]: { a: 2 } });
    const s = packStore(b);
    await s.getJson(work(1));
    await s.save();
    assert.ok(b.m.has('translation-pack/work-job1.gz'));
    const t = packStore(b);
    assert.deepEqual(await t.list('translation-work/job1/'), [work(1), work(2)]);
    await t.deleteKey(work(1));
    await t.deleteKey(work(2));
    assert.equal(await t.getJson(work(1)), null);
    assert.deepEqual(await t.save(), { saved: 0, dropped: 1, failed: 0 });
    assert.deepEqual(b.keys(), []);
  });

  it('the pack of a table goes after three weeks without a reader, not before', async () => {
    let day = 1;
    const now = () => new Date(Date.UTC(2027, 0, day, 12));
    const b = bucket({ [shard(1)]: { s: 1 } }, now);
    const s = packStore(b, { now });
    await s.getJson(shard(1));
    await s.list('translation-work/');
    await s.save();
    const pack = `translation-pack/table-${B}-en.gz`;
    for (const [d, there] of [[20, true], [30, false]]) {
      day = d;
      const t = packStore(b, { now });
      await t.list('translation-work/');
      await t.save();
      assert.equal(b.m.has(pack), there, `day ${d}`);
    }
  });

  it('a pack that cannot be written costs only itself and is tried again', async () => {
    const b = bucket({ [tm('00')]: { v: 1 }, [work(1)]: { w: 1 } });
    const s = packStore(b);
    await s.getJson(tm('00'));
    await s.getJson(work(1));
    const put = b.put;
    b.put = async (k, v) => { if (k.includes('tm-de')) throw new Error('HTTP 503'); await put(k, v); };
    assert.deepEqual(await s.save(), { saved: 1, dropped: 0, failed: 1 });
    b.put = put;
    assert.deepEqual(await s.save(), { saved: 1, dropped: 0, failed: 0 });
  });

  it('a damaged pack is ignored and written again', async () => {
    const b = bucket({ [tm('00')]: { v: 1 } });
    await b.put('translation-pack/tm-de.gz', 'no gzip');
    const s = packStore(b);
    assert.deepEqual(await s.getJson(tm('00')), { v: 1 });
    assert.equal((await s.save()).saved, 1);
  });

  it('a refused restore is tried again later, never taken for an empty pack', async () => {
    const b = bucket({ [tm('00')]: { v: 1 } });
    const a = packStore(b);
    await a.getJson(tm('00'));
    await a.save();
    let refuse = true;
    const s = packStore(b, { onRestore: async () => { if (refuse) throw new Error('share'); } });
    await assert.rejects(s.getJson(tm('00')), /share/);
    refuse = false;
    assert.deepEqual(await s.getJson(tm('00')), { v: 1 });
  });
});
