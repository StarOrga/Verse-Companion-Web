/** Blueprint browse taxonomy (prio 4, the board/hangar archive links): the flat
 * category select stays, this only folds it into "on-foot" vs "vehicle" first —
 * `''` is "Alle". */
export type BlueprintGroup = '' | 'fps' | 'vehicle';

const BLUEPRINT_GROUP_FALLBACK: Record<'fps' | 'vehicle', readonly string[]> = {
  fps: ['FPSArmours', 'FPSWeapons'],
  vehicle: [
    'VehicleComponentS0', 'VehicleComponentS1', 'VehicleComponentS2',
    'VehicleComponentS3', 'VehicleComponentS4',
    'VehicleWeaponsS1', 'VehicleWeaponsS2', 'VehicleWeaponsS3',
    'VehicleWeaponsS4', 'VehicleWeaponsS5', 'VehicleWeaponsS6',
  ],
};

/**
 * Pure mapping from a blueprint group to the `codex_blueprints.category`
 * buckets it covers. Intersected against the categories the ACTIVE build
 * actually seeded (`options`, from `blueprintCategories()`) so the filter never
 * asks for a bucket that cannot exist; before that facet read lands (or if it
 * comes back empty) the static S0–S4 / S1–S6 fallback keeps the group usable.
 */
export function blueprintCategoriesForGroup(
  group: BlueprintGroup,
  options: readonly string[],
): string[] {
  if (group === '') return [];
  const present = options.filter((c) =>
    group === 'fps'
      ? c === 'FPSArmours' || c === 'FPSWeapons'
      : c.startsWith('VehicleComponent') || c.startsWith('VehicleWeapons'),
  );
  return present.length > 0 ? present : [...BLUEPRINT_GROUP_FALLBACK[group]];
}
