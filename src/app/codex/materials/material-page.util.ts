// Pure helpers of the material pages (`/codex/materials/:materialId`, concept round 9 r9-d-mining). Tested in
// material-page.util.spec.ts. The material list itself is the refinery reference's (`work-order-reference.ts`):
// nothing here adds a value of its own.

import { MATERIALS, MiningMaterial, isRefinable, materialById } from '../../hq/mining/data/work-order-reference';

/** The route of a material's Codex page. ONE place decides it: the refinery reference rows and blueprints use it. */
export function materialRoute(materialId: string): string[] {
  return ['/codex', 'materials', materialId];
}

/** The material of a route parameter, or null for an unknown id (the page then shows its "not found" state). */
export function materialOfParam(param: string | null | undefined): MiningMaterial | null {
  if (!param) return null;
  return materialById(param.trim().toLowerCase()) ?? null;
}

/**
 * What the material's value is a price of: a ship ore is sold refined, a gem and plain salvage raw, and raw
 * structural salvage sells as the product a refinery turns it into (`refinesInto`). Same reading as the list's
 * `price` field documents it.
 */
export type ValueMeaning = 'refined' | 'raw' | 'product';

export function valueMeaningOf(m: Pick<MiningMaterial, 'group' | 'refinesInto'>): ValueMeaning {
  if (m.refinesInto) return 'product';
  return m.group === 'ore' ? 'refined' : 'raw';
}

/** Whether a refinery step applies at all (re-exported for the page so it needs one import). */
export function refinesAtAll(m: MiningMaterial): boolean {
  return isRefinable(m);
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * The class names the blueprint data (`codex_blueprint_ingredients.ingredient_class_name`) may use for a material:
 * the capitalised id when it is one word (`Agricium`, `Quantanium`) and the in-game name with underscores
 * (`Pressurized_Ice`, `Quantainium`). LIVE 4.10.3 uses exactly these forms for its 26 ore tokens; a material without
 * a match simply has no blueprint that needs it.
 */
export function ingredientTokensOf(m: Pick<MiningMaterial, 'id' | 'name'>): string[] {
  const tokens: string[] = [];
  if (/^[a-z]+$/.test(m.id)) tokens.push(m.id[0].toUpperCase() + m.id.slice(1));
  tokens.push(m.name.trim().replace(/\s+/g, '_'));
  return [...new Set(tokens)];
}

/** The material a blueprint ingredient class name stands for, or null (an item, an unknown resource). */
export function materialIdForIngredient(className: string | null | undefined): string | null {
  if (!className) return null;
  const n = norm(className);
  if (!n) return null;
  const hit = MATERIALS.find((m) => ingredientTokensOf(m).some((t) => norm(t) === n));
  return hit?.id ?? null;
}

/** One blueprint that needs a material, as the page lists it. */
export interface MaterialBlueprint {
  readonly className: string;
  readonly name: string | null;
}

/** Blueprints by name (unnamed ones last, then by class name), each once. */
export function sortBlueprints(rows: readonly MaterialBlueprint[]): MaterialBlueprint[] {
  const seen = new Map<string, MaterialBlueprint>();
  for (const r of rows) if (r.className && !seen.has(r.className)) seen.set(r.className, r);
  return [...seen.values()].sort((a, b) => {
    if (a.name && !b.name) return -1;
    if (!a.name && b.name) return 1;
    return (a.name ?? a.className).localeCompare(b.name ?? b.className) || a.className.localeCompare(b.className);
  });
}

/** A yield bonus as "+7 %" / "−4 %" / "0 %" (a real minus sign), the way the refinery reference writes it. */
export function bonusLabel(v: number): string {
  const n = Math.round(v * 100);
  return n > 0 ? `+${n} %` : n < 0 ? `−${-n} %` : '0 %';
}
