// node --test scripts/routine-review-capture.test.mjs
// The pure parts of the Abnahme image capture: where an image lands, which URL may be opened,
// which selector may be queried and how the crop is cut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REFUSED_FIRST_SEGMENTS,
  authorTop,
  betaSeedFor,
  clipAround,
  framingFor,
  flagValues,
  judgeRender,
  originChain,
  pickFallback,
  regionClip,
  selectorAncestors,
  isRefusedRoute,
  isSafeSelector,
  publicObjectUrl,
  reviewImagePath,
  targetUrl,
  undoMsysPath,
} from './routine-review-capture.mjs';

const ID = '0b5c2f7e-1d2a-4c3b-9e8f-123456789abc';

test('image path lives under routine/ and names topic, kind and time', () => {
  assert.equal(reviewImagePath(ID, 'before', 1700000000000, 'png', 'abcdef0123456789'), `routine/${ID}-before-1700000000000-abcdef0123456789.png`);
  assert.equal(reviewImagePath(ID, 'after', 5, 'jpg', 'abcdef01'), `routine/${ID}-after-5-abcdef01.jpg`);
});

test('image path carries a random suffix that differs per call and must be hex', () => {
  const a = reviewImagePath(ID, 'before', 1);
  const b = reviewImagePath(ID, 'before', 1);
  assert.match(a, /^routine\/[0-9a-f-]{36}-before-1-[0-9a-f]{16}\.png$/);
  assert.notEqual(a, b);
  assert.throws(() => reviewImagePath(ID, 'before', 1, 'png', '../x'));
});

test('image path refuses a non-uuid id and an unknown kind', () => {
  assert.throws(() => reviewImagePath('../x', 'before'));
  assert.throws(() => reviewImagePath(ID, 'during'));
});

test('public object URL is the one the app recognises as a feedback-images reference', () => {
  assert.equal(
    publicObjectUrl('routine/a.png', 'abc'),
    'https://abc.supabase.co/storage/v1/object/public/feedback-images/routine/a.png',
  );
});

test('target URL keeps path and query on the chosen origin', () => {
  assert.equal(targetUrl('/codex/ships?q=c8'), 'https://versecompanion-alpha.vercel.app/codex/ships?q=c8');
  assert.equal(targetUrl('/x', 'http://127.0.0.1:4200'), 'http://127.0.0.1:4200/x');
});

test('target URL refuses anything that is not an in-app path', () => {
  for (const bad of ['https://evil.example/', '//evil.example', 'codex', '', null, '/a\\b', '/a\nb']) {
    assert.equal(targetUrl(bad), null, String(bad));
  }
});

test('selector filter admits panel-made CSS and refuses engine prefixes', () => {
  assert.equal(isSafeSelector('main > section.card:nth-of-type(2) button[aria-label="Filter"]'), true);
  assert.equal(isSafeSelector('xpath=//body'), false);
  assert.equal(isSafeSelector('text=Delete'), false);
  assert.equal(isSafeSelector('div{x}'), false);
  assert.equal(isSafeSelector(''), false);
  assert.equal(isSafeSelector('a'.repeat(301)), false);
});

test('crop is padded, clamped into the viewport and refused when tiny', () => {
  const vp = { width: 1280, height: 800 };
  assert.deepEqual(clipAround({ x: 100, y: 100, width: 200, height: 100 }, vp), { x: 52, y: 52, width: 296, height: 196 });
  assert.deepEqual(clipAround({ x: 0, y: 0, width: 120, height: 50 }, vp), { x: 0, y: 0, width: 168, height: 98 });
  assert.deepEqual(clipAround({ x: 1100, y: 700, width: 150, height: 60 }, vp), { x: 1052, y: 652, width: 228, height: 148 });
  assert.equal(clipAround({ x: 1270, y: 790, width: 5, height: 5 }, vp, 4), null);
});

test('routes that hand out tokens, are shared by link or are admin surfaces are refused', () => {
  const refused = [
    '/apps/uploader/connect', '/apps/starscape/connect?code=1', '/apps/uploader/auth', '/desktop/', '/desktop/login',
    '/handoff', '/handoff/abc', '/concept/x', '/set-password', '/invite/tok', '/shared/abc', '/hangar/shared/abc',
    '/admin', '/apps;x=1/starscape/connect', '/admin;a', '/(apps/starscape/connect)', '/admin/feedback', '/ADMIN/feedback', '/%61dmin', '/codex/../admin', '/a/%zz',
  ];
  for (const r of refused) assert.equal(isRefusedRoute(r), true, r);
  for (const r of refused.filter((x) => x.startsWith('/') && !x.includes('..') && !x.includes('%zz'))) {
    assert.equal(targetUrl(r), null, `targetUrl ${r}`);
  }
});

