/**
 * Skin-export bridge — spawns `sc_extract.skin_export_app` and streams its
 * JSON-line events (events.py contract, same shape the extract flow uses) to
 * the renderer. Also ensures the external cgf-converter build tool is present
 * (downloaded once into userData/tools — too large to bundle).
 *
 * The glTF optimizer (gltf-transform) runs through Electron's OWN Node via the
 * SC_GLTF_TRANSFORM_ARGV env var (consumed by hull3d._optimize) when a bundled
 * CLI is resolvable — so the packaged app needs no global npx. In dev, the env
 * is unset and the Python step falls back to `npx @gltf-transform/cli`.
 */

import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createSidecarLogger } from './bridge-log.js';
import { sidecarExitError, stderrLevel, StderrTail } from '../lib/sidecar-exit.js';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { app } from 'electron';
import log from 'electron-log';
import { resolvePythonPaths, type PythonExtractEvent } from './python-bridge.js';
import { packagedPythonMissing, pythonSpawnEnoentMessage } from '../lib/python-locate.js';
import { sidecarEnv } from './sidecar-env.js';
import { onChildEnd } from './child-end.js';
import { readWithStallTimeout } from '../lib/fetch-timeout.js';
import { packageExportArgs } from '../lib/asset-package.js';
import { recipeTag } from '../lib/build-recipes.js';

import {
  CGF_CONVERTER_FILE,
  CGF_CONVERTER_LEGACY_FILES,
  CGF_CONVERTER_MIN_BYTES,
  CGF_CONVERTER_SHA256,
  CGF_CONVERTER_URL,
} from '../lib/cgf-converter.js';

export interface SkinExportRequest {
  p4kPath: string;
  outDir: string;
  /** "DRAK_Cutlass_Black" (known) or "id:MFR:Ship:SeriesToken". Optional when
   *  `manifest` drives the build (the normal extract → upload flow). */
  ships?: string[];
  /** Path to the extract's skins/_build_manifest.json — builds every ship the
   *  metadata extract flagged as having a buildable livery. */
  manifest?: string;
  /** Patch-version cache: skip ships already built into `outDir`. */
  skipExisting?: boolean;
  /** Game build number. `outDir` is per patch, so a cached ship from another
   *  build of the same patch is rebuilt (its unchanged hull is still reused). */
  gameBuild?: string;
  textureSize?: number;
  /** Per-skin glb size budget in MB (default 1). Over-budget skins are
   *  re-optimized at a lower texture size so the catalog stays within the
   *  Supabase storage quota. 0 disables the budget. */
  maxModelMb?: number;
  limitSkins?: number;
  /**
   * Also export every FPS weapon package (`--fps`, `_fps/<className>/package.json`).
   * Off by default until the extractor flag ships on the same release train;
   * ships always get `--package --interior`.
   */
  fps?: boolean;
  /**
   * Also export every standalone vehicle item package (components, ship weapons,
   * missiles, racks — `--items`, `_items/<className>/package.json`). Same parts
   * store as the ships, so a docked component and its item page share one GLB.
   */
  items?: boolean;
  /** Also export every armor + clothing package (`--armor`, `_armor/<className>/package.json`). */
  armor?: boolean;
  /** Ships built at once (`--workers`); resolved by main from the live speed profile. */
  workers?: number;
  /** Most ships at once the limits can ever ask for (`--max-workers`). */
  maxWorkers?: number;
  /** File the sidecar polls for the live worker count (`--live-limits`, `live_limits.py`). */
  liveLimitsPath?: string;
}

export interface SkinEntry {
  skin_id: string;
  name: string;
  description: string;
  source: string;
  name_verified: boolean;
  has_model: boolean;
  has_icon: boolean;
  model_bytes: number | null;
}

export interface SkinShipResult {
  ship_id: string;
  export_dir: string;
  skins: SkinEntry[];
  /** True when the build was skipped because the ship was already cached. */
  cached?: boolean;
  /** The ship's 3D package; `failed` = its build raised (a ship without a DataCore entity has none). */
  package?: { failed?: boolean };
}

