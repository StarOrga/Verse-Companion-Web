// Which patch notes are answered from the cache and which go to RSI (tested in outline-loader.test.ts).
import type { PatchOutline } from './patch-outline.ts';
import type { TtlCache } from '../_shared/ttl-cache.ts';

/**
 * Patch notes get edited after publication (a rolling "Hotfix Central" thread
 * grows all week), so their outlines expire too — just far more slowly than
 * they are read.
 */
export const NOTE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * How many of the asked slugs may actually go upstream to RSI. Cached slugs are served on
 * top of this for free — the cap bounds the UPSTREAM cost (~1 s each), not the
 * answer size, so a fully warmed history still returns in one round trip.
 *
 * `RoadmapService.SLUGS_PER_REQUEST` is deliberately the SAME number: a slug the
 * function declines to fetch comes back indistinguishable from a note that has
 * no contents, so the client never asks for more than this in one request and
 * the ambiguity cannot arise. The two constants must move together.
 */
export const MAX_UPSTREAM_FETCHES = 5;

/**
 * A slug (or the board) RSI had nothing for, or did not answer for, is left alone this long. Only answers with
 * content reach the database, so without it every request for a dead slug cost a call to RSI. Kept in the
 * worker's memory: made-up slugs must not fill a table. Short, because an outage looks the same as a dead slug.
 */
export const MISS_TTL_MS = 2 * 60 * 1000;

export interface CacheRow {
  cache_key: string;
  payload: unknown;
  fetched_at: string;
}

export function isFresh(row: CacheRow | undefined, ttlMs: number, now = Date.now()): boolean {
  if (!row) return false;
  const t = Date.parse(row.fetched_at);
  return Number.isFinite(t) && now - t < ttlMs;
}

export interface OutlineDeps {
  /** The stored row of a slug, if any. */
  row: (slug: string) => CacheRow | undefined;
  /** One thread from RSI; null = no outline or no answer. */
  load: (slug: string) => Promise<PatchOutline | null>;
  store: (slug: string, outline: PatchOutline) => Promise<void>;
  misses: TtlCache<true>;
  now?: () => number;
}

/**
 * Outlines for the requested slugs.
 *
 * Cached-and-fresh rows cost nothing. Everything else is fetched in parallel up
 * to MAX_UPSTREAM_FETCHES; slugs beyond that budget, and those RSI had nothing
 * for a moment ago, fall back to their stale row if there is one and are
 * otherwise absent from the answer. The app's own client never exceeds the
 * budget (it requests exactly MAX_UPSTREAM_FETCHES slugs at a time) — it exists
 * so a hand-built `?notes=` with twelve cold slugs degrades to a partial answer
 * instead of twelve upstream fetches inside one request.
 * A stale cached row still ships when its refetch fails.
 */
export async function loadOutlines(slugs: string[], deps: OutlineDeps): Promise<PatchOutline[]> {
  const now = deps.now ?? Date.now;
  const out: PatchOutline[] = [];
  const toFetch: string[] = [];
  for (const slug of slugs) {
    const row = deps.row(slug);
    const known = isFresh(row, NOTE_TTL_MS, now()) || deps.misses.get(slug, now()) !== undefined;
    if (!known && toFetch.length < MAX_UPSTREAM_FETCHES) toFetch.push(slug);
    else if (row?.payload) out.push(row.payload as PatchOutline); // possibly stale, but real
  }

  const fetched = await Promise.all(toFetch.map(async (slug) => {
    const outline = await deps.load(slug);
    if (outline) {
      await deps.store(slug, outline);
      return outline;
    }
    deps.misses.set(slug, true, now());
    // Upstream said no — fall back to whatever we already had for this slug.
    return (deps.row(slug)?.payload as PatchOutline | undefined) ?? null;
  }));
  for (const outline of fetched) if (outline) out.push(outline);
  return out;
}
