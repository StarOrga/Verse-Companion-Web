import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from './rate-limiter.ts';

test('rate limiter counts per key inside the window and recovers', () => {
  const r = new RateLimiter(10, 1000);
  assert.ok(r.take('ip', 6, 0));
  assert.ok(r.take('ip', 4, 10));
  assert.ok(!r.take('ip', 1, 20));
  assert.ok(r.take('other', 10, 20));
  assert.ok(r.take('ip', 5, 1500));
});

test('a refusal says when the oldest counted call leaves the window', () => {
  const r = new RateLimiter(2, 60_000);
  r.take('ip', 1, 0);
  r.take('ip', 1, 10_000);
  assert.ok(!r.take('ip', 1, 20_000));
  assert.equal(r.retryAfterSeconds('ip', 20_000), 40);
  assert.ok(r.take('ip', 1, 60_000));
  assert.equal(r.retryAfterSeconds('nobody', 0), 1);
});
