import {
  cohortCacheKey,
  filterCohort,
  groupScale,
  narrowestRankScope,
  parseRankScopePref,
  percentileOf,
  pruneCohortCache,
  rankBandOf,
  rankProfileById,
  rankProfileDisabledReason,
  rankShip,
  readCohortCache,
  writeCohortCache,
  RANK_PROFILES,
  type RankShipInput,
} from './codex-rank';

function ship(
  className: string,
  sizeClass: number | null,
  career: string | null,
  sheet: RankShipInput['sheet'],
): RankShipInput {
  return { className, sizeClass, career, sheet };
}

const target = ship('CNOU_Nomad', 2, 'Freight', {
  alpha: 131,
  sustainedDps: 837,
  missiles: 0,
  shieldHp: 6480,
  agility: 60,
  boost: 200,
  cargo: 24,
});

const cohort: RankShipInput[] = [
  target,
  ship('AEGS_Gladius', 2, 'Combat', { alpha: 200, sustainedDps: 1200, missiles: 400, shieldHp: 4000, agility: 90, boost: 260 }),
  ship('MISC_Freelancer', 3, 'Freight', { alpha: 90, sustainedDps: 600, missiles: 0, shieldHp: 9000, agility: 40, boost: 150 }),
  ship('RSI_Aurora', 1, 'Starter', { alpha: 40, sustainedDps: 200, missiles: 100, shieldHp: 2000, agility: 55, boost: 180 }),
];

describe('percentileOf', () => {
  it('gives the best value 100 % and the worst 0 % in a spread field', () => {
    expect(percentileOf(10, [1, 5, 10], false)).toBe(83.3);
    expect(percentileOf(1, [1, 5, 10], false)).toBe(16.7);
  });

  it('inverts for lower-is-better axes', () => {
    expect(percentileOf(1, [1, 5, 10], true)).toBe(83.3);
  });

  it('puts an all-equal field at 50 %, not at 0 or 100', () => {
    expect(percentileOf(5, [5, 5, 5], false)).toBe(50);
  });
});

describe('filterCohort', () => {
  it('keeps only the target size class by default', () => {
    expect(filterCohort(target, cohort, 'sizeClass').map((s) => s.className)).toEqual([
      'CNOU_Nomad',
      'AEGS_Gladius',
    ]);
  });

  it('groups by career when asked', () => {
    expect(filterCohort(target, cohort, 'career').map((s) => s.className)).toEqual([
      'CNOU_Nomad',
      'MISC_Freelancer',
    ]);
  });

  it('falls back to the whole field when the target has no discriminator', () => {
    const anon = ship('X', null, null, {});
    expect(filterCohort(anon, cohort, 'sizeClass').length).toBe(cohort.length + 1);
  });

  it('adds the target when the cohort does not already contain it', () => {
    const others = cohort.filter((c) => c.className !== target.className);
    expect(filterCohort(target, others, 'all').map((s) => s.className)).toContain('CNOU_Nomad');
  });
});

