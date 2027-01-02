// Pure computation of the trade route finder (/codex/trade-routes, concept round 10, design "Routenkarten").
// Tested in trade-routes.util.spec.ts. Nothing here knows a page, a service or the clock (callers pass `now`).
//
// What the data can and cannot say: per pair the load in whole boxes, investment, revenue, profit per run, margin,
// profit per SCU and both price ages. Where the terminals name their orbit: the distance, the quantum travel time
// of a drive and, with the player's own minutes per stop, the profit per hour (`travel.util.ts`). Without orbits
// (an older answer of the proxy) nearness falls back to the schematic place map and there is no time.

import { isFresh, priceAgeMs, type TerminalPrice } from '../commodities/data/commodity-prices.util';
import { priceOutliers } from '../commodities/data/price-outliers';
import { placeOfName, placeTier } from '../../hq/plan/map/hq-places';
import type { MapPlace } from '../../hq/plan/map/hq-map.types';
import { slug } from '../../hq/plan/map/hq-route';
import { loadableScu } from '../cargo/cargo-boxes';
import type { OrbitMap, TerminalInfo } from '../commodities/data/terminal-places';
import { QuantumDrive, Way, wayBetween, wayGm, waySeconds } from './travel.util';

/** What limited the load of a run. Ties go in this order: the ship first, then the wallet, then the terminals. */
export type LoadCap = 'cargo' | 'budget' | 'stock' | 'demand';
export const TRADE_CAPS: readonly LoadCap[] = ['cargo', 'budget', 'stock', 'demand'];
/** `box`: the limit above was not a whole number of the boxes both terminals handle, so the load is a bit less. */
export type TradeCap = LoadCap | 'box';

/** Minutes a player needs per stop (landing, loading, taking off) until they say otherwise. No source knows them. */
export const STOP_MINUTES = 10;

/**
 * Coarse nearness between two places, from the terminals' orbits, else from the schematic map (`hq-route.ts`):
 * `here` same place, `body` same planet system, `system` same star system, `far` another star system (a jump),
 * `unknown` when a side names no system.
 */
export type TradeNear = 'here' | 'body' | 'system' | 'far' | 'unknown';

export type TradeSort = 'profit' | 'perHour' | 'margin' | 'perScu';
export const TRADE_SORTS: readonly TradeSort[] = ['profit', 'perHour', 'margin', 'perScu'];

/** One end of a pair: the terminal, its place on the schematic map and its price. */
export interface TradeStop {
  readonly terminalId: number;
  readonly terminal: string;
  readonly system: string | null;
  readonly place: string | null;
  /** Where the terminal stands on the schematic map; null when nothing is known about its name. */
  readonly at: MapPlace | null;
  /** Its orbit, place and box limit as the proxy reports them; null on an older answer. */
  readonly info: TerminalInfo | null;
  /** aUEC per SCU (buy side: what you pay; sell side: what you get). */
  readonly price: number;
  readonly updatedAt: string | null;
  readonly fresh: boolean;
}

/** The flight of one run: from the start place (when there is one) to the buy terminal and on to the sell terminal. */
export interface RouteTravel {
  /** Start place to buy terminal; null without a start place, or when its distance is not known. */
  readonly approach: Way | null;
  readonly way: Way;
  /** Whole Gm of both; null when it only hops inside one orbit. */
  readonly gm: number | null;
  readonly jumps: number;
  /** Quantum travel plus the minutes at both stops; null without a drive, or with a start place out of reach of the data. */
  readonly seconds: number | null;
  /** The way is longer than one full quantum tank. False also when the tank is unknown. */
  readonly refuel: boolean;
}

