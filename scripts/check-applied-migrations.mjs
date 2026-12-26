#!/usr/bin/env node
// ============================================================
// check-applied-migrations.mjs — which repo migrations the live database lacks
//
// WHY: a merge deploys the site and the edge functions by itself, migrations
// go out by hand (`npm run db:push`). A function that calls an RPC whose
// migration was forgotten fails in production right after a green merge. The
// edge-functions workflow runs this before it deploys and stops while a recent
// migration is missing.
//
// The live ledger comes from the Supabase Management API (read only, the same
// SUPABASE_ACCESS_TOKEN the deploy uses). A migration counts as applied when its
// version OR its name is in the ledger: `apply_migration` (MCP) records one-off
// DDL under its own timestamp. The name counts only from a row that has no repo
// file of its own.
//
// Blocking = missing and (newer than the newest applied version, or younger than
// RECENT_DAYS: a parallel branch merges with an older timestamp). An older gap is
// history and only a warning.
//
// Exit: 0 nothing blocking, 1 blocking migrations, 2 the ledger could not be read.
// Usage: SUPABASE_ACCESS_TOKEN=… node scripts/check-applied-migrations.mjs --ref <project>
// ============================================================
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const RECENT_DAYS = 60;

/** `20261222120000_name.sql` → { version, name }; other files → null. */
export function parseMigration(file) {
  const m = /^(\d+)_(.+)\.sql$/.exec(file);
  return m ? { version: m[1], name: m[2], file } : null;
}

function dayOf(version) {
  const m = /^(\d{4})(\d{2})(\d{2})\d{6}$/.exec(version);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
}

/**
 * @param {string[]} files names in supabase/migrations
 * @param {{ version: string, name?: string | null }[]} applied live ledger
 * @returns {{ blocking: string[], old: string[] }} file names
 */
export function missingMigrations(files, applied, now = Date.now()) {
  const versions = new Set(applied.map((a) => String(a.version)));
  // A row that already stands for a repo file speaks for that file only: a later file reusing its name is not applied.
  const own = new Set(files.map((f) => parseMigration(f)?.version));
  const names = new Set(applied.filter((a) => !own.has(String(a.version))).map((a) => a.name).filter(Boolean));
  const newest = applied.reduce((max, a) => (BigInt(a.version) > max ? BigInt(a.version) : max), 0n);
  const blocking = [];
  const old = [];
  for (const file of [...files].sort()) {
    const m = parseMigration(file);
    if (!m || versions.has(m.version) || names.has(m.name)) continue;
    const day = dayOf(m.version);
    const recent = day !== null && now - day < RECENT_DAYS * 86_400_000;
    (recent || BigInt(m.version) > newest ? blocking : old).push(file);
  }
  return { blocking, old };
}

async function readLedger(ref, token) {
  let last = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 2000 * attempt));
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/migrations`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const rows = await res.json();
        if (Array.isArray(rows) && rows.length) return rows;
        last = 'empty ledger';
      } else {
        last = `HTTP ${res.status}`;
        if (res.status === 401 || res.status === 403) break;
      }
    } catch (e) {
      last = e.name;
    }
  }
  throw new Error(last);
}

async function main() {
  const ref = process.argv[process.argv.indexOf('--ref') + 1];
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!process.argv.includes('--ref') || !ref || !token) {
    console.error('check-applied-migrations: --ref <project> and SUPABASE_ACCESS_TOKEN are required');
    return 2;
  }
  let applied;
  try {
    applied = await readLedger(ref, token);
  } catch (e) {
    console.error(`check-applied-migrations: the live migration ledger could not be read (${e.message})`);
    return 2;
  }
  const { blocking, old } = missingMigrations(readdirSync(path.join(REPO_ROOT, 'supabase', 'migrations')), applied);
  for (const f of old) console.log(`::warning::old migration is not in the live ledger: ${f}`);
  for (const f of blocking) console.error(`::error::migration is not applied on the live database: ${f}`);
  if (blocking.length) return 1;
  console.log(`check-applied-migrations: ${applied.length} applied, nothing recent is missing`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