test('ordinary app routes stay allowed, a longer first segment is not a prefix match', () => {
  for (const r of ['/', '/codex/ships?q=c8', '/hangar', '/hangar/ships', '/apps', '/apps/uploader', '/administrator', '/verse/starmap']) {
    assert.equal(isRefusedRoute(r), false, r);
  }
  assert.ok(targetUrl('/codex/ships?q=c8'));
});

test('client route policy lists the same first segments as the script', () => {
  const src = readFileSync(new URL('../src/app/admin/feedback/am-ort/admin-turn.logic.ts', import.meta.url), 'utf8');
  const m = /REFUSED_FIRST_SEGMENTS\s*=\s*\[([^\]]*)\]/.exec(src);
  assert.ok(m, 'REFUSED_FIRST_SEGMENTS in admin-turn.logic.ts');
  const client = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.deepEqual(client, REFUSED_FIRST_SEGMENTS);
});

test('beta seed carries the feedback area, the beta shell and the nav item of the route', () => {
  assert.deepEqual(betaSeedFor('/codex/ships?q=1'), { feedback: true, shell: true, codex: true });
  assert.deepEqual(betaSeedFor('/verse/starmap'), { feedback: true, shell: true, verse: true });
  assert.deepEqual(betaSeedFor('/hangar'), { feedback: true, shell: true });
  assert.deepEqual(betaSeedFor(null), { feedback: true, shell: true });
});

test('beta seed: the switches stored with the spot win, unknown keys and non-booleans dropped', () => {
  assert.deepEqual(betaSeedFor('/verse', { verse: true, shell: false, codex: true, feedback: false, x: true }), {
    verse: true,
    shell: false,
    codex: true,
    feedback: true,
  });
  assert.deepEqual(betaSeedFor('/verse', { shell: 'yes' }), { feedback: true, shell: true, verse: true });
  assert.deepEqual(betaSeedFor('/verse', []), { feedback: true, shell: true, verse: true });
});

test('framing: an element taller or wider than the author viewport, or the routed page, is the author view', () => {
  const viewport = { w: 1912, h: 914 };
  assert.equal(framingFor({ selector: '#sc-main > sc-verse-briefing:nth-of-type(1)', rect: { x: 0, y: -770, w: 1902, h: 1891 }, viewport }), 'view');
  assert.equal(framingFor({ selector: '#sc-main > sc-news-page', rect: { x: 0, y: 0, w: 900, h: 400 }, viewport }), 'view');
  assert.equal(framingFor({ selector: '.x > .y', rect: { x: 0, y: 10, w: 400, h: 1000 }, viewport }), 'view');
  assert.equal(framingFor({ selector: '#sc-main > div > button', rect: { x: 10, y: 10, w: 200, h: 40 }, viewport }), 'crop');
  assert.equal(framingFor({ selector: 'button' }), 'crop');
  assert.equal(authorTop({ rect: { y: -770 } }), -770);
  assert.equal(authorTop({ rect: {} }), null);
  assert.equal(authorTop(null), null);
});

test('origin chain: production alone by default, served first, given origins in order, no silent production', () => {
  assert.deepEqual(originChain([]), ['https://versecompanion-alpha.vercel.app']);
  assert.deepEqual(originChain([], 'http://127.0.0.1:4301'), ['http://127.0.0.1:4301']);
  assert.deepEqual(
    originChain(['https://a.vercel.app/x, http://127.0.0.1:4200', 'https://a.vercel.app'], 'http://127.0.0.1:4301'),
    ['http://127.0.0.1:4301', 'https://a.vercel.app', 'http://127.0.0.1:4200'],
  );
  assert.deepEqual(originChain(['javascript:alert(1)', 'nonsense']), ['https://versecompanion-alpha.vercel.app']);
});

test('repeatable flags collect every value and skip a flag without one', () => {
  assert.deepEqual(flagValues(['after', '--origin', 'a', '--route', '/x', '--origin', 'b'], 'origin'), ['a', 'b']);
  assert.deepEqual(flagValues(['after', '--origin', '--serve'], 'origin'), []);
});

