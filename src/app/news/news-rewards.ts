import type { VerseNewsItem } from './news.service';
import { eventStem, type VerseEvent } from './news-events';

/*
 * Reward marker for Verse News and the event teasers (feedback #461): a post or
 * event that hands the player something for free — in game (event gifts, red
 * envelopes, mission rewards) or on the RSI account (Twitch Drops, codes,
 * contest prizes, free pledge items) — is marked so nobody misses it.
 *
 * The feed carries the server's verdict (`VerseNewsItem.reward`, classified on
 * the whole article body by supabase/functions/fetch-verse-news/reward-signal.ts).
 * The classifier below is a MIRROR of that file — keep the two in sync — used
 * for a cached feed from before the field existed and for the event timeline,
 * whose rows only carry a name and a summary.
 *
 * Pure: no Angular, no I/O.
 */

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
];

/** Things collected inside the game. */
const INGAME_PATTERNS: readonly RegExp[] = [
  /\bin-?game (?:rewards?|gifts?|items?|loot)\b/i,
  /\b(?:gift|reward)s? (?:calendar|boxe?s?|crates?|packages?)\b/i,
  /\bdaily (?:gifts?|rewards?)\b/i,
  /\bred envelopes?\b/i,
  /\b(?:event|mission|contract|participation|login) rewards?\b/i,
  /\b(?:earn|unlock|collect|claim|receive|get) (?:a |an |the |some |your )?(?:exclusive |free |unique |special )?(?:rewards?|gifts?|presents?|loot)\b/i,
  /\bfree (?:in-?game )?(?:items?|gifts?|paints?|livery|liveries|armou?r|helmets?|weapons?|presents?)\b/i,
];

/** A post about buying is not a reward, whatever it hands out on the side. */
const SALE_ONLY = /\b(?:store bundle|ship sale|warbond|concept sale|on sale|pledge store|limited sale|subscriber store)\b/i;

/** Titles that name rewards in passing but are lists of everything (they would flag every week). */
const NOT_A_REWARD_POST = /\b(?:monthly report|roadmap roundup|patch notes?|this week in star citizen|inside star citizen|star citizen live)\b/i;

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

/** Recurring titles that always hand out free items, for posts whose text says too little (a hub excerpt). */
const REWARD_TITLES: ReadonlyArray<readonly [RegExp, RewardKind]> = [
  // First: an event's contest ("Luminalia 2956 Spirit of … Contest") pays out pledge prizes, not the event's gifts.
  [/\b(?:contest|sweepstakes?|giveaway)\b/i, 'account'],
  [/\bluminalia\b/i, 'ingame'],
  [/\bred festival\b/i, 'ingame'],
  [/\btwitch drops?\b/i, 'account'],
];

/** Titles that name a reward event but only report on it afterwards. */
const AFTERMATH = /\b(?:winners?|results|recap|wrap[- ]?up)\b/i;

/** {@link rewardOf}, falling back to the known reward titles when the text is silent. */
export function rewardOfPost(title: string, body = ''): RewardKind | null {
  const direct = rewardOf(title, body);
  if (direct) return direct;
  if (!title || NOT_A_REWARD_POST.test(title) || AFTERMATH.test(title)) return null;
  return REWARD_TITLES.find(([p]) => p.test(title))?.[1] ?? null;
}

/** The reward a feed item names: the server's verdict, else the mirror on title + teaser. */
export function itemReward(item: Pick<VerseNewsItem, 'title' | 'summary' | 'channel' | 'reward'>): RewardKind | null {
  if (item.channel === 'patch' || item.channel === 'status') return null;
  // The server read the whole body; the mirror on title + teaser can only agree, so it fills a cached old feed.
  return item.reward ?? rewardOfPost(item.title, item.summary ?? '');
}

/** Merge two kinds: account + ingame = both. */
function joinKinds(a: RewardKind | null, b: RewardKind | null): RewardKind | null {
  if (!a || !b) return a ?? b;
  return a === b ? a : 'both';
}

/**
 * The reward an event hands out: what its own name and summary say ("daily gift
 * calendar"), joined with every reward-flagged post in the feed that names it
 * ("Twitch Drops: Luminalia 2956" adds the account side to Luminalia's gifts).
 */
export function eventReward(event: Pick<VerseEvent, 'name' | 'summary'>, news: readonly VerseNewsItem[] = []): RewardKind | null {
  let kind = rewardOfPost(event.name, event.summary.en);
  const stem = eventStem(event.name);
  if (stem.length < 4) return kind;
  for (const n of news) {
    if (!(n.title ?? '').toLowerCase().includes(stem)) continue;
    kind = joinKinds(kind, itemReward(n));
    if (kind === 'both') break;
  }
  return kind;
}
