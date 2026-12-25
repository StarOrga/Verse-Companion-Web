// Hashed build files are cached for a year, everything else is not, and a dead chunk answers 404 instead of
// index.html (which would then sit in the browser cache for that year).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
// These sources use plain groups only, so path-to-regexp reads them like RegExp does.
const matches = (source, url) => new RegExp(`^${source}$`).test(url);
const immutable = config.headers.find((h) => h.headers.some((x) => /immutable/.test(x.value))).source;
const spa = config.rewrites.find((r) => r.destination === '/index.html').source;

const hashed = ['/chunk-0NZpzfgH.js', '/chunk-B--gOkvQ.js', '/chunk-w_6pEu-T.js', '/main-ABCDEFG1.js', '/styles-abcdefg1.css', '/worker-abcdefg1.js'];
const plain = ['/', '/index.html', '/codex/ships/main-street', '/ngsw-worker.js', '/ngsw.json', '/safety-worker.js', '/worker-basic.min.js', '/i18n-boot.js', '/x/chunk-0NZpzfgH.js'];

test('hashed files: immutable and never answered with index.html', () => {
  for (const u of hashed) {
    assert.ok(matches(immutable, u), u);
    assert.ok(!matches(spa, u), u);
  }
});

test('everything else keeps its caching and the SPA fallback', () => {
  for (const u of plain) {
    assert.ok(!matches(immutable, u), u);
    assert.ok(matches(spa, u), u);
  }
});
