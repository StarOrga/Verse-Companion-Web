// Which keys of the assets bucket are public, and with which headers they are served.
// One set of rules for both read paths: this project (Backblaze B2 behind the Vercel CDN) and, until the
// move is done, cloudflare/assets-worker (Cloudflare R2), which imports this file.

/** `ship-skins/<ship_id>/<skin_id>.<glb|webp>` — the exact paths ingest-skins derives. */
const KEY_RE = /^ship-skins\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.(glb|webp)$/;

/**
 * Content-addressed 3D package objects (ingest-skins package_sign): the sha256
 * of the bytes IS the name, so a key never changes content. `_hulls` is the same
 * kind of key and matches KEY_RE already; `_manifests/<sha>.json` is the one
 * shape KEY_RE cannot express (json).
 */
const MANIFEST_RE = /^ship-skins\/_manifests\/[0-9a-f]{64}\.json$/;
const IMMUTABLE_RE = /^ship-skins\/(_hulls|_parts|_interiors)\/[0-9a-f]{64}\.glb$|^ship-skins\/_manifests\/[0-9a-f]{64}\.json$|^ship-skins\/_blueprints\/[0-9a-f]{64}\.svg$/;

/**
 * Blueprint drawings (ingest-skins blueprint_sign, data-uploader/docs/blueprint.md):
 * `ship-skins/_blueprints/<sha>.svg`, content-addressed like the hulls. They exist
 * only in R2 (never in the Supabase bucket), so a miss is a plain 404. Served
 * with a CSP that forbids everything an opened SVG document could run or load;
 * the site itself parses the file and never injects it.
 */
export const BLUEPRINT_RE = /^ship-skins\/_blueprints\/[0-9a-f]{64}\.svg$/;
const SVG_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/**
 * Cached news images (fetch-verse-news): `news-images/<source hash>/<variant>.<ext>`,
 * e.g. `<hash>/w800.webp` or the older `<hash>/cover.jpg`. Same short cache as
 * ship-skins (a re-cache overwrites the key); a key R2 lacks is streamed from
 * the public Supabase bucket `news-images`. A segment may not start with a dot,
 * so `..` cannot traverse.
 */
const NEWS_RE = /^news-images\/(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/){0,3}[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(webp|jpe?g|png|gif|avif)$/;

const CONTENT_TYPES = {
  glb: 'model/gltf-binary',
  webp: 'image/webp',
  json: 'application/json',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  avif: 'image/avif',
};

/**
 * Codex localization shards (ingest-catalog _locale-shards.ts, 2026-10-03):
 * `codex-locale/<build uuid>/<lang>/index.json` names the current generation,
 * `codex-locale/<build uuid>/<lang>/<gen>/<shard>.json` never changes content.
 * They exist only in R2, so a miss is a plain 404, never a Supabase proxy.
 */
const LOCALE_DIR = String.raw`codex-locale\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z]{2,3}(-[A-Za-z0-9]{2,4})?`;
const LOCALE_INDEX_RE = new RegExp(String.raw`^${LOCALE_DIR}\/index\.json$`);
const LOCALE_SHARD_RE = new RegExp(String.raw`^${LOCALE_DIR}\/[0-9a-z]{6,16}\/[a-z0-9_]{1,24}-\d{1,4}\.json$`);
/** A republish points the index at a new generation, so it must not stick for long. */
const LOCALE_INDEX_CACHE_CONTROL = 'public, max-age=300';

/**
 * Codex catalog lists (ingest-catalog _list-snapshots.ts): `codex-lists/<build uuid>/index.json`
 * names the current generation, `codex-lists/<build uuid>/<gen>/<name>.json` never changes.
 * R2 only, a miss is a plain 404.
 */
const LISTS_DIR = String.raw`codex-lists\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`;
const LISTS_INDEX_RE = new RegExp(String.raw`^${LISTS_DIR}\/index\.json$`);
const LISTS_FILE_RE = new RegExp(
  String.raw`^${LISTS_DIR}\/[0-9a-z]{6,16}\/(ship-rank|ship|weapon-rank|weapon|component-rank|component|item|ammunition|manufacturer|blueprint|facets|missile|names-de|rank-parts)\.json$`,
);

function isListsKey(key) {
  return LISTS_INDEX_RE.test(key) || LISTS_FILE_RE.test(key);
}

/**
 * Codex silhouette shards (ingest-catalog _silhouette-shards.ts): `codex-silhouettes/<build uuid>/index.json`
 * names the current generation, `<gen>/<kind>/names.json` and `<gen>/<kind>/<n>.json` never change.
 * R2 only, a miss is a plain 404. The publisher's `<gen>/plan.json` is not served.
 */
const SILHOUETTES_DIR = String.raw`codex-silhouettes\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}`;
const SILHOUETTES_INDEX_RE = new RegExp(String.raw`^${SILHOUETTES_DIR}\/index\.json$`);
const SILHOUETTES_FILE_RE = new RegExp(
  String.raw`^${SILHOUETTES_DIR}\/[0-9a-z]{6,16}\/(ship|weapon|component|item|armor)\/(names|0|[1-9]\d{0,4})\.json$`,
);

function isSilhouettesKey(key) {
  return SILHOUETTES_INDEX_RE.test(key) || SILHOUETTES_FILE_RE.test(key);
}

function isLocaleKey(key) {
  return LOCALE_INDEX_RE.test(key) || LOCALE_SHARD_RE.test(key);
}

/**
 * Paths are NOT versioned — a re-upload overwrites the same key — so the cache
 * lifetime stays short and revalidation goes through the ETag.
 */
const CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400';
/** Content-addressed keys can be cached for good. */
const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

export function cacheControlFor(key) {
  if (LOCALE_INDEX_RE.test(key) || LISTS_INDEX_RE.test(key) || SILHOUETTES_INDEX_RE.test(key)) return LOCALE_INDEX_CACHE_CONTROL;
  if (LOCALE_SHARD_RE.test(key) || LISTS_FILE_RE.test(key) || SILHOUETTES_FILE_RE.test(key)) return IMMUTABLE_CACHE_CONTROL;
  return IMMUTABLE_RE.test(key) ? IMMUTABLE_CACHE_CONTROL : CACHE_CONTROL;
}

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'range, if-range, if-none-match, if-modified-since',
  'Access-Control-Expose-Headers': 'etag, content-length, content-range, accept-ranges',
  'Access-Control-Max-Age': '86400',
};

/** Object key for a request path, or null when the path is not servable. */
export function keyFor(pathname) {
  let key;
  try {
    key = decodeURIComponent(pathname.replace(/^\/+/, ''));
  } catch {
    return null;
  }
  return KEY_RE.test(key) || MANIFEST_RE.test(key) || BLUEPRINT_RE.test(key) || isLocaleKey(key) || isListsKey(key) || isSilhouettesKey(key) || NEWS_RE.test(key)
    ? key
    : null;
}

export function contentTypeFor(key) {
  return CONTENT_TYPES[key.slice(key.lastIndexOf('.') + 1)] ?? 'application/octet-stream';
}

export function baseHeaders(key) {
  return {
    ...CORS,
    'content-type': contentTypeFor(key),
    'cache-control': cacheControlFor(key),
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes',
    ...(BLUEPRINT_RE.test(key) ? { 'content-security-policy': SVG_CSP } : {}),
  };
}
