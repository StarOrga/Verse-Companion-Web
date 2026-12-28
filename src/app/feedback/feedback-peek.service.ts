import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { isFeedbackChord, isFeedbackKey } from '../core/feedback-press.util';
import { FeedbackSpotService } from './feedback-spot.service';

/**
 * Ctrl+Alt must be held this long before the panel dissolves, so a quick Ctrl+Alt+click does not
 * flash it. The chord types nothing, so the wait can be short (Shift needed 400 ms for capitals).
 */
export const PEEK_DELAY_MS = 150;

/**
 * Hold-to-dissolve (feedback #313): while the admin panel is open with a
 * composer and the admin HOLDS Ctrl+Alt, the panel fades out and lets pointer
 * events through, so the page behind can be hovered and Ctrl+Alt+clicked as a
 * reference. Either key released, click, blur or any other key brings it back.
 *
 * Only the capture gesture's chord (`isFeedbackChord`, admin feedback #540): one modifier
 * alone leaves the panel alone, and so does AltGr, which types @ and €. Any other key pressed
 * on top brings the panel back until the chord is pressed afresh. The panel stays mounted
 * (focus and draft are untouched); only opacity and pointer-events change.
 *
 * Only from outside (admin feedback #327): with the pointer over the
 * launcher, the chord does nothing — the admin is working in the panel, not
 * looking past it. The last pointer position decides; before any pointer has
 * moved (keyboard-only use) focus inside the launcher keeps it in place.
 */
@Injectable({ providedIn: 'root' })
export class FeedbackPeekService {
  private readonly spots = inject(FeedbackSpotService);
  private readonly zone = inject(NgZone);
  private readonly _peeking = signal(false);
  private timer: ReturnType<typeof setTimeout> | undefined;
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
    const pick = () => this.end();
    const move = (e: PointerEvent) => {
      this.pointer = { x: e.clientX, y: e.clientY };
    };
    const end = () => this.end();
    const hidden = () => {
      if (document.visibilityState === 'hidden') this.end();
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
      this.end();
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
    // Any other key is not the gesture: restore, until the chord is pressed afresh.
    if (!isFeedbackKey(e)) {
      this.end();
      return;
    }
    // A held key keeps firing keydown (repeat): only a fresh press may arm
    // the dissolve, and a repeat must not end it either.
    if (!e.repeat) this.arm();
  }

  onKeyUp(e: KeyboardEvent): void {
    // The flags of a keyup say what is still held after it.
    if (!isFeedbackChord(e)) this.end();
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
