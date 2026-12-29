// FIRST: a dev run gets its own userData before anything reads it (#632).
import './dev-user-data.js';
import { app, BrowserWindow, Menu, ipcMain, dialog, shell, clipboard, powerMonitor } from 'electron';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { existsSync, statSync, promises as fsp } from 'node:fs';
import { exec } from 'node:child_process';
import log from 'electron-log';
import { initLogging, logFromRenderer } from './logging.js';
import { getSettings, setTelemetryEnabled, patchSettings, syncAutoStartWithOs } from './settings.js';
import { reportCrash, reportError, reportExtractAbort, reportJobDiagnostics } from './telemetry-reporter.js';
import { safeSend } from '../lib/safe-send.js';
import * as runs from './run-tracker.js';
import { outcomeOf, sumCounts, type MetricOutcome } from '../lib/run-metrics.js';
import { collectDiagnostic, newJobDiagnostics, type JobDiagnostics, type JobOutcome } from '../lib/job-diagnostics.js';
import { classifyExtractAbort, classifyUploadFailure, type ExtractAbortReason } from '../lib/telemetry.js';
import { discoverAll, discoverManual, probeChannel, setRememberedInstall, type DiscoveredChannel } from '../lib/discovery.js';
import { PROFILES, DEFAULT_PROFILE, SELECTABLE_PROFILES, estimateForSize } from '../lib/performance.js';
import { runOAuthFlow } from '../lib/oauth.js';
import { raiseWindow } from '../lib/window-focus.js';
import { settleInitialVisibility, shouldStartHidden } from '../lib/window-visibility.js';
import { uploadBundle, type UploadPayload } from '../lib/uploader.js';
import { createWatchdog, type Watchdog } from '../lib/watchdog.js';
import {
  jobStallReport,
  newStallTracker,
  noteStallEvent,
  stallTimeoutFor,
  type StallEvent,
  type StallTracker,
} from '../lib/job-stall.js';
import { RELEASE_TOKEN, TOOL_VERSION, API_BASE, WEB_BASE, SUPABASE_ANON_KEY } from '../lib/release-token.js';
import { effectiveRing, highestRingFor, isRingPref, type ReleaseRing, type RingPref } from '../lib/update-ring.js';
import {
  initAutoUpdater,
  setUpdateChannel,
  checkForUpdatesSilently,
  installUpdateNow,
  cancelInstallRequest,
  setWorkBusyProbe,
  noteQuitWithStagedUpdate,
  getLastUpdateEvent,
} from './updater.js';
import {
  startExtraction,
  resolvePythonPaths,
  type ExtractRequest,
  type ExtractFinal,
  type PythonExtractEvent,
} from './python-bridge.js';
import {
  reclaimAfterUpload,
  markPartsPending,
  scanAndCleanupDiscovered,
  purgeAllExtracts,
  removeExtract,
  type UploadMarkerInfo,
  type CleanupResult,
} from './cleanup.js';
import {
  startSkinExport,
  ensureConverter,
  type SkinExportRequest,
  type SkinExportFinal,
} from './skin-bridge.js';
import { uploadSkinsOutcome, type SkinUploadResult } from './skin-ingest.js';
import {
  startSilhouetteBuild,
  type SilhouetteBuildRequest,
  type SilhouetteBuildFinal,
} from './silhouette-bridge.js';
import { skinUploadComplete, tallySkinUpload, type SkinUploadOutcome } from '../lib/skin-upload-summary.js';
import { uploadCatalog, type CatalogUploadResult } from './catalog-bridge.js';
import {
  persistAuthResult,
  ensureAccessToken,
  fetchUserRole,
  getSessionStatus,
  clearSession,
  getCachedSnapshot,
  runSync,
} from './session.js';
import { holdForRunningInstall, holdingForInstall } from './install-guard.js';
import * as uploadJob from './upload-session.js';
import * as resources from './resources.js';
import { isInterrupt, PausedError } from '../lib/pause-control.js';
import { ProgressHub } from '../lib/progress-hub.js';
import { initTray, updateTray, destroyTray, notifyHidden, hasTray, type TrayMenuLabels } from './tray.js';
import { applyLedger, decideAutoRun, describeDecision, formatIdentity, pickSubthemeCandidates, type AutoRunDecision, type LedgerVerdict } from '../lib/auto-run.js';
import { jobInstallFit, reopenSilhouettes, type JobInstallFit } from '../lib/resume-compat.js';
import { MANIFEST_FILE, type UploadJobState } from '../lib/upload-job.js';
import { withoutGaveUp } from '../lib/retry-limit.js';
import { clearAttempts, registerRetryLimitIpc, retryLimit } from './retry-limit.js';
import { planSubthemes, type SubthemeKey, type SubthemePlan } from '../lib/subthemes.js';
import { fetchLedger, fetchLiveBuildId, recordLedger, type LedgerKey } from '../lib/subtheme-ledger.js';

// Configure logging + install uncaughtException/unhandledRejection handlers
// before any window or IPC work, so a startup failure lands in main.log and
// crash telemetry instead of vanishing silently (the v0.8.2 failure mode).
initLogging();

const __dirname = dirname(fileURLToPath(import.meta.url));

let mainWindow: BrowserWindow | null = null;

/**
 * Resolve a runtime icon that ships under `build/` in dev but is copied to
 * `<resources>/` in the packaged app (electron-builder extraResources). Same
 * two-layout problem the tray solves — kept here so the BrowserWindow icon is
 * never a dead path in production.
 */
function runtimeIcon(name: string): string {
  const candidates = [
    join(process.resourcesPath ?? '', name),
    join(__dirname, '../../build', name),
  ];
  return candidates.find((p) => p && existsSync(p)) ?? candidates[candidates.length - 1]!;
}

// Main's own copy of pipeline progress — the tray renders from this, and must
// keep working while the window is hidden (i.e. with no renderer listening).
const hub = new ProgressHub();

// Set only by the tray's Quit item / app.quit(): distinguishes "the operator
// wants the process gone" from "the operator clicked X", which merely hides.
let quitting = false;

// Localized tray strings live in the renderer's i18n dictionary, so it pushes
// them to main. English defaults keep the tray sane before the first push (and
// if the renderer never loads).
let trayLabels: TrayMenuLabels = {
  open: 'Open',
  quit: 'Quit',
  pauseUpload: 'Pause upload',
  resumeUpload: 'Resume upload',
  idle: 'Idle',
  extract: 'Extraction',
  upload: 'Upload',
  done: 'done',
  error: 'failed',
  paused: 'paused',
};

function showMainWindow(): void {
  if (!mainWindow) {
    createWindow();
    return;
  }
  // Reliable foregrounding (topmost-flash) so this works even when another app
  // (e.g. the browser right after the OAuth handoff) holds the OS foreground.
  raiseWindow(mainWindow);
}

function quitForReal(): void {
  quitting = true;
  destroyTray();
  app.quit();
}

/** True once the operator has been told where the window went (once per run). */
let hiddenNoticeShown = false;

