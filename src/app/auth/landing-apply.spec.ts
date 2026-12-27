import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { AccessRequestService } from './access-request.service';
import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from './auth.service';
import { LoginComponent } from './login.component';
import { SupabaseClientProvider } from '../core/supabase.client';
import { VerseBodiesService } from '../verse/pages/briefing/bodies/body.directive';

/**
 * The signed-out landing page (feedback 56f328ea): an uninvited visitor has to
 * see what this is and be able to ASK for an invite instead of hitting a wall.
 * Two things are worth pinning down — that the apply panel is reachable and
 * files a request, and that a duplicate application is reported to the visitor
 * as success (confirming "someone already applied with this address" would
 * make the form an oracle over who has applied).
 */
describe('LoginComponent — landing + apply', () => {
  let submit: Mock;

  function setup() {
    submit = vi.fn().mockName('submit').mockResolvedValue({ kind: 'ok' });
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: AccessRequestService, useValue: { submit } },
        { provide: AuthService, useValue: { ready: () => false, realUser: () => null, signInWithPassword: () => Promise.resolve({ error: null }), signInWithGoogle: () => Promise.resolve({ error: null }) } },
        { provide: AnalyticsService, useValue: { track: () => {} } },
        { provide: SupabaseClientProvider, useValue: { client: {} } },
        { provide: VerseBodiesService, useValue: { attach: () => () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('leads with the brand — logo, name and the join line', () => {
    const el: HTMLElement = setup().nativeElement;
    expect(el.querySelector('img.brand-logo')).toBeTruthy();
    expect(el.querySelector('h1')?.textContent).toContain('auth.landing.appName');
    expect(el.querySelector('.join')?.textContent).toContain('auth.landing.join');
  });

  it('files an application from the apply panel', async () => {
    const fixture = setup();
    const comp = fixture.componentInstance;

    comp.showApply();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('textarea')).toBeTruthy();

    comp.applyForm.setValue({ email: 'pilot@example.com', handle: 'CitizenKane', message: 'hi' });
    await comp.onApply();
    fixture.detectChanges();

    expect(submit).toHaveBeenCalledWith({
      email: 'pilot@example.com',
      handle: 'CitizenKane',
      message: 'hi',
    });
    expect(comp.applyDone()).toBe(true);
    expect(fixture.nativeElement.querySelector('.notice.sent')).toBeTruthy();
  });

  it('hands the focus to the panel heading when the pressed button goes away', async () => {
    const fixture = setup();
    const el: HTMLElement = fixture.nativeElement;
    const press = (sel: string) => {
      const button = el.querySelector<HTMLButtonElement>(sel)!;
      button.focus();
      button.click();
      fixture.detectChanges();
    };
    press('.hero-cta');
    expect(document.activeElement?.textContent).toBe('auth.apply.title');

    fixture.componentInstance.applyForm.patchValue({ email: 'pilot@example.com' });
    fixture.detectChanges();
    press('button[type=submit]');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.notice.sent')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('auth.apply.title');

    press('.back-btn');
    expect(document.activeElement?.textContent).toBe('auth.signIn');
  });

  it('treats a duplicate application as success, not as an error', async () => {
    const fixture = setup();
    const comp = fixture.componentInstance;
    submit.mockResolvedValue({ kind: 'duplicate' });

    comp.showApply();
    comp.applyForm.patchValue({ email: 'pilot@example.com' });
    await comp.onApply();

    expect(comp.applyDone()).toBe(true);
    expect(comp.applyError()).toBeNull();
  });

  it('surfaces a real failure instead of pretending it was sent', async () => {
    const fixture = setup();
    const comp = fixture.componentInstance;
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
    submit.mockResolvedValue({ kind: 'error', error: new TypeError('Failed to fetch') });

    comp.showApply();
    comp.applyForm.patchValue({ email: 'pilot@example.com' });
    await comp.onApply();

    expect(comp.applyDone()).toBe(false);
    // A key, never the raw transport text (ChromeHeadless is online).
    expect(comp.applyError()).toBe('errors.network');
  });

  it('carries a half-typed sign-in email over into the apply form', () => {
    const comp = setup().componentInstance;
    comp.form.patchValue({ email: 'pilot@example.com' });
    comp.showApply();
    expect(comp.applyForm.getRawValue().email).toBe('pilot@example.com');
  });

  // A length rule on SIGN-IN locked out every account whose password Supabase
  // accepted shorter (its minimum is 6) — the submit simply stayed disabled.
  it('lets a short but existing password sign in (no length rule on sign-in)', () => {
    const fixture = setup();
    const comp = fixture.componentInstance;
    comp.form.setValue({ email: 'pilot@example.com', password: 'abc123' });
    fixture.detectChanges();
    expect(comp.form.valid).toBe(true);
    const submitBtn: HTMLButtonElement = fixture.nativeElement.querySelector('form button[type="submit"]');
    expect(submitBtn.disabled).toBe(false);
  });
});
