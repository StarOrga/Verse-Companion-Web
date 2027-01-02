// node --test supabase/functions/posthog-signal/_refusals.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REFUSAL_MIN_SLOTS, REFUSAL_QUERY, REFUSAL_REF, refusalFinding } from './_refusals.ts';

const URL_ = 'https://eu.posthog.com/project/1/activity/explore';
const LAST = '2027-01-01T17:40:00.000000Z';

test('one outage is no finding, however many packages it refused', () => {
  assert.equal(refusalFinding([[0, 0, [], null]], URL_), null);
  assert.equal(refusalFinding([[1, 4, ['timeout'], LAST]], URL_), null);
  assert.equal(refusalFinding([[REFUSAL_MIN_SLOTS - 1, 8, ['timeout'], LAST]], URL_), null);
  assert.equal(refusalFinding([], URL_), null);
});

test('refusals spread over the day become one finding with the reasons', () => {
  const f = refusalFinding([[REFUSAL_MIN_SLOTS, 5, ['timeout', 'analytics HTTP 502'], LAST]], URL_);
  assert.equal(f.ref, REFUSAL_REF);
  assert.equal(f.lastSeen, '2027-01-01T17:40:00.000Z');
  assert.match(f.body, /Ablehnungen: 5/);
  assert.match(f.body, /timeout \| analytics HTTP 502/);
  assert.ok(f.body.includes(URL_) && f.line.includes(URL_));
});

test('the query reads the event ingest-skins sends', () => {
  assert.match(REFUSAL_QUERY, /event = 'server:storage_refusal'/);
});
