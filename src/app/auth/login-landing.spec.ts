import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { AccessRequestService } from './access-request.service';
import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from './auth.service';
import { ImpersonationService } from './impersonation.service';
import { LandingVisitService } from './landing/landing-visit.service';
import { LoginComponent } from './login.component';
import { SupabaseClientProvider } from '../core/supabase.client';
import { VerseBodiesService } from '../verse/pages/briefing/bodies/body.directive';

/**
 * The start page as a newcomer sees it (owner, 2027-01-02): windows into the club, "Bewerben" as the
 * one main step with "Anmelden" beside it, three benefits, three steps. The sign-in console is there
 * for whoever has an account.
 */
describe('LoginComponent — start page', () => {
  let submit: Mock;
  let track: Mock;
  let viewAs: 'anon' | null;

  beforeEach(() => {
    viewAs = null;
    localStorage.removeItem('sc.consent');
  });
  afterEach(() => ['sc.consent', 'sc.landing.member', 'sc.landing.perksSeen'].forEach((k) => localStorage.removeItem(k)));

  function setup(query: Record<string, string> = { redirect: '/verse/news' }) {
    submit = vi.fn().mockResolvedValue({ kind: 'ok' });
    track = vi.fn();
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: AccessRequestService, useValue: { submit } },
        { provide: AuthService, useValue: { ready: () => false, realUser: () => null } },
        { provide: AnalyticsService, useValue: { track } },
        { provide: SupabaseClientProvider, useValue: { client: {} } },
        { provide: ImpersonationService, useValue: { viewAs: () => viewAs, exit: () => undefined } },
        { provide: VerseBodiesService, useValue: { attach: () => () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const shown = (sel: string) => [...el.querySelectorAll<HTMLElement>(sel)].filter((e) => e.checkVisibility());
    return { fixture, el, shown };
  }
  const docked = (el: HTMLElement) => !el.querySelector<HTMLElement>('.lg-panel')!.hidden;

  it('opens with the canopy: apply is the one main step, signing in stands beside it', () => {
    const { el, shown } = setup();
    expect(docked(el)).toBe(false);
    expect(shown('.sc-action--primary').map((b) => b.textContent?.trim())).toEqual(['auth.landing.applyCta']);
    expect(shown('.cta .sc-action--secondary').map((b) => b.textContent?.trim())).toEqual(['auth.signIn']);
    expect(shown('[data-perk]').length).toBe(3);
    expect(shown('sc-landing-steps li').length).toBe(3);
  });

  it('shows three real views, each with a text for those who cannot see it and a fixed size', () => {
    const { el } = setup();
    const views = [...el.querySelectorAll<HTMLImageElement>('sc-landing-windows img')];
    expect(views.map((v) => v.alt)).toEqual(['holo', 'chart', 'order'].map((k) => `auth.landing.windows.${k}.alt`));
    for (const v of views) {
      expect(v.getAttribute('src')).toMatch(/^img\/landing\/[\w-]+\.webp$/);
      expect(Number(v.getAttribute('width')) * Number(v.getAttribute('height'))).toBeGreaterThan(0);
    }
    expect(views.slice(1).map((v) => v.loading)).toEqual(['lazy', 'lazy']);
  });

  it('keeps the closed console out of sight and out of the tab order, its form in the page', () => {
    const { el, shown } = setup();
    expect(el.querySelector('form input[type="password"]')).toBeTruthy();
    expect(shown('input')).toEqual([]);
  });

  it('has one main step in every state of the page', () => {
    const { fixture, shown } = setup();
    for (const go of ['showApply', 'showSignIn', 'showReset', 'undock'] as const) {
      fixture.componentInstance[go]();
      fixture.detectChanges();
      expect(shown('.sc-action--primary').length, go).toBe(1);
    }
  });

  it('closes the console with its button and with Escape, and hands the focus back', async () => {
    const { fixture, el } = setup();
    for (const close of [
      () => el.querySelector<HTMLButtonElement>('.lg-close')!.click(),
      () => el.querySelector('.lg-panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ]) {
      el.querySelector<HTMLButtonElement>('.hero-sign-in')!.click();
      fixture.detectChanges();
      expect(docked(el)).toBe(true);
      close();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(docked(el)).toBe(false);
      expect(document.activeElement).toBe(el.querySelector('.hero-cta'));
    }
  });

  it.each<Record<string, string>>([
    { denied: 'invite' }, { denied: 'suspended' }, { ended: '1', redirect: '/codex' }, { panel: 'signin' },
    { redirect: '/desktop/connect?code=1' }, { redirect: '/apps/starscape/connect' },
  ])('opens with the console for somebody who has an account: %o', (query) => {
    const { el } = setup(query);
    expect(docked(el)).toBe(true);
    expect(el.querySelector('.lg-submit')).toBeTruthy();
    expect(el.querySelector('sc-landing-windows')).toBeNull();
  });

  it('a guarded address in the link says nothing about an account', () => {
    expect(docked(setup({ redirect: '/codex/ship/DRAK_Corsair' }).el)).toBe(false);
  });

  it('opens with the console where somebody signed in before, except in the signed-out preview', () => {
    localStorage.setItem('sc.consent', JSON.stringify({ preferences: true, statistics: false, decidedAt: '' }));
    TestBed.inject(LandingVisitService).rememberMember();
    TestBed.resetTestingModule();
    expect(docked(setup().el)).toBe(true);
    TestBed.resetTestingModule();
    viewAs = 'anon';
    expect(docked(setup().el)).toBe(false);
  });

  it('offers a bounced account the application instead of sending it to an admin', () => {
    const { fixture, el } = setup({ denied: 'invite' });
    expect(el.querySelector('.notice.denied')?.textContent).toContain('auth.deniedInvite');
    el.querySelector<HTMLButtonElement>('.notice.denied button')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.lg-panel h2')?.textContent).toBe('auth.apply.title');
  });

  it('says what is missing instead of greying the button out', async () => {
    const { fixture, el } = setup();
    fixture.componentInstance.showApply();
    fixture.detectChanges();
    const send = el.querySelector<HTMLButtonElement>('.lg-panel button[type="submit"]')!;
    expect(send.disabled).toBe(false);
    await fixture.componentInstance.onApply();
    expect(fixture.componentInstance.applyError()).toBe('auth.apply.emailMissing');
    fixture.componentInstance.applyForm.patchValue({ email: 'pilot@' });
    await fixture.componentInstance.onApply();
    expect(fixture.componentInstance.applyError()).toBe('auth.errors.emailInvalid');
    expect(submit).not.toHaveBeenCalled();
  });

  it('ticks the first step once the application is out, and counts which benefits were on the page', async () => {
    const { fixture, el } = setup();
    fixture.componentInstance.showApply();
    fixture.componentInstance.applyForm.patchValue({ email: 'pilot@example.com' });
    await fixture.componentInstance.onApply();
    fixture.detectChanges();
    const steps = [...el.querySelectorAll('sc-landing-steps li')];
    expect(steps.map((s) => s.className)).toEqual(['done', 'now', '']);
    expect(steps[1].getAttribute('aria-current')).toBe('step');
    const sent = track.mock.calls.find(([name]) => name === 'auth:access_request')?.[1] as Record<string, unknown>;
    const perks = [...el.querySelectorAll<HTMLElement>('[data-perk]')].map((e) => e.dataset['perk']);
    expect([sent['perk_pulse'], sent['perk_ships'], sent['perk_life']].sort()).toEqual([...perks].sort());
    expect(JSON.stringify(sent)).not.toContain('pilot');
  });
});
