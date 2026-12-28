import { appCoverage, appSlices, exportTable, flattenTable, parseTranslationProduct } from './app-translations.logic';
import { translationsTabHref } from './translations-nav.component';

describe('app translations logic (#522)', () => {
  it('reads unknown products as ingame and keeps the product in section links', () => {
    expect(parseTranslationProduct('web')).toBe('web');
    expect(parseTranslationProduct('x')).toBe('ingame');
    expect(parseTranslationProduct(null)).toBe('ingame');
    expect(translationsTabHref('overview')).toBe('/admin/translations');
    expect(translationsTabHref('glossary', 'web')).toBe('/admin/translations?tab=glossary&product=web');
    expect(translationsTabHref('overview', 'uploader')).toBe('/admin/translations?product=uploader');
  });

  it('flattens nested, pack and chrome tables', () => {
    expect(flattenTable('nested', { a: { b: 'B', c: 1 }, d: 'D' })).toEqual({ 'a.b': 'B', d: 'D' });
    expect(flattenTable('pack', { schema: 's', strings: { x: 'X' } })).toEqual({ x: 'X' });
    expect(flattenTable('chrome', { k: { message: 'M', description: 'd' } })).toEqual({ k: 'M' });
    expect(flattenTable('nested', null)).toEqual({});
  });

  it('counts shipped, current AI rows and missing; a row from older English is missing again', () => {
    const en = { a: 'A', b: 'B', c: 'C', d: 'D', e: ' ' };
    const rows = [
      { lang: 'de', key: 'b', source_en: 'B', text: 'Bd' },
      { lang: 'de', key: 'c', source_en: 'old', text: 'Cd' },
      { lang: 'fr', key: 'd', source_en: 'D', text: 'Df' },
    ];
    const c = appCoverage('de', en, { a: 'Ad' }, rows);
    expect(c).toEqual({ lang: 'de', total: 4, shipped: 1, pending: 1, missing: 2, pct: 50, missingKeys: ['c', 'd'] });
  });

  it('slices keys with their English', () => {
    expect(appSlices(['a', 'b', 'c'], { a: 'A', b: 'B', c: 'C' }, 2)).toEqual([[{ k: 'a', en: 'A' }, { k: 'b', en: 'B' }], [{ k: 'c', en: 'C' }]]);
  });

  it('exports the shipped file with current AI rows merged in, shipped text winning', () => {
    const en = { 'x.y': 'Y', 'x.z': 'Z', w: 'W' };
    const rows = [
      { lang: 'de', key: 'x.y', source_en: 'Y', text: 'Yd' },
      { lang: 'de', key: 'w', source_en: 'W', text: 'AI' },
      { lang: 'de', key: 'x.z', source_en: 'stale', text: 'Zd' },
    ];
    expect(exportTable('nested', 'de', { w: 'Wd' }, en, rows)).toEqual({ w: 'Wd', x: { y: 'Yd' } });
    expect(exportTable('chrome', 'de', null, { k: 'K' }, [{ lang: 'de', key: 'k', source_en: 'K', text: 'Kd' }])).toEqual({ k: { message: 'Kd' } });
    const pack = exportTable('pack', 'zh-Hans', null, { k: 'K' }, [{ lang: 'zh-Hans', key: 'k', source_en: 'K', text: '钾' }]) as { locale: string; strings: Record<string, string> };
    expect(pack.locale).toBe('zh-CN');
    expect(pack.strings).toEqual({ k: '钾' });
  });
});
