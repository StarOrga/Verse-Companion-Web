// Object storage of the edge functions over the S3 API (aws4fetch: SigV4 on top of fetch, no SDK).
//
// Two backends with one interface (storage.md § Backblaze B2):
//   * Backblaze B2 when all of B2_S3_ENDPOINT / B2_BUCKET / B2_KEY_ID / B2_APPLICATION_KEY are set. Its reads and
//     lists are few per day, so sizes under `ship-skins/` come from the books in Postgres (_storage-book.ts), and
//     every GET or list is booked on the caller's daily share first.
//   * Cloudflare R2 when R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY are set and B2 is not. Removing the
//     B2_* secrets is therefore the way back while the R2 bucket exists.
// With neither, ingest-skins writes to the Supabase `ship-skins` bucket. The names keep "R2" until R2 is gone.
//
// Cost guard: `writeRefusal` is asked before anything is written or signed. R2 has no hard spending cap, so it reads
// the month's usage there; B2 has one ($0), so only the size of the bucket counts.

import { AwsClient } from 'https://esm.sh/aws4fetch@1.0.20';
import { USAGE_QUERY, isFresh, monthStart, parseUsage, usageGate } from './_r2-usage.ts';
import type { UsageReading } from './_r2-usage.ts';
import { StorageShareError, storageBook } from './_storage-book.ts';
import type { Purpose, StorageBook } from './_storage-book.ts';

export interface R2Config {
  /** Scheme and host of the S3 endpoint. */
  origin: string;
  /** Only with B2: its books. Null = R2. */
  book: StorageBook | null;
  /** Cloudflare account, for the usage query; empty with B2. */
  accountId: string;
  bucket: string;
  quotaBytes: number;
  client: AwsClient;
  /** Cloudflare API token with Account Analytics Read only — feeds the usage gate. */
  analyticsToken: string;
}

/** Key prefix inside the shared assets bucket. */
export const SKINS_PREFIX = 'ship-skins/';

const DEFAULT_BUCKET = 'sc-companion-assets';
const DEFAULT_QUOTA_BYTES = 8 * 1024 ** 3;
/** Presigned PUT lifetime. A ship's hull + icons upload well inside it. */
const PUT_EXPIRES_SECONDS = 3600;
/** Per request. aws4fetch reuses the same init — and signal — for its own retries, so this caps a whole retry storm too. */
const R2_FETCH_TIMEOUT_MS = 10_000;

export function r2FromEnv(get: (k: string) => string | undefined, who: Purpose = 'uploads'): R2Config | null {
  const env = (k: string) => (get(k) ?? '').trim();
  const quota = Number(get('R2_QUOTA_BYTES'));
  const quotaBytes = Number.isFinite(quota) && quota > 0 ? quota : DEFAULT_QUOTA_BYTES;

  const endpoint = env('B2_S3_ENDPOINT').replace(/^https:\/\//, '').replace(/\/+$/, '');
  const region = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/.exec(endpoint)?.[1];
  if (region && env('B2_BUCKET') && env('B2_KEY_ID') && env('B2_APPLICATION_KEY')) {
    return {
      origin: `https://${endpoint}`,
      book: storageBook(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), who),
      accountId: '',
      bucket: env('B2_BUCKET'),
      quotaBytes,
      // Few retries: each one is a call of its own against the daily limit.
      client: new AwsClient({ accessKeyId: env('B2_KEY_ID'), secretAccessKey: env('B2_APPLICATION_KEY'), service: 's3', region, retries: 1 }),
      analyticsToken: '',
    };
  }

  const accountId = env('R2_ACCOUNT_ID');
  const accessKeyId = env('R2_ACCESS_KEY_ID');
  const secretAccessKey = env('R2_SECRET_ACCESS_KEY');
  if (!accountId || !accessKeyId || !secretAccessKey) return null;
  return {
    origin: `https://${accountId}.r2.cloudflarestorage.com`,
    book: null,
    accountId,
    bucket: env('R2_BUCKET') || DEFAULT_BUCKET,
    quotaBytes,
    client: new AwsClient({ accessKeyId, secretAccessKey, service: 's3', region: 'auto' }),
    analyticsToken: env('CF_ANALYTICS_TOKEN'),
  };
}

