/**
 * The RSI launcher replaces the game while an upload is interrupted (2026-12-29:
 * LIVE 5.0.0 build 13468618 → 13486822, same x.y.z). Log lines are the real ones.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideAutoRun } from '../src/lib/auto-run.js';
import { launcherIsWriting, type DiscoveredChannel } from '../src/lib/discovery.js';
import { MAX_UPDATE_MS, updateUnfinished } from '../src/lib/launcher-update.js';
import { jobInstallFit } from '../src/lib/resume-compat.js';

const userData = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({ app: { getPath: () => userData.dir } }));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../src/main/resources.js', () => ({ pacer: () => undefined }));

const ROOT = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen';
const J = ROOT.replace(/\\/g, '\\\\');
const START = `{ "t":"2026-12-29 10:25:34.486", "[main][info] ": "[Pipeline] Installing Star Citizen LIVE 5.0.0-live.13486822 at ${J} (type: update, forceDP: false)"  },`;
const PATCHING = `{ "t":"2026-12-29 10:28:39.523", "[main][info] ": "[PatcherPhase] Starting delta update (SC LIVE 5.0.0-live.13486822) in ${J} (statistics enabled: false)"  },`;
const DONE = `{ "t":"2026-12-29 10:33:41.213", "[main][info] ": "[PatcherPhase] Delta update completed (SC LIVE 5.0.0-live.13486822) in ${J}\\\\LIVE"  },`;
const SHADERS = `{ "t":"2026-12-29 10:33:41.288", "[main][info] ": "[ShaderCompilationPhase] Compiling shaders for SC LIVE: ${J}\\\\LIVE\\\\Bin64\\\\StarCitizen.exe -PSOCacheGen"  },`;
const NOW = new Date('2026-12-29T10:31:00').getTime();
const log = (...lines: string[]): string => lines.join('\n');

describe('updateUnfinished', () => {
  it('is true from the install line until the archive is patched', () => {
    expect(updateUnfinished(log(START), 'LIVE', ROOT, NOW)).toBe(true);
    expect(updateUnfinished(log(START, PATCHING), 'LIVE', ROOT, NOW)).toBe(true);
    expect(updateUnfinished(log(START, PATCHING, DONE), 'LIVE', ROOT, NOW)).toBe(false);
  });

  it('does not wait for the shader compilation', () => {
    expect(updateUnfinished(log(START, SHADERS), 'LIVE', ROOT, NOW)).toBe(false);
  });

  it('a new update after a finished one counts again', () => {
    expect(updateUnfinished(log(START, DONE, SHADERS, START), 'LIVE', ROOT, NOW)).toBe(true);
  });

  it('ignores other channels and other game folders', () => {
    expect(updateUnfinished(log(START), 'PTU', ROOT, NOW)).toBe(false);
    expect(updateUnfinished(log(START), 'LIVE', 'D:\\Games\\StarCitizen', NOW)).toBe(false);
    expect(updateUnfinished(log(START, DONE.replace('SC LIVE', 'SC PTU')), 'LIVE', ROOT, NOW)).toBe(true);
  });

  it('another library finishing its LIVE does not end the wait for this one', () => {
    const other = (line: string): string => line.replaceAll('C:', 'D:');
    expect(updateUnfinished(log(START, other(START), other(DONE), other(SHADERS)), 'LIVE', ROOT, NOW)).toBe(true);
  });

  it('gives up on an install that never logged an end', () => {
    expect(updateUnfinished(log(START), 'LIVE', ROOT, NOW + MAX_UPDATE_MS)).toBe(false);
  });
});

describe('launcherIsWriting', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'sc-launcher-'));
    mkdirSync(join(dir, 'logs'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const channelDir = join(tmpdir(), 'StarCitizen', 'LIVE');
  const startNow = (): string => {
    const d = new Date();
    const p = (n: number): string => String(n).padStart(2, '0');
    const at = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    const root = join(tmpdir(), 'StarCitizen').replace(/\\/g, '\\\\');
    return `{ "t":"${at}.000", "[main][info] ": "[Pipeline] Installing Star Citizen LIVE 5.0.0-live.2 at ${root} (type: update, forceDP: false)"  },`;
  };

  it('needs the launcher to run: closed mid-update, nothing is written any more', async () => {
    writeFileSync(join(dir, 'logs', 'log.log'), startNow());
    expect(await launcherIsWriting(channelDir, dir, async () => true)).toBe(true);
    expect(await launcherIsWriting(channelDir, dir, async () => false)).toBe(false);
  });

  it('never looks for the launcher process without an unfinished update', async () => {
    const runs = vi.fn(async () => true);
    expect(await launcherIsWriting(channelDir, dir, runs)).toBe(false);
    expect(runs).not.toHaveBeenCalled();
  });
});

describe('jobInstallFit', () => {
  const job = { nat: { channel: 'LIVE', patchVersion: '5.0.0', buildNumber: '13468618' } };

  it('same build: the upload can go on', () => {
    expect(jobInstallFit(job, { buildNumber: '13468618' })).toBe('fits');
  });
  it('same x.y.z, other build: superseded', () => {
    expect(jobInstallFit(job, { buildNumber: '13486822' })).toBe('superseded');
  });
  it('waits while the launcher writes, whatever the manifest says', () => {
    expect(jobInstallFit(job, { buildNumber: '13486822', updating: true })).toBe('updating');
  });
  it('an unknown build or a missing install proves nothing', () => {
    expect(jobInstallFit(job, { buildNumber: null })).toBe('fits');
    expect(jobInstallFit(job, null)).toBe('fits');
    expect(jobInstallFit({ nat: { ...job.nat, buildNumber: '' } }, { buildNumber: '1' })).toBe('fits');
  });
});

describe('decideAutoRun during a game update', () => {
  it('does not start on a half-patched install', () => {
    const live: DiscoveredChannel = {
      channel: 'LIVE',
      installPath: 'C:/SC/LIVE',
      dataP4kPath: 'C:/SC/LIVE/Data.p4k',
      version: '5.0.0',
      buildNumber: '13486822',
      updating: true,
      sizeBytes: 1,
      source: 'saved',
    };
    const input = { signedIn: true, channels: [live], snapshot: { syncedAt: 1, bundleCount: 0, channels: [] } };
    expect(decideAutoRun(input)).toEqual({ run: false, reason: 'game-updating' });
    expect(decideAutoRun({ ...input, channels: [{ ...live, updating: false }] }).run).toBe(true);
  });
});

describe('the stored job after a hotfix', () => {
  let session: typeof import('../src/main/upload-session.js');
  const old = { channel: 'LIVE', patchVersion: '5.0.0', buildNumber: '13468618' };
  beforeEach(async () => {
    vi.resetModules();
    userData.dir = mkdtempSync(join(tmpdir(), 'sc-session-'));
    session = await import('../src/main/upload-session.js');
    session.begin('/x/LIVE-5.0.0', old);
    session.update((s) => ({ ...s, bundle: { status: 'done', bundleId: 'b' }, catalog: { ...s.catalog, status: 'done' } }));
    session.pause();
  });
  afterEach(() => rmSync(userData.dir, { recursive: true, force: true }));

  it('the same build in the same folder is adopted', () => {
    expect(session.begin('/x/LIVE-5.0.0', old).catalog.status).toBe('done');
  });

  it('another build in the same folder starts at step 1, not behind the old catalogue', () => {
    const next = session.begin('/x/LIVE-5.0.0', { ...old, buildNumber: '13486822' });
    expect(next.bundle.status).toBe('pending');
    expect(next.catalog.status).toBe('pending');
  });

  it('a superseded job is gone after the drop', () => {
    session.dropSuperseded(session.get()!, '13486822');
    expect(session.view()).toMatchObject({ state: null, resumable: false });
    expect(session.isRunInFlight()).toBe(false);
  });
});
