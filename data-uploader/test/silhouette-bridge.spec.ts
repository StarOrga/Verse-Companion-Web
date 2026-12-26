import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';

const spawned = vi.hoisted(() => ({ child: null as unknown }));

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp', isPackaged: false } }));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: () => spawned.child,
}));

const { startSilhouetteBuild } = await import('../src/main/silhouette-bridge.js');

/** Run the bridge against a sidecar that exits cleanly with this result. */
async function finalFor(result: Record<string, unknown>) {
  const stdout = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdout, stderr: new PassThrough(), pid: 1, killed: false });
  spawned.child = child;
  const { promise } = startSilhouetteBuild(
    {
      p4kPath: 'Data.p4k', outDir: 'out', converterPath: 'conv.exe', toolVersion: '1',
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

  it('accepts single meshes that do not convert, and a build with nothing to trace', async () => {
    const some = { written: 500, skipped: 12, cached: 400, skipReasons: { convert_failed: 12 } };
    expect(await finalFor(some)).toEqual({ ok: true, result: some });
    const none = { written: 0, skipped: 3, cached: 0, skipReasons: { no_mesh: 3 } };
    expect(await finalFor(none)).toEqual({ ok: true, result: none });
  });
});
