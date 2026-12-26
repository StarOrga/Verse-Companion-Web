import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AnalyticsService } from '../core/analytics.service';
import { FakeSession, fakeSupabase } from '../testing/fake-supabase';
import { authGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { SessionEndService } from './session-end.service';

@Component({ template: '' })
class PageComponent {}

/** A gated page must not stay up on a session that ended elsewhere (audit 2026-12-26). */
describe('SessionEndService', () => {
  const session: FakeSession = { access_token: 't', user: { id: 'u1' } };
  let fake: ReturnType<typeof fakeSupabase>;
  let router: Router;
  let auth: AuthService;
  /** What storage answers when the page asks again after the sign-out. */
  let stored: FakeSession | null;

  async function open(url: string, start: FakeSession | null = session): Promise<void> {
    stored = start;
    fake = fakeSupabase();
    fake.client.auth.getSession = () => Promise.resolve({ data: { session: stored }, error: null });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'login', component: PageComponent },
          { path: 'about', component: PageComponent },
          { path: 'apps/starscape/connect', component: PageComponent, canActivate: [authGuard] },
          { path: '', canActivateChild: [authGuard], children: [{ path: 'codex', component: PageComponent }] },
        ]),
        fake.provider,
        { provide: AnalyticsService, useValue: { track: () => undefined } },
      ],
    });
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    auth.init();
    TestBed.inject(SessionEndService).init();
    await router.navigateByUrl(url);
    TestBed.tick();
    expect(router.url).toBe(url);
  }

  async function fire(event: string, next: FakeSession | null): Promise<void> {
    fake.emitAuth(event, next);
    TestBed.tick();
    await new Promise((r) => setTimeout(r, 20));
  }

  beforeEach(() => vi.spyOn(console, 'warn').mockReturnValue(undefined as never));
  afterEach(() => TestBed.resetTestingModule());

  it('sends a gated page to the login with the way back', async () => {
    await open('/codex?kind=ship');
    stored = null;
    await fire('SIGNED_OUT', null);
    await vi.waitFor(() => expect(router.parseUrl(router.url).root.children['primary'].segments.join('/')).toBe('login'), { timeout: 5000 });
    expect(router.parseUrl(router.url).queryParams).toEqual({ redirect: '/codex?kind=ship', ended: '1' });
  });

  it('leaves public pages and the desktop connect pages alone', async () => {
    for (const url of ['/about', '/apps/starscape/connect?cb=x&state=y']) {
      await open(url);
      stored = null;
      await fire('SIGNED_OUT', null);
      expect(router.url).toBe(url);
      expect(auth.isAuthenticated()).toBe(false);
      TestBed.resetTestingModule();
    }
  });

  it('stays out of a sign-out asked for on this page', async () => {
    await open('/codex');
    const navigate = vi.spyOn(router, 'navigate');
    fake.client.auth.signOut.mockImplementation(async () => {
      stored = null;
      fake.emitAuth('SIGNED_OUT', null);
      return { error: null };
    });
    await auth.signOut();
    TestBed.tick();
    await new Promise((r) => setTimeout(r, 20));
    expect(auth.endedElsewhere()).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(router.url).toBe('/login');
  });

  it('goes on when another tab has stored a new session, and through a token refresh', async () => {
    await open('/codex');
    await fire('TOKEN_REFRESHED', { ...session, access_token: 't2' });
    expect(router.url).toBe('/codex');
    stored = { ...session, access_token: 't3' };
    await fire('SIGNED_OUT', null);
    expect(router.url).toBe('/codex');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.endedElsewhere()).toBe(false);
  });
});
