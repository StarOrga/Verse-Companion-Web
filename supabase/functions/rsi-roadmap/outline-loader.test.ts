import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_UPSTREAM_FETCHES, MISS_TTL_MS, NOTE_TTL_MS, loadOutlines, type CacheRow } from './outline-loader.ts';
import type { PatchOutline } from './patch-outline.ts';
import { TtlCache } from '../_shared/ttl-cache.ts';

const outline = (slug: string) => ({ slug, nodes: [] }) as unknown as PatchOutline;

function harness(rsi: Set<string>) {
  let at = Date.parse('2026-12-26T12:00:00Z');
  const rows = new Map<string, CacheRow>();
  const calls: string[] = [];
  const misses = new TtlCache<true>(MISS_TTL_MS, 50);
  return {
    calls, rows,
    advance: (ms: number) => { at += ms; },
    load: async (...slugs: string[]) => (await loadOutlines(slugs, {
      row: (s) => rows.get(s),
      load: async (s) => (calls.push(s), rsi.has(s) ? outline(s) : null),
      store: async (s, o) => { rows.set(s, { cache_key: s, payload: o, fetched_at: new Date(at).toISOString() }); },
      misses,
      now: () => at,
    })).map((o) => o.slug),
  };
}

test('a slug without a note goes to RSI once, then again after the short pause', async () => {
  const rsi = new Set<string>();
  const h = harness(rsi);
  assert.deepEqual(await h.load('dead'), []);
  assert.deepEqual(await h.load('dead'), []);
  assert.deepEqual(h.calls, ['dead']);
  rsi.add('dead');
  h.advance(MISS_TTL_MS + 1);
  assert.deepEqual(await h.load('dead'), ['dead']);
  assert.equal(h.calls.length, 2);
});

test('a found note is kept for its whole TTL, and a failed refetch serves the old one without hammering RSI', async () => {
  const rsi = new Set(['a']);
  const h = harness(rsi);
  await h.load('a');
  await h.load('a');
  assert.equal(h.calls.length, 1);
  rsi.clear();
  h.advance(NOTE_TTL_MS + 1);
  assert.deepEqual(await h.load('a'), ['a']);
  assert.deepEqual(await h.load('a'), ['a']);
  assert.equal(h.calls.length, 2);
});

test('a dead slug leaves the upstream budget to the others', async () => {
  const live = Array.from({ length: MAX_UPSTREAM_FETCHES + 1 }, (_, i) => `n${i}`);
  const h = harness(new Set(live));
  await h.load('dead');
  assert.equal((await h.load('dead', ...live)).length, MAX_UPSTREAM_FETCHES);
});