function bucketUrl(cfg: R2Config): string {
  return `${cfg.origin}/${cfg.bucket}`;
}

/** Keys are built from SAFE_ID-checked segments only, so no encoding is needed. */
export function objectUrl(cfg: R2Config, key: string): string {
  return `${bucketUrl(cfg)}/${key}`;
}

/** Keys whose sizes the books hold; every other prefix is listed for real. */
const inBook = (cfg: R2Config, key: string): StorageBook | null => (key.startsWith(SKINS_PREFIX) ? cfg.book : null);

/**
 * Presigned PUT URL for one object. Content-Type stays unsigned on purpose. With B2 and a known size the length is
 * signed as well: an upload that was cut off is refused by the bucket, so nobody has to ask for its size afterwards.
 */
export async function presignPut(cfg: R2Config, key: string, bytes?: number): Promise<string> {
  const url = new URL(objectUrl(cfg, key));
  url.searchParams.set('X-Amz-Expires', String(PUT_EXPIRES_SECONDS));
  const signed = await cfg.client.sign(url.toString(), {
    method: 'PUT',
    ...(cfg.book && bytes ? { headers: { 'content-length': String(bytes) } } : {}),
    aws: { signQuery: true, allHeaders: true },
  });
  return signed.url;
}

export interface R2Object {
  key: string;
  size: number;
  /** MD5 of the bytes (hex) for everything written in one PUT. */
  etag?: string;
  modified?: string;
}

/** Pulls <Key>/<Size> pairs out of a ListObjectsV2 XML page. */
export function parseListPage(xml: string): {
  objects: R2Object[];
  next: string | null;
} {
  const objects: R2Object[] = [];
  for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
    const key = /<Key>([\s\S]*?)<\/Key>/.exec(m[1])?.[1];
    const size = Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? '0');
    const etag = /<ETag>(?:&quot;|")?([0-9a-f]{32})(?:&quot;|")?<\/ETag>/.exec(m[1])?.[1];
    const modified = /<LastModified>([^<]+)<\/LastModified>/.exec(m[1])?.[1];
    if (key) objects.push({ key: decodeXml(key), size, ...(etag ? { etag } : {}), ...(modified ? { modified } : {}) });
  }
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const next = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1];
  return { objects, next: truncated && next ? decodeXml(next) : null };
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** One list page; a network error, 429 or 5xx is tried once more before it counts as a failure. */
async function listPage(cfg: R2Config, url: string, prefix: string): Promise<ReturnType<typeof parseListPage>> {
  let lastErr: Error | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    await cfg.book?.spend('c');
    try {
      const res = await cfg.client.fetch(url, { signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS) });
      if (res.ok) return parseListPage(await res.text());
      lastErr = new Error(`R2 list ${prefix} failed: HTTP ${res.status}`);
      if (res.status !== 429 && res.status < 500) throw lastErr;
    } catch (e) {
      lastErr = e as Error;
      if (/HTTP 4(?!29)\d\d/.test(lastErr.message)) throw lastErr;
    }
  }
  throw lastErr ?? new Error(`R2 list ${prefix} failed`);
}

/** Every object under `prefix`, following continuation tokens. */
export async function listObjects(cfg: R2Config, prefix: string): Promise<R2Object[]> {
  const book = inBook(cfg, prefix);
  if (book) return [...await book.under(prefix)].map(([key, size]) => ({ key, size }));
  return listBucket(cfg, prefix);
}

