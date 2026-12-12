// Tests for rsi-hub.ts — `node --test rsi-hub.test.ts` (Node 24 type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleDescription, commLinkIdOf, hubSupplement, knownCommLinkIds } from './rsi-hub.ts';
import type { HubItem } from '../sc-events-sync/rsi-pages.ts';

const hub = (id: number, title: string, extra: Partial<HubItem> = {}): HubItem => ({
  id, title,
  url: `https://robertsspaceindustries.com/comm-link/transmission/${id}-${title.replace(/\W+/g, '-')}`,
  thumb: `https://media.robertsspaceindustries.com/x${id}/channel_item_full.jpg`,
  publishedAt: '2026-12-10T12:00:00.000Z',
  excerpt: '',
  ...extra,
});

test('commLinkIdOf reads the RSI id from a permalink', () => {
  assert.equal(commLinkIdOf('https://robertsspaceindustries.com/en/comm-link/transmission/21461-Luminalia-2956'), 21461);
  assert.equal(commLinkIdOf('https://robertsspaceindustries.com/en/Luminalia-2956-Contest'), null);
});

test('hub articles the wiki lacks join the feed; mirrored ones and repeats do not', () => {
  const wiki = [{ url: 'https://robertsspaceindustries.com/en/comm-link/transmission/21431-This-Week-In-Star-Citizen' }];
  const out = hubSupplement(
    [hub(21461, 'Luminalia 2956 - Glow & Behold', { excerpt: 'Let the ceremonial lamps burn bright.' }), hub(21431, 'This Week in Star Citizen'), hub(21461, 'dup')],
    knownCommLinkIds(wiki),
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].id, '21461');
  assert.equal(out[0].channel, 'comm-link');
  assert.equal(out[0].summary, 'Let the ceremonial lamps burn bright.');
  assert.deepEqual(out[0].images, [out[0].thumbnail]);
});

test('an item without excerpt or thumbnail carries neither', () => {
  const [it] = hubSupplement([hub(21500, 'Plain', { thumb: '' })], new Set());
  assert.equal(it.summary, undefined);
  assert.equal(it.thumbnail, undefined);
  assert.equal(it.images, undefined);
});

test('articleDescription reads the article teaser and skips RSI\'s site-wide fallback', () => {
  const page = (d: string) => `<head><meta name="description" content="x">\n<meta property="og:description" content="${d}" /></head>`;
  assert.equal(
    articleDescription(page('Celebrate Luminalia 2956 by unwrapping a new gift every day from December 10 through 22, counting down to the night when the whole &#8216;verse lights up.')),
    'Celebrate Luminalia 2956 by unwrapping a new gift every day from December 10 through 22, counting down to the night when the whole ‘verse lights up.',
  );
  assert.equal(articleDescription(page('Roberts Space Industries is the official go-to website for all news  about Star Citizen and Squadron 42.')), '');
  assert.equal(articleDescription('<html></html>'), '');
});
