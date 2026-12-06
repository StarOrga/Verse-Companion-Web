import { humanizeClassName } from '../../codex/codex-format';
import type { HqLiveEventRow, HqStats } from '../data/hq-db.types';
import { formatLocationName } from '../now/hq-live.util';
import type { LogbookSession } from '../stats/hq-sessions.util';

/**
 * The statistics banner of HQ Start (HQ redesign round 5: "kein news, eher statistik! die aber intelligent").
 * Statistics as INSIGHTS, not bare counters: every insight is a sentence with its figure (`line`) and, where the
 * data allows, a comparison or a reason (`basis`): a trend against the week before, a record, a notable gap, the
 * place used most. Built only from what the HQ already holds:
 *
 *  - `stats`    the `hq_stats` RPC for 30 days, which it returns in WEEK buckets (Mondays, UTC; only the 7 day
 *               range is daily): aUEC, missions, failed / abandoned contracts, fines
 *  - `sessions` the logbook's game sessions of the last 30 days (`groupSessions`), newest first
 *  - `trades`   the shops of the `shop.purchase` events of the same 30 days
 *  - `jumps`    the ship of every `qt.arrived` event ({@link jumpShips}): the desktop app reads the ship's class
 *               from the quantum arrival line of Game.log (`{ target, ship }`)
 *  - `stays`    the places of the `inventory.opened` events ({@link inventoryStays}): the only event whose payload
 *               names where the player is (`{ location }`)
 *
 * Two of them are proxies and say so in their sentence. "Most used ship" is the ship of the most quantum jumps:
 * the app uploads no boarding or flight time. "Most visited place" is the place the inventory was opened at most:
 * a quantum jump's `target` is an engine id (`ObjectContainer_RestStop`, `NavPoint_Dynamic_<n>`) that names no
 * place, and a place visited without opening the inventory leaves no event.
 *
 * Nothing is invented: an insight exists only when its numbers do, and none at all is the honest empty state.
 * The result is ranked by relevance (`score`, ties in the order below); the banner shows the first three.
 */
export type HqInsightId =
  | 'gap'
  | 'missionsTrend'
  | 'auecTrend'
  | 'playTrend'
  | 'bestPeriod'
  | 'longestSession'
  | 'successRate'
  | 'topShip'
  | 'topPlace'
  | 'topShop'
  | 'fines'
  | 'balance'
  | 'missionsMonth';

/** What kind of statement it is: the small label above the sentence. */
export type HqInsightLabel = 'trend' | 'record' | 'gap' | 'rate' | 'ship' | 'place' | 'cost' | 'balance';

/**
 * A raw value the banner formats in the reader's language: a plain number, a signed number (`+1,200`), a duration,
 * a calendar date, or text that is shown as it is (a shop's name).
 */
export type HqInsightValue = number | string | { readonly signed: number } | { readonly ms: number } | { readonly date: string };

export interface HqInsightText {
  /** i18n key under `hq.start.insights`. */
  readonly key: string;
  readonly params: Readonly<Record<string, HqInsightValue>>;
}

export interface HqInsight {
  readonly id: HqInsightId;
  readonly label: HqInsightLabel;
  /** The sentence with the figure. */
  readonly line: HqInsightText;
  /** The comparison or the reason; null where the data has none. */
  readonly basis: HqInsightText | null;
  /** A worse comparison value (`--sc-warning`): a comparison is not an error. */
  readonly warn: boolean;
  /** Relevance, higher first. */
  readonly score: number;
}

export interface HqInsightInput {
  readonly stats: HqStats | null;
  /** Newest first. */
  readonly sessions: readonly LogbookSession[];
  readonly trades: readonly { readonly shop: string }[];
  /** One per quantum arrival, with the ship's class name as the app sent it ('' = the line named none). */
  readonly jumps: readonly { readonly ship: string }[];
  /** One per stay at a place the inventory was opened at ({@link inventoryStays}), the location id as sent. */
  readonly stays: readonly { readonly place: string }[];
  readonly now: number;
}

type Ev = Pick<HqLiveEventRow, 'type' | 'at' | 'data'>;

const field = (e: Ev, key: string): string => {
  const v = e.data?.[key];
  return typeof v === 'string' ? v.trim() : '';
};

