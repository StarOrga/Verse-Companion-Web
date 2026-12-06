// How a failed request of translate-orchestrator answers (admin feedback #456).
//
// A cron tick that loses its connection to PostgREST for a moment ("error sending request …
// http2 error: connection error received") heals on the next tick, so it is not an error: it
// answers 503 + retry-after and goes to PostHog as `server:translate_transient` (op + the
// redacted, capped message), never as an `$exception`. Only an unknown fault stays
// `500 translate.internal` and opens an issue.
//
// Transient is kept narrow on purpose: a wrong column, a missing table, an RLS or check
// violation is a real bug and must keep reporting as an exception. Only these count:
//   * SQLSTATE 57014 (statement timeout), class 08 (connection exception), 53300 (too many
//     connections), 57P01/57P02/57P03 (server shutting down / starting up),
//   * PostgREST PGRST000–PGRST003 (cannot reach the database / pool timeout),
//   * a network failure of fetch itself (message text below), also when supabase-js passes it
//     on as the `message` of its error object,
//   * a gateway HTML error page (502/503/504/520–524) in place of the JSON answer.
//
// Pure module (no Deno APIs) so `node --test` runs _transient.test.mjs.

import { redactText, reportAs } from '../_shared/posthog.ts';
import { TranslateError } from './_errors.ts';

export const TRANSLATE_TRANSIENT_EVENT = 'server:translate_transient';
export const TRANSIENT_RETRY_AFTER_S = 60;
const MAX_MESSAGE = 200;

const TRANSIENT_SQLSTATE = /^(57014|08[0-9A-Z]{3}|53300|57P0[123]|PGRST00[0-3])$/;
const NETWORK_MESSAGE =
  /error sending request|connection error|connection reset|connection refused|connection closed|connection terminated|broken pipe|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EPIPE|socket hang up|fetch failed|network error|NetworkError|http2 error|tls handshake|upstream connect error|statement timeout|canceling statement due to/i;
const GATEWAY_PAGE = /<\s*(!doctype|html)\b[\s\S]*\b(502|503|504|52[0-4])\b/i;

function errCode(e: unknown): string {
  const c = (e as { code?: unknown } | null)?.code;
  return typeof c === 'string' ? c : '';
}

export function errMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  const m = (e as { message?: unknown } | null)?.message;
  return typeof m === 'string' ? m : String(e);
}

/** True for a fault that heals by itself on the next try (see the header). */
export function isTransientError(e: unknown): boolean {
  if (e instanceof TranslateError) return false;
  if (TRANSIENT_SQLSTATE.test(errCode(e))) return true;
  const msg = errMessage(e);
  if (GATEWAY_PAGE.test(msg)) return true;
  return NETWORK_MESSAGE.test(msg);
}

/** One line for the event: a gateway HTML page becomes its title, everything is redacted and capped. */
export function eventMessage(e: unknown): string {
  const raw = errMessage(e);
  const line = /<\s*(!doctype|html)\b/i.test(raw)
    ? `[HTML error page: ${(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw)?.[1] ?? 'no title').replace(/\s+/g, ' ').trim()}]`
    : raw.replace(/\s+/g, ' ').trim();
  return redactText(line, MAX_MESSAGE);
}

/**
 * The answer to a request whose handler threw: 409 for a pipeline verdict, 502 for a community
 * source's upstream, 503 (marked for `withPosthog`) for a transient fault, 500 for the rest.
 */
export function failureResponse(e: unknown, op: string, headers: Record<string, string> = {}): Response {
  const res = (body: unknown, status: number, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json', ...extra } });
  if (e instanceof TranslateError) return res({ error: e.key }, 409);
  const msg = errMessage(e);
  // Upstream fetch problems of a community source (not our bug): keep the key, 502.
  if (msg.startsWith('translate.source_')) return res({ error: msg }, 502);
  if (isTransientError(e)) {
    const code = errCode(e) || null;
    return reportAs(
      res({ error: 'translate.transient' }, 503, { 'retry-after': String(TRANSIENT_RETRY_AFTER_S) }),
      TRANSLATE_TRANSIENT_EVENT,
      { op, code, error: eventMessage(e) },
    );
  }
  return res({ error: 'translate.internal' }, 500);
}
