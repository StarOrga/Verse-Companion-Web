/**
 * Products of the KI-Übersetzung area (admin feedback #522) and the pure half of translating our own
 * apps: string tables flattened to key → English, coverage per language, the export that merges the
 * AI rows into the product's own file format. The game strings (`ingame`) keep their build pipeline.
 */

export type TranslationProduct = 'ingame' | 'web' | 'app' | 'uploader' | 'extension' | 'starscape';
export type AppProduct = Exclude<TranslationProduct, 'ingame'>;
export const TRANSLATION_PRODUCTS: readonly TranslationProduct[] = ['ingame', 'web', 'app', 'uploader', 'extension', 'starscape'];

/** The product a `?product=` value names; anything unknown is Ingame (today's page). */
export function parseTranslationProduct(v: string | null | undefined): TranslationProduct {
  return (TRANSLATION_PRODUCTS as readonly string[]).includes(v ?? '') ? (v as TranslationProduct) : 'ingame';
}

/** Target languages of our own apps: the web app's languages without English (`APP_LANGUAGES`). */
export const APP_TARGET_LANGS = ['de', 'es', 'es-419', 'fr', 'hi', 'it', 'ja', 'ko', 'pl', 'pt-BR', 'ru', 'tr', 'zh-Hans', 'zh-Hant'] as const;

/** The file format a product's string table has, which decides how it is read and exported. */
export type TableFormat = 'nested' | 'pack' | 'chrome' | 'none';
export const PRODUCT_FORMAT: Readonly<Record<AppProduct, TableFormat>> = {
  web: 'nested',
  app: 'pack',
  uploader: 'nested',
  extension: 'chrome',
  starscape: 'none',
};
/** Where the table lives in the repo (shown on the page, the export goes there). */
export const PRODUCT_PATH: Readonly<Record<AppProduct, string>> = {
  web: 'public/i18n/<lang>.json',
  app: 'public/i18n/scc-app/<lang>.json',
  uploader: 'data-uploader/src/i18n/<lang>.json',
  extension: 'browser-extension/_locales/<lang>/messages.json',
  starscape: 'wallpaper-app/src',
};
/** A language as the product's own files name it: the app packs by region, Chrome locales with an underscore (`es_419`). */
export function fileLocale(product: AppProduct, lang: string): string {
  if (product === 'app') return packLocale(lang);
  if (product === 'extension') return packLocale(lang).replace('-', '_');
  return lang;
}

/** Where the exported file goes in the repo. */
export function repoFile(product: AppProduct, lang: string): string {
  return PRODUCT_PATH[product].replace('<lang>', fileLocale(product, lang));
}

/** Name of the download: the repo file's name; Chrome calls every file `messages.json`, so the locale goes in front. */
export function exportFileName(product: AppProduct, lang: string): string {
  const locale = fileLocale(product, lang);
  return product === 'extension' ? `${locale}.messages.json` : `${locale}.json`;
}

/** The Verse Companion App packs name the two Chinese scripts by region. */
export function packLocale(lang: string): string {
  return lang === 'zh-Hans' ? 'zh-CN' : lang === 'zh-Hant' ? 'zh-TW' : lang;
}

/** Strings of a table, flat `key → text`; a nested JSON's path is joined with dots. */
export function flattenTable(format: TableFormat, raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  if (format === 'pack') {
    const strings = (raw as { strings?: Record<string, unknown> }).strings ?? {};
    for (const [k, v] of Object.entries(strings)) if (typeof v === 'string') out[k] = v;
    return out;
  }
  if (format === 'chrome') {
    for (const [k, v] of Object.entries(raw as Record<string, { message?: unknown }>)) {
      if (typeof v?.message === 'string') out[k] = v.message;
    }
    return out;
  }
  const walk = (o: Record<string, unknown>, pre: string) => {
    for (const [k, v] of Object.entries(o)) {
      const key = pre ? `${pre}.${k}` : k;
      if (typeof v === 'string') out[key] = v;
      else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v as Record<string, unknown>, key);
    }
  };
  if (format === 'nested') walk(raw as Record<string, unknown>, '');
  return out;
}

