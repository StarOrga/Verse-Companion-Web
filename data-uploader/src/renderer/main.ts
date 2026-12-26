/**
 * Renderer entry — Phase 1 shell.
 *
 * Three views: Discover → Configure → Run. View routing is a simple state
 * machine — no framework yet (keep the bundle tiny). Phase 2 may bring in
 * Lit or Preact if the UI grows.
 */

// Shared design tokens are imported here (not via @import in styles.css) so the
// build can strip their remote Google-Fonts @import — see electron.vite.config.ts.
import '@starorga/star-ui/lib/design-tokens.css';
import { load as loadI18n, t } from '../lib/i18n.js';
import { shouldAutoResume, shouldQuitAfterAutoRun, launchAction, planContinuation, type ContinuationPlan } from '../lib/auto-run.js';
import { catalogAlreadyLanded } from '../lib/resume-compat.js';
import { showCountdownBanner, tickCountdownBanner, repaintCountdownBanner } from './countdown-banner.js';
import { LaunchCountdown, updateGateOf } from '../lib/launch-countdown.js';
import { isSettingsDialogOpen } from './settings-dialog.js';
import { mustRestartAfterUnwind } from '../lib/pause-control.js';
import { connErrorText, relTime } from './connection-text.js';
import { friendlyUploadError } from './upload-error.js';
import { currentRun, gaveUpText, leftOutPart, noteIncomplete, setLost, shortNames } from '../lib/retry-notice.js';
import { initTooltips } from './tooltip.js';
import { tallySkinUpload, lostNames, packagesNotBuilt, shipsToUpload, skinUploadFrame, skinUploadStatus } from '../lib/skin-upload-summary.js';
import { SKINS_CACHE_PREFIX, skinsCacheLabel } from '../lib/skins-cache.js';
import { emptyDoneParts, skippedRecordsText, type DonePart, type DonePartKey } from '../lib/done-parts.js';
import { buildRunPlan, rememberedWhenDone, type RunPlan, type WhenDone } from '../lib/run-plan.js';
import { CATALOG_SUBTHEMES, phasesOf, type SubthemeKey, type SubthemePlan } from '../lib/subthemes.js';
import { openSettingsDialog, closeSettingsDialogIfOpen } from './settings-dialog.js';
import { $, escapeHtml } from './dom.js';
import { paintStepRail, setStepRailFill, STEP_ORDER, type StepKey } from './shell/step-rail.js';
import { setStatus as setBottomStatus, showSnackbar } from './shell/bottom-strip.js';
import { wireChevrons, paintChevrons } from './shell/chevrons.js';
import { toggleConnectionPopover, isConnectionPopoverOpen, closeConnectionPopover } from './connection-popover.js';
import { installKeymap } from './keymap.js';
import { closeLogDrawer } from './log-drawer.js';
import * as InstallStep from './steps/install.js';
import * as DoneStep from './steps/done.js';
import {
  initResourceDock,
  toggleResourceDock,
  collapseResourceDockIfOpen,
  noteInstallPath,
  repaintResourceDock,
} from './resource-dock.js';
import { whenDoneChipHtml, wireWhenDoneChip, closeWhenDonePopoverIfOpen } from './when-done-chip.js';
import { beginRunEta, endRunEta, initRunEta, noteRunEta, refreshRunEta, setRunSizeBytes } from './run-eta.js';
import { RUN_STEP_KEYS, type RunStepKey } from '../lib/run-estimate.js';
import { createLogBudget, type LogBudget } from '../lib/log-budget.js';
import { classifyExtractError } from '../lib/extract-error.js';
import {
  bannerModel,
  INSTALL_REPLY_TIMEOUT_MS,
  type BannerInput,
  type InstallNoticeState,
} from '../lib/update-install.js';
import { resetLog, replayLog, appendLog as drawerAppendLog, wireLogDrawer, toggleLogDrawer, isLogDrawerOpen } from './log-drawer.js';
import {
  updateCategoryBars,
  categoryBarsHtml,
  resetCategoryBars,
  markCategoriesComplete,
  uploadExpectedFromCounts,
  categoryTotalsLine,
} from './steps/category-bars.js';
import {
  stagesHtml,
  setStage,
  setStageMeta,
  tipStage,
  pauseActiveStage,
  activeStage,
  resetStages,
  stageState,
  PIPELINE_STEPS,
  type PipelineStep,
  type StageKey,
} from './steps/upload-stages.js';
// Local mirrors of the shapes the preload bridge hands us, following this
// file's existing convention (see `ToolEnv` / `ConnSnapshot` below). The
// renderer's tsconfig project only spans `src/renderer/**` + i18n, so importing
// these from `src/main` / `src/preload` would drag Node/Electron-only modules
// into a DOM-only program.
interface ResumeSummaryLike {
  stages: { stage: 'bundle' | 'catalog' | 'silhouettes' | 'skins'; state: 'done' | 'active' | 'pending' }[];
  activeStage: 'bundle' | 'catalog' | 'silhouettes' | 'skins' | null;
  macroStep: number | null;
  macroTotal: number;
  catalog?: { step: number; total: number; phase: string };
  skinsDone?: number;
}

interface JobViewLike {
  resumable: boolean;
  signal: string;
  resumeHint: string | null;
  resumeSummary: ResumeSummaryLike | null;
  state: { status: string; silhouettes?: { status: string } } | null;
  restartedAfterUpdate?: { changed: SubthemeKey[]; reason: 'extractor-changed' | 'unknown-origin' } | null;
}

/** Mirror of `main/catalog-bridge.ts:CatalogUploadResult` (see the note above). */
interface CatalogUploadResult {
  ok: boolean;
  buildId?: string;
  counts?: Record<string, number>;
  error?: string;
  errorCode?: string;
  errorPhase?: string;
}

export interface PublicSettings {
  telemetryEnabled: boolean;
  minimizeToTray: boolean;
  /** "PC-Start" slot: launch with Windows. Default ON for a new install. */
  autoStart: boolean;
  /** "danach" slot: what a run the uploader started itself does afterwards. Default 'quit'. */
  afterAutoRun: 'keep' | 'quit' | 'shutdown';
  /** "mit … Leistung" slot: the preset such a run starts with. Default 'balanced'. */
  autoRunPreset: 'gaming' | 'balanced' | 'full';
  /** Last remembered ⏻ choice on the operator's own runs (never 'shutdown'). */
  whenDoneLast: 'nothing' | 'quit';
  /** Update ring: 'auto' follows the role's highest ring, else a pin. */
  updateChannel: 'auto' | 'alpha' | 'beta' | 'stable';
  /** The ring 'auto' last resolved to. */
  autoRing: 'alpha' | 'beta' | 'stable';
  /** Extra 3D asset packages the 3D-model step also builds (settings, 3D models). */
  pkgFps: boolean;
  pkgItems: boolean;
  pkgArmor: boolean;
  /** Persisted UI locale; undefined = renderer's own detection/fallback. */
  language?: string;
}
import {
  progressCardHtml,
  mountProgress,
  type ProgressController,
  type ProgressLabels,
} from './progress.js';

interface ToolEnv {
  toolVersion: string;
  apiBase: string;
  webBase: string;
  releaseTokenFingerprint: string;
  platform: string;
  startedHidden: boolean;
}

// Funnel renderer-side failures into the same main.log + crash telemetry as the
// main process. Installed synchronously at module load — before init() runs —
// so an error during startup is still captured. Best-effort: window.sc may be
// briefly undefined only if the preload failed entirely (itself logged there).
function installRendererCrashCapture(): void {
  window.addEventListener('error', (ev) => {
    const err = ev.error instanceof Error ? ev.error : null;
    window.sc?.log?.crash({
      name: err?.name ?? 'Error',
      message: err?.message ?? String(ev.message ?? 'unknown renderer error'),
      stack: err?.stack ?? null,
    });
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason;
    const err = reason instanceof Error ? reason : null;
    window.sc?.log?.crash({
      name: err?.name ?? 'UnhandledRejection',
      message: err?.message ?? String(reason),
      stack: err?.stack ?? null,
    });
  });
}
installRendererCrashCapture();

// One view per step-rail node. A run is cut vertically: Metadaten, Silhouetten
// and 3D-Modelle are each a screen that takes its topic from the game files
// all the way onto the server (build, then upload) before the next starts.
type ViewName = 'discover' | PipelineStep | 'done';
type LogLevel = 'info' | 'success' | 'warn' | 'error';

function viewToStep(v: ViewName): StepKey {
  return v === 'discover' ? 'install' : v;
}

function isPipelineView(v: ViewName = state.view): v is PipelineStep {
  return (PIPELINE_STEPS as readonly string[]).includes(v);
}

interface SkinShipResult {
  ship_id: string;
  export_dir: string;
  skins: { skin_id: string; name: string; has_model: boolean; has_icon: boolean }[];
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

// Logical display order for entity counters (run view + upload summary).
// Reference data first (strings, manufacturers), then ships → components →
// weapons (+ ammunition) → items — the category bars' left-to-right order —
// then blueprints, with the records_total meta count last.
// Keys not listed fall to the end alphabetically, so a future extractor counter
// still shows up (just unsorted) instead of silently vanishing.
const COUNTER_ORDER = [
  'strings',
  'manufacturers',
  'ships',
  'vehicles',
  'skins',
  'components',
  'weapons',
  'ammunition',
  'items',
  'blueprints',
  'records_total',
] as const;

export function orderedCounts(counts: Record<string, number>): [string, number][] {
  const rank = (k: string): number => {
    const i = (COUNTER_ORDER as readonly string[]).indexOf(k);
    return i === -1 ? COUNTER_ORDER.length : i;
  };
  return Object.entries(counts).sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}

// `t()` returns the key itself when a string is missing — so for the dynamic
// extractor keys (phase / stage / counter names that the Python side invents)
// fall back to the bare key instead of leaking "run.counter.foo" into the UI.
function tOr(key: string, fallback: string, params: Record<string, string | number> = {}): string {
  const v = t(key, params);
  return v === key ? fallback : v;
}
const phaseLabel = (p: string): string => tOr(`run.phase.${p}`, p);
/** Short name of a package kind (`fps_weapon` / `item` / `armor`) for the stage meta. */
const packageLabel = (kind: string | undefined): string => tOr(`skins.packageKind.${kind ?? ''}`, kind ?? '');
const stageLabel = (s: string): string => tOr(`run.stage.${s}`, s);
const counterLabel = (k: string): string => tOr(`run.counter.${k}`, k);
/** Silhouette build counter keys (singular entity kinds) → extract counter keys. */
const SILHOUETTE_KIND_COUNTER: Record<string, string> = {
  ship: 'ships',
  vehicle: 'vehicles',
  component: 'components',
  weapon: 'weapons',
  item: 'items',
};

function fmtElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

export const state = {
  view: 'discover' as ViewName,
  // Auto-scan runs once on app start; returning to the Discover view keeps the
  // prior results (and any manually-added folders) instead of re-scanning.
  scanning: false,
  scanned: false,
  channels: [] as Array<{
    channel: string;
    installPath: string;
    dataP4kPath: string;
    version: string | null;
    buildNumber?: string | null;
    sizeBytes: number;
    source: string;
    selected: boolean;
  }>,
  // Per-run "when done" pick (nothing / quit / shutdown) on the ⏻ chip. Starts
  // from `settings.whenDoneLast` (the last pick, never a shutdown).
  whenDone: 'nothing' as WhenDone,
  // The plan the currently active (or last) run was started from — built by
  // `buildRunPlan()` at the single `startRun()` entry point. Drives
  // `maybeShutdownAfterUpload` / `maybeQuitAfterUpload` and the armed chip.
  runPlan: null as RunPlan | null,
  // Subthemes the server already holds for this build (lib/subthemes.ts) —
  // decided once per run before the extraction; null = skip nothing.
  subthemePlan: null as SubthemePlan | null,
  /** This run continues only the 3D hulls from an extract already on disk. */
  /** Set while the run only continues local builds (silhouettes / 3D hulls) of a build whose catalogue the server holds. */
  continuation: null as ContinuationPlan | null,
  /** Install step's "Alles neu erzwingen" — per run, never persisted. */
  forceAll: false,
  lastResult: null as ExtractResultPayload | null,
  // Flips true the moment the extract finishes OK — drives the clear
  // "Bundle fertig, du kannst hochladen" affordance on the Run screen.
  extractDone: false,
  authToken: null as string | null,
  // 3D-livery build result from the upload step (skins ride along the normal
  // extract → upload flow — no separate view).
  skinResult: null as SkinShipResult[] | null,
  /** Warn-level outcome of the last skin upload (failed ships) — survives the cleanup status line. */
  skinUploadStatus: null as string | null,
  /** Outcome of the silhouette and 3D-model parts for the Done screen (lib/done-parts). */
  doneParts: emptyDoneParts(),
  // Portable-only "a newer version is available" hint, shown on the Discover
  // (first) screen only and dismissible for the session.
  manualUpdate: null as { currentVersion: string; latestVersion: string } | null,
  manualUpdateDismissed: false,
  // Mirrors the durable upload job owned by the main process. Only a display
  // cache — the file under userData is the source of truth, which is what lets
  // an upload resume after the app is closed or killed.
  uploadPaused: false,
  resumableJob: null as JobViewLike | null,
  // Persisted prefs owned by main (⚙ sentence, app chips, ⏻ memory). Cached
  // here so the dialog and the run chips can render synchronously.
  settings: null as PublicSettings | null,
  // The signed-in user's role — gates the update-channel picker (viewer: hidden).
  role: null as 'admin' | 'collaborator' | 'viewer' | null,
};

async function init(): Promise<void> {
  await loadI18n();
  initTooltips();
  applyBranding();
  const env = await window.sc.env();
  paintEnv(env);

  // Every launch — foreground or the `--hidden` autostart — reuses the persisted
  // session (refreshed silently via the rotating refresh token), exactly like
  // Starscape: the operator signs in once and stays signed in across restarts
  // and app updates until they sign out or the refresh lineage dies.
  startedHidden = env.startedHidden;

  // Language now lives in the ⚙ Settings dialog (settings-dialog.ts), which
  // calls `setLocale` + repaints directly — no topbar select to wire here.
  const gear = $('#btn-settings-gear') as HTMLButtonElement | null;
  if (gear) {
    gear.dataset.tip = t('settings.title');
    gear.dataset.tipKey = 'Ctrl+,';
    gear.dataset.tipTier = 'label';
    gear.setAttribute('aria-label', t('settings.title'));
    gear.addEventListener('click', () => openAppSettingsDialog());
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === ',' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      openAppSettingsDialog();
      return;
    }
    if (e.key === 'Escape') closeSettingsDialogIfOpen();
  });

  $('#step-rail')?.setAttribute('aria-label', t('steprail.ariaLabel'));

  // Edge chevrons: label them (icon-only controls) — ←/→ are their hotkeys.
  for (const [id, key, hk] of [['#chevron-prev', 'common.back', '←'], ['#chevron-next', 'common.next', '→']] as const) {
    const el = $(id);
    if (!el) continue;
    el.dataset.tip = t(key);
    el.dataset.tipKey = hk;
    el.dataset.tipTier = 'label';
    el.setAttribute('aria-label', t(key));
  }

  // The tray is built before the renderer exists, so it starts on English
  // defaults; hand it the real strings as soon as i18n is up.
  pushTrayLabels();

  // Cache the persisted prefs so the Configure view can render its checkboxes.
  try {
    state.settings = await window.sc.settings.get();
    state.whenDone = state.settings.whenDoneLast;
  } catch {
    state.settings = null;
  }

  // The resource dock mirrors the limits MAIN holds (it may already be
  // governing an auto-run that started before this window existed) and
  // follows every later change.
  await initResourceDock();
  // The dock's duration figures: the steps a run would walk, and whether one goes.
  initRunEta(etaPlan, () => extractRunning || uploadRunning);

  // Connection chip (top strip) → popover with today's connection-tile content.
  $('#connection-chip')?.addEventListener('click', () => toggleConnectionPopover(paintConnection));

  wireChevrons({
    goPrev: () => goBack(),
    goNext: () => {
      if (state.view === 'discover') void startRunFromInstall();
    },
  });

  installKeymap({
    isTextInputFocused: () => {
      const el = document.activeElement;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
    },
    escHandlers: [
      closeWhenDonePopoverIfOpen,
      collapseResourceDockIfOpen,
      closeSettingsDialogIfOpen,
      () => {
        if (!isConnectionPopoverOpen()) return false;
        closeConnectionPopover();
        return true;
      },
      closeLogDrawer,
      () => (state.view === 'done' ? DoneStep.cancelCountdown() : false),
      // Esc during the extraction = the red "Lauf abbrechen…" (its confirm
      // dialog guards the destructive part).
      () => {
        if (!isPipelineView() || !extractRunning) return false;
        const btn = $('#btn-cancel-extract') as HTMLButtonElement | null;
        if (!btn) return false;
        btn.click();
        return true;
      },
      // Esc on an idle step card = its "Zurück" (nothing in flight to lose).
      () => {
        if (!isPipelineView() || !canGoBack()) return false;
        goBack();
        return true;
      },
    ],
    onTempo: () => toggleResourceDock(),
    onEnter: () => {
      if (state.view === 'discover') InstallStep.primaryAction();
      else if (isPipelineView()) {
        const start = $('#btn-start-upload') as HTMLButtonElement | null;
        if (start && !start.hidden && !start.disabled) start.click();
      }
      else if (state.view === 'done') DoneStep.primaryAction();
    },
    onSpace: () => toggleUploadPauseResume(),
    onToggleLog: () => {
      if (isPipelineView()) toggleLogDrawer();
    },
  });

  // Role decides whether the Configure view shows the update-channel picker.
  try {
    state.role = await window.sc.session.role();
  } catch {
    state.role = 'viewer';
  }
  void refreshAutoRing();

  // The tray's Resume item can only signal intent — the renderer sequences the
  // upload stages, so it has to do the actual resuming.
  window.sc.autoRun.onResumeRequested(() => {
    // The tray flips to "Fortsetzen" the moment a pause is requested, while this
    // renderer is still in the stage. Starting here would put a second pipeline on
    // the same job: main took the pause back, so the stage either just goes on or,
    // already unwinding, is started over at the end of `doStartUpload`.
    if (uploadRunning) {
      resumeRequested = true;
      notePauseTakenBack();
      return;
    }
    if (resumeInFlight) return;
    if (!isPipelineView()) {
      state.view = resumeStep();
      render();
    }
    // Same restart caveat as the in-window button: the tray is typically used
    // on a long-running instance, but nothing guarantees an extraction result
    // is still in memory.
    void ensureResultForResume().then((ok) => {
      if (ok) void doStartUpload();
    });
  });

  // Auto-update banner — subscribe + paint last known status (no-op on dev).
  window.sc.update.onEvent(onUpdateEvent);
  void window.sc.update.status().then(onUpdateEvent);

  // Web-connection tile — auto-connect (persisted session) + auto-sync.
  connectionReady = initConnectionTile();

  // Re-validate the session whenever the operator returns to the window — the
  // web app may have been redeployed in the background, invalidating the login.
  // `force` bypasses the throttle since a focus event is a deliberate return.
  window.addEventListener('focus', () => void revalidateSession(true));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void revalidateSession(true);
  });

  render();

  // Unattended "new data.p4k → run everything" check. Last, so a decision that
  // starts a run does so against a fully wired UI. Never awaited by init.
  void maybeAutoRun();
}

// ============= Auto-run (new data.p4k → full pipeline, unattended) =============

/** The operator left the Install step or started work while auto-run was deciding. */
function operatorHasMoved(): boolean {
  return state.view !== 'discover' || extractRunning || uploadRunning;
}

