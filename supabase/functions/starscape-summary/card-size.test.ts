import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CARD_SIZES, cardSize } from './card-size.ts';

const size = (w: unknown, h: unknown) => {
  const s = cardSize(w === null ? null : String(w), h === null ? null : String(h));
  return `${s.width}x${s.height}`;
};

test('the screens the wallpaper app reports get a card of their shape', () => {
  for (const [w, h, expected] of [
    [1920, 1080, '1920x1080'], [2560, 1440, '1920x1080'], [3840, 2160, '1920x1080'], [1536, 864, '1920x1080'],
    [1366, 768, '1920x1080'], [1280, 720, '1280x720'],
    [1920, 1200, '1920x1200'], [2560, 1600, '1920x1200'], [2256, 1504, '1920x1280'],
    [1280, 1024, '1600x1200'], [1024, 768, '1600x1200'],
    [2560, 1080, '2560x1080'], [3440, 1440, '2560x1080'], [5120, 2160, '2560x1080'], [5120, 1440, '3840x1080'],
    [1080, 1920, '1080x1920'], [1440, 2560, '1080x1920'],
  ] as const) assert.equal(size(w, h), expected, `${w}x${h}`);
});

test('no or broken values mean the full HD card', () => {
  for (const [w, h] of [[null, null], ['', ''], ['x', 'y'], ['-1', '0'], ['NaN', '1080']]) assert.equal(size(w, h), '1920x1080');
});

test('whatever is asked, only the listed sizes are ever drawn', () => {
  const allowed = new Set(CARD_SIZES.map((s) => `${s.width}x${s.height}`));
  for (let w = 1; w < 9000; w += 131) for (let h = 1; h < 9000; h += 173) assert.ok(allowed.has(size(w, h)));
  assert.ok(allowed.has(size('9'.repeat(400), '1')));
});
