// Shared helpers of the revision run (docs/translation/OPERATIONS.md, "Revision run").
// Nothing here prints a credential; every secret stays in memory.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LANG = process.env.REVISION_LANG || 'de';
/** Work files (tables, plans, results). Outside the repo: they hold the whole string table. */
export const WORK = path.resolve(process.env.REVISION_WORK || 'P:/Projects_scratch/vc-de-revision/work');
export const PROJECT_REF = 'hcnqhvzlavdycidqyaai';
export const ASSETS = 'https://sc-assets.sc-assets-worker.workers.dev';
export const CF_ACCOUNT = '115d75098864fcf13d36dc1aec1d874a';
export const BUCKET = 'sc-companion-assets';
/** Revision id stamped on every entry this run writes (`TmEntry.rv`). */
export const RV = process.env.REVISION_ID || '2026-12';

fs.mkdirSync(WORK, { recursive: true });

export const wpath = (...p) => path.join(WORK, ...p);
export const readJson = (f, dflt = null) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : dflt);
export function writeJson(f, v) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(v));
  fs.renameSync(tmp, f);
}

/** sha256 hex of the UTF-8 text: the TM key (`_sha256.ts`). */
export const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
/** Short hash of a text a revision is based on (`TmEntry.rb`, `_seed.ts`). */
export const baseHash = (s) => sha(s).slice(0, 16);

export async function pool(items, size, fn) {
  let next = 0;
  const out = new Array(items.length);
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }));
  return out;
}

async function retry(fn, tries = 5) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 800 * (i + 1) ** 2));
    }
  }
  throw last;
}

// ── string tables through the public Worker ──

export async function fetchTable(buildId, lang) {
  const base = `${ASSETS}/codex-locale/${buildId}/${lang}`;
  const index = await retry(async () => {
    const r = await fetch(`${base}/index.json`);
    if (!r.ok) throw new Error(`index ${lang}: HTTP ${r.status}`);
    return r.json();
  });
  const names = [];
  for (const [g, n] of Object.entries(index.groups)) for (let i = 0; i < n; i++) names.push(`${g}-${i}`);
  for (let i = 0; i < index.misc; i++) names.push(`_misc-${i}`);
  const table = {};
  await pool(names, 12, async (name) => {
    const shard = await retry(async () => {
      const r = await fetch(`${base}/${index.gen}/${name}.json`);
      if (r.status === 404) return {};
      if (!r.ok) throw new Error(`shard ${name}: HTTP ${r.status}`);
      return r.json();
    });
    Object.assign(table, shard);
  });
  return { index, table };
}

// ── R2 through the Cloudflare API, with wrangler's own sign-in ──

let cfTok = null;
let cfTokAt = 0;

function wranglerConfig() {
  const cands = [
    path.join(process.env.APPDATA || '', 'xdg.config', '.wrangler', 'config', 'default.toml'),
    path.join(os.homedir(), '.wrangler', 'config', 'default.toml'),
    path.join(os.homedir(), '.config', '.wrangler', 'config', 'default.toml'),
  ];
  return cands.find((f) => fs.existsSync(f));
}

/** wrangler refreshes its token on any command; we read it afterwards. */
function cfToken() {
  if (cfTok && Date.now() - cfTokAt < 20 * 60_000) return cfTok;
  const dir = process.env.REVISION_WRANGLER_DIR || 'P:/Projects_scratch/vc-de-revision';
  execFileSync('npx', ['-y', 'wrangler@4', 'whoami'], { cwd: dir, stdio: 'ignore', shell: true });
  const f = wranglerConfig();
  if (!f) throw new Error('wrangler is not signed in (wrangler login)');
  const m = fs.readFileSync(f, 'utf8').match(/^oauth_token\s*=\s*"([^"]+)"/m);
  if (!m) throw new Error('no oauth_token in the wrangler config');
  cfTok = m[1];
  cfTokAt = Date.now();
  return cfTok;
}

const r2Url = (key) =>
  `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/r2/buckets/${BUCKET}/objects/${key.split('/').map(encodeURIComponent).join('/')}`;

/** Parsed JSON object, or null when the key does not exist. */
export async function r2GetJson(key) {
  return retry(async () => {
    const r = await fetch(r2Url(key), { headers: { authorization: `Bearer ${cfToken()}` } });
    if (r.status === 404) return null;
    if (r.status === 401 || r.status === 403) {
      cfTok = null;
      throw new Error(`r2 get ${key}: HTTP ${r.status}`);
    }
    if (!r.ok) throw new Error(`r2 get ${key}: HTTP ${r.status}`);
    return r.json();
  });
}

