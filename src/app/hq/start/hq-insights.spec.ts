import { normalizeStats } from '../data/hq-stats.service';
import type { HqStats } from '../data/hq-db.types';
import type { LogbookSession } from '../stats/hq-sessions.util';
import { HqInsightInput, hqInsights } from './hq-insights';

const NOW = Date.parse('2026-11-29T12:00:00Z');
const DAY = 86_400_000;
const day = (ago: number): string => new Date(NOW - ago * DAY).toISOString().slice(0, 10);
const K = 'hq.start.insights.';

/** 30 day stats; `missions` / `auec` map "days ago" to that day's value. */
function stats(o: { missions?: Record<number, number>; auec?: Record<number, number>; earned?: number; spent?: number; failed?: number; abandoned?: number; fines?: [number, number] } = {}): HqStats {
  const series = (m: Record<number, number> = {}) => Object.entries(m).map(([ago, value]) => ({ bucket: day(Number(ago)), value }));
  const total = Object.values(o.missions ?? {}).reduce((a, b) => a + b, 0);
  const earned = o.earned ?? 0;
  const spent = o.spent ?? 0;
  return normalizeStats(
    {
      bucket: 'day',
      missions: { total, series: series(o.missions) },
      auec: { earned, spent, net: earned - spent, series: series(o.auec) },
      contracts: { failed: o.failed ?? 0, abandoned: o.abandoned ?? 0, series: [] },
      fines: { total: o.fines?.[0] ?? 0, amount: o.fines?.[1] ?? 0, series: [] },
    },
    '30d',
    NOW,
  );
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

const input = (o: Partial<HqInsightInput> = {}): HqInsightInput => ({ stats: null, sessions: [], trades: [], now: NOW, ...o });
const byId = (list: ReturnType<typeof hqInsights>, id: string) => list.find((x) => x.id === id);

describe('hqInsights (statistics as insights, only what the data supports)', () => {
  it('no data at all gives no insight: the banner shows its honest empty line', () => {
    expect(hqInsights(input())).toEqual([]);
    expect(hqInsights(input({ stats: stats() }))).toEqual([]);
  });

  it('trend: missions of the last 7 days against the week before', () => {
    const up = byId(hqInsights(input({ stats: stats({ missions: { 1: 3, 2: 2, 9: 2 } }) })), 'missionsTrend')!;
    expect(up.line).toEqual({ key: K + 'missionsWeek', params: { n: 5 } });
    expect(up.basis).toEqual({ key: K + 'moreThanBefore', params: { d: 3, p: 2 } });
    expect(up.warn).toBe(false);

    const down = byId(hqInsights(input({ stats: stats({ missions: { 1: 1, 9: 4 } }) })), 'missionsTrend')!;
    expect(down.line.key).toBe(K + 'missionsWeekOne');
    expect(down.basis).toEqual({ key: K + 'fewerThanBefore', params: { d: 3, p: 4 } });
    expect(down.warn).toBe(true);

    const fresh = byId(hqInsights(input({ stats: stats({ missions: { 0: 2 } }) })), 'missionsTrend')!;
    expect(fresh.basis?.key).toBe(K + 'noneBefore');

    const none = byId(hqInsights(input({ stats: stats({ missions: { 10: 2 } }) })), 'missionsTrend')!;
    expect(none.line.key).toBe(K + 'missionsNone');
    expect(none.basis).toEqual({ key: K + 'beforeCount', params: { p: 2 } });
  });

  it('trend: no missions in either week is no trend; the month is told with its weekly pace instead', () => {
    const list = hqInsights(input({ stats: stats({ missions: { 20: 6 } }) }));
    expect(byId(list, 'missionsTrend')).toBeUndefined();
    const month = byId(list, 'missionsMonth')!;
    expect(month.line).toEqual({ key: K + 'missionsMonth', params: { n: 6, days: 30 } });
    expect(month.basis).toEqual({ key: K + 'perWeek', params: { n: 1.4 } });
  });

  it('trend: aUEC of the week against the week before, a worse week is a warning, not an error', () => {
    const t = byId(hqInsights(input({ stats: stats({ auec: { 1: 5000, 8: 12000 }, earned: 17000 }) })), 'auecTrend')!;
    expect(t.line).toEqual({ key: K + 'auecWeek', params: { net: { signed: 5000 } } });
    expect(t.basis).toEqual({ key: K + 'auecBefore', params: { prev: { signed: 12000 } } });
    expect(t.warn).toBe(true);
  });

  it('record: the best mission day of the month with its share', () => {
    const r = byId(hqInsights(input({ stats: stats({ missions: { 3: 4, 5: 1, 12: 3 } }) })), 'bestDay')!;
    expect(r.line).toEqual({ key: K + 'bestDay', params: { n: 4, date: { date: day(3) } } });
    expect(r.basis).toEqual({ key: K + 'bestDayShare', params: { pct: 50, total: 8 } });
    // One single day is no record against anything.
    expect(byId(hqInsights(input({ stats: stats({ missions: { 3: 4 } }) })), 'bestDay')).toBeUndefined();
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
    const ok = byId(hqInsights(input({ stats: stats({ missions: { 2: 8 }, failed: 1, abandoned: 1 }) })), 'successRate')!;
    expect(ok.line).toEqual({ key: K + 'rate', params: { pct: 80 } });
    expect(ok.basis?.params).toEqual({ done: 8, all: 10, failed: 1, abandoned: 1 });
    expect(ok.warn).toBe(false);
    expect(byId(hqInsights(input({ stats: stats({ missions: { 2: 1 }, failed: 3 }) })), 'successRate')!.warn).toBe(true);
    expect(byId(hqInsights(input({ stats: stats({ missions: { 2: 2 } }) })), 'successRate')).toBeUndefined();
  });

  it('place: the shop traded at most, only with enough trades to say so', () => {
    const trades = [{ shop: 'Dumper\'s Depot' }, { shop: 'Dumper\'s Depot' }, { shop: 'Cubby Blast' }, { shop: ' ' }];
    const p = byId(hqInsights(input({ trades })), 'topShop')!;
    expect(p.line).toEqual({ key: K + 'shop', params: { shop: 'Dumper\'s Depot' } });
    expect(p.basis).toEqual({ key: K + 'shopOf', params: { n: 2, total: 3 } });
    expect(byId(hqInsights(input({ trades: trades.slice(1, 3) })), 'topShop')).toBeUndefined();
  });

  it('cost: fines as a share of what was earned', () => {
    const f = byId(hqInsights(input({ stats: stats({ earned: 20000, fines: [2, 5000] }) })), 'fines')!;
    expect(f.line).toEqual({ key: K + 'fines', params: { amount: 5000 } });
    expect(f.basis).toEqual({ key: K + 'finesShare', params: { pct: 25, earned: 20000 } });
    expect(f.warn).toBe(true);
    expect(byId(hqInsights(input({ stats: stats({ fines: [1, 500] }) })), 'fines')!.basis?.key).toBe(K + 'finesCountOne');
  });

  it('ranks by relevance: a long pause leads, a strong trend beats a plain balance', () => {
    const list = hqInsights(
      input({
        stats: stats({ missions: { 25: 2, 26: 3 }, auec: { 25: 9000 }, earned: 9000 }),
        sessions: [session(25, 120), session(26, 40)],
      }),
    );
    expect(list[0].id).toBe('gap');
    expect(list.map((x) => x.id)).toEqual([...list].sort((a, b) => b.score - a.score).map((x) => x.id));
    expect(list.findIndex((x) => x.id === 'bestDay')).toBeLessThan(list.findIndex((x) => x.id === 'balance'));
  });

  it('every text is an i18n key under hq.start.insights with raw values, never a ready-made sentence', () => {
    const list = hqInsights(input({ stats: stats({ missions: { 1: 3, 9: 1 }, earned: 100, spent: 40, failed: 1 }), sessions: [session(1, 30), session(2, 50)] }));
    expect(list.length).toBeGreaterThan(3);
    for (const x of list) {
      expect(x.line.key.startsWith(K)).toBe(true);
      if (x.basis) expect(x.basis.key.startsWith(K)).toBe(true);
    }
  });
});
