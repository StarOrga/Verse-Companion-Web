import { duelMetric, hiddenDuel, workedDuel } from './social-duel.testing';
import { duelBars, duelHeadline, formatDuelValue, hasHiddenValues, leadOf, metricTotal, unscoredReason } from './social-duel.types';

describe('social-duel.types', () => {
  it('reads the headline as the server scored it, hidden values or not', () => {
    expect(duelHeadline(workedDuel())).toEqual({ me: 11, friend: 9, lead: 'me' });
    expect(duelHeadline(hiddenDuel())).toEqual({ me: 11, friend: 9, lead: 'me' });
    expect(metricTotal(workedDuel())).toBe(10);
    expect(hasHiddenValues(workedDuel())).toBe(false);
    expect(hasHiddenValues(hiddenDuel())).toBe(true);
  });

  it('has no headline below three scored values', () => {
    expect(duelHeadline(workedDuel({ scored: 2, me: null, friend: null }))).toBeNull();
    expect(duelHeadline(workedDuel({ scored: 2, me: 4, friend: 0 }))).toBeNull();
  });

  it('knows who is ahead', () => {
    expect([leadOf(2, 1), leadOf(1, 2), leadOf(1, 1)]).toEqual(['me', 'friend', 'level']);
  });

  it('draws bars from two known values only', () => {
    expect(duelBars(duelMetric('refinery', { me: 6, friend: 9 }))).toEqual({ me: 67, friend: 100 });
    expect(duelBars(duelMetric('sales', { me: 1, friend: 1000 }))).toEqual({ me: 6, friend: 100 });
    expect(duelBars(duelMetric('downed_rate', { me: 0, friend: 0 }))).toEqual({ me: 0, friend: 0 });
    expect(duelBars(duelMetric('refinery', { friend: null }))).toBeNull();
    expect(duelBars(duelMetric('refinery', { friend: 9, friend_hidden: true }))).toBeNull();
    expect(duelBars(duelMetric('refinery', { status: 'below_minimum' }))).toBeNull();
  });

  it('never says why a hidden value was not scored', () => {
    expect(unscoredReason(duelMetric('refinery'))).toBeNull();
    expect(unscoredReason(duelMetric('refinery', { status: 'no_data' }))).toBe('no_data');
    expect(unscoredReason(duelMetric('refinery', { status: 'no_data', friend_hidden: true }))).toBe('not_comparable');
    expect(unscoredReason(duelMetric('refinery', { status: 'below_minimum', friend_hidden: true }))).toBe('not_comparable');
  });

  it('writes numbers the way the locale does', () => {
    expect(formatDuelValue('sales', 1_240_000, 'de-DE')).toBe('1.240.000');
    expect(formatDuelValue('sales', 1_240_000, 'en-US')).toBe('1,240,000');
    expect(formatDuelValue('downed_rate', 2, 'de-DE')).toBe('2,0');
    expect(formatDuelValue('success_rate', 88, 'en-US')).toBe('88%');
  });
});