/** Hand the tray its strings, resolved from the renderer's dictionary. */
function pushTrayLabels(): void {
  window.sc.tray.setLabels({
    open: t('tray.open'),
    quit: t('tray.quit'),
    pauseUpload: t('upload.job.pause'),
    resumeUpload: t('upload.job.resumeAction'),
    hiddenHint: t('tray.hiddenHint'),
    idle: t('tray.idle'),
    extract: t('tray.extract'),
    upload: t('tray.upload'),
    done: t('tray.done'),
    error: t('tray.error'),
    paused: t('upload.job.pauseShort'),
  });
}

/**
 * Ask main whether the local data.p4k is newer than what the server holds and,
 * if so, drive the whole pipeline: select the channel → extract → upload.
 *
 * Deliberately reuses the existing manual path (`buildRunPlan` + the Run view)
 * rather than a parallel "unattended" pipeline — one code path means the
 * automated run cannot silently diverge from the one that gets exercised daily.
 */
async function maybeAutoRun(): Promise<void> {
  // A job left over from a kill outranks starting a brand-new extraction: it is
  // already paid for, and re-running would duplicate the work.
  await refreshJobView();
  // Both decisions below need to know whether a session exists, and the
  // persisted one is restored by the connection tile — wait for it, or a fresh
  // launch always looks signed out and never runs anything unattended.
  await connectionReady.catch(() => undefined);
  // Both awaits above can take seconds; an operator who already moved on (or
  // pressed Start) must not be yanked into Upload or get a second run.
  if (operatorHasMoved()) return;
  // A renderer reloaded after it exited starts with fresh run flags while main
  // may still be extracting or uploading: never start a second run beside it.
  if (await Promise.resolve(window.sc.work?.busy()).catch(() => false)) return;
  if (operatorHasMoved()) return;
  const leftover = state.resumableJob?.resumable
    ? ((await window.sc.uploadJob.get().catch(() => null))?.state ?? null)
    : null;
  if (leftover && state.authToken && leftover.catalog.status !== 'done') {
    // A leftover catalog upload of a build whose catalogue the server already
    // holds is pure waste (and writes into a fresh staging build row): drop it,
    // the decision below continues only what is really open.
    const plan = await window.sc.subthemes.plan(leftover.nat, false).catch(() => null);
    if (catalogAlreadyLanded(leftover, plan)) {
      window.sc.log?.write('info', `[autorun] dropping leftover catalog job for build ${leftover.nat.buildNumber}: the server already holds its catalogue`);
      state.resumableJob = await window.sc.uploadJob.cancel();
      await refreshJobView();
    }
  }
  if (state.resumableJob?.resumable) {
    state.view = resumeStep();
    render();
    const status = state.resumableJob.state?.status;
    const resume = shouldAutoResume({
      signedIn: Boolean(state.authToken),
      startedHidden,
      status:
        status === 'running' || status === 'paused' || status === 'done' || status === 'error'
          ? status
          : null,
    });
    if (!resume) {
      setStatus(t('autorun.resumeFirst'));
      return;
    }
    setStatus(t('autorun.resuming'));
    await applyAutoRunPreset();
    await doResumeUpload(true);
    return;
  }

  let decision: Awaited<ReturnType<typeof window.sc.autoRun.decide>>;
  try {
    decision = await window.sc.autoRun.decide(Boolean(state.authToken));
  } catch {
    return;
  }
  if (operatorHasMoved()) return;
  // Same build with parts open → the popover names them as the reason for the yellow light.
  setOpenParts(decision.kind === 'parts' ? decision.pending : decision.gaveUp?.map((g) => g.part));
  // Stays on screen: such a launch does not close itself (`shouldQuitAfterAutoRun`).
  if (decision.gaveUp) setStatus(gaveUpText(decision.gaveUp));
  if (!decision.run || !decision.channel) {
    // Nothing to upload and nobody watching → close again instead of leaving a
    // tray icon behind for the rest of the day (feedback 71b1e402), unless the
    // ⚙ sentence says "bleibt danach offen". Only for the one skip reason that
    // actually means "the server already has this build"; every other reason is
    // something the operator should still be able to see.
    if (
      shouldQuitAfterAutoRun({
        startedHidden,
        afterAutoRun: state.settings?.afterAutoRun ?? 'quit',
        reason: decision.reason,
      })
    ) {
      await window.sc.system.quit();
    }
    return;
  }

  const action = launchAction({
    run: true,
    startedHidden,
    cancelled: launchCountdown.patchSettled,
    operatorBusy: operatorHasMoved(),
  });
  if (action === 'none') return;
  if (action === 'countdown') {
    // A launch the operator opened: say what is about to happen and give them
    // 120 s to stop it. A staged or downloading uploader update goes first
    // (lib/launch-countdown.ts): the patch waits until it installed or was declined.
    launchCountdownPatch = decision;
    launchCountdown.offerPatch(decision);
    return;
  }
  await startAutoRun(decision);
}

type AutoRunFound = Awaited<ReturnType<typeof window.sc.autoRun.decide>>;

/**
 * The two launch countdowns (uploader update first, then the game-patch upload).
 * One per app start: "Abbrechen" holds until the next one.
 */
const launchCountdown = new LaunchCountdown<AutoRunFound>({
  isBusy: operatorHasMoved,
  isFrozen: isSettingsDialogOpen,
  show: (kind) => {
    const found = launchCountdownPatch;
    showCountdownBanner(
      kind === 'update'
        ? {
            kind,
            channel: '',
            version: stagedVersionSeen ?? '',
            onNow: () => launchCountdown.now(),
            onCancel: () => launchCountdown.cancel(),
          }
        : kind === 'patch' && found
          ? {
              kind,
              channel: found.channel?.channel ?? '',
              version: identityText(found.localVersion ?? found.channel?.version, found.localBuild ?? found.channel?.buildNumber),
              // Same build, parts open: the banner names them instead of "new game patch".
              parts: found.kind === 'parts' && found.pending ? found.pending.map((k) => subthemeName(k)).join(', ') : null,
              onNow: () => launchCountdown.now(),
              onCancel: () => launchCountdown.cancel(),
            }
          : null,
    );
    // The plain update banner steps aside while its countdown speaks, and comes back after.
    if (lastUpdateEvent) paintUpdateBanner(lastUpdateEvent);
  },
  tick: tickCountdownBanner,
  installUpdate: () => void onInstallClick(),
  startPatch: (found) => void startAutoRun(found),
});
/** The decision the patch countdown would start (for its banner text). */
let launchCountdownPatch: AutoRunFound | null = null;

/**
 * A run the uploader starts itself begins on the ⚙ sentence's preset — applied
 * over, never written into, the dock's own limits (`resources.applyAutoRunPreset`).
 */
async function applyAutoRunPreset(): Promise<void> {
  if (!state.settings) return;
  await window.sc.resources.autoRunPreset(state.settings.autoRunPreset).catch(() => undefined);
}

/** Select the decided channel and start the run like the unattended launch does. */
async function startAutoRun(decision: Awaited<ReturnType<typeof window.sc.autoRun.decide>>): Promise<void> {
  if (!decision.channel || operatorHasMoved()) return;
  // Adopt the decided channel as the selection the run operates on.
  state.channels = [
    {
      channel: decision.channel.channel,
      installPath: decision.channel.installPath,
      dataP4kPath: decision.channel.dataP4kPath,
      version: decision.channel.version,
      buildNumber: decision.channel.buildNumber ?? null,
      sizeBytes: decision.channel.sizeBytes,
      source: decision.channel.source,
      selected: true,
    },
  ];
  state.scanned = true;
  if (!state.settings) return;
  // Say what is really happening: a same-build start names the open parts, a
  // new identity names both sides with their build numbers — never
  // "new version (4.10.0 vs 4.10.0)" when nothing is new.
  const local = identityText(decision.localVersion ?? decision.channel.version, decision.localBuild ?? decision.channel.buildNumber);
  const parts = decision.pending?.map((k) => subthemeName(k)).join(', ');
  setStatus(
    decision.kind === 'parts' && parts
      ? t('autorun.continuingParts', { parts })
      : t('autorun.starting', {
          channel: decision.channel.channel,
          local,
          server: decision.serverVersion ? identityText(decision.serverVersion, decision.serverBuild) : '—',
        }),
  );
  // The self-started plan always rolls the extraction straight into the upload
  // (when signed in) — see `buildRunPlan`. `startRun` is the single entry
  // point into a run for both this and the manual Install path.
  await startRun(
    buildRunPlan({
      unattended: true,
      channel: decision.channel.channel,
      settings: state.settings,
      signedIn: Boolean(state.authToken),
    }),
  );
}

// ============= Web-connection tile (persistent across all views) =============

export interface ConnChannelState {
  channel: string;
  patchVersion: string;
  buildNumber: string;
  qualityScore: number | null;
  entityTotal: number;
  bundleId: string;
  createdAt: string;
}
interface ConnSnapshot { syncedAt: number; channels: ConnChannelState[]; bundleCount: number }
interface ConnSyncProgress { phase: string; pct: number; message?: string; channel?: string }
interface ConnStatus {
  connected: boolean;
  email: string | null;
  expiresAt: number | null;
  canPersist: boolean;
  needsReconnect: boolean;
  /** Signed in, but the token refresh failed transiently — retrying on its own. */
  retrying?: boolean;
}

const conn = {
  status: null as ConnStatus | null,
  snapshot: null as ConnSnapshot | null,
  syncing: false,
  syncPct: 0,
  syncPhase: '',
  error: null as string | null,
  resolved: false,
};

// Set true on a foreground launch (see init): the operator must sign in fresh
// this session before any silent/persisted token is used. Cleared the moment an
// interactive login succeeds.
/**
 * True only for the `--hidden` autostart launch. It gates every "close yourself
 * again" path (feedback 71b1e402): a window the operator opened themselves is
 * never closed out from under them.
 */
let startedHidden = false;

/** Settles once the persisted session has been restored (or found missing). */
let connectionReady: Promise<void> = Promise.resolve();

async function initConnectionTile(): Promise<void> {
  // 1. Instant paint from the remembered snapshot — no network ("Fortschritt gemerkt").
  try {
    conn.snapshot = (await window.sc.sync.cached()) as ConnSnapshot | null;
  } catch {
    /* cache optional */
  }
  paintConnection();

  // 2. Live sync-progress subscription — parts build up on the tile.
  window.sc.sync.onEvent((ev: ConnSyncProgress) => {
    conn.syncing = ev.phase !== 'done' && ev.phase !== 'error';
    conn.syncPct = ev.pct;
    conn.syncPhase = ev.phase;
    if (ev.phase === 'error') conn.error = ev.message ?? 'sync_failed';
    paintConnection();
  });

  // 3. Resolve the persisted session + auto-connect/sync without user interaction.
  await refreshConnection();
}

async function refreshConnection(): Promise<void> {
  const wasRetrying = Boolean(conn.status?.retrying);
  try {
    conn.status = (await window.sc.session.status()) as ConnStatus;
  } catch {
    conn.status = { connected: false, email: null, expiresAt: null, canPersist: true, needsReconnect: false };
  }
  conn.resolved = true;
  paintConnection();
  scheduleSessionRetry();
  if (conn.status?.connected) {
    // Mirror the token into the upload/skin flows so they skip the re-login.
    try {
      const tok = await window.sc.session.token();
      if (tok.token) state.authToken = tok.token;
    } catch {
      /* ignore */
    }
    // Re-resolve the role now that a session actually exists. init()'s early
    // fetch can land BEFORE the persisted session is restored — then it returns
    // 'viewer', which pins an admin/collaborator to the no-picker default for
    // the whole run (the ring picker in the connection bar stays hidden). Only
    // UPGRADE here: main's fetchUserRole() collapses any transient failure to
    // 'viewer', so applying that blindly could re-hide the picker on a flaky
    // re-check. A real downgrade (sign-out) goes through the disconnected path.
    try {
      const role = await window.sc.session.role();
      if (role !== 'viewer' && role !== state.role) {
        state.role = role;
        paintConnection(); // ring-picker visibility depends on role
      }
      void refreshAutoRing();
    } catch {
      /* keep the last known role */
    }
    void autoSync();
    // The unattended auto-run decides once, at launch — often before the
    // network is up after an autostart. Give it its turn once the connection
    // came back (maybeAutoRun itself bails if the operator already moved on).
    if (wasRetrying && startedHidden) void maybeAutoRun();
  }
}

// A stored session whose refresh failed for a transient reason (offline right
// after an update or wake-up, a timeout, a server hiccup) is still a signed-in
// session. Retry on a backoff instead of showing "Nicht verbunden" and waiting
// for the operator to log in again; the first success runs the normal
// connect path (role + catalog sync).
const SESSION_RETRY_DELAYS_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
/** After this many failed retries (~2 min) the connect button comes back as a way out. */
const SESSION_RETRY_OFFER_CONNECT_AFTER = 4;
let sessionRetryTimer: ReturnType<typeof setTimeout> | null = null;
let sessionRetryAttempt = 0;

function scheduleSessionRetry(): void {
  if (!conn.status?.retrying) {
    if (sessionRetryTimer !== null) clearTimeout(sessionRetryTimer);
    sessionRetryTimer = null;
    sessionRetryAttempt = 0;
    return;
  }
  if (sessionRetryTimer !== null) return;
  const delay = SESSION_RETRY_DELAYS_MS[Math.min(sessionRetryAttempt, SESSION_RETRY_DELAYS_MS.length - 1)];
  sessionRetryAttempt++;
  sessionRetryTimer = setTimeout(() => {
    sessionRetryTimer = null;
    void refreshConnection();
  }, delay);
}

async function autoSync(): Promise<void> {
  if (conn.syncing) return;
  conn.syncing = true;
  conn.error = null;
  paintConnection();
  try {
    const r = await window.sc.sync.start();
    if (r.ok && r.snapshot) conn.snapshot = r.snapshot as ConnSnapshot;
    else if (!r.ok) conn.error = r.error ?? 'sync_failed';
  } catch (e) {
    conn.error = (e as Error).message;
  } finally {
    conn.syncing = false;
    paintConnection();
  }
}

// Lightweight session re-check — detects a session that went stale WHILE the
// app was open (e.g. the web app was redeployed and the operator must
// re-authorise) so the "Sitzung abgelaufen" pill appears proactively, instead
// of the failure only surfacing as an error the moment Upload is pressed.
// Unlike refreshConnection() this NEVER kicks off a full catalog sync — it only
// refreshes the connection pill. Throttled so focus/navigation churn is cheap.
const SESSION_REVALIDATE_THROTTLE_MS = 30_000;
let lastSessionRevalidateAt = 0;

async function revalidateSession(force = false): Promise<void> {
  if (!conn.resolved) return; // initial resolve owns the first status fetch
  const now = Date.now();
  if (!force && now - lastSessionRevalidateAt < SESSION_REVALIDATE_THROTTLE_MS) return;
  lastSessionRevalidateAt = now;
  let next: ConnStatus;
  try {
    next = (await window.sc.session.status()) as ConnStatus;
  } catch {
    return; // transient failure — keep the last known pill rather than flapping
  }
  const was = conn.status?.connected ?? false;
  if (!was && next.connected) {
    // Back from a transient outage — run the full connect path (role + sync).
    await refreshConnection();
    return;
  }
  conn.status = next;
  if (!next.connected) state.authToken = null; // force a fresh token on next upload
  paintConnection();
  scheduleSessionRetry();
  // Only just discovered the session died → also refresh the auth-upload
  // warning if that view is currently showing.
  if (was && !next.connected && isPipelineView()) paintReconnectNotice();
}

export async function connectNow(): Promise<void> {
  conn.error = null;
  setConnBusy(true);
  try {
    const r = await window.sc.authenticate();
    if (r.ok && r.accessToken) {
      state.authToken = r.accessToken;
      await refreshConnection();
    } else {
      conn.error = r.error ?? (t('session.connectFailed'));
      paintConnection();
    }
  } finally {
    setConnBusy(false);
  }
}

async function signOutNow(): Promise<void> {
  try {
    await window.sc.session.signOut();
  } catch {
    /* ignore */
  }
  state.authToken = null;
  conn.status = {
    connected: false,
    email: null,
    expiresAt: null,
    canPersist: conn.status?.canPersist ?? true,
    needsReconnect: false,
  };
  paintConnection();
}

// Prefer the persisted/refreshed session token (no re-login); fall back to an
// interactive browser login only when there is no usable session. A session
// whose refresh failed transiently is still a session: no login popup then —
// `uploadTokenTransient` lets the caller say "try again" instead.
let uploadTokenTransient = false;

async function ensureUploadToken(): Promise<string | null> {
  uploadTokenTransient = false;
  try {
    const tok = await window.sc.session.token();
    if (tok.token) {
      state.authToken = tok.token;
      return tok.token;
    }
    if (tok.retry) {
      uploadTokenTransient = true;
      void revalidateSession(true);
      return null;
    }
  } catch {
    // The token IPC itself failed — that says nothing about the session, so
    // treat it like a transient failure rather than asking for a new login.
    uploadTokenTransient = true;
    return null;
  }
  const r = await window.sc.authenticate();
  if (r.ok && r.accessToken) {
    state.authToken = r.accessToken;
    void refreshConnection();
    return r.accessToken;
  }
  return null;
}

function setConnBusy(busy: boolean): void {
  const btn = $('#conn-connect') as HTMLButtonElement | null;
  if (btn) btn.disabled = busy;
}

// Inline line icons (Tabler set, MIT). The renderer CSP blocks CDN webfonts,
// so icons ship as inline SVG — they inherit `currentColor` + size from CSS.
const IC_CLOUD =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.657 18c-2.572 0 -4.657 -2.007 -4.657 -4.483c0 -2.475 2.085 -4.482 4.657 -4.482c.393 -1.762 1.794 -3.2 3.675 -3.773c1.88 -.572 3.956 -.193 5.444 1c1.488 1.19 2.162 3.007 1.77 4.769h.99c1.913 0 3.464 1.56 3.464 3.483c0 1.921 -1.551 3.481 -3.465 3.481h-11.878"/></svg>';
const IC_REFRESH =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/></svg>';
const IC_LOGOUT =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 8v-2a2 2 0 0 0 -2 -2h-7a2 2 0 0 0 -2 2v12a2 2 0 0 0 2 2h7a2 2 0 0 0 2 -2v-2"/><path d="M9 12h12l-3 -3"/><path d="M18 15l3 -3"/></svg>';
const IC_RING =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M7 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 6m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M7 8l0 8"/><path d="M9 18h6a2 2 0 0 0 2 -2v-5"/><path d="M14 14l3 -3l3 3"/></svg>';

/** The uploader's last update failure (code only), null once a check succeeds. */
let updateErrorCode: 'unknown-build' | 'offline' | 'server' | 'not-installed' | 'other' | null = null;
/** Parts of the current game build the server still lacks (display names), null = none known. */
let openPartsText: string | null = null;

function setOpenParts(keys: readonly SubthemeKey[] | null | undefined): void {
  openPartsText = keys && keys.length ? keys.map((k) => subthemeName(k)).join(', ') : null;
  paintConnection();
}

/** "4.10.3 · Build 13165946" — the one way a game identity is shown. */
function identityText(version: string | null | undefined, build: string | null | undefined): string {
  const v = version || '?';
  const b = String(build ?? '').trim();
  return b ? `${v} · ${t('conn.build', { n: b })}` : v;
}

/**
 * Local game build vs. the server's codex for the same channel. `ok` = same
 * patch and build and nothing open; `warn` = the server differs, lacks the
 * channel, or parts are still open; `none` = nothing to compare yet.
 */
