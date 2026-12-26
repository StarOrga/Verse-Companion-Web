import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render, TARGET } from './export-openapi.mjs';

test('docs/api/openapi.json matches openapi.ts (npm run export:openapi)', () => {
  assert.equal(readFileSync(TARGET, 'utf8').replaceAll('\r\n', '\n'), render());
});
