import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { WritableSignal, signal } from '@angular/core';
import { AnalyticsService } from './analytics.service';
import { BETA_STORAGE_KEY, BETA_SWITCHES, BetaService, betaAreaOf } from './beta.service';

describe('BetaService', () => {
  let flags: WritableSignal<Record<string, boolean | string>>;
  let track: Mock;
  let pending: boolean;

  function create(): BetaService {
    TestBed.configureTestingModule({
      providers: [{ provide: AnalyticsService, useValue: { flags: () => flags(), flagsPending: () => pending, track } }],
    });
    return TestBed.inject(BetaService);
  }

  beforeEach(() => {
    localStorage.removeItem(BETA_STORAGE_KEY);
    localStorage.removeItem('sc.verse.beta');
    flags = signal<Record<string, boolean | string>>({});
    pending = false;
    track = vi.fn().mockName('track');
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem(BETA_STORAGE_KEY);
    localStorage.removeItem('sc.verse.beta');
  });

  it('runs Verse, Codex/HQ and the page frame for everyone and offers no switch for them', () => {
    const svc = create();
    expect(svc.state()).toEqual({ verse: true, codex: true, shell: true, feedback: false });
    expect(BETA_SWITCHES).toEqual(['feedback']);
  });

  it('ignores a stored opt-out of a live area and never writes a new one', () => {
    localStorage.setItem(BETA_STORAGE_KEY, JSON.stringify({ verse: false, codex: false, shell: false, feedback: true }));
    localStorage.setItem('sc.verse.beta', JSON.stringify({ news: false }));
    const svc = create();
    expect(svc.state()).toEqual({ verse: true, codex: true, shell: true, feedback: true });
    svc.toggle('shell');
    expect(svc.isEnabled('shell')()).toBe(true);
    expect(track).not.toHaveBeenCalled();
    svc.set('feedback', false);
    expect(JSON.parse(localStorage.getItem(BETA_STORAGE_KEY) ?? '{}')).toEqual({ feedback: false });
    expect(localStorage.getItem('sc.verse.beta')).toBeNull();
  });

  it('turns a live area off by its kill switch only, and never waits for it', () => {
    pending = true;
    const svc = create();
    for (const area of ['verse', 'codex', 'shell'] as const) expect(svc.isPending(area)(), area).toBe(false);
    expect(svc.isPending('feedback')()).toBe(true);
    flags.set({ 'beta-verse': false, 'beta-shell': true });
    expect(svc.state()).toEqual({ verse: false, codex: true, shell: true, feedback: false });
    expect(svc.locked().verse).toBe(true);
  });

  it('keeps Feedback am Ort off by default, per person, and persists the choice', () => {
    const svc = create();
    expect(svc.state().feedback).toBe(false);
    svc.toggle('feedback');
    expect(svc.state().feedback).toBe(true);
    expect(track).toHaveBeenCalledWith('settings:beta_toggle', { area: 'feedback', enabled: true });
    TestBed.resetTestingModule();
    expect(create().state().feedback).toBe(true);
  });

  it('in beta: a flag true is the default, the own choice wins, a flag false is a kill switch', () => {
    const svc = create();
    flags.set({ 'beta-feedback': true });
    expect(svc.state().feedback).toBe(true);
    svc.set('feedback', false);
    expect(svc.state().feedback).toBe(false);
    svc.set('feedback', true);
    flags.set({ 'beta-feedback': false });
    expect(svc.state().feedback).toBe(false);
    expect(svc.locked().feedback).toBe(true);
  });

  it('survives corrupt storage', () => {
    localStorage.setItem(BETA_STORAGE_KEY, '{not json');
    expect(create().state()).toEqual({ verse: true, codex: true, shell: true, feedback: false });
  });
});

describe('betaAreaOf', () => {
  it('names no nav item while none is in beta', () => {
    for (const url of ['/verse', '/verse/patches/4.3?x=1', '/codex/ship/aegs_gladius?v=abc', '/hq/hangar', '/admin']) {
      expect(betaAreaOf(url), url).toBeNull();
    }
  });
});
