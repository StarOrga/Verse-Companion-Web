import test from 'node:test';
import assert from 'node:assert/strict';
import { missingMigrations, parseMigration } from './check-applied-migrations.mjs';

const NOW = Date.UTC(2026, 11, 25);
const applied = [{ version: '00001', name: 'init' }, { version: '20261220000000', name: 'reset' }];

test('a file name splits into version and name', () => {
  assert.deepEqual(parseMigration('00001_init.sql'), { version: '00001', name: 'init', file: '00001_init.sql' });
  assert.equal(parseMigration('README.md'), null);
});

test('everything applied: nothing is missing', () => {
  assert.deepEqual(missingMigrations(['00001_init.sql', '20261220000000_reset.sql'], applied, NOW), { blocking: [], old: [] });
});

test('a migration newer than the live database blocks', () => {
  assert.deepEqual(missingMigrations(['20261225100000_new.sql'], applied, NOW).blocking, ['20261225100000_new.sql']);
});

test('a recent migration with an older timestamp (parallel branch) blocks too', () => {
  assert.deepEqual(missingMigrations(['20261219000000_parallel.sql'], applied, NOW).blocking, ['20261219000000_parallel.sql']);
});

test('an old gap is only reported', () => {
  assert.deepEqual(missingMigrations(['20260601000000_ancient.sql', '00002_x.sql'], applied, NOW), {
    blocking: [], old: ['00002_x.sql', '20260601000000_ancient.sql'],
  });
});

test('a migration applied by name under another timestamp counts as applied', () => {
  const byName = [...applied, { version: '20261221093000', name: 'one_off' }];
  assert.deepEqual(missingMigrations(['20261221090000_one_off.sql'], byName, NOW), { blocking: [], old: [] });
});

test('a new migration that reuses the name of an applied one is still missing', () => {
  const files = ['20261220000000_reset.sql', '20261225100000_reset.sql'];
  assert.deepEqual(missingMigrations(files, applied, NOW), { blocking: ['20261225100000_reset.sql'], old: [] });
});
