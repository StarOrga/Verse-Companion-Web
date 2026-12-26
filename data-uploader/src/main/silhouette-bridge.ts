/**
 * Silhouette-build bridge — spawns `sc_extract.silhouette_build_app` and
 * streams its JSON-line events (events.py contract, same shape
 * `skin-bridge.ts` already consumes) to the renderer.
 *
 * Reuses the SAME cgf-converter binary the 3D-skin build downloads
 * (`skin-bridge.ts` `converterPath()`/`ensureConverter()` — the renderer's
 * silhouette step calls `window.sc.skin.ensureTools()` before this, so by the
 * time this spawns the binary is already on disk; there is no second
 * download). The silhouette build needs no `gltf-transform` optimizer step
 * (a silhouette reads geometry only, never textures), so unlike
 * `skin-bridge.ts` this spawn carries no `SC_GLTF_TRANSFORM_ARGV`.
 *
 * The pure argv-building/request-shaping this module wraps around
 * `resolvePythonPaths` + `spawn` lives in `../lib/silhouette-bridge-args.ts`,
 * kept free of `electron`/`node:child_process` imports so it is unit-testable
 * without a running Electron process — see that module's tests.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { app } from 'electron';
import log from 'electron-log';
import { createHeartbeat, createLogBudget } from '../lib/log-budget.js';
import { sidecarExitError, stderrLevel, StderrTail } from '../lib/sidecar-exit.js';
import { resolvePythonPaths, type PythonExtractEvent } from './python-bridge.js';
import { packagedPythonMissing, pythonSpawnEnoentMessage } from '../lib/python-locate.js';
import { sidecarEnv } from './sidecar-env.js';
import { onChildEnd } from './child-end.js';
import { silhouetteBuildArgs, type SilhouetteBuildRequest } from '../lib/silhouette-bridge-args.js';

export type { SilhouetteBuildRequest };

export interface SilhouetteBuildResult {
  written: number;
  skipped: number;
  cached: number;
  /** Ship rows written / ship rows without a single anchor (#643 coverage). */
  ships?: number;
  shipsWithoutAnchors?: number;
  /** Entities without an outline per reason (`convert_failed`, `no_mesh`, …). */
  skipReasons?: Record<string, number>;
  /** Class names whose mesh is there but could not be turned into an outline. */
  failed?: string[];
}

/**
 * What failed, from the skip list the sidecar wrote. An entity without a mesh or
 * without an outline is the build's own answer and not in here, and neither is one the
 * converter is known not to turn into a mesh: it ends the same way every time.
 */
function failedOf(outDir: string): string[] {
  try {
    const { skips } = JSON.parse(readFileSync(join(outDir, 'silhouettes', 'skips.json'), 'utf-8')) as {
      skips: { className: string; reason: string; detail?: string; final?: boolean }[];
    };
    return skips
      .filter((s) => !s.final)
      .filter((s) => s.reason === 'convert_failed' || s.detail?.startsWith('unreadable:'))
      .map((s) => s.className);
  } catch {
    return [];
  }
}

/**
 * A build that wrote no outline at all because the converter failed (blocked by
 * a virus scanner, for one) did not work, whatever its exit code says. Taken for
 * a success it was recorded as uploaded and never tried again. Single meshes that
 * do not convert leave the rest usable; they are named in `failed`.
 */
function convertedNothing(r: SilhouetteBuildResult): boolean {
  return r.written === 0 && (r.skipReasons?.['convert_failed'] ?? 0) > 0;
}

export interface SilhouetteBuildFinal {
  ok: boolean;
  result?: SilhouetteBuildResult;
  error?: string;
}

export interface SilhouetteBuildHandle {
  promise: Promise<SilhouetteBuildFinal>;
  cancel: () => void;
  /** Sidecar pid, so the live performance switch can re-prioritise it mid-run. */
  pid: number | null;
}

