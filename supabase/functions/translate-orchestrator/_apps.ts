// AI translation of our own apps (admin feedback #522): op `app_translate`.
//
// The same model, house rules and glossary as the game strings, minus everything a game build brings
// (CIG tables, community sources, batches, learning): the admin page sends one slice of English strings
// that a language still lacks, this file checks it, builds one synchronous Messages request, checks every
// answer (placeholders kept exactly) and says what it cost. index.ts books the cost as a job-less ledger
// row (kind 'app'), so the ONE monthly cap of translation_settings covers every product.
// Plain, erasable TypeScript (node --test + Deno).

import { CASE_RULE, glossaryBlock, OUTPUT_SCHEMA, type GlossaryRow } from './_prompt.ts';
import { priceOf, THINKING_ROOM, usageCostUsd, type Usage } from './_cost.ts';
import { TranslateError } from './_errors.ts';

/** Our own products with a string table (Ingame is the build pipeline, not this op). */
export const APP_PRODUCTS = ['web', 'app', 'uploader', 'extension', 'starscape'] as const;
export type AppProduct = (typeof APP_PRODUCTS)[number];

/** Target languages: the web app's APP_LANGUAGES minus English (src/app/core/locale/locale.types.ts). */
export const APP_TARGET_LANGS = ['de', 'es', 'es-419', 'fr', 'hi', 'it', 'ja', 'ko', 'pl', 'pt-BR', 'ru', 'tr', 'zh-Hans', 'zh-Hant'] as const;

export const APP_LANG_NAMES: Record<string, string> = {
  de: 'German', es: 'Spanish (Spain)', 'es-419': 'Spanish (Latin America)', fr: 'French', hi: 'Hindi', it: 'Italian',
  ja: 'Japanese', ko: 'Korean', pl: 'Polish', 'pt-BR': 'Portuguese (Brazil)', ru: 'Russian', tr: 'Turkish',
  'zh-Hans': 'Simplified Chinese', 'zh-Hant': 'Traditional Chinese',
};

const PRODUCT_NAMES: Record<AppProduct, string> = {
  web: 'the Verse Companion web app (an unofficial Star Citizen fan companion: ship database, loadouts, news, hangar)',
  app: 'the Verse Companion desktop/mobile app (an unofficial Star Citizen fan companion)',
  uploader: 'the Verse Companion Data Uploader (a desktop tool that extracts Star Citizen game data and uploads it)',
  extension: 'the Verse Companion browser extension (imports the ship list of the RSI hangar page)',
  starscape: 'Starscape, a Windows tray app that rotates Star Citizen wallpapers',
};

/** One slice per request: small enough to answer well inside an edge request (150 s). */
export const APP_MAX_ITEMS = 60;
export const APP_MAX_KEY = 300;
export const APP_MAX_EN = 4000;
export const APP_MAX_CHARS = 40_000;
/** The glossary is shared with the game strings; a short excerpt keeps an app slice cheap. */
export const APP_GLOSSARY_CHARS = 6000;
/** A synchronous request pays the list price: PRICES in _cost.ts are the batch rate (50 % of list). */
export const SYNC_PRICE_FACTOR = 2;
const OUT_TOK_PER_CHAR = 1.2;

export interface AppItem {
  k: string;
  en: string;
}

export interface AppRequest {
  product: AppProduct;
  lang: string;
  items: AppItem[];
}

/** Checks the body of an `app_translate` call; a bad one throws `translate.bad_params`. */
export function parseAppRequest(body: unknown): AppRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const product = String(b['product'] ?? '');
  const lang = String(b['lang'] ?? '');
  const raw = b['items'];
  const bad = () => new TranslateError('translate.bad_params');
  if (!(APP_PRODUCTS as readonly string[]).includes(product)) throw bad();
  if (!(APP_TARGET_LANGS as readonly string[]).includes(lang)) throw bad();
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > APP_MAX_ITEMS) throw bad();
  const seen = new Set<string>();
  let chars = 0;
  const items: AppItem[] = [];
  for (const it of raw) {
    const k = (it as Record<string, unknown>)?.['k'];
    const en = (it as Record<string, unknown>)?.['en'];
    if (typeof k !== 'string' || typeof en !== 'string') throw bad();
    if (!k || k.length > APP_MAX_KEY || en.length > APP_MAX_EN || seen.has(k)) throw bad();
    seen.add(k);
    chars += k.length + en.length;
    items.push({ k, en });
  }
  if (chars > APP_MAX_CHARS) throw bad();
  return { product: product as AppProduct, lang, items };
}

// ngx-translate {{ x }}, ICU-free {x} / {0}, HTML-ish markup, chrome.i18n $NAME$, printf, real or escaped line breaks.
const APP_TOKEN_SRC = '\\{\\{[^}]*\\}\\}|\\{[A-Za-z0-9_.]+\\}|<\\/?[A-Za-z][^>]*>|\\$[A-Za-z0-9_]+\\$|%[sd]|\\r?\\n|\\\\n';

