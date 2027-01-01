import type { Mock } from 'vitest';
import { Component, signal, ChangeDetectionStrategy, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { AuthService } from '../auth/auth.service';
import { ProfileService } from '../auth/profile.service';
import { RoleService } from '../auth/role.service';
import { ImpersonationService } from '../auth/impersonation.service';
import { RouteLoadRecoveryService } from '../core/route-load-recovery.service';
import { SameRouteRefreshService } from '../core/same-route-refresh.service';
import { VerseStatusChipComponent } from '../news/verse-status-chip.component';
import { FriendsService } from '../social/friends.service';
import { AccountNoticeComponent } from '../social/account-notice.component';
import { FeedbackFabComponent } from './feedback-fab.component';
import { FooterComponent } from './footer.component';
import { QuickSearchComponent } from './quick-search.component';
import { ShellComponent } from './shell.component';
import { UserFeedbackFabComponent } from './user-feedback-fab.component';
import { useBeta } from '../testing/use-beta';

/** The old topbar: what is left when the kill switch of the page frame is thrown. */
beforeEach(() => useBeta({ shell: false, verse: false }));

@Component({ selector: 'sc-quick-search', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class QuickSearchStub {}
@Component({ selector: 'sc-verse-status-chip', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class VerseStatusChipStub {}
@Component({ selector: 'sc-feedback-fab', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class FeedbackFabStub {}
@Component({ selector: 'sc-user-feedback-fab', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class UserFeedbackFabStub {}
@Component({ selector: 'sc-footer', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class FooterStub { readonly overlay = input(false); }
@Component({ selector: 'sc-account-notice', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class AccountNoticeStub {}

/** Click without letting the test page follow the anchor — see shell-nav.spec.ts. */
function click(el: HTMLElement, init: MouseEventInit = {}): void {
  const swallow = (ev: Event) => ev.preventDefault();
  el.addEventListener('click', swallow);
  el.dispatchEvent(new MouseEvent('click', { button: 0, bubbles: true, cancelable: true, ...init }));
  el.removeEventListener('click', swallow);
}

/**
 * Admin feedback cdb16d63: "teilweise funktionieren menü punkte oben in de
 * header nicht mehr, wie telemetrie oder auch hinter dem profilicon wie
 * freunde … mach das robust".
 *
 * Two contracts are pinned here. First: every entry that NAVIGATES is a real
 * anchor with a real href, so it survives whatever the click handler does (and
 * so middle/Ctrl click keeps opening a tab) — a `(click)`-only control is the
 * shape that dies silently. Second: when a route's lazy chunk cannot be loaded
 * at all, the shell stops being silent about it (see
 * RouteLoadRecoveryService).
 */
describe('ShellComponent menu navigation', () => {
  let isAdmin: ReturnType<typeof signal<boolean>>;
  let loadFailed: ReturnType<typeof signal<boolean>>;
  let recovering: ReturnType<typeof signal<boolean>>;
  let recoveryReload: Mock;
  let recoveryDismiss: Mock;

  async function setup(admin = false) {
    isAdmin = signal(admin);
    loadFailed = signal(false);
    recovering = signal(false);
    recoveryReload = vi.fn().mockName('reload');
    recoveryDismiss = vi.fn().mockName('dismiss');

    TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideTranslateService(),
        // Links the specs click land somewhere: an unmatched route throws after the
        // test, which Vitest counts as a failed run (Karma only logged it).
        provideRouter([{ path: '**', children: [] }]),
        provideNoopAnimations(),
        { provide: SameRouteRefreshService, useValue: { request: () => true } },
        {
          provide: AuthService,
          useValue: {
            ready: () => false,
            isAuthenticated: () => false,
            realUser: () => null,
            user: signal(null),
            signOut: () => Promise.resolve(),
          },
        },
        { provide: RoleService, useValue: { isAdmin, isCollaborator: signal(false) } },
        { provide: ProfileService, useValue: { username: signal('Jerry') } },
        {
          provide: ImpersonationService,
          useValue: {
            targets: signal([]),
            active: signal(false),
            enterFailed: signal(false),
            viewAs: signal(null),
            enter: () => undefined,
            exit: () => undefined,
            clearEnterFailed: () => undefined,
          },
        },
        {
          provide: RouteLoadRecoveryService,
          useValue: { loadFailed, recovering, reload: recoveryReload, dismiss: recoveryDismiss },
        },
      ],
    });
    TestBed.overrideComponent(ShellComponent, {
      remove: {
        imports: [
          QuickSearchComponent,
          VerseStatusChipComponent,
          FeedbackFabComponent,
          UserFeedbackFabComponent,
          FooterComponent,
          AccountNoticeComponent,
        ],
      },
      add: {
        imports: [
          QuickSearchStub,
          VerseStatusChipStub,
          FeedbackFabStub,
          UserFeedbackFabStub,
          FooterStub,
          AccountNoticeStub,
        ],
      },
    });
    await TestBed.compileComponents(); // @defer dependencies resolve asynchronously
    const fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
    return fixture;
  }

  function openMenu(fixture: Awaited<ReturnType<typeof setup>>) {
    const avatar = fixture.nativeElement.querySelector('.avatar-btn') as HTMLButtonElement;
    avatar.click();
    fixture.detectChanges();
  }

  it('renders every account-menu destination as a real anchor with an href', async () => {
    const fixture = await setup(true);
    openMenu(fixture);

    const hrefs = Array.from(
      fixture.nativeElement.querySelectorAll('.dropdown a.dropdown-item'),
    ).map((a) => (a as HTMLAnchorElement).getAttribute('href'));

    expect(hrefs).toContain('/settings');
    expect(hrefs).toContain('/social');
    expect(hrefs).toContain('/admin/api-tokens');
  });

  it('puts the Admin hub into the account menu: red, admin-only in words, next to API-Tokens', async () => {
    useBeta({ shell: true });
    const fixture = await setup(true);
    openMenu(fixture);
    const items = Array.from(
      fixture.nativeElement.querySelectorAll('.dropdown a.dropdown-item'),
    ) as HTMLAnchorElement[];
    const hrefs = items.map((a) => a.getAttribute('href'));
    const hub = items[hrefs.indexOf('/admin/hub')];
    expect(hub, 'Admin hub as a real anchor').toBeTruthy();
    expect(hub.classList.contains('elevated')).toBe(true);
    expect(hub.querySelector('.sc-sr-only')?.textContent?.trim()).toBe('nav.adminOnly');
    expect(hrefs.indexOf('/admin/api-tokens')).toBe(hrefs.indexOf('/admin/hub') + 1);
  });

  it('shows a plain viewer no Admin entry in the account menu', async () => {
    useBeta({ shell: true });
    const fixture = await setup(false);
    openMenu(fixture);
    expect(fixture.nativeElement.querySelector('.dropdown a[href^="/admin"]')).toBeNull();
  });

  it('leaves the legacy topbar menu without the hub entry (it has its own admin links)', async () => {
    const fixture = await setup(true);
    openMenu(fixture);
    expect(fixture.nativeElement.querySelector('.dropdown a[href="/admin/hub"]')).toBeNull();
  });

  it('shows the open-request count on the Social entry and the account icon, in the normal accent', async () => {
    const fixture = await setup();
    TestBed.inject(FriendsService).graph.update((g) => ({
      ...g,
      incoming: [{ kind: 'incoming', request_id: 'r1', user_id: 'u1', display_name: 'A', username: 'a', since: '2026-11-05' }],
    }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.avatar-badge')).toBeTruthy();
    openMenu(fixture);
    const link = fixture.nativeElement.querySelector('a.dropdown-item[href="/social"]') as HTMLAnchorElement;
    expect(link.querySelector('.di-count')).toBeTruthy();
    expect(link.classList.contains('elevated')).toBe(false);
    expect(link.getAttribute('aria-label')).toBeTruthy();
  });

  it('renders the Telemetrie header entry as a real anchor for an admin', async () => {
    const fixture = await setup(true);

    const link = fixture.nativeElement.querySelector(
      'nav.nav a[href="/admin/telemetry"]',
    ) as HTMLAnchorElement | null;

    expect(link, 'Telemetrie must be an <a>, not a click handler').toBeTruthy();
    expect(link!.textContent!.trim().length).toBeGreaterThan(0);
  });

  it('folds the account menu away on a plain left click', async () => {
    const fixture = await setup();
    openMenu(fixture);
    expect(fixture.componentInstance.menuOpen()).toBe(true);

    click(fixture.nativeElement.querySelector('a.dropdown-item[href="/social"]'));

    expect(fixture.componentInstance.menuOpen()).toBe(false);
  });

  it('leaves the account menu open for modified and middle clicks', async () => {
    const fixture = await setup();

    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }]) {
      openMenu(fixture);
      click(fixture.nativeElement.querySelector('a.dropdown-item[href="/social"]'), init);

      expect(fixture.componentInstance.menuOpen(), `a ${JSON.stringify(init)} click opens a tab and stays here`).toBe(true);
      fixture.componentInstance.closeMenu();
      fixture.detectChanges();
    }
  });

  it('says so when a route could not be loaded, instead of a silent dead click', async () => {
    const fixture = await setup();
    expect(fixture.nativeElement.querySelector('.route-load-error')).toBeNull();

    loadFailed.set(true);
    fixture.detectChanges();

    const notice = fixture.nativeElement.querySelector('.route-load-error') as HTMLElement;
    expect(notice).toBeTruthy();
    expect(notice.getAttribute('role')).toBe('alert');

    (notice.querySelector('.route-load-error__action') as HTMLButtonElement).click();
    expect(recoveryReload).toHaveBeenCalled();

    (notice.querySelector('.route-load-error__dismiss') as HTMLButtonElement).click();
    expect(recoveryDismiss).toHaveBeenCalled();
  });

  it('keeps the navigation indicator up while a failed route is being recovered', async () => {
    const fixture = await setup();
    expect(fixture.nativeElement.querySelector('.nav-scan')).toBeNull();

    recovering.set(true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.nav-scan'), 'the seconds before the recovery reload must not look like nothing happened').toBeTruthy();
  });
});
