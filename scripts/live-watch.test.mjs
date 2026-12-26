import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checks, publicConfig, runCheck } from './live-watch.mjs';

const config = publicConfig(readFileSync(new URL('../src/environments/environment.prod.ts', import.meta.url), 'utf8'));
const answer = (status, body = '') => async () => new Response(body, { status });

test('the public config is read from the shipped environment', () => {
  assert.match(config.url, /^https:\/\/\w+\.supabase\.co$/);
  assert.match(config.key, /^sb_publishable_/);
});

test('each check tells a working answer from a broken one', async () => {
  const [site, db, , fn] = checks(config);
  const run = (c, f) => runCheck(c, { fetchImpl: f, tries: 1 }).then((r) => r.ok);
  assert.equal(await run(site, answer(200, readFileSync(new URL('../src/index.html', import.meta.url), 'utf8'))), true);
  assert.equal(await run(site, answer(200, 'DEPLOYMENT_NOT_FOUND')), false);
  assert.equal(await run(db, answer(200, '[{"id":"x"}]')), true);
  assert.equal(await run(db, answer(200, '[]')), false);
  assert.equal(await run(fn, answer(400)), true);
  assert.equal(await run(fn, answer(503)), false);
});

test('one hiccup is retried, a lasting failure is named', async () => {
  let n = 0;
  const flaky = async () => (n++ ? new Response('<sc-root>') : Promise.reject(new TypeError('x')));
  assert.equal((await runCheck(checks(config)[0], { fetchImpl: flaky, pauseMs: 0 })).ok, true);
  assert.deepEqual(await runCheck(checks(config)[0], { fetchImpl: answer(502), pauseMs: 0 }), { name: 'Website', ok: false, note: 'HTTP 502' });
});

test('the asset host is asked for a file that exists, and only a 200 counts', async () => {
  const assets = checks(config, Date.parse('2026-12-26T12:00:00Z')).at(-1);
  assert.match(assets.url, /finalized_at=lt\.2026-12-26T11:00:00\.000Z&/);
  const host = (statusOf) => async (url, init) => {
    if (url.startsWith(config.url)) return init.headers.apikey ? new Response('[{"id":"new"},{"id":"old"}]') : new Response('', { status: 401 });
    const id = /^https:\/\/[^/]+\/codex-lists\/(\w+)\/index\.json$/.exec(url)[1];
    const status = statusOf(id);
    return new Response(status === 200 ? '{"v":1,"gen":"abc123"}' : 'x', { status });
  };
  const run = (f) => runCheck(assets, { fetchImpl: f, tries: 1 });
  assert.equal((await run(host(() => 200))).ok, true);
  assert.equal((await run(host((id) => (id === 'old' ? 200 : 404)))).ok, true, 'one build without files is no outage');
  for (const status of [403, 404, 429, 502]) assert.deepEqual(await run(host(() => status)), { name: 'Bilder und Texte', ok: false, note: `HTTP ${status}` });
  assert.equal((await run(answer(200, '[]'))).ok, false);
  assert.match((await run(answer(503))).note, /Datenbank/);
});
