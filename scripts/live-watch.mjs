#!/usr/bin/env node
// Looks at the live app from outside Supabase and Vercel (.github/workflows/live-watch.yml). The in-app guard
// (service-health) runs inside Supabase, so it is silent exactly when Supabase is down. Needs no secret.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SITE = 'https://versecompanion-alpha.vercel.app';

/** Url and publishable key as the web app ships them, so a key change cannot leave this check behind. */
export function publicConfig(source) {
  const pick = (re, what) => {
    const m = re.exec(source);
    if (!m) throw new Error(`${what} not found in environment.prod.ts`);
    return m[1];
  };
  return {
    url: pick(/url:\s*'(https:\/\/[^']+\.supabase\.co)'/, 'Supabase url'),
    key: pick(/'(sb_publishable_[^']+)'/, 'publishable key'),
    assets: pick(/r2BaseUrl:\s*'([^']+)'/, 'r2BaseUrl'),
  };
}

/** A build is only asked for its files once it is this old: they are published after it goes live. */
const PUBLISH_MS = 60 * 60_000;

/**
 * The list index each codex build owns in R2 (supabase/functions/ingest-catalog/_list-snapshots.ts). It lives
 * exactly as long as the build's row, so one that must exist is known without naming a key here. Three builds,
 * so one failed publish is not taken for an outage.
 */
export function listIndexUrls(assets, body) {
  return JSON.parse(body).map((b) => `${assets}/codex-lists/${b.id}/index.json`);
}

export function checks({ url, key, assets }, now = Date.now()) {
  const headers = { apikey: key };
  const publishedBefore = new Date(now - PUBLISH_MS).toISOString();
  return [
    { name: 'Website', url: `${SITE}/`, good: (s, body) => s === 200 && /<sc-root/.test(body) },
    // A real read through PostgREST: answers only while the database does.
    { name: 'Datenbank', url: `${url}/rest/v1/codex_builds?select=id&is_current=eq.true&limit=1`, headers, good: (s, body) => s === 200 && JSON.parse(body).length === 1 },
    { name: 'Anmeldung', url: `${url}/auth/v1/health`, headers, good: (s) => s === 200 },
    { name: 'Funktionen', url: `${url}/functions/v1/uex-proxy`, headers, good: (s) => s === 400 }, // "missing resource": the function ran
    {
      name: 'Bilder und Texte',
      url: `${url}/rest/v1/codex_builds?select=id&finalized_at=lt.${publishedBefore}&order=is_current.desc,finalized_at.desc&limit=3`,
      headers,
      then: (body) => listIndexUrls(assets, body),
      good: (s, body) => s === 200 && typeof JSON.parse(body).gen === 'string',
    },
  ];
}

/** One attempt: null when good, otherwise what was wrong. `then` turns a first answer into the urls to check, one of which must be good. */
async function attempt(c, fetchImpl) {
  const get = async (url, headers) => {
    const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(20_000) });
    return { status: res.status, body: await res.text() };
  };
  const first = await get(c.url, c.headers);
  if (!c.then) return c.good(first.status, first.body) ? null : `HTTP ${first.status}`;
  if (first.status !== 200) return `nicht geprüft, die Datenbank antwortet mit HTTP ${first.status}`;
  let note = 'nicht geprüft, die Datenbank nennt keinen Datenstand';
  for (const url of c.then(first.body)) {
    const { status, body } = await get(url);
    if (c.good(status, body)) return null;
    note = `HTTP ${status}`;
  }
  return note;
}

export async function runCheck(c, { fetchImpl = fetch, tries = 3, pauseMs = 40_000 } = {}) {
  let note = '';
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, pauseMs));
    try {
      const problem = await attempt(c, fetchImpl);
      if (!problem) return { name: c.name, ok: true };
      note = problem;
    } catch (e) {
      note = e.name;
    }
  }
  return { name: c.name, ok: false, note };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = publicConfig(readFileSync(new URL('../src/environments/environment.prod.ts', import.meta.url), 'utf8'));
  const results = await Promise.all(checks(config).map((c) => runCheck(c)));
  for (const r of results) console.log(r.ok ? `ok       ${r.name}` : `::error::${r.name} ist nicht erreichbar (${r.note})`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