/** Timestamps of recent renderer-exit reloads (loop guard). */
let rendererReloads: number[] = [];

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 880,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#0d2635', // = --surface-canvas, so resize/launch never flashes a foreign dark
    title: 'Verse Data Uploader',
    icon: runtimeIcon('icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Remove the native menu bar entirely (autoHideMenuBar still shows it on Alt-press).
  mainWindow.setMenu(null);

  // `--hidden` is passed by the autostart login item: come up straight into the
  // tray so an unattended run never steals focus at login. A never-shown window
  // still renders (visibilityState 'visible'), so the hidden start hides it
  // explicitly — see lib/window-visibility.ts.
  const startHidden = shouldStartHidden(process.argv, getSettings().minimizeToTray);
  mainWindow.on('ready-to-show', () => {
    if (mainWindow) settleInitialVisibility(mainWindow, startHidden);
  });

  // X = minimize to tray. Intercept `close` (not `closed`) so the window is
  // merely hidden and any running extraction/upload keeps going. Guarded by
  // hasTray(): without a tray icon, hiding would make the app unreachable with
  // no way to get it back — in that case fall through to a real close.
  mainWindow.on('close', (e) => {
    if (quitting || !getSettings().minimizeToTray || !hasTray()) return;
    e.preventDefault();
    mainWindow?.hide();
    if (!hiddenNoticeShown) {
      hiddenNoticeShown = true;
      notifyHidden(trayLabels.hiddenHint ?? 'Still running in the tray.');
    }
  });

  // A destroyed window must not stay in `mainWindow`: showMainWindow() would
  // raise a dead object instead of building a new one.
  const win = mainWindow;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  // The renderer can exit under a hidden (tray) window — 2026-11-10 it left
  // "clean-exit" behind and every later progress push hit a disposed frame.
  // Bring the UI back instead of leaving the job running against nothing; the
  // job itself lives in main and is unaffected. Capped so a renderer that dies
  // on load cannot reload in a tight loop.
  win.webContents.on('render-process-gone', (_e, details) => {
    if (quitting || win.isDestroyed()) return;
    const now = Date.now();
    rendererReloads = rendererReloads.filter((t) => now - t < 60_000);
    if (rendererReloads.length >= 3) {
      log.error('[window] renderer keeps exiting — not reloading again', { reason: details.reason });
      return;
    }
    rendererReloads.push(now);
    log.warn('[window] renderer gone, reloading', { reason: details.reason, exitCode: details.exitCode });
    try {
      win.webContents.reload();
    } catch (err) {
      log.warn('[window] reload after renderer exit failed', err);
    }
  });

  // Windows is logging off / shutting down under a running job. The process
  // dies right after this, without `before-quit`, so without this line the log
  // just stops mid-heartbeat — 2026-11-15 a foreign `shutdown /s` ended a
  // 5-hour run at 07:04 and nothing said why. The job file already holds the
  // resume point; this only names it.
  win.on('session-end', (e) => {
    const reasons = (e as unknown as { reasons?: string[] }).reasons ?? [];
    let resume = 'no upload job';
    try {
      const v = uploadJob.view();
      if (v.state) resume = `upload job ${v.state.jobId} ${v.state.status}${v.resumeHint ? `, resumes at ${v.resumeHint}` : ''}`;
    } catch {
      /* the line matters more than its detail */
    }
    log.warn(
      `[app] Windows session ending${reasons.length ? ` (${reasons.join(', ')})` : ''} — ` +
        `${activeJobs.size} sidecar job(s) running; ${resume}`,
    );
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // Only hand real web links to the OS browser. A renderer-driven window.open()
    // to file:// or a custom scheme must never reach shell.openExternal — that is
    // an arbitrary-protocol launch surface. Everything is denied in-window either
    // way; this just gates the external hand-off.
    try {
      const { protocol } = new URL(url);
      if (protocol === 'https:' || protocol === 'http:') {
        void shell.openExternal(url);
      } else {
        log.warn('[window-open] refused non-web url', { url });
      }
    } catch {
      log.warn('[window-open] refused unparseable url', { url });
    }
    return { action: 'deny' };
  });

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

// ============= IPC handlers =============

ipcMain.handle('sc:env', () => ({
  toolVersion: TOOL_VERSION,
  apiBase: API_BASE,
  webBase: WEB_BASE,
  releaseTokenFingerprint: RELEASE_TOKEN.slice(0, 8) + '…',
  platform: process.platform,
  // True only for the unattended autostart launch (`--hidden`). The renderer
  // uses this to require a fresh interactive login on a normal (foreground)
  // start, while letting the unattended auto-run reuse the persisted session.
  startedHidden: process.argv.includes('--hidden'),
}));

/**
 * A bearer token that is guaranteed fresh at call time. `ensureAccessToken`
 * silently refreshes a near-expiry session via the stored refresh token, so a
 * multi-hour upload keeps authorising instead of dying ~1h in. Falls back to the
 * token the renderer captured at stage start if the session store is somehow
 * unavailable.
 */
async function freshToken(fallback: string): Promise<string> {
  try {
    const r = await ensureAccessToken();
    return r.token ?? fallback;
  } catch {
    return fallback;
  }
}

// ============= Settings / Telemetry IPC =============

/** Everything the UI may see — deliberately excludes the opaque installId. */
function publicSettings(): {
  telemetryEnabled: boolean;
  minimizeToTray: boolean;
  autoStart: boolean;
  afterAutoRun: 'keep' | 'quit' | 'shutdown';
  autoRunPreset: 'gaming' | 'balanced' | 'full';
  whenDoneLast: 'nothing' | 'quit';
  updateChannel: RingPref;
  autoRing: ReleaseRing;
  pkgFps: boolean;
  pkgItems: boolean;
  pkgArmor: boolean;
  language?: string;
} {
  const s = getSettings();
  // Never expose the raw installId to the renderer — it is an internal, opaque
  // dedup id.
  return {
    telemetryEnabled: s.telemetryEnabled,
    minimizeToTray: s.minimizeToTray,
    autoStart: s.autoStart,
    afterAutoRun: s.afterAutoRun,
    autoRunPreset: s.autoRunPreset,
    whenDoneLast: s.whenDoneLast,
    updateChannel: s.updateChannel,
    autoRing: s.autoRing,
    pkgFps: s.pkgFps,
    pkgItems: s.pkgItems,
    pkgArmor: s.pkgArmor,
    ...(s.language !== undefined ? { language: s.language } : {}),
  };
}

ipcMain.handle('sc:settings:get', () => publicSettings());

/** Ring the updater follows right now (see `followRing`). */
let followedRing: ReleaseRing | null = null;

/**
 * Point the updater at the ring the settings resolve to — the pin, or under
 * 'auto' the highest ring the account's role last reached. Only a real change
 * re-checks the feed.
 */
function followRing(): void {
  const s = getSettings();
  const ring = effectiveRing(s.updateChannel, s.autoRing);
  if (ring === followedRing) return;
  followedRing = ring;
  setUpdateChannel(ring);
}

/**
 * Record the ring 'auto' resolves to for this account. A 'viewer' answer only
 * counts without a session: fetchUserRole() collapses every transient failure
 * to 'viewer', and that must not drop an admin back to stable mid-session.
 */
function noteRoleRing(
  role: 'admin' | 'collaborator' | 'viewer',
  signedIn: boolean,
  explicitSignOut = false,
): void {
  if (role === 'viewer' && signedIn) return;
  // No token + 'viewer' is what fetchUserRole() answers while the session is
  // merely not ready (token refresh pending, offline start). That used to
  // overwrite the persisted ring with 'stable' and re-point the updater at the
  // stable feed — an admin/collaborator then saw no alpha/beta update at start.
  // Only a deliberate sign-out may drop the ring.
  if (role === 'viewer' && !signedIn && !explicitSignOut) return;
  const ring = highestRingFor(role);
  if (getSettings().autoRing !== ring) patchSettings({ autoRing: ring });
  followRing();
}

ipcMain.handle('sc:settings:setTelemetry', (_e, enabled: boolean) => {
  setTelemetryEnabled(Boolean(enabled));
  return publicSettings();
});

ipcMain.handle(
  'sc:settings:patch',
  (
    _e,
    partial: {
      minimizeToTray?: boolean;
      autoStart?: boolean;
      afterAutoRun?: 'keep' | 'quit' | 'shutdown';
      autoRunPreset?: 'gaming' | 'balanced' | 'full';
      whenDoneLast?: 'nothing' | 'quit';
      updateChannel?: RingPref;
      pkgFps?: boolean;
      pkgItems?: boolean;
      pkgArmor?: boolean;
      language?: string;
    },
  ) => {
    // Whitelist: the renderer must not be able to write arbitrary keys (e.g.
    // overwrite installId) by posting an unexpected object.
    const clean: Parameters<typeof patchSettings>[0] = {};
    if (typeof partial?.minimizeToTray === 'boolean') clean.minimizeToTray = partial.minimizeToTray;
    if (typeof partial?.autoStart === 'boolean') clean.autoStart = partial.autoStart;
    if (
      partial?.autoRunPreset === 'gaming' ||
      partial?.autoRunPreset === 'balanced' ||
      partial?.autoRunPreset === 'full'
    ) {
      clean.autoRunPreset = partial.autoRunPreset;
    }
    if (partial?.whenDoneLast === 'nothing' || partial?.whenDoneLast === 'quit') {
      clean.whenDoneLast = partial.whenDoneLast;
    }
    if (
      partial?.afterAutoRun === 'keep' ||
      partial?.afterAutoRun === 'quit' ||
      partial?.afterAutoRun === 'shutdown'
    ) {
      clean.afterAutoRun = partial.afterAutoRun;
    }
    if (isRingPref(partial?.updateChannel)) clean.updateChannel = partial.updateChannel;
    if (typeof partial?.pkgFps === 'boolean') clean.pkgFps = partial.pkgFps;
    if (typeof partial?.pkgItems === 'boolean') clean.pkgItems = partial.pkgItems;
    if (typeof partial?.pkgArmor === 'boolean') clean.pkgArmor = partial.pkgArmor;
    if (typeof partial?.language === 'string' && partial.language.length > 0) {
      clean.language = partial.language;
    }
    patchSettings(clean);
    // Re-point the auto-updater when the ring changed (re-checks the new feed).
    if (clean.updateChannel) followRing();
    return publicSettings();
  },
);

// ============= System power IPC =============

/** Run a shell command, resolving ok/err instead of throwing. */
function execAsync(cmd: string): Promise<{ ok: boolean; error?: string }> {
  return new Promise((resolve) => {
    exec(cmd, (err) => {
      if (err) {
        log.warn('[system] command failed', { cmd, error: err.message });
        resolve({ ok: false, error: err.message });
      } else {
        resolve({ ok: true });
      }
    });
  });
}

// Schedule an OS shutdown with a cancelable grace window. The renderer only asks
// after a fully-confirmed upload AND when the operator opted in. `delaySeconds`
// is sanitised to a non-negative integer; the message is a fixed literal — no
// user-controlled data reaches the shell.
/**
 * Close the program from the renderer — the unattended launch's way out when
 * there was nothing to upload (feedback 71b1e402). Goes through `quitForReal`
 * so the tray icon is destroyed and `before-quit` still gets to flush pending
 * job telemetry; a plain `window.close()` would only hide us into the tray.
 */
ipcMain.handle('sc:system:quit', () => {
  log.info('[autorun] nothing to do after an unattended start — closing');
  quitForReal();
  return { ok: true };
});

ipcMain.handle('sc:system:shutdown', (_e, delaySeconds?: number) => {
  const secs =
    typeof delaySeconds === 'number' && Number.isFinite(delaySeconds)
      ? Math.max(0, Math.floor(delaySeconds))
      : 60;
  if (process.platform === 'win32') {
    return execAsync(`shutdown /s /t ${secs} /c "Verse Companion: upload complete."`);
  }
  if (process.platform === 'darwin' || process.platform === 'linux') {
    // Unix `shutdown` takes minutes, not seconds, and typically needs privileges.
    const mins = Math.max(1, Math.ceil(secs / 60));
    return execAsync(`shutdown -h +${mins}`);
  }
  return Promise.resolve({ ok: false, error: `unsupported platform: ${process.platform}` });
});

ipcMain.handle('sc:system:abortShutdown', () => {
  if (process.platform === 'win32') return execAsync('shutdown /a');
  if (process.platform === 'darwin' || process.platform === 'linux') return execAsync('shutdown -c');
  return Promise.resolve({ ok: false, error: `unsupported platform: ${process.platform}` });
});

// ============= Tray IPC =============

// The renderer owns the i18n dictionary, so it pushes resolved tray strings to
// main on boot and on every locale change.
ipcMain.on('sc:tray:labels', (_e, labels: Partial<TrayMenuLabels>) => {
  trayLabels = { ...trayLabels, ...labels };
  updateTray(hub.get());
});

// ============= Auto-run IPC =============

/**
 * Decide whether to run the pipeline unattended: local data.p4k vs. what the
 * server already holds. Pure decision in `lib/auto-run`; this only gathers the
 * inputs. The renderer performs the run, because it owns the stage sequencing.
 */
ipcMain.handle('sc:autorun:decide', async (_e, signedIn: boolean): Promise<AutoRunDecision> => {
  // Uploading a new game patch has no switch any more — every launch looks.
  const channels = await discoverAll();
  const decision = decideAutoRun({
    signedIn: Boolean(signedIn),
    channels,
    snapshot: getCachedSnapshot(),
  });
  for (const c of channels) {
    log.info(
      `[autorun] ${c.channel} install: ${formatIdentity(c.version, c.buildNumber)} (from ${c.versionSource ?? 'unknown'})`,
    );
  }
  log.info(`[autorun] identity check: ${describeDecision(decision)}`);
  if (!decision.run && decision.reason !== 'already-uploaded') return decision;

  // The identity says "differs" or "same" — the ledger says which PARTS of
  // this exact build the server holds at this uploader's revisions. Only a
  // ledger that was actually read (`reason: 'ledger'`) may start or stop a run
  // (lib/auto-run.ts `applyLedger`).
  const { token } = await ensureAccessToken();
  if (!token) return decision;
  const verdicts: LedgerVerdict[] = [];
  for (const channel of pickSubthemeCandidates(channels)) {
    const key = ledgerKeyOf(channel);
    const ledger = await fetchLedger({ apiBase: API_BASE, anonKey: SUPABASE_ANON_KEY, accessToken: token }, key);
    const plan = planSubthemes({ buildNumber: key.buildNumber, ledger, force: false });
    verdicts.push({ channel, plan: withoutGaveUp(plan, retryLimit().gaveUp(key)) });
  }
  const final = applyLedger(decision, verdicts);
  log.info(`[autorun] ${describeDecision(final)}`);
  return final;
});

/** The ledger key of an install — the same identity the header and the run use. */
function ledgerKeyOf(channel: { channel: string; version?: string | null; buildNumber?: string | null }): LedgerKey {
  return { channel: channel.channel, patchVersion: channel.version ?? '', buildNumber: channel.buildNumber ?? '' };
}

/**
 * A finished extract of this exact build still on disk — what a models-only
 * run continues from (`skins/_build_manifest.json` drives the hull build).
 * Matched on channel + build number from the extract's own manifest.json, so a
 * folder named after an older label (`LIVE-4.10.0`) still counts. Null = none;
 * the run then extracts as before.
 */
ipcMain.handle(
  'sc:extract:reuse',
  async (_e, req: { installPath: string; channel: string; buildNumber: string; patchVersion: string }) => {
    const root = join(String(req.installPath ?? ''), '.sc-companion-extracts');
    let names: string[] = [];
    try {
      names = await fsp.readdir(root);
    } catch {
      return null;
    }
    for (const name of names) {
      const dir = join(root, name);
      try {
        const manifestPath = join(dir, 'manifest.json');
        const m = JSON.parse(await fsp.readFile(manifestPath, 'utf-8')) as Record<string, unknown>;
        if (String(m.channel ?? '').toUpperCase() !== String(req.channel).toUpperCase()) continue;
        if (String(m.build_number ?? '').trim() !== String(req.buildNumber).trim()) continue;
        await fsp.access(join(dir, 'skins', '_build_manifest.json'));
        log.info(`[autorun] models-only: reusing extract ${dir} (labelled ${String(m.patch_version)})`);
        return {
          channel: String(m.channel),
          // The identity of the install, not the folder's old label.
          patch_version: String(req.patchVersion || m.patch_version),
          build_number: String(m.build_number),
          schema_version: Number(m.schema_version ?? 0),
          quality_score: Number(m.quality_score ?? 0),
          entity_counts: (m.entity_counts ?? {}) as Record<string, number>,
          manifest_path: manifestPath,
          output_dir: dir,
          tool_version: String(m.tool_version ?? ''),
        };
      } catch {
        /* not a usable extract */
      }
    }
    log.info(`[autorun] models-only: no extract of ${req.channel} build ${req.buildNumber} on disk`);
    return null;
  },
);

/**
 * Which subthemes this run can leave out: the server's ledger for the same
 * channel + patch + build, compared against this uploader's subtheme
 * revisions. Unreadable ledger, unknown build or no session = skip nothing.
 */
ipcMain.handle(
  'sc:subthemes:plan',
  async (_e, key: LedgerKey, force: boolean, automatic: boolean): Promise<SubthemePlan> => {
    const { token } = await ensureAccessToken();
    const ledger = token
      ? await fetchLedger({ apiBase: API_BASE, anonKey: SUPABASE_ANON_KEY, accessToken: token }, key)
      : null;
    const open = planSubthemes({ buildNumber: key.buildNumber, ledger, force: Boolean(force) });
    // Only a run the uploader started itself leaves out what it gave up on.
    const plan = automatic ? withoutGaveUp(open, retryLimit().gaveUp(key)) : open;
    log.info(
      `[subthemes] ${key.channel} ${key.patchVersion} build ${key.buildNumber || '?'}: ` +
        `skip [${plan.skip.join(', ')}] pending [${plan.pending.join(', ')}] ` +
        `gave up [${(plan.gaveUp ?? []).map((g) => g.part).join(', ')}] (${plan.reason})`,
    );
    return plan;
  },
);

registerRetryLimitIpc();

/** Note in the ledger that these subthemes fully landed for this build. */
ipcMain.handle(
  'sc:subthemes:record',
  async (_e, key: LedgerKey, subthemes: SubthemeKey[]): Promise<boolean> => {
    const { token } = await ensureAccessToken();
    if (!token) return false;
    const ok = await recordLedger(
      { apiBase: API_BASE, anonKey: SUPABASE_ANON_KEY, accessToken: token },
      key,
      subthemes,
      TOOL_VERSION,
    );
    if (ok) clearAttempts(key, subthemes);
    log.info(
      `[subthemes] record [${subthemes.join(', ')}] for ${key.channel} ${key.patchVersion} ` +
        `build ${key.buildNumber}: ${ok ? 'ok' : 'failed'}`,
    );
    return ok;
  },
);

// ============= Renderer logging / crash forwarding =============

ipcMain.on('sc:log:write', (_e, level: string, message: string) => {
  logFromRenderer(typeof level === 'string' ? level : 'info', String(message ?? ''));
});

ipcMain.on(
  'sc:log:crash',
  (_e, payload: { name?: string; message?: string; stack?: string | null }) => {
    logFromRenderer('error', `crash: ${payload?.name ?? 'Error'}: ${payload?.message ?? ''}`);
    void reportCrash({
      errorType: 'renderer',
      name: payload?.name ?? 'Error',
      message: payload?.message ?? '',
      stack: payload?.stack ?? null,
    });
  },
);

ipcMain.handle('sc:discover', async () => {
  const timer = runs.startPhase('install');
  try {
    const found = await discoverAll();
    timer.finish(found.length > 0 ? 'ok' : 'skipped', { items: found.length, manual: false });
    return found;
  } catch (err) {
    timer.finish('error', { manual: false });
    throw err;
  }
});

ipcMain.handle('sc:discoverManual', async (_e, folderPath: string) => {
  const timer = runs.startPhase('install');
  const found = await discoverManual(folderPath).catch((err: unknown) => {
    timer.finish('error', { manual: true });
    throw err;
  });
  timer.finish(found ? 'ok' : 'skipped', { items: found ? 1 : 0, manual: true });
  // A folder the operator had to pick by hand is remembered (settings.json in
  // userData survives updates) — the next launch finds it without asking.
  if (found) rememberInstall(found.installPath);
  return found;
});

/**
 * The installs already on screen, read again without the full search. The Install
 * step polls this, so a game update that ends while the app is open shows up.
 */
ipcMain.handle('sc:install:probe', async (_e, paths: unknown): Promise<DiscoveredChannel[]> => {
  const list = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string').slice(0, 16) : [];
  const found = await Promise.all(list.map((p) => probeChannel(p, 'manual').catch(() => null)));
  return found.filter((c): c is DiscoveredChannel => c !== null);
});

/** The operator chose one of several installs — keep that choice for the next launch. */
ipcMain.handle('sc:rememberInstall', async (_e, installPath: unknown) => {
  if (typeof installPath !== 'string' || installPath.length === 0 || installPath.length > 1024) return false;
  // Only a folder that really is a channel with a Data.p4k gets persisted.
  const found = await discoverManual(installPath);
  if (!found || found.installPath.toLowerCase() !== installPath.toLowerCase()) return false;
  rememberInstall(found.installPath);
  return true;
});

function rememberInstall(installPath: string): void {
  if (getSettings().gamePath === installPath) return;
  patchSettings({ gamePath: installPath });
  setRememberedInstall(installPath);
  log.info(`[discovery] remembered install ${installPath}`);
}

ipcMain.handle('sc:pickFolder', async () => {
  if (!mainWindow) return null;
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Star-Citizen-Channel-Ordner wählen',
    properties: ['openDirectory'],
  });
  return result.canceled ? null : (result.filePaths[0] ?? null);
});

