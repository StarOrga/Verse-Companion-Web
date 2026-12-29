import { DestroyRef, Injectable, Injector, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { logWarn } from './log';
import { SupabaseClientProvider } from './supabase.client';

/** Pause before a failed read of the map is tried again; it doubles with each further failure, up to the cap. */
export const PREFS_RETRY_MS = 15_000;
export const PREFS_RETRY_MAX_MS = 10 * 60_000;

type PrefValue = string | number | boolean | null;

/**
 * Account-wide view preferences — `profiles.ui_prefs`, a small key → JSON map.
 *
 * For choices a user expects to follow them from browser to browser (the
 * Holodeck comparison group is the first). The caller keeps its own
 * localStorage copy as the instant, signed-out source; this service is the
 * account layer on top of it:
 *
 * - `prefs()` is `null` until the signed-in account's map has loaded (and
 *   while signed out), so a consumer can tell "account has no value" from
 *   "not known yet" and never overwrites a local choice with an empty map.
 *   A failed read therefore stays `null` and is tried again, and so does a
 *   choice made before the read: it is held apart until the map is there.
 * - `value(key)` is one preference including such an early choice, for a
 *   consumer that has no copy of its own and must react at once.
 * - `set()` updates the signals at once and writes one key through the
 *   `set_ui_pref` RPC — a merge, so two tabs setting different keys cannot
 *   clobber each other. Signed out it is a no-op, and so is a value the
 *   loaded map already holds; a failed write is logged and the local copy
 *   still holds.
 */
@Injectable({ providedIn: 'root' })
export class AccountPrefsService {
  // Resolved on first use, not at construction: a signed-out page (and every
  // spec that mocks AuthService) must not spin up a second Supabase client
  // just because a component reads a preference.
  private readonly injector = inject(Injector);
  private get sb(): SupabaseClientProvider {
    return this.injector.get(SupabaseClientProvider);
  }
  private readonly auth = inject(AuthService);

  private readonly state = signal<Readonly<Record<string, unknown>> | null>(null);
  private loadedFor: string | null = null;
  /** Set here before the map was read: newer than the answer still on its way. `null` = removed. */
  private readonly early = signal<Readonly<Record<string, PrefValue>>>({});
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs = PREFS_RETRY_MS;
  /** The pause ran out while the tab was hidden: the read waits for the reader to come back. */
  private retryWhenVisible = false;
  /** Counts the accounts seen, so an answer or a retry for an earlier one is dropped (also after A, B, A). */
  private epoch = 0;

  readonly prefs = this.state.asReadonly();

  constructor() {
    const onVisible = () => {
      if (document.hidden || !this.retryWhenVisible || !this.loadedFor) return;
      this.retryWhenVisible = false;
      void this.load(this.loadedFor);
    };
    document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisible);
      this.forget();
    });
    effect(() => {
      const user = this.auth.user();
      if (!user) {
        this.loadedFor = null;
        this.forget();
        return;
      }
      if (this.loadedFor === user.id) return;
      this.loadedFor = user.id;
      // A switch without a sign-out in between: not known yet, instead of the other account's prefs.
      this.forget();
      void this.load(user.id);
    });
  }

  private forget(): void {
    this.epoch++;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryMs = PREFS_RETRY_MS;
    this.retryWhenVisible = false;
    this.early.set({});
    this.state.set(null);
  }

  /** One preference as it stands now: an early choice, else the loaded map. Undefined = none, or not known yet. */
  value(key: string): unknown {
    const early = this.early();
    return key in early ? (early[key] ?? undefined) : this.state()?.[key];
  }

  private async load(uid: string): Promise<void> {
    const epoch = this.epoch;
    const { data, error } = await this.sb.client
      .from('profiles')
      .select('ui_prefs')
      .eq('id', uid)
      .maybeSingle();
    // A late answer for account A must not land after a switch to B.
    if (epoch !== this.epoch) return;
    if (error) {
      // Not `{}`: "the account has nothing" makes consumers write their first-visit defaults over the stored values.
      logWarn('account-prefs', 'ui_prefs read failed', error);
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        if (document.hidden) this.retryWhenVisible = true;
        else void this.load(uid);
      }, this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, PREFS_RETRY_MAX_MS);
      return;
    }
    const raw = data?.['ui_prefs'];
    const map = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
    for (const [key, value] of Object.entries(this.early())) {
      if (value === null) delete map[key];
      else map[key] = value;
    }
    this.state.set(map);
    this.early.set({});
  }

  set(key: string, value: PrefValue): void {
    if (!this.auth.user()) return;
    const current = this.state();
    // The account already holds exactly this: no write. Callers re-assert a
    // choice on every visit (the Codex marks the patch News seen each time it
    // opens), and each of those used to be a database write.
    if (current !== null && (value === null ? !(key in current) : current[key] === value)) return;
    if (current === null) {
      if (key in this.early() && this.early()[key] === value) return;
      this.early.update((early) => ({ ...early, [key]: value }));
    } else {
      const next = { ...current };
      if (value === null) delete next[key];
      else next[key] = value;
      this.state.set(next);
    }
    this.sb.client
      .rpc('set_ui_pref', { pref_key: key, pref_value: value })
      .then(({ error }) => {
        if (error) logWarn('account-prefs', 'set_ui_pref failed', error);
      });
  }
}