/** The bucket itself, page by page, past the books. */
export async function listBucket(cfg: R2Config, prefix: string): Promise<R2Object[]> {
  const all: R2Object[] = [];
  let token: string | null = null;
  do {
    const url = new URL(bucketUrl(cfg));
    url.searchParams.set('list-type', '2');
    url.searchParams.set('prefix', prefix);
    if (token) url.searchParams.set('continuation-token', token);
    const page = await listPage(cfg, url.toString(), prefix);
    all.push(...page.objects);
    token = page.next;
  } while (token);
  return all;
}

/** Stored sizes of many objects at once; a key that is not there is missing in the answer. */
export async function sizesOf(cfg: R2Config, keys: string[]): Promise<Map<string, number>> {
  if (cfg.book) return cfg.book.sizes(keys);
  const out = new Map<string, number>();
  const queue = [...new Set(keys)];
  await Promise.all(Array.from({ length: Math.min(8, queue.length) }, async () => {
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      const hit = (await listBucket(cfg, key)).find((o) => o.key === key);
      if (hit) out.set(key, hit.size);
    }
  }));
  return out;
}

/**
 * Sizes at commit, when the uploader says its PUTs are through. The books do not know a new object yet. The bucket
 * is asked with one HEAD. Where the size is known (`expected`), only as long as HEADS_KEPT calls of today's share are
 * left for those that have none; after that the signed size counts (the bucket takes no other length), and the daily
 * listing finds an object that never came.
 */
export async function settledSizes(cfg: R2Config, wanted: { key: string; expected: number | null }[]): Promise<Map<string, number>> {
  const known = await sizesOf(cfg, wanted.map((w) => w.key));
  const book = cfg.book;
  if (!book) return known;
  const fresh = new Map<string, number>();
  const queue = wanted.filter((w) => !known.has(w.key));
  await Promise.all(Array.from({ length: Math.min(8, queue.length) }, async () => {
    for (let w = queue.shift(); w !== undefined; w = queue.shift()) {
      const { key, expected } = w;
      const size = await headSize(cfg, book, key, expected === null ? 0 : HEADS_KEPT).catch((e) => {
        if (expected !== null && e instanceof StorageShareError) return expected;
        throw e;
      });
      if (size !== null) fresh.set(w.key, size);
    }
  }));
  await book.record(fresh);
  return new Map([...known, ...fresh]);
}

const HEADS_KEPT = 200;

async function headSize(cfg: R2Config, book: StorageBook, key: string, leave: number): Promise<number | null> {
  await book.spend('b', 1, leave);
  const res = await cfg.client.fetch(objectUrl(cfg, key), { method: 'HEAD', signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS) });
  await res.body?.cancel();
  if (res.status === 404) return null;
  const size = Number(res.headers.get('content-length') ?? NaN);
  if (!res.ok || !Number.isFinite(size)) throw new Error(`storage head ${key} failed: HTTP ${res.status}`);
  return size;
}

/**
 * Object bytes. A body declared larger than `maxBytes` is not downloaded: the
 * caller gets a `maxBytes + 1` placeholder so its own size check refuses it.
 */
export async function getObject(cfg: R2Config, key: string, maxBytes: number): Promise<Uint8Array> {
  await cfg.book?.spend('b');
  const res = await cfg.client.fetch(objectUrl(cfg, key), { signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS * 3) });
  if (!res.ok) throw new Error(`R2 get ${key} failed: HTTP ${res.status}`);
  if (Number(res.headers.get('content-length') ?? '0') > maxBytes) {
    await res.body?.cancel();
    return new Uint8Array(maxBytes + 1);
  }
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Direct PUT with the function's own key — for objects the function builds
 * itself (ingest-catalog's localization shards), not for uploader bytes.
 */
export async function putObject(cfg: R2Config, key: string, body: string | Uint8Array<ArrayBuffer>, contentType: string): Promise<void> {
  // The B2 client repeats little because reads are counted; a write is free and may carry the id of a paid batch.
  const tries = cfg.book ? 5 : 1;
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    try {
      const res = await cfg.client.fetch(objectUrl(cfg, key), {
        method: 'PUT',
        body,
        headers: { 'content-type': contentType },
        signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS * 3),
      });
      await res.body?.cancel();
      if (res.ok) return;
      problem = `HTTP ${res.status}`;
      if (res.status < 500 && res.status !== 429) attempt = tries;
    } catch (e) {
      problem = (e as Error).name === 'TimeoutError' ? 'timeout' : (e as Error).message;
    }
    if (attempt >= tries) throw new Error(`R2 put ${key} failed: ${problem}`);
    await new Promise((r) => setTimeout(r, 300 * 2 ** attempt));
  }
}

