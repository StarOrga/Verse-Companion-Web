import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { CodexSearchEngine } from '../codex/search/codex-search-engine';
import { SearchSignalsService } from '../codex/search/search-signals.service';
import { fakeSupabase } from '../testing/fake-supabase';
import { AnalyticsService } from './analytics.service';
import { ConsentService } from './consent.service';
import { RECENT_HISTORY_KEYS, RecentHistoryService } from './recent-history.service';

/** What somebody searched for and opened goes with the account (decision 2026-12-26); their work stays. */
describe('RecentHistoryService', () => {
  const user = signal<{ id: string } | null>(null);
  const KEPT = ['sc.merkliste.newsRead', 'sc.lang'];

  function setup(): CodexSearchEngine {
    TestBed.configureTestingModule({
      providers: [
        CodexSearchEngine,
        provideRouter([]),
        provideTranslateService(),
        fakeSupabase().provider,
        { provide: AuthService, useValue: { user, realUser: user } },
        { provide: AnalyticsService, useValue: { track: () => undefined, flags: signal({}), flagsPending: signal(false) } },
      ],
    });
    TestBed.inject(RecentHistoryService).init();
    return TestBed.inject(CodexSearchEngine);
  }
  const switchTo = (id: string | null) => {
    user.set(id ? { id } : null);
    TestBed.tick();
  };

  beforeEach(() => {
    localStorage.clear();
    user.set({ id: 'a' });
    TestBed.inject(ConsentService).setPreferences(true);
    TestBed.resetTestingModule();
  });
  afterEach(() => localStorage.clear());

  for (const [how, next] of [['a sign-out', null], ['an account switch', 'b']] as const) {
    it(`forgets searches and opened pages on ${how}, in storage and in memory`, () => {
      const engine = setup();
      const opened = TestBed.inject(SearchSignalsService);
      engine.remember('gladius');
      opened.recordOpen('ship', 'AEGS_Gladius');
      for (const key of [...RECENT_HISTORY_KEYS, ...KEPT]) if (!localStorage.getItem(key)) localStorage.setItem(key, '["x"]');
      TestBed.tick();
      expect(engine.recent()).toEqual(['gladius']);

      switchTo(next);
      expect(RECENT_HISTORY_KEYS.filter((k) => localStorage.getItem(k) !== null)).toEqual([]);
      expect(engine.recent()).toEqual([]);
      expect(opened.recentOpened()).toEqual([]);
      expect(KEPT.filter((k) => localStorage.getItem(k) === null)).toEqual([]);
    });
  }

  it('keeps them through the first sign-in and a token refresh', () => {
    user.set(null);
    const engine = setup();
    engine.remember('gladius');
    switchTo('a');
    switchTo('a');
    expect(engine.recent()).toEqual(['gladius']);
    expect(localStorage.getItem('sc.codex.recentSearches')).toContain('gladius');
  });

  it('writes a search to the device only with the preferences consent', () => {
    localStorage.clear();
    const engine = setup();
    engine.remember('gladius');
    expect(engine.recent()).toEqual(['gladius']);
    expect(localStorage.getItem('sc.codex.recentSearches')).toBeNull();
  });
});
