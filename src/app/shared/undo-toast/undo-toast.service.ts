import { DOCUMENT, DestroyRef, Injectable, inject, signal } from '@angular/core';

/** How long an undoable action waits before it is committed (paused while the toast is hovered or focused). */
export const UNDO_TOAST_MS = 6000;

/** One undoable action: nothing is written until `commit` runs. */
export interface UndoOffer {
  /** i18n key of the toast line. */
  messageKey: string;
  messageParams?: Record<string, unknown>;
  /** The real write — runs once the window closes (timeout, a newer offer, or the page being left). */
  commit: () => void | Promise<void>;
  /** Reverts the optimistic client state. Nothing reached the backend yet. */
  onUndo: () => void;
  /** Optional second line under the message (i18n key + params); a toast without it stays one line. */
  detailKey?: string;
  detailParams?: Record<string, unknown>;
  /** Optional rail icon instead of the undo arrow: `wish` is the shooting star, falling in once. */
  icon?: 'wish';
  /**
   * The offer comes from inside a CDK overlay. Overlays are popovers in the browser's top layer, which
   * covers the shell's toast whatever its z-index: the overlay hosts `<sc-undo-toast [inOverlay]="true" />`
   * and that one shows the offer instead of the shell's.
   */
  inOverlay?: boolean;
}

/**
 * The toast of a wish that was answered ("wie Geschenke auspacken", concept wunschliste-gefuehl): the service result
 * `itemPath.done.ownWish` / `ownWishLeft` keeps its key, and the toast adds the second line and the falling star.
 * Applied in `offer()`, so every caller that shows a path result gets it without knowing about it.
 */
const WISH_FULFILLED_DETAIL: Readonly<Record<string, string>> = {
  'itemPath.done.ownWish': 'itemPath.done.ownWishDetail',
  'itemPath.done.ownWishLeft': 'itemPath.done.ownWishLeftDetail',
};

interface Pending extends UndoOffer {
  id: number;
}

/**
 * Deferred commit with an undo window ("undo send"): an action is shown as
 * done at once, but its write only runs when the toast's window closes. Undo
 * inside the window cancels it, so nothing has to be taken back on the server
 * and a one-try action (the constellation guess) cannot leak its answer.
 * One offer at a time — a newer one commits the pending one first. Leaving
 * the page (pagehide, or the tab turning hidden) commits a pending offer on a best-effort basis; if that
 * request does not make it out, nothing was written and the action is simply
 * still open on the next visit.
 */
@Injectable({ providedIn: 'root' })
export class UndoToastService {
  readonly current = signal<Pending | null>(null);
  readonly held = signal(false);
  private hovered = false;
  private focused = false;
  readonly duration = UNDO_TOAST_MS;

  private seq = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private remaining = UNDO_TOAST_MS;
  private startedAt = 0;

  constructor() {
    const win = inject(DOCUMENT).defaultView;
    const onLeave = (): void => this.flush();
    // pagehide alone is late (and never fires for a backgrounded phone tab): the tab turning hidden commits too.
    const doc = inject(DOCUMENT);
    const onHidden = (): void => { if (doc.visibilityState === 'hidden') this.flush(); };
    win?.addEventListener('pagehide', onLeave);
    doc.addEventListener('visibilitychange', onHidden);
    inject(DestroyRef).onDestroy(() => {
      win?.removeEventListener('pagehide', onLeave);
      doc.removeEventListener('visibilitychange', onHidden);
    });
  }

  offer(o: UndoOffer): void {
    this.flush();
    const detailKey = o.detailKey ?? WISH_FULFILLED_DETAIL[o.messageKey];
    const fulfilled = o.messageKey in WISH_FULFILLED_DETAIL;
    this.current.set({
      ...o,
      ...(detailKey ? { detailKey, detailParams: o.detailParams ?? o.messageParams } : {}),
      ...(fulfilled && !o.icon ? { icon: 'wish' as const } : {}),
      id: ++this.seq,
    });
    this.remaining = UNDO_TOAST_MS;
    this.hovered = this.focused = false;
    this.held.set(false);
    this.arm();
  }

  undo(): void {
    const p = this.current();
    if (!p) return;
    this.clear();
    p.onUndo();
  }

  /** Commits the pending action now (window closed, newer offer, page left). */
  flush(): void {
    const p = this.current();
    if (!p) return;
    this.clear();
    void p.commit();
  }

  /** Hover and keyboard focus hold the window independently; it resumes once neither does. */
  hold(source: 'hover' | 'focus', on: boolean): void {
    if (!this.current()) return;
    if (source === 'hover') this.hovered = on;
    else this.focused = on;
    on = this.hovered || this.focused;
    if (on === this.held()) return;
    this.held.set(on);
    if (on) {
      this.remaining = Math.max(0, this.remaining - (Date.now() - this.startedAt));
      this.stop();
    } else {
      this.arm();
    }
  }

  private arm(): void {
    this.stop();
    this.startedAt = Date.now();
    this.timer = setTimeout(() => this.flush(), this.remaining);
  }

  private clear(): void {
    this.stop();
    this.hovered = this.focused = false;
    this.held.set(false);
    this.current.set(null);
  }

  private stop(): void {
    if (this.timer !== null) { clearTimeout(this.timer); this.timer = null; }
  }
}
