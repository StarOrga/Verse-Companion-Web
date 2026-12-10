// Step 1: download everything the run reads and keep a backup of the translation memory.
//   node 1-fetch.mjs            English + CIG table of the current LIVE build, the TM, the glossary
// Writes work/{en,cig,tm,glossary,meta}.json and work/backup/tm-<stamp>.json (the rollback source).

import fs from 'node:fs';
import { fetchTable, LANG, pool, r2GetJson, sql, wpath, writeJson } from './lib.mjs';

const [build] = await sql("select id from codex_builds where channel = 'LIVE' and is_current limit 1");
if (!build?.id) throw new Error('no current LIVE build');

const [en, cig] = await Promise.all([fetchTable(build.id, 'en'), fetchTable(build.id, LANG)]);
writeJson(wpath('en.json'), en.table);
writeJson(wpath('cig.json'), cig.table);

const index = await r2GetJson(`translation-tm/${LANG}/index.json`);
if (!index?.shards?.length) throw new Error('no TM index');
const tm = {};
await pool(index.shards, 16, async (hh) => {
  Object.assign(tm, (await r2GetJson(`translation-tm/${LANG}/${hh}.json`)) ?? {});
});
writeJson(wpath('tm.json'), tm);
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
writeJson(wpath('backup', `tm-${stamp}.json`), { index, tm });

const glossary = await sql(
  `select id, source_term, target_term, category, origin, locked from translation_glossary where lang = '${LANG}' order by source_term`,
);
writeJson(wpath('glossary.json'), glossary);
writeJson(wpath('meta.json'), { build_id: build.id, lang: LANG, fetched_at: new Date().toISOString(), tm_rev: index.rev ?? 0 });

const by = {};
for (const e of Object.values(tm)) by[e.o] = (by[e.o] ?? 0) + 1;
console.log(JSON.stringify({
  build: build.id, en: Object.keys(en.table).length, cig: Object.keys(cig.table).length,
  tm: Object.keys(tm).length, tm_by_origin: by, tm_rev: index.rev ?? 0, glossary: glossary.length,
  backup: fs.readdirSync(wpath('backup')).length,
}));
