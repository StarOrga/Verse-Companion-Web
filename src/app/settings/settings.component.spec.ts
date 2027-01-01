import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WritableSignal, signal } from '@angular/core';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTranslateService } from '@ngx-translate/core';
import type { User } from '@supabase/supabase-js';
import { AuthService } from '../auth/auth.service';
import { ProfileService } from '../auth/profile.service';
import { RoleService } from '../auth/role.service';
import { AnalyticsService } from '../core/analytics.service';
import { ComposerPrefsService } from '../core/composer-prefs.service';
import { ConsentService } from '../core/consent.service';
import { LocaleService } from '../core/locale/locale.service';
import { APP_LANGUAGES } from '../core/locale/locale.types';
import { SupabaseClientProvider } from '../core/supabase.client';
import { BetaService } from '../core/beta.service';
import { RoutineTintPrefsService } from '../admin/feedback/routine-tint-prefs.service';
import { MotionPrefsService } from '../core/motion-prefs.service';
import { OPERA_MODE } from '../core/opera-mode';
import { ItemArtPrefsService } from '../codex/item-art-prefs.service';
import { SettingsComponent } from './settings.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';

/**
 * Layout + account-card contract of the settings page (feedback af058ca4).
 *
 * The geometry assertions are MEASURED in the real browser, not asserted
 * against the stylesheet: the reported bug was two dropdowns overlapping, and
 * only a layout read can prove that they no longer can. The host element is
 * sized explicitly so the phone case is covered as well as the desktop one —
 * the locale grid is container-driven (`auto-fit` + `minmax`), so its wrap
 * behaviour follows the host box, not the test window.
 */
