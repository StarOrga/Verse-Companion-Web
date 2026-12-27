/**
 * What the outline step, the hull step and the end of a run need from the
 * outside. The steps themselves (`silhouette-step`, `hull-step`, `upload-parts`)
 * only see these interfaces, so a whole run can be played through in a test:
 * the renderer hands in the preload bridge and its screen, a test hands in fakes.
 */

import type { ContinuationPlan } from './auto-run.js';
import type { DonePart, DonePartKey } from './done-parts.js';
import { t, tOr } from './i18n.js';
import { createLogBudget } from './log-budget.js';
import type { LimitedPart } from './retry-limit.js';
import type { SilhouetteBuildNumbers } from './silhouette-report.js';
import type { SilhouetteBuildRequest } from './silhouette-bridge-args.js';
import type { SkinUploadOutcome, SkinUploadTallyInput } from './skin-upload-summary.js';
import type { LedgerKey } from './subtheme-ledger.js';
import type { SubthemeKey, SubthemePlan } from './subthemes.js';

export type PipelineStep = 'codex' | 'silhouettes' | 'models';
export type StageKey = 'extract' | 'bundle' | 'entries' | 'silBuild' | 'silUpload' | 'skinsBuild' | 'skinsUpload';
export type StageState = 'pending' | 'active' | 'done' | 'warn' | 'paused' | 'failed' | 'skipped';

/** The extract a run works on. */
export interface StepExtract {
  channel: string;
  patch_version: string;
  build_number: string;
  output_dir: string;
  tool_version: string;
}

/** One line of a sidecar or of the upload, as main streams it. */
export interface StepEvent {
  type: string;
  phase?: string;
  pct?: number;
  stage?: string;
  current?: number;
  total?: number;
  detail?: string;
  level?: string;
  message?: string;
  counter?: { key: string; value: number };
}

export interface BuiltShip {
  ship_id: string;
  export_dir: string;
}

type Unsubscribe = () => void;

/** The part of the preload bridge the steps call. */
export interface StepCalls {
  uploadJob: {
    get(): Promise<{
      signal: string;
      resumable: boolean;
      state: { status: string; silhouettes?: { status: string; skipped?: true } } | null;
    }>;
    finish(): Promise<unknown>;
  };
  subthemes: {
    record(key: LedgerKey, parts: SubthemeKey[]): Promise<unknown>;
    incomplete(key: LedgerKey, part: LimitedPart, run: { automatic: boolean; failed: string[] }): Promise<boolean>;
  };
  cleanup: {
    extractDir(dir: string, info: { bundleId?: string; channel?: string; version?: string }): Promise<{ ok: boolean }>;
    keepForContinuation(dir: string): Promise<unknown>;
  };
  catalog: {
    currentBuild(key: LedgerKey): Promise<string | null>;
    silhouettes(
      token: string,
      dir: string,
      buildId: string | null,
      /** False: some could not be built, so the step stays open for a resume. */
      complete: boolean,
    ): Promise<{ ok: boolean; counts?: Record<string, number>; error?: string; refused?: true }>;
    silhouettesSkipped(): Promise<unknown>;
    onEvent(cb: (ev: { phase: string; current: number; total: number }) => void): Unsubscribe;
  };
  skin: {
    ensureTools(): Promise<{ ok: boolean; path?: string; error?: string }>;
    onToolProgress(cb: (pct: number) => void): Unsubscribe;
    start(req: { p4kPath: string; outDir: string; manifest?: string; skipExisting?: boolean; gameBuild?: string }): Promise<{
      ok: boolean;
      ships?: BuiltShip[];
      failedShips?: { ship_id: string; reason: string }[];
      failedPackages?: string[];
      /** Ships and packages whose model the tools cannot make; no attempt. */
      withheld?: string[];
      error?: string;
    }>;
    upload(
      token: string,
      ships: { shipId: string; dir: string }[],
      exportRoot: string,
    ): Promise<SkinUploadOutcome<SkinUploadTallyInput>>;
    onEvent(cb: (ev: StepEvent) => void): Unsubscribe;
  };
  silhouette: {
    start(req: SilhouetteBuildRequest): Promise<{ ok: boolean; result?: SilhouetteBuildNumbers; error?: string }>;
    onEvent(cb: (ev: StepEvent) => void): Unsubscribe;
  };
}

export interface StepProgress {
  update(u: {
    phaseLabel?: string;
    stageLabel?: string;
    overallPct?: number;
    current?: number;
    total?: number;
    detail?: string;
    hint?: string;
    counters?: Record<string, number>;
    indeterminate?: boolean;
  }): void;
  stop(): void;
}

/** The screen the steps paint on. */
export interface StepView {
  /** The card of the step screen shown now; every `goStep` mounts a new one. */
  readonly progress: StepProgress | null;
  goStep(step: PipelineStep): void;
  setStage(key: StageKey, state: StageState, meta?: string): void;
  setStageMeta(key: StageKey, meta: string): void;
  startStage(key: StageKey): void;
  tipStage(key: StageKey, tip: string): void;
  activeStage(): StageKey | null;
  setAuthStatus(msg: string, level: 'ok' | 'warn' | 'error', extras?: { detail?: string }): void;
  log(line: string, level?: 'info' | 'warn' | 'error' | 'success'): void;
  notePart(key: DonePartKey, part: DonePart): void;
  setOpenParts(parts: null): void;
}

/** The run's own notes; the renderer passes its state object. */
export interface StepState {
  authToken: string | null;
  subthemePlan: SubthemePlan | null;
  continuation: ContinuationPlan | null;
  /** The hull step's warning, kept for the closing line. */
  skinUploadStatus: string | null;
}

export interface StepContext {
  sc: StepCalls;
  view: StepView;
  state: StepState;
  /** The install an extract came from; throws when it is gone. */
  installFor(result: StepExtract): { installPath: string; dataP4kPath: string };
}

export const subthemeName = (key: SubthemeKey): string => tOr(`subthemes.names.${key}`, key);

/** True once the operator asked to pause/cancel — checked at stage boundaries. */
export async function pauseRequested(sc: StepCalls): Promise<boolean> {
  try {
    return (await sc.uploadJob.get()).signal !== 'running';
  } catch {
    return false;
  }
}

/** Info lines of one build that reach the log on screen. */
const PY_LOG_INFO_CAP = 150;

/**
 * Python `log` events into the transcript, so the copied log is not nearly empty
 * during a run. warn/error always; info only up to PY_LOG_INFO_CAP lines per
 * build (the builds log per entity - thousands of DOM rows otherwise), with one
 * notice at the moment the cap is first hit.
 */
export function pyLogForwarder(view: Pick<StepView, 'log'>): (ev: StepEvent) => void {
  const budget = createLogBudget(PY_LOG_INFO_CAP);
  return (ev) => {
    if (!ev.message) return;
    const lvl = ev.level === 'error' || ev.level === 'warn' ? ev.level : 'info';
    if (budget.take(lvl)) view.log(ev.message, lvl);
    else if (budget.dropped === 1) view.log(t('run.logTruncated'), 'info');
  };
}