// Only the profiles that do what they say. `auto` stays defined (the throttle
// still accepts it, and Phase 2 will implement it) but is not offered: as a
// pill it read "Smart" while its only real effect was BelowNormal, so the
// smart-sounding choice quietly made the run slower than Standard.
ipcMain.handle('sc:profiles', () => ({
  profiles: Object.fromEntries(SELECTABLE_PROFILES.map((id) => [id, PROFILES[id]])),
  default: DEFAULT_PROFILE,
}));

ipcMain.handle('sc:estimate', (_e, profileId: keyof typeof PROFILES, sizeBytes: number) =>
  estimateForSize(profileId, sizeBytes),
);

// ============= Resource limits IPC =============
//
// The limits are owned by MAIN (`main/resources.ts`): they have to keep
// steering sidecars that outlive a renderer reload, and only main knows their
// pids. The renderer's panel holds a display mirror; every change is pushed to
// the running governors at once and broadcast to every window.

ipcMain.handle('sc:resources:get', () => resources.view());
ipcMain.handle('sc:resources:set', (_e, partial: unknown) => resources.setLimits(partial));
ipcMain.handle('sc:resources:preset', (_e, id: unknown) => resources.applyPreset(id));
ipcMain.handle('sc:resources:autoRunPreset', (_e, id: unknown) => resources.applyAutoRunPreset(id));
ipcMain.handle('sc:resources:restoreOperator', () => resources.restoreOperatorLimits());
ipcMain.handle('sc:resources:detectDisk', (_e, path: unknown, workPath?: unknown) => resources.detectDisk(path, workPath));
// Compat shim: the GPU limit `gpuPct` (sc:resources:set) replaced the switch.
ipcMain.handle('sc:resources:setUseGpu', (_e, on: unknown) => resources.setUseGpu(on));
ipcMain.handle('sc:resources:watch', (_e, on: unknown) => resources.watch(on === true));

