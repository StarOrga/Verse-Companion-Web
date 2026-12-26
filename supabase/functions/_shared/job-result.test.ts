import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failedCompletely } from './job-result.ts';
import { buildCronRun } from './posthog.ts';
import { teaserPart } from '../patch-teaser/_sweep.ts';
import { runStatus } from '../sc-events-sync/run-status.ts';

test('only a run without any success is a failure', () => {
  assert.equal(failedCompletely(['failed', 'failed']), true);
  assert.equal(failedCompletely(['failed', 'idle']), true);
  assert.equal(failedCompletely(['failed', 'ok']), false);
  assert.equal(failedCompletely(['idle', 'ok']), false);
  assert.equal(failedCompletely(['idle']), false);
  assert.equal(failedCompletely([]), false, 'nothing to do is a healthy run');
});

test('patch-teaser: a patch without a note yet is no failure, a model that answers nothing is', () => {
  assert.equal(failedCompletely(['no_note'].map(teaserPart)), false);
  assert.equal(failedCompletely(['model_failed', 'model_failed'].map(teaserPart)), true);
  assert.equal(failedCompletely(['model_failed', 'generated'].map(teaserPart)), false);
});

test('sc-events-sync: a run that read nothing or broke is a 5xx, a degraded one with posts is not', () => {
  assert.equal(runStatus('failed', false), 500);
  assert.equal(runStatus('degraded', true), 502);
  assert.equal(runStatus('degraded', false), 200);
  assert.equal(runStatus('ok', false), 200);
});

test('the cron monitor sees those answers as failed runs', () => {
  assert.equal(buildCronRun('x', 502, 1).properties.ok, false);
  assert.equal(buildCronRun('x', 200, 1).properties.ok, true);
});
