import type { UpcomingShip } from '../codex/upcoming-ships.service';
import { MANUFACTURER_ACCENTS, readableAccent, rgbToken } from '../codex/holo-manufacturer';
import { isPatchShip, type PatchNewShip } from './patch-new-ships';

/*
 * Selection and order of the Verse News ships notice (admin feedback #513). Pure: no Angular.
 */

/** Tiles the notice shows before it collapses the rest into one "+N more" tile. */
export const SHIP_TILE_LIMIT = 8;

/** RSI production status → how close the ship is to the game (low = closer). */
function statusRank(status: string | null): number {
  const s = (status ?? '').toLowerCase().replace(/\s+/g, '-');
  if (s === 'flight-ready') return 0;
  if (s === 'in-production') return 1;
  if (s === 'in-concept') return 2;
  return 3;
}

/**
 * Order of the newly announced ships. Before, the notice listed them in the matrix feed's order
 * and cut after six, so a ship on the reader's wishlist could sit behind the cut. Now: wished
 * ships first, then the ones closest to the game (flight ready, in production, concept), then
 * by name. Stable for equal keys.
 */
export function rankAnnounced(ships: readonly UpcomingShip[], wished: ReadonlySet<string>): UpcomingShip[] {
  return ships
    .map((s, i) => ({ s, i }))
    .sort(
      (a, b) =>
        +!wished.has(a.s.id) - +!wished.has(b.s.id) ||
        statusRank(a.s.productionStatus) - statusRank(b.s.productionStatus) ||
        a.s.name.localeCompare(b.s.name) ||
        a.i - b.i,
    )
    .map((x) => x.s);
}

/**
 * The matrix part of the notice without what the patch part already shows: the cached matrix
 * feed still lists a hull right after the patch brought it (#510), as a new ship or as a wished
 * ship whose status moved. One ship, one tile.
 */
export function withoutPatchShips<T extends Pick<UpcomingShip, 'name'>>(ships: readonly T[], patch: readonly PatchNewShip[]): T[] {
  return patch.length ? ships.filter((s) => !isPatchShip(s.name, patch)) : [...ships];
}

/** `r, g, b` of the manufacturer's Codex accent (the hologram colours), null for an unknown code. */
export function makerAccent(code: string | null | undefined): string | null {
  const hit = code ? MANUFACTURER_ACCENTS[code.trim().toUpperCase()] : undefined;
  return hit ? rgbToken(readableAccent(hit)) : null;
}
