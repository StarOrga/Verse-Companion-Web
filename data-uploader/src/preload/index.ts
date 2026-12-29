import { contextBridge, ipcRenderer } from 'electron';
import type { DiscoveredChannel } from '../lib/discovery.js';
import type { PerformanceProfile, ProfileId, ETA } from '../lib/performance.js';
import type { UploadPayload, UploadResult } from '../lib/uploader.js';
import type { UploadJobState, JobNat, RehydrateResult } from '../lib/upload-job.js';
import type { JobInstallFit } from '../lib/resume-compat.js';
import type { JobView } from '../main/upload-session.js';
import type { ResourceView } from '../main/resources.js';
import type { PresetId, ResourceLimits, ResourceSample } from '../lib/resource-limits.js';
import type { AutoRunDecision } from '../lib/auto-run.js';
import type { LimitedPart } from '../lib/retry-limit.js';
import type { SubthemeKey, SubthemePlan } from '../lib/subthemes.js';
import type { LedgerKey } from '../lib/subtheme-ledger.js';
import type { SkinGateCode, SkinUploadOutcome } from '../lib/skin-upload-summary.js';
import type { ReleaseRing, RingPref } from '../lib/update-ring.js';

/** The settings subset the UI is allowed to see (no installId). */
export interface PublicSettings {
  telemetryEnabled: boolean;
  minimizeToTray: boolean;
  autoStart: boolean;
  /** What happens after an UNATTENDED run that uploaded. Default 'quit'. */
  afterAutoRun: 'keep' | 'quit' | 'shutdown';
  /** Preset a run the uploader started itself starts with. Default 'balanced'. */
  autoRunPreset: 'gaming' | 'balanced' | 'full';
  /** Last remembered ⏻ choice on the operator's own runs (never 'shutdown'). */
  whenDoneLast: 'nothing' | 'quit';
  /** Update ring: 'auto' follows the role's highest ring, else a pin. */
  updateChannel: RingPref;
  /** The ring 'auto' last resolved to. */
  autoRing: ReleaseRing;
  /** Extra 3D asset packages the 3D-model step also builds (settings, 3D models). */
  pkgFps: boolean;
  pkgItems: boolean;
  pkgArmor: boolean;
  /** Persisted UI locale; undefined = renderer's own detection/fallback. */
  language?: string;
}

/** Tray strings resolved from the renderer's i18n dictionary. */
export interface TrayLabelPush {
  open?: string;
  quit?: string;
  pauseUpload?: string;
  resumeUpload?: string;
  hiddenHint?: string;
  idle?: string;
  extract?: string;
  upload?: string;
  done?: string;
  error?: string;
  paused?: string;
}

interface ToolEnv {
  toolVersion: string;
  apiBase: string;
  webBase: string;
  releaseTokenFingerprint: string;
  platform: string;
  /** True only for the unattended `--hidden` autostart launch. */
  startedHidden: boolean;
}

interface AuthResult {
  ok: boolean;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: number;
  userEmail?: string;
  error?: string;
}

interface SessionStatus {
  connected: boolean;
  email: string | null;
  expiresAt: number | null;
  canPersist: boolean;
  needsReconnect: boolean;
  retrying: boolean;
}

interface TokenResult {
  token: string | null;
  email: string | null;
  reconnect: boolean;
  retry: boolean;
}

interface ChannelState {
  channel: string;
  patchVersion: string;
  buildNumber: string;
  qualityScore: number | null;
  entityTotal: number;
  bundleId: string;
  createdAt: string;
}

interface CatalogSnapshot {
  syncedAt: number;
  channels: ChannelState[];
  bundleCount: number;
}

interface SyncProgress {
  phase: 'connecting' | 'fetching' | 'processing' | 'saving' | 'done' | 'error';
  pct: number;
  message?: string;
  channel?: string;
}

interface SyncResult {
  ok: boolean;
  snapshot?: CatalogSnapshot;
  error?: string;
}

type UpdateEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string; releaseDate?: string; notes?: string | null; supersedes?: string }
  | { type: 'not-available'; currentVersion: string }
  | { type: 'progress'; pct: number; bytesPerSecond?: number; transferred?: number; total?: number }
  | { type: 'downloaded'; version: string }
  | { type: 'manual'; currentVersion: string; latestVersion: string }
  | { type: 'error'; code: 'unknown-build' | 'offline' | 'server' | 'not-installed' | 'other' }
  | { type: 'install-state'; state: 'preparing' | 'waiting' | 'closing' | 'failed'; version: string };

