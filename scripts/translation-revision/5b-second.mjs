// Step 5b: the second look at labels. After 5-collect.mjs, adds to work/retry.json every label that
// still shows ä/ö/ü/ß or is still too long (with the text it has now), plus what a read of the
// results found to be systematic (LOOKS below). `node 4-plan.mjs --retry` submits it.
//   node 5b-second.mjs

import { readJson, wpath, writeJson } from './lib.mjs';
import { limitOf, UML } from './units.mjs';

const units = readJson(wpath('units.json'));
const results = readJson(wpath('results.json'), {});
const retry = readJson(wpath('retry.json'), { round: 1, items: [] });
const have = new Set(retry.items.map((x) => x.h));

/** Findings of the read of round 1: [test on the label as it is now, note]. */
const LOOKS = [
  [(t, u) => /vorhanden/i.test(t) && /verfügbar/i.test(u.cur ?? ''),
    '"vorhanden" says that a thing exists or is in stock. Where the English means that it cannot be used right now, write "nicht nutzbar" or "nicht bereit"; keep "vorhanden" only where "exists / in stock" is meant.'],
  [(t) => /\b(das|ein|\p{L}+es) (\p{L}+es )?[\p{L}-]*Turret\b/iu.test(t),
    '"Turret" is masculine: "der Turret", "ferngesteuerter Turret", "den unteren Turret nutzen". A compound takes the gender of its last part ("das Turret-Foyer" is right).'],
];

let n = { umlaut: 0, long: 0, look: 0 };
for (const u of units) {
  if (!u.label || have.has(u.h)) continue;
  const t = results[u.h]?.t ?? u.cur;
  if (!t) continue;
  const notes = [];
  if (t.length > limitOf(u.en)) {
    notes.push(`too long: ${t.length} characters, at most ${limitOf(u.en)}. Shorten it (abbreviation, shorter word, the English game term).`);
    n.long++;
  }
  if (UML.test(t)) {
    notes.push('this label still shows ä/ö/ü/ß. Look again for a natural way without it: a synonym, a rewording, the English game term, an English variant or paint name. Leave the item out if every way reads unnatural, or if the letter sits in a plain colour or a function word.');
    n.umlaut++;
  }
  for (const [test, note] of LOOKS) {
    if (test(t, u)) {
      notes.push(note);
      n.look++;
    }
  }
  if (!notes.length) continue;
  retry.items.push({ h: u.h, note: notes.join(' '), ...(results[u.h] ? { de: t } : {}) });
}
writeJson(wpath('retry.json'), retry);
console.log(JSON.stringify({ round: retry.round, items: retry.items.length, ...n }));