export interface TradeRoute {
  readonly commodityId: number;
  readonly commodity: string;
  readonly buy: TradeStop;
  readonly sell: TradeStop;
  /** SCU bought and sold in one run, in whole boxes of `sizes`. Always ≥ 1. */
  readonly load: number;
  readonly cap: TradeCap;
  readonly investment: number;
  readonly revenue: number;
  readonly profit: number;
  /** (sell − buy) / buy, in percent. */
  readonly marginPct: number;
  readonly profitPerScu: number;
  /**
   * Box sizes both terminals (and the ship, when its grids are known) handle, ascending. Null = nobody reported
   * any; empty = the reports have no size in common, so the pair may not work and ranks after the others.
   */
  readonly sizes: readonly number[] | null;
  /** Null while the distance between the two terminals is unknown. */
  readonly travel: RouteTravel | null;
  /** Profit of one run over its time; null without a time. */
  readonly perHour: number | null;
  /** Both prices younger than `FRESH_MS`. */
  readonly fresh: boolean;
  /** Nearness of the buy place to the sell place. */
  readonly near: TradeNear;
  /** Nearness of the start place to the buy place; null without a start place. */
  readonly fromStart: TradeNear | null;
  /** The buy or the sell price is a possible outlier (`priceOutliers`); such a route ranks after every other. */
  readonly outlier: boolean;
}

export interface TradeQuery {
  /** Cargo space in SCU (a hangar ship's or typed). */
  readonly scu: number;
  /** aUEC the player can invest. */
  readonly budget: number;
  /** Where the player starts; null = anywhere ("egal"). Buy terminals must then be in its star system. */
  readonly start?: MapPlace | null;
  /** Drop every price older than `FRESH_MS` (or undated) before pairing. */
  readonly freshOnly?: boolean;
  /** Keep only pairs whose two ends are in one star system. */
  readonly sameSystem?: boolean;
  readonly sort?: TradeSort;
  readonly now: number;
  /** The terminals by id and the distances between their orbits; without them a route has no travel. */
  readonly terminals?: ReadonlyMap<number, TerminalInfo>;
  readonly map?: OrbitMap | null;
  /** The terminal the player starts at (any of the start place): the way there is part of the time. */
  readonly startTerminal?: TerminalInfo | null;
  readonly drive?: QuantumDrive | null;
  /** The player's own minutes per stop (`STOP_MINUTES`). */
  readonly stopMinutes?: number;
  /** How far the ship's full quantum tank carries; null = unknown. */
  readonly rangeGm?: number | null;
  /** Box sizes the ship's cargo grids take; null = unknown, nothing is ruled out. */
  readonly shipSizes?: readonly number[] | null;
}

/**
 * Why a query found nothing, so the page can name the way out: `budget` (profitable pairs exist, the budget
 * buys not one SCU of any), `box` (what it buys does not fill one box of any pair), `fresh` (the fresh filter removed every pair), `system` (the same-system filter
 * did), `start` (nothing worth buying in the start's star system), `none` (no profitable pair at all).
 */
export type TradeEmptyReason = 'budget' | 'box' | 'fresh' | 'system' | 'start' | 'none';

export interface TradeResult {
  readonly routes: readonly TradeRoute[];
  /** Null when there are routes. */
  readonly empty: TradeEmptyReason | null;
}

/** Where a terminal stands: its place name first, then its terminal name; a planet found wins over none. */
export function terminalPlace(p: Pick<TerminalPrice, 'place' | 'terminal' | 'system'>): MapPlace | null {
  const byPlace = p.place ? placeOfName(p.place, p.system) : null;
  if (byPlace?.planet) return byPlace;
  const byTerminal = p.terminal ? placeOfName(p.terminal, p.system) : null;
  if (byTerminal?.planet) return { ...byTerminal, id: byPlace?.id ?? byTerminal.id, location: byPlace?.location ?? byTerminal.location };
  return byPlace ?? byTerminal;
}

interface Placed {
  readonly at: MapPlace | null;
  readonly system: string | null;
  readonly info?: TerminalInfo | null;
}

/** Nearness of two stops: by orbit when both are known, by the schematic tier next, else the star systems alone. */
export function nearness(a: Placed, b: Placed): TradeNear {
  if (a.info?.orbitId && b.info?.orbitId) {
    if (a.info.orbitId === b.info.orbitId) return a.info.place !== null && a.info.place === b.info.place ? 'here' : 'body';
    return a.info.system === b.info.system ? 'system' : 'far';
  }
  if (a.at && b.at) return placeTier(a.at, b.at);
  if (!a.system || !b.system) return 'unknown';
  return slug(a.system) === slug(b.system) ? 'system' : 'far';
}

