import { appCoverage, appSlices, exportFileName, exportTable, flattenTable, parseTranslationProduct, repoFile } from './app-translations.logic';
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

  it('keeps the placeholders of a Chrome message, taken from English when the language has none', () => {
    const count = { count: { content: '$1', example: '12' } };
    const enRaw = { a: { message: 'Ships: $COUNT$', placeholders: count }, b: { message: 'New: $COUNT$', placeholders: count }, c: { message: 'Close' } };
    const row = (key: string, text: string) => ({ lang: 'fr', key, source_en: enRaw[key as 'a'].message, text });
    const own = { count: { content: '$1', example: '7' } };
    const out = exportTable(
      'chrome', 'fr', { b: { message: '', description: 'd', placeholders: own } }, flattenTable('chrome', enRaw),
      [row('a', 'Vaisseaux : $COUNT$'), row('b', 'Nouveaux : $COUNT$'), row('c', 'Fermer')], enRaw,
    );
    expect(out).toEqual({
      a: { message: 'Vaisseaux : $COUNT$', placeholders: count },
      b: { message: 'Nouveaux : $COUNT$', description: 'd', placeholders: own },
      c: { message: 'Fermer' },
    });
  });

  it.each([
    ['web', 'zh-Hans', 'zh-Hans.json', 'public/i18n/zh-Hans.json'],
    ['uploader', 'pt-BR', 'pt-BR.json', 'data-uploader/src/i18n/pt-BR.json'],
    ['app', 'zh-Hans', 'zh-CN.json', 'public/i18n/scc-app/zh-CN.json'],
    ['app', 'es-419', 'es-419.json', 'public/i18n/scc-app/es-419.json'],
    ['extension', 'es-419', 'es_419.messages.json', 'browser-extension/_locales/es_419/messages.json'],
    ['extension', 'pt-BR', 'pt_BR.messages.json', 'browser-extension/_locales/pt_BR/messages.json'],
    ['extension', 'zh-Hans', 'zh_CN.messages.json', 'browser-extension/_locales/zh_CN/messages.json'],
    ['extension', 'zh-Hant', 'zh_TW.messages.json', 'browser-extension/_locales/zh_TW/messages.json'],
    ['extension', 'de', 'de.messages.json', 'browser-extension/_locales/de/messages.json'],
  ] as const)('names the %s export of %s like the repo file', (product, lang, file, path) => {
    expect(exportFileName(product, lang)).toBe(file);
    expect(repoFile(product, lang)).toBe(path);
  });
});
