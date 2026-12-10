// Step 3: the term base. Every German word with ä/ö/ü/ß that occurs in labels gets ONE decision
// (a replacement or "keep"), so that thousands of labels in hundreds of requests agree.
//   node 3-terms.mjs    -> work/terms.json  { "<word lower-cased>": { w, to, why, n, keys } }
// Round 1 decides the most frequent words alone; round 2 decides the rest with round 1 as context.

import { call, params } from './llm.mjs';
import { LANG, pool, readJson, wpath, writeJson } from './lib.mjs';

const TOP = 240;
const CHUNK = 220;

const SYSTEM = `You are the lead German localizer of the space game Star Citizen (CIG) and decide its German term base for UI labels.

Why: several in-game fonts (HUD, MFD, ship displays, kiosks, item lists) have no glyph for ä, ö, ü, ß, so those letters show as boxes or vanish, and the label boxes are narrow. Each word below occurs in short German UI labels (buttons, menu entries, item and component names, readouts). Decide for each word, once and for the whole game:

- A replacement ("to"): a natural German word or wording without ä/ö/ü/ß that means the same in this game context and is not longer than the original where possible. Good: "Löschen" -> "Entfernen", "Rüstung" -> "Panzerung", "Auswählen" -> "Wahl", "Ausrüstung" -> "Equipment" or "Gear" only if players say so, else keep. An English game term is right only where German players really say it (Cooler, Shield, Loadout, Quantum Drive, Scan, Turret). A common abbreviation is right where the full word is long or has no alternative ("Größe" -> "Gr.", "Geschwindigkeit" -> "Geschw.").
- Or keep ("to": ""): when no natural alternative exists. Correct German with an umlaut beats a clumsy substitute. Function words (für, über, zurück, während), ordinary verbs and adjectives without a good synonym, and colour names (Grün, Weiß, Türkis) are usually kept.

Hard rules:
- Never transliterate: "Kuehler", "Groesse", "Zurueck", "Weiss" for "Weiß" are wrong. Never invent words. Never change the meaning.
- The replacement has the same grammatical form and capitalisation as the word given (plural stays plural, an infinitive stays an infinitive, a capitalised noun stays capitalised, an all-caps word stays all caps).
- One stem, one decision: inflected forms and compounds of the same stem get the matching form of the same replacement (Geschütz -> Turret means Geschütze -> Turrets, Geschützturm -> Turret). When "decided" words are given, stay consistent with them.
- Proper names of the game (ships, manufacturers, places, products) are never changed: answer "" for them.
- Judge by the examples (English => German label): the English tells you what the word means here.

Input: JSON {"decided":{"<word>":"<replacement or empty = keep>"},"words":[{"w":"<word>","n":<labels using it>,"ex":[["<English>","<German>"],...]}]}.
Output: JSON {"r":[{"w":"<the word as given>","to":"<replacement, or empty to keep>","why":"<at most 8 words>"}]}, one entry per input word, in input order.`;

const SCHEMA = {
  type: 'object',
  properties: {
    r: {
      type: 'array',
      items: {
        type: 'object',
        properties: { w: { type: 'string' }, to: { type: 'string' }, why: { type: 'string' } },
        required: ['w', 'to', 'why'],
        additionalProperties: false,
      },
    },
  },
  required: ['r'],
  additionalProperties: false,
};

const vocab = readJson(wpath('vocab.json'));
const out = readJson(wpath('terms.json'), {});

async function decide(tag, words, decided) {
  const todo = words.filter((v) => !out[v.w.toLowerCase()]);
  if (!todo.length) return;
  const user = JSON.stringify({ decided, words: todo.map((v) => ({ w: v.w, n: v.keys, ex: v.ex.slice(0, 3) })) });
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await call(`terms:${tag}`, params({ system: SYSTEM, user, schema: SCHEMA, effort: 'high', maxTokens: 48000 }));
    if (!res.ok || !Array.isArray(res.json.r)) continue;
    const got = new Map(res.json.r.map((x) => [String(x.w).toLowerCase(), x]));
    for (const v of todo) {
      const x = got.get(v.w.toLowerCase());
      if (x) out[v.w.toLowerCase()] = { w: v.w, to: String(x.to ?? '').trim(), why: String(x.why ?? ''), n: v.n, keys: v.keys };
    }
    writeJson(wpath('terms.json'), out);
    return;
  }
  console.error(`terms ${tag}: no usable answer`);
}

const mapOf = () => Object.fromEntries(Object.values(out).map((x) => [x.w, x.to]));

await decide('top', vocab.slice(0, TOP), {});
const rest = vocab.slice(TOP);
const chunks = [];
for (let i = 0; i < rest.length; i += CHUNK) chunks.push(rest.slice(i, i + CHUNK));
const decided = mapOf();
await pool(chunks, 4, (c, i) => decide(`rest-${i}`, c, decided));

// Hand corrections speak last (terms-overrides.<lang>.mjs).
const { OVERRIDES = {}, RULES = [] } = await import(`./terms-overrides.${LANG}.mjs`).catch(() => ({}));
let fixed = 0;
for (const [k, x] of Object.entries(out)) {
  let to = Object.hasOwn(OVERRIDES, k) ? OVERRIDES[k] : null;
  if (to == null) for (const [re, fn] of RULES) if (re.test(x.w)) to = fn(x.w);
  if (to == null || to === x.to) continue;
  out[k] = { ...x, to, why: 'hand correction' };
  fixed++;
}
writeJson(wpath('terms.json'), out);

const all = Object.values(out);
console.log(JSON.stringify({ words: vocab.length, decided: all.length, fixed, replaced: all.filter((x) => x.to).length, kept: all.filter((x) => !x.to).length }));
