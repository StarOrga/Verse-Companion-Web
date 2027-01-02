import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';

const MINUTE_MS = 60_000;

/**
 * The time of day for everything that reads "3 hours ago", once for the whole app: one timer instead of one per
 * page, moved on every minute and when the tab comes back (a background tab's timers are throttled). The timer runs
 * outside the Angular zone: a standing interval inside it would keep the app from ever counting as stable, and the
 * service worker waits for that. Setting the signal still redraws who reads it.
 */
@Injectable({ providedIn: 'root' })
export class MinuteClockService {
  private readonly _now = signal(Date.now());
  readonly now = this._now.asReadonly();

  constructor() {
    const tick = () => this._now.set(Date.now());
    const timer = inject(NgZone).runOutsideAngular(() => setInterval(tick, MINUTE_MS));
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
