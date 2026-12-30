/**
 * Catalog promotion — feeds an extractor out_dir into the public Codex.
 *
 * The desktop upload flow writes a bundle to `p4k_bundles` via `ingest-bundle`,
 * but the public Codex (`/codex`) reads the `codex_*` tables, which are only
 * populated by `ingest-catalog`. This bridge closes that gap: after a bundle
 * upload succeeds, it reads the SAME out_dir the extractor produced and drives
 * the `ingest-catalog` init→upsert→…→finalize protocol using the operator's JWT
 * + the built-in release token (the production auth gate — no seed token).
 *
 * It is a faithful port of `supabase/scripts/seed-codex.mjs --via-function`,
 * reusing the pure row mappers in `../lib/catalog-map.ts` so a desktop upload
 * produces the same codex rows as the seed script. Progress is streamed so the
 * renderer can show a live per-table counter.
 */

import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import log from 'electron-log';
import { API_BASE, RELEASE_TOKEN } from '../lib/release-token.js';
import { isInterrupt, type PauseControl } from '../lib/pause-control.js';
import { CATALOG_PHASE_ORDER } from '../lib/catalog-phases.js';
import { FetchTimeoutError, fetchWithTimeout, isTimeout } from '../lib/fetch-timeout.js';
import {
  makeTagger,
  collectStrings,
  collectPorts,
  collectIngredients,
  dedupeStrings,
  hasViableCatalog,
  mapManufacturers,
  mapShips,
  mapWeapons,
  mapComponents,
  mapItems,
  mapAmmunition,
  mapBlueprints,
  mapKeybinds,
  mapSilhouettes,
  mapConstellationCandidates,
  type Nat,
  type StringRow,
  type PortRow,
  type KeybindData,
} from '../lib/catalog-map.js';
import { refusalOf } from '../lib/http-refusal.js';
import { collapseErrorBody } from '../lib/error-body.js';
import { readJsonFiles } from '../lib/read-json-files.js';
import { isCarryTable, planCarry, rowsToSend } from '../lib/catalog-carry.js';

const CHUNK = 500; // entity/string rows per request
/**
 * Tables whose rows are heavy enough that CHUNK times out in Postgres. Field log
 * (2026-11, ~50 timeouts): codex_ships only ever succeeded at 45-90 rows,
 * blueprints and items at 250. Starting there skips the timeout + backoff + split
 * ladder each run used to climb; sendSlice still halves further when needed.
 */
const ENTITY_CHUNK: Record<string, number> = {
  codex_ships: 90,
  codex_blueprints: 250,
  codex_items: 250,
  // Field log 2026-11-15: 500-row chunks hit the statement timeout ~6 times
  // over 7,271 rows (edge-point arrays make the rows heavy).
  codex_silhouettes: 250,
};
const LOCALE_CHUNK = 1000; // locale rows per request (small rows)

// ── transient-failure handling ───────────────────────────────────────────────
// One catalog run is thousands of sequential requests over hours. Treating any
// single failure as fatal made the whole stage a coin flip: a Postgres
// statement timeout on one heavy upsert (`HTTP 500 ingest_failed canceling
// statement due to statement timeout`) threw away an entire multi-hour run.
//
// Two independent recoveries, because there are two distinct causes:
//   * flaky transport / momentarily busy server -> retry the SAME request with
//     exponential backoff;
//   * the batch itself is too heavy for the database's statement budget ->
//     retrying it unchanged would time out forever, so HALVE it and send both
//     halves. Every op here is an idempotent upsert, so a split is free.
const MAX_ATTEMPTS = 5;
const BACKOFF_MS = [1_000, 3_000, 8_000, 20_000];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Failure classes the renderer can turn into a sentence an operator can act on. */
export type CatalogErrorCode =
  | 'timeout'
  | 'network'
  | 'unauthorized'
  | 'forbidden'
  | 'server'
  | 'out_dir_missing'
  | 'manifest_missing'
  | 'no_build_id'
  | 'empty_catalog'
  | 'unknown';

/** A non-2xx reply from ingest-catalog, kept structured so retry/split can reason about it. */
export class IngestHttpError extends Error {
  override readonly name = 'IngestHttpError';
  constructor(
    readonly op: string,
    readonly status: number,
    readonly code: string,
    readonly serverMessage: string,
  ) {
    super(`${op} → HTTP ${status} ${code} ${collapseErrorBody(serverMessage)}`.trim());
  }

  /**
   * Postgres cancelled the statement — the batch was too heavy, not malformed.
   *
   * Matches the classified reply from a current edge function (`ingest_timeout`,
   * 503) AND the raw `500 ingest_failed / canceling statement …` an older
   * deployment passes through, so the fix works before the function ships.
   * Deliberately NOT keyed on the status alone: a bare 503/504 from the gateway
   * just means "busy", and the right answer there is a plain retry, not a split.
   */
  get isTimeout(): boolean {
    return (
      this.code === 'ingest_timeout' ||
      /statement timeout|canceling statement|57014/i.test(this.serverMessage)
    );
  }

  /** Worth sending again unchanged — as opposed to a permanent client/config error. */
  get isTransient(): boolean {
    // `server_misconfigured` is a 500 but a *deployment* problem: retrying it
    // only burns a minute before failing with the same message.
    if (this.code === 'server_misconfigured') return false;
    return this.isTimeout || this.status === 429 || this.status >= 500;
  }
}

