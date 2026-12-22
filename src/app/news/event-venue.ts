import type { VerseNewsItem } from './news.service';
import { eventStem, type VerseEvent } from './news-events';

/*
 * Is an event played in the game (feedback #471, #535)? Only such an event wears
 * the "Ingame" tag. One that happens elsewhere — a website gift calendar, a
 * contest, a community vote, a broadcast — wears no place tag at all: the missing
 * "Ingame" already says so, and so does one whose place nothing names.
 *
 * The data is thin: an `sc_events` row carries a name, a kind, a free-fly flag
 * and a family-level summary (supabase/functions/sc-events-sync/matcher.ts
 * FAMILIES). So known families get an explicit answer, and anything else reads
 * the signals in its name, summary and the titles + teasers of the news posts
 * that name it.
 *
 * Pure: no Angular, no I/O.
 */

/**
 * Known families, first match wins: true = you play it in the game. Keep in step
 * with FAMILIES in sc-events-sync/matcher.ts when a family is added there.
 */
const FAMILY_INGAME: readonly (readonly [RegExp, boolean])[] = [
  // Ship expos: the halls stand in the game, with a Free Fly.
  [/\b(?:invictus|defensecon|intergalactic aerospace expo|iae|captains of industry|fleet week)\b/i, true],
  [/\bfree[- ]fly\b/i, true],
  // The gift calendar is on the RSI website, the sweaters are Twitch Drops, the prizes come from a contest.
  [/\bluminalia\b/i, false],
  // A red-envelope hunt in the landing zones.
  [/\bred festival\b/i, true],
  // The Guide System runs in the game.
  [/\bfoundation festival\b/i, true],
  // Contracts across Stanton fill career tracks with rewards (feedback #535's example of an in-game event).
  [/\bdiscovery month\b/i, true],
  // A contested location in Pyro.
  [/\bjump ?town\b/i, true],
  // A vote on the website.
  [/\bship showdown\b/i, false],
  // A broadcast (and a convention hall far from most viewers).
  [/\bcitizencon\b/i, false],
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

/** A Twitch Drops post calls its sweater an "in-game item", yet nothing is done in the game: it never counts as an in-game signal. */
const DROPS_POST = /\btwitch drops?\b/i;

/** What a known event family in a title says about the place: true / false, or null for no known family. */
export function familyIngame(title: string): boolean | null {
  return FAMILY_INGAME.find(([p]) => p.test(title ?? ''))?.[1] ?? null;
}

/** The text one event says about itself: its name, summary and the news posts that name it (no Twitch Drops). */
function eventText(event: Pick<VerseEvent, 'name' | 'summary'>, news: readonly Pick<VerseNewsItem, 'title' | 'summary'>[]): string {
  const parts = [event.name, event.summary?.en ?? ''];
  const stem = eventStem(event.name);
  if (stem.length >= 4) {
    for (const n of news) {
      const title = n.title ?? '';
      if (!title.toLowerCase().includes(stem) || DROPS_POST.test(title)) continue;
      parts.push(title, n.summary ?? '');
    }
  }
  return parts.join('\n');
}

/**
 * True when an event is played in the game. Order: a known family; a playable
 * kind (expo, Free Fly); a showcase is watched; then the signals in its texts.
 */
export function isIngameEvent(
  event: Pick<VerseEvent, 'name' | 'kind' | 'freeFly' | 'summary'>,
  news: readonly Pick<VerseNewsItem, 'title' | 'summary'>[] = [],
): boolean {
  const family = familyIngame(event.name);
  if (family !== null) return family;
  if (event.kind === 'expo' || event.kind === 'free-fly' || event.freeFly) return true;
  if (event.kind === 'showcase') return false;
  const text = eventText(event, news);
  return INGAME_SIGNALS.some((p) => p.test(text));
}
