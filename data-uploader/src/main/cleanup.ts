/**
 * TEMP/EXTRACT folder cleanup for the desktop tool.
 *
 * Extraction writes one dir per `<channel>-<version>` under each SC install's
 * `.sc-companion-extracts/` folder (see renderer main.ts — `outDir`). Those
 * dirs are large (PNGs, JSON, manifests) and must be reclaimed once their
 * contents have been uploaded — otherwise they fill the disk over many runs.
 *
 * Reclaim paths:
 *  1. Post-upload — delete the run's dir right after a confirmed upload.
 *  2. Startup scan — sweep leftover dirs from previous FAILED/incomplete runs.
 *  3. Full purge — drop EVERY extract dir, no age or marker gate, at the two
 *     moments the operator has declared the old data expendable: right after a
 *     complete confirmed upload, and when a new extraction starts.
 *
 * SAFETY: every delete goes through `assertSafeExtractTarget()`, which refuses
 * any path that is not a *sub*directory of a `.sc-companion-extracts` segment.
 * We never delete the `.sc-companion-extracts` root itself, nor anything above
 * it. All deletion is best-effort and never throws up to the caller — a cleanup
 * failure must never crash the app.
 */

import { promises as fs } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import log from 'electron-log';
import { discoverAll } from '../lib/discovery.js';
import { SKINS_CACHE_PREFIX, skinsCacheLabel } from '../lib/skins-cache.js';

export const EXTRACTS_DIR_NAME = '.sc-companion-extracts';
export const UPLOAD_MARKER = '_uploaded.json';
/**
 * Written into an extract whose codex landed but whose 3D hulls or silhouettes did not: the
 * next start continues the models from it (models-only run) instead of
 * reading the P4K again. The startup sweep keeps such a dir past the 24 h age
 * gate; only an upload (which deletes the dir) or a new extraction's purge
 * reclaims it. Before this, a daily auto-run found its extract one day old,
 * swept it seconds before it needed it, and re-extracted the whole build
 * (LIVE 4.10.3, 2026-11-21: P4K read, catalog transfer and silhouettes again).
 */
export const PARTS_PENDING_MARKER = '_parts_pending.json';
/**
 * The silhouette cache (`sc_extract/silhouette_build.py` `cache_dir_for`):
 * one small JSON per distinct mesh, keyed by the mesh's content and the
 * silhouette code. It is what makes the next patch's silhouette step cheap —
 * most meshes do not change between patches — so no sweep ever removes it;
 * the sidecar prunes entries of older silhouette code itself.
 */
export const SILHOUETTE_CACHE_DIR = 'silhouette-cache';
/**
 * Encoded preview WebPs keyed by their source DDS (`sc_extract/images.py`
 * `preview_cache_dir`) — same reasoning; the extraction prunes it to the art
 * set of the current run.
 */
export const PREVIEW_CACHE_DIR = 'preview-cache';
/**
 * Colour stills of item 3D models (`sc_extract/model_render.py`, #402): one
 * WebP per content-addressed part plus `index.json` (class -> part). The 3D
 * package build fills it, the NEXT catalog extract ships it as `renderImage`.
 */
export const MODEL_RENDER_DIR = 'model-renders';
/** Content-keyed caches that outlive every extract and are never swept. */
export const PERSISTENT_CACHE_DIRS: readonly string[] = [SILHOUETTE_CACHE_DIR, PREVIEW_CACHE_DIR, MODEL_RENDER_DIR];

/**
 * Patch version behind a `skins-<version>` build cache, or null for a normal
 * extract dir.
 *
 * The skins cache is NOT a re-extractable by-product like the extract dir: it
 * holds the glbs of a whole-catalog build, which costs hours of cgf-converter
 * and gltf-transform work, and it is the only thing `--skip-existing` can
 * resume from. It therefore never carries an `_uploaded.json` marker (upload
 * state lives per ship in `<ship>/.uploaded`) and must survive both sweeps
 * here; only a patch rollover reclaims it.
 */
export function skinsCacheVersion(dirName: string): string | null {
  if (!dirName.startsWith(SKINS_CACHE_PREFIX)) return null;
  const version = dirName.slice(SKINS_CACHE_PREFIX.length);
  return version.length > 0 ? version : null;
}

/** Dirs without an upload marker younger than this are treated as possibly
 *  in-progress (another window may be mid-run) and are NOT deleted. */
