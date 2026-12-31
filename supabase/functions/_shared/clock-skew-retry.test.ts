import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retryClockSkew, type QueryResult } from './clock-skew-retry.ts';

const SKEW = { data: null, error: { code: 'PGRST303', message: 'JWT issued at future' } };
const EXPIRED = { data: null, error: { code: 'PGRST303', message: 'JWT expired' } };
const OK = { error: null, data: [1] };

/** Answers in order; counts the queries built and records the waits. */
function harness(answers: QueryResult[]) {
  const waits: number[] = [];
  const state = { built: 0 };
  const build = () => Promise.resolve(answers[state.built++]);
  const sleep = (ms: number) => { waits.push(ms); return Promise.resolve(); };
  return { state, waits, run: () => retryClockSkew(build, sleep) };
}

test('a read that works runs once, without a wait', async () => {
  const h = harness([OK]);
  assert.equal(await h.run(), OK);
  assert.equal(h.state.built, 1);
  assert.deepEqual(h.waits, []);
});

test('a token from the future is retried with a new query after 2 s, then 5 s', async () => {
  const once = harness([SKEW, OK]);
  assert.equal(await once.run(), OK);
  assert.deepEqual(once.waits, [2000]);

  const twice = harness([SKEW, SKEW, OK]);
  assert.equal(await twice.run(), OK);
  assert.equal(twice.state.built, 3);
  assert.deepEqual(twice.waits, [2000, 5000]);
});

test('after the second retry the error is handed back', async () => {
  const h = harness([SKEW, SKEW, SKEW, OK]);
  assert.equal(await h.run(), SKEW);
  assert.equal(h.state.built, 3);
});

test('any other error is reported at once, an expired token with the same code too', async () => {
  for (const other of [EXPIRED, { data: null, error: { message: 'permission denied' } }]) {
    const h = harness([other, OK]);
    assert.equal(await h.run(), other);
    assert.deepEqual(h.waits, []);
  }
});

test('another error during a retry ends it', async () => {
  const h = harness([SKEW, EXPIRED, OK]);
  assert.equal(await h.run(), EXPIRED);
  assert.deepEqual(h.waits, [2000]);
});

test('of parallel reads only the refused one is repeated', async () => {
  const good = harness([OK]);
  const bad = harness([SKEW, OK]);
  await Promise.all([good.run(), bad.run()]);
  assert.equal(good.state.built, 1);
  assert.equal(bad.state.built, 2);
});
