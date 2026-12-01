// Loads the values the FPS range filters compare (r9-d-filters), per class name — shared by the
// equip-mode FPS list and the Codex browse page, so both read the same numbers from the same data:
// weapons from the rank cohort the Holotisch graphs read (damage per shot, DPS, fire rate), armour
// from the armour rating RPC the set page reads (mass, damage reduction, temperatures, carry).
import type { CodexService } from './codex.service';
import { FpsRangeCategory, FpsValues, fpsArmorValues, fpsWeaponValues } from './fps-value-ranges';

/** Class names per armour rating call (the RPC takes a list). */
export const ARMOR_RATING_CHUNK = 400;

/** The catalog rows the values are read for. Variants carry no value of their own. */
export interface FpsRangeCatalogRow {
  classNameSlug: string;
  isVariant: boolean;
}

/**
 * The value record of every catalog row that has one. Throws when a read fails: the caller hides
 * the ranges then and keeps its list.
 */
export async function loadFpsRangeValues(
  svc: Pick<CodexService, 'getItemRankCohort' | 'armorRating'>,
  category: FpsRangeCategory,
  catalog: readonly FpsRangeCatalogRow[],
): Promise<Map<string, FpsValues>> {
  const map = new Map<string, FpsValues>();
  if (category === 'weapon') {
    const want = new Set(catalog.map((r) => r.classNameSlug));
    for (const rec of await svc.getItemRankCohort('weapon')) {
      if (want.has(rec.className)) map.set(rec.className, fpsWeaponValues(rec.metrics));
    }
    return map;
  }
  const names = catalog.filter((r) => !r.isVariant).map((r) => r.classNameSlug);
  const results = await Promise.all(chunkOf(names, ARMOR_RATING_CHUNK).map((c) => svc.armorRating(c)));
  for (const res of results) {
    if ('failed' in res) throw res.error;
    for (const row of res.rows ?? []) map.set(row.className, fpsArmorValues(row.values));
  }
  return map;
}

function chunkOf<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