export interface SkinExportFinal {
  ok: boolean;
  ships?: SkinShipResult[];
  /** Ships the build lost (crashed worker, error). Not the ones without a hull mesh. */
  failedShips?: { ship_id: string; reason: string }[];
  /** 3D packages whose build raised: FPS weapon / item / armor classes, and ships. */
  failedPackages?: string[];
  /** Ships and packages whose model the tools cannot make: named, but no attempt (`failed*` are). */
  withheld?: string[];
  error?: string;
}

/** The `done` payload of skin_export_app.py, as far as it is read here. */
interface SidecarResult {
  ships?: SkinShipResult[];
  failed_ships?: SkinExportFinal['failedShips'];
  failed_packages?: { kind: string; className: string; reason: string }[];
  withheld_ships?: { ship_id: string; reason: string }[];
  withheld_packages?: { kind: string; className: string; reason: string }[];
}

export interface SkinExportHandle {
  promise: Promise<SkinExportFinal>;
  cancel: () => void;
  /** Sidecar pid, so the live performance switch can re-prioritise it mid-run. */
  pid: number | null;
}

/** Where the downloaded cgf-converter binary lives (per-user, not bundled). */
export function converterPath(): string {
  return resolve(app.getPath('userData'), 'tools', CGF_CONVERTER_FILE);
}

/** Drop the converter builds this uploader no longer runs. Best effort. */
function removeLegacyConverters(dest: string): void {
  for (const name of CGF_CONVERTER_LEGACY_FILES) {
    try {
      rmSync(resolve(dest, '..', name), { force: true });
    } catch {
      /* in use or locked — tried again on the next start */
    }
  }
}

const CGF_HEADER_TIMEOUT_MS = 30_000;
const CGF_STALL_TIMEOUT_MS = 60_000;

/** sha256 of a file, streamed (the converter is ~117 MB). */
function fileSha256(path: string): Promise<string> {
  return new Promise((ok, fail) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', fail)
      .on('end', () => ok(hash.digest('hex')));
  });
}

/** The converter file checked against its pin in this app session (hashed once). */
let verifiedConverter: string | null = null;

/** Download cgf-converter to userData/tools on first use; no-op if present and matching its pin. */
export async function ensureConverter(onProgress: (pct: number) => void): Promise<string> {
  const dest = converterPath();
  if (existsSync(dest) && statSync(dest).size >= CGF_CONVERTER_MIN_BYTES) {
    // Size alone would accept a truncated or swapped file under this name;
    // one that does not match the pin is downloaded again.
    if (verifiedConverter === dest || (await fileSha256(dest)) === CGF_CONVERTER_SHA256) {
      verifiedConverter = dest;
      removeLegacyConverters(dest);
      return dest;
    }
    log.warn('[skin-bridge] cgf-converter does not match its pinned sha256 — downloading it again');
    rmSync(dest, { force: true });
  }
  mkdirSync(resolve(dest, '..'), { recursive: true });

  // 30 s until the headers arrive, then a stall deadline on the body: the
  // ~117 MB transfer may take minutes on a slow line, but never sits silent
  // for 60 s. A whole-request deadline (fetchWithTimeout) would cut a slow
  // but healthy download mid-transfer, hence the own controller here.
  const ctrl = new AbortController();
  const headerTimer = setTimeout(() => ctrl.abort(new Error('cgf-converter download: no response within 30 s')), CGF_HEADER_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(CGF_CONVERTER_URL, { signal: ctrl.signal });
  } finally {
    clearTimeout(headerTimer);
  }
  if (!res.ok || !res.body) throw new Error(`cgf-converter download failed: HTTP ${res.status}`);
  const total = Number(res.headers.get('content-length') ?? 0);
  const tmp = `${dest}.part`;
  const out = createWriteStream(tmp);
  const hash = createHash('sha256');
  let got = 0;
  let failed = false;
  try {
    await readWithStallTimeout(
      res.body,
      CGF_STALL_TIMEOUT_MS,
      (value) => {
        got += value.byteLength;
        hash.update(value);
        out.write(Buffer.from(value));
        if (total) onProgress(Math.round((got / total) * 100));
      },
      CGF_CONVERTER_URL,
    );
  } catch (err) {
    failed = true;
    throw err;
  } finally {
    await new Promise<void>((r, j) => out.end((e?: Error | null) => (e ? j(e) : r())));
    // An aborted download leaves no half-written .part behind.
    if (failed) rmSync(tmp, { force: true });
  }
  if (statSync(tmp).size < CGF_CONVERTER_MIN_BYTES) {
    rmSync(tmp, { force: true });
    throw new Error('cgf-converter download too small — aborted');
  }
  // Pinned build: anything else (a swapped release asset, a proxy's error
  // page that happens to be large) is never run.
  const digest = hash.digest('hex');
  if (digest !== CGF_CONVERTER_SHA256) {
    rmSync(tmp, { force: true });
    throw new Error(`cgf-converter download does not match its pinned sha256 (got ${digest.slice(0, 12)}…) — aborted`);
  }
  renameSync(tmp, dest);
  verifiedConverter = dest;
  removeLegacyConverters(dest);
  return dest;
}

