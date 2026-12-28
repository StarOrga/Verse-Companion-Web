#!/usr/bin/env node
// Fetches a backup, and proves that it can be restored (docs/backup.md § Restore).
//
//   node scripts/backup/restore.mjs --list
//   node scripts/backup/restore.mjs --out=<dir> [--stamp=<stamp>] [--files]   decrypt to disk (default: the newest)
//   node scripts/backup/restore.mjs --drill [--stamp=<stamp>]                 load it into the LOCAL stack, compare counts
//
// Never writes to the production project: putting a backup live is a decision of its own, by hand, from the runbook.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { countRows, dateOf, decrypt, dumpKey, readManifest, settings, sha256, stampFrom } from './lib.mjs';

const args = process.argv.slice(2);
const opt = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const CONTAINER = 'supabase_db_sc-companion';
/** A backup older than this in a drill means the nightly run has been failing. */
const MAX_AGE_H = 50;

/**
 * supabase_admin is the superuser of the local image. Over the socket it needs a password, the image trusts
 * only 127.0.0.1 inside the container. Output stays inside: the CI log is public.
 */
function psql(sqlArgs, input) {
  try {
    return execFileSync('docker', ['exec', '-i', CONTAINER, 'psql', '-h', '127.0.0.1', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=sqlstate', '-qAt', ...sqlArgs],
      { input, maxBuffer: 256 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'], env: process.env }).toString('utf8');
  } catch (e) {
    const err = String(e.stderr ?? '');
    const line = /ERROR:\s+(\w{5})/.exec(err)?.[1];
    throw new Error(`psql failed (${line ? `SQLSTATE ${line}` : /connection to server|No such container|not running/.test(err) ? 'no connection to the local database' : `exit ${e.status ?? '?'}`})`);
  }
}

function drill(sql, manifest) {
  const tables = Object.keys(manifest.rows);
  const quote = (t) => t.split('.').map((p) => `"${p}"`).join('.');
  // Migrations seed some tables; the backup replaces them.
  psql(['-c', `truncate ${tables.map(quote).join(', ')} cascade`]);
  psql(['-1', '-f', '-'], sql);
  const bad = tables.filter((t) => Number(psql(['-c', `select count(*) from ${quote(t)}`])) !== manifest.rows[t]);
  if (bad.length) throw new Error(`row counts differ in ${bad.join(', ')}`);
  const orphans = Number(psql(['-c', 'select count(*) from public.profiles p where not exists (select 1 from auth.users u where u.id = p.id)']));
  if (orphans) throw new Error(`${orphans} profiles without an account`);
  console.log(`drill ok: ${tables.length} tables restored, every row count matches`);
}

async function main() {
  const { r2, passphrase } = settings();
  const stamps = (await r2.list('manifests/')).map(stampFrom).filter(Boolean).sort();
  if (!stamps.length) throw new Error('the bucket holds no backup');
  if (args.includes('--list')) {
    for (const s of stamps) {
      const m = await readManifest(r2, passphrase, s);
      console.log(`${s}  ${m.reason}  ${m.rows['auth.users'] ?? 0} accounts, ${m.files.length} files`);
    }
    return;
  }
  const stamp = opt('stamp') ?? stamps.at(-1);
  const manifest = await readManifest(r2, passphrase, stamp);
  const sql = gunzipSync(decrypt(await r2.get(dumpKey(stamp)), passphrase));
  if (sha256(sql) !== manifest.sha256) throw new Error('checksum differs from the manifest');
  if (JSON.stringify(countRows(sql.toString('utf8'))) !== JSON.stringify(manifest.rows)) throw new Error('row counts differ from the manifest');

  if (args.includes('--drill')) {
    const ageH = (Date.now() - dateOf(stamp).getTime()) / 3_600_000;
    if (!opt('stamp') && ageH > MAX_AGE_H) throw new Error(`the newest backup is ${Math.round(ageH)} h old`);
    drill(sql, manifest);
    if (manifest.files.length) {
      const f = manifest.files[Math.floor(Math.random() * manifest.files.length)];
      if (f.size >= 0 && decrypt(await r2.get(f.key), passphrase).length !== f.size) throw new Error('a stored file has the wrong size');
      console.log('drill ok: a random stored file is readable');
    }
    return;
  }
  const out = opt('out');
  if (!out) throw new Error('pass --list, --drill or --out=<dir>');
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'data.sql'), sql);
  if (args.includes('--files')) {
    const root = path.resolve(out, 'files');
    for (const f of manifest.files) {
      const target = path.resolve(root, f.bucket, f.path);
      if (!target.startsWith(root + path.sep)) throw new Error('a file path leaves the output folder');
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, decrypt(await r2.get(f.key), passphrase));
    }
  }
  console.log(`backup ${stamp} written to ${out} UNENCRYPTED: delete it when you are done`);
}

main().catch((e) => {
  console.error(`restore failed: ${e.message}`);
  process.exit(1);
});
