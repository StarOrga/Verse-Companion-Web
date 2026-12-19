/**
 * Launch countdowns — which of the two "starts on its own" banners a launch the
 * operator opened shows, and the clock behind it.
 *
 *   1. A new UPLOADER version is staged → it installs itself after
 *      {@link UPDATE_COUNTDOWN_S} ("Jetzt installieren" / "Abbrechen"). The app
 *      quits, the installer runs and starts the new version, which finds itself
 *      current and goes on to step 2.
 *   2. A new GAME PATCH the server lacks → the upload starts after
 *      {@link AUTO_RUN_COUNTDOWN_S} ("Jetzt hochladen" / "Abbrechen").
 *
 * The update always goes first: uploading with an outdated uploader would spend
 * hours on a build the next version might extract differently, and the restart
 * would cut the run short anyway. So while an update is being looked for or
 * downloaded, a found patch waits (`hold`); a staged update replaces a running
 * patch countdown. "Abbrechen" on the update banner keeps the old version for
 * this app start (it still installs on quit) and lets the patch countdown run.
 *
 * Kept free of DOM and Electron so the whole sequence runs under fake timers;
 * the renderer only paints (`renderer/countdown-banner.ts`).
 */

import { AUTO_RUN_COUNTDOWN_S } from './auto-run.js';

/** How long a staged uploader update waits before it installs itself. Same pace as the upload. */
export const UPDATE_COUNTDOWN_S = AUTO_RUN_COUNTDOWN_S;

/** A found patch waits at most this long for an update check that never answers. */
export const GATE_CHECK_TIMEOUT_MS = 30_000;
/** ... and at most this long for an update download that never finishes. */
export const GATE_DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/** Tick of the visible clock. */
const TICK_MS = 250;

/**
 * What the uploader's own update means for the launch countdowns:
 * - `checking`: the feed has not answered yet;
 * - `downloading`: a newer version was found and is being fetched;
 * - `staged`: a newer version is downloaded and can install;
 * - `installing`: an install request runs (preparing / waiting / closing);
 * - `none`: nothing to install (current, portable hint, check failed).
 */
export type UpdateGate = 'checking' | 'downloading' | 'staged' | 'installing' | 'none';

/** The update events the main process broadcasts, as far as the gate cares. */
export function updateGateOf(ev: { type: string; state?: string }): UpdateGate {
  switch (ev.type) {
    case 'checking':
      return 'checking';
    case 'available':
    case 'progress':
      return 'downloading';
    case 'downloaded':
      return 'staged';
    case 'install-state':
      // A failed start leaves the installer staged; the button is back.
      return ev.state === 'failed' ? 'staged' : 'installing';
    default:
      return 'none';
  }
}

export type CountdownKind = 'update' | 'patch';
export type CountdownSlot = CountdownKind | 'hold' | 'none';

export interface SlotInputs {
  gate: UpdateGate;
  /** The gate stayed in checking/downloading past its timeout. */
  gateStale: boolean;
  /** The update countdown ran, was cancelled or fired during this app start. */
  updateDone: boolean;
  /** A found game patch waits for its countdown. */
  patchPending: boolean;
  /** The patch countdown was cancelled, fired, or the operator took over. */
  patchDone: boolean;
  /** The operator left the Install step or started work. */
  operatorBusy: boolean;
  /** The countdown on screen right now. */
  active: CountdownKind | null;
}

/** Which countdown runs now — the one decision of this module. */
export function countdownSlot(i: SlotInputs): CountdownSlot {
  if (i.operatorBusy) return 'none';
  // An install request is underway: its own notice speaks, nothing may start.
  if (i.gate === 'installing') return 'none';
  if (i.gate === 'staged' && !i.updateDone) return 'update';
  const patch = i.patchPending && !i.patchDone;
  if (!patch) return 'none';
  if (!i.gateStale && !i.updateDone) {
    // The startup check, or a found update still downloading: the patch waits.
    // A routine re-check (every 30 min, on navigation) never interrupts a patch
    // countdown that is already running — only a found update does.
    if (i.gate === 'downloading') return 'hold';
    if (i.gate === 'checking' && i.active !== 'patch') return 'hold';
  }
  return 'patch';
}

export interface LaunchCountdownDeps<P> {
  /** The operator left the Install step or started work. */
  isBusy(): boolean;
  /** An open dialog freezes the clock (the countdown never fires behind a modal). */
  isFrozen?(): boolean;
  /** Show the banner for `kind`, or hide it (`null`). */
  show(kind: CountdownKind | null): void;
  /** Repaint the clock: seconds left and the share of the line still to drain (1 → 0). */
  tick(secondsLeft: number, fraction: number): void;
  /** The update countdown ran out or "Jetzt installieren" was pressed. */
  installUpdate(): void;
  /** The patch countdown ran out or "Jetzt hochladen" was pressed. */
  startPatch(patch: P): void;
}

