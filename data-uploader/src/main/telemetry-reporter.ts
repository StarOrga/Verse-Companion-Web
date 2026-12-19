/**
 * Main-process crash telemetry reporter.
 *
 * Glue between the pure `../lib/telemetry` signer and the real world: assembles
 * runtime metadata (Electron app + Node os), gates on the opt-out setting,
 * signs with node:crypto HMAC, and POSTs to the ingest-telemetry edge function.
 *
 * Every path is best-effort: telemetry must NEVER throw into the crash handler
 * that called it, and a failed send is logged at debug level only.
 */

import { app } from 'electron';
import { createHmac, randomUUID } from 'node:crypto';
import { release, arch } from 'node:os';
import log from 'electron-log';
import {
  signCrashRequest,
  signUsageRequest,
  normaliseOs,
  toCrashInput,
  buildExtractAbort,
  type CrashInput,
  type ExtractAbortContext,
  type ExtractAbortReason,
  type TelemetryMeta,
  type UsageInput,
  type SignedRequest,
} from '../lib/telemetry.js';
import {
  buildJobDiagnostics,
  type JobDiagnostics,
  type JobDiagnosticsContext,
} from '../lib/job-diagnostics.js';
import {
  API_BASE,
  TELEMETRY_HMAC_KEY,
  TELEMETRY_CHANNEL,
  TOOL_VERSION,
  RELEASE_TOKEN,
} from '../lib/release-token.js';
import { isTelemetryEnabled, getSettings } from './settings.js';

// One id per process launch — groups the crashes of a single session together
// server-side without persisting anything.
const SESSION_ID = randomUUID();

function hmacHex(key: string, msg: string): string {
  return createHmac('sha256', key).update(msg).digest('hex');
}

function buildMeta(): TelemetryMeta {
  return {
    appVersion: TOOL_VERSION,
    // Release-token fingerprint doubles as a coarse build id (audit only).
    buildId: RELEASE_TOKEN ? RELEASE_TOKEN.slice(0, 8) : null,
    channel: TELEMETRY_CHANNEL,
    os: normaliseOs(process.platform),
    osRelease: release(),
    arch: arch(),
    installId: getSettings().installId,
    sessionId: SESSION_ID,
  };
}

/**
 * Send a single crash event. Resolves to true if the server accepted it (204),
 * false on any error/opt-out. Never rejects.
 */
export async function reportCrash(crash: CrashInput): Promise<boolean> {
  if (!isTelemetryEnabled()) return false;
  return send(() =>
    signCrashRequest(API_BASE, TELEMETRY_HMAC_KEY, TOOL_VERSION, hmacHex, Date.now(), buildMeta(), [crash]),
  );
}

/**
 * Send usage metrics (run / phase timing, see lib/run-metrics.ts). Same signed
 * endpoint and opt-out as crashes; best-effort, never rejects.
 */
export async function reportUsage(metrics: UsageInput[]): Promise<boolean> {
  if (metrics.length === 0 || !isTelemetryEnabled()) return false;
  return send(() =>
    signUsageRequest(API_BASE, TELEMETRY_HMAC_KEY, TOOL_VERSION, hmacHex, Date.now(), buildMeta(), metrics),
  );
}

async function send(sign: () => SignedRequest): Promise<boolean> {
  try {
    const req = sign();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(req.url, {
        method: 'POST',
        headers: req.headers,
        body: req.body,
        signal: controller.signal,
      });
      if (!res.ok && res.status !== 204) {
        // warn, not debug: the file transport writes from `info` up, and a
        // 401/503 must show up in main.log (AUD-004).
        log.warn(`[telemetry] ingest rejected: HTTP ${res.status}`);
        return false;
      }
      return true;
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    // Telemetry failures are non-fatal and intentionally quiet — a crash report
    // that can't be sent must not itself surface a new error to the operator.
    log.debug(`[telemetry] send failed: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
}

/**
 * Report a HANDLED, non-fatal error — an upload/extract/skin failure the UI
 * already shows the operator but that was previously never telemetried, so the
 * dashboard read 0 errors while operators hit them (issue #212). Same signed
 * wire path as reportCrash (server buckets it by `errorType`); best-effort,
 * honours the opt-out, and never throws.
 */
export async function reportError(
  errorType: string,
  err: unknown,
  extra?: Record<string, unknown> | null,
): Promise<boolean> {
  return reportCrash(toCrashInput(errorType, err, extra));
}

/**
 * Report that a P4K EXTRACTION was aborted — operator cancel, app quit, or a
 * sidecar failure. An aborted extraction throws away everything scanned so far
 * (there is no resume), so the operator has to start from zero; that is worth a
 * telemetry row on its own dashboard bucket.
 *
 * Deliberately NOT wired to the upload path: an interrupted upload resumes from
 * the persisted job file, so an upload abort is a non-event. Do not "for
 * symmetry" call this from `sc:upload:cancel`.
 *
 * Best-effort like every other reporter here — honours the opt-out and never
 * throws into the abort/cleanup path that called it.
 */
export async function reportExtractAbort(
  reason: ExtractAbortReason,
  ctx: ExtractAbortContext,
): Promise<boolean> {
  return reportCrash(buildExtractAbort(reason, ctx));
}

/**
 * Report the warnings + errors a finished native job wrote into its log
 * stream — one row per job, none for a clean run. This is the "the run view
 * showed twelve [warn] lines and nobody but the operator ever saw them" gap:
 * the admin telemetry page lists these rows and can turn one into a feedback
 * topic with the transcript attached. Best-effort like every reporter here.
 */
export async function reportJobDiagnostics(
  diag: JobDiagnostics,
  ctx: JobDiagnosticsContext,
): Promise<boolean> {
  const crash = buildJobDiagnostics(diag, ctx);
  if (!crash) return false;
  return reportCrash(crash);
}

/** Guard against reporting during app shutdown when the network is torn down. */
export function isAppReadyForTelemetry(): boolean {
  return app.isReady();
}
