/**
 * Release rules of the headless feedback runbook (docs/routine/tasks/scc-feedback-headless/SKILL.md).
 *
 * Why: on 2026-12-13 the runbook told the run to merge "WITH `tag: v<version>`" without any version
 * bump, so the run tagged #1388–#1400 as alpha/v0.318.8–0.318.17 on an unchanged package.json
 * (0.318.7). The next real bump then landed on a version whose tag already named another merge and
 * shipped untagged (#1401, realigned in #1402). These checks keep STEP 4 bumping before it merges
 * and keep the tag coming from package.json, never from a number the run picks.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const runbook = readFileSync(join(REPO, 'docs', 'routine', 'tasks', 'scc-feedback-headless', 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
const step4 = runbook.slice(runbook.indexOf('STEP 4'), runbook.indexOf('STEP 5'));

test('STEP 4 exists and ends before STEP 5', () => {
  assert.ok(step4.length > 200, 'STEP 4 not found');
});

test('every merge is preceded by a version bump', () => {
  const bump = step4.search(/ship_version_bump/);
  const merge = step4.search(/squash-merge via the `ship_release`/);
  assert.ok(bump >= 0, 'STEP 4 must call ship_version_bump');
  assert.ok(merge > bump, 'the bump must come before the merge');
  assert.match(step4, /CHANGELOG entry/, 'the bump comes with a CHANGELOG entry (version-consistent check)');
});

test('the merge never passes its own tag', () => {
  assert.doesNotMatch(step4, /WITH `tag: v<version>`/);
  assert.match(step4, /WITHOUT `tag`/);
  assert.match(step4, /bump: "patch"/);
});

test('an existing tag on another commit is never answered with a new number', () => {
  assert.match(step4, /Present on ANOTHER commit ⇒ step 1c was skipped: tag nothing/);
});
