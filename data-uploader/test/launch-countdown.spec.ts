import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  LaunchCountdown,
  countdownSlot,
  updateGateOf,
  UPDATE_COUNTDOWN_S,
  GATE_CHECK_TIMEOUT_MS,
  GATE_DOWNLOAD_TIMEOUT_MS,
  type CountdownKind,
  type SlotInputs,
} from '../src/lib/launch-countdown.js';
import { AUTO_RUN_COUNTDOWN_S } from '../src/lib/auto-run.js';

describe('updateGateOf', () => {
  it('maps every update event', () => {
    expect(updateGateOf({ type: 'checking' })).toBe('checking');
    expect(updateGateOf({ type: 'available' })).toBe('downloading');
    expect(updateGateOf({ type: 'progress' })).toBe('downloading');
    expect(updateGateOf({ type: 'downloaded' })).toBe('staged');
    expect(updateGateOf({ type: 'install-state', state: 'preparing' })).toBe('installing');
    expect(updateGateOf({ type: 'install-state', state: 'waiting' })).toBe('installing');
    expect(updateGateOf({ type: 'install-state', state: 'closing' })).toBe('installing');
    expect(updateGateOf({ type: 'install-state', state: 'failed' })).toBe('staged');
    expect(updateGateOf({ type: 'not-available' })).toBe('none');
    expect(updateGateOf({ type: 'manual' })).toBe('none');
    expect(updateGateOf({ type: 'error' })).toBe('none');
  });
});

describe('countdownSlot', () => {
  const base: SlotInputs = {
    gate: 'none',
    gateStale: false,
    updateDone: false,
    patchPending: false,
    patchDone: false,
    operatorBusy: false,
    active: null,
  };

  it('a staged update wins over a found patch', () => {
    expect(countdownSlot({ ...base, gate: 'staged', patchPending: true })).toBe('update');
    expect(countdownSlot({ ...base, gate: 'staged' })).toBe('update');
  });

  it('a found patch waits while the update is looked for or downloading', () => {
    expect(countdownSlot({ ...base, gate: 'checking', patchPending: true })).toBe('hold');
    expect(countdownSlot({ ...base, gate: 'downloading', patchPending: true })).toBe('hold');
    expect(countdownSlot({ ...base, gate: 'downloading', patchPending: true, active: 'patch' })).toBe('hold');
  });

  it('a routine re-check does not interrupt a running patch countdown', () => {
    expect(countdownSlot({ ...base, gate: 'checking', patchPending: true, active: 'patch' })).toBe('patch');
  });

  it('a stale gate or a declined update lets the patch run', () => {
    expect(countdownSlot({ ...base, gate: 'checking', gateStale: true, patchPending: true })).toBe('patch');
    expect(countdownSlot({ ...base, gate: 'staged', updateDone: true, patchPending: true })).toBe('patch');
    expect(countdownSlot({ ...base, gate: 'downloading', updateDone: true, patchPending: true })).toBe('patch');
  });

  it('nothing runs while installing, while the operator works, or with nothing to do', () => {
    expect(countdownSlot({ ...base, gate: 'installing', patchPending: true })).toBe('none');
    expect(countdownSlot({ ...base, gate: 'staged', patchPending: true, operatorBusy: true })).toBe('none');
    expect(countdownSlot({ ...base, patchPending: true, patchDone: true })).toBe('none');
    expect(countdownSlot(base)).toBe('none');
  });
});