describe('rankShip', () => {
  const result = rankShip(target, cohort, { profile: 'combat', scope: 'all' });

  it('ranks every axis of the profile', () => {
    expect(result.axes.length).toBe(6);
    expect(result.cohortSize).toBe(4);
  });

  it('places the target in its group by the same overall score (Rang N von M, C15)', () => {
    expect(result.rank).toBeGreaterThanOrEqual(1);
    expect(result.rank).toBeLessThanOrEqual(result.cohortSize);
    const best = ship('ZZZ_Best', 2, 'Combat', { alpha: 9e3, sustainedDps: 9e4, missiles: 9e3, shieldHp: 9e5, agility: 900, boost: 900 });
    expect(rankShip(best, cohort, { profile: 'combat', scope: 'all' }).rank).toBe(1);
  });

  it('keeps the radar axes in the fixed profile order', () => {
    expect(result.axes.map((a) => a.key)).toEqual(
      RANK_PROFILES.find((p) => p.id === 'combat')!.axes.map((a) => a.key),
    );
  });

  it('sorts the bar list by percentile, best first, without mutating the axes order', () => {
    const pcts = result.bars.map((a) => a.percentile ?? -1);
    expect([...pcts].sort((a, b) => b - a)).toEqual(pcts);
    expect(result.axes.map((a) => a.key)).toEqual(
      RANK_PROFILES.find((p) => p.id === 'combat')!.axes.map((a) => a.key),
    );
  });

  it('averages the axes into an overall percentile and a band', () => {
    expect(result.overall).not.toBeNull();
    expect(['low', 'mid', 'high']).toContain(result.band!);
    expect(result.bandKey).toBe(`codex.rank.band.${result.band}`);
  });

  it('excludes an axis the ship has no value for instead of scoring it 0', () => {
    const blind = ship('NO_DATA', 2, 'Freight', { alpha: 100 });
    const r = rankShip(blind, cohort, { profile: 'combat', scope: 'all' });
    const dps = r.axes.find((a) => a.key === 'sustainedDps')!;
    expect(dps.percentile).toBeNull();
    expect(dps.gapKey).toBe('codex.rank.gapAxis');
    expect(r.overall).not.toBeNull(); // alpha still ranks
  });

  it('inverts the cross-section axis (smaller is stealthier)', () => {
    const small = ship('SMALL', 2, 'x', { crossSection: 100 });
    const big = ship('BIG', 2, 'x', { crossSection: 900 });
    const r = rankShip(small, [small, big], { profile: 'defence', scope: 'all' });
    expect(r.axes.find((a) => a.key === 'crossSection')!.percentile).toBe(75);
  });

  it('paints a below-45 % axis as weak', () => {
    const weak = ship('WEAK', 2, 'x', { alpha: 1 });
    const r = rankShip(weak, [weak, ship('A', 2, 'x', { alpha: 10 }), ship('B', 2, 'x', { alpha: 20 })], {
      profile: 'combat',
      scope: 'all',
    });
    expect(r.axes.find((a) => a.key === 'alpha')!.weak).toBe(true);
  });

  it('scales every axis from 0 to the best value of the chosen group', () => {
    const all = rankShip(target, cohort, { profile: 'combat', scope: 'all' });
    const career = rankShip(target, cohort, { profile: 'combat', scope: 'career' });
    const shield = (r: typeof all) => r.axes.find((a) => a.key === 'shieldHp')!;
    // 6480 of the best 9000 (Freelancer) in both groups → 72 %.
    expect(shield(all).norm).toBe(72);
    expect(shield(career).norm).toBe(72);
    // Medians: all ships (4000, 6480 → 5240) vs. Freight (6480, 9000 → 7740).
    expect(shield(all).compareNorm).toBe(58.2);
    expect(shield(career).compareNorm).toBe(86);
    expect(shield(career).delta!).toBeLessThan(shield(all).delta!);
    // The group's best ship sits on the rim.
    const dps = (r: typeof all) => r.axes.find((a) => a.key === 'sustainedDps')!;
    expect(dps(career).norm).toBe(100);
  });

  it('reports which comparison groups the ship can be put in', () => {
    expect(result.scopeAvailable).toEqual({ all: true, career: true, role: false, sizeClass: true });
  });
});

describe('groupScale', () => {
  it('runs linearly from 0 (centre) to the group best (rim)', () => {
    expect(groupScale(0, [0, 50, 200], false)).toBe(0);
    expect(groupScale(50, [0, 50, 200], false)).toBe(25);
    expect(groupScale(200, [0, 50, 200], false)).toBe(100);
  });

  it('puts the smallest value on the rim for lower-is-better axes', () => {
    expect(groupScale(100, [100, 400], true)).toBe(100);
    expect(groupScale(400, [100, 400], true)).toBe(25);
  });

  it('keeps an all-zero group at the centre and an empty one nowhere', () => {
    expect(groupScale(0, [0, 0], false)).toBe(0);
    expect(groupScale(7, [], false)).toBeNull();
  });
});

describe('role scope', () => {
  const withRole = (s: RankShipInput, role: string | null): RankShipInput => ({ ...s, role });
  const roleCohort = [
    withRole(target, 'Light Freight'),
    withRole(cohort[1], 'Light Fighter'),
    withRole(cohort[2], 'Light Freight'),
    withRole(cohort[3], 'Starter'),
  ];

  it('compares against ships of the same role', () => {
    const r = rankShip(roleCohort[0], roleCohort, { profile: 'combat', scope: 'role' });
    expect(r.scope).toBe('role');
    expect(r.cohortSize).toBe(2);
  });

  it('falls back to all ships — visibly — when the ship has no role', () => {
    const r = rankShip(target, roleCohort, { profile: 'combat', scope: 'role' });
    expect(r.scope).toBe('all');
    expect(r.scopeFallbackKey).toBe('codex.rank.disabled.noData');
    expect(r.scopeAvailable.role).toBe(false);
  });
});