function compareServerState(): {
  tone: 'ok' | 'warn' | 'none';
  channel: string | null;
  local: { version: string; build: string | null } | null;
  same: boolean;
  openParts: string | null;
} {
  const snap = conn.snapshot;
  const serverTag = snap?.channels[0]?.channel.toUpperCase();
  const localCh = state.channels.find((c) => c.channel === serverTag && c.version) ?? state.channels.find((c) => c.version);
  if (!localCh?.version) {
    return { tone: 'none', channel: null, local: null, same: false, openParts: openPartsText };
  }
  const local = { version: localCh.version, build: localCh.buildNumber ?? null };
  const server = snap?.channels.find((c) => c.channel.toLowerCase() === localCh.channel.toLowerCase());
  if (!snap) return { tone: 'none', channel: localCh.channel, local, same: false, openParts: openPartsText };
  const same =
    !!server &&
    server.patchVersion === local.version &&
    (!local.build || !server.buildNumber || String(server.buildNumber) === String(local.build));
  const tone = same && !openPartsText ? 'ok' : 'warn';
  return { tone, channel: localCh.channel, local, same, openParts: openPartsText };
}

/**
 * Compact, single-row web-connection bar. One line carries everything:
 * a live status dot, the identity (email when signed in, a connect CTA
 * otherwise), the server-catalog chips + freshness, and the action cluster
 * (release-ring picker + refresh + sign-out as icon buttons). A running sync
 * swaps the middle for a thin progress bar; persist/error notes stack below.
 *
 * The ring picker used to live buried on the Configure view — it now rides
 * here so it is reachable on every screen (role-gated: admin→3, collab→2 rings).
 */
function paintConnection(): void {
  const s = conn.status;
  const snap = conn.snapshot;

  let pillCls = 'offline';
  let pillText = t('session.offline');
  if (!conn.resolved) {
    pillCls = 'pending';
    pillText = t('session.checking');
  } else if (s?.connected) {
    pillCls = 'online';
    pillText = t('session.connected');
  } else if (s?.needsReconnect) {
    pillCls = 'warn';
    pillText = t('session.expired');
  } else if (s?.retrying) {
    pillCls = 'pending';
    pillText = t('session.retrying');
  }

  // Compact top-strip chip: connection dot + the channel as a traffic light
  // (green = the server has this game build complete, yellow = it differs or
  // parts are still open) + a warning dot while the uploader cannot update.
  // No email and no patch number here: both live in the popover, which explains
  // the colour. Always painted, independent of whether the popover is open.
  const cmp = compareServerState();
  const chip = $('#connection-chip');
  if (chip) {
    const tag = cmp.channel ?? snap?.channels[0]?.channel.toUpperCase() ?? null;
    const label = s?.connected && tag ? '' : `<span class="conn-chip-state">${escapeHtml(pillText)}</span>`;
    const tagHtml = tag
      ? `<span class="conn-chip-tag conn-chip-tag--${cmp.tone}">${escapeHtml(tag.toUpperCase())}</span>`
      : '';
    const badge = updateErrorCode ? '<span class="conn-chip-badge" aria-hidden="true"></span>' : '';
    const summary = [
      s?.connected ? (s.email ?? '') : pillText,
      cmp.local ? `${cmp.channel} ${identityText(cmp.local.version, cmp.local.build)}` : '',
      cmp.tone === 'ok' ? t('conn.stateOk') : cmp.tone === 'warn' ? t('conn.stateWarn') : '',
      updateErrorCode ? t('update.errorTitle') : '',
    ]
      .filter(Boolean)
      .join(' · ');
    chip.innerHTML = `<span class="conn-dot conn-dot--${pillCls}"></span>${label}${tagHtml}${badge}`;
    chip.setAttribute('aria-label', summary);
    chip.setAttribute('data-tip', summary);
  }

  // Detail body only exists while the popover is open (see connection-popover.ts).
  const mount = document.getElementById('connection-popover-body');
  if (!mount) return;

  // Left cluster: email when signed in, otherwise a short state + connect CTA.
  let idBlock: string;
  if (s?.connected) {
    idBlock = `<span class="conn-email" data-tip="${escapeHtml(s.email ?? '')}" data-tip-tier="label">${escapeHtml(s.email ?? '')}</span>`;
  } else if (s?.retrying && sessionRetryAttempt < SESSION_RETRY_OFFER_CONNECT_AFTER) {
    idBlock = `<span class="conn-state">${pillText}</span>`;
  } else if (conn.resolved) {
    const label = s?.needsReconnect || s?.retrying
      ? t('session.reconnect')
      : t('session.connect');
    idBlock = `<span class="conn-state">${pillText}</span>
        <button id="conn-connect" type="button" class="btn btn-primary btn-sm">${label}</button>`;
  } else {
    idBlock = `<span class="conn-state">${pillText}</span>`;
  }

  // Second row: server-catalog chips + freshness (only when connected + not
  // syncing). It used to share the identity row, where the narrow popover
  // pushed the nowrap chip over the freshness text — on its own row the chips
  // can wrap and the email + actions keep one clean line.
  // Rows: the local game build, every server channel (the matching one with
  // "✓ gleich" / "⚠ anderer Stand"), the entry count with its freshness, and —
  // as the reason for a yellow light — the parts still open.
  let serverBlock = '';
  if (s?.connected && !conn.syncing) {
    if (snap) {
      const tagCell = (ch: string): string =>
        `<span class="conn-chtag conn-chtag--${escapeHtml(ch.toLowerCase())}">${escapeHtml(ch.toUpperCase())}</span>`;
      const rows: string[] = [];
      if (cmp.local && cmp.channel) {
        rows.push(
          `<tr><th scope="row">${t('conn.local')}</th><td>${tagCell(cmp.channel)} ${escapeHtml(identityText(cmp.local.version, cmp.local.build))}</td><td></td></tr>`,
        );
      }
      for (const c of snap.channels) {
        const isCompared = !!cmp.channel && c.channel.toLowerCase() === cmp.channel.toLowerCase() && !!cmp.local;
        const verdict = isCompared
          ? cmp.same
            ? `<span class="conn-cmp conn-cmp--ok">✓ ${t('conn.same')}</span>`
            : `<span class="conn-cmp conn-cmp--warn">⚠ ${t('conn.differs')}</span>`
          : '';
        rows.push(
          `<tr><th scope="row">${t('conn.server')}</th><td>${tagCell(c.channel)} ${escapeHtml(identityText(c.patchVersion, c.buildNumber))}</td><td>${verdict}</td></tr>`,
        );
      }
      const counted = (cmp.channel && snap.channels.find((c) => c.channel.toLowerCase() === cmp.channel!.toLowerCase())) ?? snap.channels[0];
      if (counted) {
        rows.push(
          `<tr><th scope="row">${t('conn.entries')}</th><td>${t('conn.entryCount', { n: counted.entityTotal.toLocaleString() })}</td><td><span class="conn-fresh">${t('sync.lastSynced', { when: relTime(snap.syncedAt) })}</span></td></tr>`,
        );
      }
      if (cmp.openParts) {
        rows.push(
          `<tr class="conn-row-open"><th scope="row">${t('conn.open')}</th><td colspan="2">${escapeHtml(cmp.openParts)}</td></tr>`,
        );
      }
      serverBlock = snap.channels.length
        ? `<table class="conn-table">${rows.join('')}</table>`
        : `<div class="conn-server"><span class="conn-srv-ico" aria-hidden="true">${IC_CLOUD}</span><span class="conn-empty">${t('sync.empty')}</span></div>`;
    } else {
      serverBlock = `
        <div class="conn-server"><span class="conn-fresh">${t('sync.idle')}</span></div>`;
    }
  }

  // Right cluster: refresh + sign-out icon buttons. The update-ring picker
  // moved into the ⚙ Settings dialog (role-gated there, --sc-accent-hot).
  let actions = '';
  if (s?.connected) {
    actions = `
      <button id="conn-sync" type="button" class="conn-icon-btn" data-tip="${t('sync.refresh')}" aria-label="${t('sync.refresh')}">${IC_REFRESH}</button>
      <button id="conn-signout" type="button" class="conn-icon-btn" data-tip="${t('session.signOut')}" aria-label="${t('session.signOut')}">${IC_LOGOUT}</button>`;
  }

  // A running sync replaces the middle with a thin labelled progress bar.
  const syncBar = conn.syncing
    ? `<div class="conn-syncbar">
        <div class="conn-syncbar-head"><span>${t('sync.syncing')}</span><span class="conn-pct">${conn.syncPct}%</span></div>
        <div class="progress-bar"><span style="width:${conn.syncPct}%"></span></div>
      </div>`
    : '';

  const persistNote =
    s && !s.canPersist
      ? `<div class="conn-persist-note">${t('session.noPersist')}</div>`
      : '';
  const errorRow = conn.error ? `<div class="conn-error">${escapeHtml(connErrorText(conn.error))}</div>` : '';
  // The uploader's own update failure: a translated sentence and the way out,
  // never the raw HttpError (that stays in main.log).
  const updateRow = updateErrorCode
    ? `<div class="conn-update-err" role="status">
        <p><strong>${t('update.errorTitle')}</strong> ${t(`updateErrors.${updateErrorCode}`)}</p>
        <div class="conn-update-acts">
          <button id="conn-upd-download" type="button" class="btn btn-primary btn-sm">${t('update.downloadLatest')}</button>
          <button id="conn-upd-log" type="button" class="btn-link">${t('run.logTitle')}</button>
        </div>
      </div>`
    : '';

  mount.innerHTML = `
    <div class="conn-card conn-card--${pillCls}">
      <div class="conn-bar">
        <span class="conn-dot conn-dot--${pillCls}" data-tip="${escapeHtml(pillText)}" data-tip-tier="label"></span>
        <div class="conn-idwrap">${idBlock}</div>
        <span class="conn-spacer"></span>
        <div class="conn-actions">${actions}</div>
      </div>
      ${serverBlock}
      ${syncBar}
      ${persistNote}
      ${errorRow}
      ${updateRow}
    </div>
  `;

  $('#conn-upd-download')?.addEventListener('click', () => void window.open(DOWNLOAD_PAGE_URL));
  $('#conn-upd-log')?.addEventListener('click', () => {
    if (!isLogDrawerOpen()) toggleLogDrawer();
  });
  $('#conn-connect')?.addEventListener('click', () => void connectNow());
  $('#conn-signout')?.addEventListener('click', () => void signOutNow());
  $('#conn-sync')?.addEventListener('click', () => {
    // The refresh button also asks for a newer uploader: bypasses the 2 min
    // navigation throttle (the main process still skips a running download).
    lastAutoUpdateCheckAt = Date.now();
    window.sc.update.checkSilent();
    void autoSync();
  });
}

type UpdateEvent =
  | { type: 'checking' }
  | { type: 'available'; version: string; releaseDate?: string; notes?: string | null; supersedes?: string }
  | { type: 'not-available'; currentVersion: string }
  | { type: 'progress'; pct: number; bytesPerSecond?: number; transferred?: number; total?: number }
  | { type: 'downloaded'; version: string }
  | { type: 'manual'; currentVersion: string; latestVersion: string }
  | { type: 'error'; code: 'unknown-build' | 'offline' | 'server' | 'not-installed' | 'other' }
  | { type: 'install-state'; state: InstallNoticeState; version: string };

// Public download page — opened for portable builds that can't self-update.
// window.open is intercepted by the main process' setWindowOpenHandler and
// routed through shell.openExternal (opens in the default browser, no in-app window).
const DOWNLOAD_PAGE_URL = 'https://versecompanion-alpha.vercel.app/apps/uploader';

// Update checks ride on navigation instead of a manual button: every view
// transition (opening the uploader, moving to the next step, …) triggers a
// silent check via render() → maybeAutoCheckUpdate(). No user interaction, no
// error banner — outcomes surface through the auto-update banner / manual hint.
const AUTO_UPDATE_CHECK_THROTTLE_MS = 2 * 60 * 1000;
let lastAutoUpdateCheckAt = 0;
// Mirrors the last event type seen via onUpdateEvent, so navigation checks can
// skip while an update is already checking/downloading/staged.
let lastUpdateType: UpdateEvent['type'] | null = null;

function maybeAutoCheckUpdate(): void {
  if (lastUpdateType === 'checking' || isUpdateBusyType(lastUpdateType)) return;
  const now = Date.now();
  if (now - lastAutoUpdateCheckAt < AUTO_UPDATE_CHECK_THROTTLE_MS) return;
  lastAutoUpdateCheckAt = now;
  window.sc.update.checkSilent();
}

function isUpdateBusyType(type: UpdateEvent['type'] | null): boolean {
  return type === 'available' || type === 'progress' || type === 'downloaded';
}

// Routes update events: the portable 'manual' hint lives on the Discover
// (first) screen only (state + paintManualBanner); every other state uses the
// persistent shell banner.
function onUpdateEvent(ev: UpdateEvent): void {
  lastUpdateType = ev.type;
  // An update failure shows as the chip's warning dot + a note in its popover;
  // any later answer from the feed clears it.
  const nextError = ev.type === 'error' ? ev.code : ev.type === 'checking' || ev.type === 'install-state' ? updateErrorCode : null;
  if (nextError !== updateErrorCode) {
    updateErrorCode = nextError;
    paintConnection();
  }
  if (ev.type === 'manual') {
    state.manualUpdate = { currentVersion: ev.currentVersion, latestVersion: ev.latestVersion };
    state.manualUpdateDismissed = false; // a freshly-published newer version re-shows the hint
    paintManualBanner();
    launchCountdown.setUpdateGate(updateGateOf(ev));
    return;
  }
  if (ev.type === 'downloaded') stagedVersionSeen = ev.version;
  launchCountdown.setUpdateGate(updateGateOf(ev));
  paintUpdateBanner(ev);
}

// Markup for the dismissible "new version available" banner on the Discover
// screen. Caller decides whether to render it (state.manualUpdate set + not
// dismissed).
export function renderDiscoverUpdateBanner(): string {
  const u = state.manualUpdate;
  if (!u) return '';
  const msg = t('update.manual', { version: u.latestVersion });
  return `
    <div class="discover-update" id="discover-update">
      <span class="discover-update-text">${escapeHtml(msg)}</span>
      <button id="du-download" type="button" class="btn btn-sm">${t('update.openDownload')}</button>
      <button id="du-dismiss" type="button" class="discover-update-close" data-tip="${t('common.dismiss')}" aria-label="${t('common.dismiss')}">✕</button>
    </div>`;
}

export function wireDiscoverUpdateBanner(): void {
  $('#du-download')?.addEventListener('click', () => void window.open(DOWNLOAD_PAGE_URL));
  $('#du-dismiss')?.addEventListener('click', () => {
    state.manualUpdateDismissed = true;
    $('#discover-update')?.remove();
  });
}

// Inject/remove the Discover banner in place (the manual event usually arrives
// a few seconds after launch, once the user is already on the first screen).
function paintManualBanner(): void {
  const existing = $('#discover-update');
  const show = state.view === 'discover' && !!state.manualUpdate && !state.manualUpdateDismissed;
  if (!show) {
    existing?.remove();
    return;
  }
  if (existing) return; // already visible
  const view = document.querySelector('#app .view');
  if (!view) return;
  view.insertAdjacentHTML('afterbegin', renderDiscoverUpdateBanner());
  wireDiscoverUpdateBanner();
}

// The last update event, so a language switch can repaint the banner in place.
let lastUpdateEvent: UpdateEvent | null = null;

/**
 * Python `log` events into the transcript, so the copied log is not nearly empty
 * during a run. warn/error always; info only up to PY_LOG_INFO_CAP lines per
 * build (the builds log per entity - thousands of DOM rows otherwise), with one
 * notice at the moment the cap is first hit.
 */
const PY_LOG_INFO_CAP = 150;
function forwardPyLog(budget: LogBudget, ev: { message?: string; level?: string }): void {
  if (!ev.message) return;
  const lvl = ev.level === 'error' || ev.level === 'warn' ? ev.level : 'info';
  if (budget.take(lvl)) {
    drawerAppendLog(ev.message, lvl);
  } else if (budget.dropped === 1) {
    drawerAppendLog(t('run.logTruncated'), 'info');
  }
}

/** Version whose installer is staged (renderer view), for banner states that keep it. */
let stagedVersionSeen: string | null = null;

function paintUpdateBanner(ev: UpdateEvent): void {
  lastUpdateEvent = ev;
  if (ev.type === 'downloaded') stagedVersionSeen = ev.version;
  else if (ev.type === 'checking' || ev.type === 'not-available' || ev.type === 'available') stagedVersionSeen = null;
  const banner = $('#update-banner');
  const text = $('#update-banner-text');
  const action = $('#update-banner-action') as HTMLButtonElement | null;
  if (!banner || !text || !action) return;
  banner.classList.remove('update-banner-error');
  action.hidden = true;
  action.disabled = false;
  action.onclick = null;

  const m = bannerModel(ev as BannerInput);
  if (!m.visible || launchCountdown.kind === 'update') {
    banner.classList.add('hidden');
    return;
  }
  text.textContent = t(m.textKey, m.params);
  banner.classList.remove('hidden');
  if (m.tone === 'error') banner.classList.add('update-banner-error');
  if (!m.button) return;
  action.textContent = t(m.button.labelKey);
  action.disabled = m.button.disabled;
  action.hidden = false;
  action.onclick = m.button.action === 'cancel' ? () => void window.sc.update.cancelInstall() : () => void onInstallClick();
}

/**
 * Install click: answer at once (locked button + "preparing"), then let the
 * main process's install-state events drive the banner. A hung or failed IPC
 * lands back on a readable state with the button enabled again.
 */
async function onInstallClick(): Promise<void> {
  const version = stagedVersionSeen ?? '';
  const show = (state: InstallNoticeState): void =>
    paintUpdateBanner({ type: 'install-state', state, version });
  show('preparing');
  try {
    const reply = await Promise.race([
      window.sc.update.install(),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error('timeout')), INSTALL_REPLY_TIMEOUT_MS)),
    ]);
    if (!reply.ok) show('failed');
    // ok: the main process now broadcasts preparing / waiting / closing.
  } catch {
    show('failed');
  }
}

