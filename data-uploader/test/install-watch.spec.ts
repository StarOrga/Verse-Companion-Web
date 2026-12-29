/** Clearing an interrupted upload whose game build was replaced, on real files. */
import { existsSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const userData = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({ app: { getPath: () => userData.dir }, ipcMain: { handle: vi.fn() } }));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));
vi.mock('../src/main/resources.js', () => ({ pacer: () => undefined }));
vi.mock('../src/main/run-tracker.js', () => ({ endRun: vi.fn(), pauseUpload: vi.fn() }));

const OLD = '13468618';
const NEW = '13486822';
let live = '';
let extract = '';
let running = false;
let watch: typeof import('../src/main/install-watch.js');
let session: typeof import('../src/main/upload-session.js');
let deps: import('../src/main/install-watch.js').InstallWatchDeps;

function installBuild(build: string): void {
  writeFileSync(
    join(live, 'build_manifest.id'),
    JSON.stringify({ Data: { Branch: 'sc-alpha-5.0.0', RequestedP4ChangeNum: build } }),
  );
}

beforeEach(async () => {
  vi.resetModules();
  running = false;
  userData.dir = mkdtempSync(join(tmpdir(), 'sc-watch-'));
  live = join(userData.dir, 'StarCitizen', 'LIVE');
  extract = join(live, '.sc-companion-extracts', 'LIVE-5.0.0');
  mkdirSync(extract, { recursive: true });
  mkdirSync(join(live, '.sc-companion-extracts', 'silhouette-cache'));
  writeFileSync(join(live, 'Data.p4k'), '');
  truncateSync(join(live, 'Data.p4k'), 2 * 1024 * 1024);
  writeFileSync(join(extract, 'manifest.json'), JSON.stringify({ build_number: OLD }));
  installBuild(OLD);
  watch = await import('../src/main/install-watch.js');
  session = await import('../src/main/upload-session.js');
  const { ProgressHub } = await import('../src/lib/progress-hub.js');
  deps = { hub: new ProgressHub(), jobsRunning: () => running };
  session.begin(extract, { channel: 'LIVE', patchVersion: '5.0.0', buildNumber: OLD });
});

afterEach(() => rmSync(userData.dir, { recursive: true, force: true }));

describe('checkJobInstall', () => {
  it('keeps the job and its extract while the build is still installed', async () => {
    session.pause();
    expect(await watch.checkJobInstall(deps, false)).toEqual({ fit: 'fits' });
    expect(session.view().resumable).toBe(true);
    expect(existsSync(extract)).toBe(true);
  });

  it('clears job and extract of a replaced build, not the caches or the game', async () => {
    session.pause();
    installBuild(NEW);
    expect(await watch.checkJobInstall(deps, false)).toEqual({ fit: 'superseded', jobBuild: OLD, installedBuild: NEW });
    expect(session.view().resumable).toBe(false);
    expect(existsSync(extract)).toBe(false);
    expect(existsSync(join(live, '.sc-companion-extracts', 'silhouette-cache'))).toBe(true);
    expect(existsSync(join(live, 'Data.p4k'))).toBe(true);
  });

  it('leaves the folder alone when a newer extraction already filled it', async () => {
    session.pause();
    installBuild(NEW);
    writeFileSync(join(extract, 'manifest.json'), JSON.stringify({ build_number: NEW }));
    expect((await watch.checkJobInstall(deps, false)).fit).toBe('superseded');
    expect(existsSync(extract)).toBe(true);
  });

  it('never touches a run in flight or a running sidecar', async () => {
    installBuild(NEW);
    expect(await watch.checkJobInstall(deps, false)).toEqual({ fit: 'fits' });
    session.pause();
    running = true;
    expect(await watch.checkJobInstall(deps, true)).toEqual({ fit: 'fits' });
    expect(existsSync(extract)).toBe(true);
  });
});

describe('pauseIfGameMovedOn', () => {
  it('stops a run before a local build reads the new archive', async () => {
    expect(await watch.pauseIfGameMovedOn(deps.hub)).toBe(false);
    installBuild(NEW);
    expect(await watch.pauseIfGameMovedOn(deps.hub)).toBe(true);
    expect(session.view().state?.status).toBe('paused');
  });
});
