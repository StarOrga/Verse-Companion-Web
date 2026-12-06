// commodity-prices — pure helpers (tested in prices.test.ts). See index.ts.

export const CACHE_SECONDS = 600;
/**
 * When UEX fails, the last good answer of this isolate is served for up to this long, marked `stale: true`. Each
 * price keeps its own `updatedAt`, so the reader still sees how old it is; an outage no longer empties the page.
 */
export const STALE_MAX_SECONDS = 6 * 3600;
/** A stale answer is cached briefly only, so the next request tries UEX again soon. */
export const STALE_CACHE_SECONDS = 60;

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
  star_system_name?: string | null;
  planet_name?: string | null;
  moon_name?: string | null;
  orbit_name?: string | null;
  space_station_name?: string | null;
  city_name?: string | null;
  outpost_name?: string | null;
  scu_buy?: number | null;
  scu_sell?: number | null;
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
  /** Star system of the terminal (UEX `star_system_name`), null if UEX names none. */
  system: string | null;
  /** Where the terminal sits: station, city or outpost name, else the moon / planet / orbit; null if none. */
  place: string | null;
  /**
   * SCU as UEX reports them, null when the report carries none (never estimated): `scuBuy` = what the terminal
   * has on offer to buy, `scuSell` = what it takes when you sell.
   */
  scuBuy: number | null;
  scuSell: number | null;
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

/** A non-empty trimmed name, else null. */
function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() !== '' ? v.trim() : null;
}

/** A positive price, else null (UEX sends 0 for "not traded here"). */
function money(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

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
      system: text(r.star_system_name),
      place:
        text(r.space_station_name) ?? text(r.city_name) ?? text(r.outpost_name) ?? text(r.moon_name) ?? text(r.planet_name) ?? text(r.orbit_name),
      scuBuy: money(r.scu_buy),
      scuSell: money(r.scu_sell),
    });
  }
  return { source: 'uex', fetchedAt: now.toISOString(), cacheSeconds: CACHE_SECONDS, prices };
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
}

export type Plan =
  | { kind: 'commodities'; upstream: URL }
  | { kind: 'all'; upstream: URL }
  | { kind: 'single'; upstream: URL }
  | { kind: 'batch'; upstream: URL; ids: number[] }
  | { kind: 'invalid'; error: string };

const ID = /^\d{1,6}$/;
export const USAGE = `expected ?list=commodities, ?list=prices, ?id_commodity=<int> or ?ids=<int>,<int>,... (at most ${MAX_BATCH_IDS})`;

/**
 * What a query asks for and the one upstream URL that answers it. A batch never fans out: UEX has
 * `commodities_prices_all` (every commodity at every terminal, no parameters), read once and filtered here.
 */
export function planFor(base: string, params: URLSearchParams): Plan {
  if (params.get('list') === 'commodities') return { kind: 'commodities', upstream: new URL(`${base}/commodities/`) };
  // The same upstream URL as a batch: both share one cached upstream answer.
  if (params.get('list') === 'prices') return { kind: 'all', upstream: new URL(`${base}/commodities_prices_all/`) };
  if (params.has('ids')) {
    const parts = (params.get('ids') ?? '').split(',').map((p) => p.trim());
    if (parts.some((p) => !ID.test(p))) return { kind: 'invalid', error: USAGE };
    const ids = [...new Set(parts.map(Number))].sort((a, b) => a - b);
    if (ids.length > MAX_BATCH_IDS) return { kind: 'invalid', error: `too many ids (at most ${MAX_BATCH_IDS})` };
    return { kind: 'batch', upstream: new URL(`${base}/commodities_prices_all/`), ids };
  }
  const id = (params.get('id_commodity') ?? '').trim();
  if (ID.test(id)) {
    const u = new URL(`${base}/commodities_prices/`);
    u.searchParams.set('id_commodity', id);
    return { kind: 'single', upstream: u };
  }
  return { kind: 'invalid', error: USAGE };
}

/** The upstream URL for a request, or null when the query is not one of the supported shapes. */
export function upstreamFor(base: string, params: URLSearchParams): URL | null {
  const plan = planFor(base, params);
  return plan.kind === 'invalid' ? null : plan.upstream;
}

