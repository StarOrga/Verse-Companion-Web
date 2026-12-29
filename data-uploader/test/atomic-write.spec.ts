import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const userData = vi.hoisted(() => ({ dir: '' }));
const sync = vi.hoisted(() => ({ result: {} as unknown }));
const disk = vi.hoisted(() => ({ dieMidWrite: false, busyRenames: 0 }));

vi.mock('electron', () => ({
  app: { getPath: () => userData.dir, isPackaged: false, setLoginItemSettings: vi.fn() },
  safeStorage: {},
}));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../src/main/resources.js', () => ({ pacer: () => undefined }));
vi.mock('../src/lib/sync.js', () => ({ syncServerCatalog: async () => sync.result }));
vi.mock('../src/lib/token-broker.js', () => ({ createTokenBroker: () => ({ ensureAccessToken: async () => ({ token: 'jwt' }) }) }));
// A kill mid-write leaves the first bytes in whatever file was being written.
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>();
  return {
    ...fs,
    writeFileSync: (path: string, data: string, opts?: object) => {
      if (!disk.dieMidWrite) return fs.writeFileSync(path, data, opts);
      fs.writeFileSync(path, String(data).slice(0, 10), opts);
      throw new Error('killed');
    },
    renameSync: (from: string, to: string) => {
      if (disk.busyRenames > 0) {
        disk.busyRenames--;
        throw Object.assign(new Error('busy'), { code: 'EPERM' });
      }
      fs.renameSync(from, to);
    },
  };
});

const NAT = { channel: 'LIVE', patchVersion: '4.0.0', buildNumber: '1' };

beforeEach(() => {
  vi.resetModules();
  userData.dir = mkdtempSync(join(tmpdir(), 'sc-atomic-'));
  disk.dieMidWrite = false;
  disk.busyRenames = 0;
});

afterEach(() => rmSync(userData.dir, { recursive: true, force: true }));

describe('state files survive a kill in the middle of a write', () => {
  it('keeps the previous upload job', async () => {
    const job = await import('../src/main/upload-session.js');
    const { jobId } = job.begin('/extract', NAT);
    disk.dieMidWrite = true;
    job.update((s) => ({ ...s, bundle: { ...s.bundle, status: 'done' } }));
    disk.dieMidWrite = false;
    expect(job.get()?.jobId).toBe(jobId);
  });

  it('keeps the previous settings and installId', async () => {
    const first = await import('../src/main/settings.js');
    first.patchSettings({ pkgFps: true });
    const file = join(userData.dir, 'settings.json');
    const before = readFileSync(file, 'utf-8');
    disk.dieMidWrite = true;
    first.patchSettings({ pkgFps: false });
    disk.dieMidWrite = false;
    expect(readFileSync(file, 'utf-8')).toBe(before);
  });
});

describe('sync-state.json', () => {
  it('keeps the last server snapshot through a kill in the middle of a write', async () => {
    const snapshot = { syncedAt: 1, channels: [], bundleCount: 0 };
    sync.result = { ok: true, snapshot };
    const session = await import('../src/main/session.js');
    await session.runSync(() => {});
    disk.dieMidWrite = true;
    await session.runSync(() => {}).catch(() => undefined);
    disk.dieMidWrite = false;
    expect(session.getCachedSnapshot()).toEqual(snapshot);
  });
});

describe('writeFileAtomic', () => {
  it('waits out a target a virus scanner holds for a moment', async () => {
    const { writeFileAtomic } = await import('../src/main/atomic-write.js');
    const file = join(userData.dir, 'x.json');
    disk.busyRenames = 2;
    writeFileAtomic(file, 'new');
    expect(readFileSync(file, 'utf-8')).toBe('new');
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });

  it('gives up after a few tries and leaves neither a temp file nor a damaged target', async () => {
    const { writeFileAtomic } = await import('../src/main/atomic-write.js');
    const file = join(userData.dir, 'x.json');
    writeFileAtomic(file, 'old');
    disk.busyRenames = 99;
    expect(() => writeFileAtomic(file, 'new')).toThrow('busy');
    expect(readFileSync(file, 'utf-8')).toBe('old');
    expect(existsSync(`${file}.tmp`)).toBe(false);
  });
});
