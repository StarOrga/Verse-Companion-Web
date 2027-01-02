// node --test supabase/functions/ingest-skins/_r2.test.mjs
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { register } from 'node:module';

// _r2.ts imports aws4fetch from esm.sh (Deno); stub that one specifier for Node.
register(
  'data:text/javascript,' +
    encodeURIComponent(`export async function resolve(s, c, n) {
      if (s.startsWith('https://esm.sh/aws4fetch')) return { url: 'data:text/javascript,export class AwsClient {}', shortCircuit: true };
      return n(s, c);
    }`),
);
const { BUCKET_BYTES_TTL_MS, bucketBytes, listObjects, readUsage, resetBucketBytesCache, writeRefusal } = await import('./_r2.ts');

const xml = (size) =>
  `<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>a</Key><Size>${size}</Size></Contents></ListBucketResult>`;
const make = (responses) => {
  const calls = { n: 0 };
  return {
    calls,
    cfg: {
      origin: 'https://s3.test',
      book: null,
      accountId: 'acc',
      bucket: 'b',
      quotaBytes: 1,
      analyticsToken: '',
      client: {
        fetch: async () => {
          const r = responses[Math.min(calls.n++, responses.length - 1)];
          if (r instanceof Error) throw r;
          return r.clone();
        },
      },
    },
  };
};
const ok = (size) => new Response(xml(size), { status: 200 });

describe('listObjects retry', () => {
  beforeEach(() => resetBucketBytesCache());
  it('retries a 503 once', async () => {
    const { cfg, calls } = make([new Response('', { status: 503 }), ok(5)]);
    assert.equal((await listObjects(cfg, 'p')).length, 1);
    assert.equal(calls.n, 2);
  });
  it('retries a network error once, then gives up', async () => {
    const { cfg, calls } = make([new Error('reset')]);
    await assert.rejects(() => listObjects(cfg, 'p'), /reset/);
    assert.equal(calls.n, 2);
  });
  it('does not retry a 403', async () => {
    const { cfg, calls } = make([new Response('', { status: 403 })]);
    await assert.rejects(() => listObjects(cfg, 'p'), /HTTP 403/);
    assert.equal(calls.n, 1);
  });
});

describe('bucketBytes cache', () => {
  beforeEach(() => resetBucketBytesCache());
  it('lists the bucket once inside the TTL', async () => {
    const { cfg, calls } = make([ok(7)]);
    assert.equal(await bucketBytes(cfg, 1000), 7);
    assert.equal(await bucketBytes(cfg, 1000 + BUCKET_BYTES_TTL_MS - 1), 7);
    assert.equal(calls.n, 1);
    await bucketBytes(cfg, 1000 + BUCKET_BYTES_TTL_MS + 1);
    assert.equal(calls.n, 2);
  });
  it('lists afresh inside the TTL once the reading is at or above cacheBelow (near the quota)', async () => {
    const { cfg, calls } = make([ok(7), ok(7)]);
    assert.equal(await bucketBytes(cfg, 1000, 7), 7);
    assert.equal(await bucketBytes(cfg, 1001, 7), 7);
    assert.equal(calls.n, 2);
  });
});

// In this order: the isolate keeps its last good reading, so the refusals come before the first success.
describe('usage reading', () => {
  const cfg = { ...make([ok(0)]).cfg, analyticsToken: 't', quotaBytes: 1e9 };
  const status = (s) => () => new Response('', { status: s });
  const usage = () => Response.json({ data: { viewer: { accounts: [{ storage: [], ops: [] }] } } });
  const timeout = () => { throw new DOMException('Signal timed out.', 'TimeoutError'); };
  const reset = () => { throw new TypeError('connection reset'); };

  /** Runs `fn` with these Analytics answers, one per call; `calls` counts them. */
  async function withAnswers(answers, fn) {
    const original = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => answers[calls++]();
    try {
      return { result: await fn(), calls };
    } finally {
      globalThis.fetch = original;
    }
  }

  for (const [name, answers, reason] of [
    ['5xx', [status(502), status(503)], 'analytics HTTP 503'],
    ['429', [status(429), status(429)], 'analytics HTTP 429'],
    ['timeout', [timeout, timeout], 'analytics timeout'],
    ['network error', [reset, reset], 'analytics: connection reset'],
  ]) {
    it(`asks once more after a ${name}, then refuses with the reason`, async () => {
      const { result, calls } = await withAnswers(answers, () => writeRefusal(cfg));
      assert.equal(calls, 2);
      assert.deepEqual(result, { status: 503, code: 'r2_usage_unknown', message: reason });
    });
  }

  for (const [name, answer, reason] of [
    ['403', status(403), /^analytics HTTP 403$/],
    ['GraphQL error', () => Response.json({ errors: [{ message: 'no access' }] }), /no access/],
    ['answer that is not JSON', () => new Response('<html>'), /^analytics: /],
  ]) {
    it(`does not ask again after a ${name}, and refuses`, async () => {
      const { result, calls } = await withAnswers([answer], () => writeRefusal(cfg));
      assert.equal(calls, 1);
      assert.equal(result.code, 'r2_usage_unknown');
      assert.match(result.message, reason);
    });
  }

  it('goes on when the second try answers', async () => {
    const { result, calls } = await withAnswers([timeout, usage], () => readUsage(cfg));
    assert.equal(calls, 2);
    assert.equal(result.error, null);
    assert.deepEqual(result.reading.usage, { storageBytes: 0, classA: 0, classB: 0 });
    assert.equal(await writeRefusal(cfg), null);
  });
});