ipcMain.handle('sc:authenticate', async () => {
  const result = await runOAuthFlow(WEB_BASE);
  // Persist the session (encrypted) so the operator signs in ONCE. Best-effort:
  // a keyring-less OS falls back to in-memory (re-auth next launch).
  if (result.ok) {
    try {
      await persistAuthResult(result);
    } catch {
      /* persistence is best-effort; never block the auth result on it */
    }
    // The OAuth handoff finishes in the browser, which now owns the OS
    // foreground. Pull our window back to the front so the operator lands in
    // the uploader instead of having to alt-tab back from the "you can close
    // this window" browser tab.
    try {
      showMainWindow();
    } catch {
      /* foregrounding is best-effort; never block the auth result on it */
    }
  }
  return result;
});

// ============= Session / Sync IPC =============

ipcMain.handle('sc:session:status', async () => getSessionStatus());

ipcMain.handle('sc:session:token', async () => {
  const r = await ensureAccessToken();
  return { token: r.token, email: r.email, reconnect: r.reconnect, retry: r.retry };
});

ipcMain.handle('sc:session:signOut', () => {
  clearSession();
  noteRoleRing('viewer', false, true);
  return { ok: true };
});

ipcMain.handle('sc:session:role', async () => {
  const role = await fetchUserRole();
  const { token } = await ensureAccessToken();
  noteRoleRing(role, Boolean(token));
  return role;
});

ipcMain.handle('sc:sync:cached', () => getCachedSnapshot());

ipcMain.handle('sc:sync:start', async (event) =>
  runSync((p) => safeSend(event.sender, 'sc:sync:event', p)),
);

// ============= Resumable upload-job IPC =============

// The job file is the only thing that survives a kill, so every stage boundary
// below writes through it before doing network work.

ipcMain.handle('sc:upload:job', () => uploadJob.view());

// After a restart the renderer has no extraction result to resume with — hand
// it one rebuilt from the durable job + manifest (or say why that is impossible).
ipcMain.handle('sc:upload:rehydrate', () => uploadJob.rehydrate());

ipcMain.handle('sc:upload:begin', (_e, outDir: string, nat: { channel: string; patchVersion: string; buildNumber: string }) => {
  const startedAt = Date.now();
  const state = uploadJob.begin(outDir, nat);
  runs.setIdentity({ gameChannel: nat?.channel, patchVersion: nat?.patchVersion, buildNumber: nat?.buildNumber });
  // An adopted job (created before this call) is a continuation of an earlier run.
  runs.startRun('upload', { jobId: state.jobId, resumed: state.createdAt < startedAt - 1000 });
  return state;
});

/**
 * Stop local sidecar work that a cooperative checkpoint can never reach.
 *
 * The catalog stage is a chunk loop inside THIS process, so `PauseControl`
 * unwinds it at the next boundary. The 3D-skin **build** is a Python child that
 * runs for hours and never asks anyone for permission — so before this, hitting
 * Pause during a build looked completely dead: the job file flipped to
 * `paused`, the button did its thing, and the machine kept grinding for another
 * two hours.
 *
 * Killing it is safe precisely because that build is resumable:
 * `skin_export_app` writes a ship's `skins.json` only once that ship is fully
 * exported, and `--skip-existing` keys on exactly that file — so a resume
 * rebuilds only the one ship that was in flight and skips everything already
 * finished. Returns true when something was actually interrupted.
 */
function interruptLocalSkinBuild(): boolean {
  let hit = false;
  for (const job of activeJobs.values()) {
    // The silhouette build is the other long local stage (up to ~1 h). Its
    // handler already maps `cancelled` to the job signal and its per-item cache
    // makes a resume cheap — but pause never reached it, so "Pausiere…" sat on
    // screen while it ground on.
    if (job.kind !== 'skin' && job.kind !== 'silhouette') continue;
    job.cancel();
    hit = true;
  }
  if (hit) log.info('[upload-job] pause/cancel interrupted the in-flight local build (skins/silhouettes)');
  return hit;
}

/** The install a job's extract lies in, and whether the job still belongs to its game build. */
async function installOfJob(job: UploadJobState): Promise<{ fit: JobInstallFit; install: DiscoveredChannel | null }> {
  const root = installRootOf(job.outDir)[0];
  const install = root ? await probeChannel(root, 'manual').catch(() => null) : null;
  return { fit: jobInstallFit(job, install), install };
}

/** True when the extract folder still holds the job's build: a newer extraction reuses the folder name. */
async function extractIsOf(job: UploadJobState): Promise<boolean> {
  try {
    const m = JSON.parse(await fsp.readFile(join(job.outDir, MANIFEST_FILE), 'utf-8')) as { build_number?: unknown };
    return String(m.build_number ?? '').trim() === job.nat.buildNumber.trim();
  } catch {
    return false;
  }
}

/**
 * Does the interrupted upload still belong to the installed game? One made from
 * a build the launcher has replaced is cleared here: job file and extract, both
 * local. Nothing is deleted on the server, and the content-keyed caches stay.
 */
ipcMain.handle(
  'sc:upload:checkInstall',
  async (_e, resuming: unknown): Promise<{ fit: JobInstallFit; jobBuild?: string; installedBuild?: string }> => {
    const busy = (): boolean => activeJobs.size > 0 || (resuming !== true && uploadJob.isRunInFlight());
    if (busy()) return { fit: 'fits' };
    const { state: job, resumable } = uploadJob.view();
    if (!job || !resumable) return { fit: 'fits' };
    const { fit, install } = await installOfJob(job);
    // The probe took a moment: the job may have moved on meanwhile.
    if (busy() || uploadJob.get()?.jobId !== job.jobId) return { fit: 'fits' };
    if (fit === 'updating' && resuming === true && uploadJob.isRunInFlight()) {
      // The tray marks the job as running before the renderer asks here.
      uploadJob.pause();
      hub.setPaused(true);
    }
    if (fit !== 'superseded') return { fit };
    const installedBuild = install?.buildNumber ?? '';
    uploadJob.dropSuperseded(job, installedBuild);
    hub.reset();
    runs.endRun('upload', 'cancelled');
    if (await extractIsOf(job)) await removeExtract(job.outDir);
    return { fit, jobBuild: job.nat.buildNumber, installedBuild };
  },
);

/**
 * The local builds read the install's Data.p4k. When the launcher replaced (or
 * is replacing) the job's build mid-run, stop like a pause: the next look at the
 * job (`sc:upload:checkInstall`) then waits or clears it.
 */
async function pauseIfGameMovedOn(): Promise<boolean> {
  const job = uploadJob.get();
  if (!job) return false;
  const { fit, install } = await installOfJob(job);
  if (fit === 'fits') return false;
  log.warn(`[upload-job] stopped before a local build: job is for build ${job.nat.buildNumber}, install ${install?.buildNumber ?? '?'} (${fit})`);
  hub.setPaused(true);
  runs.pauseUpload();
  uploadJob.pause();
  return true;
}

ipcMain.handle('sc:upload:pause', () => {
  hub.setPaused(true);
  runs.pauseUpload();
  const view = uploadJob.pause();
  // Do this AFTER the job flipped to `paused`: the renderer reads the job view
  // to tell "operator paused me" apart from "the build crashed".
  interruptLocalSkinBuild();
  return view;
});
ipcMain.handle('sc:upload:resume', () => {
  hub.setPaused(false);
  runs.resumeUpload();
  return uploadJob.resume();
});
// NOTE: deliberately NO telemetry here. A cancelled upload loses nothing — the
// persisted job file lets the operator resume it — so it is not an incident.
// Only *extraction* aborts are reported (see requestExtractAbort).
ipcMain.handle('sc:upload:cancel', () => {
  hub.setPaused(false);
  hub.finish('upload', 'error');
  runs.endRun('upload', 'cancelled');
  const view = uploadJob.cancel();
  interruptLocalSkinBuild();
  return view;
});

