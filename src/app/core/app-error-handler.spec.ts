import type { Mock, MockedObject } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AnalyticsService } from './analytics.service';
import { AppErrorHandler, isDeferLoadError, redactErrorText } from './app-error-handler';
import { RouteLoadRecoveryService } from './route-load-recovery.service';
import { ConsentService } from './consent.service';

describe('AppErrorHandler', () => {
  let handler: AppErrorHandler;
  let consent: ConsentService;
  let fakeClient: MockedObject<{ captureException: (e: Error, p?: unknown) => void }>;

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'error').mockReturnValue(undefined as never);
    TestBed.configureTestingModule({
      providers: [AppErrorHandler, AnalyticsService, ConsentService, provideRouter([])],
    });
    handler = TestBed.inject(AppErrorHandler);
    consent = TestBed.inject(ConsentService);
    fakeClient = {
      captureException: vi.fn().mockName("PostHog.captureException")
    };
    // Pretend posthog-js finished loading without actually loading it.
    (TestBed.inject(AnalyticsService) as unknown as { client: unknown }).client = fakeClient;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('logs every unhandled error with the route', () => {
    consent.essentialOnly();
    const err = new Error('probe');
    handler.handleError(err);
    expect(console.error).toHaveBeenCalledTimes(1);
    const args = vi.mocked((console.error as Mock)).mock.lastCall!;
    expect(args[0]).toBe('[app] unhandled error');
    expect((args[1] as { error: unknown }).error).toBe(err);
    expect(typeof (args[1] as { route: unknown }).route).toBe('string');
  });

  it('sends nothing to PostHog without statistics consent', () => {
    consent.essentialOnly();
    handler.handleError(new Error('probe'));
    expect(fakeClient.captureException).not.toHaveBeenCalled();
  });

  it('with consent sends one redacted $exception per distinct error', () => {
    consent.acceptAll();
    handler.handleError(new Error('probe at https://x.test/a?token=1'));
    handler.handleError(new Error('probe at https://x.test/a?token=1'));
    expect(fakeClient.captureException).toHaveBeenCalledTimes(1);
    const [sent, props] = vi.mocked(fakeClient.captureException).mock.lastCall!;
    expect(sent.message).toBe('probe at https://x.test/a');
    expect((props as Record<string, unknown>)['handled']).toBe(false);
  });

  it('stops after 10 distinct errors per session', () => {
    consent.acceptAll();
    for (let i = 0; i < 15; i++) handler.handleError(new Error(`e${i}`));
    expect(fakeClient.captureException).toHaveBeenCalledTimes(10);
  });

  describe('the "ResizeObserver loop" browser notice (#563)', () => {
    const completed = 'ResizeObserver loop completed with undelivered notifications.';
    const limit = 'ResizeObserver loop limit exceeded';

    it.each([
      completed,
      limit,
      `Uncaught ${limit}`,
      `Uncaught Error: ${completed}`,
      `Error: ${completed}`,
      `An ErrorEvent with no error occurred. See Error.cause for details: ${completed}`,
    ])('logs but never sends: %s', (message) => {
      consent.acceptAll();
      const err = new Error(message);
      handler.handleError(err);
      handler.handleError(message);
      expect(console.error).toHaveBeenCalledTimes(2);
      const [label, ctx] = vi.mocked(console.error as Mock).mock.calls[0];
      expect(label).toBe('[app] unhandled error');
      expect((ctx as { error: unknown }).error).toBe(err);
      expect(fakeClient.captureException).not.toHaveBeenCalled();
    });

    it('takes none of the 10 report slots', () => {
      consent.acceptAll();
      handler.handleError(new Error(completed));
      handler.handleError(new Error(limit));
      for (let i = 0; i < 10; i++) handler.handleError(new Error(`e${i}`));
      expect(fakeClient.captureException).toHaveBeenCalledTimes(10);
    });

    it.each([
      "Failed to construct 'ResizeObserver': parameter 1 is not of type 'Function'.",
      'ResizeObserver is not defined',
      `Chart failed after ${limit}`,
      `${limit} while drawing the chart`,
    ])('still sends a real error: %s', (message) => {
      consent.acceptAll();
      handler.handleError(new Error(message));
      expect(fakeClient.captureException).toHaveBeenCalledTimes(1);
      expect(vi.mocked(fakeClient.captureException).mock.lastCall![0].message).toBe(message);
    });
  });

  it('never throws, even when the analytics service does', () => {
    consent.acceptAll();
    fakeClient.captureException.mockImplementation(() => {
      throw new Error('posthog exploded');
    });
    expect(() => handler.handleError(new Error('probe'))).not.toThrow();
  });
});

