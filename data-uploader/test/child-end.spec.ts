import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcess } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';

const spawned = vi.hoisted(() => ({ child: null as unknown }));

vi.mock('electron', () => ({ app: { getPath: () => '/tmp', getAppPath: () => '/tmp', isPackaged: false } }));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn: () => spawned.child,
}));

const { startExtraction } = await import('../src/main/python-bridge.js');
const { startSkinExport } = await import('../src/main/skin-bridge.js');
const { startSilhouetteBuild } = await import('../src/main/silhouette-bridge.js');
const { onChildEnd } = await import('../src/main/child-end.js');

function fakeChild() {
  const stdout = new PassThrough();
  return Object.assign(new EventEmitter(), { stdout, stderr: new PassThrough(), pid: 1, killed: false });
}

const BRIDGES = {
  extraction: () =>
    startExtraction(
      {
        p4kPath: 'Data.p4k', outDir: 'out', channel: 'LIVE', patchVersion: '4', buildNumber: '1', toolVersion: '1',
        scope: { hdIcons: true, renderPngs: true, componentTree: true },
      },
      () => {},
    ),
  'skin export': () => startSkinExport({ p4kPath: 'Data.p4k', outDir: 'out' }, () => {}),
  'silhouette build': () =>
    startSilhouetteBuild(
      {
        p4kPath: 'Data.p4k', outDir: 'out', manifestPath: import.meta.filename, converterPath: 'conv.exe', toolVersion: '1',
        build: { channel: 'LIVE', patchVersion: '4', buildNumber: '1' },
      },
      () => {},
    ),
};

afterEach(() => vi.useRealTimers());

describe('a sidecar whose result line is read after its exit', () => {
  it.each(Object.entries(BRIDGES))('%s still counts as finished', async (_name, start) => {
    const child = fakeChild();
    spawned.child = child;
    const { promise } = start();
    child.emit('exit', 0, null);
    child.stdout.end(`${JSON.stringify({ type: 'done', result: { ships: [], written: 1, skipped: 0, cached: 0 } })}\n`);
    await new Promise((r) => setTimeout(r, 20));
    child.emit('close', 0, null);
    expect(await promise).toMatchObject({ ok: true });
  });
});

describe('onChildEnd', () => {
  it('does not wait forever for a pipe a grandchild keeps open', () => {
    vi.useFakeTimers();
    const child = fakeChild();
    const done = vi.fn();
    onChildEnd(child as unknown as ChildProcess, done, 1000);
    child.emit('exit', 3, null);
    vi.advanceTimersByTime(999);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    child.emit('close', 3, null);
    expect(done.mock.calls).toEqual([[3, null]]);
  });
});
