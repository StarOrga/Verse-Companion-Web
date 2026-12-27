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
  it('names the packages whose build raised, but no ship that has none', async () => {
    const stdout = new PassThrough();
    const child = Object.assign(new EventEmitter(), { stdout, stderr: new PassThrough(), pid: 1, killed: false });
    spawned.child = child;
    const { promise } = startSkinExport({ p4kPath: 'Data.p4k', outDir: 'out' }, () => {});
    const ships = [
      { ship_id: 'BROKEN_PKG', package: { error: 'KeyError', failed: true } },
      { ship_id: 'NO_ENTITY', package: { error: 'no DataCore entity' } },
      { ship_id: 'FINE', package: { ship_id: 'FINE' } },
    ];
    const failed_packages = [{ kind: 'armor', className: 'helmet_01', reason: 'ValueError' }];
    stdout.end(`${JSON.stringify({ type: 'done', result: { ships, failed_packages } })}\n`);
    await new Promise((r) => setTimeout(r, 20));
    child.emit('close', 0, null);
    expect((await promise).failedPackages).toEqual(['helmet_01', 'BROKEN_PKG']);
  });

  it('hands on the ships the build lost', async () => {
    const stdout = new PassThrough();
    const child = Object.assign(new EventEmitter(), { stdout, stderr: new PassThrough(), pid: 1, killed: false });
    spawned.child = child;
    const { promise } = startSkinExport({ p4kPath: 'Data.p4k', outDir: 'out' }, () => {});
    const failed = [{ ship_id: 'DRAK_Cutlass', reason: 'worker died (exit 1)' }];
    stdout.end(`${JSON.stringify({ type: 'done', result: { ships: [], failed_ships: failed, withheld_ships: [{ ship_id: 'IDRIS', reason: 'x' }], withheld_packages: [{ kind: 'item', className: 'gun', reason: 'x' }] } })}\n`);
    await new Promise((r) => setTimeout(r, 20));
    child.emit('exit', 0, null);
    child.emit('close', 0, null);
    expect(await promise).toEqual({ ok: true, ships: [], failedShips: failed, failedPackages: [], withheld: ['IDRIS', 'gun'] });
  });
});
