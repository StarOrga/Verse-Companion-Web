import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTranslateService } from '@ngx-translate/core';
import { User } from '@supabase/supabase-js';
import { AppComponent } from './app.component';
import { AuthService } from './auth/auth.service';
import { PresenceService } from './auth/presence.service';
import { RoleService } from './auth/role.service';
import { LocaleService } from './core/locale/locale.service';
import { SupabaseClientProvider } from './core/supabase.client';
import { FriendsService } from './social/friends.service';
import { SocialPresenceService } from './social/social-presence.service';
import { fakeSupabase } from './testing/fake-supabase';

describe('AppComponent', () => {
  let fake: ReturnType<typeof fakeSupabase>;

  beforeEach(async () => {
    // AUD-314: without this, the real SupabaseClientProvider would call
    // createClient — a real client with an auto-refresh timer and real
    // network in the middle of the unit run. The fake keeps the real
    // AuthService, PresenceService and friends, just off the wire.
    fake = fakeSupabase();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        fake.provider,
        provideRouter([]),
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        // SwUpdateService (injected by AppComponent) depends on SwUpdate, which
        // needs the ngsw comm channel. Disabled keeps it inert under test.
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    }).compileComponents();
  });

  it('creates the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  it('runs against the fake client, never a real one', () => {
    TestBed.createComponent(AppComponent);
    expect(TestBed.inject(SupabaseClientProvider).client).toBe(fake.client as never);
    expect(TestBed.inject(SupabaseClientProvider).realClient).toBe(fake.client as never);
  });
});

/**
 * AUD-198: the profile's language/region used to be applied once per
 * DOCUMENT, so signing out and in as another account in the same tab kept the
 * first account's locale. Now it is once per ACCOUNT, and signing out drops
 * the old profile values.
 */
describe('AppComponent — profile locale on account switch', () => {
  const user = signal<User | null>(null);
  const langs: Record<string, string> = { a: 'de', b: 'en' };

  /** The component reads from('profiles').select().eq('id', <user>).maybeSingle(). */
  const fake = fakeSupabase({
    answer: (call) => {
      const id = call.chain.find(([m]) => m === 'eq')?.[1][1] as string;
      return { data: { preferred_lang: langs[id], preferred_region: null } };
    },
  });

  beforeEach(async () => {
    user.set(null);
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withXhr()),
        provideTranslateService({ fallbackLang: 'en' }),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
        // AppComponent.ngOnInit calls auth.init() and presence.init().
        { provide: AuthService, useValue: { user, realUser: user, init: () => undefined, endedElsewhere: signal(false) } as Partial<AuthService> },
        // Real PresenceService would reach realClient.rpc through the stub below.
        { provide: PresenceService, useValue: { init: () => undefined } as Partial<PresenceService> },
        // The request counter and the 30-day presence mask belong to the social specs; the presence
        // interval would also keep whenStable() pending forever.
        { provide: FriendsService, useValue: { load: () => Promise.resolve() } as unknown as FriendsService },
        { provide: SocialPresenceService, useValue: { init: () => undefined } as Partial<SocialPresenceService> },
        // The impersonation banner reads the real role; keep it off the DB.
        { provide: RoleService, useValue: { realRole: signal(null) } as unknown as RoleService },
        fake.provider,
      ],
    })
      // Only the constructor effect is under test — the shell chrome (outlet,
      // banners) would pull in services this spec does not stub.
      .overrideComponent(AppComponent, { set: { template: '', imports: [] } })
      .compileComponents();
  });

  it('loads the friend graph once per account', () => {
    const load = vi.spyOn(TestBed.inject(FriendsService), 'load').mockResolvedValue(undefined);
    const fixture = TestBed.createComponent(AppComponent);
    for (const id of ['a', 'a', 'b', null]) {
      user.set(id ? ({ id } as User) : null);
      fixture.detectChanges();
    }
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('drops the profile of the first account on a direct switch, before the answer for the next one', async () => {
    const locale = TestBed.inject(LocaleService);
    const order: string[] = [];
    vi.spyOn(locale, 'hydrateFromProfile').mockImplementation((lang) => void order.push(`hydrate ${lang}`));
    vi.spyOn(locale, 'clearProfile').mockImplementation(() => void order.push('clear'));
    const fixture = TestBed.createComponent(AppComponent);
    for (const id of ['a', 'b']) {
      user.set({ id } as User);
      fixture.detectChanges();
      await fixture.whenStable();
    }
    expect(order).toEqual(['hydrate de', 'clear', 'hydrate en']);
  });

  it('hydrates the profile per account and clears it on sign-out', async () => {
    const locale = TestBed.inject(LocaleService);
    const hydrate = vi.spyOn(locale, 'hydrateFromProfile').mockReturnValue(undefined as never);
    const clear = vi.spyOn(locale, 'clearProfile').mockReturnValue(undefined as never);
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    // Boot with no user: nothing applied, nothing cleared.
    expect(hydrate).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();

    user.set({ id: 'a' } as User);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(hydrate).toHaveBeenCalledTimes(1);
    expect(vi.mocked(hydrate).mock.lastCall![0]).toBe('de');

    user.set(null);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(clear).toHaveBeenCalledTimes(1);

    user.set({ id: 'b' } as User);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(hydrate).toHaveBeenCalledTimes(2);
    expect(vi.mocked(hydrate).mock.lastCall![0]).toBe('en');
  });
});