// Derive the favicon from the single inline header logo so the SCC monogram is
// defined in exactly one place (index.html). Electron windows have no tab strip,
// so this is mostly cosmetic — but it guarantees favicon and header logo can
// never drift apart, and keeps the renderer free of a second logo copy.
function applyBranding(): void {
  const logo = document.querySelector('svg.logo');
  if (!logo) return;
  const svg = new XMLSerializer().serializeToString(logo);
  const href = 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  let link = document.querySelector('link[rel="icon"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.type = 'image/svg+xml';
  link.href = href;
}

function paintEnv(env: ToolEnv): void {
  const vtag = $('#version-tag');
  if (vtag) vtag.textContent = `v${env.toolVersion}`;
  const env_line = $('#env-line');
  if (env_line) env_line.textContent = `${env.platform} · ${env.releaseTokenFingerprint}`;
}

export function setStatus(msg: string): void {
  setBottomStatus(msg);
}

/**
 * Whether stepping back is possible from the current view. Decided by the work
 * actually in flight, not by the view: an Upload card whose job was discarded
 * (or never started) must not trap the operator, while a running extraction
 * or upload keeps "back" an explicit, confirmed abort.
 */
function canGoBack(): boolean {
  return isPipelineView() && !extractRunning && !uploadRunning && !resumeInFlight;
}

/** One step back: always to Install — a new run starts there. */
function goBack(): void {
  if (!canGoBack()) return;
  state.view = 'discover';
  render();
}

/** Repaint the chevrons + Upload back button after in-flight work started or ended. */
function paintNav(): void {
  paintChevrons(canGoBack(), state.view === 'discover');
  const back = $('#btn-upload-back') as HTMLButtonElement | null;
  if (back) back.hidden = !canGoBack();
  const cancel = $('#btn-cancel-extract') as HTMLButtonElement | null;
  if (cancel) cancel.hidden = !extractRunning;
  const retry = $('#btn-retry-extract') as HTMLButtonElement | null;
  if (retry) retry.hidden = !(lastExtractFailure && canGoBack() && state.runPlan);
}

function render(): void {
  const app = $('#app');
  if (!app) return;
  // Every navigation is a natural moment to check for updates + re-validate the
  // session (both throttled), so a stale login is caught before the user acts.
  maybeAutoCheckUpdate();
  void revalidateSession();

  const step = viewToStep(state.view);
  paintStepRail({ current: step, activePct: lastOverallPct });
  paintNav();
  paintConnection();

  // Direction-aware slide: `.step-enter` is re-applied (remove → reflow →
  // add) on every render so the 200 ms entrance animation restarts, sliding
  // "back" when the new step is earlier in STEP_ORDER.
  const stepIdx = STEP_ORDER.indexOf(step);
  const goingBack = stepIdx < lastStepIdx;
  lastStepIdx = stepIdx;
  app.classList.remove('step-enter', 'dir-back');
  void app.offsetWidth; // restart the animation
  app.classList.add('step-enter');
  if (goingBack) app.classList.add('dir-back');

  switch (state.view) {
    case 'discover':
      endRunEta(false);
      app.innerHTML = InstallStep.renderInstall();
      InstallStep.wireInstall();
      break;
    case 'codex':
    case 'silhouettes':
    case 'models':
      app.innerHTML = renderPipeline(state.view);
      wirePipeline(state.view);
      break;
    case 'done':
      endRunEta(true);
      app.innerHTML = DoneStep.renderDone();
      DoneStep.wireDone();
      break;
  }
}

/** The steps a run walks for the duration estimate — subthemes already current are left out. */
function etaPlan(): RunStepKey[] {
  const skip = new Set<SubthemeKey>(state.subthemePlan?.skip ?? []);
  return RUN_STEP_KEYS.filter((s) => !(s === 'silhouettes' && skip.has('silhouettes')) && !(s === 'models' && skip.has('hulls')));
}

/** Overall extract/upload percentage, mirrored for the step-rail's fill segment. */
let lastOverallPct = 0;
/** Every overall-percentage update also moves the rail's fill segment live. */
function noteOverallPct(pct: number): void {
  lastOverallPct = pct;
  setStepRailFill(pct);
  noteRunEta(state.view, pct);
}
/** Previous step index — drives the slide direction (forward vs. back). */
let lastStepIdx = 0;

/**
 * The ONLY entry point into a run — called by the Install step's Start button
 * (via `startRunFromInstall`) AND by `maybeAutoRun`. Never a side effect of rendering: `render()` just
 * mounts the Extract card; the actual sidecar spawn happens right after, once
 * the DOM it paints into exists.
 */
export async function startRun(plan: RunPlan): Promise<void> {
  noteInstallPath(state.channels.find((c) => c.selected)?.dataP4kPath);
  // A self-started run begins on the ⚙ sentence's preset; the operator's own
  // run on the dock's persisted limits (undoing such a preset if one is left).
  if (plan.unattended) await applyAutoRunPreset();
  else await window.sc.resources.restoreOperator().catch(() => undefined);
  state.runPlan = plan;
  currentRun.automatic = plan.unattended;
  state.whenDone = plan.whenDone;
  setRunSizeBytes(state.channels.find((c) => c.selected)?.sizeBytes ?? 0);
  beginRunEta();
  // A fresh run: every row of every step starts open again.
  state.lastResult = null;
  state.extractDone = false;
  resetStages();
  resetLog();
  resetUploadCategories();
  clearUploadFeedback();
  lastExtractFailure = null;
  state.view = 'codex';
  render();
  if (await runRealExtract()) await continueAfterExtract();
}

/** Done step's "Neuen Lauf starten" — back to Install with run state reset. */
export function resetForNewRun(): void {
  state.lastResult = null;
  state.extractDone = false;
  state.skinResult = null;
  state.skinUploadStatus = null;
  state.doneParts = emptyDoneParts();
  state.runPlan = null;
  state.subthemePlan = null;
  state.forceAll = false;
  state.whenDone = state.settings?.whenDoneLast ?? 'nothing';
  state.view = 'discover';
  noteOverallPct(0);
  render();
}

// ============= Install step helpers (used by steps/install.ts) =============

/**
 * The Install step's Start: straight into the extraction. There is no setup
 * step in between any more — "when done" is a chip on the run cards, the
 * resource limits live in the dock; both stay changeable while it runs.
 */
export async function startRunFromInstall(): Promise<void> {
  // A run reads exactly one install — with none picked, Start would be a
  // silent no-op, so say so here instead.
  const channel = state.channels.find((c) => c.selected);
  if (!channel) {
    showSnackbar(t('discover.pickOne'), 'warn');
    return;
  }
  if (!state.settings) return;
  const plan = buildRunPlan({
    channel: channel.channel as 'LIVE' | 'PTU' | 'EPTU' | 'TECH-PREVIEW',
    settings: state.settings,
    signedIn: Boolean(state.authToken),
    whenDone: state.whenDone,
  });
  await startRun(plan);
}

export function isConnected(): boolean {
  return Boolean(conn.status?.connected);
}

export function connSnapshotFor(channel: string): ConnChannelState | null {
  const tag = channel.toLowerCase();
  return conn.snapshot?.channels.find((c) => c.channel.toLowerCase() === tag) ?? null;
}

/** The Install step's "Fortsetzen" resumable-job action — jumps into Upload. */
export async function jumpToResumeUpload(): Promise<void> {
  state.view = resumeStep();
  render();
  if (await ensureResultForResume()) void doResumeUpload();
}

// ============= View: Configure =============

/**
 * Main resolves 'auto' to a ring whenever the role is fetched — re-read it so
 * the ⚙ chip names the ring that is actually followed.
 */
async function refreshAutoRing(): Promise<void> {
  try {
    const next = await window.sc.settings.get();
    if (state.settings && next) state.settings = { ...state.settings, autoRing: next.autoRing };
  } catch {
    /* keep the last known settings */
  }
}

/** Channels the current role may pick (highest first). Empty = no picker. */
export function allowedChannels(): Array<'alpha' | 'beta' | 'stable'> {
  switch (state.role) {
    case 'admin':
      return ['alpha', 'beta', 'stable'];
    case 'collaborator':
      return ['beta', 'stable'];
    default:
      return [];
  }
}

// The update-channel picker moved out of Configure into the always-visible
// connection bar (see paintConnection). `allowedChannels()` above is shared.

/**
 * The run's ⏻ "when done" chip in the card heads — changeable while the run
 * is going. How much of the PC a run may take lives in the resource dock at
 * the bottom of the window (`resource-dock.ts`).
 */
function runChipsHtml(): string {
  const wd = state.runPlan?.whenDone ?? state.whenDone;
  return `<div class="run-chips">
      ${whenDoneChipHtml(wd)}
    </div>`;
}

function wireRunChips(): void {
  wireWhenDoneChip({
    get: () => state.runPlan?.whenDone ?? state.whenDone,
    set: (next) => {
      state.whenDone = next;
      if (state.runPlan) state.runPlan = { ...state.runPlan, whenDone: next };
      // Remembered for the next run — except "PC herunterfahren".
      const prev = state.settings?.whenDoneLast ?? 'nothing';
      const keep = rememberedWhenDone(next, prev);
      if (keep !== prev) {
        void window.sc.settings
          .patch({ whenDoneLast: keep })
          .then((s) => {
            state.settings = s;
          })
          .catch(() => undefined);
      }
    },
  });
}

/** Wraps `openSettingsDialog` with the renderer's live context. */
export function openAppSettingsDialog(): void {
  openSettingsDialog({
    getSettings: () => state.settings,
    patch: (partial) => window.sc.settings.patch(partial),
    setTelemetry: (enabled) => window.sc.settings.setTelemetry(enabled),
    getRole: () => state.role,
    allowedChannels,
    onSettingsChanged: (next) => {
      state.settings = next;
    },
    onLocaleChanged: () => {
      render();
      if (lastUpdateEvent) paintUpdateBanner(lastUpdateEvent);
      repaintCountdownBanner();
      repaintResourceDock();
      paintConnection();
      pushTrayLabels();
    },
  });
}

// ============= Pipeline views: Metadaten · Silhouetten · 3D-Modelle =============
//
// A run is cut vertically. Each step is one screen that takes ONE topic from
// the game files all the way onto the server before the next one starts:
//
//   Codex        extract the game data → bundle → codex entries (goes live)
//   Silhouetten  build the outlines     → send them to that codex build
//   3D-Modelle   build the ship models  → upload them
//
// So the heavy local work comes in three separate blocks instead of one long
// one, and each topic is on the website as soon as its own step is through.

function renderPipeline(step: PipelineStep): string {
  const n = PIPELINE_STEPS.indexOf(step) + 1;
  const codex = step === 'codex';
  return `
    <div class="view step-run step-pipeline step-${step}">
      <section class="card upload-card">
        <div class="upload-card-head">
          <div class="pipeline-title">
            <span class="pipeline-eyebrow">${t('pipeline.stepOf', { n, total: PIPELINE_STEPS.length })}</span>
            <h1>${t(`pipeline.step.${step}`)}</h1>
          </div>
          ${runChipsHtml()}
        </div>
        <p class="pipeline-intro">${t(`pipeline.intro.${step}`)}</p>
        <div id="reconnect-notice" class="reconnect-notice" hidden></div>
        <div id="resume-notice" class="reconnect-notice" hidden></div>
        ${stagesHtml(step)}
        ${progressCardHtml('pipe-progress', undefined, { compact: true })}
        ${codex ? categoryBarsHtml() : ''}
        <div id="auth-status" class="upload-status" hidden></div>
        <div class="log-line-row">
          <div class="log-lastline" id="log-lastline"></div>
          <button type="button" id="log-drawer-toggle" class="btn-link" data-tip="${t('run.logTitle')}" data-tip-key="Ctrl+L">${t('run.logTitle')}</button>
        </div>
        <div class="log-drawer" id="log-drawer" hidden>
          <div class="log-drawer-head">
            <span class="log-title">${t('run.logTitle')}</span>
            <button id="log-drawer-copy" type="button" class="btn btn-copy">${t('run.copyLog')}</button>
          </div>
          <div class="log-stream" id="log-drawer-body"></div>
        </div>
      </section>
      <p id="run-ready-note" class="run-ready-note" hidden></p>
      <div class="btn-row view-footer" id="upload-footer">
        <button type="button" id="btn-upload-back" class="btn" data-tip="${t('common.back')}" data-tip-key="Esc">${t('common.back')}</button>
        <button type="button" id="btn-cancel-extract" class="btn btn-danger-ghost" hidden data-tip="${t('run.cancel')}" data-tip-key="Esc">${t('run.cancel')}</button>
        <button type="button" id="btn-retry-extract" class="btn btn-primary" hidden>${t('run.retry')}</button>
        <button type="button" id="btn-start-upload" class="btn btn-primary" hidden data-tip-key="Enter"></button>
        <button type="button" id="btn-resume-upload" class="btn btn-primary" hidden data-tip="${t('upload.job.resumeAction')}" data-tip-key="Space">▶ ${t('upload.job.resumeAction')}</button>
        <button type="button" id="btn-pause-upload" class="btn" hidden data-tip="${t('upload.job.pause')}" data-tip-key="Space">⏸ ${t('upload.job.pause')}</button>
        <button type="button" id="btn-discard-upload" class="btn btn-danger-ghost" hidden>${t('upload.job.discard')}</button>
      </div>
      ${codex ? '<div id="upload-bundle-details"></div><div id="upload-result"></div>' : ''}
    </div>
  `;
}

// Progress-card controller for the currently-mounted step screen — created
// fresh on every `wirePipeline()` (i.e. every time a step screen is
// (re)rendered), read by the extract/upload sub-flows below.
let uploadProgress: ProgressController | null = null;
/** Release of the "work in flight" animation hold on the mounted card. */
let progressHold: (() => void) | null = null;

/**
 * Share of the step rail's segment per working row: the bar restarts at every
 * row, the rail fills across the whole step.
 */
const STAGE_SPAN: Record<StageKey, { from: number; width: number }> = {
  extract: { from: 0, width: 70 },
  bundle: { from: 70, width: 5 },
  entries: { from: 75, width: 25 },
  silBuild: { from: 0, width: 80 },
  silUpload: { from: 80, width: 20 },
  skinsBuild: { from: 0, width: 75 },
  skinsUpload: { from: 75, width: 25 },
};
let railStage: StageKey = 'extract';

/** Make `key` the running row; the bar restarts for it. */
function startStage(key: StageKey, meta = ''): void {
  railStage = key;
  setStage(key, 'active', meta);
  uploadProgress?.update({ overallPct: 0 });
}

/** Move the run onto `step`'s screen (no-op when it is already there). */
function goStep(step: PipelineStep): void {
  if (state.view === step) return;
  state.view = step;
  render();
}

function wirePipeline(step: PipelineStep): void {
  wireLogDrawer();
  replayLog();
  wireRunChips();
  // A new screen, a new card: the old controller's clocks stop with it.
  progressHold?.();
  progressHold = null;
  uploadProgress?.stop();
  noteOverallPct(0);
  uploadProgress = mountProgress('pipe-progress', {
    counterLabel,
    labels: progressLabels(),
    // The bar shows the running row; the rail fills across the whole step.
    onOverallPct: (pct) => noteOverallPct(STAGE_SPAN[railStage].from + (pct / 100) * STAGE_SPAN[railStage].width),
  });
  // Work that carries on from the previous screen keeps its card alive.
  if (extractRunning || uploadRunning) {
    uploadProgress.start();
    if (uploadRunning) progressHold = uploadProgress.hold();
  }
  if (step === 'codex') paintBundleDetails();
  $('#btn-start-upload')?.addEventListener('click', () => void doStartUpload());
  $('#btn-pause-upload')?.addEventListener('click', () => void doPauseUpload());
  $('#btn-resume-upload')?.addEventListener('click', () => void doResumeUpload());
  $('#btn-discard-upload')?.addEventListener('click', () => void doDiscardUpload());
  $('#btn-upload-back')?.addEventListener('click', () => goBack());
  $('#btn-retry-extract')?.addEventListener('click', () => retryExtract());
  if (step === 'codex') paintExtractFailure();
  $('#btn-cancel-extract')?.addEventListener('click', (e) => void cancelExtract(e.currentTarget as HTMLButtonElement));
  const note = $('#run-ready-note');
  if (note && state.extractDone && step === 'codex' && !uploadRunning) {
    note.textContent = t('run.bundleReady');
    note.hidden = false;
  }
  // Force a fresh session check on entry so a "re-authorise needed" hint shows
  // up-front here, not only after the upload attempt fails.
  paintReconnectNotice();
  void revalidateSession(true).then(paintReconnectNotice);
  // Surface an upload the last session left unfinished (paused, or killed
  // mid-run) so the operator can continue it instead of starting over.
  void refreshJobView();
}

/** The step screen a resume re-enters: the one owning the job's next stage. */
function resumeStep(): PipelineStep {
  switch (state.resumableJob?.resumeSummary?.activeStage) {
    case 'silhouettes':
      return 'silhouettes';
    case 'skins':
      return 'models';
    default:
      return 'codex';
  }
}

/** Space shortcut on a step screen — pause/resume, no-op otherwise. */
export function toggleUploadPauseResume(): void {
  if (!isPipelineView()) return;
  if (uploadRunning) void doPauseUpload();
  else if (state.resumableJob?.resumable) void doResumeUpload();
}

// The extraction finished: the Codex step's first row is done. With a live
// session (and a run plan that asked for it) the upload follows on its own;
// otherwise the footer offers it — `doStartUpload` signs in first if needed.
function markBundleReady(): void {
  const note = $('#run-ready-note');
  if (note) {
    note.textContent = t('run.bundleReady');
    note.hidden = false;
  }
  markCategoriesComplete();
  paintJobNotice();
}

async function cancelExtract(btn: HTMLButtonElement): Promise<void> {
  if (btn.disabled) return;
  const ok = await confirmLeave(extractRunning, 'confirm.leave.extract', '');
  if (!ok) return;
  // Flag first: main purges old extracts before the sidecar's first event
  // carries a job id, so a cancel in that window has nothing to address yet.
  // The flag makes the first event cancel it and keeps a result that lands
  // anyway from being adopted (and auto-uploaded) behind the operator's back.
  if (extractRunning) extractCancelled = true;
  if (currentExtractJobId) {
    // The abort can take a moment to land — say so and take the button out of
    // reach so a second click (or Esc) cannot fire it again.
    btn.disabled = true;
    btn.textContent = t('run.cancelling');
    try {
      await window.sc.extract.cancel(currentExtractJobId);
    } catch {
      /* best-effort */
    }
  }
  state.view = 'discover';
  render();
}

/** i18n key of the honest line for a continuation run (see `subthemes.cont*`). */
function continuationKey(cont: ContinuationPlan, how: 'reuse' | 'local'): string {
  const what = cont.steps.length === 2 ? 'Both' : cont.steps[0] === 'silhouettes' ? 'Sil' : 'Models';
  return `subthemes.cont${what}${how === 'reuse' ? 'Reuse' : 'Local'}`;
}

/**
 * A continuation never shows a step it does not run: the Metadaten rows
 * (bundle, entries) and whatever is not pending are marked skipped up front,
 * so no row flashes "running" for work that never starts.
 */
function markContinuationStages(cont: ContinuationPlan): void {
  setStage('bundle', 'skipped');
  setStage('entries', 'skipped');
  if (!cont.steps.includes('silhouettes')) {
    setStage('silBuild', 'skipped');
    setStage('silUpload', 'skipped');
  }
  if (!cont.steps.includes('hulls')) {
    setStage('skinsBuild', 'skipped');
    setStage('skinsUpload', 'skipped');
  }
}

/** Metadaten step, first row: read the game data out of the Data.p4k. Returns true on success. */
async function runRealExtract(): Promise<boolean> {
  const progress = uploadProgress;
  if (!progress) return false;
  const appendLog = (msg: string, level: LogLevel = 'info') => drawerAppendLog(msg, level);
  const countMap: Record<string, number> = {};
  // Planned totals per counter ("x von y") — announced by the sidecar's
  // classification pre-pass / the final value of one-shot counters.
  const expectedMap: Record<string, number> = {};

  resetCategoryBars();
  noteOverallPct(0);

  const channel = state.channels.find((c) => c.selected);
  if (!channel) {
    appendLog(t('run.noChannel'), 'error');
    return false;
  }
  // Started only past the early return above: that return sits outside the
  // try/finally that stops the meta ticker.
  progress.start();
  startStage('extract');

  // Per-tool extract-output dir — Electron's app.getPath('userData') would
  // be cleaner; for now use a sibling of the install path.
  const outDir = `${channel.installPath}/.sc-companion-extracts/${channel.channel}-${channel.version ?? 'unknown'}`;

  appendLog(`extracting ${channel.dataP4kPath}`);
  appendLog(`output → ${outDir}`);

  // Which subthemes does the server already hold for this exact build, made by
  // an uploader whose logic for them is unchanged? Those are left out below
  // (lib/subthemes.ts). Only asked when the run will upload — without a
  // session nothing is uploaded, so nothing can be skipped either.
  state.subthemePlan = null;
  state.continuation = null;
  if (state.runPlan?.uploadAfter && state.authToken) {
    const plan = await window.sc.subthemes.plan(
      {
        channel: channel.channel,
        patchVersion: channel.version ?? '',
        buildNumber: channel.buildNumber ?? '',
      },
      state.forceAll,
      currentRun.automatic,
    );
    state.subthemePlan = plan;
    const gaveUp = plan.gaveUp?.map((g) => g.part) ?? [];
    if (plan.reason === 'ledger') setOpenParts([...plan.pending, ...gaveUp]);
    if (gaveUp.length) appendLog(gaveUpText(plan.gaveUp), 'warn');
    refreshRunEta();
    const same = plan.skip.filter((k) => !gaveUp.some((g) => g === k));
    if (same.length) {
      appendLog(t('subthemes.skipping', { list: same.map(subthemeName).join(', ') }));
    }
    if (plan.reason === 'ledger' && planContinuation(plan.pending, true)) {
      // Only silhouettes and/or 3D hulls are open: the catalogue, bundle and
      // metadata are on the server. Continue from this build's extract on disk;
      // without one the extractor re-creates the manifests locally (below) —
      // either way nothing of the catalogue is read for upload again, no bundle,
      // no metadata, no new build row.
      const reused = await window.sc.autoRun
        .reuseExtract({
          installPath: channel.installPath,
          channel: channel.channel,
          buildNumber: channel.buildNumber ?? '',
          patchVersion: channel.version ?? '',
        })
        .catch(() => null);
      const cont = planContinuation(plan.pending, Boolean(reused))!;
      state.continuation = cont;
      markContinuationStages(cont);
      if (reused) {
        state.lastResult = reused;
        state.extractDone = true;
        appendLog(t(continuationKey(cont, 'reuse')), 'success');
        for (const key of ['extract', 'bundle', 'entries'] as const) setStage(key, 'skipped');
        tipStage('extract', t(continuationKey(cont, 'reuse')));
        progress.update({ indeterminate: false });
        progress.stop();
        return true;
      }
      appendLog(t(continuationKey(cont, 'local')));
      setStatus(t(continuationKey(cont, 'local')));
    }
    if (plan.reason === 'ledger' && plan.pending.length === 0) {
      // Same game build, nothing the uploader would now do differently — no
      // extraction, no upload. "Alles neu erzwingen" on the Install step overrides.
      const verdict = gaveUpText(plan.gaveUp) || t('subthemes.allCurrent');
      appendLog(verdict, gaveUp.length ? 'warn' : 'success');
      setStatus(verdict);
      for (const key of ['extract', 'bundle', 'entries', 'silBuild', 'silUpload', 'skinsBuild', 'skinsUpload'] as const) {
        setStage(key, 'skipped');
      }
      tipStage('extract', verdict);
      progress.update({ overallPct: 100, indeterminate: false });
      progress.stop();
      noteOverallPct(100);
      return false;
    }
  }

  const unsubscribe = window.sc.extract.onEvent((ev) => {
    const firstEvent = currentExtractJobId === null;
    currentExtractJobId = ev.jobId; // stable for the run; lets "abort" cancel it
    if (extractCancelled) {
      if (firstEvent) void window.sc.extract.cancel(ev.jobId).catch(() => undefined);
      return;
    }
    // Always the card mounted NOW: a language switch re-renders the screen.
    const p = uploadProgress ?? progress;
    switch (ev.type) {
      case 'pulse':
        // The sidecar's CPU heartbeat — keeps the bar's activity animation
        // honest through stretches where no counter moves.
        p.pulse(ev.busy ?? 0);
        return;
      case 'phase': {
        const label = phaseLabel(ev.phase ?? 'unknown');
        p.update({ phaseLabel: label, overallPct: ev.pct });
        setStageMeta('extract', label);
        if (ev.phase === 'validate' || ev.phase === 'bundle') markCategoriesComplete();
        appendLog(`▶ ${label}`);
        return;
      }
      case 'progress': {
        // Name the two long opaque stages so a multi-minute wait is explained
        // rather than looking hung (they emit pct but no current/total).
        const hint =
          ev.stage === 'open'
            ? t('run.hint.open')
            : ev.stage === 'datacore'
              ? t('run.hint.datacore')
              : '';
        p.update({
          overallPct: ev.pct,
          stageLabel: stageLabel(ev.stage ?? ''),
          current: ev.current,
          total: ev.total,
          detail: ev.detail,
          hint,
        });
        // The row carries the numbers like every other stage row ("n / total").
        if (typeof ev.current === 'number' && typeof ev.total === 'number' && ev.total > 0) {
          setStageMeta('extract', `${ev.current.toLocaleString()} / ${ev.total.toLocaleString()}`);
        }
        return;
      }
      case 'file':
        p.update({ overallPct: ev.pct });
        return;
      case 'count':
        if (ev.counter) {
          countMap[ev.counter.key] = Math.max(countMap[ev.counter.key] ?? 0, ev.counter.value);
          if (typeof ev.counter.expected === 'number') expectedMap[ev.counter.key] = ev.counter.expected;
          updateCategoryBars(countMap, expectedMap);
        }
        return;
      case 'log':
        appendLog(ev.message ?? '', ev.level ?? 'info');
        return;
      case 'warning':
        appendLog(ev.message ?? t('run.warningFallback'), 'warn');
        return;
      case 'done':
        p.update({ overallPct: 100, phaseLabel: phaseLabel('done'), stageLabel: '', detail: '', indeterminate: false, hint: '' });
        markCategoriesComplete();
        return;
      case 'error':
        p.update({ indeterminate: false });
        appendLog(ev.message ?? t('run.errorFallback'), 'error');
        return;
    }
  });

  extractRunning = true;
  extractCancelled = false;
  paintNav();
  try {
    const final = await window.sc.extract.start({
      p4kPath: channel.dataP4kPath,
      outDir,
      channel: channel.channel as 'LIVE' | 'PTU' | 'EPTU' | 'TECH-PREVIEW',
      patchVersion: channel.version ?? 'unknown',
      // From build_manifest.id; empty when the install does not carry one (the
      // server then files the build as 'desktop' and nothing is skipped).
      buildNumber: channel.buildNumber ?? '',
      // Always the full data set: what lands on the server must not depend on
      // which uploader ran or what it picked. Only the PC load is a choice.
      scope: { hdIcons: true, renderPngs: true, componentTree: true },
      toolVersion: (await window.sc.env()).toolVersion,
    });

    if (extractCancelled) {
      // Aborted by the operator — whatever came back is not theirs to upload.
      return false;
    }
    if (final.ok && final.result) {
      state.lastResult = final.result;
      state.extractDone = true;
      const totalEntities = Object.values(final.result.entity_counts)
        .reduce((a, b) => a + b, 0)
        .toLocaleString();
      const elapsed = fmtElapsed((uploadProgress ?? progress).elapsedMs());
      const summary = tOr(
        'run.doneSummary',
        `done — quality ${final.result.quality_score.toFixed(0)}/100, ${totalEntities} entities in ${elapsed}`,
        {
          score: final.result.quality_score.toFixed(0),
          entities: totalEntities,
          time: elapsed,
        },
      );
      appendLog(summary, 'success');
      const skipped = skippedRecordsText(final.result.skipped_records);
      if (skipped) appendLog(skipped, 'warn');
      setStage('extract', skipped ? 'warn' : 'done', totalEntities);
      tipStage('extract', [summary, skipped].filter(Boolean).join('\n'));
      return true;
    }
    return failExtract(final.error);
  } catch (err) {
    // An IPC failure (main gone, channel closed) must end in the same failed
    // state with a retry, not as an unhandled rejection under a spinning card.
    return failExtract(err instanceof Error ? err.message : String(err));
  } finally {
    extractRunning = false;
    currentExtractJobId = null;
    unsubscribe();
    const p = uploadProgress ?? progress;
    p.stop();
    p.update({ indeterminate: false });
    paintNav();
    paintJobNotice();
  }
}

/** The last failed extraction, as the sentence + next step the run card shows (null = none). */
let lastExtractFailure: { msg: string; detail: string } | null = null;

/** Paint the extraction failure (translated) and offer "Try again" next to Back. */
function paintExtractFailure(): void {
  if (!lastExtractFailure) return;
  setAuthStatus(`${t('run.fail.title')} — ${lastExtractFailure.msg}`, 'error', { detail: lastExtractFailure.detail });
  paintNav();
}

/** A failed extraction: raw text to the log, a sentence to the card, the row red. */
function failExtract(raw: string | undefined): false {
  const code = classifyExtractError(raw);
  const msg = t(`run.fail.${code}`);
  drawerAppendLog(raw ?? t('run.failedUnknown'), 'error');
  setStage('extract', 'failed');
  tipStage('extract', msg);
  lastExtractFailure = { msg, detail: raw ?? '' };
  paintExtractFailure();
  return false;
}

/** "Try again" after a failed extraction — the same plan, a fresh run. */
function retryExtract(): void {
  const plan = state.runPlan;
  if (!plan || extractRunning || uploadRunning) return;
  void startRun(plan);
}

/**
 * The run after a successful extraction: straight into the uploads when the
 * plan asked for it and a session is live — never an interactive browser
 * login unattended. Otherwise the footer's Start button offers it.
 */
async function continueAfterExtract(): Promise<void> {
  markBundleReady();
  if (state.runPlan?.uploadAfter && state.authToken) {
    drawerAppendLog(t('run.autoUploading'), 'info');
    await doStartUpload();
  }
}

// ============= Upload flow helpers =============

// Localized labels for the shared progress meta line (throughput / ETA / stall).
function progressLabels(): Partial<ProgressLabels> {
  return {
    still: t('progress.still'),
    eta: t('progress.eta'),
    perSec: t('progress.perSec'),
  };
}

// The always-visible macro position ("Schritt 2/3") the operator asked for.
// Fallback carries the numbers inline since tOr does not interpolate fallbacks.
function stepCounterLabel(step: number, total: number): string {
  return tOr('progress.step', `Schritt ${step}/${total}`, { n: step, total });
}

/**
 * The collapsible summary of the bundle being uploaded. Painted separately so a
 * resume after a restart — where the extraction result is rebuilt from the job
 * file only after the view is already on screen — fills it in instead of
 * leaving a "no extraction yet" placeholder under a running upload. With no
 * result there is nothing to summarise, so the block is simply absent.
 */
function paintBundleDetails(): void {
  const host = $('#upload-bundle-details');
  if (!host) return;
  const result = state.lastResult;
  if (!result) {
    host.innerHTML = '';
    return;
  }
  const counts = orderedCounts(result.entity_counts)
    .map(([k, v]) => `<li><strong>${counterLabel(k)}</strong> ${v.toLocaleString()}</li>`)
    .join('');
  host.innerHTML = `
    <details class="upload-bundle-details">
      <summary>${t('upload.bundle')}</summary>
      <ul class="bundle-meta">
        <li><strong>${t('upload.meta.channel')}</strong> ${result.channel}</li>
        <li><strong>${t('upload.meta.patch')}</strong> ${result.patch_version}</li>
        <li><strong>${t('upload.meta.build')}</strong> ${result.build_number || '—'}</li>
        <li><strong>${t('upload.meta.quality')}</strong> ${result.quality_score.toFixed(0)}/100</li>
      </ul>
      <ul class="entity-strip">${counts}</ul>
    </details>`;
}

// ============= Durable upload job (pause / resume / kill-recovery) =============

/** Pull the main process's job view and repaint the pause/resume affordances. */
async function refreshJobView(): Promise<void> {
  try {
    state.resumableJob = await window.sc.uploadJob.get();
  } catch {
    state.resumableJob = null;
  }
  state.uploadPaused = state.resumableJob?.state?.status === 'paused';
  paintJobNotice();
  noteRestartAfterUpdate(state.resumableJob?.restartedAfterUpdate ?? null);
}

/** Said once: an interrupted job was dropped because this uploader extracts differently. */
let restartNoted = false;
function noteRestartAfterUpdate(r: JobViewLike['restartedAfterUpdate']): void {
  if (!r || restartNoted) return;
  restartNoted = true;
  const msg =
    r.reason === 'extractor-changed' && r.changed.length
      ? t('upload.job.restartedAfterUpdate', { list: r.changed.map(subthemeName).join(', ') })
      : t('upload.job.restartedUnknownOrigin');
  drawerAppendLog(msg, 'warn');
  setStatus(msg);
}

// Turn the structured resume summary into a human, localized banner — e.g.
// "Unterbrochener Upload · Schritt 2/3: Bundle ✓ · Codex (Schritt 3/15) ·
//  3D-Skins offen — fortsetzen?" — so the operator sees exactly what is done and
// what a resume picks up, instead of the raw `catalog:codex_ships@1200` hint.
function formatResumeBanner(sum: ResumeSummaryLike): string {
  const stageName = (st: ResumeSummaryLike['stages'][number]['stage']): string =>
    st === 'bundle'
      ? tOr('upload.steps.bundle', 'Bundle')
      : st === 'catalog'
        ? tOr('upload.steps.codex', 'Metadaten')
        : st === 'silhouettes'
          ? t('pipeline.step.silhouettes')
          : tOr('upload.steps.skins', '3D-Skins');

  const parts = sum.stages.map((s) => {
    const name = stageName(s.stage);
    if (s.state === 'done') return `${name} ✓`;
    if (s.state === 'pending') return `${name} ${tOr('upload.job.stagePending', 'offen')}`;
    // Active stage — append the sub-position we have for the long stages.
    if (s.stage === 'catalog' && sum.catalog) {
      return `${name} (${stepCounterLabel(sum.catalog.step, sum.catalog.total)})`;
    }
    if (s.stage === 'skins' && typeof sum.skinsDone === 'number') {
      return `${name} (${tOr('upload.job.stageSkinsDone', `${sum.skinsDone} Schiffe fertig`, {
        count: sum.skinsDone,
      })})`;
    }
    return `${name} …`;
  });

  const macro = sum.macroStep != null ? stepCounterLabel(sum.macroStep, sum.macroTotal) : '';
  return tOr(
    'upload.job.resumeBannerRich',
    `Unterbrochener Upload · ${macro}: ${parts.join(' · ')} — fortsetzen?`,
    { macro, stages: parts.join(' · ') },
  );
}

/**
 * Paint the resume banner + button visibility from the job view.
 * Three mutually-exclusive shapes: idle (nothing), running (Pause offered),
 * resumable (banner + Resume/Discard).
 */
function paintJobNotice(): void {
  const notice = $('#resume-notice');
  const startBtn = $('#btn-start-upload') as HTMLButtonElement | null;
  const pauseBtn = $('#btn-pause-upload') as HTMLButtonElement | null;
  const resumeBtn = $('#btn-resume-upload') as HTMLButtonElement | null;
  const discardBtn = $('#btn-discard-upload') as HTMLButtonElement | null;
  if (!notice || !startBtn || !pauseBtn || !resumeBtn || !discardBtn) return;

  const job = state.resumableJob;
  const resumable = Boolean(job?.resumable);
  const running = uploadRunning;

  // No Pause during the browser sign-in: the upload session (and its pause
  // control) only exists once signed in, so a pause there was silently lost.
  pauseBtn.hidden = !running || uploadSigningIn;
  // A re-render mid-upload (language switch) mounts a fresh, enabled Start
  // button — it must not be able to launch a second, parallel upload.
  startBtn.disabled = running || extractRunning || !state.lastResult;
  // Without a session the button signs in first — say so on it.
  const startLabel = state.authToken ? t('upload.start') : `✓ ${t('run.bundleReadyCta')}`;
  startBtn.textContent = startLabel;
  startBtn.dataset.tip = state.authToken ? t('upload.intro') : t('run.bundleReadyCta');
  // A finished/paused run re-arms the button for the next one.
  if (!running) {
    pauseBtn.disabled = false;
    pauseBtn.textContent = `⏸ ${tOr('upload.job.pause', 'Pause')}`;
  }
  resumeBtn.hidden = !(!running && resumable);
  discardBtn.hidden = !(!running && resumable);
  // A resumable job makes "start over" the wrong default — hide it so the
  // operator resumes rather than silently re-uploading everything. Without an
  // extraction result there is nothing to start either (e.g. right after a
  // discarded job on a fresh launch): then "Zurück" is the way on.
  startBtn.hidden = running || extractRunning || resumable || !state.lastResult;
  paintNav();

  if (!running && resumable && job?.resumeSummary) {
    // The stage list shows where the paused run stands, not a row of "open".
    if (stageState('extract') === 'pending') setStage('extract', 'done');
    for (const s of job.resumeSummary.stages) {
      const key: StageKey =
        s.stage === 'catalog' ? 'entries' : s.stage === 'silhouettes' ? 'silUpload' : s.stage === 'skins' ? 'skinsUpload' : s.stage;
      if (s.stage === 'silhouettes' && s.state === 'done') setStage('silBuild', 'done');
      if (s.stage === 'skins' && s.state === 'done') setStage('skinsBuild', 'done');
      setStage(key, s.state === 'done' ? 'done' : s.state === 'pending' ? 'pending' : 'paused');
    }
    notice.textContent = formatResumeBanner(job.resumeSummary);
    notice.hidden = false;
  } else if (!running && resumable && job?.resumeHint) {
    // Fallback for an older main process that predates the structured summary.
    notice.textContent = t('upload.job.resumeBanner', { hint: job.resumeHint });
    notice.hidden = false;
  } else {
    notice.hidden = true;
  }
}

/** True while this renderer is actively driving the stages. */
let uploadRunning = false;
/** True while the upload waits on the browser sign-in (no session to pause yet). */
let uploadSigningIn = false;

/** True while a local P4K extraction is in flight (Run view). */
let extractRunning = false;
/** Job id of the in-flight extraction, so "back" can actually abort it. */
let currentExtractJobId: string | null = null;
/** The operator aborted the in-flight extraction — its result must not be adopted. */
let extractCancelled = false;

interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
}

