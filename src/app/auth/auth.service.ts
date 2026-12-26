import { logWarn } from '../core/log';
import { Injectable, computed, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { Session, User } from '@supabase/supabase-js';
import { AnalyticsService } from '../core/analytics.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { capturedAuthLinkType } from './auth-link';
import { ImpersonationService } from './impersonation.service';

/**
 * Upper bound for the session read at start-up. After it, the visit counts as
 * signed out and the guards decide — no navigation stays on the boot splash.
 */
export const AUTH_READY_TIMEOUT_MS = 10_000;

/** Where an invite / password-reset link is funnelled once it has a session. */
export const SET_PASSWORD_PATH = '/set-password';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly router = inject(Router);
  private readonly analytics = inject(AnalyticsService);
  private readonly imp = inject(ImpersonationService);

  private readonly _session = signal<Session | null>(null);
  private readonly _ready = signal(false);
  private resolveReady!: () => void;
  private readonly readyPromise = new Promise<void>((r) => (this.resolveReady = r));

  /** The real, untouched auth state — always reflects the actual Supabase session. */
  readonly realSession = this._session.asReadonly();
  readonly realUser = computed<User | null>(() => this._session()?.user ?? null);
  readonly ready = this._ready.asReadonly();

  /**
   * Public projections, shadowed by the active role preview. While
   * previewing as a signed-out visitor, these report signed-out — a strict
   * reduction of the real state, never an elevation. Every existing
   * consumer (guards, shell, FABs, ProfileService) reads these and needs no
   * call-site change.
   */
  readonly session = computed(() => (this.imp.viewAs() === 'anon' ? null : this._session()));
  readonly user = computed<User | null>(() =>
    this.imp.viewAs() === 'anon' ? null : this.realUser(),
  );
  readonly isAuthenticated = computed(() => this.session() !== null);

  private readonly _endedElsewhere = signal(false);
  /**
   * The session of this page ended and nobody here asked for it: another tab signed out, or the server refused the
   * refresh token. False again with the next session. `SessionEndService` leaves the gated page on it.
   */
  readonly endedElsewhere = this._endedElsewhere.asReadonly();
  /** Own sign-outs under way; their `SIGNED_OUT` is expected and their caller navigates. */
  private signingOut = 0;

  private initialized = false;

  private markReady(): void {
    if (!this._ready()) this._ready.set(true);
    this.resolveReady();
  }

  /**
   * Resolves once the start-up session read has settled — or after
   * `timeoutMs`, whichever comes first. A read that hangs (or never
   * answers) then counts as signed out: `ready()` turns true with no
   * session, so later guards do not wait again. Should the session still
   * arrive, `getSession`/`onAuthStateChange` set it and the app signs in.
   * Every route guard waits through this one promise.
   */
  whenReady(timeoutMs = AUTH_READY_TIMEOUT_MS): Promise<void> {
    if (this._ready()) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(() => {
        logWarn('auth', 'session read did not settle — continuing signed out', { timeoutMs });
        this.markReady();
        resolve();
      }, timeoutMs);
      void this.readyPromise.then(() => {
        clearTimeout(t);
        resolve();
      });
    });
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;

    // Identifying for analytics is AnalyticsIdentityService's job (consent-gated, salted hash + role);
    // auth state here only drives the session signals.
    // Auth operations always run against the real client — never the anon
    // preview client — so sign-in/out/refresh works even mid-preview.
    this.sb.realClient.auth
      .getSession()
      .then(({ data }) => {
        this._session.set(data.session);
        this.markReady();
      })
      .catch((e) => {
        // A rejected read must not leave every authGuard waiting forever.
        logWarn('auth', 'getSession failed', e);
        this.markReady();
      });

    const linkType = capturedAuthLinkType();
    let linkHandled = false;

    this.sb.realClient.auth.onAuthStateChange((event, session) => {
      // Without a session before it, this is a stale one found at start-up: the guards handle that.
      const lost = event === 'SIGNED_OUT' && untracked(this._session) !== null && this.signingOut === 0;
      if (session || lost) this._endedElsewhere.set(!session);
      this._session.set(session);
      this.markReady();

      // An invite or a password-reset mail is the ONE entry point where the
      // visitor has a session but (possibly) no password they know. Send them
      // to the page that fixes that instead of dropping them on the feed.
      //
      // Two triggers, because Supabase only re-announces one of the two:
      // `PASSWORD_RECOVERY` is emitted for recovery links, while an invite
      // arrives as a bare `SIGNED_IN` — `linkType` is the URL snapshot taken
      // in main.ts and is null on every ordinary visit, so a normal sign-in
      // or a page reload can never route here.
      const fromLink = event === 'PASSWORD_RECOVERY' || linkType !== null;
      if (session && !linkHandled && fromLink) {
        linkHandled = true;
        void this.router.navigateByUrl(
          `${SET_PASSWORD_PATH}?via=${event === 'PASSWORD_RECOVERY' ? 'recovery' : linkType ?? 'recovery'}`,
        );
      }
    });
  }

  /** Take over a session another tab has stored since; true when there is one. */
  async recoverSession(): Promise<boolean> {
    if (!this._session()) {
      try {
        const { data } = await this.sb.realClient.auth.getSession();
        if (data.session) {
          this._session.set(data.session);
          this._endedElsewhere.set(false);
        }
      } catch (e) {
        logWarn('auth', 'session re-read failed', e);
      }
    }
    return this._session() !== null;
  }

  async signInWithPassword(email: string, password: string) {
    return this.sb.realClient.auth.signInWithPassword({ email, password });
  }

  /**
   * Set (or replace) the password of the CURRENT session's user. Works from a
   * normal session and from the short-lived one an invite / recovery link
   * hands over — which is exactly what makes an invited account reachable a
   * second time.
   */
  async updatePassword(password: string) {
    return this.sb.realClient.auth.updateUser({ password });
  }

  /**
   * Ask Supabase to mail a password-reset link. Deliberately fire-and-forget
   * from the caller's point of view: Supabase answers the same way whether or
   * not the address has an account, and the UI must not turn that into an
   * "is X a member?" oracle.
   */
  async sendPasswordReset(email: string) {
    const redirectTo =
      typeof window === 'undefined'
        ? undefined
        : `${window.location.origin}${SET_PASSWORD_PATH}`;
    return this.sb.realClient.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo,
    });
  }

  async signInWithGoogle(returnPath = '/verse/news') {
    return this.signInWithOAuthProvider('google', returnPath);
  }

  async signInWithDiscord(returnPath = '/verse/news') {
    return this.signInWithOAuthProvider('discord', returnPath);
  }

  private async signInWithOAuthProvider(provider: 'google' | 'discord', returnPath: string) {
    // returnPath must be a same-origin absolute path; the caller is
    // responsible for sanitizing it (see LoginComponent.safeRedirectTarget).
    return this.sb.realClient.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo:
          typeof window !== 'undefined' ? `${window.location.origin}${returnPath}` : undefined,
      },
    });
  }

  async signOut(navigate = true) {
    // Anonymous product event — no-op without statistics consent (#139).
    this.analytics.track('auth:user_sign_out');
    this.signingOut++;
    try {
      await this.endSession();
    } finally {
      this.signingOut--;
    }
    if (navigate) await this.router.navigate(['/login']);
  }

  /**
   * The global sign-out needs the server: offline or on a 5xx it answers an error and leaves the session in
   * place, so the click did nothing. The local one drops this device's session before it asks the server.
   */
  private async endSession(): Promise<void> {
    const auth = this.sb.realClient.auth;
    try {
      const { error } = await auth.signOut();
      if (!error) return;
      logWarn('auth', 'sign-out failed, ending the session on this device only', error);
    } catch (e) {
      logWarn('auth', 'sign-out threw, ending the session on this device only', e);
    }
    try {
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) logWarn('auth', 'the server did not hear of the local sign-out', error);
    } catch (e) {
      logWarn('auth', 'local sign-out threw', e);
    }
    // Whatever the server said: this page is signed out.
    this._session.set(null);
  }
}
