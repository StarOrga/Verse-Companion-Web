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

const { startSkinExport } = await import('../src/main/skin-bridge.js');

describe('startSkinExport', () => {
  it('hands on the ships the build lost', async () => {
    const stdout = new PassThrough();
    const child = Object.assign(new EventEmitter(), { stdout, stderr: new PassThrough(), pid: 1, killed: false });
    spawned.child = child;
    const { promise } = startSkinExport({ p4kPath: 'Data.p4k', outDir: 'out' }, () => {});
    const failed = [{ ship_id: 'DRAK_Cutlass', reason: 'worker died (exit 1)' }];
    stdout.end(`${JSON.stringify({ type: 'done', result: { ships: [], failed_ships: failed } })}\n`);
    await new Promise((r) => setTimeout(r, 20));
    child.emit('exit', 0, null);
    child.emit('close', 0, null);
    expect(await promise).toEqual({ ok: true, ships: [], failedShips: failed });
  });
});
