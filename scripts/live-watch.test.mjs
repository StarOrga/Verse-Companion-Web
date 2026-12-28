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
