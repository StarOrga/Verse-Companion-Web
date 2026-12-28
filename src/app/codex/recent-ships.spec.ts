import { RECENT_SHIPS_KEY, pushRecentShip } from './recent-ships';

const CONSENT = 'sc.consent';
const allow = (preferences: boolean) =>
  localStorage.setItem(CONSENT, JSON.stringify({ preferences, statistics: false, decidedAt: '2026-01-01T00:00:00Z' }));

describe('recently opened ships', () => {
  let before: string | null;
  beforeEach(() => {
    before = localStorage.getItem(CONSENT);
    localStorage.removeItem(RECENT_SHIPS_KEY);
  });
  afterEach(() => {
    localStorage.removeItem(RECENT_SHIPS_KEY);
    if (before === null) localStorage.removeItem(CONSENT);
    else localStorage.setItem(CONSENT, before);
  });

  it('are stored with the preferences consent only, and kept in memory without it', () => {
    allow(false);
    const list = pushRecentShip(['a'], 'b');
    expect(list).toEqual(['b', 'a']);
    expect(localStorage.getItem(RECENT_SHIPS_KEY)).toBeNull();
    allow(true);
    pushRecentShip([], 'a');
    expect(pushRecentShip([], 'b')).toEqual(['b', 'a']);
    expect(localStorage.getItem(RECENT_SHIPS_KEY)).toBe('["b","a"]');
  });
});
