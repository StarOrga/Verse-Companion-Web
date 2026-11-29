import type { VersePoint } from '../data/verse.models';
import {
  FALLBACK_POINTS,
  badgeQuery,
  communityLevels,
  guidedStarIndex,
  isLiveDay,
  parseBadge,
  hashSeed,
  lightRank,
  litIndices,
  mulberry32,
  starTask,
  supernovaPoints,
  symmetricLightOrder,
  taskLink,
} from './starmap.model';

describe('starmap model', () => {
  // Outline order: nose, right wing, right tail, tail, left tail, left wing, spine.
  const ship: VersePoint[] = [
    [0.5, 0.05],
    [0.9, 0.5],
    [0.7, 0.9],
    [0.5, 0.95],
    [0.3, 0.9],
    [0.1, 0.5],
    [0.5, 0.5],
  ];

  it('lights the axis first, then mirrored pairs from the inside out', () => {
    const order = symmetricLightOrder(ship);
    expect(order.slice(0, 3).sort()).toEqual([0, 3, 6]);
    expect(order.slice(3, 5).sort()).toEqual([2, 4]);
    expect(order.slice(5, 7).sort()).toEqual([1, 5]);
  });

  it('never lights along the outline', () => {
    expect(symmetricLightOrder(ship)).not.toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('every even lit count of the pair phase is mirror-balanced', () => {
    for (const count of [5, 7]) {
      const lit = litIndices(ship, count);
      const left = [...lit].filter((i) => ship[i][0] < 0.49).length;
      const right = [...lit].filter((i) => ship[i][0] > 0.51).length;
      expect(left).toBe(right);
    }
  });

  it('is deterministic and clamps the star count', () => {
    expect(symmetricLightOrder(ship)).toEqual(symmetricLightOrder(ship));
    expect(litIndices(ship, 12).size).toBe(7);
    expect(litIndices(ship, -1).size).toBe(0);
    expect(symmetricLightOrder([])).toEqual([]);
  });

  it('the fallback slot layout is a closed ship outline, never a zig-zag (#414)', () => {
    const pts = FALLBACK_POINTS;
    const cross = (a: readonly number[], b: readonly number[], c: readonly number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const edges = pts.map((a, i) => [a, pts[(i + 1) % pts.length]] as const);
    for (let i = 0; i < edges.length; i++) {
      for (let j = i + 2; j < edges.length; j++) {
        if (i === 0 && j === edges.length - 1) continue; // neighbours through the closing edge
        const [p1, p2] = edges[i];
        const [q1, q2] = edges[j];
        const crosses = cross(p1, p2, q1) * cross(p1, p2, q2) < 0 && cross(q1, q2, p1) * cross(q1, q2, p2) < 0;
        expect(crosses).toBe(false);
      }
    }
    // Nose up, mirror-symmetric about x = 0.5.
    expect(Math.min(...pts.map((p) => p[1]))).toBe(pts[0][1]);
    for (const [x, y] of pts) expect(pts.some(([x2, y2]) => Math.abs(x2 - (1 - x)) < 1e-9 && Math.abs(y2 - y) < 1e-9)).toBe(true);
  });

  it('ranks match the order', () => {
    const order = symmetricLightOrder(FALLBACK_POINTS);
    const rank = lightRank(FALLBACK_POINTS);
    order.forEach((idx, r) => expect(rank[idx]).toBe(r));
  });

  it('seeded helpers are reproducible', () => {
    expect(hashSeed('4.4')).toBe(hashSeed('4.4'));
    expect(hashSeed('4.4')).not.toBe(hashSeed('4.3'));
    const a = mulberry32(1);
    const b = mulberry32(1);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(supernovaPoints('4.4')).toEqual(supernovaPoints('4.4'));
    expect(supernovaPoints('4.4').length).toBe(7);
  });

  it('resolves task links to the places where the task is done', () => {
    expect(taskLink(starTask('notes'), '4.4', null)).toBe('/verse/patches/4.4');
    expect(taskLink(starTask('cx-keybinds'), '4.4', null)).toBe('/codex/keybinds');
    expect(taskLink(starTask('cx-newship'), '4.4', 'RSI_Zeus')).toBe('/codex/ship/RSI_Zeus');
    expect(taskLink(starTask('cx-newship'), '4.4', null)).toBe('/codex');
  });
});

describe('starmap model — rewards helpers', () => {
  it('meteor day = the local calendar day containing live_at', () => {
    // Instants built from local wall-clock times, so the spec holds in every time zone.
    const now = new Date(2026, 9, 29, 15, 0, 0);
    expect(isLiveDay(new Date(2026, 9, 29, 0, 0, 0).toISOString(), now)).toBe(true);
    expect(isLiveDay(new Date(2026, 9, 29, 23, 59, 0).toISOString(), now)).toBe(true);
    expect(isLiveDay(new Date(2026, 9, 28, 23, 59, 0).toISOString(), now)).toBe(false);
    expect(isLiveDay(new Date(2026, 9, 30, 0, 0, 0).toISOString(), now)).toBe(false);
    expect(isLiveDay('2026-10-01T08:00:00Z', now)).toBe(false);
    expect(isLiveDay(null, now)).toBe(false);
    expect(isLiveDay('nonsense', now)).toBe(false);
  });

  it('meteor day follows the local date of live_at, not its UTC date', () => {
    // 23:30 local on the 29th: east of UTC its UTC date is still the 29th, west
    // of UTC it is already the 30th — either way the LIVE day is the local 29th.
    const at = new Date(2026, 9, 29, 23, 30, 0);
    expect(isLiveDay(at.toISOString(), new Date(2026, 9, 29, 23, 45, 0))).toBe(true);
    expect(isLiveDay(at.toISOString(), new Date(2026, 9, 30, 0, 15, 0))).toBe(false);
    // 00:30 local on the 29th — counts on the 29th, not on the 28th.
    const early = new Date(2026, 9, 29, 0, 30, 0);
    expect(isLiveDay(early.toISOString(), new Date(2026, 9, 28, 23, 0, 0))).toBe(false);
    expect(isLiveDay(early.toISOString(), new Date(2026, 9, 29, 8, 0, 0))).toBe(true);
  });

  it('badge links round-trip and reject junk', () => {
    const b = { rank: 3, patch: '4.4', stars: 7, sun: true };
    const q = new URLSearchParams(badgeQuery(b));
    expect(parseBadge(q)).toEqual(b);
    expect(parseBadge(new URLSearchParams('rank=0&patch=4.4'))).toBeNull();
    expect(parseBadge(new URLSearchParams('rank=2&patch=<script>'))).toBeNull();
    expect(parseBadge(new URLSearchParams('rank=2&patch=4.4&stars=99'))?.stars).toBe(7);
  });

  it('community levels map offered keys onto the lighting order as shares', () => {
    const levels = communityLevels(['notes', 'cx-fps'], { notes: 5, 'cx-fps': 1 }, 10);
    expect(levels).toEqual([0.5, 0.1, 0, 0, 0, 0, 0]);
    expect(communityLevels(['notes'], { notes: 3 }, 0)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  describe('guidedStarIndex (suggested star)', () => {
    const m = (...idx: number[]) => Array.from({ length: 7 }, (_, i) => idx.includes(i));

    it('starts at the anchor when nothing is done and points nowhere when all are', () => {
      expect(guidedStarIndex(m())).toBe(0);
      expect(guidedStarIndex(m(), 4)).toBe(4);
      expect(guidedStarIndex(m(0, 1, 2, 3, 4, 5, 6))).toBe(-1);
    });

    it('extends the longest chain, not the newest or a short one', () => {
      // chains: [1,2,3] (3 long) and [5] (1 long) → neighbours of the long one: 0 and 4
      expect(guidedStarIndex(m(1, 2, 3, 5))).toBe(0);
    });

    it('reads the outline as a closed polygon (the chain wraps from 6 to 0)', () => {
      // chain 5,6,0 → neighbours 4 and 1 → lower index wins
      expect(guidedStarIndex(m(5, 6, 0))).toBe(1);
      expect(guidedStarIndex(m(6))).toBe(0);
    });

    it('breaks ties between equal chains by the lower point index', () => {
      // chains [1] and [4] → candidates 0,2 and 3,5 → 0
      expect(guidedStarIndex(m(1, 4))).toBe(0);
    });

    it('fills the last gap of a single hole', () => {
      expect(guidedStarIndex(m(0, 1, 2, 4, 5, 6))).toBe(3);
    });
  });
});
