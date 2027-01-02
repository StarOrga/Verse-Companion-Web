import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../environments/environment';
import { AnalyticsService, FLAGS_TIMEOUT_MS, pageviewUrl, scrubPageUrls } from './analytics.service';
import { ConsentService } from './consent.service';

/**
 * The shipped environments now carry the public PostHog project key (#139), so
 * these specs pin two contracts: a key is configured (EU region), and nothing
 * is captured or loaded until the user opts into the `statistics` category.
 * The original "inert until configured" path is still covered by temporarily
 * blanking the key — none of these specs actually load posthog-js.
 */
describe('AnalyticsService', () => {
  let svc: AnalyticsService;
  let consent: ConsentService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [AnalyticsService, ConsentService, provideRouter([])],
    });
    svc = TestBed.inject(AnalyticsService);
    consent = TestBed.inject(ConsentService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('ships with the public PostHog project key configured (EU)', () => {
    expect(environment.posthog.key).toMatch(/^phc_/);
    expect(environment.posthog.host).toBe('/ingest');
    expect(environment.posthog.uiHost).toBe('https://eu.posthog.com');
  });

  it('track() does nothing without statistics consent', () => {
    consent.essentialOnly();
    expect(() => svc.track('auth:user_sign_out')).not.toThrow();
    expect(Object.keys(localStorage).some((k) => k.startsWith('ph_'))).toBe(false);
  });

  it('captureException() sends nothing without statistics consent', () => {
    consent.essentialOnly();
    const fake = {
      captureException: vi.fn().mockName("PostHog.captureException")
    };
    (svc as unknown as { client: unknown }).client = fake;
    svc.captureException(new Error('probe'), { handled: false });
    expect(fake.captureException).not.toHaveBeenCalled();
  });

  it('init() stays inert without statistics consent, even with a key configured', () => {
    consent.essentialOnly();
    expect(() => svc.init()).not.toThrow();
    TestBed.flushEffects();
    // Consent is off, so the effect never opens the library — nothing loaded.
    expect(Object.keys(localStorage).some((k) => k.startsWith('ph_'))).toBe(false);
  });

  it('flagsPending settles after the upper bound when PostHog never answers', fakeAsync(() => {
    consent.acceptAll();
    expect(svc.flagsPending()).toBe(true);
    // What enable() does first; the library itself is not loaded here.
    (svc as unknown as { armFlagsTimeout(): void }).armFlagsTimeout();
    tick(FLAGS_TIMEOUT_MS - 1);
    expect(svc.flagsPending()).toBe(true);
    tick(1);
    expect(svc.flagsPending()).toBe(false);
  }));

  it('flagsPending is false without statistics consent', () => {
    consent.essentialOnly();
    expect(svc.flagsPending()).toBe(false);
  });

  it('is a no-op when no key is configured, even with consent granted', () => {
    const originalKey = environment.posthog.key;
    environment.posthog.key = '';
    try {
      consent.acceptAll();
      expect(() => svc.init()).not.toThrow();
      TestBed.flushEffects();
      // Empty key short-circuits init() before any effect is registered.
      expect(Object.keys(localStorage).some((k) => k.startsWith('ph_'))).toBe(false);
    } finally {
      environment.posthog.key = originalKey;
    }
  });
});

/**
 * PostHog derives `$host`/`$pathname` from `$current_url`; a relative path
 * yields an empty host and Web Analytics drops the pageview. These pin the
 * `$current_url` sent for a route to an absolute URL, query/fragment stripped.
 */
describe('pageviewUrl', () => {
  it('prefixes the origin so PostHog can derive a non-empty $host', () => {
    expect(pageviewUrl('/codex/ships', 'https://sc-companion.vercel.app')).toBe(
      'https://sc-companion.vercel.app/codex/ships',
    );
  });

  it('drops the query string and fragment', () => {
    expect(pageviewUrl('/verse/news?channel=rsi#top', 'https://sc-companion.vercel.app')).toBe(
      'https://sc-companion.vercel.app/verse/news',
    );
  });

  it('handles the root path', () => {
    expect(pageviewUrl('/', 'https://sc-companion.vercel.app')).toBe('https://sc-companion.vercel.app/');
  });

  it('masks share-link bearer tokens so they never reach PostHog', () => {
    const token = 'a'.repeat(64);
    expect(pageviewUrl(`/shared/loadout/${token}?x=1#y`, 'https://sc-companion.vercel.app')).toBe(
      'https://sc-companion.vercel.app/shared/loadout/:token',
    );
    expect(pageviewUrl(`/hangar/shared/${token}`, 'https://sc-companion.vercel.app')).toBe(
      'https://sc-companion.vercel.app/hangar/shared/:token',
    );
    // Ordinary routes are untouched.
    expect(pageviewUrl('/hangar/ship/42', 'https://sc-companion.vercel.app')).toBe(
      'https://sc-companion.vercel.app/hangar/ship/42',
    );
  });

  it('produces a URL whose parsed host is non-empty (the actual regression)', () => {
    expect(new URL(pageviewUrl('/verse/gallery', 'https://sc-companion.vercel.app')).host).toBe(
      'sc-companion.vercel.app',
    );
  });
});

describe('scrubPageUrls', () => {
  const O = 'https://sc-companion.vercel.app';
  it('cuts the address the library adds to every event, also where it stores it as the first one', () => {
    const e = scrubPageUrls({ properties: { $current_url: `${O}/hq/session#ABCD2345`, $referrer: 'https://example.org/?q=1', n: 1 }, $set_once: { $initial_current_url: `${O}/login?redirect=%2Fhq%2Fsession%23ABCD2345` } }, O);
    expect(e).toEqual({ properties: { $current_url: `${O}/hq/session`, $referrer: 'https://example.org/?q=1', n: 1 }, $set_once: { $initial_current_url: `${O}/login` } });
  });
  it('joins the heatmap points of one page', () => {
    const e = scrubPageUrls({ properties: { $heatmap_data: { [`${O}/a?x=1`]: [1], [`${O}/a#y`]: [2], [`${O}/b`]: [3] } } }, O);
    expect(e.properties.$heatmap_data as unknown).toEqual({ [`${O}/a`]: [1, 2], [`${O}/b`]: [3] });
  });
  it('lets a dropped event stay dropped', () => {
    expect(scrubPageUrls(null, O)).toBeNull();
  });
});