/**
 * SCC-styled confirmation overlay. Resolves true if the operator confirms the
 * (destructive) action, false on cancel / Escape / backdrop click. Used to guard
 * a "back" navigation that would throw away a running extraction or upload
 * progress. Dynamic text is set via textContent (never innerHTML) so a channel
 * name or filename can't inject markup.
 */
function confirmDiscard(opts: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    document.getElementById('sc-modal-overlay')?.remove();

    // Hand focus back to whatever opened the dialog (e.g. "Verwerfen").
    const opener = document.activeElement as HTMLElement | null;
    const overlay = document.createElement('div');
    overlay.id = 'sc-modal-overlay';
    overlay.className = 'sc-modal-overlay';
    overlay.innerHTML = `
      <div class="sc-modal" role="alertdialog" aria-modal="true" aria-labelledby="sc-modal-title" aria-describedby="sc-modal-msg">
        <h2 class="sc-modal-title" id="sc-modal-title"></h2>
        <p class="sc-modal-msg" id="sc-modal-msg"></p>
        <div class="sc-modal-actions">
          <button type="button" class="btn sc-modal-cancel"></button>
          <button type="button" class="btn btn-danger sc-modal-confirm"></button>
        </div>
      </div>`;
    const q = <T extends HTMLElement>(sel: string): T => overlay.querySelector(sel) as T;
    q('#sc-modal-title').textContent = opts.title;
    q('#sc-modal-msg').textContent = opts.message;
    const cancelBtn = q<HTMLButtonElement>('.sc-modal-cancel');
    const confirmBtn = q<HTMLButtonElement>('.sc-modal-confirm');
    cancelBtn.textContent = opts.cancelLabel;
    confirmBtn.textContent = opts.confirmLabel;

    const close = (result: boolean): void => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (opener?.isConnected) opener.focus();
      resolve(result);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
    });
    cancelBtn.addEventListener('click', () => close(false));
    confirmBtn.addEventListener('click', () => close(true));

    document.body.appendChild(overlay);
    // Focus the SAFE default (cancel), so a stray Enter doesn't discard work.
    cancelBtn.focus();
  });
}

/**
 * Guard a "back" navigation. When leaving the view would forfeit in-flight work,
 * ask first via the SCC overlay; otherwise navigate straight away. `risk` is the
 * caller's judgement of whether anything is actually at stake.
 */
async function confirmLeave(risk: boolean, messageKey: string, fallbackMsg: string): Promise<boolean> {
  if (!risk) return true;
  return confirmDiscard({
    title: t('confirm.leave.title'),
    message: t(messageKey, {}) || fallbackMsg,
    confirmLabel: t('confirm.leave.confirm'),
    cancelLabel: t('confirm.leave.cancel'),
  });
}

