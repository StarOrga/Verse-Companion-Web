import { describe, it, expect, vi, beforeEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readdir, stat, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

vi.mock('electron-log', () => ({
  default: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const discoverAll = vi.fn(async () => [] as { installPath: string }[]);
vi.mock('../src/lib/discovery.js', () => ({
  discoverAll: () => discoverAll(),
}));

const {
  EXTRACTS_DIR_NAME,
  isSafeExtractTarget,
  markPartsPending,
  purgeExtracts,
  purgeAllExtracts,
  reclaimAfterUpload,
  scanAndCleanupOrphans,
  scanAndCleanupDiscovered,
} = await import('../src/main/cleanup.js');

/** An install root with `names` as extract dirs, each holding one file. */
async function makeInstall(names: string[]): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'sc-cleanup-'));
  for (const name of names) {
    const dir = join(root, EXTRACTS_DIR_NAME, name);
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'payload.json'), '{}');
  }
  return root;
}

const extractDirs = async (root: string): Promise<string[]> => {
  try {
    return (await readdir(join(root, EXTRACTS_DIR_NAME))).sort();
  } catch {
    return [];
  }
};

beforeEach(() => {
  discoverAll.mockReset();
  discoverAll.mockResolvedValue([]);
});

describe('isSafeExtractTarget', () => {
  it('accepts a child of the extracts dir', () => {
    expect(isSafeExtractTarget(join('C:', 'games', EXTRACTS_DIR_NAME, 'LIVE-4.2'))).toBe(true);
  });

  it('rejects the extracts root itself and anything above it', () => {
    expect(isSafeExtractTarget(join('C:', 'games', EXTRACTS_DIR_NAME))).toBe(false);
    expect(isSafeExtractTarget(join('C:', 'games'))).toBe(false);
    expect(isSafeExtractTarget('')).toBe(false);
  });
});

describe('purgeExtracts', () => {
  it('removes every extract dir, regardless of age or upload marker', async () => {
    const root = await makeInstall(['LIVE-4.2', 'PTU-4.3']);
    const res = await purgeExtracts([root]);
    expect(res.ok).toBe(true);
    expect(res.removed).toBe(2);
    expect(await extractDirs(root)).toEqual([]);
  });

  it('leaves every livery cache alone when the caller names no current version', async () => {
    // Re-extracting costs minutes; re-building the glbs costs hours. A caller
    // that cannot say which patch is current cannot tell a stale cache from
    // the one the next attempt resumes from, so it must touch neither.
    const root = await makeInstall(['LIVE-4.2', 'skins-4.2', 'skins-4.1']);
    const res = await purgeExtracts([root]);
    expect(res.removed).toBe(1);
    expect(res.kept).toBe(2);
    expect(await extractDirs(root)).toEqual(['skins-4.1', 'skins-4.2']);
  });

  it('reclaims only the livery caches of other patch versions', async () => {
    const root = await makeInstall(['LIVE-4.2', 'skins-4.2', 'skins-4.1']);
    const res = await purgeExtracts([root], [], { currentSkins: { root, label: '4.2' } });
    expect(res.removed).toBe(2);
    expect(res.kept).toBe(1);
    expect(await extractDirs(root)).toEqual(['skins-4.2']);
  });

  it('never removes the content-keyed caches — the next patch builds from them', async () => {
    const root = await makeInstall(['LIVE-4.2', 'preview-cache', 'silhouette-cache', 'skins-4.1']);
    const res = await purgeExtracts([root], [], { currentSkins: { root, label: '4.2' } });
    expect(res.removed).toBe(2);
    expect(await extractDirs(root)).toEqual(['preview-cache', 'silhouette-cache']);
    await scanAndCleanupOrphans([root]);
    expect(await extractDirs(root)).toEqual(['preview-cache', 'silhouette-cache']);
  });

  it('keeps the dirs a live job still owns', async () => {
    const root = await makeInstall(['LIVE-4.2', 'PTU-4.3']);
    const keep = join(root, EXTRACTS_DIR_NAME, 'PTU-4.3');
    const res = await purgeExtracts([root], [keep]);
    expect(res.removed).toBe(1);
    expect(res.kept).toBe(1);
    expect(await extractDirs(root)).toEqual(['PTU-4.3']);
  });

  it('matches the keep-list through separator and case differences', async () => {
    const root = await makeInstall(['LIVE-4.2']);
    // The renderer builds out dirs with forward slashes; on Windows the drive
    // letter case also varies between discovery and the renderer.
    const keep = `${root}/${EXTRACTS_DIR_NAME}/LIVE-4.2`.replace(/\\/g, '/');
    const res = await purgeExtracts([root], [keep]);
    expect(res.kept).toBe(1);
    expect(res.removed).toBe(0);
    expect(await extractDirs(root)).toEqual(['LIVE-4.2']);
  });

  it('never touches the extracts root itself', async () => {
    const root = await makeInstall(['LIVE-4.2']);
    await purgeExtracts([root]);
    const rootStat = await stat(join(root, EXTRACTS_DIR_NAME));
    expect(rootStat.isDirectory()).toBe(true);
  });

  it('ignores roots without an extracts folder', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sc-cleanup-bare-'));
    const res = await purgeExtracts([root, join(root, 'nope')]);
    expect(res.ok).toBe(true);
    expect(res.removed).toBe(0);
  });
});

