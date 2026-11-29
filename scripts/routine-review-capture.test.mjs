// node --test scripts/routine-review-capture.test.mjs
// The pure parts of the Abnahme image capture: where an image lands, which URL may be opened,
// which selector may be queried and how the crop is cut.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clipAround, isSafeSelector, publicObjectUrl, reviewImagePath, targetUrl } from './routine-review-capture.mjs';

const ID = '0b5c2f7e-1d2a-4c3b-9e8f-123456789abc';

test('image path lives under routine/ and names topic, kind and time', () => {
  assert.equal(reviewImagePath(ID, 'before', 1700000000000), `routine/${ID}-before-1700000000000.png`);
  assert.equal(reviewImagePath(ID, 'after', 5, 'jpg'), `routine/${ID}-after-5.jpg`);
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
