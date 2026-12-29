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

test('the size finding names the real limits, not a write stop', () => {
  const [f] = databaseFindings({ ...base, db_bytes: 470 * MB, open_uploads: [] });
  assert.match(f.body, /402/);
  assert.match(f.body, /95 % der 2 GB/);
  assert.doesNotMatch(f.body, /keine Änderungen mehr|Upload/);
});

test('the size finding names an upload that is not finalized', () => {
  const [f] = databaseFindings({ ...base, db_bytes: 470 * MB, open_uploads: [
    { id: 'x', channel: 'LIVE', patch: '5.0.0', started_at: '2026-12-29T01:03:11Z' },
  ] });
  assert.match(f.body, /nicht abgeschlossener Daten-Upload/);
  assert.match(f.body, /5.0.0 LIVE/);
  assert.match(f.line, /5.0.0 LIVE/);
  assert.deepEqual(databaseFindings({ ...base, open_uploads: [{ id: 'x', channel: 'LIVE', patch: '5.0.0', started_at: '' }] }), []);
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
