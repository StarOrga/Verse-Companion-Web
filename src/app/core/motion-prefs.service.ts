import { Injectable, computed, inject } from '@angular/core';
import { AccountPrefsService } from './account-prefs.service';

/** `profiles.ui_prefs` key; `true` = the background animations also stop without the window's focus. */
export const PAUSE_WHEN_INACTIVE_KEY = 'motion.pauseWhenInactive';

/**
 * When the background animations stand still (admin feedback #564).
 *
 * Default: only while nobody can see the page. Opt-in: also while the reader
 * works in another window, which spares the PC next to the game. What the two
 * mean for the loops is AmbientMotionService's business.
 *
 * Stored in `profiles.ui_prefs` through `AccountPrefsService`, so it follows
 * the account across browsers; signed out the default applies.
 */
@Injectable({ providedIn: 'root' })
export class MotionPrefsService {
  private readonly account = inject(AccountPrefsService);

  readonly pauseWhenInactive = computed(() => this.account.value(PAUSE_WHEN_INACTIVE_KEY) === true);

  setPauseWhenInactive(on: boolean): void {
    // `null` removes the key: the default stays the absence of a value.
    this.account.set(PAUSE_WHEN_INACTIVE_KEY, on ? true : null);
  }
}
