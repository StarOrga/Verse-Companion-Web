// Raw materials in the search — pure, framework-free (admin feedback #476).
// -----------------------------------------------------------------------------
// "eisen" and "iron" found no raw material at all: the search read only the
// datamined Codex tables (`CodexService.searchAll`), and the materials live in
// the hand-maintained refinery reference (`MATERIALS`, work-order-reference),
// each with its own page at `/codex/materials/:id`. This module answers them
// locally (a few dozen names, no request) as `material` hits that the engine
// merges into the catalog result and ranks with everything else.
//
// Language rule (owner, same as search-aliases): the search reads the CURRENT
// UI language plus English. English names always count; the German name counts
// while the UI is German and is what a German row shows. Inside one match tier
// a hit in the reader's language ranks before an English-only one
// (rankPolyHits `lang`); an exact name match leads whatever its language.

import { MATERIALS, type MiningMaterial } from '../../hq/mining/data/work-order-reference';
import type { PolySearchResult } from '../codex.service';
import { usableFirst } from '../codex.service';
import { MATERIAL_HIT_KIND, PolySearchHit, rankPolyHits, scopeForKind } from '../codex-poly-search';
import { normalizeSearch } from '../codex-search';
import type { Lang } from '../codex.types';
import { MATCH, termQuality } from '../search-quality';

/**
 * German names of the materials whose German word differs from the in-game English one. Search words and the
 * row title of a German UI; a material missing here reads its English name in German too (most ores are
 * proper names: Quantainium, Laranite, Hadanite).
 */
export const MATERIAL_NAMES_DE: Readonly<Record<string, string>> = {
  gold: 'Gold',
  beryl: 'Beryll',
  tungsten: 'Wolfram',
  titanium: 'Titan',
  ice: 'Druckeis',
  quartz: 'Quarz',
  tin: 'Zinn',
  copper: 'Kupfer',
  aluminum: 'Aluminium',
  corundum: 'Korund',
  iron: 'Eisen',
  silicon: 'Silizium',
  inert: 'Inerte Materialien',
  cmat: 'Baumaterialien',
};

/** A substring hit ("in" in "Tin", "Quantainium", "Lindinium" …) needs a term of at least this length. */
const SUBSTRING_MIN_LENGTH = 3;

/** The names a material is searched by in `lang`: English always, the German one while the UI is German. */
export function materialNames(m: Pick<MiningMaterial, 'id' | 'name'>, lang: Lang): string[] {
  const de = MATERIAL_NAMES_DE[m.id];
  return lang === 'de' && de && de !== m.name ? [de, m.name] : [m.name];
}

/** A material as a search hit: the English name in `nameLocalized`, both languages in `name`. */
export function toMaterialHit(m: Pick<MiningMaterial, 'id' | 'name'>): PolySearchHit {
  return {
    kind: MATERIAL_HIT_KIND,
    classNameSlug: m.id,
    nameLocalized: m.name,
    manufacturerCode: null,
    manufacturerName: null,
    name: { en: m.name, de: MATERIAL_NAMES_DE[m.id] ?? m.name, key: '' },
    size: null,
    grade: null,
    scope: scopeForKind(MATERIAL_HIT_KIND),
  };
}

/** How well `term` answers a material in `lang` (search-quality MATCH scale), 0 when it does not count. */
export function materialQuality(term: string, m: Pick<MiningMaterial, 'id' | 'name'>, lang: Lang): number {
  const q = termQuality(term, materialNames(m, lang), [m.id]);
  if (q >= MATCH.wordPrefix) return q;
  if (q >= MATCH.substring && normalizeSearch(term).replace(/\s+/g, '').length >= SUBSTRING_MIN_LENGTH) return q;
  return 0;
}

/** Every material `term` names in `lang`, best first (exact before prefix before partial, the reader's language first). */
export function searchMaterials(
  term: string,
  lang: Lang,
  materials: readonly Pick<MiningMaterial, 'id' | 'name'>[] = MATERIALS,
): PolySearchHit[] {
  if (!term.trim()) return [];
  const hits = materials.filter((m) => materialQuality(term, m, lang) > 0).map(toMaterialHit);
  return rankPolyHits(term, hits, lang);
}

/**
 * The catalog result with the matching materials merged in: at most `perGroup` material hits, the group total,
 * and the whole list ranked once more with the reader's language (an exact "Iron" or "Eisen" leads the list).
 */
export function withMaterials(res: PolySearchResult, term: string, perGroup: number, lang: Lang): PolySearchResult {
  const found = searchMaterials(term, lang);
  const others = res.hits.filter((h) => h.kind !== MATERIAL_HIT_KIND);
  const hits = usableFirst(rankPolyHits(term, [...others, ...found.slice(0, perGroup)], lang));
  if (!found.length) return { ...res, hits };
  return {
    ...res,
    hits,
    totals: { ...res.totals, [MATERIAL_HIT_KIND]: found.length },
    ...(res.distinct ? { distinct: { ...res.distinct, [MATERIAL_HIT_KIND]: found.length } } : {}),
    ...(res.read ? { read: { ...res.read, [MATERIAL_HIT_KIND]: found.length } } : {}),
  };
}
