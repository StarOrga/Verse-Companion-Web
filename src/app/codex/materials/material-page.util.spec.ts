import { MATERIALS, materialById } from '../../hq/mining/data/work-order-reference';
import {
  bonusLabel,
  ingredientTokensOf,
  materialIdForIngredient,
  materialOfParam,
  materialRoute,
  sortBlueprints,
  valueMeaningOf,
} from './material-page.util';

describe('material page helpers', () => {
  it('names one route per material', () => {
    expect(materialRoute('quantanium')).toEqual(['/codex', 'materials', 'quantanium']);
  });

  it('reads a route parameter as a material of the reference, null when unknown', () => {
    expect(materialOfParam('gold')?.name).toBe('Gold');
    expect(materialOfParam(' Gold ')?.id).toBe('gold');
    expect(materialOfParam('unobtainium')).toBeNull();
    expect(materialOfParam(null)).toBeNull();
    expect(materialOfParam('')).toBeNull();
  });

  it('says what the value is a price of: ore refined, gem and plain salvage raw, raw structural salvage as its product', () => {
    expect(valueMeaningOf(materialById('gold')!)).toBe('refined');
    expect(valueMeaningOf(materialById('hadanite')!)).toBe('raw');
    expect(valueMeaningOf(materialById('rmc')!)).toBe('raw');
    expect(valueMeaningOf(materialById('cm-rubble')!)).toBe('product');
  });

  it('builds the ingredient tokens the blueprint data uses (LIVE 4.10.3)', () => {
    expect(ingredientTokensOf(materialById('agricium')!)).toEqual(['Agricium']);
    expect(ingredientTokensOf(materialById('quantanium')!)).toEqual(['Quantanium', 'Quantainium']);
    expect(ingredientTokensOf(materialById('ice')!)).toEqual(['Ice', 'Pressurized_Ice']);
    expect(ingredientTokensOf(materialById('cm-salvage')!)).toEqual(['Construction_Material_Salvage']);
  });

  it('maps every ore token of the blueprint data back to its material', () => {
    // The 26 distinct ingredient_class_name values of the LIVE 4.10.3 build that are ores (queried 2026-12-01).
    const live = ['Agricium', 'Aluminum', 'Aslarite', 'Beryl', 'Bexalite', 'Borase', 'Copper', 'Corundum', 'Gold', 'Hephaestanite', 'Iron',
      'Laranite', 'Lindinium', 'Ouratite', 'Pressurized_Ice', 'Quantanium', 'Quartz', 'Riccite', 'Savrilium', 'Silicon', 'Stileron',
      'Taranite', 'Tin', 'Titanium', 'Torite', 'Tungsten'];
    for (const c of live) expect(materialIdForIngredient(c)).not.toBeNull();
    expect(materialIdForIngredient('Pressurized_Ice')).toBe('ice');
    expect(materialIdForIngredient('Quantanium')).toBe('quantanium');
    expect(materialIdForIngredient('Harvestable_Mineral_1H_Hadanite')).toBeNull();
    expect(materialIdForIngredient('Weapon_Barrel_S1')).toBeNull();
    expect(materialIdForIngredient(null)).toBeNull();
    expect(materialIdForIngredient('')).toBeNull();
  });

  it('tokens of two materials never collide', () => {
    const seen = new Map<string, string>();
    for (const m of MATERIALS) {
      for (const t of ingredientTokensOf(m)) {
        const k = t.toLowerCase();
        expect(seen.get(k) ?? m.id).toBe(m.id);
        seen.set(k, m.id);
      }
    }
  });

  it('sorts blueprints by name, unnamed last, each once', () => {
    const out = sortBlueprints([
      { className: 'BP_B', name: 'Beta' },
      { className: 'BP_Z', name: null },
      { className: 'BP_A', name: 'Alpha' },
      { className: 'BP_A', name: 'Alpha' },
    ]);
    expect(out.map((b) => b.className)).toEqual(['BP_A', 'BP_B', 'BP_Z']);
  });

  it('writes a bonus with a real minus sign', () => {
    expect(bonusLabel(0.07)).toBe('+7 %');
    expect(bonusLabel(-0.04)).toBe('−4 %');
    expect(bonusLabel(0)).toBe('0 %');
  });
});