/** An AI (or admin) row of `app_translations`. */
export interface AppTranslationRow {
  lang: string;
  key: string;
  source_en: string;
  text: string;
}

export interface AppCoverage {
  lang: string;
  total: number;
  /** Translated in the shipped file. */
  shipped: number;
  /** Not in the shipped file, but an AI row made from today's English waits for export. */
  pending: number;
  missing: number;
  pct: number;
  /** Keys a run would send: neither shipped nor covered by a current AI row. */
  missingKeys: string[];
}

/** Coverage of one language: shipped file first, then current AI rows; a row made from older English counts as missing. */
export function appCoverage(lang: string, en: Record<string, string>, shipped: Record<string, string>, rows: AppTranslationRow[]): AppCoverage {
  const ai = new Map(rows.filter((r) => r.lang === lang).map((r) => [r.key, r]));
  let s = 0;
  let p = 0;
  const missingKeys: string[] = [];
  let total = 0;
  for (const [k, v] of Object.entries(en)) {
    if (!v.trim()) continue;
    total++;
    if (typeof shipped[k] === 'string' && shipped[k].trim()) s++;
    else if (ai.get(k)?.source_en === v) p++;
    else missingKeys.push(k);
  }
  const pct = total ? Math.floor(((s + p) / total) * 100) : 100;
  return { lang, total, shipped: s, pending: p, missing: missingKeys.length, pct, missingKeys };
}

/** Slices of at most `size` strings for `app_translate` (the function takes 60 at most). */
export function appSlices(keys: string[], en: Record<string, string>, size = 40): { k: string; en: string }[][] {
  const out: { k: string; en: string }[][] = [];
  for (let i = 0; i < keys.length; i += size) out.push(keys.slice(i, i + size).map((k) => ({ k, en: en[k] })));
  return out;
}

interface ChromeMessage {
  message: string;
  description?: string;
  placeholders?: Record<string, { content: string; example?: string }>;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v ?? {})) as T;

/**
 * The shipped file of a language with every current AI row merged in, in the product's own format, so it
 * can replace the repo file as it is. Shipped texts win; a stale AI row (older English) is left out.
 * A Chrome message carries its `placeholders` along (from `enRaw` when the language has none yet): without
 * them `$COUNT$` is an undefined variable and Chrome refuses to load the extension.
 */
export function exportTable(
  format: TableFormat, lang: string, shippedRaw: unknown, en: Record<string, string>, rows: AppTranslationRow[], enRaw: unknown = null,
): unknown {
  const cur = rows.filter((r) => r.lang === lang && en[r.key] === r.source_en);
  if (format === 'pack') {
    const base = clone((shippedRaw as Record<string, unknown>) ?? {}) as Record<string, unknown> & { strings?: Record<string, string> };
    const strings = { ...(base.strings ?? {}) };
    for (const r of cur) if (!strings[r.key]?.trim()) strings[r.key] = r.text;
    return { ...base, schema: base['schema'] ?? 'scc-app-i18n/1', locale: base['locale'] ?? packLocale(lang), strings };
  }
  if (format === 'chrome') {
    const base = clone((shippedRaw as Record<string, ChromeMessage>) ?? {});
    const source = (enRaw ?? {}) as Record<string, ChromeMessage | undefined>;
    for (const r of cur) {
      const old = base[r.key];
      if (old?.message?.trim()) continue;
      const placeholders = old?.placeholders ?? source[r.key]?.placeholders;
      base[r.key] = { ...old, message: r.text, ...(placeholders ? { placeholders: clone(placeholders) } : {}) };
    }
    return base;
  }
  const base = clone((shippedRaw as Record<string, unknown>) ?? {});
  for (const r of cur) {
    const parts = r.key.split('.');
    let o = base as Record<string, unknown>;
    for (const part of parts.slice(0, -1)) {
      if (!o[part] || typeof o[part] !== 'object') o[part] = {};
      o = o[part] as Record<string, unknown>;
    }
    const leaf = parts[parts.length - 1];
    if (typeof o[leaf] !== 'string' || !(o[leaf] as string).trim()) o[leaf] = r.text;
  }
  return base;
}
