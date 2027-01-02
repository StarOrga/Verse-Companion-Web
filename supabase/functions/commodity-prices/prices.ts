// commodity-prices — pure helpers (tested in prices.test.ts). See index.ts.
import type { TtlCache } from '../_shared/ttl-cache.ts';
import { boxSizes, distancesBody, indexTerminals, systemsOfTerminals } from './places.ts';
import type { TerminalIndex, TerminalInfo } from './places.ts';
export { TtlCache } from '../_shared/ttl-cache.ts';

export const CACHE_SECONDS = 600;
/**
 * When UEX fails, the last good answer of this isolate is served for up to this long, marked `stale: true`. Each
 * price keeps its own `updatedAt`, so the reader still sees how old it is; an outage no longer empties the page.
 */
export const STALE_MAX_SECONDS = 6 * 3600;
/** A stale answer is cached briefly only, so the next request tries UEX again soon. */
export const STALE_CACHE_SECONDS = 60;
/** Terminals, orbits and jump points move with a game patch, not with a price report. */
export const PLACES_CACHE_SECONDS = 6 * 3600;
/** While UEX does not answer for the places, the last ones stay good for a week. */
export const PLACES_STALE_MAX_SECONDS = 7 * 24 * 3600;

export interface UexCommodityPriceRow {
  id_commodity?: number;
  id_terminal?: number;
  commodity_name?: string | null;
  terminal_name?: string | null;
  price_buy?: number | null;
  price_sell?: number | null;
  price_buy_avg?: number | null;
  price_sell_avg?: number | null;
  date_modified?: number | null;
  scu_buy?: number | null;
  scu_sell?: number | null;
  container_sizes?: string | null;
}

export interface CommodityPrice {
  commodityId: number;
  commodity: string;
  terminalId: number;
  terminal: string;
  /** UEC per SCU; null = not bought / sold here. */
  buy: number | null;
  sell: number | null;
  buyAvg: number | null;
  sellAvg: number | null;
  /** When UEX last saw the price change: ISO-8601 from the response's `date_modified` (unix seconds). Null if absent. */
  updatedAt: string | null;
  /** Star system of the terminal (UEX `terminals`), null if UEX names none or its terminal list did not answer. */
  system: string | null;
  /** Where the terminal sits: station, city or outpost name, else the moon / planet / orbit; null like `system`. */
  place: string | null;
  /**
   * SCU as UEX reports them, null when the report carries none (never estimated): `scuBuy` = what the terminal
   * has on offer to buy, `scuSell` = what it takes when you sell.
   */
  scuBuy: number | null;
  scuSell: number | null;
  /** Box sizes in SCU this commodity is traded in here, ascending; null when the report names none. */
  boxes: number[] | null;
}

export interface CommodityPricesBody {
  source: 'uex';
  /** When this proxy fetched from UEX. The age of a single price is its own `updatedAt`. */
  fetchedAt: string;
  cacheSeconds: number;
  prices: CommodityPrice[];
}

export interface CommodityEntry {
  id: number;
  name: string;
}

