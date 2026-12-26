import { Injectable, Injector, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { logWarn } from './log';
import { SupabaseClientProvider } from './supabase.client';

/** Pause before a failed read of the map is tried again. */
export const PREFS_RETRY_MS = 15_000;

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
 *   A failed read therefore stays `null` and is tried again.
 * - `set()` updates the signal at once and writes one key through the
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
  /** What was set here since the account came: newer than the answer of a read still on its way. */
  private written: Record<string, string | number | boolean | null> = {};

  readonly prefs = this.state.asReadonly();

  constructor() {
    effect(() => {
      const user = this.auth.user();
      if (!user) {
        this.loadedFor = null;
        this.written = {};
        this.state.set(null);
        return;
      }
      if (this.loadedFor === user.id) return;
      this.loadedFor = user.id;
      this.written = {};
      // A switch without a sign-out in between: not known yet, instead of the other account's prefs.
      this.state.set(null);
      void this.load(user.id);
    });
  }

  private async load(uid: string): Promise<void> {
    const { data, error } = await this.sb.client
      .from('profiles')
      .select('ui_prefs')
      .eq('id', uid)
      .maybeSingle();
    // A late answer for account A must not land after a switch to B.
    if (this.loadedFor !== uid) return;
    if (error) {
      // Not `{}`: "the account has nothing" makes consumers write their first-visit defaults over the stored values.
      logWarn('account-prefs', 'ui_prefs read failed', error);
      setTimeout(() => {
        if (this.loadedFor === uid) void this.load(uid);
      }, PREFS_RETRY_MS);
      return;
    }
    const raw = data?.['ui_prefs'];
    const map = raw && typeof raw === 'object' && !Array.isArray(raw) ? { ...(raw as Record<string, unknown>) } : {};
    for (const [key, value] of Object.entries(this.written)) {
      if (value === null) delete map[key];
      else map[key] = value;
    }
    this.state.set(map);
  }

  set(key: string, value: string | number | boolean | null): void {
    if (!this.auth.user()) return;
    const current = this.state();
    // The account already holds exactly this: no write. Callers re-assert a
    // choice on every visit (the Codex marks the patch News seen each time it
    // opens), and each of those used to be a database write.
    if (current !== null && (value === null ? !(key in current) : current[key] === value)) return;
    const next = { ...(current ?? {}) };
    if (value === null) delete next[key];
    else next[key] = value;
    this.state.set(next);
    this.written[key] = value;
    this.sb.client
      .rpc('set_ui_pref', { pref_key: key, pref_value: value })
      .then(({ error }) => {
        if (error) logWarn('account-prefs', 'set_ui_pref failed', error);
      });
  }
}
