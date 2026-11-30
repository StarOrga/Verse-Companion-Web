import { normalizeStats } from '../data/hq-stats.service';
import type { HqStats } from '../data/hq-db.types';
import type { LogbookSession } from '../stats/hq-sessions.util';
import { HqInsightInput, hqInsights, inventoryStays, jumpShips } from './hq-insights';

/** A Sunday: the running week started on Monday 2026-11-23, the last full week on 2026-11-16. */
const NOW = Date.parse('2026-11-29T12:00:00Z');
const DAY = 86_400_000;
const K = 'hq.start.insights.';
/** The Mondays `hq_stats('30d')` buckets by, as the RPC writes them. */
const W = { running: '2026-11-23', last: '2026-11-16', before: '2026-11-09', third: '2026-11-02', oldest: '2026-10-26' } as const;

/**
 * What `hq_stats('30d')` really answered for the test account on 2026-11-29 (captured from the network, unchanged):
 * WEEK buckets, sparse series, every tile present. The fixtures below keep exactly this shape.
 */
const REAL_RESPONSE = {
  auec: { net: 0, spent: 0, earned: 0, series: [{ value: 0, bucket: '2026-11-02' }] },
  fuel: { total: 0, series: [] },
  fines: { total: 0, amount: 0, series: [] },
  range: '30d',
  bucket: 'week',
  missions: { total: 0, series: [] },
  refinery: { total: 0, series: [] },
  contracts: { failed: 0, series: [{ value: 1, bucket: '2026-11-02' }], abandoned: 1 },
  crimestat: { total: 0, series: [] },
  blueprints: { total: 0, series: [] },
  deaths_claims: { claims: 0, deaths: 0, series: [] },
} as const;

type Weekly = Partial<Record<string, number>>;

/** A 30 day answer in the RPC's shape; `missions` / `auec` map a Monday to that week's value. */
function stats(o: { missions?: Weekly; auec?: Weekly; earned?: number; spent?: number; failed?: number; abandoned?: number; fines?: [number, number] } = {}): HqStats {
  const series = (m: Weekly = {}) => Object.entries(m).map(([bucket, value]) => ({ bucket, value: value as number }));
  const total = Object.values(o.missions ?? {}).reduce<number>((a, b) => a + (b ?? 0), 0);
  const earned = o.earned ?? 0;
  const spent = o.spent ?? 0;
  const raw = {
    ...REAL_RESPONSE,
    missions: { total, series: series(o.missions) },
    auec: { earned, spent, net: earned - spent, series: series(o.auec) },
    contracts: { failed: o.failed ?? 0, abandoned: o.abandoned ?? 0, series: [] },
    fines: { total: o.fines?.[0] ?? 0, amount: o.fines?.[1] ?? 0, series: [] },
  };
  return normalizeStats(raw as unknown as Partial<HqStats>, '30d', NOW);
}

function session(startAgoDays: number, minutes: number, end: LogbookSession['end'] = 'quit'): LogbookSession {
  const start = NOW - startAgoDays * DAY;
  return {
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + minutes * 60_000).toISOString(),
    durationMs: minutes * 60_000,
    end,
    startUnknown: false,
    jumps: 0, contracts: 0, auecNet: 0, traded: false, deaths: 0, shipsLost: 0, claims: 0, fines: 0, fineAmount: 0, injuries: 0, medbeds: 0, claimRequests: 0,
  };
}

const input = (o: Partial<HqInsightInput> = {}): HqInsightInput => ({ stats: null, sessions: [], trades: [], jumps: [], stays: [], now: NOW, ...o });

/**
 * `hq_live_events` rows as the desktop app really wrote them for the test account (payloads captured from the
 * network on 2026-11-30, unchanged; only the times are set here). `qt.arrived` names the ship's class and a
 * target that is an engine id, `inventory.opened` names the place.
 */