interface ExtractRequest {
  p4kPath: string;
  outDir: string;
  channel: 'LIVE' | 'PTU' | 'EPTU' | 'TECH-PREVIEW';
  patchVersion: string;
  buildNumber: string;
  scope: { hdIcons: boolean; renderPngs: boolean; componentTree: boolean };
  toolVersion: string;
}
interface ExtractResultPayload {
  channel: string;
  patch_version: string;
  build_number: string;
  schema_version: number;
  quality_score: number;
  entity_counts: Record<string, number>;
  manifest_path: string;
  output_dir: string;
  /** Odd records the extract left out (named in the log and the manifest's `warnings`). */
  skipped_records?: number;
  tool_version: string;
}
interface ExtractFinal {
  ok: boolean;
  result?: ExtractResultPayload;
  error?: string;
}
interface ExtractEvent {
  jobId: string;
  type: 'phase' | 'progress' | 'file' | 'count' | 'log' | 'warning' | 'done' | 'error' | 'pulse';
  phase?: string;
  pct?: number;
  // 'progress' event fields (see python-bridge.ts PythonExtractEvent).
  stage?: string;
  current?: number;
  total?: number;
  detail?: string;
  fileName?: string;
  bytesProcessed?: number;
  bytesTotal?: number;
  counter?: { key: string; value: number; expected?: number };
  level?: 'info' | 'warn' | 'error';
  message?: string;
  /** 'pulse' event: sidecar CPU load since the last pulse (1 ≈ one busy core). */
  busy?: number;
  result?: ExtractResultPayload;
  error_type?: string;
}

interface SkinExportRequest {
  p4kPath: string;
  outDir: string;
  ships?: string[];
  manifest?: string;
  skipExisting?: boolean;
  gameBuild?: string;
  textureSize?: number;
  maxModelMb?: number;
  limitSkins?: number;
}
interface SkinEntry {
  skin_id: string;
  name: string;
  description: string;
  source: string;
  name_verified: boolean;
  has_model: boolean;
  has_icon: boolean;
  model_bytes: number | null;
}
interface SkinShipResult {
  ship_id: string;
  export_dir: string;
  skins: SkinEntry[];
  cached?: boolean;
}
interface SkinExportFinal {
  ok: boolean;
  ships?: SkinShipResult[];
  /** Ships the build lost — they never reach the upload. */
  failedShips?: { ship_id: string; reason: string }[];
  /** 3D packages whose build raised (class names, ship ids). */
  failedPackages?: string[];
  /** Ships and packages whose model the tools cannot make; no attempt. */
  withheld?: string[];
  error?: string;
}
interface SkinUploadResult {
  ok: boolean;
  ship_id: string;
  uploaded?: number;
  committed?: number;
  error?: string;
  cached?: boolean;
  /** Ship built no livery model — a successful no-op, not a failure. */
  empty?: boolean;
  /** The R2 cost gate refused this ship; the run stopped here. */
  gate?: SkinGateCode;
  /** 3D package / drawings of the ship: may be missing on the server although the ship is live. */
  package?: { ok: boolean; gate?: SkinGateCode };
  blueprint?: { ok: boolean; gate?: SkinGateCode };
}

interface SilhouetteBuildRequest {
  p4kPath: string;
  outDir: string;
  converterPath: string;
  toolVersion: string;
  build: { channel: string; patchVersion: string; buildNumber: string };
  manifestPath?: string;
  toleranceM?: number;
}
interface SilhouetteBuildResult {
  written: number;
  skipped: number;
  cached: number;
  ships?: number;
  shipsWithoutAnchors?: number;
  /** Class names whose mesh could not be turned into an outline. */
  failed?: string[];
}
interface SilhouetteBuildFinal {
  ok: boolean;
  result?: SilhouetteBuildResult;
  error?: string;
}