/** Writes an object under `ship-skins/` whose bytes came with the request, and books it. */
export async function putBooked(cfg: R2Config, key: string, bytes: Uint8Array<ArrayBuffer>, contentType: string): Promise<void> {
  await putObject(cfg, key, bytes, contentType);
  await inBook(cfg, key)?.record(new Map([[key, bytes.byteLength]]));
}

export async function deleteObject(cfg: R2Config, key: string): Promise<void> {
  const res = await cfg.client.fetch(objectUrl(cfg, key), { method: 'DELETE', signal: AbortSignal.timeout(R2_FETCH_TIMEOUT_MS) });
  // 204 on success; a 404 means it is already gone, which is what we wanted.
  if (!res.ok && res.status !== 404) throw new Error(`R2 delete ${key} failed: HTTP ${res.status}`);
  await inBook(cfg, key)?.forget([key]);
}

/** Total bytes stored in the whole bucket (every prefix counts against the free tier). */
export async function bucketBytes(cfg: R2Config, now = Date.now(), cacheBelow = Number.POSITIVE_INFINITY): Promise<number> {
  // The quota gate runs on EVERY sign call; a full, sequential bucket listing
  // each time made one flaky page fail a whole sign request. Per isolate, 60 s —
  // but only while the reading sits below `cacheBelow`: uploads keep growing the
  // bucket inside the window, so close to the quota every call lists afresh.
  const hit = bucketBytesCache.get(cfg.accountId + '/' + cfg.bucket);
  if (hit && now - hit.at < BUCKET_BYTES_TTL_MS && hit.bytes < cacheBelow) return hit.bytes;
  const objects = await listBucket(cfg, '');
  const bytes = objects.reduce((sum, o) => sum + o.size, 0);
  bucketBytesCache.set(cfg.accountId + '/' + cfg.bucket, { at: now, bytes });
  return bytes;
}

export const BUCKET_BYTES_TTL_MS = 60_000;
const bucketBytesCache = new Map<string, { at: number; bytes: number }>();
/** Test hook. */
export function resetBucketBytesCache(): void {
  bucketBytesCache.clear();
}

/**
 * The last good usage reading of this isolate. Honest limit: it lives per
 * isolate, so it helps while the isolate is warm (typically within one upload
 * run of ~150 sign calls). A cold start without a reading stays fail-closed;
 * a persistent reading (DB) would be a separate decision.
 */
let lastReading: UsageReading | null = null;

/** Pause before the second try, and that try's deadline: short, the caller of the function is waiting. */
const USAGE_RETRY_PAUSE_MS = 500;
const USAGE_RETRY_TIMEOUT_MS = 5_000;

