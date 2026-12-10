// Step 5c: a second reader for the revised labels. Every label the revision changed is shown to a
// fresh call next to what it was before; a change that costs meaning or natural German goes back.
// The rule says "avoid the umlaut where a natural alternative exists": this is the check on "natural".
//   node 5c-judge.mjs            -> work/judged.json { h: { b, t } }  (t null = the label goes back)
//   node 5-collect.mjs           applies it (only where the judged text is still the result)
//   node 5c-judge.mjs --forget-floor   drops the verdicts on labels whose limit the floor of
//                                units.mjs raised (run 5-collect.mjs, then judge them again)
// Answers are kept per request under work/judge/, so a stopped run goes on where it was.

import fs from 'node:fs';
import { sameMultiset, tokensOf } from '../../supabase/functions/translate-orchestrator/_mask.ts';
import { call, params } from './llm.mjs';
import { pool, readJson, spent, wpath, writeJson } from './lib.mjs';
import { limitOf, ratioLimit, UML } from './units.mjs';

const PER = Number(process.env.JUDGE_ITEMS || 80);
const SYSTEM = `You check a revision of German interface labels of the space game Star Citizen before it goes live in the game. Each item has the English label, A (the German label before the revision), B (the revised label), sometimes C (an earlier step of the revision) and L (the most characters the box shows).

Why the labels were revised: several in-game fonts have no glyph for ä, ö, ü and ß, and a label that is too long is cut off. So a label should avoid those letters and stay within L, where a natural alternative exists. That goal never outranks meaning or natural German: where no natural alternative exists, the letter stays.

Read B as a German player reads it in the game's interface, then decide:
- B stays (leave the item out of your answer) when it says what the English says here, is correct and idiomatic German in the register of a game interface, and is no worse than A apart from what it gains in letters or length. English game terms that German players really use are fine (Loadout, Turret, Cooler, Items, Reset, Skills, Decoy, Noise, Outpost, Security, Bounty), and so are product, paint and variant names kept in English.
- "a": B is worse than A in a way a player notices. It shifts or narrows the meaning ("Überreste" to "Leichen", "Piraterie" to "Kaperei", "Höhle" to "Grotte", "verfügbar" to "vorhanden" where "can be used" is meant), it is a rare, stilted, official or regional word ("Rückzug" to "Abziehen", "Überdosis" to "Intoxikiert"), it is slang the interface would not use, it puts an English word where German players would say the German one, or it changed a label that had none of those letters, fit L and was right.
- "c": C is right and B is not.
- "x": neither A, B nor C is right and you know a better label; give it in "t". It is correct and natural, has no ä/ö/ü/ß if that reads natural (never a transliteration like ae/oe/ue/ss), is at most L characters, keeps every placeholder and tag of the English (~mission(...), %ls, %s, %i, [..], <..>) exactly, and is one line. Use it also for a slip in B that is quickly mended (wrong gender or ending, a typo, wrong case style compared with the English).
- A stood in the game until now. Where A has none of those letters and fits L, B stays only if it mends a real fault of A: a wrong meaning or word, casing or numerals unlike the English, stray blanks, English left untranslated for no reason. A shorter or different word alone is no reason ("Speichern" to "Merken", "Ablehnen" to "Nein", "Abbrechen" to "Abbruch", "Belohnung" to "Lohn": all "a").
- An abbreviation with a period ("Verk.", "Bearb.", "Handsch.") is right only where the full word does not fit L.
- A cockpit or display abbreviation that A kept as in the English (MISL, FLT, RFL, PWR, GSAF) stays as A; never invent a German abbreviation for one.
- A label longer than L is cut off in the game: choose one only when nothing else is right.
- Taste is no reason. Of two equally good words B stays.

Answer with JSON only: {"r":[{"i":<n>,"v":"a"|"c"|"x","t":"<text, only with x>"}]} holding ONLY the items where B does not stay. {"r":[]} is a valid answer.`;

