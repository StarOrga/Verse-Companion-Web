// Pure computation of the trade route finder (/codex/trade-routes, concept round 10, design "Routenkarten").
// Tested in trade-routes.util.spec.ts. Nothing here knows a page, a service or the clock (callers pass `now`).
//
// What the data can and cannot say (brief 10, "What the route finder is"): per pair the load, investment,
// revenue, profit per run, margin and profit per SCU, both price ages and a coarse nearness from the schematic
// place map. No flight time, no profit per hour, no kilometres: the app does not know them.

import { isFresh, priceAgeMs, type TerminalPrice } from '../commodities/data/commodity-prices.util';
import { priceOutliers } from '../commodities/data/price-outliers';
import { placeOfName, placeTier } from '../../hq/plan/map/hq-places';
import type { MapPlace } from '../../hq/plan/map/hq-map.types';
import { slug } from '../../hq/plan/map/hq-route';

/** What limited the load of a run. Ties go in this order: the ship first, then the wallet, then the terminals. */
export type TradeCap = 'cargo' | 'budget' | 'stock' | 'demand';
export const TRADE_CAPS: readonly TradeCap[] = ['cargo', 'budget', 'stock', 'demand'];

/**
 * Coarse nearness between two places, from the schematic map only (`hq-route.ts`):
 * `here` same place, `body` same planet system, `system` same star system, `far` another star system (a jump),
 * `unknown` when a side names no system.
 */
export type TradeNear = 'here' | 'body' | 'system' | 'far' | 'unknown';

export type TradeSort = 'profit' | 'margin' | 'perScu';
export const TRADE_SORTS: readonly TradeSort[] = ['profit', 'margin', 'perScu'];

/** One end of a pair: the terminal, its place on the schematic map and its price. */
export interface TradeStop {
  readonly terminalId: number;
  readonly terminal: string;
  readonly system: string | null;
  readonly place: string | null;
  /** Where the terminal stands on the schematic map; null when nothing is known about its name. */
  readonly at: MapPlace | null;
  /** aUEC per SCU (buy side: what you pay; sell side: what you get). */
  readonly price: number;
  readonly updatedAt: string | null;
  readonly fresh: boolean;
}

export interface TradeRoute {
  readonly commodityId: number;
  readonly commodity: string;
  readonly buy: TradeStop;
  readonly sell: TradeStop;
  /** SCU bought and sold in one run. Always ≥ 1. */
  readonly load: number;
  readonly cap: TradeCap;
  readonly investment: number;
  readonly revenue: number;
  readonly profit: number;
  /** (sell − buy) / buy, in percent. */
  readonly marginPct: number;
  readonly profitPerScu: number;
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
}

/**
 * Why a query found nothing, so the page can name the way out: `budget` (profitable pairs exist, the budget
 * buys not one SCU of any), `fresh` (the fresh filter removed every pair), `system` (the same-system filter
 * did), `start` (nothing worth buying in the start's star system), `none` (no profitable pair at all).
 */
export type TradeEmptyReason = 'budget' | 'fresh' | 'system' | 'start' | 'none';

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

/** Nearness of two stops: the schematic tier when both places are known, else the star systems alone. */
export function nearness(a: { at: MapPlace | null; system: string | null }, b: { at: MapPlace | null; system: string | null }): TradeNear {
  if (a.at && b.at) return placeTier(a.at, b.at);
  if (!a.system || !b.system) return 'unknown';
  return slug(a.system) === slug(b.system) ? 'system' : 'far';
}

/** Load of one run and what limited it. `stock`/`demand` count only where the report carries a figure. */
export function loadOf(scu: number, budget: number, buyPrice: number, stock: number | null, demand: number | null): { load: number; cap: TradeCap } {
  const limits: Record<TradeCap, number> = {
    cargo: Math.floor(scu),
    budget: buyPrice > 0 ? Math.floor(budget / buyPrice) : 0,
    stock: stock ?? Infinity,
    demand: demand ?? Infinity,
  };
  let cap: TradeCap = 'cargo';
  for (const c of TRADE_CAPS) if (limits[c] < limits[cap]) cap = c;
  return { load: Math.max(0, Math.floor(limits[cap])), cap };
}

function stopOf(p: TerminalPrice, price: number, now: number): TradeStop {
  return {
    terminalId: p.terminalId,
    terminal: p.terminal,
    system: p.system,
    place: p.place,
    at: terminalPlace(p),
    price,
    updatedAt: p.updatedAt,
    fresh: isFresh(p.updatedAt, now),
  };
}

