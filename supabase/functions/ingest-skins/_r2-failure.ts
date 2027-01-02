// Status mapping for a failure inside an R2 block of ingest-skins (#365).
//
// R2 refusing or timing out (list, get, delete, presign) is transient: the
// request is fine, so the reply is 503 + Retry-After with `transient: true`,
// which the uploader retries with backoff. A database refusal raised inside
// the same block is wrapped in `DbError` and stays a 500 — that one is ours.

// The cost guard's own refusal (`gateRefusal`) is no failure of ours either: an
// unknown usage goes out as `server:storage_refusal` with its reason, not as an
// `$exception`. posthog-signal reports it once it piles up (_refusals.ts).

import { redactText, reportAs } from '../_shared/posthog.ts';
import type { WriteRefusal } from './_r2.ts';

export const STORAGE_REFUSAL_EVENT = 'server:storage_refusal';
const MAX_REASON = 200;

/** Why the guard refused, for the log and the event: one line, capped, without secrets or the account id. */
export function refusalReason(message: string): string {
  return redactText(message.replace(/\b[0-9a-f]{32}\b/gi, '***').replace(/\s+/g, ' ').trim(), MAX_REASON) || 'unknown';
}

/**
 * The JSON reply for a refusal of the cost guard. Only an unknown usage is an expected outcome; a full bucket or a
 * used-up allowance (507) stays an error, it does not pass by itself.
 */
export function gateRefusal(refusal: WriteRefusal, headers: Record<string, string>): Response {
  const res = new Response(JSON.stringify({ error: refusal.code, message: refusal.message }), {
    status: refusal.status,
    headers: { 'content-type': 'application/json', ...headers },
  });
  if (refusal.code !== 'r2_usage_unknown') return res;
  const reason = refusalReason(refusal.message);
  console.warn(`ingest-skins: upload refused, ${refusal.code}: ${reason}`);
  return reportAs(res, STORAGE_REFUSAL_EVENT, { code: refusal.code, reason });
}

/** A database error thrown inside an R2 block, so the catch keeps it a 500. */
export class DbError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DbError';
  }
}

/** The JSON reply for a failure caught around R2 calls: 503 transient, or 500 for a `DbError`. */
export function r2Failure(code: string, e: unknown, headers: Record<string, string>, path?: string): Response {
  const message = e instanceof Error ? e.message : String(e);
  // The day's share of bucket calls is used up (_storage-book.ts). Trying again helps only tomorrow, so the answer is a
  // code of the cost gate every uploader knows: it stops the run instead of failing each remaining file.
  if (e instanceof Error && e.name === 'StorageShareError') {
    return new Response(JSON.stringify({ error: 'r2_free_tier_guard', message, ...(path ? { path } : {}) }), {
      status: 507, headers: { 'content-type': 'application/json', ...headers },
    });
  }
  const db = e instanceof DbError;
  const body = { error: code, ...(db ? {} : { transient: true }), message, ...(path ? { path } : {}) };
  return new Response(JSON.stringify(body), {
    status: db ? 500 : 503,
    headers: { 'content-type': 'application/json', ...(db ? {} : { 'retry-after': '2' }), ...headers },
  });
}
