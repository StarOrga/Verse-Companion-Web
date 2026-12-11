// What the run works on: one unit per distinct English text of the current LIVE build.
// The TM holds one translation per English text (hash), CIG's own table one per key.

import { isCigValid } from '../../supabase/functions/translate-orchestrator/_diff.ts';
import { mask, placeholderRe, sameMultiset, tokensOf } from '../../supabase/functions/translate-orchestrator/_mask.ts';
import { readJson, sha, wpath } from './lib.mjs';

export const SHORT_MAX = 40;
export const UML = /[äöüÄÖÜß]/;
/** A short text: what the QA gate calls short (`_qa.ts`), one line. */
export const isShort = (en) => en.length <= SHORT_MAX && !en.includes('\\n');
/** Longest target the QA gate lets a short text have. */
/** A one-word English label ("Save", "Buy") is no measure of its box: German gets this much anyway. */
export const SHORT_FLOOR = 12;
/** The limit without that floor (what the first rounds of the 2026-12 run measured against). */
export const ratioLimit = (en) => Math.max(Math.floor(en.length * 1.4), en.length + 2);
export const limitOf = (en) => Math.max(ratioLimit(en), SHORT_FLOOR);
/** Key families that are spoken lines (subtitles), however short. */
const SPOKEN = /^(dlg|ph|dxsh|sc|contractor|human)_/i;
const sentenceLike = (en) => /[.!?…]['"”“)]?\s*$/.test(en) || (/[,;]/.test(en) && en.trim().split(/\s+/).length > 3);
/**
 * A UI label (button, menu entry, item or component name, readout): short, not spoken, not a sentence.
 * Only labels fall under the short-text rule; a short subtitle is running text.
 */
export const isLabel = (key, en) => isShort(en) && !SPOKEN.test(key) && !sentenceLike(en);
export const tooLong = (en, t) => t.length > limitOf(en);
/** A label breaks the rule when it shows an umlaut / ß or does not fit. */
export const breaksLabelRule = (key, en, t) => isLabel(key, en) && (UML.test(t) || tooLong(en, t));

export function loadTables() {
  return {
    en: readJson(wpath('en.json')), cig: readJson(wpath('cig.json')), tm: readJson(wpath('tm.json')),
    glossary: readJson(wpath('glossary.json'), []), meta: readJson(wpath('meta.json')),
  };
}

/**
 * kind: 'tm' (a TM entry fills keys CIG leaves open), 'gap' (such keys, no entry yet),
 * 'cig' (only CIG-translated keys, and CIG's one wording breaks the label rule).
 * `cigRef`: CIG's wording of this English when every CIG key agrees, else null.
 */
export function buildUnits({ en, cig, tm }) {
  const by = new Map();
  for (const key of Object.keys(en).sort()) {
    const e = en[key];
    if (!e || !e.trim()) continue;
    const h = sha(e);
    let u = by.get(h);
    if (!u) by.set(h, (u = { h, en: e, key: null, cigKey: null, tmKeys: 0, cigKeys: 0, cigTexts: new Map() }));
    if (isCigValid(e, cig[key])) {
      u.cigKeys++;
      u.cigKey ??= key;
      u.cigTexts.set(cig[key], (u.cigTexts.get(cig[key]) ?? 0) + 1);
    } else {
      u.tmKeys++;
      u.key ??= key;
    }
  }
  const units = [];
  for (const u of by.values()) {
    const entry = Object.hasOwn(tm, u.h) ? tm[u.h] : null;
    const cigRef = u.cigTexts.size === 1 ? [...u.cigTexts.keys()][0] : null;
    const key = u.key ?? u.cigKey;
    const base = { h: u.h, en: u.en, key, label: isLabel(key, u.en), tmKeys: u.tmKeys, cigKeys: u.cigKeys, cigRef, cigMixed: u.cigTexts.size > 1 };
    if (u.tmKeys > 0) {
      if (entry && (entry.o === 'admin' || entry.o === 'cig')) continue; // never moved
      units.push({ ...base, kind: entry ? 'tm' : 'gap', cur: entry?.t ?? null, o: entry?.o ?? null });
    } else if (cigRef && breaksLabelRule(u.cigKey, u.en, cigRef) && !(entry && entry.o === 'admin')) {
      units.push({ ...base, kind: 'cig', cur: cigRef, o: 'cig' });
    }
  }
  units.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  return units;
}

/**
 * English masked with ⟦n⟧, and the current German with the SAME numbers (a token of the German gets
 * the number of the identical English token). `broken`: the German does not carry the English tokens.
 */
export function maskPair(en, de) {
  const m = mask(en);
  if (de == null) return { en: m.m, toks: m.toks, de: null, broken: false };
  const free = m.toks.map((t, i) => ({ t, n: i + 1, used: false }));
  let broken = !sameMultiset(m.toks, tokensOf(de));
  const out = de.replace(placeholderRe(), (x) => {
    const slot = free.find((f) => !f.used && f.t === x);
    if (!slot) {
      broken = true;
      return x;
    }
    slot.used = true;
    return `⟦${slot.n}⟧`;
  });
  return { en: m.m, toks: m.toks, de: out, broken };
}

/** German words of a text that carry an umlaut or ß (letters and inner hyphens). */
export function umlautWords(t) {
  return (t.replace(placeholderRe(), ' ').match(/[\p{L}][\p{L}-]*[\p{L}]|[\p{L}]/gu) ?? []).filter((w) => UML.test(w));
}

/** "Kühler" -> "Kuehler": what a transliteration of the word would look like. */
export const translit = (w) =>
  w.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss');
