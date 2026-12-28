import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildsToCheck, databaseFindings, publishFinding, publishedFiles, type DbHealth } from './db-health.ts';

const MB = 1024 * 1024;
const base: DbHealth = { db_bytes: 200 * MB, failed_jobs: [], live_builds: [] };

test('a healthy database files nothing', () => {
  assert.deepEqual(databaseFindings(base), []);
  assert.deepEqual(databaseFindings({ ...base, db_bytes: 399 * MB }), []);
});

test('400 MB files one size finding with a stable ref', () => {
  const [f, ...rest] = databaseFindings({ ...base, db_bytes: 400 * MB });
  assert.equal(rest.length, 0);
  assert.equal(f.ref, 'db-size');
  assert.match(f.body, /400 MB von 500 MB/);
});

test('every failed job gets its own finding', () => {
  const out = databaseFindings({ ...base, failed_jobs: [
    { job: 'codex-build-retention', at: '2026-12-21T03:00:00Z', message: 'canceling statement' },
    { job: 'other', at: '2026-12-21T03:00:00Z', message: null },
  ] });
  assert.deepEqual(out.map((f) => f.ref), ['db-job:codex-build-retention', 'db-job:other']);
  assert.match(out[0].line, /canceling statement/);
});

test('only builds past the publish and not older than the watch are checked', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  const b = (id: string, finalized_at: string) => ({ id, channel: 'LIVE', patch: '4.11', finalized_at });
  const h = { ...base, live_builds: [b('fresh', '2026-12-25T11:00:00Z'), b('due', '2026-12-25T09:00:00Z'), b('old', '2026-12-01T09:00:00Z')] };
  assert.deepEqual(buildsToCheck(h, now).map((x) => x.id), ['due']);
  assert.equal(publishedFiles('due')[0].path, 'codex-locale/due/en/index.json');
  assert.equal(publishFinding(h.live_builds[1], ['englische Spieltexte']).ref, 'codex-publish:due');
});