/** Tell Python how to run the optimizer through Electron's bundled Node. */
function optimizerEnv(): Record<string, string> {
  if (process.env['SC_GLTF_TRANSFORM_ARGV']) return {}; // explicit override wins
  try {
    const req = createRequire(import.meta.url);
    // The package "exports" entry is the LIBRARY (dist/cli.esm.js) — importing it
    // does NOT run the CLI. The actual runnable is bin/cli.js (blocked from
    // direct subpath resolution by the exports map), so derive it from the
    // package root. Run it through Electron's own Node (hull3d sets
    // ELECTRON_RUN_AS_NODE) so the packaged app needs no global npx.
    const lib = req.resolve('@gltf-transform/cli'); // .../@gltf-transform/cli/dist/cli.esm.js
    const cli = resolve(dirname(lib), '..', 'bin', 'cli.js');
    if (!existsSync(cli)) return {}; // unknown layout → let Python fall back to npx
    return { SC_GLTF_TRANSFORM_ARGV: JSON.stringify([process.execPath, cli]) };
  } catch {
    return {};
  }
}

/**
 * Versions of the bundled 3D tools (gltf-transform, meshoptimizer), folded
 * into the sidecar's cross-patch reuse key (`build_cache.py`): an app update
 * that ships another optimizer rebuilds the models instead of reusing ones
 * the old optimizer produced. Empty when a version cannot be read — reuse
 * then keys on the Python code and the converter binary alone.
 */
function toolSalt(): string {
  const req = createRequire(import.meta.url);
  const versionOf = (pkg: string): string => {
    try {
      const lib = req.resolve(pkg);
      let dir = dirname(lib);
      for (let i = 0; i < 4; i++) {
        const pj = resolve(dir, 'package.json');
        if (existsSync(pj)) {
          const parsed = JSON.parse(readFileSync(pj, 'utf-8')) as { name?: string; version?: string };
          if (parsed.name === pkg) return `${pkg}@${parsed.version ?? '?'}`;
        }
        dir = dirname(dir);
      }
    } catch {
      /* not resolvable here */
    }
    return `${pkg}@?`;
  };
  return [versionOf('@gltf-transform/cli'), versionOf('meshoptimizer')].join('|');
}

