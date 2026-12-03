// Tests for news-cache.ts. Pure logic, no Deno APIs, so it runs under both
// `deno test` (Edge parity) and Node 24's built-in test runner + type stripping:
//   node --test news-cache.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NEWS_CACHE_WINDOW_DAYS, type NewsCacheInput, toNewsCacheRows } from './news-cache.ts';

const NOW = Date.parse('2026-12-03T12:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();

const item = (over: Partial<NewsCacheInput> = {}): NewsCacheInput => ({
  id: '20001',
  title: 'This Week in Star Citizen',
  url: 'https://robertsspaceindustries.com/comm-link/transmission/20001-twisc',
  publishedAt: iso(DAY),
  thumbnail: 'https://media.robertsspaceindustries.com/a/source.jpg',
  source: 'comm-link',
  ...over,
});

test('maps a feed item to a news_cache row', () => {
  const [row] = toNewsCacheRows([item()], NOW);
  assert.deepEqual(row, {
    source: 'comm-link',
    external_id: '20001',
    title: 'This Week in Star Citizen',
    url: 'https://robertsspaceindustries.com/comm-link/transmission/20001-twisc',
    thumbnail: 'https://media.robertsspaceindustries.com/a/source.jpg',
    published_at: iso(DAY),
    fetched_at: new Date(NOW).toISOString(),
  });
});

test('maps patch-notes to the /v1 source "patch" and drops the status channel', () => {
  const rows = toNewsCacheRows([
    item({ id: 'patch-1', source: 'patch-notes', url: 'https://robertsspaceindustries.com/spectrum/p/1' }),
    item({ id: 'status-1', source: 'status', url: 'https://status.robertsspaceindustries.com/' }),
  ], NOW);
  assert.deepEqual(rows.map((r) => r.source), ['patch']);
});

test('keeps only the first row per (source, external_id) in one batch', () => {
  const rows = toNewsCacheRows([
    item({ title: 'newer' }),
    item({ title: 'older', url: 'https://robertsspaceindustries.com/comm-link/x/20001-other' }),
  ], NOW);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, 'newer');
});

test('keeps only the first row per url, even across sources', () => {
  const url = 'https://robertsspaceindustries.com/spectrum/community/SC/forum/1/thread/x';
  const rows = toNewsCacheRows([
    item({ id: 'patch-9', source: 'patch-notes', url }),
    item({ id: 'spectrum-9', source: 'spectrum', url: url + '#reply-3' }),
  ], NOW);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'patch');
});

test('a random UUID id falls back to the url as the natural id', () => {
  const [row] = toNewsCacheRows([item({ id: '3f2b8c1e-9a4d-4e2f-8b7a-1c2d3e4f5a6b' })], NOW);
  assert.equal(row.external_id, item().url);
});

test('drops items outside the window or without url, title or date', () => {
  const rows = toNewsCacheRows([
    item({ id: 'old', url: 'https://a.example/old', publishedAt: iso((NEWS_CACHE_WINDOW_DAYS + 1) * DAY) }),
    item({ id: 'nourl', url: 'not a url' }),
    item({ id: 'js', url: 'javascript:alert(1)' }),
    item({ id: 'notitle', url: 'https://a.example/t', title: '   ' }),
    item({ id: 'nodate', url: 'https://a.example/d', publishedAt: 'never' }),
  ], NOW);
  assert.deepEqual(rows, []);
});

test('an empty thumbnail becomes null', () => {
  const [row] = toNewsCacheRows([item({ thumbnail: '' })], NOW);
  assert.equal(row.thumbnail, null);
});

test('an empty feed gives no rows', () => {
  assert.deepEqual(toNewsCacheRows([], NOW), []);
});