/** A pause was resumed before the run stopped for it: the "Pausiere…" feedback is no longer true. */
function notePauseTakenBack(): void {
  const btn = $('#btn-pause-upload') as HTMLButtonElement | null;
  if (btn) {
    btn.disabled = false;
    btn.textContent = `⏸ ${tOr('upload.job.pause', 'Pause')}`;
  }
  uploadProgress?.update({ hint: '' });
  setAuthStatus(t('upload.job.resumed'), 'ok');
}

async function doPauseUpload(): Promise<void> {
  // Feedback FIRST, before awaiting the IPC. A pause can only take effect at the
  // next safe boundary, so the button has to say "heard you" immediately —
  // otherwise the operator clicks it, sees a card that keeps ticking, and
  // concludes it is broken.
  const btn = $('#btn-pause-upload') as HTMLButtonElement | null;
  if (btn?.disabled) return; // a pause is already on its way
  if (btn) {
    btn.disabled = true;
    btn.textContent = tOr('upload.job.pausingShort', 'Pausiere…');
  }
  const pausing = tOr('upload.job.pausing', 'Pausiere nach dem aktuellen Schritt…');
  setAuthStatus(pausing, 'warn');
  // Also on the progress card: that is where the operator's eyes are while a
  // long stage runs, and it is the surface that otherwise keeps counting up.
  uploadProgress?.update({ hint: pausing });
  state.resumableJob = await window.sc.uploadJob.pause();
}

/**
 * Make sure the upload flow has an extraction result to drive. `state.lastResult`
 * is only ever set by a finished extraction, so after the app was closed (or
 * updated, or killed) a resume had none — and `doStartUpload` returned before
 * doing anything, leaving the operator with a "Fortsetzen" button that did
 * nothing. Rebuild it from the durable job instead; when the extract itself is
 * gone, say so, because that is the one case a resume cannot recover from.
 */
async function ensureResultForResume(): Promise<boolean> {
  if (state.lastResult) return true;
  const r = await window.sc.uploadJob.rehydrate();
  if (r.ok) {
    state.lastResult = r.result;
    paintBundleDetails();
    // The view mounted before this result existed, so its bars were seeded
    // with no planned totals — every one stayed an unmeasured "0" for the
    // whole resumed upload. Re-seed them now that the counts are known.
    resetUploadCategories();
    return true;
  }
  if (r.error === 'no_job') return false;
  setAuthStatus(
    tOr(
      'upload.job.resumeLost',
      'Der Upload kann nicht fortgesetzt werden — die extrahierten Daten sind nicht mehr vorhanden.',
    ),
    'error',
    {
      hint: tOr(
        'upload.job.resumeLostHint',
        'Bitte den Upload verwerfen und die Extraktion erneut ausführen.',
      ),
      detail: r.error,
    },
  );
  return false;
}

/** Set while a resume is being set up, so a double click / Space cannot start it twice. */
let resumeInFlight = false;

async function doResumeUpload(automatic = false): Promise<void> {
  if (resumeInFlight) return;
  currentRun.automatic = automatic;
  resumeInFlight = true;
  paintNav();
  const btn = $('#btn-resume-upload') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  try {
    if (!(await ensureResultForResume())) return;
    // The launch-time "interrupted upload found" line is answered now.
    setStatus('');
    await window.sc.uploadJob.resume();
    setAuthStatus(t('upload.job.resumed'), 'ok');
    await doStartUpload();
  } finally {
    resumeInFlight = false;
    paintNav();
    // Re-query: the view may have been re-rendered while the upload ran.
    const live = $('#btn-resume-upload') as HTMLButtonElement | null;
    if (live) live.disabled = false;
  }
}

async function doDiscardUpload(): Promise<void> {
  // Discarding deletes the saved progress for good — ask first, safe default.
  const ok = await confirmDiscard({
    title: t('upload.job.discardConfirm.title'),
    message: t('upload.job.discardConfirm.message'),
    confirmLabel: t('upload.job.discard'),
    cancelLabel: t('common.cancel'),
  });
  if (!ok) return;
  state.resumableJob = await window.sc.uploadJob.cancel();
  state.uploadPaused = false;
  // The launch-time "interrupted upload found" line is no longer true.
  setStatus('');
  setAuthStatus(
    t('upload.job.cancelled'),
    'warn',
    state.lastResult ? {} : { hint: t('upload.job.cancelledNoResult') },
  );
  paintJobNotice();
}

// Show/hide the "your login expired — reconnect first" hint on the upload view,
// reflecting the current connection status. Safe to call when the view isn't
// mounted (the element lookup simply misses).
function paintReconnectNotice(): void {
  const el = $('#reconnect-notice');
  if (!el) return;
  const needsReconnect = conn.status ? !conn.status.connected : false;
  if (needsReconnect) {
    const msg = conn.status?.needsReconnect
      ? t('upload.reconnectExpired')
      : conn.status?.retrying
        ? t('session.retrying')
        : t('upload.reconnectOffline');
    el.textContent = msg;
    el.hidden = false;
  } else {
    el.hidden = true;
  }
}

// One-shot flow: trigger browser login if needed, then immediately upload.
// Keeps the loopback OAuth server open only for the few seconds between
// "open browser" and "fetch back the token" — no idle window where the
// user could close the tool and break the handoff.
async function doStartUpload(): Promise<void> {
  if (!state.lastResult) return;
  const btn = $('#btn-start-upload') as HTMLButtonElement | null;
  if (btn) btn.disabled = true;
  uploadRunning = true;
  runInterrupted = false;
  resumeRequested = false;
  paintNav();
  // Fresh attempt: drop any stale status/diff from a previous attempt so a landed
  // bundle's "first upload" message can't coexist with a new "duplicate" error.
  clearUploadFeedback();
  lastCatalogFailure = null;
  state.doneParts = emptyDoneParts();
  paintJobNotice();
  paintNav();
  const ready = $('#run-ready-note');
  if (ready) ready.hidden = true;
  uploadProgress?.start();
  // The extraction row stays as it ended; every upload-side row starts over
  // (a resume re-derives done stages from the job as it goes).
  if (state.lastResult && stageState('extract') === 'pending') setStage('extract', 'done');
  if (state.continuation) {
    // Rows of the parts this run does not do stay "skipped"; only its own reset.
    const own: StageKey[] = [];
    if (state.continuation.steps.includes('silhouettes')) own.push('silBuild', 'silUpload');
    if (state.continuation.steps.includes('hulls')) own.push('skinsBuild', 'skinsUpload');
    resetStages(own);
    markContinuationStages(state.continuation);
  } else {
    resetStages(['bundle', 'entries', 'silBuild', 'silUpload', 'skinsBuild', 'skinsUpload']);
  }
  resetUploadCategories();
  if (!state.continuation) startStage('bundle');
  try {
    if (!state.authToken) {
      uploadProgress?.update({
        phaseLabel: t('upload.signingIn'),
        indeterminate: true,
        detail: '',
      });
      uploadSigningIn = true;
      paintJobNotice();
      let token: string | null;
      try {
        token = await ensureUploadToken();
      } finally {
        uploadSigningIn = false;
        paintJobNotice();
      }
      if (!token) {
        uploadProgress?.update({ indeterminate: false });
        uploadProgress?.stop();
        setAuthStatus(
          uploadTokenTransient ? t('upload.connectionRetry') : t('upload.signInFailed'),
          uploadTokenTransient ? 'warn' : 'error',
        );
        return;
      }
    }
    // Animate the bar for as long as upload work is in flight — not while the
    // sign-in above waits on the operator's browser. Each step screen mounts
    // its own card and takes the hold over (`wirePipeline`).
    progressHold = uploadProgress?.hold() ?? null;
    try {
      await doUploadAfterAuth();
    } finally {
      progressHold?.();
      progressHold = null;
    }
  } finally {
    // Idempotent. doUploadAfterAuth has exits (paused mid-stage, a rejected
    // IPC call) that never reach its own stop(), which left the 500 ms meta
    // ticker running after the upload was over.
    uploadProgress?.stop();
    if (btn) btn.disabled = false;
    uploadRunning = false;
    // Re-read the durable job: it decides whether we now offer Resume (paused
    // or interrupted) or nothing at all (finished).
    await refreshJobView();
  }
  const run = { interrupted: runInterrupted, resumeRequested };
  if (!uploadRunning && mustRestartAfterUnwind(run, state.resumableJob)) await doStartUpload();
}

/** The current run stopped on a pause instead of ending (see `leaveForResume`). */
let runInterrupted = false;
/** Resume was pressed in the tray while the current run still held or unwound. */
let resumeRequested = false;

/** A stage unwound on a pause: leave the job and the extract as they are for a resume. */
function leaveForResume(): void {
  runInterrupted = true;
  uploadProgress?.stop();
  pauseActiveStage();
  setAuthStatus(t('upload.job.paused'), 'warn');
}

/** Paused with work left — a pause that came in after the last upload has nothing to hold. */
async function pausedForResume(): Promise<boolean> {
  const job = await window.sc.uploadJob.get();
  return job.state?.status === 'paused' && job.resumable;
}

async function doUploadAfterAuth(): Promise<void> {
  if (!state.authToken || !state.lastResult) return;
  const result = state.lastResult;
  goStep('codex');
  // Register (or adopt) the durable job BEFORE any network call, so even a kill
  // during the very first request leaves a resumable record behind. Adopting an
  // existing job for the same out_dir is what turns "reopen the app" into
  // "continue where we stopped".
  const job = await window.sc.uploadJob.begin(result.output_dir, {
    channel: result.channel,
    patchVersion: result.patch_version,
    buildNumber: result.build_number,
  });
  const skipped = new Set<SubthemeKey>(state.subthemePlan?.skip ?? []);
  const ledgerKey = {
    channel: result.channel,
    patchVersion: result.patch_version,
    buildNumber: result.build_number,
  };
  if (state.continuation) {
    await runContinuation(result, ledgerKey, state.continuation);
    return;
  }

  // ── Step 1 · Metadaten: bundle → entries (the build goes live) ───────────────
  // On a resume whose bundle already landed, the bundle POST returns instantly
  // from the main process — so skip the bundle spinner and open the card
  // straight on the entries row.
  const resumingPastBundle = job?.bundle?.status === 'done';
  if (resumingPastBundle) {
    setStage('bundle', 'done');
  }
  uploadProgress?.update({
    phaseLabel: resumingPastBundle ? t('catalog.publishing') : t('upload.bundleUploading'),
    indeterminate: true,
    detail: '',
  });
  const ch = result.channel as 'LIVE' | 'PTU' | 'EPTU' | 'TECH-PREVIEW';
  const r = await window.sc.upload({
    accessToken: state.authToken,
    channel: ch,
    patchVersion: result.patch_version,
    buildNumber: result.build_number,
    schemaVersion: result.schema_version,
    qualityScore: result.quality_score,
    entityCounts: result.entity_counts,
    manifest: {},
    manifestPath: result.manifest_path,
  });
  // `duplicate`: this patch's bundle is already on the server (a re-run, or a
  // resume whose first POST landed before the app died). Nothing to fix there —
  // carry on with the rest, which is what the operator came back for.
  const bundleAlreadyThere = !r.ok && r.error === 'duplicate';
  if (!r.ok && !bundleAlreadyThere) {
    uploadProgress?.update({ indeterminate: false });
    uploadProgress?.stop();
    setStage('bundle', 'failed');
    setAuthStatus(friendlyUploadError(r), 'error');
    // Close the job's run in main too: otherwise it stays `running` on disk and
    // the tray keeps offering "Pause" for an upload that is over.
    await window.sc.uploadJob.fail(r.error ?? 'bundle_failed');
    return;
  }
  if (!resumingPastBundle) uploadProgress?.update({ indeterminate: false, overallPct: 100 });
  // Done is a check mark; the bundle id and the diff note live in its tooltip.
  const diff = paintDiffSummary(r.diffSummary);
  setStage('bundle', 'done', diff.badge);
  tipStage(
    'bundle',
    [
      bundleAlreadyThere ? t('upload.bundleAlreadyThere') : t('upload.stages.bundleId', { id: r.bundleId ?? '—' }),
      diff.tip,
    ]
      .filter(Boolean)
      .join('\n'),
  );

  // Promote the extract into the public Codex (codex_* tables). The outlines
  // are NOT part of it any more — they are the next step's, for this build.
  // A resume past this step (paused in Silhouetten / 3D-Modelle) must not
  // finalize the build a second time.
  const codexDone = job?.catalog?.status === 'done';
  if (codexDone) setStage('entries', 'done');
  const codex = codexDone ? 'ok' : await promoteToCodex(result.output_dir, uploadProgress, gameP4kFor(result));
  // Stop the whole run on a pause. Falling through would reach the cleanup
  // below, deleting the out_dir that a resume needs.
  if (codex === 'paused') return leaveForResume();
  // A failed codex step is NOT "every stage confirmed": the next steps attach
  // to its build row, and cleaning up would destroy the extract a retry needs.
  // Keep the job resumable and stop; `promoteToCodex` already said why.
  if (codex === 'failed') {
    paintCatalogFailure();
    if (lastCatalogFailure && !lastCatalogFailure.resumable) {
      // Missing/empty extract: a resume can only fail the same way again, so
      // offering one would be a trap — drop the job; the hint says re-extract.
      state.resumableJob = await window.sc.uploadJob.cancel();
    } else {
      await window.sc.uploadJob.fail('catalog_failed');
    }
    await refreshJobView();
    return;
  }
  // Only what this run actually sent lands in the ledger: skipped subthemes
  // already have their row.
  const landed = CATALOG_SUBTHEMES.filter((k) => !skipped.has(k));
  if (landed.length && !codexDone) void window.sc.subthemes.record(ledgerKey, landed);

  // ── Step 2 · Silhouetten: build → send to that build ─────────────────────
  goStep('silhouettes');
  const sil = await runSilhouetteStep(result, skipped.has('silhouettes'));
  if (sil === 'paused') return leaveForResume();
  if (sil === 'ok') void window.sc.subthemes.record(ledgerKey, ['silhouettes']);
  const silGivenUp = sil === 'warn' ? await noteIncomplete('silhouettes', (part, run) => window.sc.subthemes.incomplete(ledgerKey, part, run)) : '';
  if (silGivenUp) drawerAppendLog(silGivenUp, 'warn');

  // ── Step 3 · 3D-Modelle: build → upload ──────────────────────────────────
  goStep('models');
  // The extract stays on disk until the hulls landed: a later start continues
  // the models from it instead of reading the P4K again (models-only run).
  let hullsSettled = skipped.has('hulls');
  let skins: SkinsOutcome = 'warn';
  // Reads the extract's build manifest, cached per patch version. Fully
  // non-fatal: the codex is already confirmed.
  try {
    if (skipped.has('hulls')) {
      setStage('skinsBuild', 'skipped');
      setStage('skinsUpload', 'skipped');
      const part = leftOutPart('hulls', state.subthemePlan?.gaveUp);
      drawerAppendLog(part.kind === 'missing' ? part.warn : t('subthemes.skipped', { name: subthemeName('hulls') }));
      notePart('models', part);
    } else {
      // True only when every ship landed — a lost ship, a pause or missing
      // tools leave the hulls unrecorded, so the next run uploads them again.
      skins = await buildAndUploadSkins(result, uploadProgress);
      if (skins === 'ok') {
        hullsSettled = true;
        void window.sc.subthemes.record(ledgerKey, ['hulls']);
      }
    }
  } catch (err) {
    uploadProgress?.update({ indeterminate: false });
    const msg = `${t('skins.buildFailed')}: ${(err as Error).message}`;
    // Kept for the final "Upload OK" line, which would otherwise paper over it.
    state.skinUploadStatus = msg;
    setStage(activeStage() ?? 'skinsBuild', 'warn');
    setAuthStatus(msg, 'warn');
    notePart('models', { kind: 'missing', warn: msg });
  }
  uploadProgress?.stop();

  // Paused during the model step — never clean up an out_dir a resume needs.
  // The step's own answer decides: by now the job may already say "running"
  // again (tray Resume), and finishing it here would end the run half done.
  if (skins === 'interrupted' || (!hullsSettled && (await pausedForResume()))) return leaveForResume();

  // Every step confirmed — drop the job file so the next launch doesn't offer
  // to resume an upload that already finished.
  await window.sc.uploadJob.finish();
  if (!hullsSettled && skins === 'warn') hullsSettled = await giveUpHulls(ledgerKey);

  // Upload confirmed — reclaim the run's extracted files so they don't fill
  // the disk. Best-effort: the main process guards + swallows failures.
  const outDir = hullsSettled ? state.lastResult?.output_dir : undefined;
  if (!hullsSettled) {
    drawerAppendLog(t('subthemes.contOpen'));
    // Without the flag the startup sweep eats this extract once it is a day old.
    const kept = state.lastResult?.output_dir;
    if (kept) void window.sc.cleanup.keepForContinuation(kept);
  }
  if (outDir) {
    const cleaned = await window.sc.cleanup.extractDir(outDir, {
      bundleId: r.bundleId,
      channel: result.channel,
      version: result.patch_version,
    });
    if (cleaned.ok) {
      // A model step that lost ships must not be papered over by "Upload OK":
      // the codex IS confirmed, but the operator still has to act on the
      // failed liveries, so that verdict stays on screen — as a warning.
      const skinsWarn = state.skinUploadStatus;
      setAuthStatus(
        `${t('upload.uploadOk')} · ` + t('upload.cleaned') + (skinsWarn ? ` · ${skinsWarn}` : ''),
        skinsWarn ? 'warn' : 'ok',
      );
    }
  }

  // Every step confirmed and cleaned up — hand off to the Done step, which
  // owns the summary and (when armed) the shutdown/quit countdown.
  state.view = 'done';
  render();
  await maybeShutdownAfterUpload();
  await maybeQuitAfterUpload();
}

/**
 * The open parts are only the silhouettes and/or the 3D hulls (lib/auto-run
 * `planContinuation`): this runs exactly `cont.steps`. No bundle, no metadata,
 * no catalogue upload, no new codex build row - the silhouettes attach to the
 * published row the server already holds, the hull build skips every ship
 * already built on disk, so an interrupted model build continues.
 */
async function runContinuation(
  result: ExtractResultPayload,
  ledgerKey: { channel: string; patchVersion: string; buildNumber: string },
  cont: ContinuationPlan,
): Promise<void> {
  markContinuationStages(cont);
  let silOk = !cont.steps.includes('silhouettes');
  let hullsOk = !cont.steps.includes('hulls');
  let sil: Awaited<ReturnType<typeof runSilhouetteStep>> = 'skipped';
  let skins: SkinsOutcome = 'warn';
  if (cont.steps.includes('silhouettes')) {
    goStep('silhouettes');
    const buildId = await window.sc.catalog.currentBuild(ledgerKey).catch(() => null);
    if (!buildId) {
      // Nothing to attach the outlines to - never mint a row for them.
      setStage('silBuild', 'skipped');
      setStage('silUpload', 'skipped');
      drawerAppendLog(t('subthemes.noLiveBuild'), 'warn');
      setAuthStatus(t('subthemes.noLiveBuild'), 'warn');
      notePart('silhouettes', { kind: 'missing', warn: t('subthemes.noLiveBuild') });
    } else {
      sil = await runSilhouetteStep(result, false, buildId);
      if (sil === 'paused') return leaveForResume();
      if (sil === 'ok') {
        silOk = true;
        void window.sc.subthemes.record(ledgerKey, ['silhouettes']);
      }
    }
  }
  if (cont.steps.includes('hulls')) {
    goStep('models');
    try {
      skins = await buildAndUploadSkins(result, uploadProgress);
      hullsOk = skins === 'ok';
      if (hullsOk) void window.sc.subthemes.record(ledgerKey, ['hulls']);
    } catch (err) {
      uploadProgress?.update({ indeterminate: false });
      const msg = `${t('skins.buildFailed')}: ${(err as Error).message}`;
      state.skinUploadStatus = msg;
      setStage(activeStage() ?? 'skinsBuild', 'warn');
      setAuthStatus(msg, 'warn');
      notePart('models', { kind: 'missing', warn: msg });
    }
  }
  uploadProgress?.stop();
  if (skins === 'interrupted' || (!(silOk && hullsOk) && (await pausedForResume()))) return leaveForResume();
  await window.sc.uploadJob.finish();
  state.continuation = null;
  // Given up counts as settled here: nothing waits for the extract any more.
  const silGivenUp = sil === 'warn' ? await noteIncomplete('silhouettes', (part, run) => window.sc.subthemes.incomplete(ledgerKey, part, run)) : '';
  if (silGivenUp) silOk = true;
  if (!hullsOk && skins === 'warn') hullsOk = await giveUpHulls(ledgerKey);
  const given = [gaveUpText(state.subthemePlan?.gaveUp), silGivenUp, state.skinUploadStatus].filter(Boolean).join(' · ');
  if (silOk && hullsOk) {
    // Everything open is on the server: the extract has served its purpose.
    await window.sc.cleanup.extractDir(result.output_dir, { channel: result.channel, version: result.patch_version });
    setAuthStatus(given || t('subthemes.contDone'), given ? 'warn' : 'ok');
    if (!given) setOpenParts(null);
  } else {
    // Kept on disk: the next start continues from it — flagged, so the startup
    // sweep does not take it once it is a day old.
    void window.sc.cleanup.keepForContinuation(result.output_dir);
    if (!state.skinUploadStatus) setAuthStatus(t('subthemes.contOpen'), 'warn');
  }
}

