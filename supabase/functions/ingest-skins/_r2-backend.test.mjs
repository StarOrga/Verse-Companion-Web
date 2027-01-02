// node --test supabase/functions/ingest-skins/_r2-backend.test.mjs
// Which bucket the functions talk to, and that B2's few daily calls are booked, shared and saved.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { describe, it } from 'node:test';

register(
  'data:text/javascript,' +
    encodeURIComponent(`export async function resolve(s, c, n) {
      if (s.startsWith('https://esm.sh/aws4fetch')) return { url: 'data:text/javascript,export class AwsClient { constructor(o) { this.o = o } async sign(url, init) { return { url, init } } }', shortCircuit: true };
      return n(s, c);
    }`),
);
const r2 = await import('./_r2.ts');
const { DAILY_SHARE, StorageShareError, storageBook } = await import('./_storage-book.ts');
const { checkStorage } = await import('../_shared/storage-check.ts');

const R2_ENV = { R2_ACCOUNT_ID: 'acc', R2_ACCESS_KEY_ID: 'i', R2_SECRET_ACCESS_KEY: 's' };
const B2_ENV = { B2_S3_ENDPOINT: 'https://s3.eu-central-003.backblazeb2.com', B2_BUCKET: 'b2', B2_KEY_ID: 'i', B2_APPLICATION_KEY: 's' };
const from = (env) => r2.r2FromEnv((k) => env[k]);
const KEY = `ship-skins/_parts/${'a'.repeat(64)}.glb`;

/** Books in memory and a bucket that counts what it is asked. */
function b2({ stored = {}, bucket = {}, b = 99, total = { bytes: 5, at: Date.now() } } = {}) {
  const books = new Map(Object.entries(stored));
  const asked = [];
  let left = b;
  const cfg = {
    origin: 'https://s3.test', accountId: '', bucket: 'b', quotaBytes: 100, analyticsToken: '',
    book: {
      spend: async (kind, n = 1, leave = 0) => {
        asked.push(`spend ${kind}`);
        if (kind === 'b' && left - n < leave) throw new StorageShareError('uploads', 'b');
        left -= n;
      },
      sizes: async (keys) => new Map(keys.filter((k) => books.has(k)).map((k) => [k, books.get(k)])),
      under: async (p) => new Map([...books].filter(([k]) => k.startsWith(p))),
      record: async (m) => { for (const [k, v] of m) books.set(k, v); },
      forget: async (keys) => { for (const k of keys) books.delete(k); },
      total: async () => total,
    },
    client: {
      fetch: async (url, init = {}) => {
        asked.push(init.method ?? 'GET');
        if (init.method === 'DELETE') return new Response(null, { status: 204 });
        const key = String(url).split('/b/')[1];
        return key in bucket ? new Response(null, { status: 200, headers: { 'content-length': String(bucket[key]) } }) : new Response(null, { status: 404 });
      },
    },
  };
  return { cfg, books, asked };
}

describe('r2FromEnv', () => {
  it('uses B2 as soon as all its values are set, R2 otherwise, nothing without either', () => {
    assert.equal(from({ ...R2_ENV, ...B2_ENV }).origin, 'https://s3.eu-central-003.backblazeb2.com');
    const { client } = from({ ...R2_ENV, ...B2_ENV });
    // Node gets the stub above, Deno the real AwsClient.
    assert.equal((client.o ?? client).region, 'eu-central-003');
    assert.equal(from({ ...R2_ENV, ...B2_ENV, B2_KEY_ID: ' ' }).origin, 'https://acc.r2.cloudflarestorage.com');
    assert.equal(from({ ...R2_ENV, ...B2_ENV, B2_S3_ENDPOINT: 'https://evil.example' }).book, null);
    assert.equal(from({}), null);
  });
  it('signs the length only for B2, where a cut-off upload must not go through', async () => {
    const seen = [];
    const cfg = (book) => ({ ...from(R2_ENV), book, client: { sign: async (url, init) => { seen.push(init.headers); return { url }; } } });
    await r2.presignPut(cfg({}), KEY, 7);
    await r2.presignPut(cfg({}), KEY);
    await r2.presignPut(cfg(null), KEY, 7);
    assert.deepEqual(seen, [{ 'content-length': '7' }, undefined, undefined]);
  });
});

