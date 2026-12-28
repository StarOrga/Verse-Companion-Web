// The locale publish after a finalize as a chain of requests, one language each
// (_self-call.ts). It used to run on the worker that answered `finalize`, which has
// spent most of its 2 s of CPU on the ingest: for 4.10.3 LIVE (2026-11-21) that
// worker died during the publish, no language reached R2, nothing but a log line
// said so, and the translation pipeline found no English source for the build.
//
// A step publishes the first language of `langs` and hands the rest, with what it
// and the steps before it achieved (`done`), to the next request. The last step
// opens the translation jobs from `done`. English goes first: it is the source
// the translation pipeline needs and the fallback of every client.

import { LANG_RE } from './_locale-shards.ts';

export interface LocaleStepResult {
  lang: string;
  verified: boolean;
}

export interface LocaleChainBody {
  build_id: string;
  /** Languages still to publish; null = the first step, which reads them from the staging rows. */
  langs: string[] | null;
  done: LocaleStepResult[];
}

/** Every build has at most a few dozen languages; anything longer is no body of ours. */
export const LOCALE_CHAIN_MAX_LANGS = 64;

/** English first, the others in their given order, each once. */
export function orderLangs(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of list.includes('en') ? ['en', ...list] : list) {
    if (!seen.has(l)) {
      seen.add(l);
      out.push(l);
    }
  }
  return out;
}

/** The `langs` / `done` of a chain step, or null when they are malformed. */
export function parseLocaleChain(buildId: string, langs: unknown, done: unknown): LocaleChainBody | null {
  let list: string[] | null = null;
  if (langs !== undefined && langs !== null) {
    if (!Array.isArray(langs) || langs.length > LOCALE_CHAIN_MAX_LANGS) return null;
    if (!langs.every((l) => typeof l === 'string' && LANG_RE.test(l))) return null;
    list = langs as string[];
  }
  const prev: LocaleStepResult[] = [];
  if (done !== undefined && done !== null) {
    if (!Array.isArray(done) || done.length > LOCALE_CHAIN_MAX_LANGS) return null;
    for (const d of done) {
      const r = d as { lang?: unknown; verified?: unknown } | null;
      if (!r || typeof r.lang !== 'string' || !LANG_RE.test(r.lang) || typeof r.verified !== 'boolean') return null;
      prev.push({ lang: r.lang, verified: r.verified });
    }
  }
  return { build_id: buildId, langs: list, done: prev };
}

/** Tries of the staging read that starts the chain (`codex_locale_langs`) before the chain gives up. */
export const LANGS_READ_ATTEMPTS = 3;
/** Wait before the next try, times the try: 5 s, then 10 s (waiting costs the worker no CPU). */
export const LANGS_READ_DELAY_MS = 5_000;

/**
 * The first read of the chain, tried again while Postgres cancels it on its statement timeout. Right
 * after a finalize the database is at its busiest: for 5.0.0 LIVE (build 6a67023c, 2026-12-19) this
 * read timed out once, the chain ended before its first language, no table reached R2 and every
 * translation import of the build failed with `translate.english_missing` (#527). Any other error,
 * and the last timeout, is thrown as before.
 */
export async function readLangsRetrying<T>(
  read: () => Promise<T>,
  retryable: (e: unknown) => boolean,
  sleep: (ms: number) => Promise<void>,
  attempts = LANGS_READ_ATTEMPTS,
  delayMs = LANGS_READ_DELAY_MS,
): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await read();
    } catch (e) {
      if (n >= attempts || !retryable(e)) throw e;
      await sleep(delayMs * n);
    }
  }
}
