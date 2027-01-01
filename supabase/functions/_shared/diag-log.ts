// Diagnostic logs of desktop runs in Cloudflare R2 (D2). Reuses the S3/SigV4
// client of ingest-skins (same R2_* secrets, same bucket). Keys live under
// `diag/` which the public assets Worker does NOT serve, so a log is only
// reachable through a presigned URL (`presignDiagLog`) minted for an admin.
//
// Retention 30 days, two layers: the date is in the key and `purgeExpiredDiagLogs`
// deletes older objects (ingest-telemetry runs it at most once a day per
// isolate); an R2 lifecycle rule "delete objects with prefix diag/ after 30
// days" in the Cloudflare dashboard is the belt to these braces.
//
// Writes go through `diagLogWriter`, which asks the R2 cost guard first
// (storage.md § R2 cost guard). A log is an extra: refused or failed, the
// telemetry event goes out without it.

import { deleteObject, getObject, listObjects, objectUrl, r2FromEnv, writeRefusal, type R2Config } from '../ingest-skins/_r2.ts';
import { DIAG_PREFIX, DIAG_RETENTION_DAYS, MAX_LOG_BYTES, capLog, diagKey, expiresAt, isExpired, randomHex } from './diag-key.ts';

const PUT_TIMEOUT_MS = 15_000;

export function diagR2(): R2Config | null {
  return r2FromEnv((k) => Deno.env.get(k), 'publish');
}

export interface StoredLog { key: string; url: string; bytes: number; truncated: boolean }

/**
 * Why no log may be written right now, or null. The same usage gate as every other R2 write: closed near the
 * free tier and while the usage is unknown. The storage part covers the bucket, so it is not listed as well.
 */
async function writeBlocked(cfg: R2Config): Promise<string | null> {
  return (await writeRefusal(cfg, new Date(), { listing: false }))?.message ?? null;
}

/**
 * Stores the logs of ONE request: the guard is asked at the first log and its answer holds for the rest.
 * Never throws; null = not stored (no R2, refused by the guard, upload failed), the reason is in the function log.
 */
export function diagLogWriter(
  cfg: R2Config | null,
  deps: { blocked: typeof writeBlocked; upload: typeof uploadDiagLog } = { blocked: writeBlocked, upload: uploadDiagLog },
): (text: string) => Promise<StoredLog | null> {
  let gate: Promise<string | null> | null = null;
  return async (text) => {
    if (!cfg) return null;
    try {
      if (!gate) {
        gate = deps.blocked(cfg).catch((e) => `R2 usage check failed: ${(e as Error).message}`);
        const reason = await gate;
        if (reason) console.warn(`[diag-log] not stored: ${reason}`);
      }
      return (await gate) ? null : await deps.upload(cfg, text);
    } catch (e) {
      console.warn(`[diag-log] upload failed: ${(e as Error).message}`);
      return null;
    }
  };
}

/** Upload one log. `url` is the stable reference `r2://<bucket>/<key>`, not a public link. */
export async function uploadDiagLog(cfg: R2Config, text: string, now = new Date()): Promise<StoredLog> {
  const capped = capLog(text);
  const key = diagKey(now, randomHex(16));
  const res = await cfg.client.fetch(objectUrl(cfg, key), {
    method: 'PUT',
    body: capped.text,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'x-amz-meta-expires-at': expiresAt(now),
    },
    signal: AbortSignal.timeout(PUT_TIMEOUT_MS),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`R2 put diag log failed: HTTP ${res.status}`);
  }
  return { key, url: `r2://${cfg.bucket}/${key}`, bytes: capped.bytes, truncated: capped.truncated };
}

/** Time-limited GET link for one log (admin tooling; never stored in events). */
export async function presignDiagLog(cfg: R2Config, key: string, seconds = 900): Promise<string> {
  if (!key.startsWith(DIAG_PREFIX)) throw new Error('not a diag key');
  const url = new URL(objectUrl(cfg, key));
  url.searchParams.set('X-Amz-Expires', String(seconds));
  const signed = await cfg.client.sign(new Request(url, { method: 'GET' }), { aws: { signQuery: true } });
  return signed.url;
}

/** One stored log as text; null when it is gone or R2 does not answer (the caller goes on without it). */
export async function readDiagLog(cfg: R2Config, key: string): Promise<string | null> {
  if (!key.startsWith(DIAG_PREFIX)) return null;
  try {
    const max = MAX_LOG_BYTES + 1024; // the marker line of a cut log
    const bytes = await getObject(cfg, key, max);
    return bytes.length > max ? null : new TextDecoder().decode(bytes);
  } catch (e) {
    console.warn(`[diag-log] read failed: ${(e as Error).message}`);
    return null;
  }
}

/** Delete every diag log older than the retention. Returns the number deleted. */
export async function purgeExpiredDiagLogs(cfg: R2Config, now = new Date(), days = DIAG_RETENTION_DAYS): Promise<number> {
  const objects = await listObjects(cfg, DIAG_PREFIX);
  let n = 0;
  for (const o of objects) {
    if (!isExpired(o.key, now, days)) continue;
    await deleteObject(cfg, o.key);
    n++;
  }
  return n;
}