describe('B2: sizes from the books', () => {
  it('answers "is it there" without a call to the bucket', async () => {
    const { cfg, asked } = b2({ stored: { [KEY]: 7 } });
    assert.deepEqual([...await r2.sizesOf(cfg, [KEY, 'ship-skins/x'])], [[KEY, 7]]);
    assert.deepEqual(await r2.listObjects(cfg, 'ship-skins/_parts/'), [{ key: KEY, size: 7 }]);
    assert.deepEqual(asked, []);
  });
  it('asks once for a new object of unknown size at commit and writes it down', async () => {
    const { cfg, books, asked } = b2({ bucket: { [KEY]: 9 } });
    assert.equal((await r2.settledSizes(cfg, [{ key: KEY, expected: null }])).get(KEY), 9);
    assert.deepEqual(asked, ['spend b', 'HEAD']);
    assert.equal(books.get(KEY), 9);
    await r2.settledSizes(cfg, [{ key: KEY, expected: null }]);
    assert.equal(asked.length, 2);
  });
  it('an object that never arrived stays missing', async () => {
    const { cfg, books } = b2();
    assert.equal((await r2.settledSizes(cfg, [{ key: KEY, expected: null }])).has(KEY), false);
    assert.equal(books.size, 0);
  });
  it('a part that never arrived is noticed while the share lasts', async () => {
    const { cfg } = b2({ b: 400 });
    assert.equal((await r2.settledSizes(cfg, [{ key: KEY, expected: 9 }])).has(KEY), false);
  });
  it('later the signed size counts, and the last calls are kept for objects of unknown size', async () => {
    const { cfg, asked } = b2({ b: 200, bucket: { 'ship-skins/_hulls/h.glb': 5 } });
    assert.equal((await r2.settledSizes(cfg, [{ key: KEY, expected: 9 }])).get(KEY), 9);
    assert.ok(!asked.includes('HEAD'));
    assert.equal((await r2.settledSizes(cfg, [{ key: 'ship-skins/_hulls/h.glb', expected: null }])).get('ship-skins/_hulls/h.glb'), 5);
  });
  it('without a share left an unknown size is refused', async () => {
    const { cfg, asked } = b2({ b: 0 });
    assert.equal((await r2.settledSizes(cfg, [{ key: KEY, expected: 9 }])).get(KEY), 9);
    await assert.rejects(r2.settledSizes(cfg, [{ key: 'ship-skins/_hulls/h.glb', expected: null }]), StorageShareError);
    assert.ok(!asked.includes('HEAD'));
  });
  it('bytes that came with the request are written and booked without a read', async () => {
    const { cfg, books, asked } = b2();
    await r2.putBooked(cfg, KEY, new Uint8Array(4), 'application/json').catch(() => {});
    assert.deepEqual([asked, books.get(KEY)], [['PUT'], undefined]); // the fake answers 404: not booked
    cfg.client.fetch = async () => new Response(null, { status: 200 });
    await r2.putBooked(cfg, KEY, new Uint8Array(4), 'application/json');
    assert.equal(books.get(KEY), 4);
  });
  it('a delete leaves the books too', async () => {
    const { cfg, books } = b2({ stored: { [KEY]: 7 } });
    await r2.deleteObject(cfg, KEY);
    assert.equal(books.size, 0);
  });
  it('books a read before it is sent', async () => {
    const { cfg, asked } = b2({ b: 0, bucket: { x: 1 } });
    await assert.rejects(r2.getObject(cfg, 'x', 10), StorageShareError);
    assert.deepEqual(asked, ['spend b']);
  });
});

describe('putObject with B2', () => {
  const put = async (statuses) => {
    const { cfg } = b2();
    let n = 0;
    cfg.client.fetch = async () => new Response(null, { status: statuses[Math.min(n++, statuses.length - 1)] });
    const ok = await r2.putObject(cfg, 'x', '{}', 'application/json').then(() => true, () => false);
    return [ok, n];
  };
  it('repeats an outage, not a refusal', async () => {
    assert.deepEqual(await put([503, 500, 200]), [true, 3]);
    assert.deepEqual(await put([403]), [false, 1]);
  });
});

describe('writeRefusal with B2', () => {
  const code = async (total) => (await r2.writeRefusal(b2({ total }).cfg))?.code ?? null;
  it('goes by the last listing and fails closed without one', async () => {
    assert.equal(await code({ bytes: 99, at: Date.now() }), null);
    assert.equal(await code({ bytes: 100, at: Date.now() }), 'storage_quota_exceeded');
    assert.equal(await code({ bytes: 5, at: Date.now() - 8 * 86_400_000 }), 'r2_usage_unknown');
    assert.equal(await code(null), 'r2_usage_unknown');
  });
});

describe('daily shares', () => {
  it('leave the website 1 000 of the 2 500 reads', () => {
    const sum = (kind) => Object.entries(DAILY_SHARE).reduce((n, [who, s]) => n + (who === 'translate-mb' ? 0 : s[kind]), 0);
    assert.ok(sum('b') <= 1500);
    assert.ok(sum('c') <= 2000);
  });
  it('a refused booking is an error, not a call', async () => {
    const sent = [];
    const book = storageBook('https://db', 'key', 'reads', async (url, init) => { sent.push([url, JSON.parse(init.body)]); return new Response('false'); });
    await assert.rejects(book.spend('b'), StorageShareError);
    assert.deepEqual(sent, [['https://db/rest/v1/rpc/storage_spend', { p_who: 'reads', p_kind: 'b', p_n: 1, p_limit: DAILY_SHARE.reads.b }]]);
  });
});

describe('checkStorage', () => {
  const page = (objects) => new Response(`<R><IsTruncated>false</IsTruncated>${objects.map(([k, s]) => `<Contents><Key>${k}</Key><Size>${s}</Size></Contents>`).join('')}</R>`);
  const run = async (objects) => {
    const { cfg } = b2();
    const deleted = [];
    cfg.client.fetch = async (url, init = {}) => (init.method === 'DELETE' ? (deleted.push(String(url).split('/b/')[1]), new Response(null, { status: 204 })) : page(objects));
    let args;
    const done = await checkStorage(cfg, async (a) => { args = a; return { gone: 1, added_or_fixed: 2 }; }, new Date('2026-12-31T00:00:00Z'));
    return { done, args, deleted };
  };
  it('books ship-skins, measures everything and drops expired logs', async () => {
    const old = `diag/2026-11-01/${'a'.repeat(32)}.log`;
    const { done, args, deleted } = await run([[KEY, 7], ['codex-lists/x', 5], [old, 1]]);
    assert.deepEqual(args, { p_objects: { [KEY]: 7 }, p_bytes: 13, p_count: 3, p_started: '2026-12-31T00:00:00.000Z' });
    assert.deepEqual(deleted, [old]);
    assert.deepEqual(done, { bytes: 13, objects: 3, gone: 1, added_or_fixed: 2, purged: 1 });
  });
  it('never empties the books on an empty answer', async () => {
    await assert.rejects(run([]), /empty/);
  });
});
