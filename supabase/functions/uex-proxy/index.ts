// uex-proxy — server-side proxy to the UEX Corp API 2.0 (https://uexcorp.space).
// The UEX bearer token lives ONLY as the `UEX_API_TOKEN` edge secret and never
// reaches the browser; the client calls this function, we attach the token and
// forward to UEX. Read-only, public shop/price/location data — used by the Codex
// "Where to buy" feature (#254) for items and, since #832, ships. UEX data is community-crowdsourced and UEX is
// unaffiliated with CIG; the UI surfaces that caveat + attribution.
//
// JWT verification is OFF (config.toml verify_jwt=false, mirrors rsi-upcoming-ships):
// a public catalog reachable by signed-out visitors; the client sends its
// `sb_publishable_*` key, not a JWT. No user data flows through this function.
//
// Only an allow-listed set of GET resources is reachable, each with its own named
// id filters — this is a narrow read proxy, never an open relay.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { ALLOWED_RESOURCES, upstreamUrl } from './allow.ts';
import { clientIp } from '../_shared/client-ip.ts';
import { withPosthog } from '../_shared/posthog.ts';
import { RateLimiter } from '../_shared/rate-limiter.ts';
import { TtlCache, createReadThrough } from '../_shared/ttl-cache.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};

const UEX_BASE = 'https://api.uexcorp.uk/2.0';
const UEX_TIMEOUT_MS = 12_000;
const UEX_TOKEN = Deno.env.get('UEX_API_TOKEN') ?? '';

const CACHE_SECONDS = 300;

interface UexAnswer {
  status: number;
  body: unknown;
}

// A public endpoint in front of a rate-limited token: the browser cache alone let every visitor (and any
// script) spend one upstream call per request. Now all callers of one worker share an answer per URL.
const cached = createReadThrough(new TtlCache<UexAnswer>(CACHE_SECONDS * 1000, 60), (a) => a.status === 200);

// Calls one address may cause at UEX (its quota: 120 a minute, shared by everybody). Only a call nothing is cached
// for counts. The most one page needs is a long HQ shopping list on a cold worker: about 80 at once.
const CALLS_PER_CALLER = 240;
const WINDOW_MS = 10 * 60 * 1000;
const limiter = new RateLimiter(CALLS_PER_CALLER, WINDOW_MS);

/** One upstream GET. Upstream text only goes to the log, never to the caller. */
async function fetchUex(url: string): Promise<UexAnswer> {
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${UEX_TOKEN}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(UEX_TIMEOUT_MS),
    });
    const text = await res.text();
    if (!res.ok) {
      console.error(`uex-proxy: upstream HTTP ${res.status}: ${text.slice(0, 200)}`);
      return { status: 502, body: { error: 'upstream error', status: res.status } };
    }
    try {
      return { status: 200, body: JSON.parse(text) };
    } catch {
      console.error(`uex-proxy: upstream returned non-JSON: ${text.slice(0, 200)}`);
      return { status: 502, body: { error: 'upstream returned non-JSON' } };
    }
  } catch (e) {
    const timedOut = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
    return { status: 504, body: { error: timedOut ? 'upstream timeout' : 'upstream fetch failed' } };
  }
}

// The allow-list and the filters per resource live in ./allow.ts (tested in allow.test.ts).

Deno.serve(withPosthog('uex-proxy', async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });

  const json = (body: unknown, status = 200, cacheSeconds = 0, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        ...CORS_HEADERS,
        'Content-Type': 'application/json',
        ...(cacheSeconds > 0 ? { 'Cache-Control': `public, max-age=${cacheSeconds}` } : {}),
        ...extra,
      },
    });

  if (req.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  if (!UEX_TOKEN) return json({ error: 'server not configured (UEX token missing)' }, 503);

  const url = new URL(req.url);
  const resource = (url.searchParams.get('resource') ?? '').trim();
  if (!resource) return json({ error: 'missing "resource" query param' }, 400);
  // Rebuild a clean upstream query from the forwarded filter params.
  const upstream = upstreamUrl(UEX_BASE, resource, url.searchParams);
  if (!upstream.ok) return json({ error: upstream.error, allowed: [...ALLOWED_RESOURCES] }, 400);

  const target = upstream.url.toString();
  const ip = clientIp(req);
  const answer = await cached(target, () => fetchUex(target), () => (limiter.take(ip, 1) ? null : { status: 429, body: { error: 'rate_limited' } }));
  if (answer.status === 429) return json(answer.body, 429, 0, { 'Retry-After': String(limiter.retryAfterSeconds(ip)) });
  // UEX responses are cacheable for a few minutes — prices move slowly and the
  // upstream rate limit is 120/min, so a short shared cache protects the token.
  return json(answer.body, answer.status, answer.status === 200 ? CACHE_SECONDS : 0);
}));
