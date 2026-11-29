import { relativeTime, TranslateFn } from '../news/relative-time';

/** A shop price older than this is shown dimmed: UEX prices are crowd-sourced and drift with patches. */
export const STALE_PRICE_DAYS = 30;

const DAY_MS = 86_400_000;

/** How a shop price's age reads: the relative text ("3 days ago") and whether it is stale. Null when UEX gave no date. */
export function priceAge(updatedAt: string | null | undefined, nowMs: number, t: TranslateFn): { text: string; stale: boolean } | null {
  if (!updatedAt) return null;
  const at = Date.parse(updatedAt);
  if (!Number.isFinite(at)) return null;
  const text = relativeTime(updatedAt, nowMs, t);
  if (!text) return null;
  return { text, stale: nowMs - at > STALE_PRICE_DAYS * DAY_MS };
}