/** An upstream call that failed; `status` is what the proxy answers (502 / 504). */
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
 * The whole request logic without HTTP: query → answer. Cached per upstream URL, so every `?ids=` request
 * of a cache window shares ONE upstream call, whatever ids it names; concurrent misses share the call too.
 */
export function createResolver(deps: ResolverDeps): (params: URLSearchParams) => Promise<Answer> {
  const inFlight = new Map<string, Promise<unknown>>();

  /** The cached answer, or on an upstream failure the last good one within STALE_MAX_SECONDS (`stale: true`). */
  async function loadOrStale(plan: Exclude<Plan, { kind: 'invalid' }>): Promise<{ body: unknown; stale: boolean }> {
    try {
      return { body: await load(plan), stale: false };
    } catch (e) {
      const old = deps.cache.getStale(plan.upstream.toString(), deps.now().getTime(), STALE_MAX_SECONDS * 1000);
      if (old === undefined) throw e;
      return { body: { ...(old as object), stale: true }, stale: true };
    }
  }

  function load(plan: Exclude<Plan, { kind: 'invalid' }>): Promise<unknown> {
    const key = plan.upstream.toString();
    const hit = deps.cache.get(key, deps.now().getTime());
    if (hit) return Promise.resolve(hit);
    let pending = inFlight.get(key);
    if (!pending) {
      pending = (async () => {
        const data = await deps.fetchData(key);
        const at = deps.now();
        const body =
          plan.kind === 'commodities'
            ? { source: 'uex', fetchedAt: at.toISOString(), cacheSeconds: CACHE_SECONDS, commodities: normalizeCommodities(data) }
            : normalizePrices(data, at);
        // The full price list is never legitimately empty: answering (and caching) it would read as
        // "nothing is traded anywhere" for ten minutes.
        if ((plan.kind === 'batch' || plan.kind === 'all') && (body as CommodityPricesBody).prices.length === 0) {
          throw new UpstreamError('upstream returned no prices', 502);
        }
        deps.cache.set(key, body, at.getTime());
        return body;
      })().finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
    }
    return pending;
  }

  return async (params) => {
    const plan = planFor(deps.base, params);
    if (plan.kind === 'invalid') return { status: 400, body: { error: plan.error }, cacheSeconds: 0 };
    try {
      const { body, stale } = await loadOrStale(plan);
      const cacheSeconds = stale ? STALE_CACHE_SECONDS : CACHE_SECONDS;
      if (plan.kind === 'all') {
        const all: CommodityPricesAllBody = { ...(body as CommodityPricesBody), scope: 'all' };
        return { status: 200, body: all, cacheSeconds };
      }
      if (plan.kind !== 'batch') return { status: 200, body, cacheSeconds };
      const all = body as CommodityPricesBody;
      const wanted = new Set(plan.ids);
      const batch: CommodityPricesBatchBody = { ...all, ids: plan.ids, prices: all.prices.filter((p) => wanted.has(p.commodityId)) };
      return { status: 200, body: batch, cacheSeconds };
    } catch (e) {
      if (e instanceof UpstreamError) return { status: e.status, body: { error: e.message }, cacheSeconds: 0 };
      return { status: 502, body: { error: 'upstream fetch failed' }, cacheSeconds: 0 };
    }
  };
}

/** In-isolate TTL cache so a burst of visitors costs one upstream call per commodity. */
export class TtlCache<T> {
  private readonly store = new Map<string, { at: number; value: T }>();
  private readonly ttlMs: number;
  private readonly max: number;
  constructor(ttlMs: number, max = 200) {
    this.ttlMs = ttlMs;
    this.max = max;
  }
  get(key: string, nowMs: number): T | undefined {
    const hit = this.store.get(key);
    if (!hit || nowMs - hit.at > this.ttlMs) return undefined;
    return hit.value;
  }
  /** The entry even past its TTL, as long as it is younger than `maxAgeMs`; the stale fallback reads it. */
  getStale(key: string, nowMs: number, maxAgeMs: number): T | undefined {
    const hit = this.store.get(key);
    if (!hit || nowMs - hit.at > maxAgeMs) return undefined;
    return hit.value;
  }
  set(key: string, value: T, nowMs: number): void {
    if (this.store.size >= this.max) this.store.delete(this.store.keys().next().value as string);
    this.store.set(key, { at: nowMs, value });
  }
}