describe('AppErrorHandler — failed @defer chunks (#367)', () => {
  let handler: AppErrorHandler;
  let consent: ConsentService;
  let recover: Mock;
  let fakeClient: MockedObject<{ captureException: (e: Error, p?: unknown) => void }>;

  /** Angular's production NG0750: only the code, no cause in the message. */
  const ng0750 = (): Error => Object.assign(new Error('NG0750'), { code: -750 });

  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(console, 'error').mockReturnValue(undefined as never);
    recover = vi.fn().mockReturnValue('reloading');
    TestBed.configureTestingModule({
      providers: [
        AppErrorHandler,
        AnalyticsService,
        ConsentService,
        provideRouter([]),
        { provide: RouteLoadRecoveryService, useValue: { recoverFromStaleChunk: recover } },
      ],
    });
    handler = TestBed.inject(AppErrorHandler);
    consent = TestBed.inject(ConsentService);
    fakeClient = { captureException: vi.fn() };
    (TestBed.inject(AnalyticsService) as unknown as { client: unknown }).client = fakeClient;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('recognises NG0750 by code and by its dev message, nothing else', () => {
    expect(isDeferLoadError(ng0750())).toBe(true);
    expect(
      isDeferLoadError(
        new Error('Loading dependencies for `@defer` block failed … Failed to fetch dynamically imported module: /chunk-A.js'),
      ),
    ).toBe(true);
    expect(isDeferLoadError(new Error('Failed to fetch dynamically imported module: /chunk-A.js'))).toBe(false);
    expect(isDeferLoadError(new Error('probe'))).toBe(false);
    expect(isDeferLoadError(null)).toBe(false);
  });

  it('triggers the stale-chunk recovery with the shell notice and reports it as handled', () => {
    consent.acceptAll();
    handler.handleError(ng0750());
    expect(recover).toHaveBeenCalledTimes(1);
    expect(recover).toHaveBeenCalledWith({ notice: true });
    const [, props] = vi.mocked(fakeClient.captureException).mock.lastCall!;
    expect((props as Record<string, unknown>)['handled']).toBe(true);
  });

  it('never triggers the recovery for any other error', () => {
    handler.handleError(new Error('probe'));
    handler.handleError(new Error('Failed to fetch dynamically imported module: /chunk-A.js'));
    expect(recover).not.toHaveBeenCalled();
  });
});

describe('redactErrorText', () => {
  it('drops query strings and masks share-link tokens', () => {
    expect(redactErrorText('GET https://x.test/shared/loadout/abc?token=1 failed')).toBe(
      'GET https://x.test/shared/loadout/:token failed',
    );
    expect(redactErrorText('at /hangar/shared/xyz/ship')).toBe('at /hangar/shared/:token/ship');
  });

  it('masks Bearer tokens, JWTs and e-mail addresses', () => {
    const out = redactErrorText('Authorization: Bearer eyJhbGciOi.eyJzdWIi.sig by user@example.com');
    expect(out).not.toContain('eyJ');
    expect(out).not.toContain('user@example.com');
    expect(redactErrorText('token eyJa.eyJb.c here')).toBe('token *** here');
  });

  it('caps the text at 500 characters', () => {
    expect(redactErrorText('x'.repeat(900)).length).toBe(500);
  });
});
