// node --test supabase/functions/translate-orchestrator/_transient.test.mjs
// How a thrown error becomes the response (admin feedback #456): transient DB/network faults answer
// 503 + retry-after and go to PostHog as server:translate_transient, real bugs stay 500.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { failureResponse, isTransientError, eventMessage, TRANSLATE_TRANSIENT_EVENT } from './_transient.ts';
import { TranslateError } from './_errors.ts';
import { withPosthog } from '../_shared/posthog.ts';

const dbError = (message, code) => Object.assign(new Error(message), { code });

// The error of 2026-12-02 04:32:48 UTC, as supabase-js hands it to _db.ts fail().
const HTTP2 = 'TypeError: error sending request for url (https://x.supabase.co/rest/v1/translation_settings?select=*&id=eq.1): client error (SendRequest): http2 error: connection error received: not a result of an error';

describe('isTransientError', () => {
  const transient = [
    ['the http2 connection error from the incident', dbError(HTTP2, '')],
    ['a fetch TypeError', new TypeError('fetch failed')],
    ['a connection reset', new Error('read ECONNRESET')],
    ['a statement timeout by code', dbError('canceling statement due to statement timeout', '57014')],
    ['a statement timeout by text only', new Error('canceling statement due to statement timeout')],
    ['a connection exception (class 08)', dbError('connection failure', '08006')],
    ['too many connections', dbError('sorry, too many clients already', '53300')],
    ['PostgREST cannot reach the database', dbError('Database client error. Retrying the connection.', 'PGRST000')],
    ['PostgREST pool timeout', dbError('Timed out acquiring connection from connection pool.', 'PGRST003')],
    ['a gateway error page', new Error('<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head></html>')],
  ];
  for (const [name, e] of transient) it(`transient: ${name}`, () => assert.equal(isTransientError(e), true));

  const real = [
    ['a missing column', dbError('column translation_settings.nope does not exist', '42703')],
    ['a check violation', dbError('new row for relation "translation_ledger" violates check constraint "translation_ledger_kind_check"', '23514')],
    ['an RLS denial', dbError('new row violates row-level security policy for table "translation_jobs"', '42501')],
    ['a missing table in the schema cache', dbError("Could not find the table 'public.nope' in the schema cache", 'PGRST205')],
    ['a programming TypeError', new TypeError("Cannot read properties of undefined (reading 'id')")],
    ['a pipeline verdict', new TranslateError('translate.conflict')],
    ['a plain db error', new Error('db error')],
  ];
  for (const [name, e] of real) it(`not transient: ${name}`, () => assert.equal(isTransientError(e), false));
});

describe('failureResponse', () => {
  it('answers a transient fault with 503 + retry-after and the translate.transient key', async () => {
    const res = failureResponse(dbError(HTTP2, ''), 'tick', { 'Access-Control-Allow-Origin': '*' });
    assert.equal(res.status, 503);
    assert.ok(Number(res.headers.get('retry-after')) > 0);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await res.json(), { error: 'translate.transient' });
  });

  it('keeps an unknown fault at 500 translate.internal, without retry-after', async () => {
    const res = failureResponse(dbError('column x does not exist', '42703'), 'tick');
    assert.equal(res.status, 500);
    assert.equal(res.headers.get('retry-after'), null);
    assert.deepEqual(await res.json(), { error: 'translate.internal' });
  });

  it('keeps the verdict (409) and the community upstream (502) answers', async () => {
    const verdict = failureResponse(new TranslateError('translate.conflict'), 'approve');
    assert.equal(verdict.status, 409);
    assert.deepEqual(await verdict.json(), { error: 'translate.conflict' });
    const upstream = failureResponse(new Error('translate.source_fetch_404'), 'sync_sources');
    assert.equal(upstream.status, 502);
    assert.deepEqual(await upstream.json(), { error: 'translate.source_fetch_404' });
  });

  it('caps the event message, strips the query string and turns an HTML page into its title', () => {
    assert.ok(!eventMessage(new Error(HTTP2)).includes('id=eq.1'));
    assert.ok(eventMessage(new Error('connection error '.repeat(50))).length <= 200);
    assert.equal(eventMessage(new Error('<html><title> 504 Gateway  Time-out </title></html>')), '[HTML error page: 504 Gateway Time-out]');
  });
});

describe('withPosthog + failureResponse', () => {
  async function sentFor(err) {
    const realFetch = globalThis.fetch;
    const sent = [];
    let done;
    const arrived = new Promise((r) => { done = r; });
    globalThis.fetch = (_u, init) => {
      sent.push(JSON.parse(String(init.body)));
      done();
      return Promise.resolve(new Response(null, { status: 200 }));
    };
    try {
      const h = withPosthog('translate-orchestrator', () => failureResponse(err, 'tick'), { cron: true });
      const res = await h(new Request('http://x.test', { method: 'POST' }));
      await arrived;
      await new Promise((r) => setTimeout(r, 0));
      return { res, batch: sent.flatMap((b) => b.batch) };
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  it('reports a transient fault as server:translate_transient with op and message, not as $exception', async () => {
    const { res, batch } = await sentFor(dbError(HTTP2, ''));
    assert.equal(res.status, 503);
    const e = batch.find((x) => x.event === TRANSLATE_TRANSIENT_EVENT);
    assert.ok(e, 'transient event sent');
    assert.equal(e.properties.op, 'tick');
    assert.match(String(e.properties.error), /http2 error: connection error received/);
    assert.equal(e.properties.http_status, 503);
    assert.ok(!batch.some((x) => x.event === '$exception'));
  });

  it('still reports an unknown fault as $exception', async () => {
    const { res, batch } = await sentFor(dbError('column x does not exist', '42703'));
    assert.equal(res.status, 500);
    assert.ok(batch.some((x) => x.event === '$exception'));
    assert.ok(!batch.some((x) => x.event === TRANSLATE_TRANSIENT_EVENT));
  });
});
