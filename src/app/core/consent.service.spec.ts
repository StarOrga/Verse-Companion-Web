import { TestBed } from '@angular/core/testing';
import { ConsentService } from './consent.service';

/**
 * ConsentService reads localStorage in a field initializer, so every case must
 * seed storage BEFORE TestBed.inject constructs the service.
 */
function makeService(): ConsentService {
  TestBed.configureTestingModule({ providers: [ConsentService] });
  return TestBed.inject(ConsentService);
}

describe('ConsentService', () => {
  beforeEach(() => localStorage.clear());

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
  });

  describe('undecided visitor', () => {
    it('is not decided and denies both opt-in categories', () => {
      const svc = makeService();
      expect(svc.decided()).toBe(false);
      expect(svc.preferencesAllowed()).toBe(false);
      expect(svc.statisticsAllowed()).toBe(false);
    });
  });

  describe('acceptAll', () => {
    it('allows preferences and statistics', () => {
      const svc = makeService();
      svc.acceptAll();
      expect(svc.decided()).toBe(true);
      expect(svc.preferencesAllowed()).toBe(true);
      expect(svc.statisticsAllowed()).toBe(true);
    });
  });

  describe('essentialOnly', () => {
    it('denies both categories but counts as a decision', () => {
      const svc = makeService();
      svc.essentialOnly();
      expect(svc.decided()).toBe(true);
      expect(svc.preferencesAllowed()).toBe(false);
      expect(svc.statisticsAllowed()).toBe(false);
    });
  });

  describe('setStatistics', () => {
    it('toggles statistics without touching preferences', () => {
      const svc = makeService();
      svc.acceptAll();
      svc.setStatistics(false);
      expect(svc.statisticsAllowed()).toBe(false);
      expect(svc.preferencesAllowed()).toBe(true);
    });

    it('purges PostHog localStorage keys when declined', () => {
      const svc = makeService();
      localStorage.setItem('ph_phc_test_posthog', '{"distinct_id":"abc"}');
      localStorage.setItem('sc.lang', 'de');
      svc.setStatistics(false);
      expect(localStorage.getItem('ph_phc_test_posthog')).toBeNull();
      // essential keys are never touched
      expect(localStorage.getItem('sc.lang')).toBe('de');
    });
  });

  describe('setPreferences', () => {
    it('purges preference keys when declined, leaving statistics consent intact', () => {
      const svc = makeService();
      svc.acceptAll();
      localStorage.setItem('verse-companion.news.favorites', '["a"]');
      svc.setPreferences(false);
      expect(localStorage.getItem('verse-companion.news.favorites')).toBeNull();
      expect(svc.statisticsAllowed()).toBe(true);
    });

    it('purges the pre-rename sc-companion.* twins too', () => {
      const svc = makeService();
      svc.acceptAll();
      const legacy = [
        'sc-companion.news.channels',
        'sc-companion.news.favorites',
        'sc-companion.news.watched',
        'sc-companion.upcoming.favorites',
        'sc-companion.upcoming.baseline',
      ];
      for (const k of legacy) localStorage.setItem(k, 'x');
      svc.setPreferences(false);
      for (const k of legacy) expect(localStorage.getItem(k), k).toBeNull();
    });

    it('purges what was read and which entries have played', () => {
      const svc = makeService();
      svc.acceptAll();
      const keys = ['sc.merkliste.newsRead', 'sc.entry.seen'];
      for (const k of keys) localStorage.setItem(k, '[]');
      svc.setPreferences(false);
      for (const k of keys) expect(localStorage.getItem(k), k).toBeNull();
    });

    // The 2026-09-04 rethink stopped writing these four; they were never
    // registered, so before #518 a decline left them behind forever.
    it('purges the retired admin-feedback keys when declined', () => {
      const svc = makeService();
      svc.acceptAll();
      const retired = [
        'sc.adminFeedback.view',
        'sc.adminFeedback.handled',
        'sc.adminFeedback.workflowScope',
        'sc.adminFeedback.workflowKind',
      ];
      for (const key of retired) localStorage.setItem(key, 'stale');
      svc.setPreferences(false);
      for (const key of retired) expect(localStorage.getItem(key)).toBeNull();
    });
  });

  describe('a decision made in another tab', () => {
    const decide = (value: object | null) => {
      if (value) localStorage.setItem('sc.consent', JSON.stringify(value));
      else localStorage.clear();
      window.dispatchEvent(new StorageEvent('storage', { key: value ? 'sc.consent' : null, storageArea: localStorage }));
    };

    it('takes a withdrawal over and purges what this tab stored', () => {
      const svc = makeService();
      svc.acceptAll();
      localStorage.setItem('sc.entry.seen', '[]');
      localStorage.setItem('ph_phc_test_posthog', '{}');
      decide({ preferences: false, statistics: false, decidedAt: '' });
      expect(svc.preferencesAllowed()).toBe(false);
      expect(svc.statisticsAllowed()).toBe(false);
      expect(localStorage.getItem('sc.entry.seen')).toBeNull();
      expect(localStorage.getItem('ph_phc_test_posthog')).toBeNull();
    });

    it('takes a grant over without touching what is stored', () => {
      const svc = makeService();
      localStorage.setItem('sc.entry.seen', '[]');
      decide({ preferences: true, statistics: true, decidedAt: '' });
      expect(svc.statisticsAllowed()).toBe(true);
      expect(localStorage.getItem('sc.entry.seen')).toBe('[]');
    });

    it('counts a cleared storage as no consent', () => {
      const svc = makeService();
      svc.acceptAll();
      decide(null);
      expect(svc.decided()).toBe(false);
      expect(svc.statisticsAllowed()).toBe(false);
    });

    it('ignores other keys', () => {
      const svc = makeService();
      svc.acceptAll();
      localStorage.removeItem('sc.consent');
      window.dispatchEvent(new StorageEvent('storage', { key: 'sc.lang', storageArea: localStorage }));
      expect(svc.statisticsAllowed()).toBe(true);
    });
  });

  describe('persistence', () => {
    it('restores a stored decision', () => {
      localStorage.setItem(
        'sc.consent',
        JSON.stringify({ preferences: true, statistics: true, decidedAt: '2026-01-01T00:00:00Z' }),
      );
      const svc = makeService();
      expect(svc.decided()).toBe(true);
      expect(svc.preferencesAllowed()).toBe(true);
      expect(svc.statisticsAllowed()).toBe(true);
    });

    it('treats a pre-#139 decision (no statistics field) as statistics-denied', () => {
      localStorage.setItem(
        'sc.consent',
        JSON.stringify({ preferences: true, decidedAt: '2026-01-01T00:00:00Z' }),
      );
      const svc = makeService();
      expect(svc.decided()).toBe(true);
      expect(svc.preferencesAllowed()).toBe(true);
      expect(svc.statisticsAllowed()).toBe(false);
    });

    it('ignores malformed stored state', () => {
      localStorage.setItem('sc.consent', 'not json');
      const svc = makeService();
      expect(svc.decided()).toBe(false);
    });
  });
});
