// `node --test reward-window.test.ts` (Node 24 type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewardWindow } from './reward-window.ts';

test('reads the run of the Luminalia posts from their own wording (feedback #535)', () => {
  // og:description of /comm-link/transmission/21461.
  assert.deepEqual(
    rewardWindow('Celebrate Luminalia 2956 by unwrapping a new gift every day from December 10 through 22, counting down.', '2026-12-08T17:00:00Z'),
    { start: '2026-12-10', end: '2026-12-22' });
  // Teaser of /comm-link/transmission/21470: over the turn of the year.
  assert.deepEqual(
    rewardWindow('From December 10 to January 2 , celebrate the season by watching any Drops-enabled stream.', '2026-12-01T17:00:00Z'),
    { start: '2026-12-10', end: '2027-01-02' });
});

test('no window without a plausible range', () => {
  assert.equal(rewardWindow('Free paint for everyone.', '2026-12-01T17:00:00Z'), undefined);
  assert.equal(rewardWindow('Starts December 10.', '2026-12-01T17:00:00Z'), undefined);
  assert.equal(rewardWindow('Last run: October 1 to October 9, 2026.', '2026-12-01T17:00:00Z'), undefined);
  assert.equal(rewardWindow('Valid January 1, 2027 to December 31, 2027.', '2026-12-20T17:00:00Z'), undefined);
  assert.equal(rewardWindow('December 10 to 22', 'garbage'), undefined);
});
