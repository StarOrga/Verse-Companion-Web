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

export function checks({ url, key, assets }) {
  const headers = { apikey: key };
  return [
    { name: 'Website', url: `${SITE}/`, good: (s, body) => s === 200 && /<app-root/.test(body) },
    // A real read through PostgREST: answers only while the database does.
    { name: 'Datenbank', url: `${url}/rest/v1/codex_builds?select=id&is_current=eq.true&limit=1`, headers, good: (s, body) => s === 200 && JSON.parse(body).length === 1 },
    { name: 'Anmeldung', url: `${url}/auth/v1/health`, headers, good: (s) => s === 200 },
    { name: 'Funktionen', url: `${url}/functions/v1/uex-proxy`, headers, good: (s) => s === 400 }, // "missing resource": the function ran
    { name: 'Bilder und Texte', url: `${assets}/`, good: (s) => s < 500 },
  ];
}

export async function runCheck(c, { fetchImpl = fetch, tries = 3, pauseMs = 40_000 } = {}) {
  let note = '';
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, pauseMs));
    try {
      const res = await fetchImpl(c.url, { headers: c.headers, signal: AbortSignal.timeout(20_000) });
      const body = await res.text();
      if (c.good(res.status, body)) return { name: c.name, ok: true };
      note = `HTTP ${res.status}`;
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
