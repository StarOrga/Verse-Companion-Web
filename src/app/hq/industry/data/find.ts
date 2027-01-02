/**
 * "Where do I find it?" Ranks the places of a material by chance, and turns the question round: what is there to find
 * at this place. Input is the compact table of the `mining-places` function (game data, published by the Star Citizen
 * Wiki API): per place the share of the rocks that hold the material and, per rock, how much of it at which quality.
 *
 *   outlook = share of the rocks x share of the material in such a rock (at the wanted quality)
 *
 * It is what one rock holds on average, so a place where every fifth rock is mostly gold ranks before one where gold
 * is a trace in every fifth rock. Pure.
 */
export type PlaceSetting = 'asteroids' | 'cluster' | 'surface' | 'cave';

/** One layer of a material in a rock: its share in percent and the quality steps it comes in. */
export interface RockLayer {
  readonly min: number;
  readonly max: number;
  readonly steps: readonly number[];
}
export interface PlaceRock {
  /** Share of the rocks at the place that are this rock, 0 to 1. */
  readonly share: number;
  /** The ore the rock is named after. */
  readonly of: string;
  /** That ore is the one asked for. */
  readonly main: boolean;
  readonly layers: readonly RockLayer[];
}
export interface MiningPlace {
  readonly system: string;
  readonly parent: string;
  /** Several places with the same rocks are one row. */
  readonly names: readonly string[];
  readonly setting: PlaceSetting;
  /** Regions of the place with more rocks than the rest. */
  readonly areas: readonly string[];
  readonly density: number;
  readonly rocks: readonly PlaceRock[];
}
export interface MaterialPlaces {
  /** Share of the laser power its rocks swallow in this patch (0.5 = 50 %). */
  readonly resistance?: number;
  readonly places: readonly MiningPlace[];
}

export interface RatedRock extends PlaceRock {
  /** Percent of the rock: least, most, middle. */
  readonly content: { readonly min: number; readonly max: number; readonly mid: number; readonly bestQuality: number | null };
  readonly outlook: number;
}
export interface RatedPlace extends MiningPlace {
  readonly rocks: readonly RatedRock[];
  readonly share: number;
  readonly outlook: number;
  /** 0 to 1 against the best place. */
  readonly rel: number;
}

function ratePlace(place: MiningPlace, minQuality: number | null): Omit<RatedPlace, 'rel'> | null {
  const rocks = place.rocks.flatMap((rock): RatedRock[] => {
    const layers = rock.layers.filter((l) => !minQuality || Math.max(0, ...l.steps) >= minQuality);
    if (!layers.length) return [];
    const sum = (of: (l: RockLayer) => number) => layers.reduce((s, l) => s + of(l), 0);
    const mid = sum((l) => (l.min + l.max) / 2);
    const content = { min: sum((l) => l.min), max: Math.min(100, sum((l) => l.max)), mid, bestQuality: Math.max(0, ...layers.flatMap((l) => l.steps)) || null };
    return [{ ...rock, content, outlook: rock.share * mid }];
  });
  if (!rocks.length) return null;
  rocks.sort((a, b) => b.outlook - a.outlook);
  return { ...place, rocks, share: rocks.reduce((s, r) => s + r.share, 0), outlook: rocks.reduce((s, r) => s + r.outlook, 0) };
}

/** The places of a material, best first. */
export function rankPlaces(material: MaterialPlaces | null | undefined, filter: { minQuality?: number | null; system?: string | null } = {}): RatedPlace[] {
  const rated = (material?.places ?? [])
    .filter((p) => !filter.system || p.system === filter.system)
    .flatMap((p) => ratePlace(p, filter.minQuality ?? null) ?? [])
    // The same outlook: where more rocks stand the next one is closer.
    .sort((a, b) => b.outlook - a.outlook || b.density - a.density || a.system.localeCompare(b.system) || a.names[0].localeCompare(b.names[0]));
  const best = rated[0]?.outlook ?? 0;
  return rated.map((p) => ({ ...p, rel: best > 0 ? p.outlook / best : 0 }));
}

/** A place of the table as a reader picks it. */
export interface PlaceOption {
  readonly key: string;
  readonly name: string;
  readonly system: string;
  readonly parent: string;
}
export const placeKey = (system: string, name: string): string => `${system}|${name}`;

/** Every place that has rocks, by system and name. */
export function placeOptions(materials: Readonly<Record<string, MaterialPlaces>>): PlaceOption[] {
  const out = new Map<string, PlaceOption>();
  for (const m of Object.values(materials)) {
    for (const p of m.places) for (const name of p.names) out.set(placeKey(p.system, name), { key: placeKey(p.system, name), name, system: p.system, parent: p.parent });
  }
  return [...out.values()].sort((a, b) => a.system.localeCompare(b.system) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** How often a rock of each ore stands at a place, by material; null when the table does not know the place. */
export function sharesAt(materials: Readonly<Record<string, MaterialPlaces>>, key: string | null): Record<string, number> | null {
  if (!key) return null;
  const out: Record<string, number> = {};
  let known = false;
  for (const [id, m] of Object.entries(materials)) {
    for (const p of m.places) {
      if (!p.names.some((n) => placeKey(p.system, n) === key)) continue;
      known = true;
      const share = p.rocks.filter((r) => r.main).reduce((s, r) => s + r.share, 0);
      if (share > 0) out[id] = Math.max(out[id] ?? 0, share);
    }
  }
  return known ? out : null;
}