describe('SettingsComponent layout', () => {
  function makeUser(overrides: Partial<User> = {}): User {
    return {
      id: '11111111-2222-3333-4444-555555555555',
      email: 'pilot@example.com',
      created_at: '2025-01-15T10:00:00.000Z',
      app_metadata: { provider: 'google', providers: ['google'] },
      user_metadata: {},
      aud: 'authenticated',
      identities: [
        { provider: 'google' },
        { provider: 'email' },
      ],
      ...overrides,
    } as unknown as User;
  }

  const motionPause = signal(false);

  interface ConfigureOpts {
    isAdmin?: boolean;
    invoke?: Mock;
    confirm?: Mock;
    rpc?: Mock;
  }

  function configure(
    user: User | null = makeUser(),
    {
      isAdmin = true,
      invoke = vi.fn().mockName('invoke').mockResolvedValue({ data: {}, error: null }),
      confirm = vi.fn().mockName('confirm').mockResolvedValue(true),
      rpc = vi.fn().mockName('rpc').mockResolvedValue({ error: null }),
    }: ConfigureOpts = {},
  ) {
    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        provideTranslateService(),
        // The rail builds its hrefs from the CURRENT url, so it needs a
        // router and a location. Mocked, so nothing touches real history.
        provideRouter([{ path: 'settings', component: SettingsComponent }]),
        provideLocationMocks(),
        // Shell beta off: the entrance motion is not under test here.
        { provide: BetaService, useValue: { state: signal({ verse: true, codex: true, shell: false }), isEnabled: () => () => false } },
        {
          provide: AuthService,
          useValue: { user: signal(user), signOut: async () => undefined },
        },
        {
          provide: RoleService,
          useValue: { role: signal(isAdmin ? 'admin' : 'viewer'), isAdmin: signal(isAdmin), isCollaborator: signal(isAdmin) },
        },
        { provide: ScConfirmService, useValue: { confirm } },
        {
          provide: ProfileService,
          useValue: {
            username: signal('nomad'),
            rsiHandle: signal(null),
            loadFailed: signal(false),
            loaded: signal(true),
            refresh: async () => undefined,
            setUsername: async () => ({ error: null }),
          },
        },
        {
          provide: ConsentService,
          useValue: {
            preferencesAllowed: signal(true),
            statisticsAllowed: signal(false),
            setPreferences: () => undefined,
            setStatistics: () => undefined,
          },
        },
        {
          provide: ComposerPrefsService,
          useValue: { sendOnEnter: signal(true), setSendOnEnter: () => undefined },
        },
        {
          provide: LocaleService,
          useValue: {
            language: signal('de'),
            languageSetting: signal('auto'),
            languageIsAuto: signal(true),
            region: signal('DE'),
            regionSetting: signal('auto'),
            regionIsAuto: signal(true),
            setLanguage: () => undefined,
            setRegion: () => undefined,
          },
        },
        { provide: AnalyticsService, useValue: { track: () => undefined } },
        // Account-synced (profiles.ui_prefs): stubbed so the spec never reads a profile.
        {
          provide: RoutineTintPrefsService,
          useValue: { binary: signal(false), setBinary: () => undefined },
        },
        { provide: MotionPrefsService, useValue: { pauseWhenInactive: motionPause, setPauseWhenInactive: (on: boolean) => motionPause.set(on) } },
        { provide: ItemArtPrefsService, useValue: { renders: signal(true), set: () => undefined } },
        {
          provide: SupabaseClientProvider,
          useValue: {
            client: {
              rpc,
              functions: { invoke },
            },
          },
        },
      ],
    });
  }

  it('stops the background without the window focus only for who asks for it (#564)', () => {
    motionPause.set(false);
    configure();
    const track = vi.spyOn(TestBed.inject(AnalyticsService), 'track');
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const card = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="settings-motion"]')!;
    const box = card.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(box.checked, 'off by default').toBe(false);
    expect(card.querySelector('.consent-desc')?.textContent).toContain('settings.motion.pauseWhenInactive.descOff');
    box.click();
    fixture.detectChanges();
    expect(motionPause()).toBe(true);
    expect(card.querySelector('.consent-desc')?.textContent).toContain('settings.motion.pauseWhenInactive.descOn');
    expect(track).toHaveBeenCalledWith('settings:motion_pause_toggle', { on: true });
    motionPause.set(false);
  });

  it('tells Opera users, and nobody else, that they see less graphics (#574)', () => {
    for (const opera of [true, false]) {
      TestBed.resetTestingModule();
      configure();
      TestBed.overrideProvider(OPERA_MODE, { useValue: opera });
      const fixture = TestBed.createComponent(SettingsComponent);
      fixture.detectChanges();
      const note = (fixture.nativeElement as HTMLElement).querySelector('[data-testid="settings-opera"]');
      expect(!!note, `opera ${opera}`).toBe(opera);
      if (note) expect(note.textContent).toContain('settings.motion.opera.title');
    }
  });

  it('keeps what was typed into the name while the saved one was still loading', async () => {
    configure();
    let loaded!: () => void;
    TestBed.overrideProvider(ProfileService, {
      useValue: {
        username: signal('nomad'),
        rsiHandle: signal(null),
        loadFailed: signal(false),
        loaded: signal(false),
        refresh: () => new Promise<void>((r) => (loaded = r)),
        setUsername: async () => ({ error: null }),
      },
    });
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('input.text-input')!;
    input.value = 'vagabond';
    input.dispatchEvent(new Event('input'));
    loaded();
    await fixture.whenStable();
    expect(fixture.componentInstance.usernameInput()).toBe('vagabond');
  });

  it('never offers a name typed for one account to the next one, and follows the saved name after a save', async () => {
    configure();
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    const username = TestBed.inject(ProfileService).username as WritableSignal<string | null>;
    c.onUsernameInput('typed_by_a');
    username.set('name_of_b');
    (TestBed.inject(AuthService).user as WritableSignal<User | null>).set(makeUser({ id: 'b' }));
    fixture.detectChanges();
    expect(c.usernameInput()).toBe('name_of_b');

    c.onUsernameInput('second');
    username.set('second');
    c.onUsernameInput('third');
    await c.saveUsername(new Event('submit'));
    username.set('changed_elsewhere');
    fixture.detectChanges();
    expect(c.usernameInput()).toBe('changed_elsewhere');
  });

  function setup(user: User | null = makeUser(), width = '360px', opts: ConfigureOpts = {}) {
    configure(user, opts);
    const fixture = TestBed.createComponent(SettingsComponent);
    (fixture.nativeElement as HTMLElement).style.width = width;
    (fixture.nativeElement as HTMLElement).style.display = 'block';
    fixture.detectChanges();
    return fixture;
  }

  /**
   * Same page, but reached through the router at its real url — the only way
   * to see the href the browser would actually resolve.
   */
  async function setupRouted(width = '1100px') {
    configure();
    const harness = await RouterTestingHarness.create('/settings');
    const el = harness.routeNativeElement!;
    el.style.width = width;
    el.style.display = 'block';
    harness.detectChanges();
    return { harness, el };
  }

  /**
   * Dispatches a click the way the browser would, but never lets the anchor's
   * default navigation actually run away with the test page. Returns whether
   * the component itself cancelled the event.
   */
  function clickLink(link: HTMLAnchorElement, init: MouseEventInit = {}): boolean {
    let preventedByComponent = false;
    // Registered after the component's own listener, so it observes the flag
    // the component left behind before blocking the navigation for good.
    const guard = (e: Event) => {
      preventedByComponent = e.defaultPrevented;
      e.preventDefault();
    };
    link.addEventListener('click', guard);
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init }));
    link.removeEventListener('click', guard);
    return preventedByComponent;
  }

  function overlaps(a: DOMRect, b: DOMRect): boolean {
    // 1px tolerance: sub-pixel layout must not count as a collision.
    return !(
      a.right <= b.left + 1 ||
      b.right <= a.left + 1 ||
      a.bottom <= b.top + 1 ||
      b.bottom <= a.top + 1
    );
  }

  it('never lets the language and region selects overlap on a phone width', () => {
    const fixture = setup(makeUser(), '360px');
    const selects: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.locale-field .sc-select'),
    );
    expect(selects.length).toBe(2);
    expect(
      overlaps(selects[0].getBoundingClientRect(), selects[1].getBoundingClientRect()),
    ).toBe(false);
  });

  it('never lets the language and region selects overlap on a desktop width', () => {
    const fixture = setup(makeUser(), '1100px');
    const selects: HTMLElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.locale-field .sc-select'),
    );
    expect(
      overlaps(selects[0].getBoundingClientRect(), selects[1].getBoundingClientRect()),
    ).toBe(false);
  });

  it('keeps both selects inside their card at a phone width', () => {
    const fixture = setup(makeUser(), '360px');
    const grid = fixture.nativeElement.querySelector('.locale-grid') as HTMLElement;
    const gridRect = grid.getBoundingClientRect();
    for (const select of Array.from(
      grid.querySelectorAll<HTMLElement>('.sc-select'),
    )) {
      const rect = select.getBoundingClientRect();
      expect(rect.right).toBeLessThanOrEqual(gridRect.right + 1);
      expect(rect.left).toBeGreaterThanOrEqual(gridRect.left - 1);
    }
  });

  it('picks the language from the themed list, not a native select', () => {
    const fixture = setup(makeUser(), '1100px');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('select')).toBeNull();
    const locale = TestBed.inject(LocaleService);
    const setLanguage = vi.spyOn(locale, 'setLanguage').mockReturnValue(undefined as never);

    const trigger = el.querySelectorAll<HTMLButtonElement>('.locale-field sc-select .trigger')[0];
    trigger.click();
    fixture.detectChanges();
    const options = Array.from(el.querySelectorAll<HTMLElement>('.locale-field .option'));
    // auto plus every app language (de, en first) — no empty row on a required picker.
    expect(options.length).toBe(1 + APP_LANGUAGES.length);
    options[2].click();
    fixture.detectChanges();

    expect(setLanguage).toHaveBeenCalledWith('en');
  });

  it('does not cap the page below the shell width any more', () => {
    const fixture = setup(makeUser(), '1100px');
    const page = fixture.nativeElement.querySelector('.page') as HTMLElement;
    expect(getComputedStyle(page).maxWidth).toBe('none');
  });

  it('demotes the user id out of the account rows but keeps it copyable', () => {
    const fixture = setup();
    const el: HTMLElement = fixture.nativeElement;
    const rowText = Array.from(el.querySelectorAll('.account .row')).map(
      (r) => r.textContent ?? '',
    );
    expect(rowText.some((t) => t.includes('11111111-2222'))).toBe(false);

    const idLine = el.querySelector('.id-line');
    expect(idLine).toBeTruthy();
    expect(idLine!.querySelector('code')!.textContent).toContain('11111111-2222');
    expect(idLine!.querySelector('button.id-copy')).toBeTruthy();
  });

  describe('copyUserId', () => {
    const stubClipboard = (value: unknown) =>
      Object.defineProperty(navigator, 'clipboard', { value, configurable: true });

    afterEach(() => {
      vi.useRealTimers();
      // The stub is an own property shadowing Navigator.prototype.clipboard; drop it so later specs see the real one.
      delete (navigator as { clipboard?: unknown }).clipboard;
    });

    it('flags the id as copied and resets the flag after 2 s', async () => {
      vi.useFakeTimers();
      stubClipboard({ writeText: () => Promise.resolve() });
      const fixture = setup();
      await fixture.componentInstance.copyUserId('abc');
      expect(fixture.componentInstance.idCopied()).toBe(true);
      vi.advanceTimersByTime(2000);
      expect(fixture.componentInstance.idCopied()).toBe(false);
    });

    it('selects the visible id when the clipboard is denied, without the copied flag', async () => {
      stubClipboard({ writeText: () => Promise.reject(new Error('denied')) });
      const fixture = setup();
      document.body.appendChild(fixture.nativeElement);
      await fixture.componentInstance.copyUserId('abc');
      expect(fixture.componentInstance.idCopied()).toBe(false);
      const sel = window.getSelection()!;
      expect(sel.rangeCount).toBe(1);
      expect(sel.containsNode(fixture.nativeElement.querySelector('.id-value'), true)).toBe(true);
      window.getSelection()!.removeAllRanges();
      fixture.nativeElement.remove();
    });

    it('does not throw when the clipboard API is missing and no id element exists', async () => {
      stubClipboard(undefined);
      const fixture = setup(null);
      await expect(fixture.componentInstance.copyUserId('abc')).resolves.toBeUndefined();
      expect(fixture.componentInstance.idCopied()).toBe(false);
    });
  });

  it('renders every linked identity, not just the session provider', () => {
    const fixture = setup();
    const pills = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.provider-pill'),
    ).map((p) => p.textContent!.trim());
    expect(pills.length).toBe(2);
    expect(pills.join(' ').toLowerCase()).toContain('google');
  });

  it('falls back to app_metadata.providers when identities are absent', () => {
    const fixture = setup(
      makeUser({
        identities: undefined,
        app_metadata: { provider: 'google', providers: ['google', 'email'] },
      }),
    );
    expect(
      fixture.nativeElement.querySelectorAll('.provider-pill').length,
    ).toBe(2);
  });

  it('lists every section in the table of contents as a real fragment anchor', () => {
    const fixture = setup(makeUser(), '1100px');
    const el: HTMLElement = fixture.nativeElement;
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('sc-section-rail a.stop'));
    const groups = fixture.componentInstance.groups;
    expect(links.length).toBe(groups.length);
    links.forEach((link, i) => {
      // Real anchors: middle click / Ctrl+click must stay a browser feature.
      expect(link.tagName).toBe('A');
      const href = link.getAttribute('href')!;
      expect(href.endsWith(`#${groups[i].anchor}`)).toBe(true);
      // A BARE "#anchor" is the bug from feedback af058ca4 round 3: it resolves
      // against <base href="/">, i.e. against the start page, not against
      // /settings. The href must always carry a path.
      expect(href.startsWith('#')).toBe(false);
      // …and the target has to exist, or the rail is a set of dead links.
      expect(el.querySelector(`#${groups[i].anchor}`)).toBeTruthy();
    });
  });

  it('points the rail at the settings url, not at the app root', async () => {
    const { harness, el } = await setupRouted();
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('sc-section-rail a.stop'));
    const groups = (harness.routeDebugElement!.componentInstance as SettingsComponent).groups;
    expect(links.length).toBe(groups.length);
    links.forEach((link, i) => {
      expect(link.getAttribute('href')).toBe(`/settings#${groups[i].anchor}`);
    });
  });

  it('glides to the section on a plain left click and stays on /settings', async () => {
    const { harness, el } = await setupRouted();
    const component = harness.routeDebugElement!.componentInstance as SettingsComponent;
    const link = el.querySelectorAll<HTMLAnchorElement>('sc-section-rail a.stop')[3];
    const target = el.querySelector<HTMLElement>('#settings-danger')!;
    const scrollIntoView = vi.spyOn(target, 'scrollIntoView').mockReturnValue(undefined as never);

    expect(clickLink(link)).toBe(true); // the component owns this click…
    // …and moves the page itself instead of letting the browser jump.
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    const behaviour = vi.mocked(scrollIntoView).mock.lastCall![0] as ScrollIntoViewOptions;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    expect(behaviour.behavior).toBe(reduced ? 'auto' : 'smooth');
    expect(behaviour.block).toBe('start');

    // Highlight follows immediately, and the url keeps the section without a
    // route change — still on the settings page, never on the start page.
    harness.detectChanges();
    expect(component.activeGroup()).toBe('danger');
    const path = TestBed.inject(Location).path(true);
    expect(path.startsWith('/settings')).toBe(true);
    expect(path).toContain('#settings-danger');
  });

  it('leaves a Ctrl/Cmd click to the browser so it can open a new tab', async () => {
    const { el } = await setupRouted();
    const link = el.querySelectorAll<HTMLAnchorElement>('sc-section-rail a.stop')[2];
    const target = el.querySelector<HTMLElement>('#settings-privacy')!;
    const scrollIntoView = vi.spyOn(target, 'scrollIntoView').mockReturnValue(undefined as never);

    expect(clickLink(link, { ctrlKey: true })).toBe(false);
    expect(clickLink(link, { metaKey: true })).toBe(false);
    expect(clickLink(link, { shiftKey: true })).toBe(false);
    expect(clickLink(link, { button: 1 })).toBe(false);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it('groups the cards thematically instead of one flat grid', () => {
    const fixture = setup(makeUser(), '1100px');
    const el: HTMLElement = fixture.nativeElement;
    const sections = Array.from(el.querySelectorAll<HTMLElement>('.sections > .group'));
    expect(sections.map((s) => s.id)).toEqual([
      'settings-account',
      'settings-preferences',
      'settings-privacy',
      'settings-danger',
    ]);
    // Every group is headed and holds at least one card.
    for (const section of sections) {
      expect(section.querySelector('.group-title')).toBeTruthy();
      expect(section.querySelectorAll('.sc-card').length).toBeGreaterThan(0);
    }
    // The irreversible action is the last thing on the page.
    expect(sections[sections.length - 1].querySelector('.danger-zone')).toBeTruthy();
    // Account identity, the username editor and the password form belong to
    // the same group — all three are "who this account is".
    expect(sections[0].querySelector('.account')).toBeTruthy();
    expect(sections[0].querySelector('sc-password-form')).toBeTruthy();
    // Identity, the username editor, the RSI handle and the password form.
    expect(sections[0].querySelector('sc-rsi-handle')).toBeTruthy();
    expect(sections[0].querySelectorAll('.sc-card').length).toBe(4);
    expect(sections[1].querySelector('.locale-grid')).toBeTruthy();
  });

  // Feedback #339: one setting hides the feedback and the beta button; only
  // staff (who have a beta FAB) read about the beta button, in the collab colour.
  it('names the beta button in the feedback-button setting for staff only', () => {
    const staff: HTMLElement = setup(makeUser(), '1100px', { isAdmin: true }).nativeElement;
    const label = staff.querySelector('.label.elevated-collab');
    expect(label?.textContent).toContain('settings.feedbackFab.staff.label');
    expect(staff.textContent).not.toContain('settings.feedbackFab.show.label');

    TestBed.resetTestingModule();
    const viewer: HTMLElement = setup(makeUser(), '1100px', { isAdmin: false }).nativeElement;
    expect(viewer.textContent).toContain('settings.feedbackFab.show.label');
    expect(viewer.innerHTML).not.toContain('settings.feedbackFab.staff');
  });

  it('mentions no friends anywhere in Settings', () => {
    const fixture = setup(makeUser(), '1100px');
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('a[href="/friends"], a[href="/social"]')).toBeNull();
    expect(el.innerHTML).not.toContain('settings.friends');
  });

  it('marks exactly one section as the active one in the rail', () => {
    const fixture = setup(makeUser(), '1100px');
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('sc-section-rail a[aria-current]').length).toBe(1);

    fixture.componentInstance.activeGroup.set('privacy');
    fixture.detectChanges();
    const active = el.querySelector<HTMLAnchorElement>('sc-section-rail a[aria-current]')!;
    expect(active.getAttribute('href')!.endsWith('#settings-privacy')).toBe(true);
    expect(active.getAttribute('aria-current')).toBe('location');
  });

  /**
   * The pinned phone bar shows a one-word label so four sections fit on a
   * 375px screen (feedback af058ca4 round 4). Shortening what is READ must not
   * shorten what is ANNOUNCED — the full section title stays the entry's
   * accessible name in both shapes.
   */
  it('carries a short and a full name per stop, and always the full name as the accessible one', () => {
    const fixture = setup(makeUser(), '360px');
    const component = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('sc-section-rail a.stop'));
    expect(links.length).toBe(component.groups.length);
    // Both shapes (edge rail, compact strip) read from the SAME group list, so a section can never appear in one and not the other.
    expect(links.map((a) => a.querySelector('.short')!.textContent!.trim())).toEqual(component.groups.map((g) => g.shortKey));
    expect(links.map((a) => a.querySelector('.full')!.textContent!.trim())).toEqual(component.groups.map((g) => g.labelKey));
    // Shortening what is READ must not shorten what is ANNOUNCED.
    links.forEach((link, i) => {
      expect(link.getAttribute('aria-label')).toBe(component.groups[i].labelKey);
    });
  });

  it('shows the membership age as a single coarse unit with an exact tooltip', () => {
    const fixture = setup();
    const component = fixture.componentInstance;
    const label = component.memberSinceLabel();
    expect(label).not.toBeNull();
    // One unit only — never a "1 year 2 months 3 days" breakdown.
    expect(label!.key).toMatch(/^profile\.memberSince\.(days|months|years)\.(one|other)$/);

    const values = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '.account .row .value',
      ),
    );
    const row = values
      .map((v) => ({ v, de: fixture.debugElement.query((d) => d.nativeElement === v) }))
      .find(({ de }) => !!de?.injector.get(ScTooltipDirective, null)?.scTooltip());
    expect(row).toBeTruthy();
    expect(row!.de!.injector.get(ScTooltipDirective).scTooltip()).toBeTruthy();
  });

  describe('danger zone (account deletion)', () => {
    const zone = (fixture: { nativeElement: HTMLElement }) =>
      fixture.nativeElement.querySelector('[data-testid="settings-delete"]') as HTMLElement;

    it('shows a viewer the imprint route instead of a delete button', () => {
      const fixture = setup(makeUser(), '1100px', { isAdmin: false });
      const el = zone(fixture);
      expect(el.querySelector('.danger-btn')).toBeNull();
      const link = el.querySelector<HTMLAnchorElement>('a[href="/legal/imprint"]');
      expect(link).toBeTruthy();
      expect(link!.textContent).toContain('settings.danger.imprintLink');
    });

    it('does nothing for a viewer even if deleteAccount() is called', async () => {
      const invoke = vi.fn().mockName('invoke');
      const confirm = vi.fn().mockName('confirm').mockResolvedValue(true);
      const fixture = setup(makeUser(), '1100px', { isAdmin: false, invoke, confirm });
      await fixture.componentInstance.deleteAccount();
      expect(confirm).not.toHaveBeenCalled();
      expect(invoke).not.toHaveBeenCalled();
    });

    it('asks an admin in the app dialog and stops on cancel', async () => {
      const invoke = vi.fn().mockName('invoke');
      const confirm = vi.fn().mockName('confirm').mockResolvedValue(false);
      const fixture = setup(makeUser(), '1100px', { invoke, confirm });
      zone(fixture).querySelector<HTMLButtonElement>('.danger-btn')!.click();
      await fixture.whenStable();
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ titleKey: 'settings.danger.title', tone: 'danger' }),
      );
      expect(invoke).not.toHaveBeenCalled();
    });

    it('translates a 403 from delete-user instead of showing the raw code', async () => {
      const invoke = vi.fn().mockName('invoke').mockResolvedValue({
        data: null,
        error: { context: new Response(JSON.stringify({ error: 'forbidden', message: 'Nur Admins' }), { status: 403 }) },
      });
      const fixture = setup(makeUser(), '1100px', { invoke });
      await fixture.componentInstance.deleteAccount();
      fixture.detectChanges();
      const flash = zone(fixture).querySelector('.flash.error');
      expect(flash?.textContent?.trim()).toBe('settings.danger.errors.forbidden');
    });

    it('falls back to the generic sentence for an unknown code', async () => {
      const invoke = vi.fn().mockName('invoke').mockResolvedValue({ data: { error: 'delete_failed' }, error: null });
      const fixture = setup(makeUser(), '1100px', { invoke });
      await fixture.componentInstance.deleteAccount();
      fixture.detectChanges();
      expect(zone(fixture).querySelector('.flash.error')?.textContent?.trim()).toBe('settings.danger.failed');
    });
  });

  describe('danger zone (account reset)', () => {
    const card = (fixture: { nativeElement: HTMLElement }) =>
      fixture.nativeElement.querySelector('[data-testid="settings-reset"]') as HTMLElement;

    it('sits above the delete card and is offered to a viewer too', () => {
      const fixture = setup(makeUser(), '1100px', { isAdmin: false });
      const cards = [...fixture.nativeElement.querySelectorAll('.danger-zone')] as HTMLElement[];
      expect(cards[0].dataset['testid']).toBe('settings-reset');
      expect(cards[1].dataset['testid']).toBe('settings-delete');
      expect(card(fixture).querySelector('.danger-btn')).toBeTruthy();
    });

    it('asks in the app dialog and stops on cancel', async () => {
      const rpc = vi.fn().mockName('rpc').mockResolvedValue({ error: null });
      const confirm = vi.fn().mockName('confirm').mockResolvedValue(false);
      const fixture = setup(makeUser(), '1100px', { rpc, confirm });
      rpc.mockClear();
      card(fixture).querySelector<HTMLButtonElement>('.danger-btn')!.click();
      await fixture.whenStable();
      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ titleKey: 'settings.reset.title', tone: 'danger' }),
      );
      expect(rpc).not.toHaveBeenCalledWith('reset_my_account');
    });

    it('calls reset_my_account, clears the user caches and reloads', async () => {
      const rpc = vi.fn().mockName('rpc').mockResolvedValue({ error: null });
      const fixture = setup(makeUser(), '1100px', { rpc });
      const uid = makeUser().id;
      localStorage.setItem(`sc.hq.supplies.sync.${uid}`, '{}');
      localStorage.setItem('sc.unrelated.key', '1');
      localStorage.setItem('sc.search.recentRows', '[]');
      const reload = vi.spyOn(fixture.componentInstance as unknown as { reload(): void }, 'reload').mockImplementation(() => undefined);
      await fixture.componentInstance.resetAccount();
      expect(rpc).toHaveBeenCalledWith('reset_my_account');
      expect(localStorage.getItem(`sc.hq.supplies.sync.${uid}`)).toBeNull();
      expect(localStorage.getItem('sc.unrelated.key')).toBe('1');
      expect(localStorage.getItem('sc.search.recentRows')).toBeNull();
      expect(reload).toHaveBeenCalled();
      localStorage.removeItem('sc.unrelated.key');
    });

    it('shows a translated error and does not reload when the reset fails', async () => {
      const rpc = vi.fn().mockName('rpc').mockResolvedValue({ error: { message: 'boom', code: 'XX000' } });
      const fixture = setup(makeUser(), '1100px', { rpc });
      const reload = vi.spyOn(fixture.componentInstance as unknown as { reload(): void }, 'reload').mockImplementation(() => undefined);
      await fixture.componentInstance.resetAccount();
      fixture.detectChanges();
      expect(card(fixture).querySelector('.flash.error')?.textContent?.trim()).toMatch(/^errors\./);
      expect(reload).not.toHaveBeenCalled();
      expect(fixture.componentInstance.resetting()).toBe(false);
    });
  });
});
