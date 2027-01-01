import { Component, signal, ChangeDetectionStrategy, input } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { AuthService } from '../auth/auth.service';
import { ProfileService } from '../auth/profile.service';
import { RoleService } from '../auth/role.service';
import { ImpersonationService } from '../auth/impersonation.service';
import { SameRouteRefreshService } from '../core/same-route-refresh.service';
import { VerseStatusChipComponent } from '../news/verse-status-chip.component';
import { AccountNoticeComponent } from '../social/account-notice.component';
import { FeedbackFabComponent } from './feedback-fab.component';
import { FooterComponent } from './footer.component';
import { QuickSearchComponent } from './quick-search.component';
import { ShellComponent, isAdminNavRoute } from './shell.component';
import { UserFeedbackFabComponent } from './user-feedback-fab.component';
import { useViewport } from '../testing/viewport';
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
 * The header stays one row on a desktop window: between the phone layout and
 * ~1180px the two admin entries fold into a red "Admin" menu. These pin the
 * menu's contract — real anchors, red with the "admin only" words, the
 * menu-button keyboard model and focus return — and that the CSS really swaps
 * the inline entries for it. The window is pinned inside that range.
 */
describe('ShellComponent condensed header', () => {
  useViewport(1000);

  let fixture: ComponentFixture<ShellComponent>;
  let el: HTMLElement;

  const isAdmin = signal(false);

  // The module stands before the test: @defer dependencies resolve asynchronously, which a fakeAsync test cannot await.
  beforeEach(async () => {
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
          useValue: { ready: () => false, realUser: () => null, user: signal(null), signOut: () => Promise.resolve() },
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
      ],
    });
    TestBed.overrideComponent(ShellComponent, {
      remove: {
        imports: [QuickSearchComponent, VerseStatusChipComponent, FeedbackFabComponent, UserFeedbackFabComponent, FooterComponent, AccountNoticeComponent],
      },
      add: { imports: [QuickSearchStub, VerseStatusChipStub, FeedbackFabStub, UserFeedbackFabStub, FooterStub, AccountNoticeStub] },
    });
    await TestBed.compileComponents();
  });

  function setup(admin: boolean) {
    isAdmin.set(admin);
    fixture = TestBed.createComponent(ShellComponent);
    fixture.detectChanges();
    el = fixture.nativeElement;
  }

  const button = () => el.querySelector<HTMLButtonElement>('.admin-more-btn')!;
  const items = () => Array.from(el.querySelectorAll<HTMLAnchorElement>('.admin-dropdown .dropdown-item'));

  describe('in a narrow window', () => {
    useViewport(830);

    it('wraps the actions instead of pushing the account button off a narrow window', () => {
      setup(true);
      // What the real search field, status chip and touch sizes add beside the stubs.
      el.querySelector<HTMLElement>('sc-quick-search')!.setAttribute('style', 'display: block; width: 400px; flex: none');
      const topbar = el.querySelector('.topbar')!;
      expect(el.querySelector('.avatar-btn')!.getBoundingClientRect().right).toBeLessThanOrEqual(topbar.getBoundingClientRect().right);
    });
  });

  it('a plain viewer gets no admin menu at all', () => {
    setup(false);
    expect(el.querySelector('.admin-more')).toBeNull();
  });

  it('folds both admin entries into one menu of real anchors, red and labelled "admin only"', () => {
    setup(true);
    expect(button().getAttribute('aria-haspopup')).toBe('menu');
    expect(button().getAttribute('aria-expanded')).toBe('false');

    button().click();
    fixture.detectChanges();

    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(items().map((a) => a.getAttribute('href'))).toEqual(['/admin', '/admin/telemetry', '/admin/translations']);
    expect(items().every((a) => a.classList.contains('elevated') && a.getAttribute('role') === 'menuitem')).toBe(true);
    expect(items().every((a) => a.querySelector('.sc-sr-only')?.textContent?.trim() === 'nav.adminOnly')).toBe(true);
    const hot = getComputedStyle(document.documentElement).getPropertyValue('--sc-accent-hot').trim();
    if (hot) {
      const probe = document.createElement('span');
      probe.style.color = hot;
      document.body.appendChild(probe);
      const expected = getComputedStyle(probe).color;
      probe.remove();
      expect(items().map((a) => getComputedStyle(a).color)).toEqual([expected, expected, expected]);
      expect(getComputedStyle(button()).color).toBe(expected);
    }
  });

  it('ArrowDown opens it on the first entry, arrows rove, Escape closes and hands focus back', fakeAsync(() => {
    setup(true);
    button().focus();
    button().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    expect(document.activeElement).toBe(items()[0]);

    const menu = el.querySelector<HTMLElement>('.admin-dropdown')!;
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(items()[1]);

    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(el.querySelector('.admin-dropdown')).toBeNull();
    expect(document.activeElement).toBe(button());
  }));

  it('Escape pressed on an entry (the scaffold frame consumes it) closes the menu and returns focus to its button', fakeAsync(() => {
    setup(true);
    button().click();
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    items()[0].focus();
    items()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(el.querySelector('.admin-dropdown')).toBeNull();
    expect(document.activeElement).toBe(button());
  }));

  it('a plain click on an entry folds it away; a modified click opens a tab and leaves it open', () => {
    setup(true);
    button().click();
    fixture.detectChanges();
    click(items()[1], { ctrlKey: true });
    fixture.detectChanges();
    expect(fixture.componentInstance.adminMenuOpen()).toBe(true);

    click(items()[1]);
    fixture.detectChanges();
    expect(fixture.componentInstance.adminMenuOpen()).toBe(false);
  });

  it('opening one header menu closes the other', () => {
    setup(true);
    button().click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('.avatar-btn')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.adminMenuOpen()).toBe(false);
    expect(fixture.componentInstance.menuOpen()).toBe(true);
  });

  it('between the phone layout and 1600px the inline admin entries give way to the menu', ({ skip }) => {
    setup(true);
    if (!matchMedia('(min-width: 721px) and (max-width: 1599px)').matches) {
      skip('the window is outside the folded range');
      return;
    }
    const inline = Array.from(el.querySelectorAll<HTMLElement>('nav.nav > a.admin-inline'));
    expect(inline.length).toBe(3);
    expect(inline.every((a) => getComputedStyle(a).display === 'none')).toBe(true);
    expect(getComputedStyle(el.querySelector('.admin-more')!).display).not.toBe('none');
    expect(getComputedStyle(el.querySelector('.topbar')!).flexWrap).toBe(
      matchMedia('(max-width: 819px)').matches ? 'wrap' : 'nowrap',
    );
  });

  it('marks the menu active on the admin routes it holds, not on the account menu\'s tokens page', () => {
    expect(isAdminNavRoute('/admin')).toBe(true);
    expect(isAdminNavRoute('/admin/telemetry?range=7d')).toBe(true);
    expect(isAdminNavRoute('/admin/api-tokens')).toBe(false);
    expect(isAdminNavRoute('/codex')).toBe(false);
  });
});