/** One call to the Analytics API. `transient` = worth asking again: timeout, network error, 429, 5xx. */
async function askUsage(
  cfg: R2Config,
  now: Date,
  timeoutMs: number,
): Promise<{ body: unknown } | { error: string; transient: boolean }> {
  try {
    const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
      method: 'POST',
      headers: { authorization: `Bearer ${cfg.analyticsToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        query: USAGE_QUERY,
        variables: { accountTag: cfg.accountId, start: monthStart(now), end: now.toISOString() },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return { body: await res.json() };
    await res.body?.cancel();
    return { error: `analytics HTTP ${res.status}`, transient: res.status === 429 || res.status >= 500 };
  } catch (e) {
    const err = e as Error;
    if (err.name === 'TimeoutError') return { error: 'analytics timeout', transient: true };
    // A SyntaxError is an answer that is not JSON; everything else here is the network.
    return { error: `analytics: ${err.message}`, transient: err.name !== 'SyntaxError' };
  }
}

/**
 * This month's account-wide R2 usage from the GraphQL Analytics API (see
 * _r2-usage.ts). A transient failure is asked once more. Never throws: returns
 * the reading to decide on (a fresh one, or the last good one when the read
 * failed) plus the read error, if any.
 * usageGate() in _r2-usage.ts turns that into sign / 507 / 503.
 */
export async function readUsage(
  cfg: R2Config,
  now = new Date(),
): Promise<{ reading: UsageReading | null; error: string | null }> {
  if (isFresh(lastReading, now.getTime())) return { reading: lastReading, error: null };
  if (!cfg.analyticsToken) return { reading: lastReading, error: 'CF_ANALYTICS_TOKEN is not set' };
  let answer = await askUsage(cfg, now, R2_FETCH_TIMEOUT_MS);
  if ('error' in answer && answer.transient) {
    console.warn(`storage: usage not read (${answer.error}), asking once more`);
    await new Promise((r) => setTimeout(r, USAGE_RETRY_PAUSE_MS));
    answer = await askUsage(cfg, now, USAGE_RETRY_TIMEOUT_MS);
  }
  if ('error' in answer) return { reading: lastReading, error: answer.error };
  try {
    lastReading = { at: now.getTime(), usage: parseUsage(answer.body) };
    return { reading: lastReading, error: null };
  } catch (e) {
    return { reading: lastReading, error: (e as Error).message };
  }
}

export interface WriteRefusal { status: 503 | 507; code: string; message: string }

/** Below this share of the quota a 60 s old bucket reading is trusted. */
const BUCKET_CACHE_HEADROOM = 0.9;
/** The daily listing may fail a few times before its size no longer counts. */
const TOTAL_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Why nothing may be written right now, or null. Fails closed: what cannot be read is a refusal, never "empty".
 *   R2: 80 % of any monthly free allowance, usage unknown, or the bucket quota. `listing: false` leaves out the last
 *       one (a full listing), for small writers whose share the usage reading covers.
 *   B2: the bucket quota, by the size of the last daily listing.
 */
export async function writeRefusal(cfg: R2Config, now = new Date(), opts: { listing?: boolean } = {}): Promise<WriteRefusal | null> {
  let used: number | null = null;
  if (cfg.book) {
    const total = await cfg.book.total();
    if (!total || now.getTime() - total.at > TOTAL_MAX_AGE_MS) {
      return { status: 503, code: 'r2_usage_unknown', message: 'the size of the bucket is not known (daily listing missing)' };
    }
    used = total.bytes;
  } else {
    const { reading, error } = await readUsage(cfg, now);
    const gate = usageGate(reading, error, now.getTime());
    if (gate.kind === 'unknown') return { status: 503, code: 'r2_usage_unknown', message: gate.reason };
    if (gate.stale && reading) {
      console.warn(`storage: analytics unreadable (${error}); deciding on a reading ${Math.round((now.getTime() - reading.at) / 60000)} min old`);
    }
    if (gate.kind === 'over') return { status: 507, code: 'r2_free_tier_guard', message: `R2 usage near the free tier: ${gate.over}` };
    if (opts.listing !== false) used = await bucketBytes(cfg, now.getTime(), cfg.quotaBytes * BUCKET_CACHE_HEADROOM);
  }
  if (used !== null && used >= cfg.quotaBytes) {
    return { status: 507, code: 'storage_quota_exceeded', message: `the bucket holds ${used} of ${cfg.quotaBytes} bytes` };
  }
  return null;
}