// Record a hard stage failure without dropping the job file, so the upload view
// can still offer "continue" instead of silently starting the next run from
// zero. (`finish` is the success path — it deletes the job.)
ipcMain.handle('sc:upload:fail', (_e, error: string) => {
  uploadJob.fail(String(error ?? 'unknown'));
  hub.setPaused(false);
  hub.finish('upload', 'error');
  runs.endRun('upload', 'error');
  return uploadJob.view();
});
ipcMain.handle('sc:upload:finish', () => {
  uploadJob.finish();
  hub.setPaused(false);
  hub.finish('upload', 'done');
  runs.endRun('upload', 'ok');
  return { ok: true };
});

ipcMain.handle('sc:upload', async (_e, payload: UploadPayload) => {
  // Skip a bundle POST this job already confirmed — a resume must not create a
  // second bundle row for the same extract.
  const job = uploadJob.get();
  if (job?.bundle.status === 'done' && job.bundle.bundleId) {
    return { ok: true, bundleId: job.bundle.bundleId, prevBundleId: null, diffSummary: null };
  }
  // Record the attempt BEFORE the POST: if we die in-flight we cannot know
  // whether the row landed, and `bundleNeedsRetry` uses this to say so.
  uploadJob.update((s) => ({ ...s, bundle: { ...s.bundle, status: 'running', attempted: true } }));
  hub.start('upload');
  hub.update('upload', 'bundle', null);
  const timer = runs.startPhase('bundle');
  // Refresh the token right before the POST — a resume can fire this long after
  // the renderer captured its token.
  const result = await uploadBundle(API_BASE, {
    ...payload,
    accessToken: await freshToken(payload.accessToken),
  }).catch((err: unknown) => {
    timer.finish('error', undefined, 'exception');
    throw err;
  });
  timer.finish(
    result.ok ? 'ok' : result.error === 'duplicate' ? 'skipped' : 'error',
    { items: sumCounts(payload.entityCounts), duplicate: result.error === 'duplicate' },
    result.ok || result.error === 'duplicate' ? null : classifyUploadFailure(result),
  );
  // `duplicate` = the server already holds this channel/patch/build from an
  // equal or newer uploader — the bundle stage's goal is met. Record it as done
  // so a resume (or the documented "discard and re-extract" recovery) moves on
  // to the codex stage instead of hitting the same 409 forever.
  if (result.ok || result.error === 'duplicate') {
    uploadJob.update((s) => ({
      ...s,
      bundle: { status: 'done', bundleId: result.bundleId ?? null, attempted: true },
    }));
  }
  // A timed-out upload throws nothing (we catch the AbortError internally), so
  // surface it to crash telemetry here — otherwise a hung upload is invisible.
  // `duplicate` is reported as nothing: the bundle was already there (#391).
  const failureReport = classifyUploadFailure(result);
  if (failureReport === 'timeout') {
    void reportCrash({
      errorType: 'timeout',
      name: 'UploadTimeout',
      message: 'ingest-bundle upload aborted after client timeout',
      stack: null,
      extra: { channel: payload.channel, patchVersion: payload.patchVersion },
    });
  } else if (failureReport === 'upload-failed') {
    // Handled upload failure (HTTP 4xx/5xx, network error) — surfaced to the
    // operator but previously never telemetried (#212), so the dashboard showed
    // 0 errors while operators hit them.
    void reportError('upload-failed', new Error(result.error ?? 'upload failed'), {
      channel: payload.channel,
      patchVersion: payload.patchVersion,
    });
  }
  return result;
});

// Sandboxed renderers can't reach the `clipboard` module, and navigator.clipboard
// is unreliable over file:// — route copy requests through the main process.
ipcMain.handle('sc:clipboard:write', (_e, text: string) => {
  clipboard.writeText(typeof text === 'string' ? text : String(text));
  return { ok: true };
});

// ============= Auto-Update IPC =============

ipcMain.handle('sc:update:status', () => getLastUpdateEvent());
// Fire-and-forget silent check driven by renderer navigation — results flow
// back through the sc:update:event broadcast, so no reply is needed.
ipcMain.on('sc:update:check-silent', () => checkForUpdatesSilently());
// The installer kills the app (and with it a running job and its python
// children, which may still hold files it has to replace). So the install click
// never kills work: while a job child runs - extraction, skin or silhouette
// build - or an upload run is in flight (the catalog upload is no activeJob, and
// between pipeline steps no child runs while the run is still going), the
// request stays standing and installs once the work ended or was paused.
setWorkBusyProbe(() => activeJobs.size > 0 || uploadJob.isRunInFlight());
// The renderer forgets its own run flags when it is reloaded (render-process-gone
// below) while main keeps working; its auto-run asks here first so a reloaded UI
// never starts a second extraction or upload beside the live one.
ipcMain.handle('sc:work:busy', () => activeJobs.size > 0 || uploadJob.isRunInFlight());
ipcMain.handle('sc:update:install', () => installUpdateNow());
ipcMain.handle('sc:update:cancel-install', () => cancelInstallRequest());

// ============= Extract IPC =============

interface ActiveJob {
  /** Extraction aborts are telemetried; skin exports are not. */
  kind: 'extract' | 'skin' | 'silhouette';
  cancel: () => void;
  /**
   * Set the moment an abort is *requested* (operator cancel / app quit). Two
   * jobs it does: it records why, and it marks the abort as already reported so
   * the promise-resolution path doesn't send a second, duplicate event.
   */
  abortReason: ExtractAbortReason | null;
  startedAt: number;
  /** Last progress the sidecar reported — context for the abort payload. */
  lastPhase: string | null;
  lastPct: number | null;
  /** Where this job writes. The extract purge must never delete it. */
  outDir: string | null;
  /**
   * Every [warn] / [err] line the sidecar streamed, reported once at the end
   * (lib/job-diagnostics). The operator sees them in the run view; without
   * this the dashboard never did.
   */
  diagnostics: JobDiagnostics;
}
const activeJobs = new Map<string, ActiveJob>();

function newActiveJob(kind: ActiveJob['kind'], outDir: string | null = null): ActiveJob {
  return {
    kind,
    cancel: () => {},
    abortReason: null,
    startedAt: Date.now(),
    lastPhase: null,
    lastPct: null,
    outDir,
    diagnostics: newJobDiagnostics(),
  };
}

/**
 * Send the job's collected log diagnostics. Called from the same places as
 * the abort/outcome reports so a run that both aborted AND warned yields two
 * rows that name the same jobId — the abort says it stopped, this says what
 * it complained about on the way.
 */
function reportJobLog(
  kind: string,
  jobId: string,
  job: ActiveJob,
  final: { ok: boolean; error?: string | null },
  extra: { channel?: string | null; patchVersion?: string | null } = {},
): void {
  const outcome: JobOutcome = job.abortReason
    ? job.abortReason === 'error' ? 'failed' : job.abortReason
    : final.ok ? 'ok' : 'failed';
  void reportJobDiagnostics(job.diagnostics, {
    kind,
    jobId,
    outcome,
    phase: job.lastPhase,
    pct: job.lastPct,
    elapsedMs: Date.now() - job.startedAt,
    ...extra,
  });
}

/** Output dirs of every job running right now — the purge's keep-list. */
function liveJobOutDirs(): string[] {
  return [...activeJobs.values()].map((j) => j.outDir).filter((d): d is string => !!d);
}

/**
 * The install root behind an extract dir (`<root>/.sc-companion-extracts/<run>`),
 * as a 0- or 1-element list to hand the purge as an extra root. Keeps the
 * current install in scope even when discovery finds nothing.
 */
function installRootOf(outDir: string | undefined | null): string[] {
  if (!outDir) return [];
  const root = dirname(dirname(outDir));
  return root && root !== '.' ? [root] : [];
}

/**
 * The extract dir a paused/unfinished upload would resume from, if there is
 * one. A new extraction must not pull that out from under it — the renderer
 * takes the same care before its own post-upload cleanup. Once an upload
 * completes, the job file is dropped and this dir is fair game again.
 */
function resumableUploadOutDir(): string[] {
  const { state, resumable } = uploadJob.view();
  return resumable && state?.outDir ? [state.outDir] : [];
}

/**
 * Report an extraction abort that was just *requested* (operator cancel, app
 * quit). Reports here rather than at promise resolution because on quit the
 * process can be gone before the killed child's `exit` ever resolves it.
 *
 * Returns the in-flight report so the quit path can give it a grace window, or
 * null when there is nothing to send (not an extraction, or already reported).
 */
function requestExtractAbort(
  jobId: string,
  job: ActiveJob,
  reason: ExtractAbortReason,
): Promise<boolean> | null {
  if (job.kind !== 'extract' || job.abortReason) return null;
  job.abortReason = reason;
  return reportExtractAbort(reason, {
    jobId,
    phase: job.lastPhase,
    pct: job.lastPct,
    elapsedMs: Date.now() - job.startedAt,
  });
}

/** Report an extraction that ENDED badly on its own (sidecar failure/crash). */
function reportExtractOutcome(
  jobId: string,
  job: ActiveJob,
  final: { ok: boolean; error?: string | null },
): void {
  const reason = classifyExtractAbort(final, job.abortReason);
  if (!reason) return;
  void reportExtractAbort(reason, {
    jobId,
    phase: job.lastPhase,
    pct: job.lastPct,
    elapsedMs: Date.now() - job.startedAt,
    error: final.error ?? null,
  });
}