/**
 * The stateful half: holds the gate, the pending patch and the clock, and calls
 * back into the renderer. One instance per app start.
 */
export class LaunchCountdown<P> {
  private gate: UpdateGate = 'checking';
  private gateSince = Date.now();
  private patch: P | null = null;
  private patchDone = false;
  private updateDone = false;
  private active: { kind: CountdownKind; endsAt: number; total: number } | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private lastTick = 0;

  constructor(private readonly deps: LaunchCountdownDeps<P>) {}

  /** The countdown on screen, if any. */
  get kind(): CountdownKind | null {
    return this.active?.kind ?? null;
  }

  /** True once the patch offer is used up for this app start (cancelled, fired, taken over). */
  get patchSettled(): boolean {
    return this.patchDone;
  }

  /** Seconds left on the running countdown (0 when none). */
  get secondsLeft(): number {
    return this.active ? Math.max(0, (this.active.endsAt - Date.now()) / 1000) : 0;
  }

  /** Feed every update event through here. */
  setUpdateGate(gate: UpdateGate): void {
    if (gate !== this.gate) {
      this.gate = gate;
      this.gateSince = Date.now();
    }
    this.sync();
  }

  /** A game patch was found that the server lacks: count down to its upload. */
  offerPatch(patch: P): void {
    if (this.patchDone) return;
    this.patch = patch;
    this.sync();
  }

  /** "Jetzt installieren" / "Jetzt hochladen". */
  now(): void {
    this.fire('start');
  }

  /** "Abbrechen" — that countdown does not come back during this app start. */
  cancel(): void {
    this.fire('cancel');
  }

  /** Stop everything (tests, teardown). */
  dispose(): void {
    this.stopClock();
    this.clearHold();
  }

  private gateStale(): boolean {
    const age = Date.now() - this.gateSince;
    if (this.gate === 'checking') return age >= GATE_CHECK_TIMEOUT_MS;
    if (this.gate === 'downloading') return age >= GATE_DOWNLOAD_TIMEOUT_MS;
    return false;
  }

  private sync(): void {
    const busy = this.deps.isBusy();
    if (busy) {
      // The operator took over: neither offer may come back behind their work.
      if (this.patch) this.patchDone = true;
      if (this.gate === 'staged') this.updateDone = true;
    }
    const slot = countdownSlot({
      gate: this.gate,
      gateStale: this.gateStale(),
      updateDone: this.updateDone,
      patchPending: this.patch !== null,
      patchDone: this.patchDone,
      operatorBusy: busy,
      active: this.kind,
    });
    this.clearHold();
    if (slot === 'hold') this.armHold();
    const want: CountdownKind | null = slot === 'update' || slot === 'patch' ? slot : null;
    if (want === this.kind) return;
    this.stopClock();
    if (want) this.startClock(want);
    else this.deps.show(null);
  }

  /** Re-decide once the gate would turn stale, so a hung check never blocks the upload. */
  private armHold(): void {
    const limit = this.gate === 'checking' ? GATE_CHECK_TIMEOUT_MS : GATE_DOWNLOAD_TIMEOUT_MS;
    const wait = Math.max(0, this.gateSince + limit - Date.now());
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      this.sync();
    }, wait);
  }

  private clearHold(): void {
    if (this.holdTimer !== null) clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  private startClock(kind: CountdownKind): void {
    const total = kind === 'update' ? UPDATE_COUNTDOWN_S : AUTO_RUN_COUNTDOWN_S;
    this.active = { kind, endsAt: Date.now() + total * 1000, total };
    this.lastTick = Date.now();
    this.deps.show(kind);
    this.deps.tick(total, 1);
    this.timer = setInterval(() => this.onTick(), TICK_MS);
  }

  private stopClock(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.active = null;
  }

  private onTick(): void {
    const a = this.active;
    if (!a) return;
    if (this.deps.isBusy()) {
      this.sync();
      return;
    }
    const now = Date.now();
    if (this.deps.isFrozen?.()) a.endsAt += now - this.lastTick;
    this.lastTick = now;
    if (now >= a.endsAt) {
      this.fire('start');
      return;
    }
    const left = (a.endsAt - now) / 1000;
    this.deps.tick(left, left / a.total);
  }

  private fire(what: 'start' | 'cancel'): void {
    const a = this.active;
    if (!a) return;
    this.stopClock();
    if (a.kind === 'update') {
      this.updateDone = true;
      if (what === 'start' && !this.deps.isBusy()) {
        this.deps.show(null);
        this.deps.installUpdate();
        return;
      }
      // Kept the old version: the patch countdown (if any) takes over.
      this.sync();
      return;
    }
    this.patchDone = true;
    const patch = this.patch;
    this.deps.show(null);
    if (what === 'start' && patch !== null && !this.deps.isBusy()) this.deps.startPatch(patch);
  }
}