/** The hulls did not land. True once automatic runs give them up; the warning then replaces the run's own. */
async function giveUpHulls(ledgerKey: { channel: string; patchVersion: string; buildNumber: string }): Promise<boolean> {
  const warn = await noteIncomplete('hulls', (part, run) => window.sc.subthemes.incomplete(ledgerKey, part, run));
  if (!warn) return false;
  state.skinUploadStatus = warn;
  drawerAppendLog(warn, 'warn');
  setAuthStatus(warn, 'warn');
  return true;
}

/** Record a run part's outcome for the Done screen's tiles. */
function notePart(key: DonePartKey, part: DonePart): void {
  state.doneParts = { ...state.doneParts, [key]: part };
}

/**
 * Step 2 · Silhouetten. Builds the top-down outlines (Holotable + tile art)
 * locally, then sends them to the build row the Codex step created. Non-fatal
 * like before: without outlines the Codex simply shows its entries without
 * geometry — only a pause stops the run here.
 */
async function runSilhouetteStep(
  result: ExtractResultPayload,
  skip: boolean,
  buildId?: string,
): Promise<'ok' | 'warn' | 'skipped' | 'paused'> {
  if (skip) {
    setStage('silBuild', 'skipped');
    setStage('silUpload', 'skipped');
    const part = leftOutPart('silhouettes', state.subthemePlan?.gaveUp);
    drawerAppendLog(part.kind === 'missing' ? part.warn : t('subthemes.skipped', { name: subthemeName('silhouettes') }));
    notePart('silhouettes', part);
    await window.sc.catalog.silhouettesSkipped();
    return 'skipped';
  }
  const job = await window.sc.uploadJob.get();
  if (job.state?.silhouettes?.status === 'done') {
    // A resume past this step: its rows are on the server already.
    setStage('silBuild', 'done');
    setStage('silUpload', 'done');
    notePart('silhouettes', { kind: 'done' });
    return 'ok';
  }

  // 1. build
  startStage('silBuild');
  setLost('silhouettes', []);
  drawerAppendLog(`▶ ${t('pipeline.stage.silBuild')}`);
  const notes: string[] = [];
  let warned = false;
  let built: SilhouetteOutcome = 'failed';
  try {
    built = await buildSilhouettes(result, uploadProgress, {
      shouldStop: pauseRequested,
      report: (msg, cls, extras) => {
        const line = extras?.detail ? `${msg}: ${extras.detail}` : msg;
        notes.push(line);
        drawerAppendLog(line, cls === 'ok' ? 'success' : cls);
        if (cls !== 'ok') warned = true;
        tipStage('silBuild', notes.join('\n'));
      },
      onProgress: (current, total) =>
        setStageMeta('silBuild', `${current.toLocaleString()} / ${total.toLocaleString()}`),
    });
  } catch (err) {
    warned = true;
    const line = `${t('silhouettes.buildFailed')}: ${(err as Error).message}`;
    notes.push(line);
    tipStage('silBuild', line);
  }
  uploadProgress?.update({ indeterminate: false });
  if (built === 'stopped') {
    setStage('silBuild', 'paused');
    return 'paused';
  }
  if (built !== 'ok') {
    setStage('silBuild', 'warn');
    setStage('silUpload', 'skipped');
    notePart('silhouettes', { kind: 'missing', warn: notes.join('\n') || t('silhouettes.buildFailed') });
    await window.sc.catalog.silhouettesSkipped();
    return 'warn';
  }
  setStage('silBuild', warned ? 'warn' : 'done');

  // 2. upload
  if (!state.authToken) {
    notePart('silhouettes', { kind: 'missing', warn: t('pipeline.silUploadFailed') });
    return 'warn';
  }
  startStage('silUpload');
  uploadProgress?.update({ phaseLabel: t('pipeline.stage.silUpload'), indeterminate: true, detail: '', hint: '' });
  const unsub = window.sc.catalog.onEvent((ev) => {
    if (ev.phase !== 'codex_silhouettes') return;
    setStageMeta('silUpload', `${ev.current.toLocaleString()} / ${ev.total.toLocaleString()}`);
    uploadProgress?.update({
      phaseLabel: t('pipeline.stage.silUpload'),
      current: ev.current,
      total: ev.total > 0 ? ev.total : undefined,
      overallPct: ev.total > 0 ? (ev.current / ev.total) * 100 : undefined,
      indeterminate: false,
    });
  });
  try {
    const res = await window.sc.catalog.silhouettes(state.authToken, result.output_dir, buildId ?? null);
    if (res.ok) {
      const n = res.counts?.['silhouettes'] ?? 0;
      uploadProgress?.update({ overallPct: 100, indeterminate: false });
      setStage('silUpload', 'done', n.toLocaleString());
      notePart('silhouettes', { kind: 'count', n, warn: warned ? notes.join('\n') : undefined });
      return warned ? 'warn' : 'ok';
    }
    if (res.error === 'paused' || res.error === 'cancelled') return 'paused';
    const msg = `${t('pipeline.silUploadFailed')}: ${res.error ?? '—'}`;
    setStage('silUpload', 'warn');
    tipStage('silUpload', msg);
    drawerAppendLog(msg, 'warn');
    notePart('silhouettes', { kind: 'missing', warn: msg });
    return 'warn';
  } catch (err) {
    const msg = `${t('pipeline.silUploadFailed')}: ${(err as Error).message}`;
    setStage('silUpload', 'warn');
    tipStage('silUpload', msg);
    notePart('silhouettes', { kind: 'missing', warn: msg });
    return 'warn';
  } finally {
    unsub();
    uploadProgress?.update({ indeterminate: false });
  }
}

/**
 * The second half of "close yourself when you are done" (feedback 71b1e402):
 * the unattended launch had work, did it, and now goes away again.
 *
 * Skipped when a shutdown is already scheduled — that path paints a 60-second
 * cancel button, and quitting the app would take the cancel button with it.
 */
async function maybeQuitAfterUpload(): Promise<void> {
  // Reads the per-run choice for a manual run and `settings.afterAutoRun`
  // (mapped by `buildRunPlan`) for an unattended one — one field, one path.
  if (state.runPlan?.whenDone !== 'quit') return;
  await window.sc.system.quit();
}

/**
 * Turn a catalog-stage failure into an operator-readable notice.
 *
 * `errorCode` is the coarse class `catalog-bridge` assigns; `error` stays the
 * raw technical text and is only ever shown folded away. The hint is the piece
 * that was missing entirely before: every one of these failures leaves the run
 * resumable, and saying so is the difference between "2 hours wasted" and "hit
 * continue".
 */
function catalogFailureNotice(res: CatalogUploadResult): CatalogFailure {
  const code = res.errorCode ?? 'unknown';
  const msg =
    code === 'timeout'
      ? tOr(
          'catalog.err.timeout',
          'Die Datenbank hat einen Schreibvorgang abgebrochen (Zeitlimit) — der Codex ist unverändert geblieben.',
        )
      : code === 'network'
        ? tOr('catalog.err.network', 'Der Server war nicht erreichbar — der Codex ist unverändert geblieben.')
        : code === 'unauthorized'
          ? tOr('catalog.err.unauthorized', 'Deine Sitzung ist abgelaufen — der Codex wurde nicht aktualisiert.')
          : code === 'forbidden'
            ? tOr('catalog.err.forbidden', 'Deinem Konto fehlt die Berechtigung, den Codex zu aktualisieren.')
            : code === 'empty_catalog'
              ? tOr(
                  'catalog.err.empty',
                  'Die Extraktion enthält keine Schiffe oder Hersteller — der bisherige Codex bleibt aktiv.',
                )
              : code === 'out_dir_missing' || code === 'manifest_missing'
                ? tOr('catalog.err.missingData', 'Die extrahierten Daten sind nicht mehr vorhanden.')
                : tOr('catalog.err.server', 'Der Server konnte den Codex nicht aktualisieren.');

  // Only the classes a retry can actually fix get the "continue" promise.
  const resumable = code !== 'empty_catalog' && code !== 'out_dir_missing' && code !== 'manifest_missing';
  const hint = resumable
    ? tOr(
        'catalog.err.resumeHint',
        'Nichts ist verloren — der Fortschritt ist gespeichert. „Upload fortsetzen“ macht genau an dieser Stelle weiter.',
      )
    : tOr('catalog.err.reextractHint', 'Bitte die Extraktion erneut ausführen.');

  const where = res.errorPhase
    ? tOr('catalog.err.atPhase', `Abgebrochen bei: ${res.errorPhase}`, { phase: res.errorPhase })
    : '';
  const detail = [where, res.error].filter(Boolean).join(' · ');
  return { msg, hint, detail, resumable };
}

/**
 * The last codex failure of this run, so it can be re-asserted after the skin
 * stage. Skins run on regardless (the bundle already landed), and their own
 * success line would otherwise overwrite the codex error — leaving the operator
 * with a cheerful "3D-Skins fertig" and no idea the catalog never updated.
 */
interface CatalogFailure {
  msg: string;
  hint: string;
  detail: string;
  /** A retry can fix it (timeout, network, session) — vs. a missing/empty extract. */
  resumable: boolean;
}
let lastCatalogFailure: CatalogFailure | null = null;

function paintCatalogFailure(): void {
  if (!lastCatalogFailure) return;
  setAuthStatus(
    `${tOr('catalog.failed', 'Codex-Veröffentlichung fehlgeschlagen')} — ${lastCatalogFailure.msg}`,
    'error',
    { hint: lastCatalogFailure.hint, detail: lastCatalogFailure.detail },
  );
}

// Rows sent / planned per catalog phase — the Upload card's category bars.
const uploadCounts: Record<string, number> = {};
let uploadExpected: Record<string, number> = {};

function resetUploadCategories(): void {
  for (const k of Object.keys(uploadCounts)) delete uploadCounts[k];
  uploadExpected = uploadExpectedFromCounts(state.lastResult?.entity_counts ?? {});
  // A resumed job skips the phases it already sent, and a skipped phase only
  // reports itself once the catalog stage reaches it — after a silhouette build
  // that can run for an hour. Show what is already on the server from the job
  // file right away instead of a row of empty bars.
  const jobState = state.resumableJob?.state as { catalog?: { donePhases?: unknown } } | null | undefined;
  const donePhases = jobState?.catalog?.donePhases;
  if (Array.isArray(donePhases)) {
    for (const phase of donePhases) {
      if (typeof phase === 'string' && typeof uploadExpected[phase] === 'number') {
        uploadCounts[phase] = uploadExpected[phase];
      }
    }
  }
  resetCategoryBars();
  updateCategoryBars(uploadCounts, uploadExpected, 'upload');
  if (Array.isArray(donePhases) && donePhases.length > 0) setStageMeta('entries', t('upload.stages.partial'));
}

// Drive the codex promotion with a live per-table progress line. Non-fatal:
// any failure is surfaced as a warning but never blocks the confirmed upload.
// `progress` is optional so this stays callable without a mounted view (tests).
/** Localized name of a subtheme for log lines. */
function subthemeName(key: SubthemeKey): string {
  return tOr(`subthemes.names.${key}`, key);
}

async function promoteToCodex(
  outDir: string | undefined,
  progress?: ProgressController | null,
  p4kPath: string | null = null,
): Promise<'ok' | 'failed' | 'paused'> {
  if (!outDir || !state.authToken) {
    // Never fail silently: a session lost mid-upload (sign-out, expiry) or a
    // missing extract would otherwise leave a green bundle line next to an
    // unexplained "interrupted upload" banner.
    lastCatalogFailure = catalogFailureNotice({
      ok: false,
      error: !outDir ? 'out_dir_missing' : 'no session',
      errorCode: !outDir ? 'out_dir_missing' : 'unauthorized',
    });
    return 'failed';
  }
  const label = t('catalog.publishing');
  startStage('entries');
  progress?.update({ phaseLabel: label, indeterminate: true, detail: '' });
  const unsub = window.sc.catalog.onEvent((ev) => {
    if (typeof ev.phaseIndex === 'number' && typeof ev.phaseTotal === 'number') {
      setStageMeta('entries', t('upload.stages.phaseOf', { n: ev.phaseIndex, total: ev.phaseTotal }));
    }
    // phaseIndex/phaseTotal are additive fields (catalog-bridge.ts) — an
    // overall two-tier bar: which of the ~14 fixed publish steps we're on,
    // refined by how far the CURRENT step's own current/total has gotten.
    const stepFrac = ev.total > 0 ? ev.current / ev.total : 0;
    const overallPct =
      typeof ev.phaseIndex === 'number' && typeof ev.phaseTotal === 'number' && ev.phaseTotal > 0
        ? Math.round(((ev.phaseIndex - 1 + stepFrac) / ev.phaseTotal) * 100)
        : undefined;
    // What is being sent, in words ("Komponenten hochladen") — the raw table
    // name and the "step 5 / 16" counter meant nothing to the operator; the
    // category bars and the bar itself already show where the run stands.
    const stageLbl = tOr(`catalog.phases.${ev.phase}`, ev.phase);
    uploadCounts[ev.phase] = ev.current;
    if (ev.total > 0) uploadExpected[ev.phase] = ev.total;
    updateCategoryBars(uploadCounts, uploadExpected, 'upload');
    progress?.update({
      phaseLabel: label,
      stageLabel: stageLbl,
      current: ev.current,
      total: ev.total > 0 ? ev.total : undefined,
      overallPct,
      detail: '',
      indeterminate: false,
    });
  });
  try {
    const res = await window.sc.catalog.upload(state.authToken, outDir, phasesOf(state.subthemePlan?.skip ?? []), p4kPath);
    if (res.ok) {
      const ships = res.counts?.['ships'] ?? 0;
      progress?.update({ overallPct: 100, indeterminate: false });
      markCategoriesComplete();
      setStage('entries', 'done', '');
      tipStage('entries', `${t('catalog.published')} · ${ships} ${t('catalog.ships')}\n${categoryTotalsLine()}`);
      return 'ok';
    }
    // A pause is not a failure — the cursor is safe on disk and the operator
    // asked for this. Say so instead of showing a red "publish failed".
    if (res.error === 'paused' || res.error === 'cancelled') {
      progress?.update({ indeterminate: false });
      progress?.stop();
      return 'paused';
    }
    progress?.update({ indeterminate: false });
    setStage('entries', 'failed');
    lastCatalogFailure = catalogFailureNotice(res);
    paintCatalogFailure();
    return 'failed';
  } catch (err) {
    progress?.update({ indeterminate: false });
    setStage('entries', 'failed');
    lastCatalogFailure = catalogFailureNotice({ ok: false, error: (err as Error).message, errorCode: 'unknown' });
    paintCatalogFailure();
    return 'failed';
  } finally {
    unsub();
  }
}

// The diff against the previous bundle, folded into one quiet line (like the
// Extract card's log line) that opens into the per-entity table — the numbers
// stay one click away without pushing the card's own content down.
function paintDiffSummary(diff: unknown): { badge: string; tip: string } {
  const mount = $('#upload-result');
  if (!diff) {
    if (mount) mount.innerHTML = '';
    return { badge: '', tip: t('upload.diff.first') };
  }
  // Server shape (diff_bundle in migration 00005, ingest_bundle_atomic in
  // 00006): { prev_id, new_id, count_diffs: { <entity>: {prev, new, delta} },
  // summary: { entities_added, entities_removed } }
  const d = diff as {
    count_diffs?: Record<string, { prev: number; new: number; delta: number }>;
    summary?: { entities_added: number; entities_removed: number };
  };
  const totalAdded = d.summary?.entities_added ?? 0;
  const totalRemoved = d.summary?.entities_removed ?? 0;
  const rows = d.count_diffs
    ? Object.entries(d.count_diffs)
        .filter(([, v]) => v.delta !== 0)
        .sort(([, a], [, b]) => Math.abs(b.delta) - Math.abs(a.delta))
        .map(([key, v]) => {
          const deltaCls = v.delta > 0 ? 'ok' : v.delta < 0 ? 'error' : '';
          const sign = v.delta > 0 ? '+' : '';
          return `<tr><td>${escapeHtml(counterLabel(key))}</td><td>${v.prev.toLocaleString()}</td><td>${v.new.toLocaleString()}</td><td class="${deltaCls}">${sign}${v.delta.toLocaleString()}</td></tr>`;
        })
        .join('')
    : '';
  const badge = `+${totalAdded.toLocaleString()} / −${totalRemoved.toLocaleString()}`;
  const tip = `${t('upload.diff.summary')} ${badge}`;
  if (!mount) return { badge, tip };
  mount.innerHTML = `
    <details class="upload-diff">
      <summary class="upload-diff-line">${escapeHtml(t('upload.diff.summary'))}
        <span class="ok">+${totalAdded.toLocaleString()}</span> / <span class="error">−${totalRemoved.toLocaleString()}</span></summary>
      <div class="diff-scroll">
        <table class="diff-table">
          <thead><tr><th>${escapeHtml(t('upload.diff.colEntity'))}</th><th>${escapeHtml(t('upload.diff.colPrev'))}</th><th>${escapeHtml(t('upload.diff.colNew'))}</th><th>Δ</th></tr></thead>
          <tbody>${rows || `<tr><td colspan="4"><em>${escapeHtml(t('upload.diff.none'))}</em></td></tr>`}</tbody>
        </table>
      </div>
    </details>
  `;
  return { badge, tip };
}

interface StatusExtras {
  /** What the operator should DO next — the part a raw error never answers. */
  hint?: string;
  /** Raw server/transport text, folded away so support can still read it. */
  detail?: string;
}

/**
 * The upload view's single status surface.
 *
 * It used to be one line of whatever string the failing stage happened to hold,
 * which is how an operator ended up staring at
 * `Codex-Veröffentlichung fehlgeschlagen: upsert → HTTP 500 ingest_failed
 * canceling statement due to statement timeout` — every word true, none of it
 * usable, and it hid the only fact that mattered (nothing was lost). So a
 * status is now three separable things: what happened, what to do about it, and
 * the technical text, collapsed.
 */