const STALE_MS = 24 * 60 * 60 * 1000;

export interface UploadMarkerInfo {
  bundleId?: string;
  channel?: string;
  version?: string;
}

export interface CleanupResult {
  ok: boolean;
  error?: string;
}

export interface PurgeResult extends CleanupResult {
  /** Extract dirs actually removed. */
  removed: number;
  /** Extract dirs left alone because a live job still owns them. */
  kept: number;
}

/** Comparable form of a path — Windows paths are case-insensitive. */
function pathKey(target: string): string {
  const resolved = resolve(target);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Hard safety guard. Returns true only when `target` resolves to a path that
 * lives strictly *inside* a `.sc-companion-extracts` directory — i.e. the
 * segment is present in the path AND there is at least one further segment
 * after it. The `.sc-companion-extracts` root itself (target ends with the
 * segment) is rejected, as is any path that does not contain the segment.
 *
 * Pure / synchronous so it can be unit-checked in isolation.
 */
export function isSafeExtractTarget(target: string): boolean {
  if (!target || typeof target !== 'string') return false;
  const resolved = resolve(target);
  const segments = resolved.split(sep).filter((s) => s.length > 0);
  const idx = segments.indexOf(EXTRACTS_DIR_NAME);
  if (idx === -1) return false;
  // Require at least one segment AFTER the guard segment → target must be a
  // child of `.sc-companion-extracts`, never the root or anything above it.
  return idx < segments.length - 1;
}

/** Throwing variant used at the delete site. */
function assertSafeExtractTarget(target: string): void {
  if (!isSafeExtractTarget(target)) {
    throw new Error(`refusing unsafe cleanup target: ${target}`);
  }
}

/** Best-effort recursive delete, guarded. Never throws. */
async function safeRemoveDir(target: string): Promise<CleanupResult> {
  try {
    assertSafeExtractTarget(target);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] guard rejected target', { target, error });
    return { ok: false, error };
  }
  try {
    await fs.rm(target, { recursive: true, force: true });
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] rm failed', { target, error });
    return { ok: false, error };
  }
}

/** Delete the extract of an upload that will never be finished. Guarded, best-effort. */
export async function removeExtract(outDir: string): Promise<CleanupResult> {
  const res = await safeRemoveDir(outDir);
  if (res.ok) log.info(`[cleanup] removed the extract of a dropped upload: ${outDir}`);
  return res;
}

/** Write the `_uploaded.json` marker into an extract dir. Best-effort. */
export async function markUploaded(
  outDir: string,
  info: UploadMarkerInfo,
): Promise<CleanupResult> {
  try {
    assertSafeExtractTarget(outDir);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] guard rejected marker target', { outDir, error });
    return { ok: false, error };
  }
  const marker = join(outDir, UPLOAD_MARKER);
  const payload = JSON.stringify(
    {
      bundleId: info.bundleId ?? null,
      channel: info.channel ?? null,
      version: info.version ?? null,
      timestamp: new Date().toISOString(),
    },
    null,
    2,
  );
  try {
    await fs.writeFile(marker, payload, 'utf-8');
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] failed to write upload marker', { marker, error });
    return { ok: false, error };
  }
}

/** Flag an extract a continuation (hulls, silhouettes) still needs (see `PARTS_PENDING_MARKER`). Best-effort. */
export async function markPartsPending(outDir: string): Promise<CleanupResult> {
  try {
    assertSafeExtractTarget(outDir);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] guard rejected parts-pending target', { outDir, error });
    return { ok: false, error };
  }
  try {
    await fs.writeFile(
      join(outDir, PARTS_PENDING_MARKER),
      JSON.stringify({ timestamp: new Date().toISOString() }, null, 2),
      'utf-8',
    );
    log.info(`[cleanup] extract kept for the open parts (hulls/silhouettes): ${outDir}`);
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] failed to write parts-pending marker', { outDir, error });
    return { ok: false, error };
  }
}

/**
 * Post-upload cleanup: drop the marker (audit trail in case rm is interrupted)
 * then delete the dir. Best-effort — logs and returns, never throws.
 */
export async function cleanupAfterUpload(
  outDir: string,
  info: UploadMarkerInfo,
): Promise<CleanupResult> {
  if (!outDir) return { ok: false, error: 'no output_dir' };
  await markUploaded(outDir, info);
  const res = await safeRemoveDir(outDir);
  if (res.ok) {
    log.info('[cleanup] removed extract dir after upload', {
      outDir,
      bundleId: info.bundleId ?? null,
    });
  }
  return res;
}