/**
 * Deadline for one ingest-catalog request. Sits at the Edge Function's
 * wall-clock limit: a request running longer ends server-side anyway, so
 * waiting past it only hangs the run.
 */
export const CATALOG_REQUEST_TIMEOUT_MS = 150_000;

/** A thrown non-HTTP failure (DNS, dropped socket, TLS) — always worth a retry. */
function isTransientFailure(err: unknown): boolean {
  if (err instanceof IngestHttpError) return err.isTransient;
  // A request that hit its deadline (stalled socket, silent server) is sent
  // again like any other network failure. Named explicitly: it is also an
  // Error below, but this is the case AUD-052 is about.
  if (err instanceof FetchTimeoutError) return true;
  return err instanceof Error && !isInterrupt(err);
}

/** Map a failure onto the coarse class the renderer explains to the operator. */
export function classifyCatalogError(err: unknown): CatalogErrorCode {
  if (err instanceof IngestHttpError) {
    if (err.isTimeout) return 'timeout';
    if (err.status === 401) return 'unauthorized';
    if (err.status === 403) return 'forbidden';
    return 'server';
  }
  return err instanceof Error ? 'network' : 'unknown';
}

export interface CatalogProgress {
  phase: string; // human/i18n key-ish label, e.g. 'ships'
  current: number;
  total: number;
  // Additive/optional: which of the fixed publish steps we're on (1-based)
  // and how many total, so the renderer can show an overall two-tier bar
  // instead of only the within-table current/total (which resets to 0 each
  // table). Omitted for callers that don't care — never a breaking change.
  phaseIndex?: number;
  phaseTotal?: number;
}
export type CatalogProgressCb = (p: CatalogProgress) => void;

export interface CatalogUploadResult {
  ok: boolean;
  buildId?: string;
  counts?: Record<string, number>;
  /** Technical detail — logs, and the collapsed "details" line in the UI. */
  error?: string;
  /** Coarse failure class, so the renderer writes a sentence instead of dumping `error`. */
  errorCode?: CatalogErrorCode;
  /** The server refused it for good (`lib/http-refusal`): trying again ends the same way. */
  refused?: true;
  /** Publish phase that failed (`codex_ships`, `finalize`, …) — names WHERE it stopped. */
  errorPhase?: string;
  /**
   * Per-object incremental upload, per phase: rows sent in full, rows the
   * server already had in this build (`kept`) and rows it copied from an
   * earlier build (`copied`). Absent for phases outside the carry protocol.
   */
  transfer?: Record<string, CarryTransfer>;
}

export interface CarryTransfer {
  sent: number;
  kept: number;
  copied: number;
}

/**
 * Either a fixed bearer token, or a getter that returns a FRESH one on demand.
 *
 * A catalog upload is hundreds of sequential requests over what can be *hours*
 * for a full extract. A Supabase access token lives ~1h, so a single token
 * captured at the start goes stale mid-run and every later request 401s ("logs
 * itself out every hour"). Passing a getter — wired in main to
 * `ensureAccessToken`, which silently refreshes near expiry — keeps the
 * Authorization header valid for the whole run regardless of the token TTL.
 */
export type CatalogToken = string | (() => string | Promise<string>);

/**
 * Resume + pause wiring. All optional: omitting `hooks` entirely reproduces the
 * original one-shot behaviour, so callers that don't care (and the existing
 * tests) are unaffected.
 */
export interface CatalogHooks {
  /** Cooperative pause/cancel, checked between chunks. */
  control?: PauseControl;
  /**
   * Awaited between chunks, right after the pause checkpoint. Re-reads the
   * LIVE performance profile on every call, so switching to "minimal impact"
   * mid-upload is honoured by the next chunk instead of at the next run.
   */
  pace?: () => Promise<void>;
  /**
   * The channel's `Data.p4k`. `build_manifest.id` next to it (the game's own
   * build info) is sent with `init` as `game_build_manifest`; absent -> omitted.
   */
  p4kPath?: string | null;
  /** Reuse a build row from an interrupted run instead of `init`-ing a new one. */
  buildId?: string | null;
  /**
   * `catalog` (default): init → every codex phase → finalize, WITHOUT the
   * silhouettes. `silhouettes`: only the silhouette rows + constellation for
   * the existing `buildId` — the run's own Silhouetten step.
   */
  mode?: 'catalog' | 'silhouettes';
  /** Phases already fully sent — their network calls are skipped. */
  donePhases?: string[];
  /** Rows of `phase` already sent, for a mid-phase resume. */
  sentFor?: (phase: string) => number;
  /** Fired right after `init` mints a build id, so it survives a kill. */
  onBuildId?: (buildId: string) => void;
  /** Fired before each chunk goes out — persist this to resume mid-phase. */
  onCursor?: (phase: string, sent: number) => void;
  /** Fired when a phase is fully sent. */
  onPhaseDone?: (phase: string) => void;
  /**
   * Backoff before retrying a transient failure, in ms, given the 1-based
   * attempt number. A seam for tests only — production wants the real waits, so
   * omitting it uses {@link BACKOFF_MS}.
   */
  backoffMs?: (attempt: number) => number;
  /**
   * Deadline per ingest-catalog request, in ms. A seam for tests; production
   * uses {@link CATALOG_REQUEST_TIMEOUT_MS}.
   */
  requestTimeoutMs?: number;
}

function endpoint(): string {
  return `${API_BASE.replace(/\/$/, '')}/functions/v1/ingest-catalog`;
}

