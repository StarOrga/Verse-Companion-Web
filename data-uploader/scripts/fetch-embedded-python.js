#!/usr/bin/env node
/**
 * Fetch python-build-standalone for embedded use, install our sidecar requirements,
 * and produce a slim resources/python/ tree that electron-builder bundles into
 * the packaged app. Run before `electron-builder` whenever we want to ship a
 * build with an embedded interpreter.
 *
 * Output layout (Windows, x64):
 *   resources/python/
 *     python.exe
 *     python311.dll
 *     Lib/site-packages/<scdatatools, Pillow, imageio, …>
 *     sc_extract/                ← copied from data-uploader/python/sc_extract
 *
 * The main process spawns:
 *   resources/python/python.exe -m sc_extract.extract --p4k <…> --out <…>
 *
 * python-build-standalone (Astral, BSD-3) ships a fully-relocatable Python
 * with no system dependency, which is the standard pattern for sidecar-style
 * Electron tools (e.g. Cursor, GitHub-Desktop's git2-rs sidecars).
 *
 * Versions pinned for reproducibility — bump deliberately. The release-asset
 * filename pattern Astral publishes for each tag is `cpython-{version}+{date}-{triple}-{flavor}.tar.zst`.
 */

import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
// 3.11 is the only line that works today: Pillow 13 (critical advisories in 12.x)
// needs >= 3.11, and scdatatools 1.0.4 imports `distutils`, which 3.12 removed.
// numpy no longer decides it (scdatatools goes in with --no-deps, see
// requirements-nodeps.txt). Any Python bump must open the real Data.p4k first:
// CPython security patches changed zipfile internals under us once already
// (p4k_compat.p4k_end_rec_data). Full rationale:
// `.claude/deep-knowledge/data-uploader-python.md`.
const PYTHON_VERSION = '3.11.18';
// Bump this whenever python-build-standalone publishes a new release for
// the chosen Python version. See https://github.com/astral-sh/python-build-standalone/releases.
const PBS_RELEASE = '20261208';
const ASSET = `cpython-${PYTHON_VERSION}+${PBS_RELEASE}-x86_64-pc-windows-msvc-install_only.tar.gz`;
const URL = `https://github.com/astral-sh/python-build-standalone/releases/download/${PBS_RELEASE}/${ASSET}`;

const OUT_DIR = resolve(ROOT, 'resources/python');
const DOWNLOADS = resolve(ROOT, '.cache/python-downloads');
const ARCHIVE = resolve(DOWNLOADS, ASSET);
const SIDECAR_SRC = resolve(ROOT, 'python');
const SIDECAR_DEST = resolve(OUT_DIR, 'sc_extract');
const REQUIREMENTS = resolve(SIDECAR_SRC, 'requirements.txt');
const REQUIREMENTS_NODEPS = resolve(SIDECAR_SRC, 'requirements-nodeps.txt');

// Retry policy for the GitHub release download. CI has seen the very first
// `fetch()` die with a bare `fetch failed` 300 ms in (2026-09-04, the
// data-uploader-v0.25.2 tag build) while the URL was perfectly reachable — a
// transient socket/DNS hiccup on the runner, fixed by a manual rerun. Retrying
// here saves that rerun. Network errors and 5xx are transient and retried;
// 4xx (a wrong PBS_RELEASE / ASSET → 404) is a config bug and fails at once.
const DOWNLOAD_ATTEMPTS = 4;
const DOWNLOAD_BACKOFF_MS = 2_000; // 2s → 4s → 8s between attempts

