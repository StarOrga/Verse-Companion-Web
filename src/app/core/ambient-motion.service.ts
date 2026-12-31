import { DestroyRef, Injectable, Injector, NgZone, computed, effect, inject, signal, untracked } from '@angular/core';
import { MotionPrefsService } from './motion-prefs.service';

type MotionListener = (running: boolean) => void;

/**
 * Whether the background animations may run: planet, moons, stars, fireworks,
 * the hero's auto switch, the search hints.
 *
 * They run as long as the page can be seen at all, so also on a second monitor,
 * in a split screen or half behind another window (admin feedback #564). They
 * stand still once the browser reports the page as hidden (another tab,
 * minimised, screen locked) and, for a reader who chose it in the settings
 * (MotionPrefsService), also while another window has the focus.
 *
 * A window that is fully covered counts as hidden only where the browser says
 * so: Chromium and Firefox on Windows track that, with gaps (a transparent
 * window on top covers nothing; Firefox misses some cases). Where they do not
 * notice it, the animations run on behind the other window. There is no other
 * signal a page could read.
 *
 * The stylesheet reads the class `sc-motion-paused` on `<html>`, canvas loops
 * subscribe here. The focus counts as given until the window's first blur: a
 * page that loads behind another window runs until then.
 */
@Injectable({ providedIn: 'root' })
export class AmbientMotionService {
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly visible = signal(typeof document === 'undefined' || document.visibilityState !== 'hidden');
  private readonly focus = signal(true);
  /**
   * Whether this window has the focus. Not a reason to stop (that is {@link running}): only for what
   * measures this device, whose frames say little while another window, maybe a game, takes the GPU.
   */
  readonly focused = this.focus.asReadonly();
  /**
   * Resolved at the first blur, the first moment the choice matters: the scene and its specs
   * must not spin up the account (and a Supabase client) just because something moves.
   */
  private readonly prefs = signal<MotionPrefsService | null>(null);
  private readonly listeners = new Set<MotionListener>();
  /** What the class and the listeners were last told. */
  private told = true;

  readonly running = computed(() => this.visible() && (this.focused() || !this.prefs()?.pauseWhenInactive()));

  constructor() {
    if (typeof window === 'undefined') return;
    const onVisibility = (): void => {
      this.visible.set(document.visibilityState !== 'hidden');
      this.tell();
    };
    const onBlur = (): void => {
      // Focus moving into an embedded frame blurs the window too; the user is still here.
      if (document.activeElement instanceof HTMLIFrameElement) return;
      if (!this.prefs()) this.prefs.set(this.injector.get(MotionPrefsService));
      this.focus.set(false);
      this.tell();
    };
    const onFocus = (): void => {
      this.focus.set(true);
      this.tell();
    };
    this.zone.runOutsideAngular(() => {
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('blur', onBlur);
      window.addEventListener('focus', onFocus);
    });
    // The events above tell at once; this catches the setting changing (or arriving) in between.
    effect(() => {
      this.running();
      untracked(() => this.tell());
    });
    this.tell();
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      document.documentElement.classList.remove('sc-motion-paused');
    });
  }

  /** Calls `listener` on every change, outside the Angular zone. Returns the unsubscribe function. */
  onChange(listener: MotionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private tell(): void {
    const running = this.running();
    if (running === this.told) return;
    this.told = running;
    document.documentElement.classList.toggle('sc-motion-paused', !running);
    this.zone.runOutsideAngular(() => {
      for (const listener of this.listeners) listener(running);
    });
  }
}
