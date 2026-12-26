import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import posthog, { PostHog } from 'posthog-js';
import { AnalyticsService } from '../analytics.service';
import { ConsentService } from '../consent.service';

/**
 * Turning statistics off has to stop the real library, not a double of it: posthog-js clears its own opt-out in
 * `reset()`, so the order of the two calls decides whether web vitals and heatmaps keep being sent.
 */
describe('AnalyticsService opt-out with the real posthog-js', () => {
  let svc: AnalyticsService;
  let consent: ConsentService;
  let client: PostHog;
  let sent: string[];
  let instance = 0;

  const phKeys = () => Object.keys(localStorage).filter((k) => k.startsWith('ph_'));

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    svc = TestBed.inject(AnalyticsService);
    consent = TestBed.inject(ConsentService);
    consent.setStatistics(true);
    sent = [];
    client = posthog.init(
      `phc_optout_${++instance}`,
      {
        // Nothing leaves the test: every event is recorded and dropped here.
        api_host: location.origin,
        persistence: 'localStorage',
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        opt_out_useragent_filter: true, // headless Chromium counts as a bot, whose events are dropped
        before_send: (e) => {
          if (e) sent.push(e.event);
          return null;
        },
      },
      `optout${instance}`,
    );
    (svc as unknown as { client: PostHog }).client = client;
  });

  afterEach(() => {
    client.opt_out_capturing();
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  it('stops capturing for good and leaves no analytics state behind', () => {
    svc.identify('hash-a', 'viewer');
    client.capture('$web_vitals');
    expect(sent).toContain('$web_vitals');

    sent.length = 0;
    consent.setStatistics(false);
    (svc as unknown as { disable(): void }).disable();

    expect(client.is_capturing()).toBe(false);
    client.capture('$web_vitals');
    client.capture('$$heatmap');
    expect(sent).toEqual([]);
    expect(phKeys()).toEqual([]);
  });

  it('keeps the opt-out when the identity is reset first or afterwards', () => {
    svc.identify('hash-a', 'viewer');
    consent.setStatistics(false);
    svc.resetIdentity();
    expect(client.is_capturing()).toBe(false);
    (svc as unknown as { disable(): void }).disable();
    svc.resetIdentity();
    expect(client.is_capturing()).toBe(false);
  });

  it('keeps capturing after a sign-out while consent holds', () => {
    svc.identify('hash-a', 'viewer');
    svc.resetIdentity();
    expect(client.is_capturing()).toBe(true);
  });

  it('captures again after consent is given back', async () => {
    consent.setStatistics(false);
    (svc as unknown as { disable(): void }).disable();
    consent.setStatistics(true);
    await (svc as unknown as { enable(): Promise<void> }).enable();
    expect(client.is_capturing()).toBe(true);
  });
});