export const api = {
  env: (): Promise<ToolEnv> => ipcRenderer.invoke('sc:env'),
  discover: (): Promise<DiscoveredChannel[]> => ipcRenderer.invoke('sc:discover'),
  discoverManual: (path: string): Promise<DiscoveredChannel | null> =>
    ipcRenderer.invoke('sc:discoverManual', path),
  /** Read known installs again (version, build, launcher still writing) without the full search. */
  probeInstalls: (paths: string[]): Promise<DiscoveredChannel[]> => ipcRenderer.invoke('sc:install:probe', paths),
  /** Remember the install the operator chose — probed first on every later launch. */
  rememberInstall: (installPath: string): Promise<boolean> =>
    ipcRenderer.invoke('sc:rememberInstall', installPath),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('sc:pickFolder'),
  profiles: (): Promise<{ profiles: Record<string, PerformanceProfile>; default: ProfileId }> =>
    ipcRenderer.invoke('sc:profiles'),
  estimate: (profileId: ProfileId, sizeBytes: number): Promise<ETA> =>
    ipcRenderer.invoke('sc:estimate', profileId, sizeBytes),
  /**
   * The operator's resource limits (CPU / RAM / disk) — owned by main, pushed
   * live to the governor of every running sidecar. `watch(true)` starts the
   * once-a-second live samples while a window shows them.
   */
  resources: {
    get: (): Promise<ResourceView> => ipcRenderer.invoke('sc:resources:get'),
    set: (partial: Partial<ResourceLimits>): Promise<ResourceView> => ipcRenderer.invoke('sc:resources:set', partial),
    preset: (id: PresetId): Promise<ResourceView> => ipcRenderer.invoke('sc:resources:preset', id),
    /** A self-started run's preset, applied without touching the persisted limits. */
    autoRunPreset: (id: PresetId): Promise<ResourceView> => ipcRenderer.invoke('sc:resources:autoRunPreset', id),
    /** Back to the operator's persisted limits (no-op without an auto-run preset). */
    restoreOperator: (): Promise<ResourceView> => ipcRenderer.invoke('sc:resources:restoreOperator'),
    /**
     * The selected install (game drive) and, optionally, where the run writes
     * (work drive; default: the install itself — the output goes to
     * `<install>/.sc-companion-extracts`).
     */
    detectDisk: (path: string, workPath?: string): Promise<ResourceView> =>
      ipcRenderer.invoke('sc:resources:detectDisk', path, workPath),
    /**
     * DEPRECATED compat shim — use `set({ gpuPct })`. On: a GPU limit of 0
     * becomes the balanced share (80); off: `gpuPct` 0. `gpu.enabled` is
     * derived from `limits.gpuPct > 0`.
     */
    setUseGpu: (on: boolean): Promise<ResourceView> => ipcRenderer.invoke('sc:resources:setUseGpu', on),
    watch: (on: boolean): Promise<void> => ipcRenderer.invoke('sc:resources:watch', on),
    onChanged: (cb: (v: ResourceView) => void): (() => void) => {
      const listener = (_e: unknown, payload: ResourceView): void => cb(payload);
      ipcRenderer.on('sc:resources:changed', listener);
      return () => ipcRenderer.removeListener('sc:resources:changed', listener);
    },
    onSample: (cb: (s: ResourceSample) => void): (() => void) => {
      const listener = (_e: unknown, payload: ResourceSample): void => cb(payload);
      ipcRenderer.on('sc:resources:sample', listener);
      return () => ipcRenderer.removeListener('sc:resources:sample', listener);
    },
  },
  authenticate: (): Promise<AuthResult> => ipcRenderer.invoke('sc:authenticate'),
  upload: (payload: UploadPayload): Promise<UploadResult> =>
    ipcRenderer.invoke('sc:upload', payload),
  /**
   * Durable upload job — pause/resume that survives closing or killing the app.
   * State lives in the main process (on disk), so the renderer only asks.
   */
  uploadJob: {
    get: (): Promise<JobView> => ipcRenderer.invoke('sc:upload:job'),
    begin: (outDir: string, nat: JobNat): Promise<UploadJobState> =>
      ipcRenderer.invoke('sc:upload:begin', outDir, nat),
    pause: (): Promise<JobView> => ipcRenderer.invoke('sc:upload:pause'),
    resume: (): Promise<JobView> => ipcRenderer.invoke('sc:upload:resume'),
    /**
     * The extraction result a resume drives on, rebuilt from the stored job +
     * manifest — the renderer's own copy does not survive a restart.
     */
    rehydrate: (): Promise<RehydrateResult> => ipcRenderer.invoke('sc:upload:rehydrate'),
    /** Compare the job with the installed game build; a superseded one is cleared locally. */
    checkInstall: (resuming: boolean): Promise<{ fit: JobInstallFit; jobBuild?: string; installedBuild?: string }> =>
      ipcRenderer.invoke('sc:upload:checkInstall', resuming),
    cancel: (): Promise<JobView> => ipcRenderer.invoke('sc:upload:cancel'),
    finish: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sc:upload:finish'),
    /** Mark the run failed but KEEP it resumable (unlike `finish`, which deletes it). */
    fail: (error: string): Promise<JobView> => ipcRenderer.invoke('sc:upload:fail', error),
    onPaused: (cb: (v: JobView) => void): (() => void) => {
      const listener = (_e: unknown, payload: JobView): void => cb(payload);
      ipcRenderer.on('sc:upload:paused', listener);
      return () => ipcRenderer.removeListener('sc:upload:paused', listener);
    },
  },
  session: {
    status: (): Promise<SessionStatus> => ipcRenderer.invoke('sc:session:status'),
    token: (): Promise<TokenResult> => ipcRenderer.invoke('sc:session:token'),
    signOut: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sc:session:signOut'),
    /** The signed-in user's role — gates the update-channel picker. */
    role: (): Promise<'admin' | 'collaborator' | 'viewer'> =>
      ipcRenderer.invoke('sc:session:role'),
  },
  sync: {
    cached: (): Promise<CatalogSnapshot | null> => ipcRenderer.invoke('sc:sync:cached'),
    start: (): Promise<SyncResult> => ipcRenderer.invoke('sc:sync:start'),
    onEvent: (cb: (ev: SyncProgress) => void): (() => void) => {
      const listener = (_e: unknown, payload: SyncProgress): void => cb(payload);
      ipcRenderer.on('sc:sync:event', listener);
      return () => ipcRenderer.removeListener('sc:sync:event', listener);
    },
  },
  clipboard: {
    writeText: (text: string): Promise<{ ok: boolean }> =>
      ipcRenderer.invoke('sc:clipboard:write', text),
  },
  settings: {
    get: (): Promise<PublicSettings> => ipcRenderer.invoke('sc:settings:get'),
    setTelemetry: (enabled: boolean): Promise<PublicSettings> =>
      ipcRenderer.invoke('sc:settings:setTelemetry', enabled),
    patch: (partial: Partial<Omit<PublicSettings, 'telemetryEnabled'>>): Promise<PublicSettings> =>
      ipcRenderer.invoke('sc:settings:patch', partial),
  },
  work: {
    /** True while main still runs an extraction/skin/silhouette child or an upload run. */
    busy: (): Promise<boolean> => ipcRenderer.invoke('sc:work:busy'),
  },
  tray: {
    /** Push resolved i18n strings to main (the tray lives there). */
    setLabels: (labels: TrayLabelPush): void => ipcRenderer.send('sc:tray:labels', labels),
  },
  system: {
    /**
     * Schedule an OS shutdown `delaySeconds` from now (default 60), leaving a
     * grace window the operator can cancel. Best-effort: a locked-down box that
     * denies the command just reports `ok:false`.
     */
    shutdown: (delaySeconds?: number): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:system:shutdown', delaySeconds),
    /** Abort a shutdown scheduled by `shutdown()`. */
    abortShutdown: (): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:system:abortShutdown'),
    /**
     * Close the program for good (tray included) — used by the unattended
     * launch when there is nothing left to do.
     */
    quit: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('sc:system:quit'),
  },
  subthemes: {
    /** Which subthemes the server already holds for this build at the current revision. */
    plan: (key: LedgerKey, force: boolean, automatic = false): Promise<SubthemePlan> =>
      ipcRenderer.invoke('sc:subthemes:plan', key, force, automatic),
    /** A run left this part incomplete; true = automatic runs give it up now. */
    incomplete: (key: LedgerKey, part: LimitedPart, run: { automatic: boolean; failed: string[] }): Promise<boolean> =>
      ipcRenderer.invoke('sc:subthemes:incomplete', key, part, run),
    /** Note in the server ledger that these subthemes fully landed. */
    record: (key: LedgerKey, subthemes: SubthemeKey[]): Promise<boolean> =>
      ipcRenderer.invoke('sc:subthemes:record', key, subthemes),
  },
  autoRun: {
    /** Ask main whether an unattended run should start now. */
    decide: (signedIn: boolean): Promise<AutoRunDecision> =>
      ipcRenderer.invoke('sc:autorun:decide', signedIn),
    /** A finished extract of this exact build still on disk (models-only runs), or null. */
    reuseExtract: (req: {
      installPath: string;
      channel: string;
      buildNumber: string;
      patchVersion: string;
    }): Promise<ExtractResultPayload | null> => ipcRenderer.invoke('sc:extract:reuse', req),
    /** The tray's Resume item asks the renderer to re-drive the stages. */
    onResumeRequested: (cb: () => void): (() => void) => {
      const listener = (): void => cb();
      ipcRenderer.on('sc:upload:resumeRequested', listener);
      return () => ipcRenderer.removeListener('sc:upload:resumeRequested', listener);
    },
  },
  log: {
    // Structured log line into the shared main.log file.
    write: (level: 'info' | 'warn' | 'error' | 'debug', message: string): void =>
      ipcRenderer.send('sc:log:write', level, message),
    // Forward a renderer crash → logged + reported to crash telemetry.
    crash: (payload: { name?: string; message?: string; stack?: string | null }): void =>
      ipcRenderer.send('sc:log:crash', payload),
  },
  update: {
    status: (): Promise<UpdateEvent> => ipcRenderer.invoke('sc:update:status'),
    // Fire-and-forget silent check; outcome arrives via onEvent, not a return.
    // Update checks are automatic now (startup, navigation, periodic poll) —
    // there is no manual "check" entry point.
    checkSilent: (): void => ipcRenderer.send('sc:update:check-silent'),
    install: (): Promise<{ ok: boolean; state: 'none' | 'idle' | 'preparing' | 'waiting' | 'closing' }> =>
      ipcRenderer.invoke('sc:update:install'),
    /** Withdraw an install request that is waiting for running work. */
    cancelInstall: (): Promise<void> => ipcRenderer.invoke('sc:update:cancel-install'),
    onEvent: (cb: (ev: UpdateEvent) => void): (() => void) => {
      const listener = (_e: unknown, payload: UpdateEvent): void => cb(payload);
      ipcRenderer.on('sc:update:event', listener);
      return () => ipcRenderer.removeListener('sc:update:event', listener);
    },
  },
  cleanup: {
    extractDir: (
      outDir: string,
      info: { bundleId?: string; channel?: string; version?: string },
    ): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:cleanup:extractDir', outDir, info),
    /** Open parts (hulls, silhouettes) continue from this extract — the startup sweep keeps it. */
    keepForContinuation: (outDir: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:cleanup:keepForContinuation', outDir),
  },
  catalog: {
    // Promote a just-uploaded extract into the public Codex (codex_* tables).
    upload: (
      accessToken: string,
      outDir: string,
      /** Phases of subthemes the server already holds for this build. */
      skipPhases: string[] = [],
      /** The channel's Data.p4k - its folder may hold the game's build_manifest.id. */
      p4kPath: string | null = null,
    ): Promise<{
      ok: boolean;
      buildId?: string;
      counts?: Record<string, number>;
      /** Raw technical text (logs / collapsed details), never a headline. */
      error?: string;
      /** Coarse failure class — see `CatalogErrorCode` in main/catalog-bridge. */
      errorCode?: string;
      /** Publish phase that failed, so the UI can name where it stopped. */
      errorPhase?: string;
    }> => ipcRenderer.invoke('sc:catalog:upload', accessToken, outDir, skipPhases, p4kPath),
    /** The Silhouetten step: the built outlines (+ constellation) for the Codex step's build row. */
    silhouettes: (
      accessToken: string,
      outDir: string,
      buildId?: string | null,
      /** False: some could not be built, so the step stays open for a resume. */
      complete?: boolean,
    ): Promise<{ ok: boolean; buildId?: string; counts?: Record<string, number>; error?: string; errorCode?: string; refused?: true }> =>
      ipcRenderer.invoke('sc:catalog:silhouettes', accessToken, outDir, buildId ?? null, complete ?? true),
    /** The published codex build of this identity — the target of a silhouettes-only continuation. */
    currentBuild: (key: { channel: string; patchVersion: string; buildNumber: string }): Promise<string | null> =>
      ipcRenderer.invoke('sc:catalog:currentBuild', key),
    /** Mark the Silhouetten step as passed without sending (left out by the plan). */
    silhouettesSkipped: (): Promise<void> => ipcRenderer.invoke('sc:catalog:silhouettesSkipped'),
    onEvent: (
      cb: (ev: { phase: string; current: number; total: number; phaseIndex?: number; phaseTotal?: number }) => void,
    ): (() => void) => {
      const listener = (
        _e: unknown,
        payload: { phase: string; current: number; total: number; phaseIndex?: number; phaseTotal?: number },
      ): void => cb(payload);
      ipcRenderer.on('sc:catalog:event', listener);
      return () => ipcRenderer.removeListener('sc:catalog:event', listener);
    },
  },
  extract: {
    env: (): Promise<{ interpreter: string; cwd: string; source: 'env' | 'packaged' | 'dev-path' }> =>
      ipcRenderer.invoke('sc:extract:env'),
    start: (req: ExtractRequest): Promise<ExtractFinal> =>
      ipcRenderer.invoke('sc:extract:start', req),
    cancel: (jobId: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:extract:cancel', jobId),
    onEvent: (cb: (ev: ExtractEvent) => void): (() => void) => {
      const listener = (_e: unknown, payload: ExtractEvent): void => cb(payload);
      ipcRenderer.on('sc:extract:event', listener);
      return () => ipcRenderer.removeListener('sc:extract:event', listener);
    },
  },
  skin: {
    ensureTools: (): Promise<{ ok: boolean; path?: string; error?: string }> =>
      ipcRenderer.invoke('sc:skin:ensureTools'),
    onToolProgress: (cb: (pct: number) => void): (() => void) => {
      const listener = (_e: unknown, payload: { pct: number }): void => cb(payload.pct);
      ipcRenderer.on('sc:skin:toolProgress', listener);
      return () => ipcRenderer.removeListener('sc:skin:toolProgress', listener);
    },
    start: (req: SkinExportRequest): Promise<SkinExportFinal> =>
      ipcRenderer.invoke('sc:skin:start', req),
    cancel: (jobId: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:skin:cancel', jobId),
    /** `exportRoot`: the build's output folder; its FPS / item / armor packages follow the ships. */
    upload: (
      accessToken: string,
      ships: { shipId: string; dir: string }[],
      exportRoot: string,
    ): Promise<SkinUploadOutcome<SkinUploadResult>> => ipcRenderer.invoke('sc:skin:upload', accessToken, ships, exportRoot),
    onEvent: (cb: (ev: ExtractEvent) => void): (() => void) => {
      const listener = (_e: unknown, payload: ExtractEvent): void => cb(payload);
      ipcRenderer.on('sc:skin:event', listener);
      return () => ipcRenderer.removeListener('sc:skin:event', listener);
    },
  },
  silhouette: {
    // No `ensureTools` here — the silhouette build reuses the SAME
    // cgf-converter binary `sc.skin.ensureTools()` already downloaded (call
    // that first; see `lib/silhouette-step.ts` `buildSilhouettes`).
    start: (req: SilhouetteBuildRequest): Promise<SilhouetteBuildFinal> =>
      ipcRenderer.invoke('sc:silhouette:start', req),
    cancel: (jobId: string): Promise<{ ok: boolean; error?: string }> =>
      ipcRenderer.invoke('sc:silhouette:cancel', jobId),
    onEvent: (cb: (ev: ExtractEvent) => void): (() => void) => {
      const listener = (_e: unknown, payload: ExtractEvent): void => cb(payload);
      ipcRenderer.on('sc:silhouette:event', listener);
      return () => ipcRenderer.removeListener('sc:silhouette:event', listener);
    },
  },
};

contextBridge.exposeInMainWorld('sc', api);

declare global {
  interface Window {
    sc: typeof api;
  }
}