/**
 * Startup sweep. For every `<root>/.sc-companion-extracts/*` dir:
 *   (a) listed in `keep`            → a paused/interrupted upload resumes from
 *                                     it, KEEP regardless of age or marker.
 *   (b) a `skins-<version>` cache   → hours of glb work, KEEP (see
 *                                     `skinsCacheVersion`).
 *   (c) has `_uploaded.json`        → already uploaded, reclaim it.
 *   (c') `_parts_pending.json`, no upload marker → the 3D hulls continue from
 *                                     it, KEEP regardless of age.
 *   (d) no marker AND mtime > 24h   → stale failed run, reclaim it.
 *   (e) no marker AND mtime <= 24h  → possibly in-progress, KEEP.
 * Best-effort; logs a one-line summary. Never throws.
 *
 * (a) exists because the 24 h guess in (c)/(d) cannot see a job that is merely
 * paused: its dir goes untouched while the operator waits, crossed the age gate
 * a day later, and was swept — so the resume had nothing left to upload.
 */
export async function scanAndCleanupOrphans(
  roots: string[],
  keep: string[] = [],
): Promise<CleanupResult> {
  const protectedDirs = new Set(keep.filter(Boolean).map(pathKey));
  const removed: string[] = [];
  const kept: string[] = [];
  try {
    for (const root of roots) {
      const extractsRoot = join(root, EXTRACTS_DIR_NAME);
      let entries: { name: string; isDirectory(): boolean }[];
      try {
        entries = await fs.readdir(extractsRoot, { withFileTypes: true });
      } catch {
        continue; // no extracts folder under this root
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const dir = join(extractsRoot, ent.name);
        if (protectedDirs.has(pathKey(dir))) {
          kept.push(dir);
          continue;
        }
        // The livery build cache has no upload marker by design, so the age
        // gate below would eat it a day after the build that produced it.
        if (skinsCacheVersion(ent.name) !== null || PERSISTENT_CACHE_DIRS.includes(ent.name)) {
          kept.push(dir);
          continue;
        }
        let hasMarker = false;
        try {
          await fs.access(join(dir, UPLOAD_MARKER));
          hasMarker = true;
        } catch {
          hasMarker = false;
        }
        if (!hasMarker) {
          // A continuation (hulls, silhouettes) still runs from this extract — keep it, whatever its age.
          try {
            await fs.access(join(dir, PARTS_PENDING_MARKER));
            kept.push(dir);
            continue;
          } catch {
            /* no open hulls */
          }
          // Keep recently-touched marker-less dirs — could be a live run.
          let ageMs = 0;
          try {
            const st = await fs.stat(dir);
            ageMs = Date.now() - st.mtimeMs;
          } catch {
            continue;
          }
          if (ageMs <= STALE_MS) {
            kept.push(dir);
            continue;
          }
        }
        const res = await safeRemoveDir(dir);
        if (res.ok) removed.push(dir);
      }
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] orphan scan aborted', { error });
    return { ok: false, error };
  }
  log.info(
    `[cleanup] orphan scan: removed ${removed.length}, kept ${kept.length} (in-progress/recent)`,
    { removed, kept },
  );
  return { ok: true };
}

/**
 * Discover install roots and sweep their extract folders. Heavy discovery is
 * tolerated here because this runs fire-and-forget at startup; on failure we
 * fall back to nothing (discoverAll already swallows its own errors).
 */
export async function scanAndCleanupDiscovered(keep: string[] = []): Promise<CleanupResult> {
  let roots: string[] = [];
  try {
    const channels = await discoverAll();
    roots = [...new Set(channels.map((c) => c.installPath))];
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] discovery for orphan scan failed', { error });
    return { ok: false, error };
  }
  if (roots.length === 0) {
    log.info('[cleanup] orphan scan: no install roots discovered');
    return { ok: true };
  }
  return scanAndCleanupOrphans(roots, keep);
}

