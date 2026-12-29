import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../core/analytics.service';
import { SupabaseClientProvider } from '../core/supabase.client';
import { VerseBodiesService } from '../verse/pages/briefing/bodies/body.directive';
import { AuthService } from './auth.service';
import { ImpersonationService } from './impersonation.service';
import { LoginComponent } from './login.component';

describe('LoginComponent — why am I here, and did the mail go out', () => {
  let sendPasswordReset: Mock;

  function setup(query: Record<string, string>) {
    sendPasswordReset = vi.fn().mockResolvedValue({ data: {}, error: null });
    TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
        { provide: AuthService, useValue: { ready: () => false, realUser: () => null, sendPasswordReset } },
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
  const ended = (f: ReturnType<typeof setup>) => (f.nativeElement as HTMLElement).querySelector('.notice.ended');

  beforeEach(() => vi.spyOn(console, 'warn').mockReturnValue(undefined as never));

  it('says that the session ended when that brought the reader here, and only then', () => {
    expect(ended(setup({ redirect: '/codex', ended: '1' }))?.textContent).toContain('auth.sessionEnded');
    TestBed.resetTestingModule();
    expect(ended(setup({ redirect: '/codex' }))).toBeNull();
    TestBed.resetTestingModule();
    expect(ended(setup({ ended: '1', denied: 'suspended' }))).toBeNull();
  });

  it('does not claim a mail is on its way when the request never left', async () => {
    const c = setup({}).componentInstance;
    c.resetForm.setValue({ email: 'pilot@example.com' });
    sendPasswordReset.mockResolvedValue({ data: null, error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } });
    await c.onReset();
    expect(c.resetDone()).toBe(false);
    expect(c.resetError()).toMatch(/^errors\.(network|offline)$/);
  });

  it('still answers a server fault like a success: it may only happen for a known address', async () => {
    const c = setup({}).componentInstance;
    c.resetForm.setValue({ email: 'pilot@example.com' });
    sendPasswordReset.mockResolvedValue({ data: null, error: { name: 'AuthRetryableFetchError', message: 'x', status: 504 } });
    await c.onReset();
    expect(c.resetError()).toBeNull();
    expect(c.resetDone()).toBe(true);
  });
});
