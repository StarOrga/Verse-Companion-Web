import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isChecked, shrunk, tooLong } from './check-file-size.mjs';

test('a new file stops at 1500 lines, a listed one near its recorded size', () => {
  const baseline = { 'src/big.ts': 6000 };
  assert.deepEqual(tooLong({ 'src/a.ts': 1500, 'src/big.ts': 6020 }, baseline), []);
  assert.deepEqual(tooLong({ 'src/a.ts': 1501, 'src/big.ts': 6021 }, baseline).map((f) => f.file), ['src/a.ts', 'src/big.ts']);
});

test('the update only goes down and forgets files that are small enough', () => {
  assert.deepEqual(shrunk({ a: 1600, b: 1400, c: 2100, d: 9000 }, { a: 1700, b: 1600, c: 2000, e: 1800 }), { a: 1600, c: 2000 });
});

test('specs, generated types and fonts are not counted', () => {
  for (const f of ['src/a.spec.ts', 'scripts/a.test.mjs', 'src/app/core/database.types.ts', 'x/fonts.ts', 'public/x.js', 'x.json']) assert.equal(isChecked(f), false, f);
  for (const f of ['src/a.ts', 'data-uploader/python/a.py', 'supabase/functions/x/index.ts']) assert.equal(isChecked(f), true, f);
});
