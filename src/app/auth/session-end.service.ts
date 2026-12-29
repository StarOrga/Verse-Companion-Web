import { Injectable, Injector, effect, inject, untracked } from '@angular/core';
import { ActivatedRouteSnapshot, Router } from '@angular/router';
import { authGuard } from './auth.guard';
import { AuthService } from './auth.service';

/** Pages that hand a session to a desktop app: they show the signed-out state themselves and must keep their callback. */
const CONNECT_PAGES = ['/apps/uploader/auth', '/apps/starscape/connect'];

/** Is the open page behind `authGuard`, on its own route or on one it is nested in? */
export function isGated(root: ActivatedRouteSnapshot): boolean {
  for (let r: ActivatedRouteSnapshot | null = root; r; r = r.firstChild) {
    const cfg = r.routeConfig;
    if (cfg?.canActivate?.includes(authGuard) || cfg?.canActivateChild?.includes(authGuard)) return true;
  }
  return false;
}

/**
 * Leaves a gated page whose session ended without this tab asking for it: signed out in another tab, revoked, or a
 * refresh token the server refused. The guards only run on a navigation, so the page used to stay up with every
 * read and write failing. The login page says why (`ended`) and brings the
 * reader back to where they were.
 *
 * A refresh that merely failed (offline, 5xx) keeps the session: Supabase does not report it as a sign-out.
 */
@Injectable({ providedIn: 'root' })
export class SessionEndService {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private started = false;

  /** Called once from AppComponent. */
  init(): void {
    if (this.started) return;
    this.started = true;
    effect(
      () => {
        if (this.auth.endedElsewhere()) untracked(() => void this.leave());
      },
      { injector: this.injector },
    );
  }

  private async leave(): Promise<void> {
    // Another tab may have stored a new session by now: then this page simply goes on.
    if (await this.auth.recoverSession()) return;
    const url = this.router.url;
    if (!isGated(this.router.routerState.snapshot.root)) return;
    if (CONNECT_PAGES.includes(url.split(/[?#]/)[0])) return;
    await this.router.navigate(['/login'], { queryParams: { redirect: url, ended: 1 } });
  }
}