function log(msg) {
  process.stdout.write(`[fetch-python] ${msg}\n`);
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class NonRetryableError extends Error {}

async function downloadOnce(url, dest, fetchImpl) {
  const res = await fetchImpl(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    const status = `HTTP ${res.status} ${res.statusText}`;
    // 4xx (a wrong PBS_RELEASE/ASSET → 404) is our bug — fail at once.
    // 5xx (and a missing body on a 2xx) may clear on retry.
    if (res.status >= 400 && res.status < 500) throw new NonRetryableError(`download failed: ${status}`);
    throw new Error(status);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
}

/**
 * Download `url` to `dest`, retrying transient failures (network errors,
 * 5xx, a stream that breaks mid-body) with exponential backoff. A partial
 * file is discarded before the next attempt so a broken stream can never
 * masquerade as a cached archive. 4xx fails immediately.
 *
 * `opts` exists for tests: inject `fetchImpl`, `sleep`, `log` and `attempts`.
 */
export async function downloadWithRetry(url, dest, opts = {}) {
  const {
    attempts = DOWNLOAD_ATTEMPTS,
    baseDelayMs = DOWNLOAD_BACKOFF_MS,
    fetchImpl = fetch,
    sleep: sleepImpl = sleep,
    log: logImpl = log,
  } = opts;

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    logImpl(`download attempt ${attempt}/${attempts}`);
    try {
      await downloadOnce(url, dest, fetchImpl);
      return;
    } catch (err) {
      rmSync(dest, { force: true });
      if (err instanceof NonRetryableError) throw err;
      lastError = err;
      if (attempt === attempts) break;
      const delay = baseDelayMs * 2 ** (attempt - 1);
      logImpl(`download attempt ${attempt}/${attempts} failed: ${err.message} — retrying in ${delay / 1000}s`);
      await sleepImpl(delay);
    }
  }
  throw new Error(`download failed after ${attempts} attempts: ${lastError.message}`);
}

async function downloadIfMissing() {
  if (existsSync(ARCHIVE) && statSync(ARCHIVE).size > 1_000_000) {
    log(`archive cached: ${ARCHIVE}`);
    return;
  }
  mkdirSync(DOWNLOADS, { recursive: true });
  log(`downloading ${URL}`);
  await downloadWithRetry(URL, ARCHIVE);
  log(`saved ${ARCHIVE} (${(statSync(ARCHIVE).size / 1024 / 1024).toFixed(1)} MB)`);
}

async function extract() {
  if (existsSync(OUT_DIR)) {
    log(`cleaning ${OUT_DIR}`);
    rmSync(OUT_DIR, { recursive: true, force: true });
  }
  mkdirSync(OUT_DIR, { recursive: true });
  // python-build-standalone packs everything under a top-level `python/` dir.
  // tar's --strip-components=1 unpacks directly into OUT_DIR.
  // Paths are passed RELATIVE (cwd: ROOT): GNU tar (Git for Windows, wins the
  // PATH on many dev machines) treats an absolute `C:\…` as a remote host
  // ("Cannot connect to C") — relative paths work with GNU tar AND bsdtar/CI.
  log(`extracting → ${OUT_DIR}`);
  await spawnP('tar', [
    '-xzf', relative(ROOT, ARCHIVE).split(sep).join('/'),
    '-C', relative(ROOT, OUT_DIR).split(sep).join('/'),
    '--strip-components=1',
  ], { cwd: ROOT });
}

async function installRequirements() {
  if (!existsSync(REQUIREMENTS)) {
    log(`no requirements.txt — skipping pip install`);
    return;
  }
  const exe = resolve(OUT_DIR, 'python.exe');
  if (!existsSync(exe)) throw new Error(`python.exe not found at ${exe}`);
  log(`installing requirements via embedded pip`);
  await spawnP(exe, ['-m', 'pip', 'install', '--no-warn-script-location', '-r', REQUIREMENTS]);
  // scdatatools pins patched-away versions of its deps in its metadata;
  // requirements.txt pins them itself, so it goes in without resolution.
  if (existsSync(REQUIREMENTS_NODEPS)) {
    log(`installing ${basename(REQUIREMENTS_NODEPS)} with --no-deps`);
    await spawnP(exe, ['-m', 'pip', 'install', '--no-warn-script-location', '--no-deps', '-r', REQUIREMENTS_NODEPS]);
  }
}

async function copySidecar() {
  if (!existsSync(SIDECAR_SRC)) {
    throw new Error(`sidecar source not found at ${SIDECAR_SRC}`);
  }
  // robocopy on Windows / cp -r elsewhere. Use platform-agnostic node API.
  const { cpSync } = await import('node:fs');
  if (existsSync(SIDECAR_DEST)) rmSync(SIDECAR_DEST, { recursive: true, force: true });
  log(`copying sc_extract → ${SIDECAR_DEST}`);
  cpSync(resolve(SIDECAR_SRC, 'sc_extract'), SIDECAR_DEST, { recursive: true });
}

function spawnP(cmd, args, opts = {}) {
  return new Promise((resolveP, reject) => {
    const child = spawn(cmd, args, { stdio: 'inherit', ...opts });
    child.on('exit', (code) => (code === 0 ? resolveP() : reject(new Error(`${cmd} exited ${code}`))));
    child.on('error', reject);
  });
}

async function main() {
  if (process.platform !== 'win32' && !process.env.SC_FETCH_PYTHON_FORCE) {
    log(`platform=${process.platform} — skipping (Windows-only build for now). Set SC_FETCH_PYTHON_FORCE=1 to force.`);
    return;
  }
  await downloadIfMissing();
  await extract();
  await installRequirements();
  await copySidecar();
  log(`done. resources/python/ ready for electron-builder.`);
}

// Only run when invoked as a script (`node scripts/fetch-embedded-python.js`),
// not when the test suite imports `downloadWithRetry`.
const invokedDirectly = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  main().catch((err) => {
    process.stderr.write(`[fetch-python] FAILED: ${err.message}\n`);
    process.exit(1);
  });
}