const REAL = {
  jumpRestStop: { ship: 'MISC_Starlancer_Max', target: 'ObjectContainer_RestStop' },
  jumpNavPoint: { ship: 'MISC_Starlancer_Max', target: 'NavPoint_Dynamic_906775612009' },
  openLeo: { location: 'RR_HUR_LEO' },
  openCovalex: { location: 'Stanton1_DistributionCentre_Covalex_S1DC06' },
  quit: { cause: 30016, reason: 'Quit via console command' },
} as const;
let minute = 0;
/** An event row one minute after the previous one of the test. */
const ev = (type: string, data: Record<string, unknown> = {}) => ({ type, data, at: new Date(NOW - 5 * DAY + minute++ * 60_000).toISOString() });
const byId = (list: ReturnType<typeof hqInsights>, id: string) => list.find((x) => x.id === id);

describe('hqInsights (statistics as insights, only what the data supports)', () => {
  it('reads the RPC as it really answers: 30 days come in week buckets, zero-filled to five Mondays', () => {
    const s = normalizeStats(REAL_RESPONSE as unknown as Partial<HqStats>, '30d', NOW);
    expect(s.bucket).toBe('week');
    expect(s.missions.series.map((p) => p.bucket)).toEqual([W.oldest, W.third, W.before, W.last, W.running]);
  });

  it('the real answer of an account that barely played gives no insight from the stats (nothing invented)', () => {
    expect(hqInsights(input({ stats: normalizeStats(REAL_RESPONSE as unknown as Partial<HqStats>, '30d', NOW) }))).toEqual([]);
  });

  it('no data at all gives no insight: the banner shows its honest empty line', () => {
    expect(hqInsights(input())).toEqual([]);
    expect(hqInsights(input({ stats: stats() }))).toEqual([]);
  });

  // The guard against a day-only assumption: with the RPC's real WEEK shape every stats trend and the record must
  // show. They were dead while the code required day buckets (the old fixture said `bucket: 'day'`).
  it('week buckets carry the mission trend, the aUEC trend and the best week', () => {
    const s = stats({ missions: { [W.last]: 5, [W.before]: 2, [W.third]: 1 }, auec: { [W.last]: 9000, [W.before]: 4000 }, earned: 13000 });
    expect(s.bucket).toBe('week');
    const ids = hqInsights(input({ stats: s })).map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(['missionsTrend', 'auecTrend', 'bestPeriod']));
  });

  it('trend: missions of the last full week against the week before; the running week is left out', () => {
    const up = byId(hqInsights(input({ stats: stats({ missions: { [W.running]: 9, [W.last]: 5, [W.before]: 2 } }) })), 'missionsTrend')!;
    expect(up.line).toEqual({ key: K + 'missionsWeek', params: { n: 5 } });
    expect(up.basis).toEqual({ key: K + 'moreThanBefore', params: { d: 3, p: 2 } });
    expect(up.warn).toBe(false);

    const down = byId(hqInsights(input({ stats: stats({ missions: { [W.last]: 1, [W.before]: 4 } }) })), 'missionsTrend')!;
    expect(down.line.key).toBe(K + 'missionsWeekOne');
    expect(down.basis).toEqual({ key: K + 'fewerThanBefore', params: { d: 3, p: 4 } });
    expect(down.warn).toBe(true);

    const fresh = byId(hqInsights(input({ stats: stats({ missions: { [W.last]: 2 } }) })), 'missionsTrend')!;
    expect(fresh.basis?.key).toBe(K + 'noneBefore');

    const none = byId(hqInsights(input({ stats: stats({ missions: { [W.before]: 2 } }) })), 'missionsTrend')!;
    expect(none.line.key).toBe(K + 'missionsNone');
    expect(none.basis).toEqual({ key: K + 'beforeCount', params: { p: 2 } });
  });

  it('trend: nothing in either full week is no trend; the month is told with its weekly pace instead', () => {
    const list = hqInsights(input({ stats: stats({ missions: { [W.oldest]: 6 } }) }));
    expect(byId(list, 'missionsTrend')).toBeUndefined();
    const month = byId(list, 'missionsMonth')!;
    expect(month.line).toEqual({ key: K + 'missionsMonth', params: { n: 6, days: 30 } });
    expect(month.basis).toEqual({ key: K + 'perWeek', params: { n: 1.4 } });
  });

  it('trend: aUEC of the last full week against the week before, a worse week is a warning, not an error', () => {
    const t = byId(hqInsights(input({ stats: stats({ auec: { [W.last]: 5000, [W.before]: 12000 }, earned: 17000 }) })), 'auecTrend')!;
    expect(t.line).toEqual({ key: K + 'auecWeek', params: { net: { signed: 5000 } } });
    expect(t.basis).toEqual({ key: K + 'auecBefore', params: { prev: { signed: 12000 } } });
    expect(t.warn).toBe(true);
  });

  it('trend: playtime of the same two calendar weeks, from the sessions', () => {
    // Monday 2026-11-23 is 6.5 days before NOW: 8 days ago lies in the last full week, 15 days ago in the one before.
    const t = byId(hqInsights(input({ sessions: [session(2, 500), session(8, 90), session(15, 30)] })), 'playTrend')!;
    expect(t.line).toEqual({ key: K + 'playWeek', params: { dur: { ms: 90 * 60_000 } } });
    expect(t.basis).toEqual({ key: K + 'playBefore', params: { dur: { ms: 30 * 60_000 } } });
    expect(byId(hqInsights(input({ sessions: [session(2, 500)] })), 'playTrend')).toBeUndefined();
  });

  it('record: the best mission week of the range with its share', () => {
    const r = byId(hqInsights(input({ stats: stats({ missions: { [W.before]: 4, [W.last]: 1, [W.oldest]: 3 } }) })), 'bestPeriod')!;
    expect(r.line).toEqual({ key: K + 'bestWeek', params: { n: 4, date: { date: W.before } } });
    expect(r.basis).toEqual({ key: K + 'bestShare', params: { pct: 50, total: 8, days: 30 } });
    // One single week is no record against anything.
    expect(byId(hqInsights(input({ stats: stats({ missions: { [W.last]: 4 } }) })), 'bestPeriod')).toBeUndefined();
  });

  it('record: only a real day series (the 7 day range) is called a best day', () => {
    const day = (ago: number) => new Date(NOW - ago * DAY).toISOString().slice(0, 10);
    const s = normalizeStats({ range: '7d', bucket: 'day', missions: { total: 5, series: [{ bucket: day(1), value: 3 }, { bucket: day(4), value: 2 }] } } as unknown as Partial<HqStats>, '7d', NOW);
    const list = hqInsights(input({ stats: s }));
    expect(byId(list, 'bestPeriod')!.line.key).toBe(K + 'bestDay');
    // a day series holds no two full weeks: no weekly trend is claimed from it
    expect(byId(list, 'missionsTrend')).toBeUndefined();
  });

  it('record: the longest session against the average, from two sessions on', () => {
    expect(byId(hqInsights(input({ sessions: [session(1, 30)] })), 'longestSession')).toBeUndefined();
    const r = byId(hqInsights(input({ sessions: [session(1, 30), session(3, 90)] })), 'longestSession')!;
    expect(r.line.params['dur']).toEqual({ ms: 90 * 60_000 });
    expect(r.basis).toEqual({ key: K + 'longestAvg', params: { dur: { ms: 60 * 60_000 }, n: 2 } });
  });

  it('gap: a week without a session is told with the last one; a running session is no gap', () => {
    const g = byId(hqInsights(input({ sessions: [session(22, 22)] })), 'gap')!;
    expect(g.line).toEqual({ key: K + 'gap', params: { n: 21 } });
    expect(g.basis?.key).toBe(K + 'gapLast');
    expect(byId(hqInsights(input({ sessions: [session(3, 60)] })), 'gap')).toBeUndefined();
    expect(byId(hqInsights(input({ sessions: [session(22, 22, 'live')] })), 'gap')).toBeUndefined();
  });

  it('rate: completed against failed and abandoned contracts, under half is a warning', () => {
    const ok = byId(hqInsights(input({ stats: stats({ missions: { [W.last]: 8 }, failed: 1, abandoned: 1 }) })), 'successRate')!;
    expect(ok.line).toEqual({ key: K + 'rate', params: { pct: 80 } });
    expect(ok.basis?.params).toEqual({ done: 8, all: 10, failed: 1, abandoned: 1 });
    expect(ok.warn).toBe(false);
    expect(byId(hqInsights(input({ stats: stats({ missions: { [W.last]: 1 }, failed: 3 }) })), 'successRate')!.warn).toBe(true);
    expect(byId(hqInsights(input({ stats: stats({ missions: { [W.last]: 2 } }) })), 'successRate')).toBeUndefined();
  });

  it('place: the shop traded at most, only with enough trades to say so', () => {
    const trades = [{ shop: 'Dumper\'s Depot' }, { shop: 'Dumper\'s Depot' }, { shop: 'Cubby Blast' }, { shop: ' ' }];
    const p = byId(hqInsights(input({ trades })), 'topShop')!;
    expect(p.line).toEqual({ key: K + 'shop', params: { shop: 'Dumper\'s Depot' } });
    expect(p.basis).toEqual({ key: K + 'shopOf', params: { n: 2, total: 3 } });
    expect(byId(hqInsights(input({ trades: trades.slice(1, 3) })), 'topShop')).toBeUndefined();
  });

  it('ship: reads the ship of every quantum arrival from the real payload, an arrival without one still counts as a jump', () => {
    const events = [ev('qt.target', REAL.jumpRestStop), ev('qt.arrived', REAL.jumpRestStop), ev('qt.arrived', REAL.jumpNavPoint), ev('qt.arrived', { ship: '', target: '' }), ev('qt.arrived')];
    expect(jumpShips(events)).toEqual([{ ship: 'MISC_Starlancer_Max' }, { ship: 'MISC_Starlancer_Max' }, { ship: '' }, { ship: '' }]);
  });

  it('ship: the ship of the most quantum jumps, said as jumps and with its share of all jumps', () => {
    const jumps = jumpShips([ev('qt.arrived', REAL.jumpRestStop), ev('qt.arrived', REAL.jumpNavPoint), ev('qt.arrived', { ship: 'ANVL_Hornet_F7A_Mk2', target: 'x' }), ev('qt.arrived', { ship: '' })]);
    const s = byId(hqInsights(input({ jumps })), 'topShip')!;
    expect(s.label).toBe('ship');
    expect(s.line).toEqual({ key: K + 'jumpShip', params: { ship: 'MISC Starlancer Max' } });
    expect(s.basis).toEqual({ key: K + 'jumpShipOf', params: { n: 2, total: 4 } });
    expect(s.warn).toBe(false);
  });

  it('ship: no sentence without a clear lead, with too few jumps or when no arrival names a ship', () => {
    const a = { ship: 'MISC_Starlancer_Max' };
    const b = { ship: 'ANVL_Hornet_F7A_Mk2' };
    expect(byId(hqInsights(input({ jumps: [a, a, b, b] })), 'topShip')).toBeUndefined();
    expect(byId(hqInsights(input({ jumps: [a, a] })), 'topShip')).toBeUndefined();
    expect(byId(hqInsights(input({ jumps: [a, b, { ship: 'x' }] })), 'topShip')).toBeUndefined();
    expect(byId(hqInsights(input({ jumps: [{ ship: '' }, { ship: '' }, { ship: '' }] })), 'topShip')).toBeUndefined();
    // the same class in another spelling is one ship
    expect(byId(hqInsights(input({ jumps: [a, { ship: 'misc_starlancer_max' }, b] })), 'topShip')!.basis!.params).toEqual({ n: 2, total: 3 });
  });

  it('place: consecutive inventory opens at one place are one stay; another place or a session boundary starts the next', () => {
    const events = [
      ev('session.joined', { shard: 'x' }),
      ev('inventory.opened', REAL.openLeo), ev('inventory.opened', REAL.openLeo), ev('qt.arrived', REAL.jumpRestStop), ev('inventory.opened', REAL.openLeo),
      ev('inventory.opened', REAL.openCovalex), ev('inventory.opened', { location: '' }), ev('inventory.opened', REAL.openCovalex),
      ev('inventory.opened', REAL.openLeo),
      ev('session.quit', REAL.quit),
      ev('inventory.opened', REAL.openLeo),
    ];
    expect(inventoryStays(events).map((x) => x.place)).toEqual(['RR_HUR_LEO', 'Stanton1_DistributionCentre_Covalex_S1DC06', 'RR_HUR_LEO', 'RR_HUR_LEO']);
    // the order of the rows does not matter: the store answers newest first
    expect(inventoryStays([...events].reverse())).toEqual(inventoryStays(events));
  });

  it('place: the place the inventory was opened at most, said as that and never as a visit count', () => {
    const stays = [{ place: 'Stanton4_NewBabbage' }, { place: 'RR_HUR_LEO' }, { place: 'Stanton4_NewBabbage' }, { place: 'Stanton1_Lorville' }];
    const p = byId(hqInsights(input({ stays })), 'topPlace')!;
    expect(p.label).toBe('place');
    expect(p.line).toEqual({ key: K + 'inventoryPlace', params: { place: 'New Babbage' } });
    expect(p.basis).toEqual({ key: K + 'inventoryPlaceOf', params: { n: 2, total: 4 } });
    expect(byId(hqInsights(input({ stays: stays.slice(1) })), 'topPlace')).toBeUndefined();
    expect(byId(hqInsights(input({ stays: [stays[0], stays[0], stays[1], stays[1]] })), 'topPlace')).toBeUndefined();
  });

  it('ship and place: the real rows of the test account (one ship, two places once each) give the ship and no place', () => {
    const events = [
      ev('qt.arrived', REAL.jumpRestStop), ev('inventory.opened', REAL.openLeo), ev('qt.arrived', REAL.jumpNavPoint),
      ev('inventory.opened', REAL.openCovalex), ev('qt.arrived', REAL.jumpRestStop),
    ];
    const list = hqInsights(input({ jumps: jumpShips(events), stays: inventoryStays(events) }));
    expect(byId(list, 'topShip')!.basis!.params).toEqual({ n: 3, total: 3 });
    expect(byId(list, 'topPlace')).toBeUndefined();
  });

  it('cost: fines as a share of what was earned', () => {
    const f = byId(hqInsights(input({ stats: stats({ earned: 20000, fines: [2, 5000] }) })), 'fines')!;
    expect(f.line).toEqual({ key: K + 'fines', params: { amount: 5000 } });
    expect(f.basis).toEqual({ key: K + 'finesShare', params: { pct: 25, earned: 20000 } });
    expect(f.warn).toBe(true);
    expect(byId(hqInsights(input({ stats: stats({ fines: [1, 500] }) })), 'fines')!.basis?.key).toBe(K + 'finesCountOne');
  });

  it('ranks by relevance: a long pause leads, a record beats a plain balance', () => {
    const list = hqInsights(
      input({
        stats: stats({ missions: { [W.oldest]: 2, [W.third]: 3 }, auec: { [W.oldest]: 9000 }, earned: 9000 }),
        sessions: [session(25, 120), session(26, 40)],
      }),
    );
    expect(list[0].id).toBe('gap');
    expect(list.map((x) => x.id)).toEqual([...list].sort((a, b) => b.score - a.score).map((x) => x.id));
    expect(list.findIndex((x) => x.id === 'bestPeriod')).toBeLessThan(list.findIndex((x) => x.id === 'balance'));
  });

  it('every text is an i18n key under hq.start.insights with raw values, never a ready-made sentence', () => {
    const list = hqInsights(input({ stats: stats({ missions: { [W.last]: 3, [W.before]: 1 }, earned: 100, spent: 40, failed: 1 }), sessions: [session(8, 30), session(9, 50)] }));
    expect(list.length).toBeGreaterThan(3);
    for (const x of list) {
      expect(x.line.key.startsWith(K)).toBe(true);
      if (x.basis) expect(x.basis.key.startsWith(K)).toBe(true);
    }
  });
});
