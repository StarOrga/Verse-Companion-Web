/**
 * The game on disk vs. what the uploader is doing with it: the installs the
 * renderer polls, and the interrupted upload whose game build the RSI launcher
 * has replaced.
 */

import { ipcMain } from 'electron';
import log from 'electron-log';
import { promises as fsp } from 'node:fs';
import { dirname, join } from 'node:path';
import { probeChannel, type DiscoveredChannel } from '../lib/discovery.js';
import type { ProgressHub } from '../lib/progress-hub.js';
import { jobInstallFit, type JobInstallFit } from '../lib/resume-compat.js';
import { MANIFEST_FILE, type UploadJobState } from '../lib/upload-job.js';
import { removeExtract } from './cleanup.js';
import * as runs from './run-tracker.js';
import * as uploadJob from './upload-session.js';

/**
 * The install root behind an extract dir (`<root>/.sc-companion-extracts/<run>`),
 * as a 0- or 1-element list to hand the purge as an extra root. Keeps the
 * current install in scope even when discovery finds nothing.
 */
export function installRootOf(outDir: string | undefined | null): string[] {
  if (!outDir) return [];
  const root = dirname(dirname(outDir));
  return root && root !== '.' ? [root] : [];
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

export interface InstallWatchDeps {
  hub: ProgressHub;
  /** A sidecar child (extraction, silhouettes, 3D models) is running. */
  jobsRunning: () => boolean;
}

/**
 * Does the interrupted upload still belong to the installed game? One made from
 * a build the launcher has replaced is cleared here: job file and extract, both
 * local. Nothing is deleted on the server, and the content-keyed caches stay.
 */
export async function checkJobInstall(
  { hub, jobsRunning }: InstallWatchDeps,
  resuming: boolean,
): Promise<{ fit: JobInstallFit; jobBuild?: string; installedBuild?: string }> {
  const busy = (): boolean => jobsRunning() || (!resuming && uploadJob.isRunInFlight());
  if (busy()) return { fit: 'fits' };
  const { state: job, resumable } = uploadJob.view();
  if (!job || !resumable) return { fit: 'fits' };
  const { fit, install } = await installOfJob(job);
  // The probe took a moment: the job may have moved on meanwhile.
  if (busy() || uploadJob.get()?.jobId !== job.jobId) return { fit: 'fits' };
  if (fit === 'updating' && resuming && uploadJob.isRunInFlight()) {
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
}

/**
 * The local builds read the install's Data.p4k. When the launcher replaced (or
 * is replacing) the job's build mid-run, stop like a pause: the next look at the
 * job (`checkJobInstall`) then waits or clears it.
 */
export async function pauseIfGameMovedOn(hub: ProgressHub): Promise<boolean> {
  const job = uploadJob.get();
  if (!job) return false;
  const { fit, install } = await installOfJob(job);
  if (fit === 'fits') return false;
  log.warn(
    `[upload-job] stopped before a local build: job is for build ${job.nat.buildNumber}, ` +
      `install ${install?.buildNumber ?? '?'} (${fit})`,
  );
  hub.setPaused(true);
  runs.pauseUpload();
  uploadJob.pause();
  return true;
}

export function registerInstallWatch(deps: InstallWatchDeps): void {
  // The installs already on screen, read again without the full search. The
  // renderer polls this, so a game update that ends while the app is open shows up.
  ipcMain.handle('sc:install:probe', async (_e, paths: unknown): Promise<DiscoveredChannel[]> => {
    const list = Array.isArray(paths) ? paths.filter((p): p is string => typeof p === 'string').slice(0, 16) : [];
    const found = await Promise.all(list.map((p) => probeChannel(p, 'manual').catch(() => null)));
    return found.filter((c): c is DiscoveredChannel => c !== null);
  });
  ipcMain.handle('sc:upload:checkInstall', (_e, resuming: unknown) => checkJobInstall(deps, resuming === true));
}
