import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

// web-ci skips its jobs when no changed path matches WEB_RE. A file outside src/ that the
// app imports must match it, or a change there reaches main unchecked.
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const yml = readFileSync(join(root, '.github/workflows/web-ci.yml'), 'utf8');
const WEB_RE = new RegExp(/WEB_RE='([^']+)'/.exec(yml)[1]);

test('every folder src/ imports from starts the web checks', () => {
  const outside = new Set();
  for (const file of readdirSync(join(root, 'src'), { recursive: true })) {
    if (!/\.ts$/.test(file)) continue;
    const path = posix.join('src', file.replaceAll('\\', '/'));
    for (const m of readFileSync(join(root, path), 'utf8').matchAll(/\b(?:from|import)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g)) {
      const target = posix.join(posix.dirname(path), m[1]);
      if (!target.startsWith('src/')) outside.add(target);
    }
  }
  assert.ok(outside.size > 0, 'the scan finds the known imports');
  assert.deepEqual([...outside].filter((p) => !WEB_RE.test(p)), []);
});

test('a docs-only change still skips them', () => {
  assert.equal(WEB_RE.test('docs/backup.md'), false);
  assert.equal(WEB_RE.test('supabase/functions/uex-proxy/index.ts'), false);
});
