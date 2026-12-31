/**
 * Main-process glue for run / phase timing (pure contract: lib/run-metrics.ts).
 *
 * The IPC handlers in main/index.ts open a phase timer when a step starts and
 * finish it with the step's outcome; this module adds the game build the run is
 * for and the performance/machine profile, accumulates the steps into the
 * surrounding run, and sends everything through the signed usage wire.
 *
 * Best-effort throughout: a timing report must never throw into a pipeline
 * step, and nothing here changes what a step does.
 */

import log from 'electron-log';
import {
  Stopwatch,
  buildPhaseMetric,
  buildRunMetric,
  contextProps,
  type Counts,
  type MetricOutcome,
  type RunEnv,
  type RunIdentity,
  type RunKind,
  type UploaderPhase,
} from '../lib/run-metrics.js';
import { powerProps, type PowerMeter } from '../lib/power-meter.js';
import {
  ItemStats,
  LogGroups,
  buildFindingMetric,
  findingsOf,
  remember,
  type ItemEvent,
  type StepReport,
} from '../lib/run-insights.js';
import type { DiagnosticEvent } from '../lib/job-diagnostics.js';
import { loadHistory, saveHistory } from './run-history.js';
import { reportUsage } from './telemetry-reporter.js';
import * as resources from './resources.js';
import * as uploadJob from './upload-session.js';

interface RunState {
  watch: Stopwatch;
  /** Upload job this run belongs to (null for an extraction). */
  jobId: string | null;
  resumed: boolean;
  phases: Partial<Record<UploaderPhase, number>>;
  counts: Record<string, number>;
  /** Active ms per preset, so a switch near the end does not relabel the whole run. */
  presets: Map<string, number>;
}

const runs: Record<RunKind, RunState | null> = { extract: null, upload: null };
const openPhases = new Set<PhaseTimer>();
let lastIdentity: RunIdentity = { gameChannel: null, patchVersion: null, buildNumber: null };

/** Steps a governed sidecar works on; the others mostly wait for the network. */
const SIDECAR_PHASES: ReadonlySet<UploaderPhase> = new Set(['extract', 'silhouette_build', 'skin_build']);
/** Hard stop per app start, on top of the cap per step: a loop of failing steps must not flood PostHog. */
const MAX_FINDINGS_PER_SESSION = 150;
let findingsSent = 0;

/** Steps that belong to the extraction run; everything else is the upload run. */
const EXTRACT_PHASES: ReadonlySet<UploaderPhase> = new Set(['install', 'extract']);

function runKindOf(phase: UploaderPhase): RunKind {
  return EXTRACT_PHASES.has(phase) ? 'extract' : 'upload';
}

/** Remember which game build the current work is for (extraction start, upload begin). */
export function setIdentity(id: Partial<RunIdentity>): void {
  lastIdentity = {
    gameChannel: id.gameChannel ?? lastIdentity.gameChannel,
    patchVersion: id.patchVersion ?? lastIdentity.patchVersion,
    buildNumber: id.buildNumber ?? lastIdentity.buildNumber,
  };
}

function identityFor(kind: RunKind): RunIdentity {
  if (kind === 'upload') {
    try {
      const nat = uploadJob.get()?.nat;
      if (nat) return { gameChannel: nat.channel, patchVersion: nat.patchVersion, buildNumber: nat.buildNumber };
    } catch {
      /* no job file — fall back to the last known identity */
    }
  }
  return lastIdentity;
}

function env(): RunEnv {
  try {
    return resources.metricsSnapshot();
  } catch {
    return {
      preset: null,
      cpuPct: null,
      ramBudgetMb: null,
      gpuPct: null,
      cores: null,
      totalRamMb: null,
      disk: null,
      autoRun: false,
    };
  }
}

/** Open a run. A second start for the same upload job keeps the running one. */
export function startRun(kind: RunKind, opts: { jobId?: string | null; resumed?: boolean } = {}): void {
  const current = runs[kind];
  if (current && kind === 'upload' && current.jobId && current.jobId === (opts.jobId ?? null)) return;
  runs[kind] = {
    watch: new Stopwatch(),
    jobId: opts.jobId ?? null,
    resumed: opts.resumed === true,
    phases: {},
    counts: {},
    presets: new Map(),
  };
}

