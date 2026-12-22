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

test('the website gift calendar is an account reward (feedback #462)', () => {
  // RSI's own teaser for Luminalia 2956 (og:description of /comm-link/transmission/21461).
  assert.equal(rewardOf('Holiday', 'Celebrate Luminalia 2956 by unwrapping a new gift every day from December 10 through 22.'), 'account');
  // Luminalia 2955 / 2953 / 2951 bodies.
  assert.equal(rewardOf('Holiday', 'Starting on December 10 and ending on December 22, all citizens can open a daily Luminalia-themed surprise.'), 'account');
  assert.equal(rewardOf('Holiday', 'Click on the Calendar for a carefully-wrapped Luminalia gift.'), 'account');
  assert.equal(rewardOf('Holiday', 'Click below for today’s gift, and we’ll see you tomorrow.'), 'account');
  assert.equal(rewardOf('Holiday', 'Visit this section and click on the link below to receive a small gift every day.'), 'account');
  assert.equal(rewardOf('Holiday', 'Once redeemed, you can view your rewards in your web hangar.'), 'account');
  assert.equal(rewardOf('Holiday', 'Open the Advent Calendar each morning.'), 'account');
});

test('in-game gift hunts are ingame', () => {
  assert.equal(rewardOf('Holiday', 'In-game you’ll find festive presents scattered around the landing zones.'), 'ingame');
  assert.equal(rewardOf('Holiday', 'Look for hidden gift-boxes around every landing zone.'), 'ingame');
  // A contest rule about filming an in-game exchange of gifts hands nothing out in game.
  assert.equal(rewardOf('Holiday', 'Entries must feature an in-game exchange of Luminalia gifts.'), null);
});

test('rewardOfPost joins the text with what a known reward title always carries', () => {
  // The hub excerpt says nothing; Luminalia always has in-game gifts AND the website calendar (#462).
  assert.equal(rewardOfPost('Luminalia 2956 - Glow & Behold', 'Let the ceremonial lamps burn bright.'), 'both');
  // A body naming only the in-game gifts no longer hides the account half.
  assert.equal(rewardOfPost('Luminalia 2955', 'Gift boxes all the way! Box off a gift-courier mission.'), 'both');
  assert.equal(rewardOfPost('Twitch Drops: Luminalia 2956', ''), 'account');
  // The drop is an "in-game item" claimed to the account: still account only.
  assert.equal(rewardOfPost('Twitch Drops: Luminalia 2956', 'Watching unlocks the associated in-game item, claimed to your account.'), 'account');
  // Subscriber flair is a paid perk, not a free reward.
  assert.equal(rewardOfPost('December 2026 Subscriber Promotions', 'IN-GAME REWARDS (FLAIR) Have fun with this month’s flair.'), null);
  assert.equal(rewardOfPost('Luminalia 2954 Referral Bonus', ''), 'account');
  assert.equal(rewardOfPost('Red Festival 2956', ''), 'ingame');
  assert.equal(rewardOfPost('Alpha 4.10.2: RSI Discovery Month', ''), 'ingame');
  assert.equal(rewardOfPost('Twitch Drops: RSI Discovery Month', ''), 'account');
  assert.equal(rewardOfPost('Luminalia 2956 Spirit of Tsikti Efanga Contest', ''), 'account');
  assert.equal(rewardOfPost('Luminalia 2956 Contest Winners', ''), null);
  assert.equal(rewardOfPost('Day of the Vara 2956', ''), null);
});

test('the Jump Point magazine is never a reward, even when its cover names Luminalia (feedback #500)', () => {
  const jp = 'Jump Point Now Available! - ISSUE: 14 06 - It’s Beginning to Look Like Luminalia';
  assert.equal(rewardOfPost(jp, 'Subscribers, the latest issue of Jump Point is now available. Collect free presents in game.'), null);
  assert.equal(rewardOfPost('Jump Point Now Available!', ''), null);
  // The event itself stays a true positive.
  assert.equal(rewardOfPost('Luminalia 2956 - Glow & Behold', ''), 'both');
});