/** Load of one run and what limited it. `stock`/`demand` count only where the report carries a figure. */
export function loadOf(scu: number, budget: number, buyPrice: number, stock: number | null, demand: number | null): { load: number; cap: LoadCap } {
  const limits: Record<LoadCap, number> = {
    cargo: Math.floor(scu),
    budget: buyPrice > 0 ? Math.floor(budget / buyPrice) : 0,
    stock: stock ?? Infinity,
    demand: demand ?? Infinity,
  };
  let cap: LoadCap = 'cargo';
  for (const c of TRADE_CAPS) if (limits[c] < limits[cap]) cap = c;
  return { load: Math.max(0, Math.floor(limits[cap])), cap };
}

/** What every list of sizes that says something has in common, ascending; null when none does. */
export function commonSizes(...lists: readonly (readonly number[] | null | undefined)[]): readonly number[] | null {
  const known = lists.filter((l): l is readonly number[] => !!l && l.length > 0);
  if (!known.length) return null;
  return [...known[0]].filter((s) => known.every((l) => l.includes(s))).sort((a, b) => a - b);
}

/** One place, whatever the source of its name: two terminals of a city are one place. */
function placeKey(s: Placed): string | null {
  return s.info?.place ? `${s.info.system}|${s.info.place}` : (s.at?.id ?? null);
}

function stopOf(p: TerminalPrice, price: number, now: number, info: TerminalInfo | null): TradeStop {
  return {
    terminalId: p.terminalId,
    terminal: p.terminal,
    system: p.system,
    place: p.place,
    at: terminalPlace(p),
    info,
    price,
    updatedAt: p.updatedAt,
    fresh: isFresh(p.updatedAt, now),
  };
}

function sortValue(r: TradeRoute, sort: TradeSort): number {
  return sort === 'margin' ? r.marginPct : sort === 'perScu' ? r.profitPerScu : sort === 'perHour' ? (r.perHour ?? -1) : r.profit;
}

/** Not to be trusted as it stands: a price far off the others, or no box both terminals handle. */
const doubtful = (r: TradeRoute) => r.outlier || r.sizes?.length === 0;

/**
 * Best first by the chosen figure; ties by profit, then commodity name, then terminal ids (stable output).
 * Routes on a possible outlier price (r11-oq-uex-outliers) or without a common box size go after every other
 * route, whatever the sort.
 */
export function sortRoutes(routes: readonly TradeRoute[], sort: TradeSort = 'profit'): TradeRoute[] {
  return [...routes].sort(
    (a, b) =>
      Number(doubtful(a)) - Number(doubtful(b)) ||
      sortValue(b, sort) - sortValue(a, sort) ||
      b.profit - a.profit ||
      a.commodity.localeCompare(b.commodity) ||
      a.buy.terminalId - b.buy.terminalId ||
      a.sell.terminalId - b.sell.terminalId,
  );
}

interface Restrict {
  /** Only buy terminals at this place (`placeKey`). */
  readonly buyAt?: string | null;
  /** Only sell terminals at this place (`placeKey`). */
  readonly sellAt?: string | null;
}

/**
 * Every profitable buy → sell pair of the query, sorted, plus the reason when there is none. A pair is one
 * commodity bought at one terminal and sold at another for more; its load is `loadOf` in whole boxes (pairs whose
 * load is 0 are dropped). The fresh filter applies before pairing, like the price table's.
 */