// A long-running native job (Python extract / cgf-converter skin export) that
// stops emitting events for its stall window (`lib/job-stall.ts`: 5 min, 20 min
// for the 3D build) is treated as WEDGED and reported to crash telemetry — a
// silent hang produces no exception on its own, so without this it would be
// invisible server-side. The report says where the job was (phase, counter,
// last log line) and how long it actually waited.

interface StallWatch {
  watchdog: Watchdog;
  tracker: StallTracker;
  /** Armed by `startJobStall` — a resume never arms one whose job never ran. */
  started: boolean;
}

/** Every live job's watchdog — a system suspend/resume reaches them all. */
const stallWatches = new Set<StallWatch>();

/** A stall watchdog for one native job, sized for its kind. */
function watchJobStall(kind: string, jobId: string): StallWatch {
  const tracker = newStallTracker();
  const watchdog = createWatchdog({
    timeoutMs: stallTimeoutFor(kind),
    onTimeout: (idle) => void reportCrash(jobStallReport(kind, jobId, idle, tracker)),
  });
  const watch = { watchdog, tracker, started: false };
  stallWatches.add(watch);
  return watch;
}

/** Sign of life from the sidecar: remember where it is, reset the clock. */
function petJobStall(watch: StallWatch, ev: StallEvent): void {
  noteStallEvent(watch.tracker, ev);
  watch.watchdog.pet();
}

function startJobStall(watch: StallWatch): void {
  watch.started = true;
  watch.watchdog.start();
}

function endJobStall(watch: StallWatch): void {
  watch.watchdog.stop();
  stallWatches.delete(watch);
}

// Standby is not a stall: the clock halts on suspend and restarts with a fresh
// window on resume, so the time the PC slept never counts as silence.
function wireStallPower(): void {
  powerMonitor.on('suspend', () => {
    for (const w of stallWatches) w.watchdog.hold();
  });
  powerMonitor.on('resume', () => {
    for (const w of stallWatches) if (w.started) w.watchdog.start();
  });
}

ipcMain.handle('sc:extract:env', () => {
  const paths = resolvePythonPaths();
  return { interpreter: paths.interpreter, cwd: paths.cwd, source: paths.source };
});

ipcMain.handle('sc:extract:start', async (event, req: ExtractRequest): Promise<ExtractFinal> => {
  const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  // Resolve the parallelism HERE, from the limits in effect at the moment the
  // sidecar starts — main owns them (see `main/resources.ts`).
  const w = resources.workers();
  req = { ...req, workers: w.dump, memCapMb: w.memCapMb };
  // A new extraction means every earlier extract on disk is superseded — drop
  // them all BEFORE the sidecar starts writing, so two full extracts never sit
  // side by side and fill the drive. The dir this run is about to fill and any
  // dir a concurrent job owns are excluded; `extraRoots` covers this install
  // even if discovery comes back empty.
  const purge = await purgeAllExtracts(
    [req.outDir, ...liveJobOutDirs(), ...resumableUploadOutDir()],
    installRootOf(req.outDir),
  );
  if (purge.removed > 0) {
    safeSend(event.sender, 'sc:extract:event', {
      jobId,
      type: 'log',
      message: `cleanup: removed ${purge.removed} older extract folder(s)`,
      level: 'info',
    });
  }

  hub.start('extract');
  runs.setIdentity({ gameChannel: req.channel, patchVersion: req.patchVersion, buildNumber: req.buildNumber });
  runs.startRun('extract');
  const timer = runs.startPhase('extract');
  const job = newActiveJob('extract', req.outDir);
  const stall = watchJobStall('extract', jobId);
  const handle = startExtraction(req, (ev: PythonExtractEvent) => {
    // A heartbeat pulse only says "the process is alive", not "it progressed" —
    // it must not pet the stall watchdog (a spinning hang would never trip it)
    // nor flood the diagnostics. It goes straight to the renderer's bar.
    if (ev.type === 'pulse') {
      safeSend(event.sender, 'sc:extract:event', { jobId, ...ev });
      return;
    }
    petJobStall(stall, ev); // every event is a sign of life — reset the stall timer
    collectDiagnostic(job.diagnostics, ev, Date.now() - job.startedAt);
    // Mirror into main's hub so the tray shows extraction progress even while
    // the window is hidden.
    const e = ev as { phase?: string; pct?: number };
    if (typeof e.phase === 'string' || typeof e.pct === 'number') {
      // Remember the last position too: if the run is aborted, this is the only
      // clue the telemetry row has about HOW FAR it got.
      if (typeof e.phase === 'string') {
        job.lastPhase = e.phase;
        timer.mark(e.phase);
      }
      if (typeof e.pct === 'number') job.lastPct = e.pct;
      hub.update('extract', e.phase ?? null, typeof e.pct === 'number' ? e.pct : null);
    }
    safeSend(event.sender, 'sc:extract:event', { jobId, ...ev });
  });
  job.cancel = handle.cancel;
  activeJobs.set(jobId, job);
  // Hand the sidecar to its governor: it gets the limits in effect NOW,
  // and every later switch reaches it without restarting the extraction.
  resources.registerJob(jobId, handle.pid);
  startJobStall(stall);
  try {
    const final = await handle.promise;
    hub.finish('extract', final.ok ? 'done' : 'error');
    finishExtractTiming(timer, job, final, req.p4kPath);
    // Covers what the old 'extract-failed' report could not: the bridge RESOLVES
    // (never throws) for a dead sidecar, a non-zero exit, or a missing 'done'
    // event, so those failures used to reach telemetry not at all.
    reportExtractOutcome(jobId, job, final);
    reportJobLog('extract', jobId, job, final, { channel: req.channel, patchVersion: req.patchVersion });
    return final;
  } catch (err) {
    hub.finish('extract', 'error');
    finishExtractTiming(timer, job, { ok: false }, req.p4kPath);
    const message = err instanceof Error ? err.message : String(err);
    reportExtractOutcome(jobId, job, { ok: false, error: message });
    reportJobLog('extract', jobId, job, { ok: false, error: message }, { channel: req.channel, patchVersion: req.patchVersion });
    return { ok: false, error: message };
  } finally {
    endJobStall(stall);
    activeJobs.delete(jobId);
    // Deregister BEFORE the OS can recycle the pid — a later switch must never
    // re-prioritise whatever process inherited this number.
    resources.unregisterJob(jobId);
  }
});

/** Close the extraction's phase and run timers (lib/run-metrics.ts). */
function finishExtractTiming(
  timer: runs.PhaseTimer,
  job: ActiveJob,
  final: ExtractFinal,
  p4kPath: string,
): void {
  const outcome: MetricOutcome = final.ok
    ? 'ok'
    : job.abortReason === 'cancelled' || job.abortReason === 'quit' ? 'cancelled' : 'error';
  let p4kBytes: number | null = null;
  try {
    p4kBytes = statSync(p4kPath).size;
  } catch {
    /* size unknown — the metric just goes without it */
  }
  const counts = {
    items: sumCounts(final.result?.entity_counts),
    quality_score: final.result?.quality_score ?? null,
    p4k_bytes: p4kBytes,
    abort_reason: job.abortReason,
  };
  timer.finish(outcome, counts);
  runs.endRun('extract', outcome, { p4k_bytes: p4kBytes });
}

// ============= Ship-skin IPC =============

