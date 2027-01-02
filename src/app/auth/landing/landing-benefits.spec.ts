import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { BENEFITS, BENEFIT_LANES, pickBenefits } from './landing-benefits';

/** Small seeded generator, so a failing round can be replayed. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

/** `count` visits in a row on one browser. */
function visits(count: number, seed: number) {
  const random = seeded(seed);
  let seen: readonly string[] = [];
  return Array.from({ length: count }, () => {
    const pick = pickBenefits(seen, random);
    seen = pick.seen;
    return pick.shown;
  });
}

const SEEDS = Array.from({ length: 60 }, (_, i) => i * 7919 + 1);

describe('landing benefits', () => {
  it('is a pool of 30, ten in each lane, with a text and a reader in German and English', () => {
    expect(BENEFITS.length).toBe(30);
    expect(new Set(BENEFITS.map((b) => b.id)).size).toBe(30);
    for (const lane of BENEFIT_LANES) expect(BENEFITS.filter((b) => b.lane === lane).length).toBe(10);
    for (const table of [de, en]) {
      const { perks, for: readers } = table.auth.landing as { perks: Record<string, string>; for: Record<string, string> };
      expect(Object.keys(perks).sort()).toEqual(BENEFITS.map((b) => b.id).sort());
      expect(Object.keys(readers).sort()).toEqual([...new Set(BENEFITS.map((b) => b.audience))].sort());
    }
  });

  it('covers patch, news and the data from the game in its first lane', () => {
    const topics = new Set(BENEFITS.filter((b) => b.lane === 'pulse').map((b) => b.topic));
    expect([...topics].sort()).toEqual(['gameData', 'news', 'patch']);
  });

  it('never shows two benefits for the same reader or about the same topic', () => {
    for (const seed of SEEDS) {
      for (const shown of visits(25, seed)) {
        expect(shown.length).toBe(3);
        expect(new Set(shown.map((b) => b.audience)).size).toBe(3);
        expect(new Set(shown.map((b) => b.topic)).size).toBe(3);
      }
    }
  });

  it('tells about the patch, the news or the game data at every visit', () => {
    for (const shown of visits(20, 5)) expect(shown.filter((b) => b.lane === 'pulse').length).toBe(1);
  });

  it('works through the whole pool in ten visits before one comes back', () => {
    for (const seed of SEEDS) {
      const ids = visits(10, seed).flatMap((shown) => shown.map((b) => b.id));
      expect(new Set(ids).size).toBe(30);
    }
  });

  it('never repeats a benefit of the visit before, not even where a new round begins', () => {
    for (const seed of SEEDS) {
      const all = visits(45, seed);
      for (let i = 1; i < all.length; i++) {
        const before = new Set(all[i - 1].map((b) => b.id));
        expect(all[i].filter((b) => before.has(b.id))).toEqual([]);
      }
    }
  });

  it('forgets ids it no longer knows', () => {
    const pick = pickBenefits(['gone', 'stability'], seeded(3));
    expect(pick.seen).not.toContain('gone');
    expect(pick.seen[0]).toBe('stability');
    expect(pick.seen.length).toBe(4);
  });
});
