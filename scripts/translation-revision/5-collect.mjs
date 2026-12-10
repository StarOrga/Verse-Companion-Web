// Step 5: read the ended batches, check every returned text, keep the good ones.
//   node 5-collect.mjs    -> work/results.json { h: { t, id } }, work/retry.json, work/rates.json,
//                            work/sample.txt (changed items to read), a summary on stdout
// A text that fails a check is not taken: the current German stays and the item goes to the retry
// round with a note that says what was wrong.

import fs from 'node:fs';
import { maskedOutputOk, unmask } from '../../supabase/functions/translate-orchestrator/_mask.ts';
import { glossaryFailures, qaIndex } from '../../supabase/functions/translate-orchestrator/_qa.ts';
import { batchStatus, readBatch } from './llm.mjs';
import { readJson, spent, wpath, writeJson, wrongDnt } from './lib.mjs';
import { limitOf, UML } from './units.mjs';

const units = readJson(wpath('units.json'));
const byH = new Map(units.map((u) => [u.h, u]));
const batches = readJson(wpath('batches.json'), {});
const noName = wrongDnt();
const dnt = qaIndex(readJson(wpath('glossary.json'), []).filter((g) => g.category === 'dnt' && !noName.has(g.source_term)));

// Every German word the table already has: a word that is new, has ae/oe/ue/ss and whose umlaut
// spelling exists there is a transliteration ("Kuehler" while "Kühler" is known).
const WORD = /\p{L}[\p{L}-]*\p{L}|\p{L}/gu;
const known = new Set();
for (const src of [readJson(wpath('cig.json')), Object.fromEntries(units.map((u) => [u.h, u.cur ?? '']))]) {
  for (const v of Object.values(src)) for (const w of v.match(WORD) ?? []) known.add(w.toLowerCase());
}
for (const u of units) for (const w of u.en.match(WORD) ?? []) known.add(w.toLowerCase());
function transliterated(text) {
  for (const w of text.match(WORD) ?? []) {
    const lw = w.toLowerCase();
    if (known.has(lw) || !/ae|oe|ue|ss/.test(lw)) continue;
    const forms = [lw.replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü'), lw.replace(/ss/g, 'ß')];
    forms.push(forms[0].replace(/ss/g, 'ß'));
    if (forms.some((f) => f !== lw && known.has(f))) return w;
  }
  return null;
}

const URL_RE = /https?:\/\/\S+|www\.\S+/gi;
const umlauts = (s) => (s.match(/[äöüÄÖÜß]/g) ?? []).length;
const edge = (s) => [s.match(/^\s*/)[0], s.match(/\s*$/)[0]];

/** { text } when the answer is taken, { same } when it changes nothing, { why, note } when it is refused. */
function check(u, meta, masked) {
  if (typeof masked !== 'string' || !masked.trim()) return { why: 'empty', note: 'the answer was empty' };
  // One or two characters (a key cap, an initial): too little to judge, the current one stays.
  if (u.cur && u.en.trim().length <= 2) return { same: true };
  if (/[\r\n]/.test(masked)) return { why: 'newline', note: 'no line breaks: the text is one line' };
  if (!maskedOutputOk(masked, meta.toks)) return { why: 'tokens', note: 'every ⟦n⟧ placeholder of the English exactly once, unchanged' };
  // Leading and trailing blanks belong to the string's layout: they follow the English.
  const [lead, trail] = edge(u.en);
  const text = lead + unmask(masked, meta.toks).trim() + trail;
  if (text === u.cur) return { same: true };
  const srcUrls = new Set((u.en.match(URL_RE) ?? []).map((x) => x.toLowerCase()));
  if ((text.match(URL_RE) ?? []).some((x) => !srcUrls.has(x.toLowerCase()))) return { why: 'url', note: 'no URL the English does not have' };
  const tl = transliterated(text);
  if (tl) return { why: 'translit', note: `"${tl}" is a transliteration: write the umlaut or use another word` };
  const bad = glossaryFailures(u.en, text, dnt);
  if (bad.length && !(u.cur && glossaryFailures(u.en, u.cur, dnt).length)) return { why: 'name', note: `the name "${bad[0].slice(9)}" stays as in the English` };
  if (u.label) {
    const max = limitOf(u.en);
    if (text.length > max) {
      // Shorter than before is progress; it is taken and tried once more.
      if (u.cur && text.length < u.cur.length) return { text, again: `still too long: ${text.length} characters, at most ${max}` };
      return { why: 'too_long', note: `too long: ${text.length} characters, at most ${max}` };
    }
    // A revision must not bring an umlaut into a label that had none.
    if (UML.test(text) && u.cur && !UML.test(u.cur) && u.cur.length <= max) return { why: 'new_umlaut', note: 'the current label has no ä/ö/ü/ß: do not bring one in' };
  } else {
    if (u.cur && umlauts(u.cur) >= 4 && umlauts(text) <= umlauts(u.cur) * 0.4 && text.length >= u.cur.length * 0.7) {
      return { why: 'umlauts_gone', note: 'running text keeps normal German with umlauts' };
    }
    if (u.en.length >= 60 && (text.length < u.en.length * 0.5 || text.length > u.en.length * 2.3)) {
      return { why: 'ratio', note: 'the text must carry the whole English, nothing more' };
    }
    if (text === u.en && u.cur && u.en.trim().split(/\s+/).length > 4) return { why: 'english', note: 'translate the text' };
  }
  return { text };
}

// ── read every ended batch once (cached under work/res) ──
const names = Object.keys(batches).sort((a, b) => (batches[a].at < batches[b].at ? -1 : 1));
const pending = [];
for (const name of names) {
  const f = wpath('res', `${name}.json`);
  if (fs.existsSync(f)) continue;
  const st = await batchStatus(batches[name].id);
  if (st.status !== 'ended') {
    pending.push(`${name}: ${st.status} ${JSON.stringify(st.counts)}`);
    continue;
  }
  writeJson(f, Object.fromEntries(await readBatch(name)));
}

const results = {};
const refused = new Map();
const again = new Map();
const unreviewed = new Set();
const reviewed = new Set();
const stat = { requests: 0, failed_requests: 0, by_why: {}, usage: { L: { n: 0, in: 0, out: 0 }, T: { n: 0, in: 0, out: 0 } } };
for (const name of names) {
  const res = readJson(wpath('res', `${name}.json`));
  if (!res) continue;
  const { metas } = readJson(wpath('req', `${name}.json`));
  for (const [id, meta] of Object.entries(metas)) {
    const r = res[id];
    stat.requests++;
    const s = /^(R\d+)?L/.test(id) ? 'L' : 'T';
    if (r?.usage) {
      stat.usage[s].n++;
      stat.usage[s].in += r.usage.input_tokens ?? 0;
      stat.usage[s].out += r.usage.output_tokens ?? 0;
    }
    if (!r?.ok || !Array.isArray(r.json?.r)) {
      stat.failed_requests++;
      stat.by_why[`request:${r?.why ?? 'missing'}`] = (stat.by_why[`request:${r?.why ?? 'missing'}`] ?? 0) + 1;
      for (const m of meta) if (!reviewed.has(m.h)) unreviewed.add(m.h);
      continue;
    }
    for (const m of meta) {
      reviewed.add(m.h);
      unreviewed.delete(m.h);
      // A later round speaks last: what an earlier round sent back is open again only if this one fails too.
      refused.delete(m.h);
      again.delete(m.h);
    }
    const seen = new Set();
    for (const x of r.json.r) {
      const m = meta[x.i];
      if (!m || seen.has(x.i)) continue;
      seen.add(x.i);
      const u = byH.get(m.h);
      const c = check(u, m, x.t);
      if (c.same) continue;
      if (c.why) {
        stat.by_why[c.why] = (stat.by_why[c.why] ?? 0) + 1;
        refused.set(m.h, c.note);
        continue;
      }
      // `p`: what an earlier round had made of it (the judge of step 5c may prefer that).
      const before = results[m.h]?.t;
      results[m.h] = { t: c.text, id, ...(before && before !== c.text ? { p: before } : {}) };
      if (c.again) again.set(m.h, c.again);
    }
    // A string without German that the answer left out is still open.
    for (const m of meta) if (byH.get(m.h).cur == null && !results[m.h] && !refused.has(m.h)) refused.set(m.h, 'this string has no German yet: translate it');
  }
}

// The second reader (5c-judge.mjs): a label it sent back returns to what it was, or takes the text it gave.
const judged = readJson(wpath('judged.json'), {});
const judge = { back: 0, other: 0 };
for (const [h, j] of Object.entries(judged)) {
  if (j.kept || results[h]?.t !== j.b) continue;
  if (j.t == null) {
    delete results[h];
    judge.back++;
  } else {
    results[h] = { t: j.t, id: 'judge' };
    judge.other++;
  }
}

// Hand corrections of single strings speak last (work/fixes.json: { "<English>": "<German>" }).
const fixes = readJson(wpath('fixes.json'), {});
const byEn = new Map(units.map((u) => [u.en, u]));
let fixed = 0;
for (const [e, t] of Object.entries(fixes)) {
  const u = byEn.get(e);
  if (!u) continue;
  if (t === u.cur) delete results[u.h];
  else results[u.h] = { t, id: 'hand' };
  fixed++;
}
writeJson(wpath('results.json'), results);
const round = 1 + Math.max(0, ...names.map((n) => Number(n.match(/^R(\d+)-/)?.[1] ?? 0)));
const items = [
  ...[...unreviewed].map((h) => ({ h })),
  ...[...refused].map(([h, note]) => ({ h, note })),
  ...[...again].map(([h, note]) => ({ h, note })),
];
writeJson(wpath('retry.json'), { round, items });

const rates = {};
for (const s of ['L', 'T']) {
  const g = stat.usage[s];
  if (g.n) rates[s] = Math.round(((g.in * 2 + g.out * 10) / 1e6 / g.n) * 1e4) / 1e4;
}
writeJson(wpath('rates.json'), rates);

// ── what changed ──
const sum = { reviewed: reviewed.size, changed: Object.keys(results).length, judge, fixed, refused: refused.size, again: again.size, unreviewed: unreviewed.size };
const lab = { n: 0, uml_before: 0, uml_after: 0, long_before: 0, long_after: 0 };
for (const h of reviewed) {
  const u = byH.get(h);
  if (!u.label) continue;
  const t = results[h]?.t ?? u.cur ?? '';
  lab.n++;
  if (u.cur && UML.test(u.cur)) lab.uml_before++;
  if (UML.test(t)) lab.uml_after++;
  if (u.cur && u.cur.length > limitOf(u.en)) lab.long_before++;
  if (t.length > limitOf(u.en)) lab.long_after++;
}
const lines = [];
const changed = Object.entries(results);
const step = Math.max(1, Math.floor(changed.length / 400));
changed.forEach(([h, r], i) => {
  if (i % step) return;
  const u = byH.get(h);
  lines.push(`${u.label ? 'L' : 'T'} ${u.kind} ${u.key}\n  EN  ${u.en}\n  OLD ${u.cur ?? '—'}\n  NEW ${r.t}\n`);
});
fs.writeFileSync(wpath('sample.txt'), lines.join('\n'));
console.log(JSON.stringify({ ...sum, labels: lab, stat, rates, pending, spent: spent() }, null, 1));