function setAuthStatus(msg: string, cls: 'ok' | 'warn' | 'error', extras: StatusExtras = {}): void {
  const el = $('#auth-status');
  if (!el) return;
  if (!msg) {
    el.innerHTML = '';
    el.hidden = true;
    el.className = 'upload-status';
    return;
  }
  const hint = extras.hint
    ? `<p class="upload-status-hint">${escapeHtml(extras.hint)}</p>`
    : '';
  const detail = extras.detail
    ? `<details class="upload-status-details"><summary>${escapeHtml(
        tOr('upload.technicalDetails', 'Technische Details'),
      )}</summary><code>${escapeHtml(extras.detail)}</code></details>`
    : '';
  el.innerHTML = `<p class="upload-status-msg">${escapeHtml(msg)}</p>${hint}${detail}`;
  el.className = `upload-status ${cls}`;
  el.hidden = false;
}

// The status line (#auth-status) and the diff/first-upload panel (#upload-result)
// are independent DOM regions. Nothing cleared them between attempts, so a green
// "first upload — no diff" from a landed bundle could linger UNDER a red
// "duplicate" error from a later re-attempt (resume / re-click / auto-run) —
// two contradictory messages at once. Wipe both at the start of every attempt so
// error and success are always mutually exclusive.
function clearUploadFeedback(): void {
  const status = $('#auth-status');
  if (status) {
    status.innerHTML = '';
    status.className = 'upload-status';
    status.hidden = true;
  }
  const result = $('#upload-result');
  if (result) result.innerHTML = '';
}

// After a fully-confirmed upload, honour the operator's "shut down when done"
// per-run choice (manual) / `afterAutoRun` (unattended), both folded into
// `state.runPlan.whenDone` by `buildRunPlan`. The OS gets a 60 s countdown
// (cancelable via the button we paint here or the native dialog), so an
// accidental tick or a "wait, one more thing" is always recoverable.
export const SHUTDOWN_DELAY_SECS = 60;
export async function maybeShutdownAfterUpload(): Promise<void> {
  if (state.runPlan?.whenDone !== 'shutdown') return;
  const notice = $('#done-shutdown-notice');
  const res = await window.sc.system.shutdown(SHUTDOWN_DELAY_SECS);
  if (!notice) return;
  if (!res.ok) {
    notice.textContent = t('upload.shutdownFailed') + (res.error ? `: ${res.error}` : '');
    notice.dataset.state = 'failed';
    notice.style.display = 'block';
    return;
  }
  notice.innerHTML = `
    <span>${t('upload.shutdownScheduled', { secs: String(SHUTDOWN_DELAY_SECS) })}</span>
    <button id="btn-abort-shutdown" class="btn">${t('upload.shutdownCancel')}</button>
  `;
  notice.style.display = 'flex';
  $('#btn-abort-shutdown')?.addEventListener('click', () => {
    void window.sc.system.abortShutdown().then((r) => {
      notice.textContent = r.ok
        ? t('upload.shutdownCancelled')
        : t('upload.shutdownAbortFailed');
      if (r.ok) notice.dataset.state = 'cancelled';
      notice.style.display = 'block';
    });
  });
}

// ============= Silhouettes (built locally, BEFORE the codex catalog phase) ===

/**
 * The install whose Data.p4k the local builds read — matched to the EXTRACT's
 * channel, not to whatever is selected now: after a restart with several
 * installs nothing is selected, and "the first one" could be LIVE for a PTU
 * job. No match throws (the callers turn it into a visible warning) instead of
 * skipping the stage silently.
 */
function installFor(result: ExtractResultPayload): (typeof state.channels)[number] {
  const tag = result.channel.toLowerCase();
  const matching = state.channels.filter((c) => c.channel.toLowerCase() === tag);
  const ch = matching.find((c) => c.selected) ?? matching[0];
  if (!ch) throw new Error(t('upload.installMissing', { channel: result.channel }));
  return ch;
}

/** The Data.p4k of the install this extract came from, or null (never throws). */
function gameP4kFor(result: ExtractResultPayload): string | null {
  try {
    return installFor(result).dataP4kPath;
  } catch {
    return null;
  }
}

/** How a silhouette build ended — `stopped` is a pause/abort, not a failure. */
type SilhouetteOutcome = 'ok' | 'failed' | 'stopped';

interface SilhouetteBuildHooks {
  /** True once the operator paused/aborted — checked at stage boundaries. */
  shouldStop: () => Promise<boolean>;
  /** Where the outcome line goes: the upload status box, or the run log. */
  report: (msg: string, cls: 'ok' | 'warn' | 'error', extras?: StatusExtras) => void;
  /** Per-entity position — the Upload card's stage row shows it. */
  onProgress?: (current: number, total: number) => void;
}

/** Id of the silhouette build in flight — lets the Run step's abort cancel it. */
let currentSilhouetteJobId: string | null = null;

// Build the top-down outline (Codex Holotable + generic tile-view art) for
// every ship/weapon/component/armor item the extract's silhouette manifest
// named. Runs as the last step of the extraction (local work, no network);
// the upload only falls back to it when that run's outcome is unknown. Reuses the SAME cgf-converter binary the 3D-skin build downloads
// (`ensureTools()` is idempotent — a no-op once the binary is on disk, so
// calling it again here never re-downloads it). Entirely non-fatal: a failure
// here only means the Codex falls back to "ohne Geometrie" for this run.
async function buildSilhouettes(
  result: ExtractResultPayload,
  progress: ProgressController | null | undefined,
  hooks: SilhouetteBuildHooks,
): Promise<SilhouetteOutcome> {
  const ch = installFor(result);

  const manifest = `${result.output_dir}/silhouettes/_build_manifest.json`;
  const label = t('silhouettes.building');

  // 1. ensure cgf-converter (shared with the skin build — see module docstring).
  const toolsLabel = t('skins.stepTools', {}) || 'Build-Tools werden geladen';
  progress?.update({ phaseLabel: toolsLabel, indeterminate: true, detail: '' });
  const unsubTools = window.sc.skin.onToolProgress((pct) =>
    progress?.update({ phaseLabel: toolsLabel, current: pct, total: 100, overallPct: pct, indeterminate: false }),
  );
  const tools = await window.sc.skin.ensureTools();
  unsubTools();
  if (await hooks.shouldStop()) return 'stopped';
  if (!tools.ok) {
    progress?.update({ indeterminate: false });
    hooks.report(`${t('silhouettes.toolsFailed')}: ${tools.error ?? '—'}`, 'warn');
    return 'failed';
  }

  // 2. build silhouettes (streams; per-entity progress + cache-hit/error logs
  // from silhouette_build_app.py, same events.py shape the skin build uses).
  progress?.update({
    phaseLabel: label,
    indeterminate: true,
    detail: '',
    hint: t('silhouettes.hint'),
  });
  const silhouetteCounters: Record<string, number> = {};
  const silhouetteLogBudget = createLogBudget(PY_LOG_INFO_CAP);
  const unsub = window.sc.silhouette.onEvent((ev) => {
    currentSilhouetteJobId = ev.jobId;
    if (ev.type === 'phase' && ev.phase) {
      progress?.update({ phaseLabel: `${label}: ${ev.phase}`, overallPct: ev.pct });
    } else if (ev.type === 'progress') {
      if (typeof ev.current === 'number' && typeof ev.total === 'number') hooks.onProgress?.(ev.current, ev.total);
      progress?.update({
        // The card appends "x / y" itself; the lead names the work.
        stageLabel: label,
        current: ev.current,
        total: ev.total,
        overallPct: ev.pct,
        detail: ev.detail,
      });
    } else if (ev.type === 'count' && ev.counter) {
      // The build counts per entity kind (`ship`, `component`, …); show them
      // under the same plural labels the extract uses.
      silhouetteCounters[SILHOUETTE_KIND_COUNTER[ev.counter.key] ?? ev.counter.key] = ev.counter.value;
      progress?.update({ counters: { ...silhouetteCounters } });
    } else if (ev.type === 'log') {
      if (ev.level === 'error') progress?.update({ detail: ev.message ?? '' });
      forwardPyLog(silhouetteLogBudget, ev);
    }
  });
  const built = await window.sc.silhouette
    .start({
      p4kPath: ch.dataP4kPath,
      outDir: result.output_dir,
      converterPath: tools.path ?? '',
      toolVersion: result.tool_version,
      build: {
        channel: result.channel,
        patchVersion: result.patch_version,
        buildNumber: result.build_number,
      },
      manifestPath: manifest,
    })
    .finally(() => {
      unsub();
      currentSilhouetteJobId = null;
    });
  progress?.update({ indeterminate: false });
  // `paused` / `cancelled` come back when the operator stopped the build —
  // control flow, not a failure (same as the skin build's own pause path).
  if (!built.ok && (built.error === 'paused' || built.error === 'cancelled')) {
    return 'stopped';
  }
  if (!built.ok) {
    hooks.report(t('silhouettes.buildFailed'), 'warn', { detail: built.error ?? undefined });
    return 'failed';
  }
  const { written = 0, skipped = 0, cached = 0, failed = [] } = built.result ?? {};
  hooks.report(t('silhouettes.done', { written, cached, skipped }), 'ok');
  setLost('silhouettes', failed);
  if (failed.length) hooks.report(t('silhouettes.failed', { n: failed.length, names: shortNames(failed) }), 'warn');
  // Coverage line (#643): a ship silhouette without anchors shows no hardpoint
  // pins on the website — say how many, so a silent regression is visible.
  const { ships = 0, shipsWithoutAnchors = 0 } = built.result ?? {};
  if (ships > 0) {
    hooks.report(
      t('silhouettes.anchorCoverage', { withAnchors: ships - shipsWithoutAnchors, ships, without: shipsWithoutAnchors }),
      shipsWithoutAnchors > 0 ? 'warn' : 'ok',
    );
  }
  return 'ok';
}

// ============= 3D liveries (built + uploaded inside the normal upload) =======

// Build + upload every ship's 3D liveries as part of the confirmed bundle
// upload — skins are a sub-property of each ship, not a separate view. Driven
// by the extract's skins/_build_manifest.json and cached per patch version:
// the first run of a patch is long (builds all glbs), re-runs skip ships that
// are already built + uploaded. Entirely non-fatal — the bundle upload has
// already succeeded, so any skin failure only means liveries aren't refreshed.
/** True once the operator asked to pause/cancel — checked at stage boundaries. */
async function pauseRequested(): Promise<boolean> {
  try {
    return (await window.sc.uploadJob.get()).signal !== 'running';
  } catch {
    return false;
  }
}

/**
 * `ok` = every hull is on the server; only that may be recorded in the ledger.
 * `held` = the cost gate or a missing session stopped it: nothing failed, so it is no attempt.
 */
type SkinsOutcome = 'ok' | 'warn' | 'held' | 'interrupted';

async function buildAndUploadSkins(
  result: ExtractResultPayload,
  progress?: ProgressController | null,
): Promise<SkinsOutcome> {
  state.skinUploadStatus = null;
  setLost('hulls', []);
  if (!state.authToken) return 'held';
  const ch = installFor(result);
  startStage('skinsBuild');

  const manifest = `${result.output_dir}/skins/_build_manifest.json`;
  const cacheLabel = skinsCacheLabel(result.output_dir, result.channel, result.patch_version);
  const skinsOut = `${ch.installPath}/.sc-companion-extracts/${SKINS_CACHE_PREFIX}${cacheLabel}`;
  const label = t('skins.building');

  // 1. ensure cgf-converter (first-use download ~117 MB).
  const toolsLabel = t('skins.stepTools');
  progress?.update({ phaseLabel: toolsLabel, indeterminate: true, detail: '' });
  const unsubTools = window.sc.skin.onToolProgress((pct) =>
    progress?.update({ phaseLabel: toolsLabel, current: pct, total: 100, overallPct: pct, indeterminate: false }),
  );
  const tools = await window.sc.skin.ensureTools();
  unsubTools();
  // The tool download is a single long fetch with no checkpoint of its own, so
  // honour a pause that arrived while it ran instead of starting a multi-hour
  // build the operator just asked us to stop.
  if (await pauseRequested()) return 'interrupted';
  if (!tools.ok) {
    progress?.update({ indeterminate: false });
    const msg = `${t('skins.toolsFailed')}: ${tools.error ?? '—'}`;
    setAuthStatus(msg, 'warn');
    setStage('skinsBuild', 'warn');
    notePart('models', { kind: 'missing', warn: msg });
    return 'warn';
  }

  // 2. build glbs (streams; first run per patch is long, cached runs are quick).
  // Reads ev.pct (phase events) AND ev.current/ev.total (ships progress
  // events, see skin_export_app.py) so the card shows "ship X / Y" plus a
  // moving overall bar instead of just a static phase word.
  progress?.update({
    phaseLabel: label,
    indeterminate: true,
    detail: '',
    hint: t('skins.hintBuild'),
  });
  const skinCounters: Record<string, number> = {};
  const skinLogBudget = createLogBudget(PY_LOG_INFO_CAP);
  const unsub = window.sc.skin.onEvent((ev) => {
    if (ev.type === 'phase' && ev.phase) {
      progress?.update({ phaseLabel: `${label}: ${ev.phase}`, overallPct: ev.pct });
    } else if (ev.type === 'progress') {
      if (typeof ev.current === 'number' && typeof ev.total === 'number') setStageMeta('skinsBuild', `${ev.current} / ${ev.total}`);
      progress?.update({
        stageLabel: label,
        current: ev.current,
        total: ev.total,
        overallPct: ev.pct,
        detail: ev.detail,
      });
    } else if (ev.type === 'count' && ev.counter) {
      // One count per ship id — hundreds of keys. Shown as two totals.
      skinCounters[ev.counter.key] = ev.counter.value;
      const perShip = Object.values(skinCounters);
      progress?.update({
        counters: { ships: perShip.length, skins: perShip.reduce((a, b) => a + b, 0) },
      });
    } else if (ev.type === 'log') {
      if (ev.level === 'error') progress?.update({ detail: ev.message ?? '' });
      forwardPyLog(skinLogBudget, ev);
    }
  });
  const built = await window.sc.skin
    .start({ p4kPath: ch.dataP4kPath, outDir: skinsOut, manifest, skipExisting: true, gameBuild: result.build_number })
    .finally(unsub);
  // `paused` / `cancelled` come back when the operator stopped the build (main
  // kills the Python child on pause — see `interruptLocalSkinBuild`). That is
  // control flow, not a failure: the caller reads the job state and reports it.
  if (!built.ok && (built.error === 'paused' || built.error === 'cancelled')) {
    progress?.update({ indeterminate: false });
    progress?.stop();
    return 'interrupted';
  }
  if (!built.ok || !built.ships) {
    progress?.update({ indeterminate: false });
    const msg = tOr('skins.buildFailed', '3D-Skins-Build fehlgeschlagen (Bundle ist hochgeladen)');
    setAuthStatus(msg, 'warn', { detail: built.error ?? undefined });
    setStage('skinsBuild', 'warn');
    notePart('models', { kind: 'missing', warn: built.error ? `${msg}: ${built.error}` : msg });
    return 'warn';
  }
  state.skinResult = built.ships;
  const ships = shipsToUpload(built.ships, built.failedShips);
  const notBuilt = built.failedShips?.length ?? 0;
  const lostPackages = built.failedPackages ?? [];
  if (built.ships.length === 0 && notBuilt === 0 && lostPackages.length === 0) {
    progress?.update({ indeterminate: false });
    setStage('skinsBuild', 'done');
    tipStage('skinsBuild', t('skins.none'));
    setStage('skinsUpload', 'skipped');
    notePart('models', { kind: 'missing', warn: t('skins.none') });
    return 'ok';
  }

  // 3. upload (upload-cache skips ships already shipped in a prior run).
  // Determinate from the first frame: main streams a `progress` event per ship
  // (see skin-ingest `onProgress`). Without it this stage was a single opaque
  // await — the card kept the build stage's numbers, the bar never moved, and a
  // finished run was indistinguishable from a hung one.
  const uploadLabel = tOr('skins.stepUpload', 'Liveries werden hochgeladen');
  setStage('skinsBuild', notBuilt > 0 ? 'warn' : 'done', ships.length.toLocaleString());
  if (notBuilt > 0) tipStage('skinsBuild', t('skins.notBuilt', { n: notBuilt }));
  startStage('skinsUpload');
  progress?.update({
    phaseLabel: uploadLabel,
    indeterminate: false,
    current: 0,
    total: ships.length,
    overallPct: 0,
    detail: '',
    hint: tOr('skins.hintUpload', 'Große Livery-Dateien werden übertragen — je nach Größe dauert das.'),
  });
  const unsubUpload = window.sc.skin.onEvent((ev) => {
    if (ev.type === 'progress' && ev.stage === 'packages') {
      // Ships are done; the FPS / item / armor packages follow in the same
      // call and get their own label and counter.
      const total = ev.total ?? 0;
      const cur = ev.current ?? 0;
      setStageMeta('skinsUpload', `${packageLabel(ev.phase)} ${cur} / ${total}`);
      progress?.update({
        phaseLabel: tOr(`skins.stepPackages.${ev.phase ?? ''}`, packageLabel(ev.phase)),
        current: cur,
        total,
        overallPct: total > 0 ? (cur / total) * 100 : undefined,
        detail: ev.detail ?? '',
        hint: tOr('skins.hintPackages', 'Die Schiffe sind fertig — jetzt folgen Waffen-, Item- und Rüstungspakete.'),
      });
    } else if (ev.type === 'progress') {
      if (typeof ev.current === 'number') setStageMeta('skinsUpload', `${ev.current} / ${ev.total ?? ships.length}`);
      const total = ev.total ?? ships.length;
      progress?.update({
        current: ev.current,
        total,
        overallPct: total > 0 ? ((ev.current ?? 0) / total) * 100 : undefined,
        detail: ev.detail ?? '',
      });
    } else if (ev.type === 'log' && (ev.level === 'warn' || ev.level === 'error')) {
      progress?.update({ detail: ev.message ?? '' });
    }
  });
  const outcome = await window.sc.skin
    .upload(
      state.authToken,
      ships.map((s) => ({ shipId: s.ship_id, dir: s.export_dir })),
    )
    .finally(unsubUpload);
  if (outcome.interrupted) {
    progress?.stop();
    return 'interrupted';
  }
  // One tally feeds the card AND the status line (lib/skin-upload-summary):
  // `current / total` is live / attempted, the percentage is that same
  // fraction, and skipped (no livery model) or failed ships are named in the
  // detail line. The old frame painted live over ships.length with a
  // hard-coded 100 % — "251 / 276 (100 %)" — and the status line that
  // explained the gap was overwritten by the cleanup message moments later.
  // ships.length as the total: when the R2 cost gate stops the run, the
  // ships it never reached are named as "not attempted".
  const tally = tallySkinUpload(outcome.results, ships.length, [...outcome.packages, packagesNotBuilt(lostPackages)], notBuilt);
  const notBuiltNames = [...(built.failedShips ?? []).map((s) => s.ship_id), ...lostPackages];
  setLost('hulls', lostNames(outcome.results, outcome.packages, notBuiltNames));
  // Repaint into a terminal state BEFORE the caller stops the clock: the card
  // freezes on whatever this last frame says, so it must not still read
  // "uploading" with a phantom ETA.
  progress?.update({
    ...skinUploadFrame(tally, t),
    indeterminate: false,
    hint: '',
  });
  const status = skinUploadStatus(tally, t);
  state.skinUploadStatus = status.level === 'warn' ? status.message : null;
  // Success is a check mark with its line as the tooltip; a lost ship stays
  // in the status box, because the operator has to act on it.
  setStage('skinsUpload', status.level === 'warn' ? 'warn' : 'done', `${tally.live} / ${tally.attempted}`);
  tipStage('skinsUpload', status.message);
  // The 3D-model tile on Done: ships whose models are live now (fresh + cached).
  notePart('models', { kind: 'count', n: tally.live, warn: status.level === 'warn' ? status.message : undefined });
  if (status.level === 'warn') setAuthStatus(status.message, status.level);
  if (status.level !== 'warn') return 'ok';
  return tally.gate ? 'held' : 'warn';
}

void init();