function sortValue(r: TradeRoute, sort: TradeSort): number {
  return sort === 'margin' ? r.marginPct : sort === 'perScu' ? r.profitPerScu : r.profit;
}

/**
 * Best first by the chosen figure; ties by profit, then commodity name, then terminal ids (stable output).
 * Routes on a possible outlier price go after every other route, whatever the sort (r11-oq-uex-outliers).
 */
export function sortRoutes(routes: readonly TradeRoute[], sort: TradeSort = 'profit'): TradeRoute[] {
  return [...routes].sort(
    (a, b) =>
      Number(a.outlier) - Number(b.outlier) ||
      sortValue(b, sort) - sortValue(a, sort) ||
      b.profit - a.profit ||
      a.commodity.localeCompare(b.commodity) ||
      a.buy.terminalId - b.buy.terminalId ||
      a.sell.terminalId - b.sell.terminalId,
  );
}

interface Restrict {
  /** Only buy terminals at this place id. */
  readonly buyAt?: string | null;
  /** Only sell terminals at this place id. */
  readonly sellAt?: string | null;
}

/**
 * Every profitable buy → sell pair of the query, sorted, plus the reason when there is none. A pair is one
 * commodity bought at one terminal and sold at another for more; its load is `loadOf` (pairs whose load is 0
 * are dropped). The fresh filter applies before pairing, like the price table's.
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
    if (!s) stops.set(key, (s = stopOf(p, side === 'b' ? p.buy! : p.sell!, now)));
    return s;
  };

  // Over the whole list, so the median sees every report (the fresh filter applies per pair below).
  const outliers = priceOutliers(prices);
  const routes: TradeRoute[] = [];
  // Counters for the empty reason: profitable pairs seen before each filter cut them.
  let profitable = 0;
  let passedFresh = 0;
  let passedStart = 0;
  let passedSystem = 0;
  for (const [commodityId, g] of byCommodity) {
    for (const b of g.buys) {
      const bs = stop(b, 'b');
      if (restrict.buyAt !== undefined && bs.at?.id !== restrict.buyAt) continue;
      for (const s of g.sells) {
        if (s.terminalId === b.terminalId || s.sell! <= b.buy!) continue;
        const ss = stop(s, 's');
        if (restrict.sellAt !== undefined && ss.at?.id !== restrict.sellAt) continue;
        profitable++;
        if (q.freshOnly && !(bs.fresh && ss.fresh)) continue;
        passedFresh++;
        if (startSys && (!b.system || slug(b.system) !== startSys)) continue;
        passedStart++;
        const near = nearness(bs, ss);
        if (q.sameSystem && (near === 'far' || near === 'unknown')) continue;
        passedSystem++;
        const { load, cap } = loadOf(q.scu, q.budget, b.buy!, b.scuBuy, s.scuSell);
        if (load < 1) continue;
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
          fresh: bs.fresh && ss.fresh,
          near,
          fromStart: start ? nearness({ at: start, system: start.system }, bs) : null,
          outlier: outliers.has('buy', commodityId, b.terminalId) || outliers.has('sell', commodityId, s.terminalId),
        });
      }
    }
  }
  if (routes.length) return { routes: sortRoutes(routes, q.sort ?? 'profit'), empty: null };
  const empty: TradeEmptyReason =
    profitable === 0 ? 'none' : passedFresh === 0 ? 'fresh' : passedStart === 0 ? 'start' : passedSystem === 0 ? 'system' : 'budget';
  return { routes: [], empty };
}

/**
 * The return cargo of a route (owner's choice for r10-d-return: an opt-in view): the best pair bought at the
 * route's sell place and sold at `home` (the start place, else the route's buy place), under the same cargo,
 * budget and fresh limits. Null when the sell place or home is unknown on the schematic map, or nothing pays.
 */
export function returnCargo(prices: readonly TerminalPrice[], route: TradeRoute, q: TradeQuery): TradeRoute | null {
  const home = q.start ?? route.buy.at;
  const from = route.sell.at;
  if (!home || !from) return null;
  const back = findRoutes(prices, { ...q, start: null, sameSystem: false }, { buyAt: from.id, sellAt: home.id });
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

/** The schematic place of a picked start. */
export function startPlace(s: { system: string; name: string } | null): MapPlace | null {
  return s ? terminalPlace({ place: s.name, terminal: s.name, system: s.system }) : null;
}
