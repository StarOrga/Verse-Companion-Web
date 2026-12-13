import { POSTER_SLOTS, POSTER_STEP_MS, pagePosterSlot, posterClock, posterFile, posterSlotAt, posterUrl, resetPagePosterSlot } from './body-posters';

describe('body posters', () => {
  afterEach(() => resetPagePosterSlot());

  it('gives every slot its own engine clock, 19 s apart', () => {
    expect(posterClock(0)).toBe(0);
    expect(posterClock(3)).toBe(3 * POSTER_STEP_MS);
    expect(new Set(Array.from({ length: POSTER_SLOTS }, (_, i) => posterClock(i))).size).toBe(POSTER_SLOTS);
  });

  it('turns to the next slot every minute and wraps after the last', () => {
    expect(posterSlotAt(0)).toBe(0);
    expect(posterSlotAt(59_999)).toBe(0);
    expect(posterSlotAt(60_000)).toBe(1);
    expect(posterSlotAt(POSTER_SLOTS * 60_000)).toBe(0);
  });

  it('keeps one slot per page load, so the CSS poster and the engine agree', () => {
    const first = pagePosterSlot();
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(POSTER_SLOTS);
    expect(pagePosterSlot()).toBe(first);
    resetPagePosterSlot(4);
    expect(pagePosterSlot()).toBe(4);
  });

  it('names the baked files root-relative under planet/bodies/posters', () => {
    expect(posterFile('arccorp', 2)).toBe('arccorp-2.webp');
    expect(posterUrl('crusader', 5)).toBe('/planet/bodies/posters/crusader-5.webp');
  });
});
