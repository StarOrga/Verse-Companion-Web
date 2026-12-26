import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

const spawned = vi.hoisted(() => ({ child: null as unknown }));

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp', isPackaged: false } }));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: () => spawned.child,
}));

const { startSilhouetteBuild } = await import('../src/main/silhouette-bridge.js');

const outDir = mkdtempSync(join(tmpdir(), 'sc-sil-'));
const manifest = join(outDir, 'silhouettes', '_build_manifest.json');
const skipList = (skips: object[]) => writeFileSync(join(outDir, 'silhouettes', 'skips.json'), JSON.stringify({ skips }));

beforeEach(() => {
  mkdirSync(join(outDir, 'silhouettes'), { recursive: true });
  writeFileSync(manifest, '{}');
  skipList([]);
});
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

/** Run the bridge against a sidecar that exits cleanly with this result. */
async function finalFor(result: Record<string, unknown>) {
  const stdout = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdout, stderr: new PassThrough(), pid: 1, killed: false });
  spawned.child = child;
  const { promise } = startSilhouetteBuild(
    {
      p4kPath: 'Data.p4k', outDir, converterPath: 'conv.exe', toolVersion: '1',
      build: { channel: 'LIVE', patchVersion: '4', buildNumber: '1' },
    },
    () => {},
  );
  stdout.end(`${JSON.stringify({ type: 'done', result })}\n`);
  await new Promise((r) => setTimeout(r, 20));
  child.emit('exit', 0, null);
  child.emit('close', 0, null);
  return promise;
}

describe('startSilhouetteBuild', () => {
  it('fails a build whose converter produced nothing at all', async () => {
    const final = await finalFor({ written: 0, skipped: 900, cached: 0, skipReasons: { convert_failed: 880, no_mesh: 20 } });
    expect(final).toMatchObject({ ok: false, error: expect.stringContaining('880') });
  });

  it('names the meshes that failed, not the entities that have none', async () => {
    skipList([
      { className: 'BIG_Hull', reason: 'convert_failed', detail: 'time budget exceeded (1800s)' },
      { className: 'BAD_Block', reason: 'no_mesh', detail: 'unreadable: OSError: bad block' },
      { className: 'KNOWN_BAD', reason: 'convert_failed', detail: 'LOD0 known not to convert; no _lod1 sibling', final: true },
      { className: 'GONE', reason: 'no_mesh', detail: 'not in archive: x.cga' },
      { className: 'FLAT', reason: 'empty', detail: 'trace found no outline' },
    ]);
    const final = await finalFor({ written: 500, skipped: 5, cached: 0, skipReasons: { convert_failed: 2 } });
    expect(final.result?.failed).toEqual(['BIG_Hull', 'BAD_Block']);
  });

  it('fails when the extract has no silhouette manifest', async () => {
    rmSync(manifest);
    expect(await finalFor({ written: 0, skipped: 0, cached: 0 })).toMatchObject({ ok: false });
  });

  it('keeps the outlines of a build in which single meshes failed, and one with nothing to trace', async () => {
    const some = { written: 500, skipped: 12, cached: 400, skipReasons: { convert_failed: 12 } };
    expect(await finalFor(some)).toEqual({ ok: true, result: { ...some, failed: [] } });
    const none = { written: 0, skipped: 3, cached: 0, skipReasons: { no_mesh: 3 } };
    expect(await finalFor(none)).toEqual({ ok: true, result: { ...none, failed: [] } });
  });
});
