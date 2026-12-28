import { preferenceStorage } from '../core/consent.service';

/** Slugs of the ships opened last, most recent first: the "Einordnung" candidates of the holotable. */
export const RECENT_SHIPS_KEY = 'sc.codex.recentShips';
export const RECENT_SHIPS_CAP = 20;

export function readRecentShips(storage: Storage | null): string[] {
  try {
    const list = JSON.parse(storage?.getItem(RECENT_SHIPS_KEY) ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** The list with `slug` in front. Without a storage (no preferences consent) it lives in memory only. */
export function pushRecentShip(list: readonly string[], slug: string, storage = preferenceStorage()): string[] {
  const known = storage ? readRecentShips(storage) : list;
  const next = [slug, ...known.filter((s) => s !== slug)].slice(0, RECENT_SHIPS_CAP);
  try {
    storage?.setItem(RECENT_SHIPS_KEY, JSON.stringify(next));
  } catch {
    /* quota: the list in memory still works */
  }
  return next;
}