const SCHEMA = {
  type: 'object',
  properties: {
    r: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, v: { type: 'string', enum: ['a', 'c', 'x'] }, t: { type: 'string' } },
        required: ['i', 'v'],
        additionalProperties: false,
      },
    },
  },
  required: ['r'],
  additionalProperties: false,
};

const units = readJson(wpath('units.json'));
const results = readJson(wpath('results.json'), {});
const judged = readJson(wpath('judged.json'), {});

if (process.argv.includes('--forget-floor')) {
  let dropped = 0;
  for (const u of units) {
    if (u.label && ratioLimit(u.en) < limitOf(u.en) && judged[u.h]) {
      delete judged[u.h];
      dropped++;
    }
  }
  writeJson(wpath('judged.json'), judged);
  console.log(JSON.stringify({ dropped }));
  process.exit(0);
}

// What is judged: a changed label that had German before and has no verdict on this very text yet.
const todo = units.filter((u) => u.label && u.cur && results[u.h] && results[u.h].id !== 'hand' && results[u.h].id !== 'judge' && judged[u.h]?.b !== results[u.h].t && !judged[u.h]?.kept);
const chunks = [];
for (let i = 0; i < todo.length; i += PER) chunks.push(todo.slice(i, i + PER));
console.log(JSON.stringify({ labels: todo.length, requests: chunks.length, spent: spent() }));
if (!process.argv.includes('--go')) process.exit(0);

fs.mkdirSync(wpath('judge'), { recursive: true });
const edge = (s) => [s.match(/^\s*/)[0], s.match(/\s*$/)[0]];
const n = { kept: 0, a: 0, c: 0, x: 0, x_refused: 0, failed: 0 };

await pool(chunks, Number(process.env.JUDGE_POOL || 10), async (chunk, ci) => {
  const user = chunk.map((u, i) => {
    const r = results[u.h];
    const c = r.p && r.p !== r.t && r.p !== u.cur ? `\nC: ${r.p}` : '';
    return `[${i}] L=${limitOf(u.en)}\nEN: ${u.en}\nA: ${u.cur}\nB: ${r.t}${c}`;
  }).join('\n\n');
  let res;
  try {
    res = await call('judge', params({ system: SYSTEM, user, schema: SCHEMA, effort: process.env.JUDGE_EFFORT || 'high', maxTokens: 16000 }));
  } catch (e) {
    res = { ok: false, why: String(e.message ?? e).slice(0, 120) };
  }
  if (!res.ok || !Array.isArray(res.json?.r)) {
    n.failed++;
    return;
  }
  const said = new Map(res.json.r.map((x) => [x.i, x]));
  chunk.forEach((u, i) => {
    const r = results[u.h];
    const x = said.get(i);
    if (!x) {
      judged[u.h] = { b: r.t, kept: true };
      n.kept++;
      return;
    }
    let t = null; // back to A
    if (x.v === 'c' && r.p && r.p !== u.cur) t = r.p;
    else if (x.v === 'x') {
      const [lead, trail] = edge(u.en);
      const own = lead + String(x.t ?? '').trim() + trail;
      const max = limitOf(u.en);
      const ok = own.trim() && !/[\r\n]/.test(own) && sameMultiset(tokensOf(u.en), tokensOf(own)) &&
        own.length <= Math.max(max, Math.min(r.t.length, u.cur.length)) &&
        !(UML.test(own) && !UML.test(u.cur) && u.cur.length <= max);
      if (ok && own !== u.cur) t = own;
      else if (!ok) n.x_refused++;
    }
    judged[u.h] = { b: r.t, t, v: x.v };
    n[x.v]++;
  });
  writeJson(wpath('judged.json'), judged);
  if (ci % 10 === 0) console.log(`request ${ci + 1}/${chunks.length}, spent ${spent()} USD`);
});
writeJson(wpath('judged.json'), judged);
console.log(JSON.stringify({ ...n, spent: spent() }));
