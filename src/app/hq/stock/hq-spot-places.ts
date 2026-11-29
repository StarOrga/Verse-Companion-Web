/**
 * Shared place model (HQ prototype iteration 4): a saved spot (user_spots) is also a stock place.
 *
 * Stock is keyed by a free location text (hq_inventory_snapshots.location, PK user_id + location), so a spot
 * becomes a place by NAMING it: the location string is "spot:<user_spots.id>". The id is stable (renaming the
 * spot relabels its stock, nothing is rewritten); migration 20261129120000 validates the reference on write.
 * No new table, no change to the desktop app, which keeps writing its own catalogue strings.
 */
export const SPOT_PLACE_PREFIX = 'spot:';

/** The columns of a spot a place needs. */
export interface SpotPlaceSource {
  readonly id: string;
  readonly name: string;
  readonly system_code: string | null;
  readonly parent_body: string | null;
}

export interface SpotPlace {
  /** The stock location string ("spot:<id>"). */
  readonly id: string;
  readonly name: string;
  readonly system: string | null;
  readonly body: string | null;
}

/** The stock location string of a spot. */
export function spotPlaceId(spotId: string): string {
  return `${SPOT_PLACE_PREFIX}${spotId}`;
}

/** The spot id behind a stock location string, null for every other place. */
export function spotIdOf(location: string | null | undefined): string | null {
  const l = (location ?? '').trim();
  if (!l.startsWith(SPOT_PLACE_PREFIX)) return null;
  const id = l.slice(SPOT_PLACE_PREFIX.length);
  return id ? id : null;
}

const titleCase = (s: string | null): string | null => {
  const t = (s ?? '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase() : null;
};

/** A spot as a place: its name, its system code as system ("STANTON" -> "Stanton"), its parent body as body. */
export function spotToPlace(s: SpotPlaceSource): SpotPlace {
  const body = (s.parent_body ?? '').trim() || null;
  return { id: spotPlaceId(s.id), name: s.name.trim() || s.id, system: titleCase(s.system_code), body };
}

/** The loaded spots by place id; the label helpers read it so a plain function (formatLocationName) can name a spot. */
let registry = new Map<string, SpotPlace>();

/** Replaces the registry; called by HqSpotsService whenever its list changes. */
export function registerSpotPlaces(spots: readonly SpotPlaceSource[]): void {
  registry = new Map(spots.map((s) => [spotPlaceId(s.id), spotToPlace(s)]));
}

/** The place of a stock location string when it is a spot: the registered one, else a placeholder (a deleted spot). */
export function spotPlaceOf(location: string): SpotPlace | null {
  const id = spotIdOf(location);
  if (!id) return null;
  return registry.get(spotPlaceId(id)) ?? { id: spotPlaceId(id), name: id, system: null, body: null };
}

/** True while the spot behind the location is a known (live) spot. */
export function isKnownSpotPlace(location: string): boolean {
  return registry.has(location.trim());
}
