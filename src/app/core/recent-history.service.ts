import { EnvironmentInjector, Injectable, effect, inject, runInInjectionContext, signal, untracked } from '@angular/core';
import { accountScope } from './account-scope';

/**
 * What the reader searched for and opened, on this device. It belongs to the account that did it, so it goes with a
 * sign-out or a switch to another account. Not here on purpose: saved loadouts and the news read list, which stay.
 */
export const RECENT_HISTORY_KEYS = [
  'sc.codex.recentSearches',
  'sc.codex.recentShips',
  'sc.search.recentOpened',
  'sc.search.recentRows',
] as const;

/** Forgets the recent searches and recently opened pages when the account is left. */
@Injectable({ providedIn: 'root' })
export class RecentHistoryService {
  private readonly injector = inject(EnvironmentInjector);
  private readonly _cleared = signal(0);
  /** Counts the clears; whoever holds a list in memory empties it then (see {@link onRecentHistoryCleared}). */
  readonly cleared = this._cleared.asReadonly();
  private started = false;

  /** Called once from AppComponent. */
  init(): void {
    if (this.started) return;
    this.started = true;
    runInInjectionContext(this.injector, () => accountScope(() => this.clear()));
  }

  clear(): void {
    for (const key of RECENT_HISTORY_KEYS) {
      try {
        localStorage.removeItem(key);
      } catch {
        /* blocked storage: nothing was kept there */
      }
    }
    this._cleared.update((n) => n + 1);
  }
}

/** Runs `reset` after each clear. Call in an injection context; it ends with the caller. */
export function onRecentHistoryCleared(reset: () => void): void {
  const history = inject(RecentHistoryService);
  let seen = history.cleared();
  effect(() => {
    const now = history.cleared();
    if (now === seen) return;
    seen = now;
    untracked(reset);
  });
}
