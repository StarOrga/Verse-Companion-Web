// Content diff: which (key, sha256(english)) pairs still need a translation.
// Trigger = content diff, never build novelty (contract § Ground rules).

import { sha256HexSync } from './_sha256.ts';

export interface TmEntry {
  t: string;
  o: 'ai' | 'cig' | 'admin' | 'community';
  m?: string;
  at?: string;
  /** Source id (translation_sources.id) for community entries. */
  src?: string;
  /** Licence of the source text (SPDX-ish), community entries only. */
  lic?: string;
  /** Id of the revision run that rewrote this entry (`scripts/translation-revision`). */
  rv?: string;
  /**
   * Revised community entries: short hash (`revisionBase`, _seed.ts) of the pack line the revision was
   * made from. An import that still finds that line leaves the revision alone.
   */
  rb?: string;
}

export interface UniqueText {
  /** sha256 hex of the English text. */
  h: string;
  en: string;
  /** All keys that carry this exact English text (sorted). */
  keys: string[];
}

/** sha256 hex of a text. Async for its callers' sake; the work is synchronous (_sha256.ts says why). */
export async function sha256Hex(s: string): Promise<string> {
  return sha256HexSync(s);
}

/**
 * CIG's value wins only when it is a real translation of the current English:
 * not missing, not blank, not identical to English, not a `! … NOT FOUND` marker.
 */
export function isCigValid(en: string, cig: string | undefined): boolean {
  if (cig === undefined) return false;
  if (!cig.trim() || cig === en) return false;
  if (cig.startsWith('! ')) return false;
  return true;
}

export interface DiffCounts {
  keys: number;
  cig: number;
  blank: number;
  tm: number;
  forced: number;
  todo: number;
  /** Untranslated keys left out because their English is unchanged vs the base build (delta mode). */
  unchanged: number;
}

export interface DiffResult {
  /** Not in the TM (or forced): to translate, one entry per distinct English text. */
  todo: UniqueText[];
  /** Overlay entries already known from the TM: key → { h, t }. */
  reused: Record<string, { h: string; t: string }>;
  counts: DiffCounts;
}

export interface DiffInput {
  en: Record<string, string>;
  cig: Record<string, string>;
  tm: Record<string, TmEntry>;
  /** Glossary terms flagged needs_retranslate: strings containing them skip the TM. */
  forceTerms?: string[];
  /** 'delta' (default): only keys new/changed vs `baseEn` are candidates. 'full': the whole gap. */
  mode?: 'delta' | 'full';
  /** English table of the base build (delta mode). */
  baseEn?: Record<string, string> | null;
  hash?: (s: string) => Promise<string>;
}

export async function diffStrings(input: DiffInput): Promise<DiffResult> {
  const hash = input.hash ?? sha256Hex;
  const force = (input.forceTerms ?? []).map((t) => t.toLowerCase()).filter(Boolean);
  const cache = new Map<string, string>();
  const todoMap = new Map<string, UniqueText>();
  const reused: Record<string, { h: string; t: string }> = {};
  const counts: DiffCounts = { keys: 0, cig: 0, blank: 0, tm: 0, forced: 0, todo: 0, unchanged: 0 };
  const delta = (input.mode ?? 'delta') === 'delta';
  if (delta && !input.baseEn) throw new Error('translate.no_base_build');

  for (const key of Object.keys(input.en).sort()) {
    const en = input.en[key];
    counts.keys++;
    if (!en || !en.trim()) {
      counts.blank++;
      continue;
    }
    const cigOk = isCigValid(en, input.cig[key]);
    let h = cache.get(en);
    if (!h) cache.set(en, (h = await hash(en)));
    const hit = input.tm[h];
    // Precedence (concept 2026-11-08): admin correction > CIG's own valid translation (blind, the
    // app applies it, so it never enters the overlay) > TM entry (community / ai).
    if (cigOk) {
      if (hit?.o === 'admin') {
        counts.tm++;
        reused[key] = { h, t: hit.t };
      } else counts.cig++;
      continue;
    }
    const lower = force.length ? en.toLowerCase() : '';
    // An admin's own wording is never sent for retranslation: the admin who flags a term edits those.
    const forced = !!hit && hit.o !== 'admin' && force.some((t) => lower.includes(t));
    if (hit && !forced) {
      counts.tm++;
      reused[key] = { h, t: hit.t };
      continue;
    }
    // Delta: an untranslated key whose English did not change is back catalogue, never a candidate.
    if (delta && !forced && input.baseEn![key] === en) {
      counts.unchanged++;
      continue;
    }
    if (forced) counts.forced++;
    const u = todoMap.get(h);
    if (u) u.keys.push(key);
    else todoMap.set(h, { h, en, keys: [key] });
  }
  const todo = [...todoMap.values()];
  counts.todo = todo.length;
  return { todo, reused, counts };
}
