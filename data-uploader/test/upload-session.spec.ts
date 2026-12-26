import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const userData = vi.hoisted(() => ({ dir: '' }));
vi.mock('electron', () => ({ app: { getPath: () => userData.dir } }));
vi.mock('electron-log', () => ({ default: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../src/main/resources.js', () => ({ pacer: () => undefined }));

let job: typeof import('../src/main/upload-session.js');

beforeEach(async () => {
  vi.resetModules();
  userData.dir = mkdtempSync(join(tmpdir(), 'sc-session-'));
  job = await import('../src/main/upload-session.js');
  job.begin('/extract', { channel: 'LIVE', patchVersion: '4.0.0', buildNumber: '1' });
});

afterEach(() => rmSync(userData.dir, { recursive: true, force: true }));

describe('pause, then resume', () => {
  it('before the run reached a checkpoint: the run simply goes on', () => {
    // It used to get a fresh control, while the run kept the paused one, stopped
    // at its next checkpoint and was then finished as a success.
    const held = job.hooksForSkins().control!;
    job.pause();
    expect(job.resume().signal).toBe('running');
    expect(() => held.checkpoint()).not.toThrow();
  });

  it('a second pause still reaches that run', () => {
    const held = job.hooksForSkins().control!;
    job.pause();
    job.resume();
    job.pause();
    expect(() => held.checkpoint()).toThrow('paused at checkpoint');
  });

  it('after the run unwound: late workers of the old run stay stopped', () => {
    const held = job.hooksForSkins().control!;
    job.pause();
    expect(() => held.checkpoint()).toThrow('paused at checkpoint');
    expect(job.resume().signal).toBe('running');
    expect(() => held.checkpoint()).toThrow('paused at checkpoint');
    expect(() => job.control().checkpoint()).not.toThrow();
  });
});