/** Close a run and send its summary. No-op when none is open. */
export function endRun(kind: RunKind, outcome: MetricOutcome, counts?: Counts): void {
  const run = runs[kind];
  if (!run) return;
  runs[kind] = null;
  const preset = [...run.presets.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  try {
    const metric = buildRunMetric(
      {
        kind,
        outcome,
        durationMs: run.watch.activeMs(),
        pausedMs: run.watch.pausedMs(),
        resumed: run.resumed,
        phases: run.phases,
        counts: { ...run.counts, ...(counts ?? {}) },
      },
      identityFor(kind),
      { ...env(), ...(preset ? { preset } : {}) },
    );
    void reportUsage([metric]);
  } catch (err) {
    log.debug(`[run-metrics] run report failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The operator paused the upload: stop every clock of the upload run. */
export function pauseUpload(): void {
  runs.upload?.watch.pause();
  for (const p of openPhases) if (runKindOf(p.phase) === 'upload') p.watch.pause();
}

export function resumeUpload(): void {
  runs.upload?.watch.resume();
  for (const p of openPhases) if (runKindOf(p.phase) === 'upload') p.watch.resume();
}

export class PhaseTimer {
  readonly watch = new Stopwatch();
  /** New results the step wrote — set by the caller when the step can tell. */
  fresh: number | undefined;
  private done = false;
  private readonly items = new ItemStats();
  private readonly logs = new LogGroups();
  private readonly meter: PowerMeter | null;

  constructor(readonly phase: UploaderPhase) {
    this.meter = SIDECAR_PHASES.has(phase) ? resources.startMeter() : null;
  }

  /** Every event of the step's sidecar: built objects, warnings, and the part it is in. */
  observe(ev: ItemEvent & DiagnosticEvent & { phase?: string; stage?: string }): void {
    this.items.add(ev);
    this.logs.add(ev);
    if (ev.type === 'phase' && typeof ev.phase === 'string') this.mark(ev.phase);
    else if (ev.type === 'progress' && typeof ev.stage === 'string') this.mark(ev.stage);
  }

  /** Sub-step the step just entered (sidecar phase, catalogue table). */
  mark(name: string | null | undefined): void {
    this.watch.mark(name);
  }

  finish(outcome: MetricOutcome, counts?: Counts, errorCode?: string | null): void {
    if (this.done) return;
    this.done = true;
    openPhases.delete(this);
    try {
      const kind = runKindOf(this.phase);
      const active = this.watch.activeMs();
      const run = runs[kind];
      const power = this.meter && resources.stopMeter(this.meter);
      const machine = env();
      if (run) {
        const preset = power?.preset ?? machine.preset ?? 'custom';
        run.presets.set(preset, (run.presets.get(preset) ?? 0) + active);
        run.phases[this.phase] = (run.phases[this.phase] ?? 0) + active;
        // Item counts roll up into the run summary as `<phase>_items`.
        const items = counts?.items;
        if (typeof items === 'number' && Number.isFinite(items)) {
          const key = `${this.phase}_items`;
          run.counts[key] = (run.counts[key] ?? 0) + items;
        }
      }
      const metric = buildPhaseMetric(
        {
          phase: this.phase,
          outcome,
          durationMs: active,
          pausedMs: this.watch.pausedMs(),
          counts,
          subphases: this.watch.subphases(),
          errorCode,
          measured: { ...this.items.counts(), ...this.logs.counts(), ...powerProps(power) },
        },
        identityFor(kind),
        machine,
      );
      const report: StepReport = {
        phase: this.phase,
        ok: outcome === 'ok',
        durationMs: active,
        items: this.items,
        logs: this.logs,
        power,
        ...(this.fresh === undefined ? {} : { fresh: this.fresh }),
      };
      const history = loadHistory();
      const context = { ...contextProps(identityFor(kind), machine), ...powerProps(power) };
      const findings = findingsOf(report, history)
        .slice(0, Math.max(0, MAX_FINDINGS_PER_SESSION - findingsSent))
        .map((f) => buildFindingMetric(this.phase, f, context));
      findingsSent += findings.length;
      saveHistory(remember(report, history, Date.now()));
      for (const f of findings) log.info(`[run-insights] ${JSON.stringify(f.detail)}`);
      void reportUsage([metric, ...findings]);
    } catch (err) {
      log.debug(`[run-metrics] phase report failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/**
 * Start timing a step. An upload step without an open upload run (the app was
 * restarted mid-run and the operator continued) opens one marked `resumed`.
 */
export function startPhase(phase: UploaderPhase): PhaseTimer {
  if (runKindOf(phase) === 'upload' && !runs.upload) {
    let jobId: string | null = null;
    try {
      jobId = uploadJob.get()?.jobId ?? null;
    } catch {
      /* no job */
    }
    startRun('upload', { jobId, resumed: true });
  }
  const timer = new PhaseTimer(phase);
  openPhases.add(timer);
  return timer;
}