describe('LaunchCountdown (fake timers)', () => {
  type Patch = { channel: string };
  let busy: boolean;
  let frozen: boolean;
  let shown: (CountdownKind | null)[];
  let installs: number;
  let started: Patch[];
  let lastTick: { left: number; fraction: number } | null;
  let lc: LaunchCountdown<Patch>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    busy = false;
    frozen = false;
    shown = [];
    installs = 0;
    started = [];
    lastTick = null;
    lc = new LaunchCountdown<Patch>({
      isBusy: () => busy,
      isFrozen: () => frozen,
      show: (k) => shown.push(k),
      tick: (left, fraction) => (lastTick = { left, fraction }),
      installUpdate: () => installs++,
      startPatch: (p) => started.push(p),
    });
  });

  afterEach(() => {
    lc.dispose();
    vi.useRealTimers();
  });

  const LIVE: Patch = { channel: 'LIVE' };

  it('full sequence: patch waits for the check, update installs after its countdown', () => {
    // Launch: the start-up check has not answered, the patch decision is in.
    lc.offerPatch(LIVE);
    expect(lc.kind).toBeNull();
    // Feed finds a newer uploader and downloads it — the patch still waits.
    lc.setUpdateGate('downloading');
    vi.advanceTimersByTime(20_000);
    expect(lc.kind).toBeNull();
    // Downloaded: the update countdown starts, the upload does not.
    lc.setUpdateGate('staged');
    expect(lc.kind).toBe('update');
    expect(shown).toEqual(['update']);
    vi.advanceTimersByTime(UPDATE_COUNTDOWN_S * 1000 - 1000);
    expect(installs).toBe(0);
    expect(lastTick!.left).toBeGreaterThan(0);
    vi.advanceTimersByTime(1500);
    expect(installs).toBe(1);
    expect(started).toEqual([]);
    expect(lc.kind).toBeNull();
    // The install request runs: nothing else may start.
    lc.setUpdateGate('installing');
    vi.advanceTimersByTime(AUTO_RUN_COUNTDOWN_S * 1000 * 2);
    expect(started).toEqual([]);
    expect(lc.kind).toBeNull();
  });

  it('the new version finds itself current and counts down to the upload', () => {
    // Fresh start of the updated app: checking, then "current".
    lc.offerPatch(LIVE);
    expect(lc.kind).toBeNull();
    lc.setUpdateGate('none');
    expect(lc.kind).toBe('patch');
    vi.advanceTimersByTime(AUTO_RUN_COUNTDOWN_S * 1000 + 300);
    expect(started).toEqual([LIVE]);
    expect(installs).toBe(0);
    expect(shown).toEqual(['patch', null]);
  });

  it('declining the update keeps the old version and starts the patch countdown', () => {
    lc.offerPatch(LIVE);
    lc.setUpdateGate('staged');
    vi.advanceTimersByTime(30_000);
    lc.cancel();
    expect(installs).toBe(0);
    expect(lc.kind).toBe('patch');
    // The patch countdown starts fresh, with its full length.
    expect(lc.secondsLeft).toBeCloseTo(AUTO_RUN_COUNTDOWN_S, 0);
    // A later re-broadcast of the staged update does not bring its countdown back.
    lc.setUpdateGate('checking');
    lc.setUpdateGate('staged');
    expect(lc.kind).toBe('patch');
    vi.advanceTimersByTime(AUTO_RUN_COUNTDOWN_S * 1000 + 300);
    expect(started).toEqual([LIVE]);
    expect(installs).toBe(0);
  });

  it('a staged update interrupts a running patch countdown', () => {
    lc.setUpdateGate('none');
    lc.offerPatch(LIVE);
    expect(lc.kind).toBe('patch');
    vi.advanceTimersByTime(10_000);
    lc.setUpdateGate('checking'); // routine re-check: keeps running
    expect(lc.kind).toBe('patch');
    lc.setUpdateGate('downloading'); // found one: the upload waits
    expect(lc.kind).toBeNull();
    lc.setUpdateGate('staged');
    expect(lc.kind).toBe('update');
    vi.advanceTimersByTime(UPDATE_COUNTDOWN_S * 1000 + 300);
    expect(installs).toBe(1);
    expect(started).toEqual([]);
  });

  it('"Jetzt installieren" installs at once', () => {
    lc.setUpdateGate('staged');
    expect(lc.kind).toBe('update');
    lc.now();
    expect(installs).toBe(1);
    expect(lc.kind).toBeNull();
  });

  it('an update without any patch still installs on its own', () => {
    lc.setUpdateGate('staged');
    vi.advanceTimersByTime(UPDATE_COUNTDOWN_S * 1000 + 300);
    expect(installs).toBe(1);
  });

  it('a failed install start lets the patch countdown run, the update countdown does not return', () => {
    lc.offerPatch(LIVE);
    lc.setUpdateGate('staged');
    lc.now();
    lc.setUpdateGate('installing');
    expect(lc.kind).toBeNull();
    lc.setUpdateGate('staged'); // install-state failed
    expect(lc.kind).toBe('patch');
  });

  it('a hung update check never blocks the upload for long', () => {
    lc.offerPatch(LIVE);
    expect(lc.kind).toBeNull();
    vi.advanceTimersByTime(GATE_CHECK_TIMEOUT_MS + 10);
    expect(lc.kind).toBe('patch');
  });

  it('a hung download never blocks the upload forever', () => {
    lc.offerPatch(LIVE);
    lc.setUpdateGate('downloading');
    vi.advanceTimersByTime(GATE_DOWNLOAD_TIMEOUT_MS - 1000);
    expect(lc.kind).toBeNull();
    vi.advanceTimersByTime(2000);
    expect(lc.kind).toBe('patch');
  });

  it('cancelling the patch countdown holds for the app start', () => {
    lc.setUpdateGate('none');
    lc.offerPatch(LIVE);
    lc.cancel();
    expect(lc.patchSettled).toBe(true);
    lc.offerPatch(LIVE);
    vi.advanceTimersByTime(AUTO_RUN_COUNTDOWN_S * 1000 * 2);
    expect(started).toEqual([]);
    expect(lc.kind).toBeNull();
  });

  it('the operator taking over stops the countdown and neither offer comes back', () => {
    lc.offerPatch(LIVE);
    lc.setUpdateGate('staged');
    expect(lc.kind).toBe('update');
    busy = true;
    vi.advanceTimersByTime(300);
    expect(lc.kind).toBeNull();
    busy = false;
    lc.setUpdateGate('staged');
    vi.advanceTimersByTime(AUTO_RUN_COUNTDOWN_S * 1000 * 2);
    expect(installs).toBe(0);
    expect(started).toEqual([]);
    expect(lc.patchSettled).toBe(true);
  });

  it('an open dialog freezes the clock', () => {
    lc.setUpdateGate('staged');
    frozen = true;
    vi.advanceTimersByTime(UPDATE_COUNTDOWN_S * 1000 * 2);
    expect(installs).toBe(0);
    frozen = false;
    vi.advanceTimersByTime(UPDATE_COUNTDOWN_S * 1000 + 300);
    expect(installs).toBe(1);
  });

  it('the line drains from 1 towards 0', () => {
    lc.setUpdateGate('staged');
    expect(lastTick).toEqual({ left: UPDATE_COUNTDOWN_S, fraction: 1 });
    vi.advanceTimersByTime((UPDATE_COUNTDOWN_S * 1000) / 2);
    expect(lastTick!.fraction).toBeCloseTo(0.5, 2);
  });
});