/**
 * The ship of every quantum arrival: `qt.arrived` carries `ship`, the class name of the vehicle whose navigation
 * wrote the line (`MISC_Starlancer_Max`). An arrival without one stays in the list, so the total is every jump.
 */
export function jumpShips(events: readonly Ev[]): { ship: string }[] {
  return events.filter((e) => e.type === 'qt.arrived').map((e) => ({ ship: field(e, 'ship') }));
}

/**
 * Stays at a place, from `inventory.opened` (`{ location }`). One inventory visit writes several of these events,
 * and the app repeats the last known place when the game logs an inventory open without one, so consecutive events
 * of one place within a game session are ONE stay; a different place or a session boundary starts the next. Events
 * without a place are skipped. This undercounts (a return with no other place in between is the same stay) rather
 * than count one visit twice.
 */
export function inventoryStays(events: readonly Ev[]): { place: string }[] {
  const out: { place: string }[] = [];
  let at = '';
  for (const e of [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (e.type === 'session.joined' || e.type === 'session.quit' || e.type === 'disconnect') {
      at = '';
      continue;
    }
    if (e.type !== 'inventory.opened') continue;
    const place = field(e, 'location');
    if (!place || place.toLowerCase() === at) continue;
    at = place.toLowerCase();
    out.push({ place });
  }
  return out;
}

const DAY_MS = 86_400_000;
const WEEK = 7;
/** Days without a session from which the pause is worth a sentence. */
export const INSIGHT_GAP_DAYS = 7;
/** How many insights the banner shows: one lead and two beside it. */
export const INSIGHT_SHOWN = 3;

const K = 'hq.start.insights.';
const ORDER: readonly HqInsightId[] = ['gap', 'missionsTrend', 'auecTrend', 'playTrend', 'bestPeriod','longestSession', 'successRate', 'topShip', 'topPlace', 'topShop', 'fines', 'balance', 'missionsMonth'];

const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);
/** 0..1: how far two values of one measure lie apart, relative to the larger one. */
const swing = (a: number, b: number): number => {
  const top = Math.max(Math.abs(a), Math.abs(b));
  return top === 0 ? 0 : Math.min(1, Math.abs(a - b) / top);
};
const text = (key: string, params: Record<string, HqInsightValue> = {}): HqInsightText => ({ key: K + key, params });
const rangeDays = (s: HqStats): number => (s.range === '7d' ? 7 : s.range === '30d' ? 30 : 90);

/**
 * The last FULL week and the week before it, from the series as `hq_stats` really returns it: for 30 and 90 days the
 * RPC buckets by week (Mondays, UTC), and the newest bucket is the week that still runs, so it is left out of a
 * comparison. Null for a day series (the 7 day range) and for one too short to hold two full weeks.
 */
function weeks(stats: HqStats, series: readonly { value: number }[]): { last: number; prev: number } | null {
  if (stats.bucket !== 'week' || series.length < 3) return null;
  return { last: series[series.length - 2].value, prev: series[series.length - 3].value };
}

/** 00:00 UTC of the Monday of `now`'s week: where the RPC's running week bucket starts. */
function weekStart(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - ((d.getUTCDay() + 6) % 7) * DAY_MS;
}

function gap(i: HqInsightInput): HqInsight | null {
  const last = i.sessions[0];
  if (!last || last.end === 'live') return null;
  const days = Math.floor((i.now - Date.parse(last.endedAt)) / DAY_MS);
  if (!(days >= INSIGHT_GAP_DAYS)) return null;
  return {
    id: 'gap',
    label: 'gap',
    line: text('gap', { n: days }),
    basis: text('gapLast', { dur: { ms: last.durationMs }, date: { date: last.startedAt } }),
    warn: false,
    score: 70 + Math.min(25, days),
  };
}

function missionsTrend(s: HqStats): HqInsight | null {
  const w = weeks(s, s.missions.series);
  if (!w || (w.last === 0 && w.prev === 0)) return null;
  const d = w.last - w.prev;
  const line = w.last === 0 ? text('missionsNone') : text(w.last === 1 ? 'missionsWeekOne' : 'missionsWeek', { n: w.last });
  const basis =
    w.last === 0 ? text('beforeCount', { p: w.prev })
    : w.prev === 0 ? text('noneBefore')
    : d > 0 ? text('moreThanBefore', { d, p: w.prev })
    : d < 0 ? text('fewerThanBefore', { d: -d, p: w.prev })
    : text('sameAsBefore');
  return { id: 'missionsTrend', label: 'trend', line, basis, warn: d < 0, score: 60 + Math.round(30 * swing(w.last, w.prev)) };
}

