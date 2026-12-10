// Step 2: measure the table against the short-text rule and collect the umlaut vocabulary of short texts.
//   node 2-stats.mjs    -> work/units.json, work/vocab.json, a summary on stdout

import { buildUnits, limitOf, loadTables, UML, umlautWords } from './units.mjs';
import { wpath, writeJson } from './lib.mjs';

const tables = loadTables();
const units = buildUnits(tables);
writeJson(wpath('units.json'), units);

const s = { units: units.length, kinds: {}, short: 0, short_umlaut: 0, short_too_long: 0, short_both: 0, long: 0, chars_en: 0, chars_de: 0, keys_short_umlaut: 0, keys_short_too_long: 0 };
const vocab = new Map();
for (const u of units) {
  s.kinds[u.kind] = (s.kinds[u.kind] ?? 0) + 1;
  s.chars_en += u.en.length;
  s.chars_de += u.cur?.length ?? 0;
  if (!u.label) {
    s.long++;
    continue;
  }
  s.short++;
  if (!u.cur) continue;
  const n = u.tmKeys + u.cigKeys;
  if (UML.test(u.cur)) {
    s.short_umlaut++;
    s.keys_short_umlaut += n;
    for (const w of new Set(umlautWords(u.cur))) {
      const k = w.toLowerCase();
      let v = vocab.get(k);
      if (!v) vocab.set(k, (v = { w, n: 0, keys: 0, forms: {}, ex: [] }));
      v.n++;
      v.keys += n;
      v.forms[w] = (v.forms[w] ?? 0) + 1;
      if (v.ex.length < 4 && u.cur.length <= 60) v.ex.push([u.en, u.cur]);
    }
  }
  if (u.cur.length > limitOf(u.en)) {
    if (UML.test(u.cur)) s.short_both++;
    s.short_too_long++;
    s.keys_short_too_long += n;
  }
}
const list = [...vocab.values()].map((v) => ({ ...v, w: Object.entries(v.forms).sort((a, b) => b[1] - a[1])[0][0] }))
  .sort((a, b) => b.keys - a.keys || (a.w < b.w ? -1 : 1));
writeJson(wpath('vocab.json'), list);
s.vocab = list.length;
s.vocab_ge3 = list.filter((v) => v.n >= 3).length;
console.log(JSON.stringify(s));
console.log(list.slice(0, 60).map((v) => `${v.w}:${v.keys}`).join(' '));
