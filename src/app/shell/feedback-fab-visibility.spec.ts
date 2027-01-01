import { Component, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { AuthService } from '../auth/auth.service';
import { ImpersonationService } from '../auth/impersonation.service';
import { RoleService } from '../auth/role.service';
import { FeedbackFabPrefsService } from '../core/feedback-fab-prefs.service';
import { UserFeedbackPanelComponent } from '../feedback/user-feedback-panel.component';
import { UserFeedbackService } from '../feedback/user-feedback.service';
import { PanelNavigationService } from '../feedback/panel-navigation.service';
import { AdminFeedbackComponent } from '../admin/feedback/admin-feedback.component';
import { FeedbackFabComponent } from './feedback-fab.component';
import { UserFeedbackFabComponent } from './user-feedback-fab.component';
import { BetaFabComponent } from './corners/beta-fab.component';
import { fakeSupabase } from '../testing/fake-supabase';
import { BetaArea, BetaService } from '../core/beta.service';
import { RouteLoadRecoveryService } from '../core/route-load-recovery.service';

// Both panels are Supabase-backed and only render once the FAB is opened; this
// spec never opens one, but the stubs keep the imports out of the injector too.
@Component({ selector: 'sc-admin-feedback', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class AdminFeedbackStub {
  readonly embedded = input(false);
  readonly large = input(false);
}
@Component({ selector: 'sc-user-feedback-panel', standalone: true, changeDetection: ChangeDetectionStrategy.Eager, template: '' })
class UserFeedbackPanelStub {}

const KEY = 'sc.feedback.fabHidden';
/** The real one reloads the page after a failed chunk, here the test page itself. */
const noReload = { provide: RouteLoadRecoveryService, useValue: { recoverFromStaleChunk: () => 'hint', reload: () => undefined } };

/**
 * The Settings opt-out has to reach BOTH launchers — an admin and a viewer see
 * different buttons in the same corner, and "hide the feedback button" has to
 * mean the same thing to both of them.
 */
describe('feedback launcher visibility', () => {
  afterEach(() => localStorage.removeItem(KEY));

  async function adminFab(deferBlockBehavior = DeferBlockBehavior.Playthrough) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      deferBlockBehavior,
      imports: [FeedbackFabComponent],
      providers: [noReload, fakeSupabase().provider, provideTranslateService(), { provide: RoleService, useValue: { isAdmin: signal(true) } }],
    });
    TestBed.overrideComponent(FeedbackFabComponent, {
      remove: { imports: [AdminFeedbackComponent] },
      add: { imports: [AdminFeedbackStub] },
    });
    await TestBed.compileComponents(); // @defer dependencies resolve asynchronously
    const fixture = TestBed.createComponent(FeedbackFabComponent);
    fixture.detectChanges();
    return fixture;
  }

  async function userFab(deferBlockBehavior = DeferBlockBehavior.Playthrough) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      deferBlockBehavior,
      imports: [UserFeedbackFabComponent],
      providers: [
        noReload,
        provideTranslateService(),
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: RoleService, useValue: { loaded: signal(true), isAdmin: signal(false) } },
        { provide: ImpersonationService, useValue: { activeOrPending: signal(false) } },
        {
          provide: UserFeedbackService,
          useValue: {
            unreadTopics: signal(0),
            loaded: signal(true),
            refresh: () => Promise.resolve(),
            markAllRead: () => Promise.resolve(),
          },
        },
      ],
    });
    TestBed.overrideComponent(UserFeedbackFabComponent, {
      remove: { imports: [UserFeedbackPanelComponent] },
      add: { imports: [UserFeedbackPanelStub] },
    });
    await TestBed.compileComponents(); // @defer dependencies resolve asynchronously
    const fixture = TestBed.createComponent(UserFeedbackFabComponent);
    fixture.detectChanges();
    return fixture;
  }

  function hasFab(fixture: { nativeElement: HTMLElement }): boolean {
    return !!fixture.nativeElement.querySelector('button.fab');
  }

  it('renders the admin launcher by default and drops it once hidden', async () => {
    localStorage.removeItem(KEY);
    expect(hasFab(await adminFab()), 'default = shown').toBe(true);

    localStorage.setItem(KEY, '1');
    const fixture = await adminFab();
    expect(hasFab(fixture), 'opted out').toBe(false);

    // And back again, without a reload — the toggle lives on another page.
    TestBed.inject(FeedbackFabPrefsService).setShow(true);
    fixture.detectChanges();
    expect(hasFab(fixture)).toBe(true);
  });

  it('renders the user launcher by default and drops it once hidden', async () => {
    localStorage.removeItem(KEY);
    expect(hasFab(await userFab()), 'default = shown').toBe(true);

    localStorage.setItem(KEY, '1');
    const fixture = await userFab();
    expect(hasFab(fixture), 'opted out').toBe(false);

    TestBed.inject(FeedbackFabPrefsService).setShow(true);
    fixture.detectChanges();
    expect(hasFab(fixture)).toBe(true);
  });

  // The admin board alone is 210 kB: neither panel may come with the shell (docs/performance-plan.md).
  it('loads the panels with the first opening, not with the launcher', async () => {
    localStorage.removeItem(KEY);
    for (const [mount, panel] of [[adminFab, 'sc-admin-feedback'], [userFab, 'sc-user-feedback-panel']] as const) {
      for (const [state, shown] of [[DeferBlockState.Complete, panel], [DeferBlockState.Error, 'sc-defer-error']] as const) {
        const fixture = await mount(DeferBlockBehavior.Manual);
        expect(await fixture.getDeferBlocks(), panel).toHaveLength(0);
        fixture.nativeElement.querySelector('button.fab').click();
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector(panel)).toBeNull();
        const [block] = await fixture.getDeferBlocks();
        await block.render(state);
        expect(fixture.nativeElement.querySelector(shown)).not.toBeNull();
      }
    }
  });

  it('folds away when a topic led to its place, and comes back with the board it had (#549)', async () => {
    localStorage.removeItem(KEY);
    const fixture = await adminFab(DeferBlockBehavior.Manual);
    const fab = fixture.componentInstance;
    fab.toggle(new Event('click'));
    fixture.detectChanges();
    TestBed.inject(PanelNavigationService).notifySpotJump();
    fixture.detectChanges();
    expect([fab.isOpen(), fab.mounted()]).toEqual([false, true]);
  });

  function betaFab(role: 'admin' | 'collaborator' | 'viewer', area: BetaArea | null = 'feedback') {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [BetaFabComponent],
      providers: [
        provideTranslateService(),
        {
          provide: RoleService,
          useValue: { isAdmin: signal(role === 'admin'), isCollaborator: signal(role !== 'viewer') },
        },
        {
          provide: BetaService,
          useValue: { state: signal({}), locked: signal({}), toggle: () => undefined },
        },
      ],
    });
    const fixture = TestBed.createComponent(BetaFabComponent);
    fixture.componentRef.setInput('area', area);
    fixture.detectChanges();
    return fixture;
  }

  // Feedback #339: for staff the one corner setting hides the beta FAB too.
  for (const role of ['admin', 'collaborator'] as const) {
    it(`hides the ${role}'s beta FAB together with the feedback launcher`, () => {
      localStorage.removeItem(KEY);
      expect(hasFab(betaFab(role)), 'default = shown').toBe(true);

      localStorage.setItem(KEY, '1');
      const fixture = betaFab(role);
      expect(hasFab(fixture), 'opted out').toBe(false);

      TestBed.inject(FeedbackFabPrefsService).setShow(true);
      fixture.detectChanges();
      expect(hasFab(fixture)).toBe(true);
    });
  }

  it('offers staff only the areas still in beta, and a viewer no button where nothing is', () => {
    localStorage.removeItem(KEY);
    const admin = betaFab('admin', null);
    admin.nativeElement.querySelector('button.fab').click();
    admin.detectChanges();
    const rows = Array.from((admin.nativeElement as HTMLElement).querySelectorAll('[role="switch"] .label'));
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('beta.area.feedback');
    expect(hasFab(betaFab('viewer', null))).toBe(false);
  });

  it("keeps a viewer's beta switch — their setting never mentions it", () => {
    localStorage.setItem(KEY, '1');
    expect(hasFab(betaFab('viewer'))).toBe(true);
  });
});