export function appTokens(s: string): string[] {
  return s.match(new RegExp(APP_TOKEN_SRC, 'g')) ?? [];
}

export function appMask(s: string): { m: string; toks: string[] } {
  const toks: string[] = [];
  const m = s.replace(new RegExp(APP_TOKEN_SRC, 'g'), (x) => {
    toks.push(x);
    return `⟦${toks.length}⟧`;
  });
  return { m, toks };
}

export function appUnmask(s: string, toks: string[]): string {
  return s.replace(/⟦(\d+)⟧/g, (_, n) => toks[Number(n) - 1] ?? `⟦${n}⟧`);
}

function sameTokens(out: string, toks: string[]): boolean {
  const got = (out.match(/⟦\d+⟧/g) ?? []).sort();
  const want = toks.map((_, i) => `⟦${i + 1}⟧`).sort();
  return got.length === want.length && got.every((v, i) => v === want[i]);
}

export function appSystem(product: AppProduct, lang: string, glossary: GlossaryRow[]): string {
  const name = APP_LANG_NAMES[lang] ?? lang;
  const terms = glossaryBlock(glossary, APP_GLOSSARY_CHARS);
  return `You are a senior software localizer translating the user interface of ${PRODUCT_NAMES[product]} from English into ${name}.
- Natural, concise ${name} UI language; address the user informally where the language has a choice (German "du").
- Keep product and proper names in English: Verse Companion, Starscape, Star Citizen, RSI, CIG, ship and manufacturer names, star systems, places.
- Star Citizen game terms follow the glossary below (taken from the game's official translation).
${CASE_RULE}
- Tokens like ⟦1⟧ are placeholders (variables, markup, line breaks). Copy every token exactly once, unchanged; move them only where the target word order requires it. Never add line breaks.
- The key tells the context (a dotted path such as "settings.account.title").
- The input is JSON {"s":[["<key>","<english>"],...]}. Return only JSON {"t":[...]}: one translated string per input string, flat, in input order, same length as the input.
${terms ? `\nGLOSSARY (English => ${name}):\n${terms}` : ''}`;
}

export function appUserMessage(items: AppItem[]): { user: string; masks: { toks: string[] }[] } {
  const masks: { toks: string[] }[] = [];
  const s = items.map((it) => {
    const m = appMask(it.en);
    masks.push({ toks: m.toks });
    return [it.k, m.m];
  });
  return { user: JSON.stringify({ s }), masks };
}

/** max_tokens of one slice: twice the expected answer plus the room to think, like maxTokensFor of the game strings. */
export function appMaxTokens(items: AppItem[]): number {
  const chars = items.reduce((a, it) => a + it.en.length, 0);
  return Math.min(16_000, Math.ceil(1024 + chars * OUT_TOK_PER_CHAR * 2 + items.length * 8)) + THINKING_ROOM;
}

/** Upper bound of what one request may cost (list price), for the cap check before it is sent. */
export function appEstimateUsd(model: string, system: string, user: string, maxTokens: number): number {
  const p = priceOf(model);
  const inTok = Math.ceil((system.length + user.length) * 0.9);
  return ((inTok * p.in + maxTokens * p.out) / 1e6) * SYNC_PRICE_FACTOR;
}

export function appCostUsd(model: string, usage: Usage): number {
  return usageCostUsd(model, usage) * SYNC_PRICE_FACTOR;
}

export interface AppResult {
  accepted: { k: string; en: string; text: string }[];
  rejected: string[];
}

/** Reads the model's `{"t":[...]}`; an answer that broke a placeholder, came back empty or is missing is rejected. */
export function parseAppAnswer(text: string, items: AppItem[], masks: { toks: string[] }[]): AppResult {
  let t: unknown;
  try {
    t = (JSON.parse(text) as { t?: unknown }).t;
  } catch {
    t = null;
  }
  const list = Array.isArray(t) ? t : [];
  const accepted: AppResult['accepted'] = [];
  const rejected: string[] = [];
  items.forEach((it, i) => {
    const out = list[i];
    const toks = masks[i]?.toks ?? [];
    if (typeof out !== 'string' || !out.trim() || /[\r\n]/.test(out) || !sameTokens(out, toks)) {
      rejected.push(it.k);
      return;
    }
    accepted.push({ k: it.k, en: it.en, text: appUnmask(out, toks) });
  });
  return { accepted, rejected };
}

/** The request body for the Messages API (structured output, like the game-string requests). */
export function appRequestParams(model: string, maxTokens: number, system: string, user: string): Record<string, unknown> & { model: string } {
  return {
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: OUTPUT_SCHEMA } },
  };
}
