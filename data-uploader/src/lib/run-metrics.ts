/**
 * Run and phase timing for the Data Uploader — the "how long does which step
 * take, per patch" view in PostHog.
 *
 * Until this module a successful run left no trace at all: telemetry only knew
 * crashes, extraction aborts and job logs with warnings. Now every finished
 * step sends one `uploader_phase` metric and every finished run one
 * `uploader_run`, over the existing signed `usage` wire (ingest-telemetry maps
 * them to `desktop:uploader_phase` / `desktop:uploader_run`).
 *
 * WHAT IS SENT — numbers and fixed vocabulary only: the step, its duration,
 * counts, the game channel / patch / build, the performance preset and a coarse
 * machine profile (logical cores, RAM in GB, disk kind, GPU on/off). Never a
 * path or anything the operator typed. Same opt-out as crash telemetry. What
 * stood out in a step goes out separately (`run-insights.ts`).
 *
 * Pure (clock injected) so the contract is unit-testable without Electron.
 */

import type { UsageInput } from './telemetry.js';

/** One step of the pipeline, in the order a full run meets them. */
export type UploaderPhase =
  /** Finding the game install (launcher files, manual folder). */
  | 'install'
  /** The P4K extraction — the metadata. */
  | 'extract'
  /** The bundle POST (ingest-bundle). */
  | 'bundle'
  /** Publishing the Codex catalogue (ingest-catalog). */
  | 'catalog'
  /** Building the outlines locally. */
  | 'silhouette_build'
  /** Sending the outlines. */
  | 'silhouette_upload'
  /** Downloading / checking the 3D converter. */
  | 'skin_tools'
  /** Building the 3D models locally. */
  | 'skin_build'
  /** Sending the 3D models. */
  | 'skin_upload';

export type RunKind = 'extract' | 'upload';

/** How a step or run ended. `paused`/`cancelled` are operator decisions, not failures. */
export type MetricOutcome = 'ok' | 'error' | 'paused' | 'cancelled' | 'skipped';

export const PHASE_METRIC = 'uploader_phase';
export const RUN_METRIC = 'uploader_run';

/** Which build of the game the run is for — the dashboard's "per patch" axis. */
export interface RunIdentity {
  gameChannel: string | null;
  patchVersion: string | null;
  buildNumber: string | null;
}

/** Performance setting and coarse machine profile at the time of the report. */
export interface RunEnv {
  /** 'gaming' | 'balanced' | 'full', or null for a custom mix. */
  preset: string | null;
  cpuPct: number | null;
  ramBudgetMb: number | null;
  gpuPct: number | null;
  cores: number | null;
  totalRamMb: number | null;
  /** 'nvme' | 'ssd' | 'hdd' | 'unknown' — the drive the Data.p4k lives on. */
  disk: string | null;
  /** True while a run the uploader started itself (auto-run) holds its own preset. */
  autoRun: boolean;
}

/** Numbers a step may add (items handled, bytes, cache hits …). Scalars only. */
export type Counts = Record<string, number | boolean | string | null | undefined>;

const COUNT_KEY = /^[a-z][a-z0-9_]{0,39}$/;
const MAX_COUNTS = 24;
const MAX_TEXT = 40;

/** Keep only well-formed keys with scalar values; strings are cut short (they are vocabulary, never free text). */
export function cleanCounts(counts: Counts | null | undefined): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  if (!counts) return out;
  let n = 0;
  for (const [k, v] of Object.entries(counts)) {
    if (n >= MAX_COUNTS) break;
    if (!COUNT_KEY.test(k)) continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue;
      out[k] = Math.round(v * 1000) / 1000;
    } else if (typeof v === 'boolean') {
      out[k] = v;
    } else if (typeof v === 'string' && v.length > 0) {
      out[k] = v.slice(0, MAX_TEXT);
    } else {
      continue;
    }
    n++;
  }
  return out;
}

function ms(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function envProps(env: RunEnv): Record<string, unknown> {
  return {
    perf_preset: env.preset ?? 'custom',
    cpu_pct: env.cpuPct,
    ram_budget_mb: env.ramBudgetMb,
    gpu_pct: env.gpuPct,
    gpu: typeof env.gpuPct === 'number' ? env.gpuPct > 0 : null,
    cores: env.cores,
    ram_gb: typeof env.totalRamMb === 'number' ? Math.round(env.totalRamMb / 1024) : null,
    disk: env.disk,
    auto_run: env.autoRun,
  };
}

function idProps(id: RunIdentity): Record<string, unknown> {
  return {
    game_channel: id.gameChannel,
    patch_version: id.patchVersion,
    build_number: id.buildNumber,
  };
}

/** Sum of a count map (entity counts, catalogue rows) — null when there is none. */
export function sumCounts(map: Record<string, number> | null | undefined): number | null {
  if (!map) return null;
  let total = 0;
  let any = false;
  for (const v of Object.values(map)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      total += v;
      any = true;
    }
  }
  return any ? total : null;
}

export interface PhaseReport {
  phase: UploaderPhase;
  outcome: MetricOutcome;
  durationMs: number;
  /** Time spent paused inside the step, already left out of `durationMs`. */
  pausedMs?: number;
  counts?: Counts;
  /** Time per sub-step the step reported (sidecar phases, catalogue tables). */
  subphases?: Record<string, number> | null;
  /** Error code / short class only — never a message with paths. */
  errorCode?: string | null;
  /** Columns measured over the whole step (`run-insights.ts`, `power-meter.ts`); they win over `env`, which is the state at the end. */
  measured?: Record<string, number | string | null>;
}

