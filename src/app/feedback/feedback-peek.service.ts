import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { FeedbackSpotService } from './feedback-spot.service';

/** A bare Alt must be held this long, alone, before the panel dissolves. */
export const PEEK_DELAY_MS = 150;

/**
 * Hold-to-dissolve (feedback #313): while the admin panel is open with a
 * composer and the admin HOLDS Alt (Option on a Mac), the panel fades out and
 * lets pointer events through, so the page behind can be hovered and
 * Alt+clicked as a reference. Released key, click, blur or any other key
 * brings it back.
 *
 * Only Alt (admin feedback #482): Ctrl+click is no longer the capture gesture,
 * so holding Ctrl leaves the panel alone — Ctrl+V, Ctrl+A and Ctrl+click on a
 * link stay what they are. Pressing Ctrl while Alt is held counts as any other
 * key (Ctrl+Alt is AltGr on a German keyboard, and a Ctrl+Alt click does not
 * capture either).
 *
 * Typing shortcuts must not flash the panel (Alt+Tab, AltGr+Q = "@"): the
 * dissolve starts only after the bare Alt has been down for `PEEK_DELAY_MS`,
 * and any other keydown cancels it. The panel stays mounted (focus and draft
 * are untouched); only opacity and pointer-events change.
 *
 * Only from outside (admin feedback #327): with the pointer over the
 * launcher, Alt does nothing — the admin is working in the panel, not
 * looking past it. The last pointer position decides; before any pointer has
 * moved (keyboard-only use) focus inside the launcher keeps it in place.
 */
@Injectable({ providedIn: 'root' })
export class FeedbackPeekService {
  private readonly spots = inject(FeedbackSpotService);
  private readonly zone = inject(NgZone);
  private readonly _peeking = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Set by a typing chord, AltGr or the pick click: a remaining held modifier must not re-dissolve. */
  private suppressed = false;
  /** Last known pointer position (viewport px), or null before the first pointer event. */
  private pointer: { x: number; y: number } | null = null;

  /** Only an open admin panel with a composer mounted has anything to dissolve for. */
  private readonly armed = computed(() => this.spots.owner() === 'admin' && this.spots.composerCount() > 0);

  /** The panel is dissolved right now. */
  readonly peeking = computed(() => this._peeking() && this.armed());

  /** Attach the document listeners. Returns the detach function. */
  listen(): () => void {
    if (typeof document === 'undefined') return () => undefined;
    const down = (e: KeyboardEvent) => this.onKeyDown(e);
    const up = (e: KeyboardEvent) => this.onKeyUp(e);
    const pick = () => this.pick();
    const move = (e: PointerEvent) => {
      this.pointer = { x: e.clientX, y: e.clientY };
    };
    const end = () => this.reset();
    const hidden = () => {
      if (document.visibilityState === 'hidden') this.reset();
    };
    document.addEventListener('keydown', down, true);
    document.addEventListener('keyup', up, true);
    // The click that picks the element ends the dissolve (the capture
    // handler runs on the same event).
    document.addEventListener('click', pick, true);
    // Only a position is kept: outside the zone, or every pointer move ran a whole-app change detection.
    this.zone.runOutsideAngular(() => {
      document.addEventListener('pointermove', move, { capture: true, passive: true });
      document.addEventListener('pointerdown', move, { capture: true, passive: true });
    });
    window.addEventListener('blur', end);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      document.removeEventListener('keydown', down, true);
      document.removeEventListener('keyup', up, true);
      document.removeEventListener('click', pick, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerdown', move, true);
      window.removeEventListener('blur', end);
      document.removeEventListener('visibilitychange', hidden);
      this.reset();
      this.pointer = null;
    };
  }

  /** Record a pointer position (the document listener's job; public for specs). */
  notePointer(x: number, y: number): void {
    this.pointer = { x, y };
  }

  /**
   * The admin is working inside the launcher: the pointer is over it, or —
   * with no pointer seen yet — keyboard focus is in it.
   */
  private insideLauncher(): boolean {
    const roots = this.spots.occluders();
    const at = this.pointer;
    if (at) {
      return roots.some((el) => {
        const r = el.getBoundingClientRect();
        return at.x >= r.left && at.x <= r.right && at.y >= r.top && at.y <= r.bottom;
      });
    }
    const focused = typeof document === 'undefined' ? null : document.activeElement;
    return !!focused && roots.some((el) => el.contains(focused));
  }

  onKeyDown(e: KeyboardEvent): void {
    // AltGr (Windows reports it as Ctrl+Alt, the key itself is "AltGraph") is
    // a typing key: restore and do not re-dissolve from it until a fresh press.
    // Ctrl (alone or on top of Alt) is not the gesture: it ends the dissolve too.
    if (e.key !== 'Alt' || e.ctrlKey || e.shiftKey || e.metaKey) {
      this.suppressed = true;
      this.end();
      return;
    }
    // A held modifier keeps firing keydown (repeat): only a fresh press may arm
    // the dissolve, and a repeat must not end it either.
    if (e.repeat) return;
    // A fresh press of Alt is a new intent.
    this.suppressed = false;
    this.arm();
  }

  onKeyUp(e: KeyboardEvent): void {
    if (e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'AltGraph') return;
    // The flags on a keyup describe what is still held after this release.
    // Alt still held (Ctrl or AltGr let go): that chord already ended the
    // dissolve, and only a fresh Alt press brings it back.
    if (e.altKey) return;
    this.suppressed = false;
    this.end();
  }

  /** The click that picks: restore, and stay restored until a fresh press. */
  private pick(): void {
    this.suppressed = true;
    this.end();
  }

  private reset(): void {
    this.suppressed = false;
    this.end();
  }

  private arm(): void {
    if (!this.armed() || this._peeking() || this.timer !== undefined) return;
    if (this.insideLauncher()) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      if (this.armed() && !this.insideLauncher()) this._peeking.set(true);
    }, PEEK_DELAY_MS);
  }

  /** Bring the panel back and forget a pending dissolve. */
  end(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this._peeking()) this._peeking.set(false);
  }
}
