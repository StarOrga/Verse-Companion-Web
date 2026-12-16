import type { PolySearchResult } from '../codex.service';
import { MATERIAL_HIT_KIND, PolyHitKind, PolySearchHit, polyHitLink, polyLangRank, rankPolyHits } from '../codex-poly-search';
import { MATCH } from '../search-quality';
import { groupHits, hitTitle, indexTarget } from './codex-search-model';
import { materialQuality, searchMaterials, withMaterials } from './search-materials';

function hit(kind: PolyHitKind, slug: string, name: string, extra: Partial<PolySearchHit> = {}): PolySearchHit {
  return {
    kind, classNameSlug: slug, nameLocalized: name, manufacturerCode: null, manufacturerName: null,
    size: null, grade: null, scope: 'equipment', ...extra,
  };
}

const drake = { de: 'Drake Interplanetary', en: 'Drake Interplanetary', key: '' };
// What the catalog answers for "iron": a ship and an item that carry the word, none of them the raw material.
const ironclad = hit('ship', 'DRAK_Ironclad', 'Drake Ironclad', { manufacturerName: drake });
const ironcladAssault = hit('ship', 'DRAK_Ironclad_Assault', 'Drake Ironclad Assault', { manufacturerName: drake });
const ironSights = hit('item', 'Iron_Sights_01', 'Iron Sights Rail', { attachType: 'WeaponAttachment' });

function catalog(hits: PolySearchHit[]): PolySearchResult {
  const totals: Partial<Record<PolyHitKind, number>> = {};
  for (const h of hits) totals[h.kind] = (totals[h.kind] ?? 0) + 1;
  return { hits, totals, distinct: { ...totals }, read: { ...totals } };
}

describe('raw materials in the search (#476)', () => {
  it('"iron" finds the raw material Iron as an exact match, in every UI language', () => {
    for (const lang of ['en', 'de'] as const) {
      const [first] = searchMaterials('iron', lang);
      expect(first?.kind).toBe(MATERIAL_HIT_KIND);
      expect(first?.classNameSlug).toBe('iron');
      expect(materialQuality('iron', { id: 'iron', name: 'Iron' }, lang)).toBe(MATCH.exact);
    }
  });

  it('"eisen" finds Iron while the UI is German, and the row reads "Eisen"', () => {
    const [first] = searchMaterials('eisen', 'de');
    expect(first?.classNameSlug).toBe('iron');
    expect(materialQuality('Eisen', { id: 'iron', name: 'Iron' }, 'de')).toBe(MATCH.exact);
    expect(hitTitle(first!, 'de')).toBe('Eisen');
    expect(hitTitle(first!, 'en')).toBe('Iron');
  });

  it('an English UI reads English names only (owner rule: current language plus English)', () => {
    expect(searchMaterials('eisen', 'en')).toEqual([]);
    expect(searchMaterials('kupfer', 'en')).toEqual([]);
    expect(searchMaterials('copper', 'en').map((h) => h.classNameSlug)).toEqual(['copper']);
  });

  it('English is always searched: a German reader typing "copper" or "quantainium" still finds the material', () => {
    expect(searchMaterials('copper', 'de').map((h) => h.classNameSlug)).toEqual(['copper']);
    expect(searchMaterials('quantainium', 'de')[0]?.classNameSlug).toBe('quantanium');
  });

  it('a two-letter term does not list every material that contains it somewhere', () => {
    expect(searchMaterials('in', 'en').map((h) => h.classNameSlug)).not.toContain('quantanium');
    expect(searchMaterials('', 'de')).toEqual([]);
  });

  it('opens the material page, its "all" link the refinery reference', () => {
    const [iron] = searchMaterials('iron', 'en');
    expect(polyHitLink(iron)).toEqual(['/codex', 'materials', 'iron']);
    expect(indexTarget(MATERIAL_HIT_KIND, 'iron')).toEqual({ link: ['/codex/refinery'], queryParams: null });
  });

  it('merged into the catalog result, the exact "Iron" leads the hits and its group leads the panel', () => {
    for (const [term, lang] of [['iron', 'en'], ['iron', 'de'], ['eisen', 'de']] as const) {
      const res = withMaterials(catalog([ironclad, ironcladAssault, ironSights]), term, 5, lang);
      expect(res.hits[0].kind).toBe(MATERIAL_HIT_KIND);
      expect(res.hits[0].classNameSlug).toBe('iron');
      expect(res.totals[MATERIAL_HIT_KIND]).toBe(1);
      const groups = groupHits(term, res.hits, res.totals, 5, { distinct: res.distinct, read: res.read });
      expect(groups[0].kind).toBe(MATERIAL_HIT_KIND);
      expect(groups[0].hits[0].classNameSlug).toBe('iron');
    }
  });

  it('a term without a material leaves the catalog result as it was', () => {
    const res = withMaterials(catalog([ironclad]), 'ironclad', 5, 'de');
    expect(res.hits).toEqual([ironclad]);
    expect(res.totals[MATERIAL_HIT_KIND]).toBeUndefined();
  });
});

describe('language-aware ranking (#476)', () => {
  // Same tier for "schild" (prefix): one record carries it in its German name, the other only in English.
  const german = hit('component', 'SHLD_A', 'Aegis Guard', { name: { de: 'Schildgenerator Aegis', en: 'Aegis Guard', key: '' } });
  const english = hit('component', 'SHLD_B', 'Schild Mk2', { name: { de: 'Abwehr Mk2', en: 'Schild Mk2', key: '' } });

  it('inside one tier, a match in the reader\'s language ranks before an English-only one', () => {
    expect(polyLangRank('schild', german, 'de')).toBe(0);
    expect(polyLangRank('schild', english, 'de')).toBe(1);
    expect(rankPolyHits('schild', [english, german], 'de').map((h) => h.classNameSlug)).toEqual(['SHLD_A', 'SHLD_B']);
    expect(rankPolyHits('schild', [german, english], 'en').map((h) => h.classNameSlug)).toEqual(['SHLD_B', 'SHLD_A']);
  });

  it('the language never lifts a weaker tier: an exact English name beats a German prefix match', () => {
    const [ironMaterial] = searchMaterials('iron', 'de'); // German name "Eisen": an English-only exact match
    const ranked = rankPolyHits('iron', [ironclad, ironMaterial], 'de');
    expect(ranked[0].classNameSlug).toBe('iron');
  });
});