/** Backdate an extract dir past the 24 h "possibly in-progress" gate. */
async function makeStale(root: string, names: string[]): Promise<void> {
  const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
  for (const name of names) {
    await utimes(join(root, EXTRACTS_DIR_NAME, name), twoDaysAgo, twoDaysAgo);
  }
}

describe('scanAndCleanupOrphans', () => {
  it('reclaims stale marker-less dirs and keeps fresh ones', async () => {
    const root = await makeInstall(['LIVE-4.8.0', 'LIVE-4.9.0']);
    await makeStale(root, ['LIVE-4.8.0']);
    const res = await scanAndCleanupOrphans([root]);
    expect(res.ok).toBe(true);
    expect(await extractDirs(root)).toEqual(['LIVE-4.9.0']);
  });

  it('keeps the extract a paused upload resumes from, however stale it is', async () => {
    // A paused job's dir goes untouched for a day while the operator waits.
    // Sweeping it turned "Upload fortsetzen" into a no-op with nothing to send.
    const root = await makeInstall(['LIVE-4.9.0', 'skins-4.9.0']);
    await makeStale(root, ['LIVE-4.9.0', 'skins-4.9.0']);
    const keep = `${root}/${EXTRACTS_DIR_NAME}/LIVE-4.9.0`.replace(/\\/g, '/');
    const res = await scanAndCleanupOrphans([root], [keep]);
    expect(res.ok).toBe(true);
    expect(await extractDirs(root)).toEqual(['LIVE-4.9.0', 'skins-4.9.0']);
  });

  it('keeps an extract the open 3D hulls continue from, however stale it is', async () => {
    // LIVE 4.10.3: the daily auto-run found its extract a day old, swept it,
    // and re-read the whole P4K for a models-only continuation.
    const root = await makeInstall(['LIVE-4.10.2', 'LIVE-4.10.3']);
    const res0 = await markPartsPending(join(root, EXTRACTS_DIR_NAME, 'LIVE-4.10.3'));
    expect(res0.ok).toBe(true);
    await makeStale(root, ['LIVE-4.10.2', 'LIVE-4.10.3']);
    const res = await scanAndCleanupOrphans([root]);
    expect(res.ok).toBe(true);
    expect(await extractDirs(root)).toEqual(['LIVE-4.10.3']);
  });

  it('still reclaims an uploaded extract that once had open hulls', async () => {
    const root = await makeInstall(['LIVE-4.10.3']);
    const dir = join(root, EXTRACTS_DIR_NAME, 'LIVE-4.10.3');
    await markPartsPending(dir);
    await writeFile(join(dir, '_uploaded.json'), '{}');
    const res = await scanAndCleanupOrphans([root]);
    expect(res.ok).toBe(true);
    expect(await extractDirs(root)).toEqual([]);
  });

  it('never sweeps a livery build cache, however stale', async () => {
    // The cache carries no upload marker (upload state is per ship), so the
    // age gate used to eat hours of glb work a day after it was built.
    const root = await makeInstall(['LIVE-4.8.0', 'skins-4.8.0']);
    await makeStale(root, ['LIVE-4.8.0', 'skins-4.8.0']);
    const res = await scanAndCleanupOrphans([root]);
    expect(res.ok).toBe(true);
    expect(await extractDirs(root)).toEqual(['skins-4.8.0']);
  });

  it('passes the keep-list through the discovery wrapper', async () => {
    const root = await makeInstall(['LIVE-4.9.0']);
    await makeStale(root, ['LIVE-4.9.0']);
    discoverAll.mockResolvedValue([{ installPath: root }]);
    await scanAndCleanupDiscovered([join(root, EXTRACTS_DIR_NAME, 'LIVE-4.9.0')]);
    expect(await extractDirs(root)).toEqual(['LIVE-4.9.0']);
  });
});

