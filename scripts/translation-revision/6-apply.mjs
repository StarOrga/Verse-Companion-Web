// Step 6: write the revision into the translation memory, bring the glossary in line, order the overlay.
//   node 6-apply.mjs            what would be written (nothing is)
//   node 6-apply.mjs --go       backup of the TM as it is now, the write, the glossary, the overlay pass
// Only entries that still hold the text the revision started from are touched. The write itself is
// the orchestrator's own `saveTm` (shards, index with counts and rev, admin.json).
//
// What becomes of an entry:
//   community line, revised   stays community (src, lic) and gets m, rv, rb (`_seed.ts`: the import
//                             leaves it alone while the pack line it was made from stands)
//   AI line, revised          stays ai, gets m, rv
//   no entry yet              ai
//   CIG's own wording that breaks the label rule (one wording on every key of that English)
//                             an admin entry with the revised label: it shadows CIG on those keys

import { saveTm, loadTm, tmIndexKey, tmAdminKey } from '../../supabase/functions/translate-orchestrator/_io.ts';
import { isCigValid } from '../../supabase/functions/translate-orchestrator/_diff.ts';
import { MODEL } from './llm.mjs';
import { baseHash, LANG, r2GetJson, r2PutJson, readJson, RV, sha, sql, wpath, writeJson, wrongDnt } from './lib.mjs';
import { breaksLabelRule, limitOf, UML } from './units.mjs';

const go = process.argv.includes('--go');
const units = readJson(wpath('units.json'));
const results = readJson(wpath('results.json'), {});
const en = readJson(wpath('en.json'));
const cig = readJson(wpath('cig.json'));
const store = { getJson: r2GetJson, putJson: r2PutJson, deleteKey: async () => {} };
const at = new Date().toISOString();

// CIG's wordings per English text.
const cigOf = new Map();
for (const [key, e] of Object.entries(en)) {
  if (!e || !isCigValid(e, cig[key])) continue;
  const h = sha(e);
  if (!cigOf.has(h)) cigOf.set(h, { key, texts: new Set() });
  cigOf.get(h).texts.add(cig[key]);
}
const fits = (u, t) => !UML.test(t) && t.length <= limitOf(u.en);

const fresh = await loadTm(store, LANG);
const index = await r2GetJson(tmIndexKey(LANG));
const admin = await r2GetJson(tmAdminKey(LANG));

const updates = {};
const n = { community: 0, ai: 0, gap: 0, cig_override: 0, promoted: 0, moved: 0, cig_kept: 0 };
for (const u of units) {
  const res = results[u.h]?.t;
  const cur = Object.hasOwn(fresh, u.h) ? fresh[u.h] : null;
  if (u.kind === 'cig') {
    if (!res) continue;
    if (cur?.o === 'admin' || !fits(u, res)) {
      n.cig_kept++;
      continue;
    }
    updates[u.h] = { t: res, o: 'admin', m: MODEL, at, rv: RV };
    n.cig_override++;
    continue;
  }
  if (u.kind === 'gap') {
    if (!res) continue;
    if (cur) {
      n.moved++;
      continue;
    }
    updates[u.h] = { t: res, o: 'ai', m: MODEL, at, rv: RV };
    n.gap++;
    continue;
  }
  // kind 'tm'
  if (!cur || cur.t !== u.cur || cur.o !== u.o) {
    if (res) n.moved++;
    continue;
  }
  const text = res ?? u.cur;
  const c = cigOf.get(u.h);
  // The same English also stands on keys CIG translates, in one wording that breaks the label rule,
  // and our label keeps it: the entry becomes an admin entry so those keys show it too.
  if (u.label && c && c.texts.size === 1 && breaksLabelRule(c.key, u.en, [...c.texts][0]) && fits(u, text)) {
    updates[u.h] = { ...cur, t: text, o: 'admin', at, rv: RV, ...(res ? { m: MODEL } : {}) };
    n.promoted++;
    continue;
  }
  if (!res) continue;
  if (cur.o === 'community') {
    updates[u.h] = { ...cur, t: res, m: MODEL, at, rv: RV, rb: baseHash(u.cur) };
    n.community++;
  } else {
    updates[u.h] = { ...cur, t: res, m: MODEL, at, rv: RV };
    n.ai++;
  }
}

