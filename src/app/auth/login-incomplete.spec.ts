import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';

import { AccessRequestService } from './access-request.service';
import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from './auth.service';
import { ImpersonationService } from './impersonation.service';
import { LoginComponent } from './login.component';
import { SupabaseClientProvider } from '../core/supabase.client';
import { VerseBodiesService } from '../verse/pages/briefing/bodies/body.directive';

/**
 * The sign-in button is never disabled for an incomplete form (owner feedback 2026-12-04: the
 * greyed-out button looked broken, and a browser autofill only reaches the page on the first
 * gesture). A click on it says what is missing and sends nothing.
 */
describe('LoginComponent — incomplete form', () => {
  let signInWithPassword: Mock;

  function setup() {
    signInWithPassword = vi.fn().mockName('signInWithPassword').mockResolvedValue({ error: null });
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: AccessRequestService, useValue: { submit: () => Promise.resolve({ kind: 'ok' }) } },
        { provide: AuthService, useValue: { ready: () => false, realUser: () => null, signInWithPassword } },
        { provide: AnalyticsService, useValue: { track: () => undefined } },
        { provide: SupabaseClientProvider, useValue: { client: {} } },
        { provide: ImpersonationService, useValue: { viewAs: () => null, exit: () => undefined } },
        { provide: VerseBodiesService, useValue: { attach: () => () => undefined } },
      ],
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('keeps the submit button enabled while the form is empty', () => {
    const fixture = setup();
    const submit = fixture.nativeElement.querySelector('.lg-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(false);
  });

  it('an empty form names the missing fields and signs nobody in', async () => {
    const fixture = setup();
    await fixture.componentInstance.onSubmit();
    fixture.detectChanges();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.err')?.textContent).toContain('auth.errors.missingFields');
  });

  it('a malformed address says the address is invalid', async () => {
    const fixture = setup();
    fixture.componentInstance.form.setValue({ email: 'pilot@', password: 'x' });
    await fixture.componentInstance.onSubmit();
    expect(signInWithPassword).not.toHaveBeenCalled();
    expect(fixture.componentInstance.errorMsg()).toBe('auth.errors.emailInvalid');
  });
});