/** A positive price, else null (UEX sends 0 for "not traded here"). */
function money(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/** The rows of `commodities_prices_all`. They name no place: `withPlaces` adds it. */
export function normalizePrices(rows: unknown, now: Date): CommodityPricesBody {
  const list = Array.isArray(rows) ? (rows as UexCommodityPriceRow[]) : [];
  const prices: CommodityPrice[] = [];
  for (const r of list) {
    if (typeof r?.id_commodity !== 'number' || typeof r?.id_terminal !== 'number') continue;
    const ts = typeof r.date_modified === 'number' && r.date_modified > 0 ? r.date_modified : null;
    prices.push({
      commodityId: r.id_commodity,
      commodity: r.commodity_name ?? '',
      terminalId: r.id_terminal,
      terminal: r.terminal_name ?? '',
      buy: money(r.price_buy),
      sell: money(r.price_sell),
      buyAvg: money(r.price_buy_avg),
      sellAvg: money(r.price_sell_avg),
      updatedAt: ts === null ? null : new Date(ts * 1000).toISOString(),
      system: null,
      place: null,
      scuBuy: money(r.scu_buy),
      scuSell: money(r.scu_sell),
      boxes: boxSizes(r.container_sizes),
    });
  }
  return { source: 'uex', fetchedAt: now.toISOString(), cacheSeconds: CACHE_SECONDS, prices };
}

/** The same prices, each with the star system and place its terminal stands in. */
export function withPlaces(body: CommodityPricesBody, terminals: TerminalIndex): CommodityPricesBody {
  return {
    ...body,
    prices: body.prices.map((p) => {
      const at = terminals.byId.get(p.terminalId);
      return at ? { ...p, system: at.system, place: at.place } : p;
    }),
  };
}

/** The terminals a price list names, in id order. */
function terminalsOf(prices: readonly CommodityPrice[], terminals: TerminalIndex): TerminalInfo[] {
  const ids = [...new Set(prices.map((p) => p.terminalId))].sort((a, b) => a - b);
  return ids.flatMap((id) => terminals.byId.get(id) ?? []);
}

export function normalizeCommodities(rows: unknown): CommodityEntry[] {
  const list = Array.isArray(rows) ? (rows as { id?: number; name?: string }[]) : [];
  return list
    .filter((r) => typeof r?.id === 'number' && typeof r?.name === 'string' && r.name !== '')
    .map((r) => ({ id: r.id as number, name: r.name as string }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Most commodity ids one `?ids=` request may name. A longer list is refused, never cut short. */
export const MAX_BATCH_IDS = 100;

/** `?ids=` answer: the prices of the named commodities at every terminal, in one response. */
export interface CommodityPricesBatchBody extends CommodityPricesBody {
  /** The ids that were asked for (unique, ascending). The mark of the batch shape. */
  ids: number[];
}

/** `?list=prices` answer: every commodity at every terminal in one response. `scope` marks the shape. */
export interface CommodityPricesAllBody extends CommodityPricesBody {
  scope: 'all';
  /** The terminals the prices name; empty while UEX's terminal list does not answer. */
  terminals: TerminalInfo[];
}

export type Plan =
  | { kind: 'commodities'; upstream: URL }
  | { kind: 'all'; upstream: URL }
  | { kind: 'single'; upstream: URL; id: number }
  | { kind: 'batch'; upstream: URL; ids: number[] }
  | { kind: 'distances'; upstream: URL }
  | { kind: 'invalid'; error: string };

const ID = /^\d{1,6}$/;
export const USAGE = `expected ?list=commodities, ?list=prices, ?list=distances, ?id_commodity=<int> or ?ids=<int>,<int>,... (at most ${MAX_BATCH_IDS})`;

/**
 * What a query asks for and the one upstream URL that answers it. UEX has `commodities_prices_all` (every
 * commodity at every terminal, no parameters): every price question reads it once and filters here, so no
 * number a caller makes up can cost a further call on the shared quota.
 */
export function planFor(base: string, params: URLSearchParams): Plan {
  if (params.get('list') === 'commodities') return { kind: 'commodities', upstream: new URL(`${base}/commodities/`) };
  // The same upstream URL as a batch: both share one cached upstream answer.
  if (params.get('list') === 'prices') return { kind: 'all', upstream: new URL(`${base}/commodities_prices_all/`) };
  // Which orbits count depends on where the prices are, so this form starts from the same answer too.
  if (params.get('list') === 'distances') return { kind: 'distances', upstream: new URL(`${base}/commodities_prices_all/`) };
  if (params.has('ids')) {
    const parts = (params.get('ids') ?? '').split(',').map((p) => p.trim());
    if (parts.some((p) => !ID.test(p))) return { kind: 'invalid', error: USAGE };
    const ids = [...new Set(parts.map(Number))].sort((a, b) => a - b);
    if (ids.length > MAX_BATCH_IDS) return { kind: 'invalid', error: `too many ids (at most ${MAX_BATCH_IDS})` };
    return { kind: 'batch', upstream: new URL(`${base}/commodities_prices_all/`), ids };
  }
  const id = (params.get('id_commodity') ?? '').trim();
  if (ID.test(id)) return { kind: 'single', upstream: new URL(`${base}/commodities_prices_all/`), id: Number(id) };
  return { kind: 'invalid', error: USAGE };
}

/** The upstream URL for a request, or null when the query is not one of the supported shapes. */
export function upstreamFor(base: string, params: URLSearchParams): URL | null {
  const plan = planFor(base, params);
  return plan.kind === 'invalid' ? null : plan.upstream;
}

/** An upstream call that failed; `status` is what the proxy answers (502 / 504; 429 = this caller's own limit). */
export class UpstreamError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}

export interface Answer {
  status: number;
  body: unknown;
  /** > 0: the answer may be cached this long (Cache-Control). */
  cacheSeconds: number;
}

export interface ResolverDeps {
  base: string;
  cache: TtlCache<unknown>;
  now: () => Date;
  /** GET the upstream URL and return its `data` field; throws `UpstreamError`. */
  fetchData: (url: string) => Promise<unknown>;
}

/**
 * The whole request logic without HTTP: query → answer. Cached per upstream URL, so every price request
 * of a cache window shares ONE upstream call, whatever ids it names; concurrent misses share the call too.
 * The places (terminals, distances, jump points) have a cache of their own that lasts PLACES_CACHE_SECONDS.
 * `mayCall` is asked only when this request would cause an upstream call for prices or commodities; false = the
 * last good prices if there are any (`stale: true`), else 429.
 */
export function createResolver(deps: ResolverDeps): (params: URLSearchParams, mayCall?: () => boolean) => Promise<Answer> {
  const inFlight = new Map<string, Promise<unknown>>();
  const placesCache = new Map<string, { at: number; value: unknown }>();
  /** Until when a places URL that just failed is left alone (a failure is not asked again by every request). */
  const placesRest = new Map<string, number>();
  let joined: { body: CommodityPricesBody; terminals: TerminalIndex; out: CommodityPricesBody } | null = null;

  /** The cached answer, or on an upstream failure the last good one within STALE_MAX_SECONDS (`stale: true`). */
  async function loadOrStale(plan: Exclude<Plan, { kind: 'invalid' }>, mayCall: () => boolean): Promise<{ body: unknown; stale: boolean }> {
    try {
      return { body: await load(plan, mayCall), stale: false };
    } catch (e) {
      const old = deps.cache.getStale(plan.upstream.toString(), deps.now().getTime(), STALE_MAX_SECONDS * 1000);
      if (old === undefined) throw e;
      return { body: { ...(old as object), stale: true }, stale: true };
    }
  }

  async function load(plan: Exclude<Plan, { kind: 'invalid' }>, mayCall: () => boolean): Promise<unknown> {
    const key = plan.upstream.toString();
    const hit = deps.cache.get(key, deps.now().getTime());
    if (hit) return hit;
    let pending = inFlight.get(key);
    if (!pending) {
      if (!mayCall()) throw new UpstreamError('rate_limited', 429);
      pending = (async () => {
        const data = await deps.fetchData(key);
        const at = deps.now();
        const body =
          plan.kind === 'commodities'
            ? { source: 'uex', fetchedAt: at.toISOString(), cacheSeconds: CACHE_SECONDS, commodities: normalizeCommodities(data) }
            : normalizePrices(data, at);
        // The full price list is never legitimately empty: answering (and caching) it would read as
        // "nothing is traded anywhere" for ten minutes.
        if (plan.kind !== 'commodities' && (body as CommodityPricesBody).prices.length === 0) {
          throw new UpstreamError('upstream returned no prices', 502);
        }
        deps.cache.set(key, body, at.getTime());
        return body;
      })().finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  }

  /**
   * One places answer, parsed by `read` (null = unusable). Fresh from the cache, else from UEX, else the last good one
   * within PLACES_STALE_MAX_SECONDS, else null. Never throws: prices without a place still answer the question.
   */
  async function place<T>(path: string, read: (data: unknown) => T | null): Promise<T | null> {
    const key = `${deps.base}/${path}`;
    const nowMs = deps.now().getTime();
    const hit = placesCache.get(key);
    if (hit && nowMs - hit.at <= PLACES_CACHE_SECONDS * 1000) return hit.value as T;
    const old = hit && nowMs - hit.at <= PLACES_STALE_MAX_SECONDS * 1000 ? (hit.value as T) : null;
    if ((placesRest.get(key) ?? 0) > nowMs) return old;
    let pending = inFlight.get(key) as Promise<T | null> | undefined;
    if (!pending) {
      pending = (async () => {
        const value = await deps.fetchData(key).then(read, () => null);
        if (value === null) placesRest.set(key, deps.now().getTime() + STALE_CACHE_SECONDS * 1000);
        else placesCache.set(key, { at: deps.now().getTime(), value });
        return value;
      })().finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return (await pending) ?? old;
  }

  const loadTerminals = () =>
    place('terminals/', (data) => {
      const index = indexTerminals(data);
      return index.byId.size ? index : null;
    });
  const rowsOf = (data: unknown): unknown[] | null => (Array.isArray(data) && data.length ? data : null);

  function join(body: CommodityPricesBody, terminals: TerminalIndex | null): CommodityPricesBody {
    if (!terminals) return body;
    if (joined?.body !== body || joined.terminals !== terminals) joined = { body, terminals, out: withPlaces(body, terminals) };
    return joined.out;
  }

  /** `?list=distances`. Without the terminals or any distance there is nothing to answer: a failure, not an empty map. */
  async function distances(prices: CommodityPricesBody): Promise<Answer> {
    const terminals = await loadTerminals();
    if (!terminals) throw new UpstreamError('upstream returned no terminals', 502);
    const ids = prices.prices.map((p) => p.terminalId);
    const systems = systemsOfTerminals(terminals, ids);
    const [jumps, ...rows] = await Promise.all([
      place('jump_points/', rowsOf),
      ...systems.map((s) => place(`orbits_distances/?id_star_system=${s.id}`, rowsOf)),
    ]);
    // One star system without distances reads as "unknown" on the page for ten minutes, not for hours.
    const complete = jumps !== null && rows.every((r) => r !== null);
    const cacheSeconds = complete ? PLACES_CACHE_SECONDS : CACHE_SECONDS;
    const body = distancesBody(terminals, ids, rows, jumps, deps.now(), cacheSeconds);
    if (body.legs.length === 0) throw new UpstreamError('upstream returned no distances', 502);
    return { status: 200, body, cacheSeconds };
  }

  return async (params, mayCall = () => true) => {
    const plan = planFor(deps.base, params);
    if (plan.kind === 'invalid') return { status: 400, body: { error: plan.error }, cacheSeconds: 0 };
    try {
      if (plan.kind === 'commodities') {
        const { body, stale } = await loadOrStale(plan, mayCall);
        return { status: 200, body, cacheSeconds: stale ? STALE_CACHE_SECONDS : CACHE_SECONDS };
      }
      // Both at once: a cold worker then waits for the slower one, not for their sum.
      const [loaded, terminals] = await Promise.all([loadOrStale(plan, mayCall), loadTerminals()]);
      const all = join(loaded.body as CommodityPricesBody, terminals);
      if (plan.kind === 'distances') return await distances(all);
      // Without places the answer is kept briefly only, so they appear as soon as UEX names them again.
      const cacheSeconds = loaded.stale || !terminals ? STALE_CACHE_SECONDS : CACHE_SECONDS;
      if (plan.kind === 'all') {
        const body: CommodityPricesAllBody = { ...all, scope: 'all', terminals: terminals ? terminalsOf(all.prices, terminals) : [] };
        return { status: 200, body, cacheSeconds };
      }
      if (plan.kind === 'single') {
        return { status: 200, body: { ...all, prices: all.prices.filter((p) => p.commodityId === plan.id) }, cacheSeconds };
      }
      const wanted = new Set(plan.ids);
      const batch: CommodityPricesBatchBody = { ...all, ids: plan.ids, prices: all.prices.filter((p) => wanted.has(p.commodityId)) };
      return { status: 200, body: batch, cacheSeconds };
    } catch (e) {
      if (e instanceof UpstreamError) return { status: e.status, body: { error: e.message }, cacheSeconds: 0 };
      return { status: 502, body: { error: 'upstream fetch failed' }, cacheSeconds: 0 };
    }
  };
}
