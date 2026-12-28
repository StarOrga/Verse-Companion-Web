import type { VerseNewsItem } from './news.service';
import type { VerseEvent } from './news-events';
import { familyIngame, isIngameEvent } from './event-venue';
import { eventReward, isStoreOffer, itemReward } from './news-rewards';

/*
 * The tags a news post or an event wears, the same on every news surface: hub
 * accordion, stream card, stage, detail view, event cards (feedback #461, #462,
 * #471, reduced in #535). Three tags, two questions:
 *
 * - `ingame`: is there something to do in the game itself? Said only when yes;
 *   no counter-tag ("Online", "Stream"), the missing tag already says it;
 * - `reward`: does it hand out something for free? One wording wherever the item
 *   lands (in game, web hangar, Twitch) — how to get it is in the post;
 * - `store`: a paid offer in the RSI pledge store, so it never reads as a reward.
 *
 * Pure: no Angular, no I/O.
 */

export type NewsTag = 'ingame' | 'reward' | 'store';

/**
 * A post's tags. `ingame` needs a reward that is earned in the game: an article
 * about a ship is no call to log in. A known family overrules the text — the
 * Luminalia calendar gives in-game items, but is opened on the website.
 */
export function newsTags(item: Pick<VerseNewsItem, 'title' | 'summary' | 'channel' | 'reward'>): readonly NewsTag[] {
  const reward = itemReward(item);
  if (!reward) return isStoreOffer(item) ? ['store'] : [];
  const ingame = reward !== 'account' && familyIngame(item.title ?? '') !== false;
  return ingame ? ['ingame', 'reward'] : ['reward'];
}

/** An event's tags: `ingame` when it is played in the game, `reward` when it or a post naming it hands something out. */
export function eventTags(event: Pick<VerseEvent, 'name' | 'kind' | 'freeFly' | 'summary'>, news: readonly VerseNewsItem[] = []): readonly NewsTag[] {
  const tags: NewsTag[] = [];
  if (isIngameEvent(event, news)) tags.push('ingame');
  if (eventReward(event, news)) tags.push('reward');
  return tags;
}