export function findRoutes(prices: readonly TerminalPrice[], q: TradeQuery, restrict: Restrict = {}): TradeResult {
  const now = q.now;
  const start = q.start ?? null;
  const startSys = start ? slug(start.system) : null;
  const byCommodity = new Map<number, { buys: TerminalPrice[]; sells: TerminalPrice[] }>();
  for (const p of prices) {
    let g = byCommodity.get(p.commodityId);
    if (!g) byCommodity.set(p.commodityId, (g = { buys: [], sells: [] }));
    if (p.buy !== null) g.buys.push(p);
    if (p.sell !== null) g.sells.push(p);
  }
  const stops = new Map<string, TradeStop>();
  const stop = (p: TerminalPrice, side: 'b' | 's'): TradeStop => {
    const key = `${side}${p.commodityId}:${p.terminalId}`;
    let s = stops.get(key);
    if (!s) stops.set(key, (s = stopOf(p, side === 'b' ? p.buy! : p.sell!, now, q.terminals?.get(p.terminalId) ?? null)));
    return s;
  };
  const travels = travelFinder(q);

  // Over the whole list, so the median sees every report (the fresh filter applies per pair below).
  const outliers = priceOutliers(prices);
  const routes: TradeRoute[] = [];
  // Counters for the empty reason: profitable pairs seen before each filter cut them.
  let profitable = 0;
  let passedFresh = 0;
  let passedStart = 0;
  let passedSystem = 0;
  let passedBudget = 0;
  for (const [commodityId, g] of byCommodity) {
    for (const b of g.buys) {
      const bs = stop(b, 'b');
      if (restrict.buyAt !== undefined && placeKey(bs) !== restrict.buyAt) continue;
      for (const s of g.sells) {
        if (s.terminalId === b.terminalId || s.sell! <= b.buy!) continue;
        const ss = stop(s, 's');
        if (restrict.sellAt !== undefined && placeKey(ss) !== restrict.sellAt) continue;
        profitable++;
        if (q.freshOnly && !(bs.fresh && ss.fresh)) continue;
        passedFresh++;
        if (startSys && (!b.system || slug(b.system) !== startSys)) continue;
        passedStart++;
        const near = nearness(bs, ss);
        if (q.sameSystem && (near === 'far' || near === 'unknown')) continue;
        passedSystem++;
        const limit = loadOf(q.scu, q.budget, b.buy!, b.scuBuy, s.scuSell);
        if (limit.load < 1) continue;
        passedBudget++;
        const sizes = commonSizes(b.boxes, s.boxes, q.shipSizes);
        const load = sizes?.length ? loadableScu(limit.load, sizes) : limit.load;
        if (load < 1) continue;
        const cap: TradeCap = load < limit.load ? 'box' : limit.cap;
        const travel = travels(bs, ss);
        const per = s.sell! - b.buy!;
        routes.push({
          commodityId,
          commodity: b.commodity || s.commodity,
          buy: bs,
          sell: ss,
          load,
          cap,
          investment: load * b.buy!,
          revenue: load * s.sell!,
          profit: load * per,
          marginPct: (per / b.buy!) * 100,
          profitPerScu: per,
          sizes,
          travel,
          perHour: travel?.seconds ? (load * per * 3600) / travel.seconds : null,
          fresh: bs.fresh && ss.fresh,
          near,
          fromStart: start ? nearness({ at: start, system: start.system, info: q.startTerminal }, bs) : null,
          outlier: outliers.has('buy', commodityId, b.terminalId) || outliers.has('sell', commodityId, s.terminalId),
        });
      }
    }
  }
  if (routes.length) return { routes: sortRoutes(routes, q.sort ?? 'profit'), empty: null };
  const empty: TradeEmptyReason =
    profitable === 0 ? 'none' : passedFresh === 0 ? 'fresh' : passedStart === 0 ? 'start' : passedSystem === 0 ? 'system' : passedBudget === 0 ? 'budget' : 'box';
  return { routes: [], empty };
}

