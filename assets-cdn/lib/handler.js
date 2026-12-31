// Public read path for the private B2 bucket, meant to sit behind the Vercel CDN.
//
// Backblaze allows 2 500 reads and 1 GB of download a day without a payment method, so every request
// that reaches B2 counts. Three rules follow:
//   * One address per object. A query the site never sends (`?x=1`) would be a CDN entry of its own and a
//     read of its own, so it is refused before B2 is asked. Range and If-None-Match are not passed on: the
//     CDN keeps the whole object and answers a revalidation itself.
//   * Content-addressed objects stay in the CDN for a year, the others are served stale while one request
//     refreshes them.
//   * A refusal of B2 (daily cap, outage) is a 503 that nobody caches, never a 404: a client must be able to
//     tell "not there" from "not now".

import { CORS, baseHeaders, cacheControlFor, keyFor } from './keys.js';
import { configFrom, signedGet } from './b2.js';

/** Deadline for the headers only; a large hull streams as long as the client needs. */
const HEADERS_TIMEOUT_MS = 10_000;
const YEAR = 31_536_000;
/** How long the CDN may answer with an old copy while it asks again (or while B2 refuses). */
const STALE_SECONDS = 30 * 86_400;
const MISSING_CDN_SECONDS = 300;
/**
 * Reads one address may cause per UTC day. What the CDN holds does not come here, so a visitor who opens
 * everything the site shows stays far below it. Kept in memory: each instance counts for itself, so this slows a
 * single source down and is no exact limit. The firewall rules in README.md come before it.
 */
export const READS_PER_ADDRESS = 500;
const MAX_ADDRESSES = 20_000;

export function readLimiter(limit = READS_PER_ADDRESS) {
  let day = '';
  let counts = new Map();
  return (address, now) => {
    const today = now.toISOString().slice(0, 10);
    if (today !== day || counts.size > MAX_ADDRESSES) {
      day = today;
      counts = new Map();
    }
    const n = (counts.get(address) ?? 0) + 1;
    counts.set(address, n);
    return n <= limit;
  };
}
const sharedLimiter = readLimiter();

function text(status, body, headers = {}) {
  return new Response(body, { status, headers: { ...CORS, 'content-type': 'text/plain', 'cache-control': 'no-store', ...headers } });
}

const unavailable = (reason) => text(503, 'temporarily unavailable', { 'retry-after': '600', 'x-assets-reason': reason });

export function cdnCacheControlFor(key) {
  const browser = cacheControlFor(key);
  if (browser.includes('immutable')) return `public, max-age=${YEAR}, immutable`;
  const seconds = /max-age=(\d+)/.exec(browser)[1];
  return `public, max-age=${seconds}, stale-while-revalidate=${STALE_SECONDS}`;
}

/**
 * The object key a rewritten request asks for, or null. Vercel hands over the path exactly as the visitor wrote it
 * and adds `?key=<path, decoded>`. Only the plain spelling counts: `%2D` for `-` is a CDN entry of its own, so each
 * escaped spelling of one object would be one more read.
 */
export function requestedKey(url) {
  const { pathname, searchParams } = new URL(url);
  const params = [...searchParams];
  const key = pathname.slice(1);
  if (params.length !== 1 || params[0][0] !== 'key' || params[0][1] !== key) return null;
  return keyFor(key) === key ? key : null;
}

export async function serve(request, { env = process.env, fetchImpl = fetch, now = () => new Date(), mayRead = sharedLimiter } = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (request.method !== 'GET' && request.method !== 'HEAD') return text(405, 'method not allowed');
  const key = requestedKey(request.url);
  if (!key) return text(404, 'not found');
  const cfg = configFrom(env);
  if (!cfg) return unavailable('not-configured');
  // Set by Vercel itself; a value the visitor sends is overwritten there.
  if (!mayRead(request.headers.get('x-real-ip') ?? 'unknown', now())) return text(429, 'too many requests', { 'retry-after': '3600' });

  const signed = signedGet(cfg, key, now());
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEADERS_TIMEOUT_MS);
  let res;
  try {
    res = await fetchImpl(signed.url, { headers: signed.headers, signal: controller.signal });
  } catch {
    return unavailable('unreachable');
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 404) {
    await res.body?.cancel();
    return text(404, 'not found', { 'vercel-cdn-cache-control': `public, max-age=${MISSING_CDN_SECONDS}` });
  }
  if (res.status !== 200) {
    await res.body?.cancel();
    // B2 answers a reached daily cap with 403; a wrong key looks the same from here.
    return unavailable(res.status === 403 ? 'refused' : `upstream-${res.status}`);
  }

  const headers = new Headers(baseHeaders(key));
  headers.delete('accept-ranges');
  headers.set('vercel-cdn-cache-control', cdnCacheControlFor(key));
  for (const name of ['etag', 'content-length']) {
    const value = res.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (request.method === 'HEAD') {
    await res.body?.cancel();
    return new Response(null, { status: 200, headers });
  }
  return new Response(res.body, { status: 200, headers });
}
