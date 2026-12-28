#!/usr/bin/env node
// Encrypted backup of the user data into the private R2 bucket (docs/backup.md).
//
//   node scripts/backup/backup.mjs [--reason=nightly] [--local]
//   node scripts/backup/backup.mjs --check   reads everything a backup needs, stores nothing, needs no BACKUP_* value
//
// Order matters: dump, files, manifest LAST. A run that breaks leaves no manifest, so it never counts as a backup
// and never lets an older one expire. The workflow log of this repository is public: only counts and sizes are
// printed, never a row, a path or the output of a failed tool.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import {
  EXCLUDED_TABLES, FILE_BUCKETS, countRows, decrypt, dumpKey, encrypt, fileKey, manifestKey, planRetention, readManifest, settings, sha256, stampFrom, stampOf,
} from './lib.mjs';

const args = process.argv.slice(2);
const local = args.includes('--local');
const check = args.includes('--check');
const reason = args.find((a) => a.startsWith('--reason='))?.slice(9) || 'manual';
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;

function dump() {
  const dir = mkdtempSync(path.join(tmpdir(), 'vc-backup-'));
  try {
    const file = path.join(dir, 'data.sql');
    execFileSync('supabase', ['db', 'dump', ...(local ? [] : [`--remote=${process.env.SUPABASE_PROJECT_REF}`]), '--data-only', '--use-copy', '--schema', 'public,auth',
      '--exclude', EXCLUDED_TABLES.join(','), '--file', file], { stdio: ['ignore', 'ignore', 'pipe'], shell: process.platform === 'win32' });
    return readFileSync(file);
  } catch (e) {
    const code = /(SQLSTATE \w+|unauthorized|access token|connection refused|timeout)/i.exec(String(e.stderr ?? ''))?.[1];
    throw new Error(`supabase db dump failed (exit ${e.status ?? '?'}${code ? `, ${code}` : ''})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: serviceKey } = process.env;
const storage = (p, init = {}) => fetch(`${SUPABASE_URL}/storage/v1/${p}`, {
  ...init, headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(120_000),
});

async function listFiles(bucket, prefix = '') {
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await storage(`object/list/${bucket}`, { method: 'POST', body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }) });
    if (!res.ok) throw new Error(`listing ${bucket} failed: HTTP ${res.status}`);
    const entries = await res.json();
    for (const e of entries) {
      const p = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.id == null) out.push(...(await listFiles(bucket, p)));
      else out.push({ path: p, updatedAt: e.updated_at, size: Number(e.metadata?.size ?? -1), type: e.metadata?.mimetype ?? 'application/octet-stream' });
    }
    if (entries.length < 1000) return out;
  }
}

async function backupFiles(r2, passphrase) {
  if (!SUPABASE_URL || !serviceKey) {
    if (local) return [];
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  }
  const stored = new Set(await r2.list('files/'));
  const files = [];
  let added = 0;
  let gone = 0;
  for (const bucket of FILE_BUCKETS) {
    for (const f of await listFiles(bucket)) {
      const key = fileKey(passphrase, bucket, f);
      if (!stored.has(key)) {
        const res = await storage(`object/authenticated/${bucket}/${f.path.split('/').map(encodeURIComponent).join('/')}`);
        if (!res.ok && /not.?found/i.test(await res.clone().text())) { gone++; continue; } // deleted since the listing
        if (!res.ok) throw new Error(`a file of ${bucket} failed: HTTP ${res.status}`);
        await r2.put(key, encrypt(Buffer.from(await res.arrayBuffer()), passphrase));
        added++;
      }
      files.push({ bucket, ...f, key });
    }
  }
  console.log(`files: ${files.length} (${mb(files.reduce((s, f) => s + Math.max(f.size, 0), 0))}), ${added} new, ${gone} deleted meanwhile`);
  return files;
}

async function prune(r2, passphrase, now) {
  const stamps = (await r2.list('manifests/')).map(stampFrom).filter(Boolean);
  const { keep, expired } = planRetention(stamps, now);
  const used = new Set();
  let unreadable = 0;
  for (const s of keep) {
    try {
      for (const f of (await readManifest(r2, passphrase, s)).files) used.add(f.key);
    } catch {
      unreadable++;
    }
  }
  for (const s of expired) { await r2.delete(manifestKey(s)); await r2.delete(dumpKey(s)); }
  // Dumps of runs that broke before their manifest.
  const kept = new Set(keep);
  for (const key of await r2.list('db/')) if (!kept.has(stampFrom(key))) await r2.delete(key);
  if (unreadable) {
    // Another passphrase, or damage: what those backups refer to is unknown, so no file goes.
    console.log(`::warning::${unreadable} kept backups cannot be read with this passphrase, no stored file was removed`);
    return;
  }
  let files = 0;
  for (const key of await r2.list('files/')) if (!used.has(key)) { await r2.delete(key); files++; }
  console.log(`kept ${keep.length} backups, removed ${expired.length} expired and ${files} files no backup refers to`);
}

/** Database and files are readable: proves the reading half while the bucket is not set up yet. Never a backup. */
async function checkSources() {
  const sql = dump();
  const rows = countRows(sql.toString('utf8'));
  if (!local && !rows['auth.users']) throw new Error('the dump holds no accounts');
  const passphrase = randomBytes(24).toString('hex');
  const packed = encrypt(gzipSync(sql, { level: 9 }), passphrase);
  if (sha256(gunzipSync(decrypt(packed, passphrase))) !== sha256(sql)) throw new Error('the encrypted dump does not read back');
  console.log(`database: ${Object.keys(rows).length} tables, ${Object.values(rows).reduce((a, b) => a + b, 0)} rows, ${mb(sql.length)}, would store ${mb(packed.length)}`);
  await backupFiles({ list: async () => [], put: async () => {} }, passphrase);
  console.log('check complete, NOTHING was stored: this is no backup');
}

async function main() {
  if (!local && !process.env.SUPABASE_PROJECT_REF) throw new Error('SUPABASE_PROJECT_REF is required');
  if (check) return checkSources();
  const { r2, passphrase } = settings();
  const now = new Date();
  const stamp = stampOf(now);
  const sql = dump();
  const rows = countRows(sql.toString('utf8'));
  if (!local && !rows['auth.users']) throw new Error('the dump holds no accounts, refusing to call it a backup');
  const blob = encrypt(gzipSync(sql, { level: 9 }), passphrase);
  await r2.put(dumpKey(stamp), blob);
  console.log(`database: ${Object.keys(rows).length} tables, ${Object.values(rows).reduce((a, b) => a + b, 0)} rows, ${mb(sql.length)}, stored ${mb(blob.length)}`);
  const files = await backupFiles(r2, passphrase);
  // Storage answers a wrong key with an empty list, not with an error; 30 days later the last good copies would go.
  const last = (await r2.list('manifests/')).map(stampFrom).filter(Boolean).sort().at(-1);
  const before = last ? await readManifest(r2, passphrase, last).then((m) => m.files.length, () => 0) : 0;
  if (!files.length && before >= 5 && !args.includes('--allow-no-files')) {
    throw new Error(`the last backup held ${before} files, now none are listed (check SUPABASE_SERVICE_ROLE_KEY)`);
  }
  const manifest = { version: 1, stamp, reason, sha256: sha256(sql), rows, files };
  await r2.put(manifestKey(stamp), encrypt(Buffer.from(JSON.stringify(manifest)), passphrase));
  console.log(`backup ${stamp} (${reason}) complete`);
  await prune(r2, passphrase, now);
}

main().catch((e) => {
  console.error(`backup failed: ${e.message}`);
  process.exit(1);
});
