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
