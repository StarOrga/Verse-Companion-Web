// node --test scripts/release-notes-parse.test.mjs — topic + link parsing of
// the release-notes generator (scripts/lib/release-notes-parse.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, collectRoutes, detectLink, takeMarker, validMarker } from './lib/release-notes-parse.mjs';

const APP = `
  { path: 'about' }, { path: 'admin/feedback' }, { path: 'codex' }, { path: 'codex/fps' },
  { path: 'codex/:kind/:className' }, { path: 'hangar/:id' }, { path: 'release-notes' }, { path: '**' }`;
const VERSE = `{ path: '' }, { path: 'news', children: [{ path: ':id' }] }, { path: 'explorer' }`;
const routes = collectRoutes(APP, VERSE);

test('collectRoutes keeps static paths and first segments, prefixes verse children', () => {
  assert.ok(routes.statics.has('verse/news'));
  assert.ok(routes.statics.has('verse'));
  assert.ok(routes.statics.has('codex/fps'));
  assert.ok(!routes.statics.has('codex/:kind/:className'));
  assert.ok(routes.roots.has('hangar'));
  assert.ok(!routes.roots.has(':id'));
});

test('takeMarker strips a trailing → route marker in its plain, backtick and paren forms', () => {
  assert.deepEqual(takeMarker('News: tags fixed (#500). → /verse/news'), { rest: 'News: tags fixed (#500).', marker: '/verse/news' });
  assert.deepEqual(takeMarker('Codex: FPS list. → `/codex/fps`').marker, '/codex/fps');
  assert.deepEqual(takeMarker('Ship page (→ /codex/ship/aegs_gladius)').marker, '/codex/ship/aegs_gladius');
  assert.deepEqual(takeMarker('No marker -> /verse here'), { rest: 'No marker -> /verse here', marker: '' });
});

test('validMarker accepts a known first segment with deeper paths, query and fragment; refuses the rest', () => {
  assert.ok(validMarker('/codex/ship/aegs_gladius', routes));
  assert.ok(validMarker('/verse/news?filter=events#top', routes));
  assert.ok(!validMarker('/vers/news', routes));
  assert.ok(!validMarker('//evil.example', routes));
  assert.ok(!validMarker('/', routes));
});

test('detectLink takes the first exact static route in the prose and skips admin, params and URLs', () => {
  assert.equal(detectLink('The teaser on /verse/news drops its link.', routes), '/verse/news');
  assert.equal(detectLink('Scrolling /verse is smoother.', routes), '/verse');
  assert.equal(detectLink('See /admin/feedback then /codex/fps.', routes), '/codex/fps');
  assert.equal(detectLink('Open https://example.com/verse/news', routes), null);
  assert.equal(detectLink('Ships under /codex/ship/x.', routes), null);
  assert.equal(detectLink('No path at all.', routes), null);
});

test('classify reads the prefix first, then the link, then the wording', () => {
  assert.deepEqual(classify('', 'News: a Jump Point issue loses its badge.', null), { area: 'news' });
  assert.deepEqual(classify('', 'Data Uploader 0.89.0 reports step timings.', null), { area: 'uploader' });
  assert.deepEqual(classify('', 'Codex Holotisch: hovering stops the spin.', null), { area: 'verse' });
  assert.deepEqual(classify('', 'The upcoming-ships notice reads the live patch.', '/verse/news'), { area: 'news' });
  assert.deepEqual(classify('', 'Search: raw materials are found as a group.', null), { topic: 'Search' });
  assert.deepEqual(classify('', 'Version files realigned with the release tags.', null), {});
});
