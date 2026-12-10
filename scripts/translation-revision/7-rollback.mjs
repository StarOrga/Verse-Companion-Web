// Rollback: puts a TM backup of 6-apply.mjs back (every shard, the index, admin.json) and orders the overlay.
//   node 7-rollback.mjs <backup.json | bucket key>          what would be restored
//   node 7-rollback.mjs <backup.json | bucket key> --go
// Entries the pipeline wrote after the backup are lost with it: this is the emergency exit, not a merge.
// Glossary rows the run changed are in translation_glossary_history.

import fs from 'node:fs';
import { tmAdminKey, tmIndexKey, tmShardKey } from '../../supabase/functions/translate-orchestrator/_io.ts';
import { LANG, r2GetJson, r2PutJson, sql } from './lib.mjs';

const src = process.argv[2];
if (!src) throw new Error('usage: node 7-rollback.mjs <backup.json | bucket key> [--go]');
const backup = fs.existsSync(src) ? JSON.parse(fs.readFileSync(src, 'utf8')) : await r2GetJson(src);
if (!backup?.tm || backup.lang !== LANG) throw new Error(`no ${LANG} backup at ${src}`);

const shards = new Map();
for (const [h, e] of Object.entries(backup.tm)) {
  const hh = h.slice(0, 2);
  if (!shards.has(hh)) shards.set(hh, {});
  shards.get(hh)[h] = e;
}
const now = await r2GetJson(tmIndexKey(LANG));
console.log(JSON.stringify({ backup_at: backup.at, entries: Object.keys(backup.tm).length, shards: shards.size, rev_now: now?.rev }));
if (!process.argv.includes('--go')) process.exit(0);

const names = [...new Set([...(now?.shards ?? []), ...shards.keys()])].sort();
for (let i = 0; i < names.length; i += 12) {
  await Promise.all(names.slice(i, i + 12).map((hh) => r2PutJson(tmShardKey(LANG, hh), shards.get(hh) ?? {})));
}
const counts = Object.fromEntries(names.map((hh) => [hh, Object.keys(shards.get(hh) ?? {}).length]));
await r2PutJson(tmIndexKey(LANG), {
  v: 1, lang: LANG, shards: names, count: Object.keys(backup.tm).length, counts,
  // The revision goes up, never back: readers that kept the number see that the TM changed.
  rev: Math.max(now?.rev ?? 0, backup.index?.rev ?? 0) + 1, updated_at: new Date().toISOString(),
});
if (backup.admin) await r2PutJson(tmAdminKey(LANG), backup.admin);
await sql(`with ins as (
    insert into public.translation_passes (kind, lang, reason, token)
    values ('overlay', '${LANG}', 'backfill', 'rollback:${Date.now()}')
    on conflict do nothing returning id)
  update public.translation_passes p set again = true, next_state = '{}'::jsonb
   where p.kind = 'overlay' and p.lang = '${LANG}' and p.status = 'open' and p.source_id is null
     and not exists (select 1 from ins)`);
console.log('TM restored, overlay pass ordered');
