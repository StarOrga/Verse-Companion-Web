// The boot splash has to keep moving while the app's first render blocks the main thread, so
// every animation in src/index.html's splash may only touch transform and opacity (the browser
// runs those on the compositor). SVG <animateMotion> and properties such as letter-spacing or
// background-position run on the main thread and freeze with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
  .map((m) => m[1])
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');
const keyframes = [...css.matchAll(/@keyframes\s+(scb-[\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)];

test('splash keyframes animate transform and opacity only', () => {
  assert.ok(keyframes.length >= 10, `only ${keyframes.length} splash keyframes found`);
  for (const [, name, body] of keyframes) {
    for (const [, declarations] of body.matchAll(/\{([^{}]*)\}/g)) {
      for (const declaration of declarations.split(';').filter((d) => d.trim())) {
        const property = declaration.split(':')[0].trim();
        assert.ok(['transform', 'opacity'].includes(property), `@keyframes ${name} animates ${property}`);
      }
    }
  }
});

test('the splash has no SMIL animation', () => {
  assert.doesNotMatch(html, /<(animate|animateMotion|animateTransform|set)[\s>]/);
});

test('every splash animation name has its keyframes', () => {
  const known = new Set(keyframes.map((m) => m[1]));
  for (const [, value] of css.matchAll(/animation(?:-name)?:([^;}]*)/g)) {
    for (const [name] of value.matchAll(/(?<![\w-])scb-[\w-]+/g)) {
      assert.ok(known.has(name), `animation ${name} has no @keyframes`);
    }
  }
});

test('the word stands still: its text moves back exactly as far as the shimmer mask moves', () => {
  const shifts = (name) => [...keyframes.find((m) => m[1] === name)[2].matchAll(/translateX\((-?[\d.]+)%\)/g)].map((m) => Number(m[1]));
  const mask = shifts('scb-shim');
  assert.equal(mask.length, 2);
  assert.deepEqual(shifts('scb-shim-back'), mask.map((v) => -v));
});