export function startSilhouetteBuild(
  req: SilhouetteBuildRequest,
  onEvent: (ev: PythonExtractEvent) => void,
): SilhouetteBuildHandle {
  const { interpreter, cwd, source } = resolvePythonPaths();
  log.info(`[silhouette-bridge] launching silhouette_build_app via ${source} interpreter=${interpreter}`);

  const missing = packagedPythonMissing(source, app.isPackaged);
  if (missing) {
    log.error('[silhouette-bridge]', missing);
    return { promise: Promise.resolve({ ok: false, error: missing }), cancel: () => {}, pid: null };
  }

  // The extraction always writes this list. The sidecar takes a missing one for
  // "nothing to build", and the outlines would count as done.
  const manifest = req.manifestPath ?? join(req.outDir, 'silhouettes', '_build_manifest.json');
  if (!existsSync(manifest)) {
    log.error(`[silhouette-bridge] no silhouette manifest at ${manifest}`);
    return { promise: Promise.resolve({ ok: false, error: `no silhouette manifest at ${manifest}` }), cancel: () => {}, pid: null };
  }

  const args = silhouetteBuildArgs(req);

  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(interpreter, args, { cwd, env: sidecarEnv(), windowsHide: true });
  } catch (err) {
    return {
      promise: Promise.resolve({ ok: false, error: `spawn failed: ${(err as Error).message}` }),
      cancel: () => {},
      pid: null,
    };
  }

  let result: SilhouetteBuildResult | undefined;
  let lastError: string | undefined;
  let cancelled = false;

  const logBudget = createLogBudget(300);
  const beat = createHeartbeat('silhouette', 3 * 60_000);
  const rl = createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let ev: PythonExtractEvent | null = null;
    try {
      ev = JSON.parse(trimmed) as PythonExtractEvent;
    } catch {
      log.warn('[silhouette-bridge] non-JSON stdout:', trimmed.slice(0, 200));
      return;
    }
    if (!ev || typeof ev.type !== 'string') return;
    if (ev.type === 'done') {
      const r = (ev as { result?: SilhouetteBuildResult }).result;
      if (r) result = r;
    }
    if (ev.type === 'error' && ev.message) lastError = ev.message;
    // Python log lines were only handed to the renderer, so a stuck run could be
    // diagnosed from the file system alone. Warn/error always reach main.log, info
    // up to a cap (the build logs per entity).
    if (ev.type === 'log' && ev.message) {
      const lvl = (ev as { level?: string }).level;
      if (logBudget.take(lvl)) {
        const text = `[silhouette-py] ${ev.message}`;
        if (lvl === 'error') log.error(text);
        else if (lvl === 'warn') log.warn(text);
        else log.info(text);
      } else if (logBudget.dropped === 1) {
        log.info('[silhouette-py] further info lines are not written to this log (cap reached)');
      }
    }
    const beatLine = beat(ev);
    if (beatLine) log.info(beatLine);
    onEvent(ev);
  });

  // Like skin-bridge: crash signatures reach main.log, the tail rides on the exit error.
  const stderrTail = new StderrTail();
  child.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf-8').trim();
    if (!text) return;
    for (const line of text.split('\n')) {
      stderrTail.push(line.trim());
      const level = stderrLevel(line);
      if (level === 'error') log.error(`[silhouette-py] [py.stderr] ${line}`);
      onEvent({ type: 'log', level, message: `[py.stderr] ${line}` });
    }
  });

  const promise = new Promise<SilhouetteBuildFinal>((resolveP) => {
    child.on('error', (err) =>
      resolveP({
        ok: false,
        error:
          (err as NodeJS.ErrnoException).code === 'ENOENT'
            ? pythonSpawnEnoentMessage(interpreter, app.isPackaged)
            : err.message,
      }),
    );
    onChildEnd(child, (code, signal) => {
      if (cancelled) return resolveP({ ok: false, error: 'cancelled' });
      if (code === 0 && result && convertedNothing(result)) {
        const error = `no silhouette built: ${result.skipReasons?.['convert_failed']} conversion(s) failed`;
        log.error(`[silhouette-bridge] ${error}`);
        return resolveP({ ok: false, error });
      }
      if (code === 0 && result) return resolveP({ ok: true, result: { ...result, failed: failedOf(req.outDir) } });
      const error = sidecarExitError({ lastError, code, signal, tail: stderrTail });
      log.error(`[silhouette-bridge] silhouette build ended without a result: ${error}`);
      return resolveP({ ok: false, error });
    });
  });

  return {
    promise,
    pid: child.pid ?? null,
    cancel: () => {
      cancelled = true;
      killProcessTree(child);
    },
  };
}

/** Kill the interpreter AND grandchildren (cgf-converter). Same shape as
 * `skin-bridge.ts`'s helper of the same name — not shared cross-module since
 * neither carries any Electron/spawn-independent logic worth extracting. */
function killProcessTree(child: ChildProcessWithoutNullStreams): void {
  if (child.killed || child.pid == null) return;
  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {
        windowsHide: true,
        detached: true,
        stdio: 'ignore',
      });
      killer.unref();
    } catch {
      child.kill();
    }
  } else {
    child.kill('SIGTERM');
  }
}