// Ensure the cgf-converter build tool is present (downloads on first use,
// streaming progress to the renderer). Returns its on-disk path.
ipcMain.handle('sc:skin:ensureTools', async (event) => {
  const timer = runs.startPhase('skin_tools');
  try {
    const path = await ensureConverter((pct) =>
      safeSend(event.sender, 'sc:skin:toolProgress', { pct }),
    );
    timer.finish('ok');
    return { ok: true, path };
  } catch (err) {
    timer.finish('error');
    void reportError('skin-tools-failed', err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('sc:skin:start', async (event, req: SkinExportRequest): Promise<SkinExportFinal> => {
  if (await pauseIfGameMovedOn()) return { ok: false, error: 'paused' };
  const jobId = `skin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  // Parallelism follows the limits, also while the build runs.
  // Which extra 3D package kinds to build is the operator's persisted choice
  // (settings, 3D models); main reads it here so every start path — manual run,
  // unattended auto-run — honours it without the renderer passing it along.
  const pk = getSettings();
  const live = resources.openLiveLimits(jobId, 'skin');
  req = {
    ...req,
    workers: live.workers,
    maxWorkers: live.maxWorkers,
    liveLimitsPath: live.path,
    fps: pk.pkgFps,
    items: pk.pkgItems,
    armor: pk.pkgArmor,
  };
  const stall = watchJobStall('skin', jobId);
  const timer = runs.startPhase('skin_build');
  const job = newActiveJob('skin', req.outDir);
  const handle = startSkinExport(req, (ev) => {
    petJobStall(stall, ev);
    collectDiagnostic(job.diagnostics, ev, Date.now() - job.startedAt);
    safeSend(event.sender, 'sc:skin:event', { jobId, ...ev });
  });
  job.cancel = handle.cancel;
  activeJobs.set(jobId, job);
  resources.registerJob(jobId, handle.pid);
  startJobStall(stall);
  try {
    const final = await handle.promise;
    // The build is killed from two places that mean opposite things: an
    // operator pause/cancel (control flow — the run is meant to continue later)
    // and a real crash. Only the job signal can tell them apart, so translate
    // here rather than letting the renderer paint a red "build failed" over an
    // interruption the operator asked for.
    timer.finish(outcomeOf(final, final.ok ? null : uploadJob.view().signal), {
      items: final.ships?.length ?? null,
      failed: final.failedShips?.length ?? null,
      fps: req.fps === true,
      items_pkg: req.items === true,
      armor: req.armor === true,
    });
    if (!final.ok && final.error === 'cancelled') {
      const signal = uploadJob.view().signal;
      if (signal !== 'running') return { ok: false, error: signal };
    }
    reportJobLog('skin', jobId, job, final);
    return final;
  } catch (err) {
    timer.finish('error');
    void reportError('skin-failed', err, { jobId });
    reportJobLog('skin', jobId, job, { ok: false });
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    endJobStall(stall);
    activeJobs.delete(jobId);
    resources.unregisterJob(jobId);
  }
});

ipcMain.handle('sc:skin:cancel', (_e, jobId: string) => {
  const job = activeJobs.get(jobId);
  if (!job) return { ok: false, error: 'unknown_job' };
  job.cancel();
  return { ok: true };
});

ipcMain.handle(
  'sc:skin:upload',
  async (event, accessToken: string, ships: { shipId: string; dir: string }[], exportRoot: string): Promise<SkinUploadOutcome<SkinUploadResult>> => {
    const timer = runs.startPhase('skin_upload');
    try {
      const outcome = await uploadSkinsOutcome(
        // Getter, not a static token: multi-GB ships take long enough that the
        // captured JWT would expire; re-read a fresh one per ingest call.
        () => freshToken(accessToken),
        ships,
        (message, level) => {
          // Mirror the bad news into main.log as well. A per-ship failure used
          // to exist only in a renderer event nobody was listening for, so a
          // run that shipped 21 of 309 ships left no trace of what went wrong
          // with the other 288 — not on screen, not on disk.
          if (level === 'warn' || level === 'error') log[level](`[skin-upload] ${message}`);
          safeSend(event.sender, 'sc:skin:event', { jobId: 'upload', type: 'log', message, level: level ?? 'info' });
        },
        {
          ...uploadJob.hooksForSkins(),
          exportRoot,
          onProgress: (done, total, shipId) => {
            hub.update('upload', 'skins', total > 0 ? (done / total) * 100 : null);
            safeSend(event.sender, 'sc:skin:event', {
              jobId: 'upload',
              type: 'progress',
              stage: 'skins',
              current: done,
              total,
              detail: shipId,
            });
          },
          // FPS / item / armor packages after the last ship: own phase, own
          // counter. Without it the card stayed on "312 / 312" for hours.
          onPackageProgress: (kind, done, total, className) => {
            safeSend(event.sender, 'sc:skin:event', {
              jobId: 'upload',
              type: 'progress',
              stage: 'packages',
              phase: kind,
              current: done,
              total,
              detail: className,
            });
          },
        },
      );
      if (outcome.interrupted) {
        timer.finish(outcome.interrupted);
        safeSend(event.sender, 'sc:upload:paused', uploadJob.view());
        return outcome;
      }
      const { results, packages } = outcome;
      // Same tally the renderer paints, so main.log and the card agree.
      const tally = tallySkinUpload(results, ships.length, packages);
      const complete = skinUploadComplete(tally);
      // Anything lost keeps the stage open: a job that dies here is still offered for a resume.
      if (complete) uploadJob.update((s) => ({ ...s, skins: { ...s.skins, status: 'done' } }));
      timer.finish(complete ? 'ok' : 'error', {
        items: tally.total,
        live: tally.live,
        fresh: tally.fresh,
        cached: tally.cached,
        empty: tally.empty,
        failed: tally.failed,
        packages_failed: tally.packagesFailed,
        blueprints_failed: tally.blueprintsFailed,
        files: results.reduce((n, r) => n + (typeof r.uploaded === 'number' ? r.uploaded : 0), 0),
      }, tally.gate ?? null);
      if (tally.gate) {
        log.warn(
          `[skin-upload] stopped by the R2 cost gate (${tally.gate}) — ${tally.notAttempted} ship(s) not attempted`,
        );
      }
      log.info(
        `[skin-upload] ${tally.total} ship(s): ${tally.live} live (${tally.fresh} uploaded, ${tally.cached} cached), ` +
          `${tally.empty} skipped without a built livery, ${tally.failed} failed — ${tally.live}/${tally.attempted} (${tally.pct} %)`,
      );
      if (tally.packagesFailed || tally.blueprintsFailed) {
        log.warn(`[skin-upload] not live: ${tally.packagesFailed} 3D package(s), ${tally.blueprintsFailed} blueprint(s)`);
      }
      if (tally.failed) {
        const failed = results.filter((r) => !r.ok);
        log.warn(`[skin-upload] failed ships: ${failed.map((r) => `${r.ship_id} (${r.error})`).join(', ')}`);
      }
      return outcome;
    } catch (err) {
      timer.finish('error');
      throw err;
    }
  },
);

// ============= Silhouette-build IPC =============
//
// Builds the Codex Holotable + tile-view outline for every ship/weapon/
// component/armor item the extract's silhouette manifest names. Reuses the
// SAME cgf-converter binary `sc:skin:ensureTools` already downloaded — the
// renderer calls that first (see `lib/silhouette-step.ts` `buildSilhouettes`), so
// this handler never triggers its own download.

ipcMain.handle(
  'sc:silhouette:start',
  async (event, req: SilhouetteBuildRequest): Promise<SilhouetteBuildFinal> => {
    if (await pauseIfGameMovedOn()) return { ok: false, error: 'paused' };
    const jobId = `silhouette-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const stall = watchJobStall('silhouette', jobId);
    // Conversions at once follow the limits, also while the build runs.
    const live = resources.openLiveLimits(jobId, 'silhouette');
    req = { ...req, workers: live.workers, maxWorkers: live.maxWorkers, liveLimitsPath: live.path };
    const job = newActiveJob('silhouette', req.outDir);
    const timer = runs.startPhase('silhouette_build');
    const handle = startSilhouetteBuild(req, (ev) => {
      petJobStall(stall, ev);
      collectDiagnostic(job.diagnostics, ev, Date.now() - job.startedAt);
      safeSend(event.sender, 'sc:silhouette:event', { jobId, ...ev });
    });
    job.cancel = handle.cancel;
    activeJobs.set(jobId, job);
    resources.registerJob(jobId, handle.pid);
    startJobStall(stall);
    try {
      const final = await handle.promise;
      timer.finish(outcomeOf(final, final.ok ? null : uploadJob.view().signal), {
        items: final.result ? final.result.written + final.result.skipped + final.result.cached : null,
        written: final.result?.written ?? null,
        skipped: final.result?.skipped ?? null,
        cached: final.result?.cached ?? null,
      });
      // Same pause/cancel-vs-crash disambiguation as `sc:skin:start` — a
      // deliberate stop must not paint as a red "build failed".
      if (!final.ok && final.error === 'cancelled') {
        const signal = uploadJob.view().signal;
        if (signal !== 'running') return { ok: false, error: signal };
      }
      reportJobLog('silhouette', jobId, job, final);
      return final;
    } catch (err) {
      timer.finish('error');
      void reportError('silhouette-failed', err, { jobId });
      reportJobLog('silhouette', jobId, job, { ok: false });
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      endJobStall(stall);
      activeJobs.delete(jobId);
      resources.unregisterJob(jobId);
    }
  },
);

ipcMain.handle('sc:silhouette:cancel', (_e, jobId: string) => {
  const job = activeJobs.get(jobId);
  if (!job) return { ok: false, error: 'unknown_job' };
  job.cancel();
  return { ok: true };
});

// ============= Catalog-promotion IPC =============

// Feed the just-uploaded extract into the public Codex (codex_* tables) via
// ingest-catalog. Runs AFTER the bundle upload and BEFORE cleanup so the
// out_dir still exists. Streams per-table progress to the renderer.
ipcMain.handle(
  'sc:catalog:upload',
  async (
    event,
    accessToken: string,
    outDir: string,
    skipPhases: string[] = [],
    p4kPath: string | null = null,
  ): Promise<CatalogUploadResult> => {
    let timer: runs.PhaseTimer | null = null;
    try {
      // Phases of subthemes the server already holds for this build (see
      // lib/subthemes.ts) count as done: sent nothing, cleared nothing.
      const hooks = uploadJob.hooksForCatalog();
      const skip = Array.isArray(skipPhases) ? skipPhases.filter((x) => typeof x === 'string') : [];
      const phaseTimer = runs.startPhase('catalog');
      timer = phaseTimer;
      const result = await uploadCatalog(
        // Getter, not a static token: the catalog stage runs for hours, so each
        // chunk request re-reads a fresh (auto-refreshed) JWT.
        () => freshToken(accessToken),
        outDir,
        (p) => {
          // Two-tier: the overall publish step drives the tray's percentage,
          // since the per-table current/total resets on every table.
          const pct =
            typeof p.phaseIndex === 'number' && typeof p.phaseTotal === 'number' && p.phaseTotal > 0
              ? ((p.phaseIndex - 1 + (p.total > 0 ? p.current / p.total : 0)) / p.phaseTotal) * 100
              : null;
          hub.update('upload', p.phase, pct);
          phaseTimer.mark(p.phase);
          safeSend(event.sender, 'sc:catalog:event', p);
        },
        {
          ...hooks,
          donePhases: [...(hooks.donePhases ?? []), ...skip],
          p4kPath: typeof p4kPath === 'string' && p4kPath.length < 1024 ? p4kPath : null,
        },
      );
      if (result.ok) uploadJob.update((s) => ({ ...s, catalog: { ...s.catalog, status: 'done' } }));
      phaseTimer.finish(outcomeOf(result), { ...catalogCounts(result), skipped_phases: skip.length }, result.errorCode ?? null);
      return result;
    } catch (err) {
      timer?.finish(isInterrupt(err) ? (err instanceof PausedError ? 'paused' : 'cancelled') : 'error');
      if (isInterrupt(err)) {
        safeSend(event.sender, 'sc:upload:paused', uploadJob.view());
        return { ok: false, error: err instanceof PausedError ? 'paused' : 'cancelled' };
      }
      throw err;
    }
  },
);

// The run's Silhouetten step: send the outlines the step just built to the
// build row the Codex step created (the job's catalog.buildId). Same resume
// wiring as the catalog — its rows are phase `codex_silhouettes` of that cursor.
ipcMain.handle(
  'sc:catalog:silhouettes',
  async (event, accessToken: string, outDir: string, buildId?: string | null, complete = true): Promise<CatalogUploadResult> => {
    const timer = runs.startPhase('silhouette_upload');
    try {
      const result = await uploadCatalog(
        () => freshToken(accessToken),
        outDir,
        (p) => {
          hub.update('upload', p.phase, p.total > 0 ? (p.current / p.total) * 100 : null);
          timer.mark(p.phase);
          safeSend(event.sender, 'sc:catalog:event', p);
        },
        {
          ...uploadJob.hooksForCatalog(),
          mode: 'silhouettes',
          // A silhouettes-only continuation has no catalogue run of its own: the
          // published row the server already holds is the target.
          ...(typeof buildId === 'string' && buildId ? { buildId } : {}),
        },
      );
      // With some of them missing the step stays open: a resume builds those again.
      if (result.ok) uploadJob.update((s) => (complete ? { ...s, silhouettes: { status: 'done' } } : reopenSilhouettes(s)));
      timer.finish(outcomeOf(result), catalogCounts(result), result.errorCode ?? null);
      return result;
    } catch (err) {
      timer.finish(isInterrupt(err) ? (err instanceof PausedError ? 'paused' : 'cancelled') : 'error');
      if (isInterrupt(err)) {
        safeSend(event.sender, 'sc:upload:paused', uploadJob.view());
        return { ok: false, error: err instanceof PausedError ? 'paused' : 'cancelled' };
      }
      throw err;
    }
  },
);

/** Rows a catalogue / outline upload handled — `items` plus the carry split (sent / kept / copied). */
function catalogCounts(result: CatalogUploadResult): Record<string, number | string | null> {
  let sent = 0;
  let kept = 0;
  let copied = 0;
  for (const t of Object.values(result.transfer ?? {})) {
    sent += t.sent;
    kept += t.kept;
    copied += t.copied;
  }
  return {
    items: sumCounts(result.counts),
    sent,
    kept,
    copied,
    error_phase: result.errorPhase ?? null,
  };
}

/** The published codex build of this identity (silhouettes-only continuation); null = none. */
ipcMain.handle('sc:catalog:currentBuild', async (_e, key: LedgerKey): Promise<string | null> => {
  const { token } = await ensureAccessToken();
  if (!token) return null;
  return fetchLiveBuildId({ apiBase: API_BASE, anonKey: SUPABASE_ANON_KEY, accessToken: token }, key);
});

/** The plan leaves the Silhouetten step out — passed, but nothing was uploaded. */
ipcMain.handle('sc:catalog:silhouettesSkipped', () => {
  uploadJob.update((s) => ({ ...s, silhouettes: { status: 'done', skipped: true } }));
});

// ============= Cleanup IPC =============

// The codex landed, the hulls or silhouettes did not: the startup sweep must leave this extract.
ipcMain.handle('sc:cleanup:keepForContinuation', (_e, outDir: string): Promise<CleanupResult> => markPartsPending(outDir));

ipcMain.handle(
  'sc:cleanup:extractDir',
  async (_e, outDir: string, info: UploadMarkerInfo): Promise<CleanupResult> => {
    // The renderer only reaches this once the WHOLE upload is confirmed, so
    // nothing on disk is needed any more, except the livery build cache in use.
    return reclaimAfterUpload(outDir, info ?? {}, liveJobOutDirs());
  },
);

ipcMain.handle('sc:extract:cancel', (_e, jobId: string) => {
  const job = activeJobs.get(jobId);
  if (!job) return { ok: false, error: 'unknown_job' };
  // Operator-driven extraction abort — telemetried before the kill, so the
  // report is on the wire even if the teardown goes sideways. Fire-and-forget:
  // cancelling must never wait on (or fail because of) the network.
  void requestExtractAbort(jobId, job, 'cancelled');
  job.cancel();
  return { ok: true };
});

// ============= App lifecycle =============

// Single-instance lock: a second double-click on the .exe focuses the
// existing window instead of spawning a duplicate app process. The portable
// wrapper still extracts to TEMP and launches the actual app — that briefly
// shows two entries in the taskbar — but at most one app window exists.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  // Waiting for a running update install: the files are not complete yet.
  if (holdingForInstall()) return;
  // Also un-hides a tray-resident instance: double-clicking the .exe while the
  // app sits in the tray should bring the window back, not appear to do nothing.
  showMainWindow();
});

app.whenReady().then(async () => {
  // Opened while an update installer still writes the app's files: wait for it,
  // then restart on the finished install (main/install-guard.ts).
  if (await holdForRunningInstall()) return;
  wireStallPower();
  // Every discovery (auto-run, cleanup, Install step) probes the install the
  // operator chose before first — falls back to the search when it is gone.
  setRememberedInstall(getSettings().gamePath);
  app.setAppUserModelId('com.sc-companion.data-uploader');
  // Seed the resource limits picked last time, BEFORE any window or auto-run
  // can start a sidecar — "a sliver, I'm playing" must survive a restart.
  resources.init({
    stored: getSettings().resourceLimits,
    legacyProfile: getSettings().speedProfile,
    persist: (stored) => patchSettings({ resourceLimits: stored }),
    // Legacy switch, read once to migrate a custom mix onto the GPU limit `gpuPct`.
    useGpu: getSettings().useGpu,
  });
  Menu.setApplicationMenu(null); // Belt-and-suspenders alongside per-window setMenu(null)
  createWindow();
  // Tray first, then the close handler can safely rely on hasTray().
  initTray(
    {
      show: showMainWindow,
      quit: quitForReal,
      pause: () => {
        uploadJob.pause();
        hub.setPaused(true);
        interruptLocalSkinBuild();
      },
      resume: () => {
        uploadJob.resume();
        hub.setPaused(false);
        // Resuming is renderer-driven (it sequences the stages), so ask it to
        // pick the job back up. Restore the window: an upload the operator just
        // resumed by hand is something they want to watch.
        showMainWindow();
        safeSend(mainWindow?.webContents, 'sc:upload:resumeRequested');
      },
      labels: () => trayLabels,
    },
    hub.get(),
  );
  // Keep the tray text in lockstep with pipeline progress.
  hub.onChange((s) => updateTray(s));
  // The OS Run key is the source of truth for autostart; re-assert our stored
  // preference in case it was cleared by an uninstall/reinstall or by policy.
  syncAutoStartWithOs();
  // Schedules an update check 4 s after launch (skipped in dev builds); follows
  // the operator's persisted release ring (default auto — the role's highest).
  followedRing = effectiveRing(getSettings().updateChannel, getSettings().autoRing);
  initAutoUpdater(followedRing);
  // Fire-and-forget: reclaim leftover extract dirs from prior failed/uploaded
  // runs. Non-blocking so it never delays window paint; errors are swallowed.
  // The extract a paused/interrupted upload still needs is exempt — the sweep
  // once deleted a day-old paused job's dir, leaving its resume nothing to send.
  void scanAndCleanupDiscovered(resumableUploadOutDir());
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// How long quitting may be held back so an extraction-abort report can reach
// the network. Short enough that quit still feels instant, and hard-capped so a
// dead network can never wedge the shutdown.
const QUIT_TELEMETRY_GRACE_MS = 1500;

// Kill any in-flight Python extraction so it can't linger as an orphaned
// process in Task Manager after the app window is closed. Passing a reason also
// telemetries the extraction jobs it tears down; returns those in-flight
// reports so the caller can wait on them briefly.
function cancelAllJobs(reason: ExtractAbortReason | null = null): Promise<boolean>[] {
  const pending: Promise<boolean>[] = [];
  for (const [jobId, job] of activeJobs) {
    if (reason) {
      const report = requestExtractAbort(jobId, job, reason);
      if (report) pending.push(report);
    }
    try {
      job.cancel();
    } catch {
      /* best-effort teardown */
    }
  }
  activeJobs.clear();
  return pending;
}

/** Set once we have already deferred a quit — a deferral must never repeat. */
let quitDeferredForTelemetry = false;

app.on('before-quit', (e) => {
  // Every real quit, also the updater's quitAndInstall: the window's close handler
  // must let go instead of hiding into the tray, which would abort the quit.
  quitting = true;
  noteQuitWithStagedUpdate();
  // Quitting mid-extraction throws away the whole scan, so it is reported —
  // but the process would normally die before the POST leaves. Hold the quit
  // for a bounded grace window, exactly once, then go regardless of outcome.
  const pending = cancelAllJobs('quit');
  resources.shutdown();
  if (!pending.length || quitDeferredForTelemetry) return;
  quitDeferredForTelemetry = true;
  e.preventDefault();
  void Promise.race([
    Promise.allSettled(pending),
    new Promise((resolve) => setTimeout(resolve, QUIT_TELEMETRY_GRACE_MS)),
  ]).finally(() => app.quit());
});

app.on('window-all-closed', () => {
  // With minimize-to-tray on, X only hides the window, so this normally never
  // fires. It still can (e.g. the window is destroyed some other way) — staying
  // alive then would leave an invisible, unreachable process, so quit unless we
  // are deliberately tray-resident. Job teardown (and its abort telemetry) is
  // handled by the before-quit hook, which app.quit() always fires.
  if (hasTray() && getSettings().minimizeToTray && !quitting) return;
  app.quit();
});