function auecTrend(s: HqStats): HqInsight | null {
  const w = weeks(s, s.auec.series);
  if (!w || (w.last === 0 && w.prev === 0)) return null;
  return {
    id: 'auecTrend',
    label: 'trend',
    line: text('auecWeek', { net: { signed: w.last } }),
    basis: text('auecBefore', { prev: { signed: w.prev } }),
    warn: w.last < w.prev,
    score: 50 + Math.round(30 * swing(w.last, w.prev)),
  };
}

function playTrend(i: HqInsightInput): HqInsight | null {
  const within = (from: number, to: number): number =>
    sum(i.sessions.filter((x) => { const t = Date.parse(x.startedAt); return t >= from && t < to; }).map((x) => x.durationMs));
  // The same two weeks the mission and aUEC trends compare: the last full one and the one before.
  const monday = weekStart(i.now);
  const last = within(monday - WEEK * DAY_MS, monday);
  const prev = within(monday - 2 * WEEK * DAY_MS, monday - WEEK * DAY_MS);
  if (last <= 0) return null;
  return {
    id: 'playTrend',
    label: 'trend',
    line: text('playWeek', { dur: { ms: last } }),
    basis: prev > 0 ? text('playBefore', { dur: { ms: prev } }) : text('playNoneBefore'),
    warn: prev > last,
    score: 45 + Math.round(25 * swing(last, prev)),
  };
}

/** The best mission bucket of the range: a week for the weekly series (30 / 90 days), a day only for a real day series. */
function bestPeriod(s: HqStats): HqInsight | null {
  const best = s.missions.series.reduce<{ bucket: string; value: number } | null>((m, p) => (!m || p.value > m.value ? p : m), null);
  if (!best || best.value < 2 || s.missions.total <= best.value) return null;
  return {
    id: 'bestPeriod',
    label: 'record',
    line: text(s.bucket === 'week' ? 'bestWeek' : 'bestDay', { n: best.value, date: { date: best.bucket } }),
    basis: text('bestShare', { pct: Math.round((best.value / s.missions.total) * 100), total: s.missions.total, days: rangeDays(s) }),
    warn: false,
    score: 55,
  };
}

function longestSession(i: HqInsightInput): HqInsight | null {
  const done = i.sessions.filter((x) => x.durationMs > 0);
  if (done.length < 2) return null;
  const top = done.reduce((m, x) => (x.durationMs > m.durationMs ? x : m));
  return {
    id: 'longestSession',
    label: 'record',
    line: text('longest', { dur: { ms: top.durationMs }, date: { date: top.startedAt } }),
    basis: text('longestAvg', { dur: { ms: Math.round(sum(done.map((x) => x.durationMs)) / done.length) }, n: done.length }),
    warn: false,
    score: 48,
  };
}

function successRate(s: HqStats): HqInsight | null {
  const lost = s.contracts.failed + s.contracts.abandoned;
  const all = s.missions.total + lost;
  if (all < 3) return null;
  const pct = Math.round((s.missions.total / all) * 100);
  return {
    id: 'successRate',
    label: 'rate',
    line: text('rate', { pct }),
    basis: text('rateOf', { done: s.missions.total, all, failed: s.contracts.failed, abandoned: s.contracts.abandoned }),
    warn: pct < 50,
    score: pct < 50 ? 72 : 42,
  };
}

/**
 * The name that leads a list alone: counted case-insensitively, empty names skipped but kept in the total. Null
 * without a clear lead (a tie names no "most") or with too little to say so (under three entries, or a top that
 * occurs once).
 */
function soleLead(names: readonly string[]): { name: string; n: number; total: number } | null {
  const counts = new Map<string, { name: string; n: number }>();
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const hit = counts.get(name.toLowerCase());
    if (hit) hit.n++;
    else counts.set(name.toLowerCase(), { name, n: 1 });
  }
  const [top, second] = [...counts.values()].sort((a, b) => b.n - a.n);
  if (!top || names.length < 3 || top.n < 2 || (second && second.n === top.n)) return null;
  return { name: top.name, n: top.n, total: names.length };
}

