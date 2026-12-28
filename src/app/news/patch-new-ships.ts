import type { CodexListRow } from '../codex/codex.service';
import { normalizeShipName } from '../codex/upcoming-ships.service';
import { humanizeClassName } from '../codex/codex-format';

/** One ship or ground vehicle the current patch brought to the game data. */
export interface PatchNewShip {
  className: string;
  name: string;
}

/** What the current patch brought: new hulls and vehicles, plus how many special editions of known hulls. */
export interface PatchNewShips {
  patch: string;
  ships: PatchNewShip[];
  /** Wikelo / collector / "… Edition" records of hulls that already existed. */
  editions: number;
}

/** Last word of a name that marks an edition of a known hull, not a new model (see codex-edition-group). */
const EDITION_MARKERS: ReadonlySet<string> = new Set(['edition', 'special']);

/** `AEGS_Tiburon_Collector_Military`, `DRAK_Command_Module_Collector_Industrial`: CIG's Wikelo reward records. */
const COLLECTOR_SEGMENT = /(^|_)Collector(_|$)/i;

/** A record that is an edition of a hull, not a new hull: a collector class or an "… Edition/Special" name. */
export function isEditionRecord(row: Pick<CodexListRow, 'classNameSlug' | 'nameLocalized'>): boolean {
  if (COLLECTOR_SEGMENT.test(row.classNameSlug)) return true;
  const last = (row.nameLocalized ?? '').trim().split(/\s+/).pop()?.toLowerCase() ?? '';
  return EDITION_MARKERS.has(last);
}

/** The record's display name; an unresolved `@…` key or the game's `! … !` marker reads as the humanised class name. */
export function shipDisplayName(row: Pick<CodexListRow, 'classNameSlug' | 'nameLocalized'>): string {
  const n = (row.nameLocalized ?? '').trim();
  if (!n || n.startsWith('@') || n.startsWith('!')) return humanizeClassName(row.classNameSlug);
  return n;
}

/** Folded display name, the key for "same vehicle under another class name". */
export function shipNameKey(row: Pick<CodexListRow, 'classNameSlug' | 'nameLocalized'>): string {
  return (row.nameLocalized ?? row.classNameSlug).trim().toLowerCase();
}

/**
 * Sorts the class names the patch recorded as new (`codex_patch_news`) into what a reader calls
 * "new ships": admin feedback #510 — 5.0 brought Auxilia, MFC, Raptor, Pelican and M60, and the
 * record lists thirteen class names for it. Dropped, in this order:
 *  - a re-filed record of a vehicle that was already there: its display name is carried by a ship
 *    that is NOT new (`RSI_Ursa_Rover_Survey` reads "RSI Ursa", like `RSI_Ursa_Rover`);
 *  - a second record of a new vehicle under the same name (one chip per vehicle);
 *  - an edition of a known hull (Wikelo specials): counted in `editions`, not listed.
 * Order of `rows` is kept, so the caller decides the sort.
 */
export function patchNewShips(
  patch: string,
  rows: readonly CodexListRow[],
  knownNames: ReadonlySet<string>,
): PatchNewShips {
  const ships: PatchNewShip[] = [];
  const seen = new Set<string>();
  let editions = 0;
  for (const row of rows) {
    const key = shipNameKey(row);
    if (knownNames.has(key) || seen.has(key)) continue;
    seen.add(key);
    if (isEditionRecord(row)) {
      editions++;
      continue;
    }
    ships.push({ className: row.classNameSlug, name: shipDisplayName(row) });
  }
  return { patch, ships, editions };
}

/**
 * Is this announced (RSI matrix) ship one of the patch's new ships? The upcoming feed is CDN-cached
 * for hours, so right after an ingest it still lists the hulls the patch just brought (the M60 and
 * the Raptor in #510); the notice must not report them twice. The game name carries the
 * manufacturer ("Origin M60"), the matrix the bare model ("M60") — hence contains, not equals.
 */
export function isPatchShip(upcomingName: string, patchShips: readonly PatchNewShip[]): boolean {
  const norm = normalizeShipName(upcomingName);
  if (norm.length < 2) return false;
  return patchShips.some((s) => {
    // Whole trailing words only: "M60" matches "Origin M60", "M6" or "60" does not.
    const words = s.name.split(/\s+/).map(normalizeShipName).filter(Boolean);
    for (let i = 0; i < words.length; i++) {
      if (words.slice(i).join('') === norm) return true;
    }
    return false;
  });
}
