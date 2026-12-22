// --------------------- Reward signal (feedback #461) ---------------------
// Flags a news post that hands the player something for free, so the client can
// mark it as "don't miss this":
//
//   ingame  — collected inside the game: event gifts and gift boxes in the
//             landing zones, red envelopes, mission / event rewards, loot;
//   account — lands on the RSI account / hangar outside the game: Twitch Drops,
//             redeemable codes, referral bonuses, contest prizes, free pledge items
//             (Luminalia's daily gift calendar on the RSI website, #462);
//   both    — the post names both kinds.
//
// Keyword heuristic over title + body, deliberately conservative: a sale is not a
// reward ("Monthly Store Bundle", "Ship sale", "warbond"), so a post that only
// talks about buying never gets the flag. Weekly round-ups (TWISC, monthly report,
// roadmap roundup) name everything in passing and are never flagged.
//
// Mirrored for the client in src/app/news/news-rewards.ts — keep the two in sync.
// Pure, erasable TS: runs on Edge and under `node --test reward-signal.test.ts`.

export type RewardKind = 'ingame' | 'account' | 'both';

/** Things that land on the RSI account / in the hangar, outside the game. */
const ACCOUNT_PATTERNS: readonly RegExp[] = [
  /\btwitch drops?\b/i,
  /\b(?:redeem(?:able)?|promo) codes?\b/i,
  /\bredeem (?:it|them|the code|your)\b/i,
  /\breferral (?:bonus|reward|program|contest)\b/i,
  /\b(?:added|delivered|granted|awarded) to (?:your|all|every) (?:rsi )?(?:accounts?|hangars?)\b/i,
  /\b(?:in|to) your (?:rsi )?(?:account|hangar)\b.{0,60}\bfree\b|\bfree\b.{0,60}\b(?:in|to) your (?:rsi )?(?:account|hangar)\b/i,
  /\bfree (?:pledge|hangar|account) (?:items?|rewards?|flair)\b/i,
  /\b(?:hangar|account) (?:flair|gift|reward)s?\b/i,
  /\bgiveaways?\b/i,
  // Contest prizes are pledge items that land on the winner's account.
  /\b(?:grand )?prizes?\b.{0,80}\b(?:ships?|pledges?|paints?|game packages?|store credit)\b/i,
  /\bwinners? (?:will )?(?:receive|get|win)\b/i,
  // The website gift calendar (feedback #462): "unwrapping a new gift every day", "a daily
  // Luminalia-themed surprise", "Click on the Calendar for a … gift" — it lands in the web hangar.
  /\badvent calendar\b/i,
  /\b(?:a|one) (?:new |small |daily |free )?(?:gift|surprise|present)\b.{0,20}\b(?:every|each) day\b/i,
  /\bdaily (?:[\w'’-]+[- ]themed )?surprises?\b/i,
  /\bclick (?:on |below )?(?:the )?(?:calendar|below|here|link)\b.{0,60}\b(?:gifts?|surprises?|presents?)\b/i,
  /\bweb ?hangar\b/i,
  /\b(?:available|free) to (?:redeem|claim)\b/i,
];

/** Things collected inside the game. */
const INGAME_PATTERNS: readonly RegExp[] = [
  /\bin-?game (?:rewards?|gifts?|items?|loot)\b/i,
  /\b(?:gift|reward)s?[- ](?:calendar|boxe?s?|crates?|packages?)\b/i,
  // "In-game you'll find festive presents scattered around Stanton's landing zones" (Luminalia 2953).
  /\bin-?game,? you(?:'|’)ll (?:find|collect|receive|get|earn)\b/i,
  /\bdaily (?:gifts?|rewards?)\b/i,
  /\bred envelopes?\b/i,
  /\b(?:event|mission|contract|participation|login) rewards?\b/i,
  /\b(?:earn|unlock|collect|claim|receive|get) (?:a |an |the |some |your )?(?:exclusive |free |unique |special )?(?:rewards?|gifts?|presents?|loot)\b/i,
  /\bfree (?:in-?game )?(?:items?|gifts?|paints?|livery|liveries|armou?r|helmets?|weapons?|presents?)\b/i,
];

/** A post about buying is not a reward, whatever it hands out on the side. */
const SALE_ONLY = /\b(?:store bundle|ship sale|warbond|concept sale|on sale|pledge store|limited sale|subscriber store|subscriber promotions?)\b/i;

/**
 * Titles that name rewards in passing but are lists of everything (they would flag every week),
 * and the subscriber magazine: "Jump Point Now Available! - ISSUE: 14 06 - It's Beginning to Look
 * Like Luminalia" names the event in its cover line and hands out nothing (feedback #500).
 */
const NOT_A_REWARD_POST = /\b(?:monthly report|roadmap roundup|patch notes?|this week in star citizen|inside star citizen|star citizen live|jump point (?:now available|issue)|issue:? ?\d{1,2}[ .-]?\d{2})\b/i;

const anyMatch = (patterns: readonly RegExp[], text: string) => patterns.some((p) => p.test(text));

/** Reward kind named by a post's title and body text, or null. */
export function rewardOf(title: string, body = ''): RewardKind | null {
  const t = title ?? '';
  if (!t || NOT_A_REWARD_POST.test(t)) return null;
  const text = `${t}\n${body ?? ''}`.slice(0, 60000);
  const account = anyMatch(ACCOUNT_PATTERNS, text);
  const ingame = anyMatch(INGAME_PATTERNS, text);
  if (!account && !ingame) return null;
  // A sale post whose title names no reward itself stays unflagged ("Monthly Store Bundle … free gift with purchase").
  if (SALE_ONLY.test(t) && !anyMatch(ACCOUNT_PATTERNS, t) && !anyMatch(INGAME_PATTERNS, t)) return null;
  return account && ingame ? 'both' : account ? 'account' : 'ingame';
}

/**
 * Recurring titles that always hand out free items, whatever the text says — a hub
 * excerpt ("Let the ceremonial lamps burn bright.") says nothing, and a body that
 * names only the in-game gifts would hide the other half. First match wins.
 */
const REWARD_TITLES: readonly (readonly [RegExp, RewardKind])[] = [
  // An event's contest ("Luminalia 2956 Spirit of … Contest") pays out pledge prizes, not the event's gifts.
  [/\b(?:contest|sweepstakes?|giveaway)\b/i, 'account'],
  // Before the event names: "Twitch Drops: Luminalia 2956" is the drops, not the whole event.
  [/\btwitch drops?\b/i, 'account'],
  [/\breferral (?:bonus|program|contest)\b/i, 'account'],
  // Every Luminalia since 2951: gift boxes in the landing zones in game plus the daily gift
  // calendar on the RSI website, whose items land in the web hangar (feedback #462).
  [/\bluminalia\b/i, 'both'],
  [/\bred festival\b/i, 'ingame'],
  // Contracts across Stanton fill career tracks that pay out paints, components and armour (feedback #535).
  [/\bdiscovery month\b/i, 'ingame'],
];

/** Titles that name a reward event but only report on it afterwards. */
const AFTERMATH = /\b(?:winners?|results|recap|wrap[- ]?up)\b/i;

/** Merge two kinds: account + ingame = both. */
export function joinKinds(a: RewardKind | null, b: RewardKind | null): RewardKind | null {
  if (!a || !b) return a ?? b;
  return a === b ? a : 'both';
}

/** The kind a known reward title always carries, or null. */
function titleReward(title: string): RewardKind | null {
  if (!title || NOT_A_REWARD_POST.test(title) || AFTERMATH.test(title)) return null;
  return REWARD_TITLES.find(([p]) => p.test(title))?.[1] ?? null;
}

/** A Twitch Drops post: its "in-game item" is claimed to the RSI account, nothing is collected in game. */
const DROPS_TITLE = /\btwitch drops?\b/i;

/** {@link rewardOf} joined with what a known reward title always hands out. */
export function rewardOfPost(title: string, body = ''): RewardKind | null {
  if (title && DROPS_TITLE.test(title) && !NOT_A_REWARD_POST.test(title) && !AFTERMATH.test(title)) return 'account';
  return joinKinds(rewardOf(title, body), titleReward(title));
}
