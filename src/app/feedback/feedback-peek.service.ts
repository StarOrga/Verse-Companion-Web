import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { FeedbackSpotService } from './feedback-spot.service';

/**
 * A bare Shift must be held this long, alone, before the panel dissolves. Longer than the
 * 150 ms the Alt gesture had (#496): Shift is a typing key, and a capital letter holds it
 * for a moment before the letter arrives — that must not flash the panel.
 */
export const PEEK_DELAY_MS = 400;

/**
 * Hold-to-dissolve (feedback #313): while the admin panel is open with a
 * composer and the admin HOLDS Shift, the panel fades out and lets pointer
 * events through, so the page behind can be hovered and Shift+clicked as a
 * reference. Released key, click, blur or any other key brings it back.
 *
 * Only Shift, the capture gesture's key (admin feedback #496; it was Alt until
 * then, and Ctrl before #482): holding Ctrl or Alt leaves the panel alone —
 * Ctrl+V, Ctrl+click on a link, AltGr stay what they are. Pressing Ctrl, Alt
 * or ⌘ while Shift is held counts as any other key (a chorded click does not
 * capture either).
 *
 * Typing must not flash the panel (a capital letter, Shift+Tab, Shift+Enter):
 * the dissolve starts only after the bare Shift has been down for
 * `PEEK_DELAY_MS`, and any other keydown cancels it. The panel stays mounted (focus and draft
 * are untouched); only opacity and pointer-events change.
 *
 * Only from outside (admin feedback #327): with the pointer over the
 * launcher, Shift does nothing — the admin is working in the panel, not
 * looking past it. The last pointer position decides; before any pointer has
 * moved (keyboard-only use) focus inside the launcher keeps it in place.
 */
/** Keys whose release may end the dissolve. */
const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta']);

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
    // Any other key — a letter, AltGr, Ctrl or Alt alone or on top of Shift — is
    // not the gesture: restore and do not re-dissolve until a fresh Shift press.
    if (e.key !== 'Shift' || e.ctrlKey || e.altKey || e.metaKey) {
      this.suppressed = true;
      this.end();
      return;
    }
    // A held modifier keeps firing keydown (repeat): only a fresh press may arm
    // the dissolve, and a repeat must not end it either.
    if (e.repeat) return;
    // A fresh press of Shift is a new intent.
    this.suppressed = false;
    this.arm();
  }

  onKeyUp(e: KeyboardEvent): void {
    if (!MODIFIER_KEYS.has(e.key)) return;
    // The flags on a keyup describe what is still held after this release.
    // Shift still held (Ctrl, Alt or AltGr let go): that chord already ended the
    // dissolve, and only a fresh Shift press brings it back.
    if (e.shiftKey) return;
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