describe('small groups (concept r1-small) and the narrowest default (r1-default)', () => {
  const withRole = (s: RankShipInput, role: string | null): RankShipInput => ({ ...s, role });
  const roleCohort = [
    withRole(target, 'Light Freight'),
    withRole(cohort[1], 'Light Fighter'),
    withRole(cohort[2], 'Light Freight'),
    withRole(cohort[3], 'Starter'),
  ];

  it('applies a picked group under RANK_MIN_GROUP instead of widening it, and reports its size', () => {
    const r = rankShip(roleCohort[0], roleCohort, { profile: 'combat', scope: 'role', rim: 'p95', careerByClass: true });
    expect(r.scope).toBe('role');
    expect(r.scopeFallbackKey).toBeNull();
    expect(r.cohortSize).toBe(2);
    expect(r.scopeSizes?.role).toBe(2);
    expect(r.scopeSizes?.all).toBe(4);
  });

  it('defaults to the narrowest group that holds another ship', () => {
    expect(narrowestRankScope(roleCohort[0], roleCohort, { careerByClass: true })).toBe('role');
    // Alone in its role: the class is the narrowest real group.
    const lonely = withRole(cohort[1], 'Light Fighter');
    expect(narrowestRankScope(lonely, roleCohort, { careerByClass: true })).not.toBe('role');
    // No role, no career: everyone.
    expect(narrowestRankScope({ className: 'X', sizeClass: null, career: null, sheet: {} }, roleCohort)).toBe('all');
  });
});

describe('hull variants count once (#968)', () => {
  const hull = (className: string, name: string | null, alpha: number): RankShipInput => ({
    className,
    name,
    sizeClass: null,
    career: 'Combat',
    role: 'Heavy Freight',
    sheet: { alpha, sustainedDps: alpha, shieldHp: alpha },
  });
  const fleet = [
    hull('DRAK_Caterpillar', 'Drake Caterpillar', 100),
    hull('DRAK_Caterpillar_Pirate', 'Drake Caterpillar Pirate Edition', 100),
    hull('DRAK_Caterpillar_ShipShowdown', 'Drake Caterpillar Best In Show Edition', 100),
    hull('DRAK_Caterpillar_PU_AI', 'Drake Caterpillar', 100),
    // A prefix-extension with a different model name is a different ship.
    hull('MISC_Hull_C', 'MISC Hull C', 300),
    hull('MISC_Hull_C_Expedition', 'MISC Hull C Expedition', 400),
    hull('CRUS_C2', 'Crusader C2 Hercules', 500),
  ];

  it('folds the editions of one hull into its base', () => {
    const set = filterCohort(fleet[4], fleet, 'role', { foldVariants: true });
    expect(set.map((s) => s.className).sort()).toEqual(['CRUS_C2', 'DRAK_Caterpillar', 'MISC_Hull_C', 'MISC_Hull_C_Expedition']);
  });

  it('lets the target stand for its own family', () => {
    const set = filterCohort(fleet[1], fleet, 'role', { foldVariants: true });
    expect(set.map((s) => s.className).sort()).toEqual(['CRUS_C2', 'DRAK_Caterpillar_Pirate', 'MISC_Hull_C', 'MISC_Hull_C_Expedition']);
  });

  it('counts the group size, median and place over distinct hulls', () => {
    const folded = rankShip(fleet[6], fleet, { profile: 'combat', scope: 'role', foldVariants: true });
    const raw = rankShip(fleet[6], fleet, { profile: 'combat', scope: 'role' });
    expect(raw.cohortSize).toBe(7);
    expect(folded.cohortSize).toBe(4);
    expect(folded.scopeSizes?.role).toBe(4);
    // Four Caterpillar records pulled the median down to 100; one hull does not.
    const alpha = (r: typeof folded) => r.axes.find((a) => a.key === 'alpha')?.medianValue;
    expect(alpha(raw)).toBe(100);
    expect(alpha(folded)).toBe(350);
    expect(folded.rank).toBe(1);
  });

  it('leaves a cohort without names (missiles, old caches) untouched', () => {
    const nameless = fleet.map((s) => ({ ...s, name: null }));
    expect(filterCohort(nameless[0], nameless, 'role', { foldVariants: true }).length).toBe(7);
  });
});

describe('remembered comparison group', () => {
  it('accepts only the pickable groups from storage', () => {
    expect(parseRankScopePref('career')).toBe('career');
    expect(parseRankScopePref('role')).toBe('role');
    expect(parseRankScopePref('sizeClass')).toBeNull();
    expect(parseRankScopePref(42)).toBeNull();
    expect(parseRankScopePref(undefined)).toBeNull();
  });
});

