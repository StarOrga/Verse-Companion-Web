// Tests for page-retry.ts — `node --test` (Node 24), on a fake clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAGES_BUDGET_MS, readPages } from './page-retry.ts';

const URLS = ['p1', 'p2', 'p3'];
const TIMEOUT = 15_000;

/** `answer(url, at)` returns the body or throws; `takes` = ms per attempt, cut at the attempt's timeout. */
function setup(answer: (url: string, at: number) => unknown, takes = 0) {
  let clock = 0;
  const calls: string[] = [];
  const pauses: number[] = [];
  const run = () => readPages(URLS, {
    timeoutMs: TIMEOUT,
    now: () => clock,
    sleep: async (ms) => { pauses.push(ms); clock += ms; },
    get: async (url, timeoutMs) => {
      calls.push(url);
      clock += Math.min(takes, timeoutMs);
      if (takes > timeoutMs) throw new Error('The signal has been aborted');
      return answer(url, clock);
    },
  });
  return { run, calls, pauses, elapsed: () => clock };
}
const notFound = () => { throw new Error('HTTP 404 for p'); };

test('a healthy source: one attempt per page, no pause', async () => {
  const s = setup((url) => url);
  assert.deepEqual(await s.run(), URLS.map((body) => ({ body })));
  assert.deepEqual(s.calls, URLS);
  assert.deepEqual(s.pauses, []);
});

test('an outage of a few seconds is waited out', async () => {
  const s = setup((url, at) => (at < 5_000 ? notFound() : url));
  assert.deepEqual(await s.run(), URLS.map((body) => ({ body })));
  assert.deepEqual(s.calls, ['p1', 'p1', 'p1', 'p2', 'p3']);
  assert.deepEqual(s.pauses, [2_000, 8_000]);
});

test('a longer outage: three attempts per page, then the last error of each page', async () => {
  const s = setup(notFound);
  assert.deepEqual(await s.run(), URLS.map(() => ({ error: 'HTTP 404 for p' })));
  assert.equal(s.calls.length, 9);
  assert.equal(s.elapsed(), 30_000);
});

test('a hanging source never exceeds the shared time limit, and every page reports an error', async () => {
  const s = setup(() => null, 60_000);
  const results = await s.run();
  assert.equal(s.elapsed(), PAGES_BUDGET_MS);
  assert.deepEqual(s.calls, ['p1', 'p1', 'p1']);
  assert.deepEqual(results[0], { error: 'The signal has been aborted' });
  assert.ok(results.length === 3 && results.every((r) => 'error' in r && r.error));
});

test('no pause that would leave no time for another attempt', async () => {
  const s = setup(notFound, 9_000); // p1: 9+2+9+8+9 = 37 s, p2 gets the last 8 s once
  await s.run();
  assert.deepEqual(s.calls, ['p1', 'p1', 'p1', 'p2']);
  assert.deepEqual(s.pauses, [2_000, 8_000]);
  assert.equal(s.elapsed(), PAGES_BUDGET_MS);
});