/**
 * Full purge: delete EVERY `<root>/.sc-companion-extracts/*` dir, with no
 * marker and no age gate — the only thing that survives is a dir listed in
 * `keep` (the run that is about to start, plus any job that is live right now)
 * and, unless `opts.currentSkins` says otherwise, every `skins-<version>`
 * build cache.
 *
 * This is deliberately more aggressive than `scanAndCleanupOrphans`, which
 * keeps marker-less dirs younger than 24 h because it cannot know whether some
 * other window is mid-run. The purge is only ever called from a point where the
 * operator has said the old data is expendable, and the caller names the dirs
 * that are still in use — so the 24 h guess is neither needed nor wanted there.
 *
 * The livery cache is the one exception to "expendable": re-extracting takes
 * minutes, re-building every ship's glbs takes hours, and the cache is what
 * makes a second upload attempt cheap. It is therefore only reclaimed on a
 * patch rollover, by a caller that knows which version is current.
 *
 * Best-effort and guarded like every other delete here: never throws.
 */
export interface PurgeOptions {
  /**
   * The livery build cache in use: its install root and its label
   * (`skinsCacheLabel`). Caches with OTHER labels under that root are then
   * reclaimed. Every other install (PTU next to LIVE) keeps all of its caches,
   * because this says nothing about the version it is on, and so does every
   * install when the option is missing.
   */
  currentSkins?: { root: string; label: string };
}

export async function purgeExtracts(
  roots: string[],
  keep: string[] = [],
  opts: PurgeOptions = {},
): Promise<PurgeResult> {
  const protectedDirs = new Set(keep.filter(Boolean).map(pathKey));
  const skinsRoot = opts.currentSkins ? pathKey(opts.currentSkins.root) : null;
  const removed: string[] = [];
  let kept = 0;
  try {
    for (const root of [...new Set(roots.filter(Boolean).map((r) => resolve(r)))]) {
      const extractsRoot = join(root, EXTRACTS_DIR_NAME);
      let entries: { name: string; isDirectory(): boolean }[];
      try {
        entries = await fs.readdir(extractsRoot, { withFileTypes: true });
      } catch {
        continue; // no extracts folder under this root
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const dir = join(extractsRoot, ent.name);
        if (protectedDirs.has(pathKey(dir))) {
          kept++;
          continue;
        }
        if (PERSISTENT_CACHE_DIRS.includes(ent.name)) {
          kept++;
          continue;
        }
        const skinsVersion = skinsCacheVersion(ent.name);
        if (skinsVersion !== null && (pathKey(root) !== skinsRoot || skinsVersion === opts.currentSkins?.label)) {
          kept++;
          continue;
        }
        const res = await safeRemoveDir(dir);
        if (res.ok) removed.push(dir);
      }
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] purge aborted', { error });
    return { ok: false, removed: removed.length, kept, error };
  }
  log.info(`[cleanup] purge: removed ${removed.length}, kept ${kept} (in use)`, { removed });
  return { ok: true, removed: removed.length, kept };
}

/**
 * `purgeExtracts` over every install root we can find. `extraRoots` is unioned
 * in so a caller that already knows its own install path (the extraction about
 * to start) still reclaims that install's leftovers even if discovery comes
 * back empty or misses it.
 */
export async function purgeAllExtracts(
  keep: string[] = [],
  extraRoots: string[] = [],
  opts: PurgeOptions = {},
): Promise<PurgeResult> {
  let roots: string[] = [];
  try {
    const channels = await discoverAll();
    roots = channels.map((c) => c.installPath);
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn('[cleanup] discovery for purge failed — falling back to known roots', { error });
  }
  const all = [...roots, ...extraRoots].filter(Boolean);
  if (all.length === 0) {
    log.info('[cleanup] purge: no install roots to sweep');
    return { ok: true, removed: 0, kept: 0 };
  }
  return purgeExtracts(all, keep, opts);
}

/**
 * After the WHOLE upload (bundle + codex + skins) is confirmed: drop the run's
 * extract and sweep what earlier runs left behind. The one place that knows which
 * livery build cache is current, so the only one that reclaims stale ones, and
 * only under the install the upload came from. `keep` = dirs a live job owns.
 */
export async function reclaimAfterUpload(
  outDir: string,
  info: UploadMarkerInfo,
  keep: string[] = [],
): Promise<CleanupResult> {
  const own = await cleanupAfterUpload(outDir, info);
  const root = outDir ? dirname(dirname(outDir)) : '';
  const known = root && root !== '.';
  await purgeAllExtracts(keep, known ? [root] : [], {
    ...(known && info.channel && info.version
      ? { currentSkins: { root, label: skinsCacheLabel(outDir, info.channel, info.version) } }
      : {}),
  });
  return own;
}