describe('profiles', () => {
  it('exposes the three profiles of MASTER §3', () => {
    expect(RANK_PROFILES.map((p) => p.id)).toEqual(['combat', 'defence', 'transport']);
    expect(rankProfileById('nonsense').id).toBe('combat');
  });

  it('disables Transport for a hull without cargo', () => {
    const noCargo = ship('FIGHTER', 2, 'Combat', { cargo: 0 });
    expect(rankProfileDisabledReason('transport', noCargo)).toBe('codex.rank.disabled.noCargo');
    expect(rankProfileDisabledReason('transport', target)).toBeNull();
    expect(rankProfileDisabledReason('combat', noCargo)).toBeNull();
  });

  it('bands at 25 / 75', () => {
    expect(rankBandOf(10)).toBe('low');
    expect(rankBandOf(50)).toBe('mid');
    expect(rankBandOf(90)).toBe('high');
    expect(rankBandOf(null)).toBeNull();
  });
});

describe('cohort cache', () => {
  afterEach(() => localStorage.clear());

  it('round-trips a cohort keyed by build and scope', () => {
    const key = cohortCacheKey('build-1', 'sizeClass', '2');
    expect(writeCohortCache(key, cohort)).toBe(true);
    expect(readCohortCache(key)!.map((s) => s.className)).toEqual(cohort.map((s) => s.className));
  });

  it('returns null for a missing or corrupt entry instead of throwing', () => {
    expect(readCohortCache('scc-codex-rank:v1:nope:all')).toBeNull();
    localStorage.setItem('scc-codex-rank:v1:b:all', '{not json');
    expect(readCohortCache('scc-codex-rank:v1:b:all')).toBeNull();
  });

  it('prunes cohorts of other builds', () => {
    writeCohortCache(cohortCacheKey('old', 'all'), cohort);
    writeCohortCache(cohortCacheKey('new', 'all'), cohort);
    pruneCohortCache('new');
    expect(readCohortCache(cohortCacheKey('old', 'all'))).toBeNull();
    expect(readCohortCache(cohortCacheKey('new', 'all'))).not.toBeNull();
  });
});

describe('cohort cache — an oversized fleet must not be retried every visit', () => {
  it('refuses a payload larger than the localStorage share instead of throwing', () => {
    const fat = Array.from({ length: 400 }, (_, i) => ({
      className: 'SHIP_' + i,
      sizeClass: null,
      career: null,
      // ~3 kB per ship pushes the blob past the 2 MB guard
      sheet: { note: 'x'.repeat(3000) } as unknown as RankShipInput['sheet'],
    })) as RankShipInput[];
    expect(writeCohortCache('scc-cohort-test-fat', fat)).toBe(false);
    expect(localStorage.getItem('scc-cohort-test-fat')).toBeNull();
  });

  it('still stores a cohort that fits', () => {
    const lean: RankShipInput[] = [
      { className: 'CNOU_Nomad', sizeClass: null, career: null, sheet: { alpha: 131 } as never },
    ];
    expect(writeCohortCache('scc-cohort-test-lean', lean)).toBe(true);
    expect(readCohortCache('scc-cohort-test-lean')?.length).toBe(1);
    localStorage.removeItem('scc-cohort-test-lean');
  });
});

describe('rankShip verdict band follows the place, not the mean percentile', () => {
  const scaled = (f: number): RankShipInput['sheet'] => ({
    alpha: 100 * f,
    sustainedDps: 100 * f,
    missiles: 100 * f,
    shieldHp: 100 * f,
    agility: 10 * f,
    boost: 10 * f,
  });
  const field = [1, 2, 3, 4, 5].map((f) => ship(`S${f}`, 2, 'Combat', scaled(f)));
  const rank = (i: number) => rankShip(field[i], field, { profile: 'combat', scope: 'all' });

  it('reads "high" for the top place even though the mean percentile is below 100', () => {
    const top = rank(4);
    expect(top.rank).toBe(1);
    expect(top.overall).toBeLessThan(95);
    expect(top.bandKey).toBe('codex.rank.band.high');
    expect(top.band).toBe('high');
  });

  it('reads "mid" for a real middle place and "low" for the last', () => {
    expect(rank(2).bandKey).toBe('codex.rank.band.mid');
    expect(rank(0).bandKey).toBe('codex.rank.band.low');
  });
});
