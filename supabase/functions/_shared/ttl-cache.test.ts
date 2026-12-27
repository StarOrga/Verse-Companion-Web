import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TtlCache, createReadThrough } from './ttl-cache.ts';

test('concurrent and repeated reads share one build until the TTL ends', async () => {
  let now = 0;
  let builds = 0;
  const read = createReadThrough(new TtlCache<number>(1000), () => true, () => now);
  const build = async () => ++builds;
  assert.deepEqual(await Promise.all([read('a', build), read('a', build)]), [1, 1]);
  now = 900;
  assert.equal(await read('a', build), 1);
  now = 1001;
  assert.equal(await read('a', build), 2);
  assert.equal(await read('b', build), 3);
});

test('a turned-down value and a failure are not kept', async () => {
  let builds = 0;
  const read = createReadThrough(new TtlCache<number>(1000), (n) => n > 1, () => 0);
  assert.equal(await read('a', async () => ++builds), 1);
  assert.equal(await read('a', async () => ++builds), 2);
  assert.equal(await read('a', async () => ++builds), 2);
  await assert.rejects(read('x', async () => { throw new Error('boom'); }));
  assert.equal(await read('x', async () => 7), 7);
});

test('a refusal is asked only for a call that would build, and reaches that caller alone', async () => {
  let asked = 0;
  let builds = 0;
  const read = createReadThrough(new TtlCache<number>(1000), () => true, () => 0);
  const build = async () => ++builds;
  const refuse = () => { asked++; return -1; };
  assert.equal(await read('a', build, refuse), -1);
  // Refused, not stored: the next caller builds, a joining one and a cached one are never asked.
  assert.deepEqual(await Promise.all([read('a', build), read('a', build, refuse)]), [1, 1]);
  assert.equal(await read('a', build, refuse), 1);
  assert.deepEqual([asked, builds], [1, 1]);
});