/** The ship of the most quantum jumps: a proxy for the ship used most, named as jumps in the sentence. */
function topShip(i: HqInsightInput): HqInsight | null {
  const top = soleLead(i.jumps.map((j) => j.ship));
  if (!top) return null;
  return {
    id: 'topShip',
    label: 'ship',
    line: text('jumpShip', { ship: humanizeClassName(top.name) }),
    basis: text('jumpShipOf', { n: top.n, total: top.total }),
    warn: false,
    score: 47,
  };
}

/** The place of the most stays with the inventory opened: a proxy for the place visited most, named as such. */
function topPlace(i: HqInsightInput): HqInsight | null {
  const top = soleLead(i.stays.map((s) => s.place));
  if (!top) return null;
  return {
    id: 'topPlace',
    label: 'place',
    line: text('inventoryPlace', { place: formatLocationName(top.name) }),
    basis: text('inventoryPlaceOf', { n: top.n, total: top.total }),
    warn: false,
    score: 46,
  };
}

function topShop(i: HqInsightInput): HqInsight | null {
  const counts = new Map<string, number>();
  for (const t of i.trades) {
    const shop = t.shop.trim();
    if (shop) counts.set(shop, (counts.get(shop) ?? 0) + 1);
  }
  const total = sum([...counts.values()]);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  if (!top || total < 3 || top[1] < 2) return null;
  return { id: 'topShop', label: 'place', line: text('shop', { shop: top[0] }), basis: text('shopOf', { n: top[1], total }), warn: false, score: 38 };
}

function fines(s: HqStats): HqInsight | null {
  if (s.fines.total <= 0 || s.fines.amount <= 0) return null;
  const share = s.auec.earned > 0 ? Math.round((s.fines.amount / s.auec.earned) * 100) : null;
  return {
    id: 'fines',
    label: 'cost',
    line: text('fines', { amount: s.fines.amount }),
    basis: share !== null && share >= 1 ? text('finesShare', { pct: share, earned: s.auec.earned }) : text(s.fines.total === 1 ? 'finesCountOne' : 'finesCount', { n: s.fines.total }),
    warn: true,
    score: 35 + (share !== null && share >= 10 ? 30 : 0),
  };
}

function balance(s: HqStats): HqInsight | null {
  if (s.auec.earned === 0 && s.auec.spent === 0) return null;
  return {
    id: 'balance',
    label: 'balance',
    line: text('balance', { net: { signed: s.auec.net } }),
    basis: text('balanceOf', { earned: s.auec.earned, spent: s.auec.spent }),
    warn: s.auec.net < 0,
    score: 30,
  };
}

/** The month's missions with their weekly pace: only when the two last weeks have nothing to compare. */
function missionsMonth(s: HqStats, haveTrend: boolean): HqInsight | null {
  if (haveTrend || s.missions.total <= 0) return null;
  const days = s.range === '7d' ? 7 : s.range === '30d' ? 30 : 90;
  return {
    id: 'missionsMonth',
    label: 'balance',
    line: text(s.missions.total === 1 ? 'missionsMonthOne' : 'missionsMonth', { n: s.missions.total, days }),
    basis: text('perWeek', { n: Math.round((s.missions.total / days) * 7 * 10) / 10 }),
    warn: false,
    score: 28,
  };
}

/** Every insight the data supports, most relevant first. An empty list means: no statistics yet. */
export function hqInsights(i: HqInsightInput): HqInsight[] {
  const s = i.stats;
  const trend = s ? missionsTrend(s) : null;
  const all: (HqInsight | null)[] = [
    gap(i),
    trend,
    s ? auecTrend(s) : null,
    playTrend(i),
    s ? bestPeriod(s) : null,
    longestSession(i),
    s ? successRate(s) : null,
    topShip(i),
    topPlace(i),
    topShop(i),
    s ? fines(s) : null,
    s ? balance(s) : null,
    s ? missionsMonth(s, !!trend) : null,
  ];
  return all
    .filter((x): x is HqInsight => x !== null)
    .sort((a, b) => b.score - a.score || ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}