/** Preview images sent at the same time. */
const PREVIEWS_AT_ONCE = 6;

async function readJsonDir(outDir: string, sub: string): Promise<Record<string, unknown>[]> {
  const dir = join(outDir, sub);
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
  return readJsonFiles(files, (f) => readFile(join(dir, f), 'utf-8'), (f, e) =>
    log.warn(`[catalog] skip ${sub}/${f}: ${e.message}`),
  );
}

/**
 * The silhouette build's skip list (`silhouettes/skips.json`, #842): one entry
 * per entity without an outline, with the reason. Null when the file is missing
 * or unreadable — an extract from before the list existed must not send an
 * empty list, which would wipe the reasons a newer run recorded.
 */
export async function readSilhouetteSkips(outDir: string): Promise<Record<string, unknown>[] | null> {
  const file = join(outDir, 'silhouettes', 'skips.json');
  if (!existsSync(file)) return null;
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf-8'));
    const skips = (parsed as { skips?: unknown } | null)?.skips;
    return Array.isArray(skips) ? (skips.filter((e) => e && typeof e === 'object') as Record<string, unknown>[]) : null;
  } catch (e) {
    log.warn(`[catalog] skip silhouettes/skips.json: ${(e as Error).message}`);
    return null;
  }
}

/** The game's own `build_manifest.id` (JSON) next to Data.p4k, or null. */
export async function readGameBuildManifest(p4kPath: string | null | undefined): Promise<Record<string, unknown> | null> {
  if (!p4kPath) return null;
  try {
    const file = join(dirname(p4kPath), 'build_manifest.id');
    if (!existsSync(file)) return null;
    const text = (await readFile(file, 'utf-8')).replace(/^﻿/, '');
    if (text.length > 262_144) return null;
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    // Unreadable / not JSON: the field is optional, never block the upload.
    return null;
  }
}

/**
 * Drive the full ingest-catalog protocol for one extractor out_dir.
 * Best-effort per op with a hard failure surfaced as { ok:false, error }.
 */
/**
 * Whether the catalog upload sends the extractor's Verse locations (#1194). Off
 * until the switch-over issue #1196 turns it on — see step 9c.
 */
export function uploadLocationsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.SC_UPLOAD_LOCATIONS === '1';
}