/** The flight of a pair, each pair of terminals computed once per query. */
function travelFinder(q: TradeQuery): (buy: TradeStop, sell: TradeStop) => RouteTravel | null {
  const { map, drive } = q;
  const stops = 2 * Math.max(0, q.stopMinutes ?? STOP_MINUTES) * 60;
  const memo = new Map<string, { way: Way; seconds: number | null } | null>();
  const leg = (a: TerminalInfo | null, b: TerminalInfo | null) => {
    if (!map || !a || !b) return null;
    const key = `${a.id}:${b.id}`;
    let hit = memo.get(key);
    if (hit === undefined) {
      const way = wayBetween(a, b, map);
      memo.set(key, (hit = way && { way, seconds: drive ? waySeconds(way, drive) : null }));
    }
    return hit;
  };
  return (buy, sell) => {
    const main = leg(buy.info, sell.info);
    if (!main) return null;
    const approach = q.start ? leg(q.startTerminal ?? null, buy.info) : null;
    const before = q.start ? (approach?.seconds ?? null) : 0;
    const gms = [approach ? wayGm(approach.way) : null, wayGm(main.way)].filter((n): n is number => n !== null);
    const gm = gms.length ? gms.reduce((a, b) => a + b, 0) : null;
    return {
      approach: approach?.way ?? null,
      way: main.way,
      gm,
      jumps: main.way.jumps + (approach?.way.jumps ?? 0),
      seconds: main.seconds === null || before === null ? null : main.seconds + before + stops,
      refuel: !!q.rangeGm && gm !== null && gm > q.rangeGm,
    };
  };
}

/**
 * The return cargo of a route (owner's choice for r10-d-return: an opt-in view): the best pair bought at the
 * route's sell place and sold at `home` (the start place, else the route's buy place), under the same cargo,
 * budget and fresh limits. Null when the sell place or home is unknown, or nothing pays.
 */
export function returnCargo(prices: readonly TerminalPrice[], route: TradeRoute, q: TradeQuery): TradeRoute | null {
  const home = q.start ? placeKey({ at: q.start, system: q.start.system, info: q.startTerminal }) : placeKey(route.buy);
  const from = placeKey(route.sell);
  if (!home || !from) return null;
  const back = findRoutes(prices, { ...q, start: null, startTerminal: null, sameSystem: false }, { buyAt: from, sellAt: home });
  return back.routes[0] ?? null;
}

/** Age of a price in hours (rounded down), or null; for analytics-free display decisions and tests. */
export function ageHours(updatedAt: string | null, now: number): number | null {
  const ms = priceAgeMs(updatedAt, now);
  return ms === null ? null : Math.floor(ms / 3_600_000);
}

/** A number from a query value: finite and > 0, else null (a hand-edited link never breaks the page). */
export function positiveNumber(raw: string | null | undefined, max = 1e12): number | null {
  if (raw === null || raw === undefined || raw.trim() === '') return null;
  const n = Number(raw.replace(/[\s.,_'](?=\d{3}\b)/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : null;
}

/** A start place as one query value `System|Place`; null for anything else. */
export function parseStart(raw: string | null | undefined): { system: string; name: string } | null {
  if (!raw) return null;
  const i = raw.indexOf('|');
  if (i <= 0 || i === raw.length - 1) return null;
  const system = raw.slice(0, i).trim();
  const name = raw.slice(i + 1).trim();
  return system && name ? { system, name } : null;
}

/** The start places the prices name: every distinct place with a star system, sorted by system, then name. */
export function startPlaces(prices: readonly TerminalPrice[]): { system: string; name: string }[] {
  const seen = new Map<string, { system: string; name: string }>();
  for (const p of prices) {
    if (!p.system) continue;
    const name = p.place ?? p.terminal;
    if (!name) continue;
    seen.set(`${p.system}|${name}`, { system: p.system, name });
  }
  return [...seen.values()].sort((a, b) => a.system.localeCompare(b.system) || a.name.localeCompare(b.name));
}

/** Any terminal of the picked start place: all of them share its orbit. */
export function startTerminal(s: { system: string; name: string } | null, terminals: ReadonlyMap<number, TerminalInfo>): TerminalInfo | null {
  if (!s) return null;
  for (const t of terminals.values()) if (t.system === s.system && t.place === s.name) return t;
  return null;
}

/** The schematic place of a picked start. */
export function startPlace(s: { system: string; name: string } | null): MapPlace | null {
  return s ? terminalPlace({ place: s.name, terminal: s.name, system: s.system }) : null;
}