export function startSkinExport(
  req: SkinExportRequest,
  onEvent: (ev: PythonExtractEvent) => void,
): SkinExportHandle {
  const { interpreter, cwd, source } = resolvePythonPaths();
  log.info(`[skin-bridge] launching skin_export_app via ${source} interpreter=${interpreter}`);

  const missing = packagedPythonMissing(source, app.isPackaged);
  if (missing) {
    log.error('[skin-bridge]', missing);
    return { promise: Promise.resolve({ ok: false, error: missing }), cancel: () => {}, pid: null };
  }

  const args = [
    '-E', '-s', '-B', '-u',
    '-X', 'utf8', // force UTF-8 stdio — `-E` strips PYTHONUTF8/PYTHONIOENCODING, so without this
    //              the child's piped stdout is cp1252 on Windows and non-ASCII event lines crash
    //              / mangle (see python-bridge.ts + events.py for the full rationale).
    '-m', 'sc_extract.skin_export_app',
    '--p4k', req.p4kPath,
    '--out', req.outDir,
    '--converter', converterPath(),
    '--texture-size', String(req.textureSize ?? 1024),
    '--max-model-mb', String(req.maxModelMb ?? 1.5),
  ];
  if (req.manifest) args.push('--manifest', req.manifest);
  for (const s of req.ships ?? []) args.push('--ship', s);
  if (req.skipExisting) args.push('--skip-existing');
  if (req.gameBuild) args.push('--game-build', req.gameBuild);
  if (req.limitSkins) args.push('--limit-skins', String(req.limitSkins));
  if (req.workers) args.push('--workers', String(req.workers));
  if (req.maxWorkers) args.push('--max-workers', String(req.maxWorkers));
  if (req.liveLimitsPath) args.push('--live-limits', req.liveLimitsPath);
  args.push('--cache-salt', toolSalt());
  args.push('--recipe', recipeTag('model3d'));
  args.push(...packageExportArgs(req));

  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(interpreter, args, {
      cwd,
      // PYTHONUNBUFFERED dropped — inert under `-E`. SC_GLTF_TRANSFORM_ARGV (not a
      // PYTHON* var) is still honored. Real-time output relies on `-u` + flush.
      env: sidecarEnv(optimizerEnv()),
      windowsHide: true,
    });
  } catch (err) {
    return {
      promise: Promise.resolve({ ok: false, error: `spawn failed: ${(err as Error).message}` }),
      cancel: () => {},
      pid: null,
    };
  }

  let ships: SkinShipResult[] | undefined;
  let failedShips: SkinExportFinal['failedShips'];
  let failedPackages: string[] = [];
  let withheld: string[] = [];
  let lastError: string | undefined;
  let cancelled = false;

  const logEvent = createSidecarLogger('skin');
  const rl = createInterface({ input: child.stdout });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let ev: PythonExtractEvent | null = null;
    try {
      ev = JSON.parse(trimmed) as PythonExtractEvent;
    } catch {
      log.warn('[skin-bridge] non-JSON stdout:', trimmed.slice(0, 200));
      return;
    }
    if (!ev || typeof ev.type !== 'string') return;
    if (ev.type === 'done') {
      const r = (ev as { result?: SidecarResult }).result;
      if (r?.ships) ships = r.ships;
      failedShips = r?.failed_ships ?? [];
      withheld = [
        ...(r?.withheld_ships ?? []).map((s) => s.ship_id),
        ...(r?.withheld_packages ?? []).map((p) => p.className),
      ];
      failedPackages = [
        ...(r?.failed_packages ?? []).map((p) => p.className),
        ...(r?.ships ?? []).filter((s) => s.package?.failed).map((s) => s.ship_id),
      ];
    }
    if (ev.type === 'error' && ev.message) lastError = ev.message;
    logEvent(ev);
    onEvent(ev);
  });

  // stderr reached only the renderer, so a crash left no trace in main.log.
  // Crash signatures are logged as errors; the tail rides on the exit error.
  const stderrTail = new StderrTail();
  child.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf-8').trim();
    if (!text) return;
    for (const line of text.split('\n')) {
      stderrTail.push(line.trim());
      const ev: PythonExtractEvent = { type: 'log', level: stderrLevel(line), message: `[py.stderr] ${line}` };
      logEvent(ev);
      onEvent(ev);
    }
  });

  const promise = new Promise<SkinExportFinal>((resolveP) => {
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
      if (code === 0 && ships) return resolveP({ ok: true, ships, failedShips, failedPackages, withheld });
      const error = sidecarExitError({ lastError, code, signal, tail: stderrTail });
      log.error(`[skin-bridge] skin export ended without a result: ${error}`);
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

/** Kill the interpreter AND grandchildren (cgf-converter / node). */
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
