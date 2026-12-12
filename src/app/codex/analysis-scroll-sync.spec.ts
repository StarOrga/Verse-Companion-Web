import { analysisRails, canSyncAnalysis, monotonicAnchors, type SyncCard } from './analysis-scroll-sync';

// Column-local layout used throughout: the loadout has Bewaffnung + Raketen
// from 20 to 800, Schildgeneratoren from 812, Antrieb & Systeme from 1100,
// column 2000 high. Cards: Offensive 300, Verteidigung 400 (taller than the
// shield block, so it sticks out), Schiff 300.
const cards: SyncCard[] = [
  { natural: 20, height: 300, anchor: null },
  { natural: 332, height: 400, anchor: 812 },
  { natural: 744, height: 300, anchor: 1100 },
];

describe('analysisRails (#409, #459)', () => {
  it('starts each rail on its block and ends it where the next one starts', () => {
    const [off, def, ship] = analysisRails(cards, 2000, 12);
    // Offensive sticks from the column top until the missiles end (812 - 12).
    expect(off).toEqual({ top: 20, height: 780, stickOffset: 0, groupRest: 300 });
    // Verteidigung sticks out past 1100, so its rail is just the card.
    expect(def).toEqual({ top: 812, height: 400, stickOffset: 0, groupRest: 400 });
    // Schiff is pushed below it and runs to the column end.
    expect(ship).toEqual({ top: 1224, height: 776, stickOffset: 0, groupRest: 300 });
  });

  it('never lets a rail be shorter than its card nor two groups overlap', () => {
    const rails = analysisRails(cards, 2000, 12);
    rails.forEach((r, i) => expect(r.height).toBeGreaterThanOrEqual(cards[i].height));
    for (let i = 1; i < rails.length; i++) {
      expect(rails[i - 1].top + rails[i - 1].height + 12).toBeLessThanOrEqual(rails[i].top);
    }
  });

  it('keeps the rails inside the column', () => {
    const rails = analysisRails(cards, 1300, 12);
    expect(rails.map((r) => r.top)).toEqual([20, 588, 1000]);
    expect(rails[2].top + rails[2].height).toBe(1300);
    expect(rails[0].top + rails[0].height).toBe(576);
  });

  it('lets an un-anchored card ride under the one above', () => {
    const c: SyncCard[] = [cards[0], { ...cards[1], anchor: null }, cards[2]];
    const [off, def] = analysisRails(c, 2000, 12);
    // Both end so that Verteidigung still clears Antrieb (1100 - 12).
    expect(off).toEqual({ top: 20, height: 656, stickOffset: 0, groupRest: 712 });
    expect(def).toEqual({ top: 332, height: 756, stickOffset: 312, groupRest: 400 });
    expect(def.top + def.height).toBe(1088);
  });

  it('does not depend on the scroll position', () => {
    // The rails take only layout input, so they hold still while the page
    // scrolls; native sticky does the pinning (#459: no per-frame writes).
    expect(analysisRails.length).toBe(3);
  });
});

describe('canSyncAnalysis', () => {
  it('only syncs when the cards fit beside the loadout', () => {
    expect(canSyncAnalysis(cards, 2000, 12)).toBe(true);
    expect(canSyncAnalysis(cards, 1000, 12)).toBe(false);
    expect(canSyncAnalysis([], 2000, 12)).toBe(false);
  });
});

describe('monotonicAnchors', () => {
  it('drops an anchor that would run up the column', () => {
    expect(monotonicAnchors([null, 900, 400])).toEqual([null, 900, null]);
    expect(monotonicAnchors([null, 400, 900])).toEqual([null, 400, 900]);
  });
});
