import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SEAL_ARGS, sealBrowser } from './vitest-sealed-browser.mjs';

test('every launch of the test browser gets the seal, once, and keeps its own options', async () => {
  const seen = [];
  const chromium = { launch: async (options) => void seen.push(options) };
  sealBrowser(chromium);
  sealBrowser(chromium);
  await chromium.launch({ executablePath: '/x/chrome', args: ['--a'] });
  await chromium.launch();
  assert.deepEqual(seen, [{ executablePath: '/x/chrome', args: ['--a', ...SEAL_ARGS] }, { args: SEAL_ARGS }]);
});

test('the runner config seals the browser', () => {
  assert.match(readFileSync('vitest-base.config.mts', 'utf8'), /^sealBrowser\(\);$/m);
});
