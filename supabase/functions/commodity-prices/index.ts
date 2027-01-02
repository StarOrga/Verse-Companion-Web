// commodity-prices — read-only commodity price proxy over the UEX Corp API 2.0
// (`commodities_prices_all`, `commodities`, and for the places `terminals`, `orbits_distances`, `jump_points`). Same secret and pattern as uex-proxy:
// the bearer token lives ONLY as the `UEX_API_TOKEN` edge secret, never in the
// repo or the client bundle. UEX data is community-crowdsourced; every response
// carries `source: 'uex'`, `fetchedAt` and a per-price `updatedAt` (UEX's own
// `date_modified`), and is cached (isolate TTL + Cache-Control) to protect the
// upstream rate limit.
//
// Queries: `?list=commodities`, `?list=prices` (every price at every terminal, with system and place),
// `?list=distances` (Gm between the orbits those terminals stand on, and the jump points),
// `?id_commodity=<int>` or `?ids=<int>,<int>,...` (at most MAX_BATCH_IDS). All price
// questions are answered from ONE upstream call to `commodities_prices_all`, filtered here. Nothing else is forwarded.
// UEX's price list names no place: it comes from `terminals`, kept for hours (places.ts).
// verify_jwt=false (config.toml): public data, signed-out visitors may read it.

import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { CACHE_SECONDS, TtlCache, UpstreamError, createResolver } from './prices.ts';
import { clientIp } from '../_shared/client-ip.ts';
import { withPosthog } from '../_shared/posthog.ts';
import { RateLimiter } from '../_shared/rate-limiter.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
};
const UEX_BASE = 'https://api.uexcorp.uk/2.0';
const UEX_TIMEOUT_MS = 12_000;
const UEX_TOKEN = Deno.env.get('UEX_API_TOKEN') ?? '';

/** GET one upstream URL and hand back its `data` field. */
async function fetchData(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UEX_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${UEX_TOKEN}`, Accept: 'application/json' },
      signal: ctrl.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new UpstreamError('upstream error', 502);
    try {
      return (JSON.parse(text) as { data?: unknown })?.data;
    } catch {
      throw new UpstreamError('upstream returned non-JSON', 502);
    }
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    throw new UpstreamError((e as Error)?.name === 'AbortError' ? 'upstream timeout' : 'upstream fetch failed', 504);
  } finally {
    clearTimeout(timer);
  }
}

const resolve = createResolver({
  base: UEX_BASE,
  cache: new TtlCache<unknown>(CACHE_SECONDS * 1000),
  now: () => new Date(),
  fetchData,
});

// Calls one address may cause at UEX. Every price question shares two cached upstream answers, so a reader causes a
// handful; more only come while UEX fails, because a failure is not cached.
const limiter = new RateLimiter(30, 10 * 60 * 1000);

Deno.serve(withPosthog('commodity-prices', async (req: Request) => {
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

  const ip = clientIp(req);
  const answer = await resolve(new URL(req.url).searchParams, () => limiter.take(ip, 1));
  if (answer.status === 429) return json(answer.body, 429, 0, { 'Retry-After': String(limiter.retryAfterSeconds(ip)) });
  return json(answer.body, answer.status, answer.cacheSeconds);
}));
