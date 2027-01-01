import { Injectable, NgZone, effect, inject, signal, untracked } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { claimRootAttr } from '../../../core/root-var';
import { FireworkDeskService } from './firework-desk.service';

/** On `<html>`: 'on' = only the fireworks show, 'back' = the page fades in again (_firework-view.scss). */
export const FIREWORK_VIEW_ATTR = 'data-sc-fireworks-only';
/** As long as the page's fade in (`--sc-t-slow`), and a little. */
const BACK_MS = 480;
/** Untouched for this long, the desk's button steps back too. */
const IDLE_MS = 4000;
const SIGNS_OF_LIFE = ['pointermove', 'pointerdown', 'keydown', 'focusin'] as const;

/**
 * "Show only the fireworks" (#576): the page steps aside, the scene and the firework desk stay. The
 * page is hidden, not destroyed, and keeps its place. The view ends with {@link end}, a navigation or
 * the show itself, and is not remembered: a reload shows the page.
 */
@Injectable({ providedIn: 'root' })
export class FireworkViewService {
  private readonly desk = inject(FireworkDeskService);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private readonly active = signal(false);
  private readonly still = signal(false);
  readonly on = this.active.asReadonly();
  /** Nobody has touched anything for a while. */
  readonly idle = this.still.asReadonly();
  private release: (() => void) | null = null;
  private backTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      if (!this.desk.live()) untracked(() => this.end());
    });
  }

  /** `onEscape` decides what Escape means: true = it was used up there. */
  start(onEscape: () => boolean): void {
    if (this.active() || !this.desk.live()) return;
    clearTimeout(this.backTimer);
    const top = scrollY;
    this.active.set(true);
    claimRootAttr(FIREWORK_VIEW_ATTR, this, 'on');
    // The whole sky: the show dims for a reader who has scrolled on.
    if (top) scrollTo({ top: 0, behavior: 'instant' });

    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    const wake = (): void => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => this.zone.run(() => this.still.set(true)), IDLE_MS);
      if (this.still()) this.zone.run(() => this.still.set(false));
    };
    // The hidden page still listens on the document (Ctrl+K, "/", the wheel from stage to stage):
    // only what the desk itself needs gets through. What the browser does by itself is untouched.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Tab') return;
      if (e.key === 'Escape') {
        if (!this.zone.run(onEscape)) return;
        e.preventDefault();
      }
      e.stopImmediatePropagation();
    };
    const onWheel = (e: Event): void => e.stopImmediatePropagation();
    this.zone.runOutsideAngular(() => {
      for (const type of SIGNS_OF_LIFE) addEventListener(type, wake, { capture: true, passive: true });
      addEventListener('keydown', onKey, true);
      addEventListener('wheel', onWheel, { capture: true, passive: true });
      wake();
    });
    const nav = this.router.events.subscribe((e) => {
      if (e instanceof NavigationStart && e.url !== this.router.url) this.end();
    });
    this.release = () => {
      clearTimeout(idleTimer);
      for (const type of SIGNS_OF_LIFE) removeEventListener(type, wake, true);
      removeEventListener('keydown', onKey, true);
      removeEventListener('wheel', onWheel, true);
      nav.unsubscribe();
      if (top) scrollTo({ top, behavior: 'instant' });
    };
  }

  end(): void {
    if (!this.active()) return;
    this.active.set(false);
    this.still.set(false);
    claimRootAttr(FIREWORK_VIEW_ATTR, this, 'back');
    this.release?.();
    this.release = null;
    this.zone.runOutsideAngular(() => {
      this.backTimer = setTimeout(() => claimRootAttr(FIREWORK_VIEW_ATTR, this, null), BACK_MS);
    });
  }
}
