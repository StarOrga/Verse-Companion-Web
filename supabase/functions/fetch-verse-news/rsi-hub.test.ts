// Tests for rsi-hub.ts — `node --test rsi-hub.test.ts` (Node 24 type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { articleDescription, commLinkIdOf, hubSupplement, knownCommLinkIds, patchNoteDate, patchNotesSupplement } from './rsi-hub.ts';
import { parseHubItems } from '../sc-events-sync/rsi-pages.ts';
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

const patchNote = (id: number, title: string, thumb = `https://media.robertsspaceindustries.com/p${id}/channel_item_full.png`): HubItem => ({
  id, title, thumb,
  url: `https://robertsspaceindustries.com/comm-link/Patch-Notes/${id}-${title.replace(/\W+/g, '-')}`,
  publishedAt: '2026-12-18T22:00:00.000Z',
  excerpt: '',
});

test('the newest Patch-Notes comm-links the wiki lacks join the patch channel with their image (#501)', () => {
  const wiki = [{ url: 'https://robertsspaceindustries.com/en/comm-link/Patch-Notes/21330-Star-Citizen-Alpha-4101' }];
  const out = patchNotesSupplement(
    [patchNote(21486, 'Star Citizen Alpha 5.0'), patchNote(21330, 'Star Citizen Alpha 4.10.1'), patchNote(21293, 'Star Citizen Alpha 4.10'), patchNote(21245, 'Star Citizen Alpha 4.9')],
    knownCommLinkIds(wiki),
  );
  assert.deepEqual(out.map((o) => o.id), ['21486', '21293'], 'known ids drop out; the cap counts page order, so 4.9 never joins');
  assert.equal(out[0].channel, 'patch');
  assert.equal(out[0].source, 'patch-notes');
  assert.equal(out[0].thumbnail, 'https://media.robertsspaceindustries.com/p21486/channel_item_full.png');
  assert.deepEqual(out[0].images, [out[0].thumbnail]);
});

test('the patch-notes supplement keeps only Patch-Notes permalinks and carries no empty image', () => {
  const out = patchNotesSupplement([hub(21500, 'Introducing Telemetry'), patchNote(21486, 'Star Citizen Alpha 5.0', '')], new Set());
  assert.deepEqual(out.map((o) => o.id), ['21486']);
  assert.equal(out[0].thumbnail, undefined);
  assert.equal(out[0].images, undefined);
});

test('a patch article is dated by the release day it opens with, not by the wiki import', () => {
  const imported = '2026-12-27T12:17:00.000Z';
  assert.equal(patchNoteDate('December 18th, 2026 Star Citizen Alpha 5.0 LIVE New Horizons', imported), '2026-12-18T12:00:00.000Z');
  assert.equal(patchNoteDate('November 12, 2026 Star Citizen Alpha 4.10.3 LIVE', imported), '2026-11-12T12:00:00.000Z');
  assert.equal(patchNoteDate('Star Citizen Alpha 5.0 goes live on December 18th, 2026', imported), imported);
  assert.equal(patchNoteDate('February 31st, 2026 …', imported), imported);
  assert.equal(patchNoteDate(undefined, imported), imported);
});

test('the RSI patch-notes channel page parses with the hub parser', () => {
  const html = `<div class="hub-blocks"><a class="content-block2 hub-block full
    "
  href="/comm-link/Patch-Notes/21486-Star-Citizen-Alpha-50"  data-original_class="full">
    <div class="type patchnotes"><div class="icon"></div><span>patchnotes</span></div>
  <div class="background" style="background-image:url('https://media.robertsspaceindustries.com/mve4ak1q8924y/channel_item_full.png');"></div>
  <div class="title-holder"><div class="title trans-opacity trans-03s">Star Citizen Alpha 5.0</div></div>
  <div class="text"><div class="comments">0</div><div class="time_ago">Posted: <span class="value">14 hours ago</span></div></div>
  <div class="over"><div class="scroller"><div class="body"></div></div></div></a></div>`;
  const now = Date.parse('2026-12-19T12:00:00.000Z');
  const [it] = patchNotesSupplement(parseHubItems(html, now), new Set());
  assert.equal(it.url, 'https://robertsspaceindustries.com/comm-link/Patch-Notes/21486-Star-Citizen-Alpha-50');
  assert.equal(it.title, 'Star Citizen Alpha 5.0');
  assert.equal(it.publishedAt, '2026-12-18T22:00:00.000Z');
  assert.equal(it.thumbnail, 'https://media.robertsspaceindustries.com/mve4ak1q8924y/channel_item_full.png');
});