describe('purgeAllExtracts', () => {
  it('sweeps discovered install roots', async () => {
    const root = await makeInstall(['LIVE-4.2']);
    discoverAll.mockResolvedValue([{ installPath: root }]);
    const res = await purgeAllExtracts();
    expect(res.removed).toBe(1);
    expect(await extractDirs(root)).toEqual([]);
  });

  it('still sweeps the caller-supplied root when discovery finds nothing', async () => {
    const root = await makeInstall(['LIVE-4.2']);
    discoverAll.mockResolvedValue([]);
    const res = await purgeAllExtracts([], [root]);
    expect(res.removed).toBe(1);
  });

  it('sweeps the caller-supplied root when discovery throws', async () => {
    const root = await makeInstall(['LIVE-4.2']);
    discoverAll.mockRejectedValue(new Error('discovery exploded'));
    const res = await purgeAllExtracts([], [root]);
    expect(res.ok).toBe(true);
    expect(res.removed).toBe(1);
  });

  it('does not double-delete when a root is both discovered and supplied', async () => {
    const root = await makeInstall(['LIVE-4.2', 'PTU-4.3']);
    discoverAll.mockResolvedValue([{ installPath: root }]);
    const res = await purgeAllExtracts([], [root]);
    expect(res.removed).toBe(2);
  });

  it('reports a no-op when there is nothing to sweep', async () => {
    discoverAll.mockResolvedValue([]);
    const res = await purgeAllExtracts();
    expect(res).toEqual({ ok: true, removed: 0, kept: 0 });
  });
});

describe('reclaimAfterUpload', () => {
  it('keeps the 3D cache the build used when the extract carries an older label', async () => {
    // A models-only run reuses the extract folder of the same build although the
    // launcher shows another version by now: the hulls were built into skins-4.2.
    const root = await makeInstall(['LIVE-4.2', 'skins-4.2', 'skins-4.1']);
    await reclaimAfterUpload(join(root, EXTRACTS_DIR_NAME, 'LIVE-4.2'), { channel: 'LIVE', version: '4.2.1' });
    expect(await extractDirs(root)).toEqual(['skins-4.2']);
  });

  it('leaves the 3D caches of every other install alone', async () => {
    const live = await makeInstall(['LIVE-4.2', 'skins-4.2', 'skins-4.1']);
    const ptu = await makeInstall(['PTU-4.3', 'skins-4.3']);
    discoverAll.mockResolvedValue([{ installPath: live }, { installPath: ptu }]);
    await reclaimAfterUpload(join(live, EXTRACTS_DIR_NAME, 'LIVE-4.2'), { channel: 'LIVE', version: '4.2' });
    expect(await extractDirs(live)).toEqual(['skins-4.2']);
    expect(await extractDirs(ptu)).toEqual(['skins-4.3']);
  });

  it('touches no 3D cache when it is not told which one is in use', async () => {
    const root = await makeInstall(['LIVE-4.2', 'skins-4.2', 'skins-4.1']);
    await reclaimAfterUpload(join(root, EXTRACTS_DIR_NAME, 'LIVE-4.2'), {});
    expect(await extractDirs(root)).toEqual(['skins-4.1', 'skins-4.2']);
  });
});
