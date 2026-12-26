import { logWarn } from '../core/log';
import { Injectable, effect, inject, signal } from '@angular/core';
import { SupabaseClientProvider } from '../core/supabase.client';
import { AuthService } from './auth.service';

/**
 * Single source of truth for the caller's own `profiles.username`.
 *
 * The handle is stored in `public.profiles` (written via the `set_username`
 * RPC), NOT in the auth `user_metadata`. Both the shell (avatar initial +
 * account menu) and the settings page need it, so it is loaded once here —
 * reactively on auth-user change, mirroring RoleService — and shared as a
 * signal instead of each consumer re-querying.
 */
@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);

  private readonly _username = signal<string | null>(null);
  private readonly _rsiHandle = signal<string | null>(null);
  private readonly _loaded = signal(false);
  private readonly _loadFailed = signal(false);

  /** The caller's chosen handle, or null until set. */
  readonly username = this._username.asReadonly();
  /** The game account name the reader entered in the settings, or null. */
  readonly rsiHandle = this._rsiHandle.asReadonly();
  readonly loaded = this._loaded.asReadonly();
  /** Nothing is known yet and the last read failed. */
  readonly loadFailed = this._loadFailed.asReadonly();

  private shownFor: string | null = null;

  constructor() {
    effect(() => {
      const user = this.auth.user();
      // Not on a token refresh (same account): the name would flicker.
      if (this.shownFor !== (user?.id ?? null)) {
        this.shownFor = user?.id ?? null;
        this.forget();
      }
      if (!user) return;
      this.refresh().catch(() => null);
    });
  }

  private forget(): void {
    this._username.set(null);
    this._rsiHandle.set(null);
    this._loaded.set(false);
    this._loadFailed.set(false);
  }

  async refresh(): Promise<void> {
    const user = this.auth.user();
    if (!user) {
      this.forget();
      return;
    }
    const { data, error } = await this.sb.client
      .from('profiles')
      .select('username, rsi_handle')
      .eq('id', user.id)
      .maybeSingle();
    if (this.auth.user()?.id !== user.id) return; // a late answer for the account that left
    if (error) {
      // Runs on every token refresh too: a dropped connection must not take the name off the page.
      logWarn('profile', 'profile read failed', error);
      this._loadFailed.set(!this._loaded());
      return;
    }
    this._username.set((data?.['username'] as string | null) ?? null);
    this._rsiHandle.set((data?.['rsi_handle'] as string | null) ?? null);
    this._loaded.set(true);
    this._loadFailed.set(false);
  }

  /** Saves the RSI handle on the caller's own row (RLS `profiles_self_update`); null clears it. */
  async setRsiHandle(next: string | null): Promise<{ error: unknown }> {
    const user = this.auth.user();
    if (!user) return { error: new Error('not signed in') };
    const { data, error } = await this.sb.client
      .from('profiles')
      .update({ rsi_handle: next })
      .eq('id', user.id)
      .select('id')
      .maybeSingle();
    if (error) return { error };
    // RLS turns a refused update into zero rows, not into an error.
    if (!data) return { error: new Error('no profile row updated') };
    if (this.auth.user()?.id === user.id) this._rsiHandle.set(next);
    return { error: null };
  }

  /**
   * Persist a new handle via the `set_username` RPC. On success the shared
   * signal is updated so every consumer (avatar, menu) reflects it at once.
   * Returns the RPC error (or null when saved).
   */
  async setUsername(next: string): Promise<{ error: { message?: string } | null }> {
    const id = this.auth.user()?.id;
    const { error } = await this.sb.client.rpc('set_username', { new_name: next });
    if (!error && this.auth.user()?.id === id) this._username.set(next);
    return { error };
  }
}
