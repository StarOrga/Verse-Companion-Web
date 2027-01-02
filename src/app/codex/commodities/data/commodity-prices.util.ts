// Pure helpers over the commodity price list (tested in commodity-prices.util.spec.ts). Shared by the
// commodity table (/codex/commodities), the shop pages and a later route finder: nothing here knows a page.

/** One commodity at one terminal, as the price proxy (UEX community data) reports it. */
export interface TerminalPrice {
  readonly commodityId: number;
  readonly commodity: string;
  readonly terminalId: number;
  readonly terminal: string;
  /** Star system of the terminal; null when the source names none (the per-commodity fallback never does). */
  readonly system: string | null;
  /** Station, city or outpost (else moon / planet); null when the source names none. */
  readonly place: string | null;
  /** UEC per SCU the terminal sells for (you buy); null = not sold here. */
  readonly buy: number | null;
  /** UEC per SCU the terminal pays (you sell); null = not bought here. */
  readonly sell: number | null;
  /** When UEX last saw this terminal's price change (ISO), null if the report carries no date. */
  readonly updatedAt: string | null;
  /** SCU on offer to buy, as a UEX report names it; null = no figure (never estimated). */
  readonly scuBuy: number | null;
  /** SCU the terminal takes when you sell, as a UEX report names it; null = no figure. */
  readonly scuSell: number | null;
  /** Box sizes in SCU the commodity is traded in here, ascending; null or absent = the report names none. */
  readonly boxes?: readonly number[] | null;
}

/** The best price of one side (buy or sell) of a commodity and where it is paid. */
export interface BestOffer {
  readonly price: number;
  readonly terminalId: number;
  readonly terminal: string;
  readonly system: string | null;
  readonly place: string | null;
  readonly updatedAt: string | null;
}

/** One row of the commodity table: the cheapest place to buy and the best-paying place to sell. */
export interface CommodityRow {
  readonly commodityId: number;
  readonly commodity: string;
  /** Lowest buy price, null when no terminal (in the filter) sells it. */
  readonly buy: BestOffer | null;
  /** Highest sell price, null when no terminal (in the filter) buys it. */
  readonly sell: BestOffer | null;
}

/** A price counts as fresh when UEX saw it change within this window ("nur frische Preise"). */
export const FRESH_MS = 72 * 60 * 60_000;

export type CommoditySort = 'name' | 'buy' | 'sell' | 'age';
export type SortDir = 'asc' | 'desc';
export const COMMODITY_SORTS: readonly CommoditySort[] = ['name', 'buy', 'sell', 'age'];

/** Age of a price in milliseconds, or null when it carries no (readable) date. */
export function priceAgeMs(updatedAt: string | null, now: number = Date.now()): number | null {
  if (!updatedAt) return null;
  const t = Date.parse(updatedAt);
  return Number.isNaN(t) ? null : Math.max(0, now - t);
}

/** True when the price is dated and younger than `FRESH_MS`. An undated price is never fresh. */
export function isFresh(updatedAt: string | null, now: number = Date.now()): boolean {
  const ms = priceAgeMs(updatedAt, now);
  return ms !== null && ms <= FRESH_MS;
}

/** The age of a price as an i18n key and its params: minutes, hours, days, or "no date". */
export function ageLabel(updatedAt: string | null, now: number = Date.now()): { key: string; params: Record<string, number> } {
  const ms = priceAgeMs(updatedAt, now);
  if (ms === null) return { key: 'codex.commodities.age.unknown', params: {} };
  const min = Math.round(ms / 60_000);
  if (min < 60) return { key: 'codex.commodities.age.min', params: { n: min } };
  const h = Math.round(min / 60);
  if (h < 48) return { key: 'codex.commodities.age.h', params: { n: h } };
  return { key: 'codex.commodities.age.d', params: { n: Math.round(h / 24) } };
}

/** The star systems the prices name, sorted; prices without a system add none. */
export function systemsOf(prices: readonly TerminalPrice[]): string[] {
  return [...new Set(prices.map((p) => p.system).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b));
}