export async function uploadCatalog(
  accessToken: CatalogToken,
  outDir: string,
  onProgress: CatalogProgressCb,
  hooks: CatalogHooks = {},
): Promise<CatalogUploadResult> {
  if (!existsSync(outDir)) return { ok: false, error: 'out_dir_missing', errorCode: 'out_dir_missing' };
  const manifestPath = join(outDir, 'manifest.json');
  if (!existsSync(manifestPath)) return { ok: false, error: 'manifest_missing', errorCode: 'manifest_missing' };

  // The fixed order of `phase` values this function emits (below) lives in
  // `../lib/catalog-phases` so the resume banner can turn a stored cursor into
  // the SAME "step N / M" this live bar shows. Additive only: onProgress still
  // receives the original phase/current/total unchanged, just with two extra
  // optional fields attached.
  // Also the "where did it stop" marker a failure reports back to the renderer.
  let livePhase = 'init';
  const progress = (p: CatalogProgress): void => {
    livePhase = p.phase;
    const idx = (CATALOG_PHASE_ORDER as readonly string[]).indexOf(p.phase);
    onProgress(
      idx === -1 ? p : { ...p, phaseIndex: idx + 1, phaseTotal: CATALOG_PHASE_ORDER.length },
    );
  };

  // Resolved per request, not once: a getter re-reads (and, near expiry,
  // refreshes) the token so a multi-hour run never sends a dead JWT.
  const resolveToken = typeof accessToken === 'function' ? accessToken : (): string => accessToken;

  const postOnce = async (op: string, extra: Record<string, unknown>): Promise<Record<string, unknown>> => {
    const token = await resolveToken();
    const url = endpoint();
    const timeoutMs = hooks.requestTimeoutMs ?? CATALOG_REQUEST_TIMEOUT_MS;
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-sc-release-token': RELEASE_TOKEN,
      },
      body: JSON.stringify({ op, ...extra }),
    }, timeoutMs);
    // The deadline also covers the body: a timeout while reading it must reach
    // the retry loop, not turn into an empty "success". Only real JSON errors
    // map to {}.
    const j = (await res.json().catch((e: unknown) => {
      if (isTimeout(e)) throw new FetchTimeoutError(url, timeoutMs);
      return {};
    })) as Record<string, unknown>;
    if (!res.ok) {
      throw new IngestHttpError(
        op,
        res.status,
        String(j.error ?? ''),
        String(j.message ?? ''),
      );
    }
    return j;
  };

  /**
   * Every request goes through here, so one flaky reply can no longer end a
   * multi-hour run. Backs off between attempts and re-checks the pause signal
   * around the wait, so pausing during a retry storm still unwinds promptly
   * instead of sitting out the full backoff.
   */
  let splitOnTimeout = false;
  const post = async (op: string, extra: Record<string, unknown>): Promise<Record<string, unknown>> => {
    let last: unknown;
    // Inside `sendSlice`, a statement timeout on a multi-row batch says the
    // BATCH is too heavy: hand it straight back for the split instead of
    // resending it unchanged up to four times first (field log 2026-11-15:
    // silhouette chunks of 500 timed out 1-3 times each before they landed,
    // and the batch size never shrank because the retry eventually won).
    const splitInstead = splitOnTimeout && Array.isArray(extra['rows']) && extra['rows'].length > 1;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        return await postOnce(op, extra);
      } catch (err) {
        if (isInterrupt(err)) throw err;
        last = err;
        if (splitInstead && err instanceof IngestHttpError && err.isTimeout) throw err;
        if (attempt === MAX_ATTEMPTS || !isTransientFailure(err)) throw err;
        const wait = hooks.backoffMs?.(attempt) ?? BACKOFF_MS[Math.min(attempt - 1, BACKOFF_MS.length - 1)]!;
        log.warn(
          `[catalog] ${op}: ${(err as Error).message} — retry ${attempt}/${MAX_ATTEMPTS - 1} in ${wait}ms`,
        );
        hooks.control?.checkpoint();
        await sleep(wait);
        hooks.control?.checkpoint();
      }
    }
    throw last;
  };

  /**
   * Send one slice, halving it when the database says the BATCH was the
   * problem. Retrying an over-heavy upsert unchanged just times out again, so
   * the split is the only escape; the recursion floors at a single row, where a
   * persisting timeout is a real failure worth surfacing.
   */
  const sendSlice = async (
    phase: string,
    send: (slice: unknown[]) => Promise<unknown>,
    slice: unknown[],
    budget: { size: number },
  ): Promise<void> => {
    // `progress()` only fires AFTER a chunk lands, so it cannot name the phase a
    // failing FIRST chunk belonged to — set the marker where the request is.
    livePhase = phase;
    // Requests are sequential, so one flag scopes "a timeout here gets split"
    // to exactly this slice's requests (see `post`).
    const outer = splitOnTimeout;
    splitOnTimeout = slice.length > 1;
    try {
      await send(slice);
    } catch (err) {
      splitOnTimeout = outer;
      if (isInterrupt(err)) throw err;
      const timedOut = err instanceof IngestHttpError && err.isTimeout;
      if (!timedOut || slice.length <= 1) throw err;
      const half = Math.ceil(slice.length / 2);
      // Shrink the phase's standing batch size too, not just this one slice:
      // if 500 ship rows are too heavy once they are too heavy every time, and
      // without this every remaining chunk would pay another timeout + backoff
      // before splitting again.
      budget.size = Math.max(1, Math.min(budget.size, half));
      log.warn(
        `[catalog] ${phase}: statement timeout on ${slice.length} rows — splitting into ${half} + ${slice.length - half} (batch size now ${budget.size})`,
      );
      await sendSlice(phase, send, slice.slice(0, half), budget);
      await sendSlice(phase, send, slice.slice(half), budget);
      return;
    }
    splitOnTimeout = outer;
  };

  const isPhaseDone = (phase: string): boolean => (hooks.donePhases ?? []).includes(phase);
  const alreadySent = (phase: string): number => hooks.sentFor?.(phase) ?? 0;

  /**
   * Send `rows` for one phase in chunks, resumably.
   *
   * Returns the number of rows the phase *represents* — not the number this
   * particular run pushed over the wire. On a resumed run the difference
   * matters: a skipped phase still contributed its rows to the build, and
   * `hasViableCatalog(counts)` gates finalization on ships/manufacturers being
   * non-zero. Reporting 0 for an already-sent phase would make a resumed run
   * refuse to finalize a build it had actually uploaded in full.
   */
  const sendChunks = async (
    phase: string,
    rows: unknown[],
    chunkSize: number,
    send: (slice: unknown[]) => Promise<unknown>,
    opts: { onFirstChunk?: () => Promise<void>; afterAll?: () => Promise<void> } = {},
  ): Promise<number> => {
    if (isPhaseDone(phase)) {
      progress({ phase, current: rows.length, total: rows.length });
      return rows.length;
    }
    const skip = alreadySent(phase);
    // `clear_*` ops (ports, ingredients) wipe the build's existing rows, so they
    // may only run when this phase starts from scratch. Re-issuing one on a
    // mid-phase resume would delete precisely the rows we already paid to send.
    if (skip === 0 && opts.onFirstChunk) await opts.onFirstChunk();
    let done = Math.min(skip, rows.length);
    if (done > 0) progress({ phase, current: done, total: rows.length });
    // Mutable so a batch the database refused can shrink the rest of the phase
    // (see `sendSlice`); it only ever gets smaller, never larger.
    const budget = { size: chunkSize };
    while (done < rows.length) {
      // Safe boundary: between chunks, never mid-request.
      hooks.control?.checkpoint();
      // Same boundary, same reason: a throttle change lands here, where no
      // request is in flight, so it can never truncate one.
      await hooks.pace?.();
      // Persist the cursor BEFORE the call it guards. A kill mid-flight then
      // replays this one chunk (an idempotent upsert) rather than skipping it.
      hooks.onCursor?.(phase, done);
      const slice = rows.slice(done, done + budget.size);
      await sendSlice(phase, send, slice, budget);
      done += slice.length;
      progress({ phase, current: done, total: rows.length });
    }
    // Before the phase counts as done, so a run killed in between redoes it.
    await opts.afterAll?.();
    hooks.onPhaseDone?.(phase);
    return done;
  };

  // ── per-object incremental upload (ingest-catalog op `carry`) ──────────────
  // One switch for the whole run: an ingest-catalog without the op (400
  // "unknown op") or a project without the migration (`degraded`) turns it off
  // and every later chunk goes out in full, exactly as before.
  let carryEnabled = true;
  const transfer: Record<string, CarryTransfer> = {};
  const tally = (phase: string): CarryTransfer => (transfer[phase] ??= { sent: 0, kept: 0, copied: 0 });
  const isUnknownOp = (err: unknown): boolean =>
    err instanceof IngestHttpError && err.status === 400 && /unknown op/i.test(err.serverMessage);

  /**
   * Asks the server which rows of `slice` it can keep or copy from an earlier
   * build, then sends only the rest through `full` (with their content hash,
   * so the next build can carry them in turn). Idempotent like every op here.
   */
  const sendIncremental = async (
    table: string,
    buildId: string,
    slice: unknown[],
    full: (rows: unknown[]) => Promise<unknown>,
    /** Runs once when this call finds carry unavailable, before the full rows go out. */
    onDegrade?: () => Promise<void>,
  ): Promise<void> => {
    if (!carryEnabled || !isCarryTable(table)) {
      await full(slice);
      tally(table).sent += slice.length;
      return;
    }
    const rows = slice as Record<string, unknown>[];
    const plan = planCarry(table, rows);
    let missing: number[] = plan.carry.map((_, i) => i);
    if (plan.carry.length > 0) {
      let res: Record<string, unknown>;
      try {
        res = await post('carry', { build_id: buildId, table, rows: plan.carry, set: plan.set });
      } catch (err) {
        if (!isUnknownOp(err)) throw err;
        res = { degraded: 'unknown_op' };
      }
      if (res.degraded) {
        carryEnabled = false;
        log.warn(`[catalog] incremental upload unavailable (${String(res.degraded)}) — sending full rows`);
        await onDegrade?.();
        await full(slice);
        tally(table).sent += slice.length;
        return;
      }
      missing = Array.isArray(res.missing) ? (res.missing as unknown[]).filter((n): n is number => typeof n === 'number') : missing;
      tally(table).kept += Number(res.kept ?? 0);
      tally(table).copied += Number(res.copied ?? 0);
    }
    const send = rowsToSend(plan, missing);
    if (send.length > 0) await full(send.map((i) => ({ ...rows[i], content_sha: plan.shas[i] })));
    tally(table).sent += send.length;
  };

  const sendEntity = async (table: string, rows: unknown[], buildId: string): Promise<number> =>
    sendChunks(table, rows, ENTITY_CHUNK[table] ?? CHUNK, (slice) =>
      sendIncremental(table, buildId, slice, (r) => post('upsert', { table, rows: r })),
    );

  try {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf-8')) as Record<string, unknown>;
    const nat: Nat = {
      // Uppercase to match the codex read path (codex.service queries
      // channel='LIVE'); the extractor already emits 'LIVE'/'PTU'/… but this
      // guarantees the promoted build is actually visible.
      channel: String(manifest.channel ?? 'LIVE').toUpperCase(),
      patch_version: String(manifest.patch_version ?? '4.x'),
      // build_number is often empty from the extractor; fall back to a stable
      // label so the (channel,patch,build) natural key stays consistent.
      build_number: String(manifest.build_number ?? '').trim() || 'desktop',
    };

    // 1. build row ----------------------------------------------------------
    // A resumed run reuses the build row the interrupted run already created —
    // re-`init`-ing would orphan the rows we uploaded against the old id and
    // restart the whole catalog from zero.
    progress({ phase: 'init', current: 0, total: 1 });
    let buildId = hooks.buildId ?? '';
    const mode = hooks.mode ?? 'catalog';
    if (mode === 'silhouettes' && !buildId) {
      // Outlines belong to the build the Codex step created — without its id
      // there is nothing to attach them to (and init would mint a stray row).
      return { ok: false, error: 'no_build_id', errorCode: 'no_build_id' };
    }
    if (buildId) {
      log.info(`[catalog] resuming build ${buildId}`);
    } else {
      const gameBuildManifest = await readGameBuildManifest(hooks.p4kPath);
      const initRes = await post('init', {
        build: {
          ...nat,
          ...(gameBuildManifest ? { game_build_manifest: gameBuildManifest } : {}),
          schema_version: manifest.schema_version ?? 1,
          quality_score: manifest.quality_score ?? null,
          tool_version: manifest.tool_version ?? null,
          entity_counts: manifest.entity_counts ?? {},
          manifest,
        },
      });
      buildId = String(initRes.build_id ?? '');
      if (!buildId) return { ok: false, error: 'no_build_id', errorCode: 'no_build_id' };
      hooks.onBuildId?.(buildId);
    }
    progress({ phase: 'init', current: 1, total: 1 });
    const tag = makeTagger(buildId, nat);

    const strings: StringRow[] = [];
    const ports: PortRow[] = [];
    const counts: Record<string, number> = {};

    // Silhouettes (ships + weapons/components/armor tile art) and the
    // Verse-hub constellation are their OWN run step since the uploader works
    // in vertical slices (Codex → Silhouetten → 3D-Modelle): the codex build
    // goes live first, and its outlines follow once they are built. They go to
    // the SAME build row, so the catalog run never sends them
    // (`mode: 'silhouettes'` is the only path that does).
    // Read once, used by the outlines and by the constellation below.
    let silhouetteList: Promise<Record<string, unknown>[]> | null = null;
    const silhouetteRows = (): Promise<Record<string, unknown>[]> =>
      (silhouetteList ??= readJsonDir(outDir, join('silhouettes', 'rows')));
    const sendSilhouettes = async (): Promise<void> => {
      // 10b. silhouettes (ships + weapons/components/armor tile art) ----------
      // Incremental like the entity tables: unchanged outlines are kept or
      // copied server-side, and once every chunk is through, `prune` drops the
      // build's rows this run no longer has. `clear_silhouettes` (wipe before
      // the first chunk, never on a mid-phase resume — `onFirstChunk` only
      // fires when `skip === 0`) is only the path for a server without
      // `carry`: wiping first would throw away the rows a re-upload keeps.
      // Missing directory (an out_dir from before this phase existed, or a run
      // where the silhouette build step did not execute) just sends nothing —
      // never invents rows for entities without geometry.
      {
        const list = await silhouetteRows();
        const rows = mapSilhouettes(list, tag);
        const keys = rows.map((r) => [r.kind, r.class_name]).filter((k) => k.every((v) => typeof v === 'string' && v));
        // The clear skipped for carry is owed once carry turns out to be
        // unavailable on the phase's first chunk — before any full row lands.
        let clearOwed = false;
        counts.silhouettes = await sendChunks(
          'codex_silhouettes',
          rows,
          ENTITY_CHUNK['codex_silhouettes'] ?? CHUNK,
          (slice) =>
            sendIncremental(
              'codex_silhouettes',
              buildId,
              slice,
              (r) => post('silhouettes', { build_id: buildId, rows: r }),
              async () => {
                if (!clearOwed) return;
                clearOwed = false;
                await post('clear_silhouettes', { build_id: buildId });
              },
            ),
          {
            onFirstChunk: async () => {
              if (!carryEnabled) await post('clear_silhouettes', { build_id: buildId });
              else clearOwed = true;
            },
            afterAll: async () => {
              if (!carryEnabled || keys.length === 0) return;
              const res = await post('prune', { build_id: buildId, table: 'codex_silhouettes', keys });
              if (res.degraded) log.warn(`[catalog] silhouettes prune unavailable (${String(res.degraded)})`);
              else log.info(`[catalog] silhouettes pruned: ${Number(res.deleted ?? 0)} stale row(s)`);
            },
          },
        );
      }

      // 10b2. why a hull has no silhouette (#842) --------------------------------
      // One call replaces the build's list, so a hull outlined in this run loses
      // its old reason. Optional like the constellation: a server without the
      // op or the table must not fail the step.
      {
        const skips = await readSilhouetteSkips(outDir);
        if (skips) {
          try {
            const res = await post('silhouette_skips', { build_id: buildId, rows: skips });
            if (res.degraded) log.warn(`[catalog] silhouette skip reasons unavailable (${String(res.degraded)})`);
            else log.info(`[catalog] silhouette skip reasons stored: ${Number(res.stored ?? 0)}`);
          } catch (e) {
            if (isInterrupt(e)) throw e;
            log.warn(`[catalog] silhouette skip reasons not sent: ${(e as Error).message}`);
          }
        }
      }

      // 10c. Verse-hub constellation -------------------------------------------
      // Every ship silhouette carries its precomputed 7 stars; one request hands
      // them all over and the server keeps the patch's newest vehicle. Optional:
      // a server without the op (or without verse_constellations) must not fail
      // the catalog run, so a failure here is only a warning.
      {
        const list = await silhouetteRows();
        const candidates = mapConstellationCandidates(list);
        if (candidates.length > 0) {
          try {
            const res = await post('constellation', { build_id: buildId, candidates });
            log.info(`[catalog] constellation from ${candidates.length} hull(s): ${JSON.stringify(res)}`);
          } catch (e) {
            if (isInterrupt(e)) throw e;
            log.warn(`[catalog] constellation skipped: ${(e as Error).message}`);
          }
        }
      }
    };

    if (mode === 'silhouettes') {
      await sendSilhouettes();
      log.info(`[catalog] silhouettes sent for build ${buildId}: ${counts.silhouettes ?? 0}`);
      return { ok: true, buildId, counts, transfer };
    }

    // 2. full localization tables ------------------------------------------
    // First, then ships → components → weapons → items: the same left-to-right
    // order as the category bars (Texte · Schiffe · Komponenten · Waffen ·
    // Gegenstände), so the upload fills them in reading order too. Independent
    // of every later phase (own table, own rows), so moving it up is free.
    {
      const dir = join(outDir, 'localization');
      const localeRows: { build_id: string; lang: string; key: string; value: string }[] = [];
      // The last row of each language -> what the server needs to check it is complete.
      const langEnds = new Map<unknown, { lang: string; rows: number }>();
      if (existsSync(dir)) {
        for (const f of (await readdir(dir)).filter((n) => n.endsWith('.json'))) {
          const lang = f.replace(/\.json$/, '');
          const table = JSON.parse(await readFile(join(dir, f), 'utf-8')) as Record<string, unknown>;
          const from = localeRows.length;
          for (const [key, value] of Object.entries(table)) {
            if (value == null) continue;
            localeRows.push({ build_id: buildId, lang, key, value: String(value) });
          }
          if (localeRows.length > from) langEnds.set(localeRows.at(-1), { lang, rows: localeRows.length - from });
        }
      }
      // A finished language moves out of the database at once instead of waiting for
      // finalize. Only an optimization: whatever is not moved is published after
      // finalize, so a refusal or failure never stops the upload.
      // An older ingest-catalog (unknown op) or a second failure turns it off for this run.
      let stageEnabled = true;
      let stageFailures = 0;
      const stageFinished = async (slice: unknown[]): Promise<void> => {
        for (const row of slice) {
          const end = langEnds.get(row);
          if (!end || !stageEnabled) continue;
          try {
            const res = await post('locale_stage', { build_id: buildId, ...end });
            if (res.staged !== true) log.info(`[catalog] ${end.lang} strings stay staged: ${String(res.reason)}`);
          } catch (err) {
            if (isInterrupt(err)) throw err;
            stageEnabled = !isUnknownOp(err) && ++stageFailures < 2;
            log.warn(
              `[catalog] ${end.lang} strings stay staged${stageEnabled ? '' : ', moving languages is off for this run'}: ${(err as Error).message}`,
            );
          }
        }
      };
      counts.locale_strings = await sendChunks(
        'codex_locale_strings',
        localeRows,
        LOCALE_CHUNK,
        async (slice) => {
          await post('locale_strings', { rows: slice });
          await stageFinished(slice);
        },
      );
    }

    // 3. manufacturers (always full) ---------------------------------------
    {
      const list = await readJsonDir(outDir, 'manufacturers');
      for (const m of list) {
        collectStrings(strings, buildId, nat, m.className as string, 'manufacturer', [
          { field: 'name', loc: m.name },
          { field: 'description', loc: m.description },
        ]);
      }
      counts.manufacturers = await sendEntity('codex_manufacturers', mapManufacturers(list, tag), buildId);
    }

    // 4. ships (always full) -----------------------------------------------
    {
      const list = await readJsonDir(outDir, 'ships');
      for (const s of list) {
        collectStrings(strings, buildId, nat, s.className as string, 'ship', [
          { field: 'name', loc: s.name },
          { field: 'description', loc: s.description },
          { field: 'vehicleName', loc: (s as { vehicleName?: unknown }).vehicleName },
        ]);
        collectPorts(ports, buildId, nat, s.className as string, 'ship', (s as { itemPorts?: unknown }).itemPorts);
      }
      counts.ships = await sendEntity('codex_ships', mapShips(list, tag), buildId);
    }

    // 5. components --------------------------------------------------------
    // Their strings/ports are held back and appended after the weapons' below:
    // the entity-strings and item-ports phases resume by row offset, so those
    // arrays must keep the ship → weapon → component order older app versions
    // wrote their cursors against, even though components now upload first.
    const componentStrings: StringRow[] = [];
    const componentPorts: PortRow[] = [];
    {
      const list = await readJsonDir(outDir, 'components');
      for (const c of list) {
        collectStrings(componentStrings, buildId, nat, c.className as string, 'component', [
          { field: 'name', loc: c.name },
          { field: 'description', loc: c.description },
        ]);
        collectPorts(componentPorts, buildId, nat, c.className as string, 'component', (c as { itemPorts?: unknown }).itemPorts);
      }
      counts.components = await sendEntity('codex_components', mapComponents(list, tag), buildId);
    }

    // 6. weapons -----------------------------------------------------------
    {
      const list = await readJsonDir(outDir, 'weapons');
      for (const w of list) {
        collectStrings(strings, buildId, nat, w.className as string, 'weapon', [
          { field: 'name', loc: w.name },
          { field: 'description', loc: w.description },
        ]);
        collectPorts(ports, buildId, nat, w.className as string, 'weapon', (w as { itemPorts?: unknown }).itemPorts);
      }
      counts.weapons = await sendEntity('codex_weapons', mapWeapons(list, tag), buildId);
    }
    for (const row of componentStrings) strings.push(row);
    for (const row of componentPorts) ports.push(row);

    // 7. ammunition (same "Waffen" bar as the guns) -------------------------
    {
      const list = await readJsonDir(outDir, 'ammunition');
      counts.ammunition = await sendEntity('codex_ammunition', mapAmmunition(list, tag), buildId);
    }

    // 8. items -------------------------------------------------------------
    {
      const list = await readJsonDir(outDir, 'items');
      for (const it of list) {
        collectStrings(strings, buildId, nat, it.className as string, 'item', [
          { field: 'name', loc: it.name },
          { field: 'description', loc: it.description },
        ]);
      }
      counts.items = await sendEntity('codex_items', mapItems(list, tag), buildId);
    }

    // 9. blueprints + ingredients -----------------------------------------
    {
      const list = await readJsonDir(outDir, 'blueprints');
      for (const bp of list) {
        collectStrings(strings, buildId, nat, bp.className as string, 'blueprint', [
          { field: 'name', loc: bp.name },
          { field: 'description', loc: bp.description },
        ]);
      }
      counts.blueprints = await sendEntity('codex_blueprints', mapBlueprints(list, tag), buildId);

      const ingredientRows = collectIngredients(buildId, nat, list);
      counts.blueprint_ingredients = await sendChunks(
        'codex_blueprint_ingredients',
        ingredientRows,
        CHUNK,
        (slice) => post('ingredients', { build_id: buildId, rows: slice }),
        { onFirstChunk: () => post('clear_ingredients', { build_id: buildId }).then(() => undefined) },
      );
    }

    // 9b. missions (contracts, sc_extract/missions.py) ----------------------
    // Not part of carry: ~2 000 small rows, re-sent per build and upserted on
    // (build_id, class_name), so a resumed run is idempotent.
    {
      const list = await readJsonDir(outDir, 'missions');
      counts.missions = await sendChunks('codex_missions', list, CHUNK, (slice) =>
        post('missions', { build_id: buildId, rows: slice }),
      );
    }

    // 9c. Verse locations (sc_extract/starmap.py) ---------------------------
    // One row per visible starmap place. The build's rows are replaced: the
    // first chunk of a fresh phase clears them, every chunk upserts on
    // (build_id, id). An empty list (step skipped or failed in the extractor)
    // clears nothing, so the finalize copies the predecessor's rows instead.
    // Held back until the switch-over (#1196): replacing the catalog's rows
    // changes the place ids the desktop app resolves saved places by, and the
    // microTech moon positions still need their real-data check (#1195). Until
    // then the extractor writes locations/ but the upload keeps the
    // predecessor's rows; SC_UPLOAD_LOCATIONS=1 sends them for a test build.
    {
      const list = uploadLocationsEnabled() ? await readJsonDir(outDir, 'locations') : [];
      counts.locations = await sendChunks('codex_locations', list, CHUNK, (slice) =>
        post('locations', { build_id: buildId, rows: slice }),
        {
          onFirstChunk: list.length > 0
            ? () => post('clear_locations', { build_id: buildId }).then(() => undefined)
            : undefined,
        },
      );
    }

    // 10. entity strings (deduped) + ports ----------------------------------
    {
      const deduped = dedupeStrings(strings);
      counts.entity_strings = await sendChunks('codex_entity_strings', deduped, CHUNK, (slice) =>
        sendIncremental('codex_entity_strings', buildId, slice, (r) => post('strings', { rows: r })),
      );
    }
    {
      counts.item_ports = await sendChunks(
        'codex_item_ports',
        ports,
        CHUNK,
        (slice) => post('ports', { build_id: buildId, rows: slice }),
        { onFirstChunk: () => post('clear_ports', { build_id: buildId }).then(() => undefined) },
      );
    }

    // 11. preview images ----------------------------------------------------
    {
      const dir = join(outDir, 'previews');
      if (existsSync(dir)) {
        const files = (await readdir(dir)).filter((f) => f.endsWith('.webp'));
        // One image per request (they are large), a few requests at once: one
        // after the other spent ~0.5 s per image waiting on the round trip. The
        // cursor counts images, so a resume repeats at most one such group
        // (an upsert to the same path).
        counts.previews = await sendChunks('codex_previews', files, PREVIEWS_AT_ONCE, async (slice) => {
          await Promise.all(slice.map(async (f) => {
            const name = String(f);
            const bytes = await readFile(join(dir, name));
            await post('preview', {
              build_number: nat.build_number,
              name,
              content_base64: bytes.toString('base64'),
            });
          }));
        });
      }
    }

    // 11b. keybindings (default action profile) ------------------------------
    {
      const file = join(outDir, 'keybinds', 'keybinds.json');
      if (existsSync(file)) {
        let data: KeybindData = {};
        try {
          data = JSON.parse(await readFile(file, 'utf-8')) as KeybindData;
        } catch (e) {
          log.warn(`[catalog] skip keybinds: ${(e as Error).message}`);
        }
        const rows = mapKeybinds(data, buildId, nat);
        counts.keybinds = await sendChunks('codex_keybinds', rows, CHUNK, (slice) =>
          post('keybinds', { rows: slice }),
        );
      }
    }

    // 12. finalize (flip is_current) ---------------------------------------
    // Hardening: never promote an empty/partial build to live. If the extract
    // yielded no ships AND no manufacturers, the out_dir was corrupt or its
    // layout changed — leave the build row written but is_current untouched so
    // the codex keeps showing the last good build.
    if ((manifest as { stub?: unknown }).stub === true) {
      log.warn(`[catalog] not finalizing build ${buildId}: the extract ran in scaffold-stub mode (synthetic data)`);
      return { ok: false, buildId, counts, error: 'stub_extract', errorCode: 'empty_catalog' };
    }
    if (!hasViableCatalog(counts)) {
      log.warn(`[catalog] not finalizing empty/partial build ${buildId} (counts: ${JSON.stringify(counts)})`);
      return { ok: false, buildId, counts, error: 'empty_catalog', errorCode: 'empty_catalog' };
    }
    hooks.control?.checkpoint();
    progress({ phase: 'finalize', current: 0, total: 1 });
    await post('finalize', { build_id: buildId, entity_counts: { ...(manifest.entity_counts as object), seeded: counts } });
    progress({ phase: 'finalize', current: 1, total: 1 });

    log.info(`[catalog] promoted build ${buildId} (${nat.channel} ${nat.patch_version} ${nat.build_number})`);
    log.info(`[catalog] transfer ${JSON.stringify(transfer)}`);
    return { ok: true, buildId, counts, transfer };
  } catch (err) {
    // A pause/cancel is control flow, not a failure: let it unwind to the
    // caller, which persists the cursor and reports `paused` rather than
    // burying it as an "upload error" the operator would try to retry.
    if (isInterrupt(err)) throw err;
    const error = err instanceof Error ? err.message : String(err);
    log.error(`[catalog] promotion failed in phase '${livePhase}': ${error}`);
    return { ok: false, error, errorCode: classifyCatalogError(err), errorPhase: livePhase, ...refusalOf(err) };
  }
}
