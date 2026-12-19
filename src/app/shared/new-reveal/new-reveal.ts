/**
 * The cinematic "what's new" reveal (admin feedback #508), shared by the gallery,
 * the patch news overview and the news stream. Pure planning: which items enter
 * when, which carry the accent mark, which announcement words play when. The
 * overlay is `<sc-new-reveal>`, an item's entrance the `scRevealItem` directive,
 * the "last seen" mark per area `NewSeenStore`.
 *
 * An announced phase is a veil with a word ("Neu in der Galerie") and a count; an
 * empty phase is skipped (no word without items behind it) and the timeline
 * closes up. Items outside every phase arrive unannounced, staggered and capped,
 * or not at all when the caller only reveals the new ones (`stageRest: false`).
 */

/** "Neu" = published within this many days and after the area's last-seen mark. */
export const REVEAL_WINDOW_DAYS = 14;
/** Length of an announced phase (veil + word + count), ms. */
export const REVEAL_PHASE_MS = 1300;
/** Item entrance animation, ms. */
export const REVEAL_ITEM_IN_MS = 520;
/** How long the accent mark of an announced item glows, ms. */
export const REVEAL_MARK_MS = 1200;
/** First announced item starts this long into its phase (the word lands first), ms. */
const PHASE_ITEM_LEAD_MS = 260;
/** Stagger inside an announced phase, ms. */
const PHASE_STAGGER_MS = 70;
/** Announced items that still get their own slot; more share the last one. */
const PHASE_STAGGER_SLOTS = 10;
/** Stagger of the unannounced rest, ms - capped so a full wall never drags. */
const REST_STAGGER_MS = 30;
const REST_STAGGER_CAP_MS = 600;

const DAY_MS = 86_400_000;

export interface RevealWord {
  /** i18n key of the announcement. */
  readonly key: string;
  /** Start of its veil, ms from the reveal's start. */
  readonly at: number;
  /** Items behind the word (shown as "3 neu"). */
  readonly count: number;
}

export interface RevealPlan {
  /** Entrance delay per staged item, ms. */
  readonly delays: ReadonlyMap<string, number>;
  /** Items of an announced phase (they get the accent mark). */
  readonly marked: ReadonlySet<string>;
  readonly words: readonly RevealWord[];
  /** When everything has finished, ms - the plan is dropped then. */
  readonly total: number;
}

export interface RevealPhase {
  /** i18n key of the phase's word. */
  readonly key: string;
  /** Ids in display order; an id already claimed by an earlier phase is skipped. */
  readonly ids: readonly string[];
}

/**
 * True when an item counts as new for the reader: published within
 * {@link REVEAL_WINDOW_DAYS} and after `seenAt` (the area's last-seen mark; null
 * on a first visit, then the window alone decides). A date more than a day in
 * the future (clock skew) never counts.
 */
export function isUnseen(publishedAt: string | null | undefined, seenAt: number | null, now: number): boolean {
  if (!publishedAt) return false;
  const t = Date.parse(publishedAt);
  if (!Number.isFinite(t)) return false;
  if (now - t > REVEAL_WINDOW_DAYS * DAY_MS || t > now + DAY_MS) return false;
  return seenAt === null || t > seenAt;
}

/** Newest parsable timestamp of `dates`, or null - what becomes the area's last-seen mark. */
export function newestAt(dates: readonly (string | null | undefined)[]): number | null {
  let max: number | null = null;
  for (const d of dates) {
    const t = d ? Date.parse(d) : NaN;
    if (Number.isFinite(t) && (max === null || t > max)) max = t;
  }
  return max;
}

/** Plan the reveal over `ids` (display order), or null when there is nothing to play. */
export function planReveal(
  ids: readonly string[],
  phases: readonly RevealPhase[],
  opts: { stageRest?: boolean } = {},
): RevealPlan | null {
  if (ids.length === 0) return null;
  const present = new Set(ids);
  const claimed = new Set<string>();
  const delays = new Map<string, number>();
  const words: RevealWord[] = [];
  let t = 0;
  for (const phase of phases) {
    const set = phase.ids.filter((id) => present.has(id) && !claimed.has(id));
    if (set.length === 0) continue;
    words.push({ key: phase.key, at: t, count: set.length });
    set.forEach((id, i) => {
      claimed.add(id);
      delays.set(id, t + PHASE_ITEM_LEAD_MS + Math.min(i, PHASE_STAGGER_SLOTS) * PHASE_STAGGER_MS);
    });
    t += REVEAL_PHASE_MS;
  }
  if (opts.stageRest === false) {
    if (words.length === 0) return null;
  } else {
    ids
      .filter((id) => !claimed.has(id))
      .forEach((id, i) => delays.set(id, t + Math.min(i * REST_STAGGER_MS, REST_STAGGER_CAP_MS)));
  }
  const lastItem = Math.max(...delays.values()) + Math.max(REVEAL_ITEM_IN_MS, claimed.size ? REVEAL_MARK_MS : 0);
  return { delays, marked: claimed, words, total: Math.max(t, lastItem) };
}

/** True when the platform asks for reduced motion (then nothing is staged). */
export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}