test('a splash, an empty page or a bounce to sign-in is never stored', () => {
  const ok = { splash: false, content: true, finalPath: '/news', requestedPath: '/news' };
  assert.deepEqual(judgeRender(ok), { ready: true, reason: null });
  assert.equal(judgeRender({ ...ok, splash: true }).reason, 'splash');
  assert.equal(judgeRender({ ...ok, content: false }).reason, 'empty-page');
  assert.equal(judgeRender({ ...ok, finalPath: '/login' }).reason, 'signed-out');
  assert.equal(judgeRender({ ...ok, finalPath: '/login', requestedPath: '/login' }).ready, true);
});

test('a route Git Bash rewrote into its install path is turned back into the app path', () => {
  assert.equal(undoMsysPath('C:/Program Files/Git/news'), '/news');
  assert.equal(undoMsysPath('C:\\Program Files\\Git\\codex\\ships'), '/codex/ships');
  assert.equal(undoMsysPath('C:/Program Files/Git/codex/ships?q=c8'), '/codex/ships?q=c8');
  assert.equal(undoMsysPath('C:/Program Files/Git/'), '/');
  assert.equal(undoMsysPath('D:/tools/git/usr/hangar'), '/hangar');
  assert.equal(undoMsysPath('/news'), '/news');
  assert.equal(undoMsysPath(null), null);
  assert.equal(undoMsysPath('C:/Users/x/github/a'), 'C:/Users/x/github/a');
});

const HUB = '#verse-hub > div:nth-of-type(1) > sc-events-teaser:nth-of-type(1) > section:nth-of-type(1) > h2:nth-of-type(1) > a:nth-of-type(1)';

test('selector ancestors walk the > chain up, nearest first, and keep > inside brackets and quotes', () => {
  assert.deepEqual(selectorAncestors(HUB), [
    '#verse-hub > div:nth-of-type(1) > sc-events-teaser:nth-of-type(1) > section:nth-of-type(1) > h2:nth-of-type(1)',
    '#verse-hub > div:nth-of-type(1) > sc-events-teaser:nth-of-type(1) > section:nth-of-type(1)',
    '#verse-hub > div:nth-of-type(1) > sc-events-teaser:nth-of-type(1)',
    '#verse-hub > div:nth-of-type(1)',
    '#verse-hub',
  ]);
  assert.deepEqual(selectorAncestors('a[title="x>y"] > b:not(.c > d)'), ['a[title="x>y"]']);
  assert.deepEqual(selectorAncestors('button'), []);
  assert.deepEqual(selectorAncestors('a > > b'), []);
  assert.deepEqual(selectorAncestors(null), []);
});

test('fallback for a vanished spot (#466): nearest crop-size ancestor, else the region anchored by the nearest one', () => {
  const vp = { width: 1912, height: 914 };
  const [h2, section, teaser, column, hub] = selectorAncestors(HUB);
  const at = (boxes) => [h2, section, teaser, column, hub].map((selector, i) => ({ selector, box: boxes[i] ?? null }));
  const small = { x: 0, y: 0, width: 100, height: 30 };
  const card = { x: 300, y: 500, width: 600, height: 300 };
  const tall = { x: 300, y: 0, width: 600, height: 2400 };
  // The removed teaser (#466): only the column and the hub stand, both taller than the viewport.
  assert.deepEqual(pickFallback(at([null, null, null, tall, tall]), vp), { mode: 'region', anchor: column });
  // An ancestor of crop size stands: it is cropped like a spot; a tiny one on the way is skipped.
  assert.deepEqual(pickFallback(at([small, card, tall, tall, tall]), vp), { mode: 'ancestor', selector: section });
  // Nothing of the path is left.
  assert.deepEqual(pickFallback(at([]), vp), { mode: 'region', anchor: null });
  // Only tiny ones: the nearest is still the anchor.
  assert.deepEqual(pickFallback(at([small, null, null, null, null]), vp), { mode: 'region', anchor: h2 });
});

test('region clip is the before crop of the author rect, null for an author-view spot', () => {
  const viewport = { w: 1912, h: 914 };
  const vp = { width: 1912, height: 914 };
  assert.deepEqual(regionClip({ selector: HUB, rect: { x: 310, y: 580, w: 324, h: 44 }, viewport }, vp), { x: 262, y: 532, width: 420, height: 140 });
  assert.equal(regionClip({ selector: '#sc-main > sc-verse-page', rect: { x: 0, y: 0, w: 900, h: 400 }, viewport }, vp), null);
  assert.equal(regionClip({ selector: HUB, viewport }, vp), null);
});