// Glossary rows that are whole strings of the table follow the revised wording.
const glossary = readJson(wpath('glossary.json'), []);
const finalOf = new Map(units.map((u) => [u.en.trim().toLowerCase(), u]));
const gUpd = [];
for (const g of glossary) {
  if (g.category === 'dnt' || !g.source_term) continue;
  const u = finalOf.get(g.source_term.trim().toLowerCase());
  const e = u && updates[u.h];
  if (!e || e.t.trim() === g.target_term.trim()) continue;
  // A label row is enforced: it becomes the admin's (locked, so mining never puts CIG's wording back).
  gUpd.push({ id: g.id, t: e.t.trim(), lock: g.category === 'label' });
}

// Do-not-translate rows the pipeline derived that are no names ("Logistics Coordinator", "Citizens"):
// as `dnt` they force English into German text. They go (the history table keeps them).
const noName = wrongDnt();
const gDel = glossary.filter((g) => g.category === 'dnt' && g.origin !== 'admin' && !g.locked && noName.has(g.source_term)).map((g) => g.id);

console.log(JSON.stringify({ entries: Object.keys(updates).length, ...n, glossary: gUpd.length, dnt_removed: gDel.length, tm_now: Object.keys(fresh).length, rev: index?.rev }));
if (!go) process.exit(0);

// 1. backup of the TM as it is right now: local and in the bucket
const stamp = at.replace(/[:.]/g, '-');
const backup = { at, lang: LANG, index, admin, tm: fresh };
writeJson(wpath('backup', `tm-pre-apply-${stamp}.json`), backup);
await r2PutJson(`translation-backup/${LANG}/tm-pre-apply-${stamp}.json`, backup);
console.log(`backup: translation-backup/${LANG}/tm-pre-apply-${stamp}.json`);

// 2. the write
const added = await saveTm(store, LANG, updates);
writeJson(wpath('applied.json'), { at, stamp, n, added, hs: Object.keys(updates) });
console.log(`TM written: ${Object.keys(updates).length} entries (${added} new)`);

// 3. glossary
for (let i = 0; i < gUpd.length; i += 200) {
  const payload = JSON.stringify(gUpd.slice(i, i + 200));
  if (payload.includes('$rv$')) throw new Error('payload collides with the dollar tag');
  await sql(`update public.translation_glossary g
     set target_term = x.t,
         origin = case when x.lock then 'admin' else g.origin end,
         locked = g.locked or x.lock,
         updated_at = now()
    from jsonb_to_recordset($rv$${payload}$rv$::jsonb) as x(id uuid, t text, lock boolean)
   where g.id = x.id and g.lang = '${LANG}'`);
}
if (gDel.length) {
  await sql(`delete from public.translation_glossary g
    where g.lang = '${LANG}' and g.category = 'dnt' and g.origin <> 'admin' and not g.locked
      and g.id in (select (jsonb_array_elements_text($rv$${JSON.stringify(gDel)}$rv$::jsonb))::uuid)`);
}
console.log(`glossary rows updated: ${gUpd.length}, removed: ${gDel.length}`);

// 4. the overlay: an open pass the fast lane picks up; one that is running is told to run once more
await sql(`with ins as (
    insert into public.translation_passes (kind, lang, reason, token)
    values ('overlay', '${LANG}', 'backfill', 'revision:${RV}:${stamp}')
    on conflict do nothing returning id)
  update public.translation_passes p set again = true, next_state = '{}'::jsonb
   where p.kind = 'overlay' and p.lang = '${LANG}' and p.status = 'open' and p.source_id is null
     and not exists (select 1 from ins)`);
console.log('overlay pass ordered');
