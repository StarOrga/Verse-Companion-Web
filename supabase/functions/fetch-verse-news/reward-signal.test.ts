// Tests for reward-signal.ts — `node --test reward-signal.test.ts` (Node 24 type stripping).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rewardOf, rewardOfPost } from './reward-signal.ts';

test('in-game gifts are ingame', () => {
  assert.equal(rewardOf('Luminalia 2956', 'Open the daily gift calendar in Lorville and collect free presents.'), 'ingame');
  assert.equal(rewardOf('Red Festival 2956', 'Hunt for red envelopes across Stanton.'), 'ingame');
  assert.equal(rewardOf('Foundation Festival', 'New players earn exclusive rewards through the Guide System.'), 'ingame');
});

test('account-side rewards are account', () => {
  assert.equal(rewardOf('Twitch Drops: RSI Discovery Month'), 'account');
  assert.equal(rewardOf('Holiday gift', 'Use the promo code below and redeem it on your account.'), 'account');
  assert.equal(rewardOf('Screenshot Contest', 'The grand prize is a Cutlass Black ship package.'), 'account');
  assert.equal(rewardOf('Anniversary', 'A free hangar flair has been added to all accounts.'), 'account');
});

test('both kinds named → both', () => {
  assert.equal(rewardOf('Luminalia 2956', 'Collect daily gifts in game. Twitch Drops add a paint to your account.'), 'both');
});

test('sales, round-ups and plain articles are not rewards', () => {
  assert.equal(rewardOf('Monthly Store Bundle 2026', 'Get the bundle in the pledge store.'), null);
  assert.equal(rewardOf('This Week in Star Citizen', 'Twitch Drops continue this week.'), null);
  assert.equal(rewardOf('Star Citizen Monthly Report: November 2026', 'Event rewards were reworked.'), null);
  assert.equal(rewardOf('RSI Constellation Mk V Centaurus', 'A new ship joins the fleet.'), null);
  assert.equal(rewardOf(''), null);
});

test('rewardOfPost falls back to known reward titles when the text is silent', () => {
  assert.equal(rewardOfPost('Luminalia 2956 - Glow & Behold', 'Let the ceremonial lamps burn bright.'), 'ingame');
  assert.equal(rewardOfPost('Luminalia 2956 Spirit of Tsikti Efanga Contest', ''), 'account');
  assert.equal(rewardOfPost('Luminalia 2956 Contest Winners', ''), null);
  assert.equal(rewardOfPost('Day of the Vara 2956', ''), null);
});