export async function r2PutText(key, text) {
  return retry(async () => {
    const r = await fetch(r2Url(key), {
      method: 'PUT',
      headers: { authorization: `Bearer ${cfToken()}`, 'content-type': 'application/json' },
      body: text,
    });
    if (r.status === 401 || r.status === 403) cfTok = null;
    if (!r.ok) throw new Error(`r2 put ${key}: HTTP ${r.status}`);
  });
}

export const r2PutJson = (key, value) => r2PutText(key, JSON.stringify(value));

// ── Supabase: SQL through the Management API (needs SUPABASE_ACCESS_TOKEN) ──

export async function sql(query) {
  const tok = process.env.SUPABASE_ACCESS_TOKEN;
  if (!tok) throw new Error('SUPABASE_ACCESS_TOKEN is not set');
  return retry(async () => {
    const r = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
      method: 'POST',
      headers: { authorization: `Bearer ${tok}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!r.ok) throw new Error(`sql: HTTP ${r.status} ${(await r.text()).slice(0, 300)}`);
    return r.json();
  });
}

/** The project's secret key (the edge functions' service role), never printed. */
export async function serviceKey() {
  const tok = process.env.SUPABASE_ACCESS_TOKEN;
  const r = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/api-keys?reveal=true`, {
    headers: { authorization: `Bearer ${tok}` },
  });
  if (!r.ok) throw new Error(`api-keys: HTTP ${r.status}`);
  const k = (await r.json()).find((x) => x.type === 'secret');
  if (!k?.api_key) throw new Error('no secret key');
  return k.api_key;
}

export async function orchestrator(body) {
  const key = await serviceKey();
  const r = await fetch(`https://${PROJECT_REF}.supabase.co/functions/v1/translate-orchestrator`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, apikey: key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}

// ── Claude API key: the devops credit key, read from its own file, never from ANTHROPIC_API_KEY ──

export function apiKey() {
  const v = process.env.DEVOPS_ANTHROPIC_API_KEY;
  if (v && v.trim()) return v.trim();
  const f = path.join(os.homedir(), '.claude', 'devops-api.env');
  const m = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').match(/^DEVOPS_ANTHROPIC_API_KEY\s*=\s*["']?([^"'\r\n]+)/m) : null;
  if (!m) throw new Error('no DEVOPS_ANTHROPIC_API_KEY (env or ~/.claude/devops-api.env)');
  return m[1].trim();
}

/**
 * Do-not-translate rows that are no names (job titles, generic words), found by the check of the run
 * (work/dnt-wrong.json). "Marines" is the UEE's own term and stays.
 */
export function wrongDnt() {
  const w = readJson(wpath('dnt-wrong.json'), { wrong: [] }).wrong.map((x) => x.t);
  return new Set(w.filter((t) => t !== 'Marines'));
}

/** Batch prices in USD per MTok (50 % of list). */
export const PRICES = {
  'claude-opus-5-6': { in: 2, out: 10, list: { in: 4, out: 20 } },
  'claude-sonnet-5-6': { in: 1, out: 5, list: { in: 2, out: 10 } },
  'claude-opus-5-5': { in: 2, out: 10, list: { in: 4, out: 20 } },
  'claude-sonnet-5-5': { in: 1, out: 5, list: { in: 2, out: 10 } },
};

export function usageUsd(model, usage, batch = true) {
  const p = PRICES[model] ?? PRICES['claude-opus-5-6'];
  const pin = batch ? p.in : p.list.in;
  const pout = batch ? p.out : p.list.out;
  const cw = usage.cache_creation_input_tokens ?? 0;
  const cr = usage.cache_read_input_tokens ?? 0;
  return ((usage.input_tokens ?? 0) * pin + cw * pin * 2 + cr * pin * 0.1 + (usage.output_tokens ?? 0) * pout) / 1e6;
}

/** Running spend of the run, in work/spend.json: { total, rows: [{at, what, usd}] }. */
export function bookSpend(what, usd) {
  const f = wpath('spend.json');
  const s = readJson(f, { total: 0, rows: [] });
  s.rows.push({ at: new Date().toISOString(), what, usd: Math.round(usd * 1e4) / 1e4 });
  s.total = Math.round(s.rows.reduce((a, r) => a + r.usd, 0) * 1e4) / 1e4;
  writeJson(f, s);
  return s.total;
}
export const spent = () => readJson(wpath('spend.json'), { total: 0 }).total;
/** Hard cap of the run (owner: 175 USD of API credit). */
export const CAP_USD = Number(process.env.REVISION_CAP_USD || 170);