/** Identity, preset and machine columns every uploader event shares. */
export function contextProps(id: RunIdentity, env: RunEnv): Record<string, unknown> {
  return { ...idProps(id), ...envProps(env) };
}

export function buildPhaseMetric(r: PhaseReport, id: RunIdentity, env: RunEnv): UsageInput {
  const detail: Record<string, unknown> = {
    phase: r.phase,
    outcome: r.outcome,
    duration_ms: ms(r.durationMs),
    paused_ms: r.pausedMs ? ms(r.pausedMs) : 0,
    ...idProps(id),
    ...envProps(env),
    ...cleanCounts(r.counts),
    ...(r.measured ?? {}),
  };
  if (r.errorCode) detail.error_code = String(r.errorCode).slice(0, MAX_TEXT);
  const subs = topSubphases(r.subphases);
  if (subs) detail.subphases = subs;
  return { metric: PHASE_METRIC, value: ms(r.durationMs), detail };
}

export interface RunReport {
  kind: RunKind;
  outcome: MetricOutcome;
  durationMs: number;
  pausedMs?: number;
  /** True when this process picked the run up after a restart (the duration covers this process only). */
  resumed?: boolean;
  /** Steps that ran, with their active ms. */
  phases?: Partial<Record<UploaderPhase, number>>;
  counts?: Counts;
}

export function buildRunMetric(r: RunReport, id: RunIdentity, env: RunEnv): UsageInput {
  const detail: Record<string, unknown> = {
    kind: r.kind,
    outcome: r.outcome,
    duration_ms: ms(r.durationMs),
    paused_ms: r.pausedMs ? ms(r.pausedMs) : 0,
    resumed: r.resumed === true,
    ...idProps(id),
    ...envProps(env),
    ...cleanCounts(r.counts),
  };
  // One flat column per step, so a PostHog insight can chart "catalog ms per build" directly.
  for (const [phase, value] of Object.entries(r.phases ?? {})) {
    if (typeof value === 'number') detail[`${phase}_ms`] = ms(value);
  }
  detail.phase_count = Object.keys(r.phases ?? {}).length;
  return { metric: RUN_METRIC, value: ms(r.durationMs), detail };
}

const MAX_SUBPHASES = 30;
const SUBPHASE_KEY = /^[A-Za-z0-9_.:-]{1,48}$/;

/** The longest sub-steps, rounded — keeps the detail well below the server's 4 KB cap. */
export function topSubphases(subs: Record<string, number> | null | undefined): Record<string, number> | null {
  if (!subs) return null;
  const rows = Object.entries(subs)
    .filter(([k, v]) => SUBPHASE_KEY.test(k) && typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_SUBPHASES);
  if (rows.length === 0) return null;
  return Object.fromEntries(rows.map(([k, v]) => [k, ms(v)]));
}

/** Map a step result onto an outcome. `signal` is the upload job's pause/cancel state. */
export function outcomeOf(
  final: { ok: boolean; error?: string | null },
  signal?: string | null,
): MetricOutcome {
  if (final.ok) return 'ok';
  const e = final.error ?? '';
  if (e === 'paused' || signal === 'paused') return 'paused';
  if (e === 'cancelled' || signal === 'cancelled') return 'cancelled';
  return 'error';
}

/**
 * Wall-clock stopwatch with pause support and a sub-step breakdown.
 * `mark(name)` closes the running sub-step and opens the next one.
 */
export class Stopwatch {
  private readonly started: number;
  private pausedTotal = 0;
  private pausedAt: number | null = null;
  private sub: { name: string; at: number } | null = null;
  private readonly subs: Record<string, number> = {};

  constructor(private readonly now: () => number = Date.now) {
    this.started = now();
  }

  pause(): void {
    if (this.pausedAt === null) this.pausedAt = this.now();
  }

  resume(): void {
    if (this.pausedAt === null) return;
    const gap = this.now() - this.pausedAt;
    this.pausedTotal += gap;
    // A pause inside a sub-step is not that sub-step's work.
    if (this.sub) this.sub.at += gap;
    this.pausedAt = null;
  }

  /** Open sub-step `name` (no-op when it is already the running one). */
  mark(name: string | null | undefined): void {
    if (!name || this.sub?.name === name) return;
    this.closeSub();
    this.sub = { name, at: this.now() };
  }

  pausedMs(): number {
    const open = this.pausedAt === null ? 0 : this.now() - this.pausedAt;
    return this.pausedTotal + open;
  }

  /** Active time: wall time minus pauses. */
  activeMs(): number {
    return Math.max(0, this.now() - this.started - this.pausedMs());
  }

  subphases(): Record<string, number> {
    this.closeSub();
    return { ...this.subs };
  }

  private closeSub(): void {
    if (!this.sub) return;
    const end = this.pausedAt ?? this.now();
    this.subs[this.sub.name] = (this.subs[this.sub.name] ?? 0) + Math.max(0, end - this.sub.at);
    this.sub = { name: this.sub.name, at: end };
    // Re-anchored: a later close adds only time after this point.
  }
}
