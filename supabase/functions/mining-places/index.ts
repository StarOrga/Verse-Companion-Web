// mining-places — where every ore stands, in what quality and with which scan signal, per game version.
//
// Source: the Star Citizen Wiki API (api.star-citizen.wiki), which publishes the game's own data. Its terms: free for
// non-commercial use with a visible credit, a local copy is allowed, no key. So its ~40 answers are boiled down to one
// table (places.ts, ~150 KB), kept in `rsi_patch_cache` under `wiki:mining` (the durable store for parsed upstream
// documents, see 20260823120000), and read again only when the game version changed; one request a day asks for it.
// Every visitor gets the same table: nothing about the caller goes to the wiki.
//
//   GET /mining-places → { source: 'sc-wiki', gameVersion, checkedAt, materials, signals }
//
// verify_jwt=false (config.toml): public data, signed-out visitors may read it.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient } from 'jsr:@supabase/supabase-js@2.121.0';
import { withPosthog } from '../_shared/posthog.ts';
import { type PlacesTable, type Stored, createPlaces } from './places.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const WIKI_API = 'https://api.star-citizen.wiki/api';
const WIKI_TIMEOUT_MS = 12_000;
const CACHE_KEY = 'wiki:mining';
/** Browsers and the CDN keep the answer this long; the table changes with a patch. */
const CACHE_SECONDS = 60 * 60;

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', { auth: { persistSession: false } });

const places = createPlaces({
  ask: async (path) => {
    const res = await fetch(`${WIKI_API}/${path}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'verse-companion' },
      signal: AbortSignal.timeout(WIKI_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`wiki answered ${res.status}`);
    const data = (await res.json())?.data;
    if (data === undefined || data === null) throw new Error('wiki answered without data');
    return data;
  },
  store: {
    async read(): Promise<Stored | null> {
      const { data, error } = await admin.from('rsi_patch_cache').select('payload, fetched_at').eq('cache_key', CACHE_KEY).maybeSingle();
      // Not reading the copy is no reason to fail: the wiki can answer too.
      if (error) console.error('mining-places cache read failed:', error.message);
      return data ? { table: data.payload as PlacesTable, checkedAt: Date.parse(data.fetched_at) } : null;
    },
    async write({ table, checkedAt }) {
      const { error } = await admin.from('rsi_patch_cache').upsert({ cache_key: CACHE_KEY, payload: table, fetched_at: new Date(checkedAt).toISOString() }, { onConflict: 'cache_key' });
      if (error) console.error('mining-places cache write failed:', error.message);
    },
  },
});

Deno.serve(withPosthog('mining-places', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  const json = (body: unknown, status: number, cache: string) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': cache } });
  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405, 'no-store');
  try {
    const { table, checkedAt } = await places();
    return json({ source: 'sc-wiki', checkedAt: new Date(checkedAt).toISOString(), ...table }, 200, `public, max-age=${CACHE_SECONDS}, s-maxage=${CACHE_SECONDS}`);
  } catch (err) {
    console.error('mining-places failed:', err instanceof Error ? err.message : err);
    return json({ error: 'places not available' }, 502, 'no-store');
  }
}));