/** Every price of one terminal (the view from a shop), sorted by commodity name. */
export function pricesAtTerminal(prices: readonly TerminalPrice[], terminalId: number): TerminalPrice[] {
  return prices.filter((p) => p.terminalId === terminalId).sort((a, b) => a.commodity.localeCompare(b.commodity));
}

export interface OfferFilter {
  /** Only terminals in this star system; null = everywhere. */
  readonly system?: string | null;
  /** Only prices younger than `FRESH_MS`. */
  readonly freshOnly?: boolean;
  readonly now?: number;
}

function offerOf(p: TerminalPrice, price: number): BestOffer {
  return { price, terminalId: p.terminalId, terminal: p.terminal, system: p.system, place: p.place, updatedAt: p.updatedAt };
}

/** `a` beats `b`: the better price, a tie goes to the more recently updated one. */
function better(a: number, aAt: string | null, b: BestOffer | null, lower: boolean): boolean {
  if (!b) return true;
  if (a !== b.price) return lower ? a < b.price : a > b.price;
  return (aAt ?? '') > (b.updatedAt ?? '');
}

/**
 * One row per commodity that has at least one buy or sell price inside the filter: its lowest buy price and its
 * highest sell price, each with terminal, place and date. Filters apply before the best is chosen, so "Stanton,
 * fresh only" names the best fresh place in Stanton, not the global best hidden.
 */
export function bestOffers(prices: readonly TerminalPrice[], filter: OfferFilter = {}): CommodityRow[] {
  const now = filter.now ?? Date.now();
  const rows = new Map<number, { commodity: string; buy: BestOffer | null; sell: BestOffer | null }>();
  for (const p of prices) {
    if (filter.system && p.system !== filter.system) continue;
    if (filter.freshOnly && !isFresh(p.updatedAt, now)) continue;
    let row = rows.get(p.commodityId);
    if (p.buy === null && p.sell === null) continue;
    if (!row) {
      row = { commodity: p.commodity, buy: null, sell: null };
      rows.set(p.commodityId, row);
    }
    if (p.buy !== null && better(p.buy, p.updatedAt, row.buy, true)) row.buy = offerOf(p, p.buy);
    if (p.sell !== null && better(p.sell, p.updatedAt, row.sell, false)) row.sell = offerOf(p, p.sell);
  }
  return [...rows].map(([commodityId, r]) => ({ commodityId, commodity: r.commodity, buy: r.buy, sell: r.sell }));
}

/** The age a row sorts by: its freshest shown price (null when neither side is dated). */
function rowAge(r: CommodityRow, now: number): number | null {
  const ages = [r.buy, r.sell].map((o) => (o ? priceAgeMs(o.updatedAt, now) : null)).filter((a): a is number => a !== null);
  return ages.length ? Math.min(...ages) : null;
}

/**
 * Rows sorted by a column. A row without the value (no buy price, no date) always sorts last, in either
 * direction; ties fall back to the commodity name.
 */
export function sortRows(rows: readonly CommodityRow[], sort: CommoditySort, dir: SortDir, now: number = Date.now()): CommodityRow[] {
  const byName = (a: CommodityRow, b: CommodityRow) => a.commodity.localeCompare(b.commodity);
  const value = (r: CommodityRow): number | null =>
    sort === 'buy' ? r.buy?.price ?? null : sort === 'sell' ? r.sell?.price ?? null : sort === 'age' ? rowAge(r, now) : null;
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    if (sort === 'name') return sign * byName(a, b);
    const va = value(a);
    const vb = value(b);
    if (va === null && vb === null) return byName(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return va !== vb ? sign * (va - vb) : byName(a, b);
  });
}

/** The direction a column starts in when first chosen: names A-Z, cheapest buy, best sell, freshest first. */
export function defaultDir(sort: CommoditySort): SortDir {
  return sort === 'sell' ? 'desc' : 'asc';
}

/** Name-only search, without case, accents or punctuation (the way the price service matches names). */
export function normName(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/**
 * The route of a terminal's shop page. ONE place decides it: the commodity table renders every terminal name
 * through `<sc-commodity-terminal>`, which shows it as plain text until the shop pages exist; then that
 * component turns this route into a real `routerLink`.
 */
export function terminalRoute(terminalId: number): string[] {
  return ['/codex', 'shops', String(terminalId)];
}
