// node --test supabase/functions/ingest-skins/_r2-failure.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { withPosthog } from '../_shared/posthog.ts';
import { DbError, gateRefusal, r2Failure, refusalReason } from './_r2-failure.ts';

const CORS = { 'Access-Control-Allow-Origin': '*' };

describe('r2Failure', () => {
  it('answers an R2 failure with 503, transient and Retry-After', async () => {
    const res = r2Failure('commit_failed', new Error('R2 list ship-skins/x failed: HTTP 502'), CORS);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('retry-after'), '2');
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await res.json(), {
      error: 'commit_failed',
      transient: true,
      message: 'R2 list ship-skins/x failed: HTTP 502',
    });
  });

  it('treats a network error (fetch TypeError) as transient too', async () => {
    const res = r2Failure('prune_failed', new TypeError('fetch failed'), CORS);
    assert.equal(res.status, 503);
    assert.equal((await res.json()).transient, true);
  });

  it('keeps a database error a 500 without the transient flag', async () => {
    const res = r2Failure('prune_failed', new DbError('permission denied'), CORS);
    assert.equal(res.status, 500);
    assert.equal(res.headers.get('retry-after'), null);
    assert.deepEqual(await res.json(), { error: 'prune_failed', message: 'permission denied' });
  });

  it('carries the path when given', async () => {
    const res = r2Failure('sign_failed', new Error('boom'), CORS, 'SHIP/a.glb');
    assert.equal((await res.json()).path, 'SHIP/a.glb');
  });
});

describe('gateRefusal', () => {
  /** The reply and the one event `withPosthog` sends for it. */
  async function run(refusal) {
    const original = globalThis.fetch;
    let arrive;
    const arrived = new Promise((r) => { arrive = r; });
    globalThis.fetch = async (_url, init) => {
      arrive(JSON.parse(init.body).batch);
      return new Response('{}', { status: 200 });
    };
    try {
      const res = await withPosthog('ingest-skins', () => gateRefusal(refusal, CORS))(new Request('http://x.test', { method: 'POST' }));
      const batch = await arrived;
      assert.equal(batch.length, 1);
      return { res, event: batch[0] };
    } finally {
      globalThis.fetch = original;
    }
  }

  it('reports an unknown usage as its own event with the reason; the reply stays as it was', async () => {
    const { res, event } = await run({ status: 503, code: 'r2_usage_unknown', message: 'analytics HTTP 502' });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    // No `transient` flag: the uploader treats the gate as final.
    assert.deepEqual(await res.json(), { error: 'r2_usage_unknown', message: 'analytics HTTP 502' });
    assert.equal(event.event, 'server:storage_refusal');
    assert.equal(event.properties.code, 'r2_usage_unknown');
    assert.equal(event.properties.reason, 'analytics HTTP 502');
    assert.equal(event.properties.http_status, 503);
  });

  it('keeps a used-up allowance an error', async () => {
    const { res, event } = await run({ status: 507, code: 'r2_free_tier_guard', message: 'R2 usage near the free tier' });
    assert.equal(res.status, 507);
    assert.equal(event.event, '$exception');
  });

  it('caps the reason and drops secrets and the account id', () => {
    const reason = refusalReason(`analytics:\n Bearer abc.def account ${'0a'.repeat(16)} ${'x'.repeat(500)}`);
    assert.ok(reason.length <= 200);
    assert.doesNotMatch(reason, /abc\.def|0a0a|\n/);
    assert.equal(refusalReason(' '), 'unknown');
  });
});
