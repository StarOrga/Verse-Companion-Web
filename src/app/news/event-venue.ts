import type { VerseNewsItem } from './news.service';
import { eventStem, type VerseEvent } from './news-events';

/*
 * Where an event takes place (feedback #471): an event among the hub's news
 * rows was tagged "Ingame" whatever it was, so Luminalia — a website gift
 * calendar, Twitch Drops and a screenshot contest — read as something to do in
 * the game. The tag now names the place:
 *
 * - `ingame`: you play it in the game (expo halls, Free Fly, missions, an
 *   in-game hunt);
 * - `stream`: you watch it (a showcase broadcast, Twitch Drops streams);
 * - `online`: it happens on the RSI website or around it (gift calendar,
 *   contest, community vote);
 * - null: nothing says where — the neutral "Event" tag, never a guess.
 *
 * The data is thin: an `sc_events` row carries a name, a kind, a free-fly flag
 * and a family-level summary (supabase/functions/sc-events-sync/matcher.ts
 * FAMILIES). So known families get an explicit place, and anything else reads
 * the signals in its name, summary and the titles + teasers of the news posts
 * that name it.
 *
 * Pure: no Angular, no I/O.
 */

export type EventVenue = 'ingame' | 'stream' | 'online';

/**
 * Known families, first match wins. Keep in step with FAMILIES in
 * sc-events-sync/matcher.ts when a family is added there.
 */
const FAMILY_VENUES: readonly (readonly [RegExp, EventVenue | null])[] = [
  // Ship expos: the halls stand in the game, with a Free Fly.
  [/\b(?:invictus|defensecon|intergalactic aerospace expo|iae|captains of industry|fleet week)\b/i, 'ingame'],
  [/\bfree[- ]fly\b/i, 'ingame'],
  // The gift calendar is on the RSI website, the sweaters are Twitch Drops, the prizes come from a contest.
  [/\bluminalia\b/i, 'online'],
  // A red-envelope hunt in the landing zones.
  [/\bred festival\b/i, 'ingame'],
  // The Guide System runs in the game.
  [/\bfoundation festival\b/i, 'ingame'],
  // A contested location in Pyro.
  [/\bjump ?town\b/i, 'ingame'],
  // A vote on the website.
  [/\bship showdown\b/i, 'online'],
  // A broadcast (and a convention hall far from most viewers).
  [/\bcitizencon\b/i, 'stream'],
];

/** Something you do in the game itself. */
const INGAME_SIGNALS: readonly RegExp[] = [
  /\bin-?game\b/i,
  /\bin the (?:'|’)?verse\b/i,
  /\blanding zones?\b/i,
  /\b(?:missions?|contracts?)\b/i,
  /\bfree[- ]fly\b/i,
  /\bexpo halls?\b/i,
  /\bred envelopes?\b/i,
  /\bguide system\b/i,
  /\b(?:log ?in|jump in|hop in) (?:to|and)\b/i,
  /\b(?:stanton|pyro|nyx)\b/i,
];

/** Something you watch. */
const STREAM_SIGNALS: readonly RegExp[] = [
  /\btwitch\b/i,
  /\b(?:live ?)?streams?\b/i,
  /\bbroadcast\b/i,
  /\bshowcase\b/i,
  /\bkeynote\b/i,
  /\bpanels?\b/i,
];

/** Something on the RSI website or the community around it. */
const ONLINE_SIGNALS: readonly RegExp[] = [
  /\b(?:gift |advent )?calendar\b/i,
  /\bcontests?\b/i,
  /\bsweepstakes?\b/i,
  /\bgiveaways?\b/i,
  /\b(?:community )?vot(?:e|es|ing)\b/i,
  /\bwebsite\b/i,
  /\bweb ?hangar\b/i,
  /\bspectrum\b/i,
];

const hits = (patterns: readonly RegExp[], text: string) => patterns.some((p) => p.test(text));

/** A Twitch Drops post calls its sweater an "in-game item", yet nothing is done in the game: it never counts as an in-game signal. */
const DROPS_POST = /\btwitch drops?\b/i;

/**
 * The text one event says about itself: its name, summary and the news posts that name it.
 * `forIngame` leaves the Twitch Drops posts out (see {@link DROPS_POST}).
 */
function eventText(event: Pick<VerseEvent, 'name' | 'summary'>, news: readonly Pick<VerseNewsItem, 'title' | 'summary'>[], forIngame: boolean): string {
  const parts = [event.name, event.summary?.en ?? ''];
  const stem = eventStem(event.name);
  if (stem.length >= 4) {
    for (const n of news) {
      const title = n.title ?? '';
      if (!title.toLowerCase().includes(stem)) continue;
      if (forIngame && DROPS_POST.test(title)) continue;
      parts.push(title, n.summary ?? '');
    }
  }
  return parts.join('\n');
}

/**
 * Where an event takes place, or null when nothing says so. Order: a known
 * family; a playable kind (expo, Free Fly); a showcase is watched; then the
 * signals — in game first (an event you play that also has Twitch Drops is
 * still an in-game event), then stream, then website.
 */
export function eventVenue(
  event: Pick<VerseEvent, 'name' | 'kind' | 'freeFly' | 'summary'>,
  news: readonly Pick<VerseNewsItem, 'title' | 'summary'>[] = [],
): EventVenue | null {
  const name = event.name ?? '';
  const family = FAMILY_VENUES.find(([p]) => p.test(name));
  if (family) return family[1];
  if (event.kind === 'expo' || event.kind === 'free-fly' || event.freeFly) return 'ingame';
  if (event.kind === 'showcase') return 'stream';
  if (hits(INGAME_SIGNALS, eventText(event, news, true))) return 'ingame';
  const text = eventText(event, news, false);
  if (hits(STREAM_SIGNALS, text)) return 'stream';
  if (hits(ONLINE_SIGNALS, text)) return 'online';
  return null;
}

/** The tag an event row wears (`sc-reward-badge` kind): `event` stays the in-game one, its i18n keys keep their meaning. */
export type EventBadge = 'event' | 'eventStream' | 'eventOnline' | 'eventOther';

const BADGES: Readonly<Record<EventVenue, EventBadge>> = { ingame: 'event', stream: 'eventStream', online: 'eventOnline' };

export function eventBadge(venue: EventVenue | null): EventBadge {
  return venue ? BADGES[venue] : 'eventOther';
}
