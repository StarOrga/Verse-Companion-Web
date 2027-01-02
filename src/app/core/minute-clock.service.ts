import { DestroyRef, Injectable, inject, signal } from '@angular/core';

const MINUTE_MS = 60_000;

/**
 * The time of day for everything that reads "3 hours ago", once for the whole app: one timer instead of one per
 * page, moved on every minute and when the tab comes back (a background tab's timers are throttled).
 */
@Injectable({ providedIn: 'root' })
export class MinuteClockService {
  private readonly _now = signal(Date.now());
  readonly now = this._now.asReadonly();

  constructor() {
    const tick = () => this._now.set(Date.now());
    const timer = setInterval(tick, MINUTE_MS);
    const onVisible = () => {
      if (document.visibilityState === 'visible') tick();
    };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    });
  }
}
