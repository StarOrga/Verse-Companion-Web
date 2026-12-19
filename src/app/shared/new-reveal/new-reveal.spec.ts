import { REVEAL_PHASE_MS, isUnseen, newestAt, planReveal } from './new-reveal';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

describe('isUnseen', () => {
  it('on a first visit counts what the window holds', () => {
    expect(isUnseen(ago(2), null, NOW)).toBe(true);
    expect(isUnseen(ago(20), null, NOW)).toBe(false);
  });

  it('after a visit counts only what is newer than the mark', () => {
    const seen = NOW - 3 * DAY;
    expect(isUnseen(ago(1), seen, NOW)).toBe(true);
    expect(isUnseen(ago(4), seen, NOW)).toBe(false);
  });

  it('never counts a missing, malformed or far-future date', () => {
    expect(isUnseen(null, null, NOW)).toBe(false);
    expect(isUnseen('nope', null, NOW)).toBe(false);
    expect(isUnseen(new Date(NOW + 3 * DAY).toISOString(), null, NOW)).toBe(false);
  });
});

describe('newestAt', () => {
  it('returns the newest parsable date, null without one', () => {
    expect(newestAt([ago(3), null, ago(1), 'x'])).toBe(NOW - DAY);
    expect(newestAt([null, undefined])).toBeNull();
  });
});

describe('planReveal', () => {
  it('announces each non-empty phase in turn and staggers the rest after them', () => {
    const plan = planReveal(['a', 'b', 'c', 'd'], [
      { key: 'one', ids: ['b'] },
      { key: 'empty', ids: [] },
      { key: 'two', ids: ['b', 'c'] },
    ])!;
    expect(plan.words).toEqual([
      { key: 'one', at: 0, count: 1 },
      { key: 'two', at: REVEAL_PHASE_MS, count: 1 },
    ]);
    expect([...plan.marked].sort()).toEqual(['b', 'c']);
    expect(plan.delays.get('a')!).toBeGreaterThanOrEqual(2 * REVEAL_PHASE_MS);
    expect(plan.total).toBeGreaterThan(plan.delays.get('d')!);
  });

  it('without stageRest leaves the rest alone and plays nothing when no phase has items', () => {
    const plan = planReveal(['a', 'b'], [{ key: 'one', ids: ['a'] }], { stageRest: false })!;
    expect(plan.delays.has('b')).toBe(false);
    expect(planReveal(['a'], [{ key: 'one', ids: [] }], { stageRest: false })).toBeNull();
    expect(planReveal([], [{ key: 'one', ids: ['a'] }])).toBeNull();
  });
});
