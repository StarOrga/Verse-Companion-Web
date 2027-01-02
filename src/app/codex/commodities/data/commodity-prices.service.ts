import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { toErrorKey } from '../../../core/describe-error';
import { logWarn } from '../../../core/log';
import { TerminalPrice } from './commodity-prices.util';
import { OrbitMap, TerminalInfo, readOrbitMap, readTerminals } from './terminal-places';

export type CommodityPricesState = 'idle' | 'loading' | 'ready' | 'error';
/**
 * `full` = every price with system and place (`?list=prices`); `partial` = the per-commodity fallback of the
 * function deployed before `?list=prices`: prices and dates, but no system or place.
 */
export type PriceCoverage = 'full' | 'partial';

/** A second `load()` inside this window reuses what is there (the proxy caches for 10 minutes itself). */
export const COMMODITY_PRICES_REFRESH_MS = 10 * 60_000;
const REQUEST_TIMEOUT_MS = 20_000;
const PARALLEL = 6;
/**
 * sessionStorage flag: this browser session already learned that the deployed proxy refuses `?list=prices`, so a
 * later visit goes straight to the per-commodity form instead of paying a 400 first.
 */
export const BATCH_UNSUPPORTED_KEY = 'sc.commodityPrices.batchUnsupported';

function batchKnownUnsupported(): boolean {
  try {
    return sessionStorage.getItem(BATCH_UNSUPPORTED_KEY) === '1';
  } catch {
    return false;
  }
}
function rememberBatchUnsupported(): void {
  try {
    sessionStorage.setItem(BATCH_UNSUPPORTED_KEY, '1');
  } catch {
    /* private mode or storage off: the next visit asks again, nothing else changes */
  }
}

type RawPrice = Partial<Record<keyof TerminalPrice, unknown>>;
interface AllBody {
  scope?: unknown;
  prices?: unknown;
  terminals?: unknown;
  fetchedAt?: unknown;
}
interface ListBody {
  commodities?: { id: number; name: string }[];
}

/** The proxy answered 200 without the expected list. */
class PriceListMissingError extends Error {
  /** Read by `describeError`: an upstream that answers nonsense is a server-side failure. */
  readonly status = 502;
  constructor() {
    super('price list missing in the price proxy response');
    this.name = 'PriceListMissingError';
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const sizes = (v: unknown): number[] | null => {
  const list = Array.isArray(v) ? v.filter((n): n is number => num(n) !== null) : [];
  return list.length ? list : null;
};

/** One raw row of the proxy as a `TerminalPrice`, or null when it names no commodity or terminal. */
export function toTerminalPrice(r: RawPrice | null | undefined): TerminalPrice | null {
  if (!r || typeof r.commodityId !== 'number' || typeof r.terminalId !== 'number') return null;
  return {
    commodityId: r.commodityId,
    commodity: str(r.commodity) ?? '',
    terminalId: r.terminalId,
    terminal: str(r.terminal) ?? '',
    system: str(r.system),
    place: str(r.place),
    buy: num(r.buy),
    sell: num(r.sell),
    updatedAt: str(r.updatedAt),
    scuBuy: num(r.scuBuy),
    scuSell: num(r.scuSell),
    boxes: sizes(r.boxes),
  };
}

/**
 * Every commodity price at every terminal, read through the price proxy (edge function `commodity-prices`,
 * public, no key in the client; the data is UEX community data). Shared by the commodity table, the shop pages
 * and a later route finder: read `prices()`, call `load()`.
 *
 * Asks `?list=prices` (one answer with system and place). A proxy that refuses it (HTTP 400, the function
 * deployed before that form) or answers another shape is read the old way: the commodity list, then one
 * `?id_commodity=` request per commodity, a few at a time; those rows carry no system or place
 * (`coverage() === 'partial'`), and commodities whose request failed are counted in `missing()`. A refused batch form
 * is remembered for the browser session (sessionStorage). Any other failure is the error state.
 */
@Injectable({ providedIn: 'root' })
export class CommodityPricesService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = `${environment.supabase.url}/functions/v1/commodity-prices`;
  private inFlight: Promise<void> | null = null;
  private distancesInFlight: Promise<void> | null = null;
  private loadedAt = 0;

  /**
   * Every price of a terminal that is in the live game. UEX keeps the last prices of terminals a patch removed;
   * "best price" and a route must not send anybody there. `allPrices` has them too (a shop's own page).
   */
  readonly prices = signal<readonly TerminalPrice[]>([]);
  readonly allPrices = signal<readonly TerminalPrice[]>([]);
  /** The terminals of the prices by id; empty while the proxy names none. */
  readonly terminals = signal<ReadonlyMap<number, TerminalInfo>>(new Map());
  /** Distances between the terminals' orbits (`loadDistances`); null until they are there. */
  readonly distances = signal<OrbitMap | null>(null);
  readonly state = signal<CommodityPricesState>('idle');
  /** i18n key when the prices could not be read, else null. */
  readonly error = signal<string | null>(null);
  readonly coverage = signal<PriceCoverage>('full');
  /** When the prices were last read (ISO), null before the first success. */
  readonly fetchedAt = signal<string | null>(null);
  /** Fallback progress: commodities read so far and in total; null outside the fallback. */
  readonly progress = signal<{ done: number; of: number } | null>(null);
  /** Commodities the fallback could not read (their prices are missing from `prices()`); 0 when complete. */
  readonly missing = signal(0);

  /** Read the prices. Never throws. Does nothing while fresh prices are there unless `force` (also the retry). */
  load(force = false): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!force && this.state() === 'ready' && Date.now() - this.loadedAt < COMMODITY_PRICES_REFRESH_MS) return Promise.resolve();
    this.inFlight = this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  /**
   * Reads the distances between the places once (they move with a patch, not with a price). Never throws: without
   * them the routes simply have no travel time. A failure is asked again on the next call.
   */
  loadDistances(): Promise<void> {
    if (this.distances()) return Promise.resolve();
    this.distancesInFlight ??= this.get<unknown>('?list=distances')
      .then((body) => {
        const map = readOrbitMap(body);
        if (!map) throw new PriceListMissingError();
        this.distances.set(map);
      })
      .catch((err: unknown) => logWarn('codex', 'distances between terminals could not be read', err))
      .finally(() => (this.distancesInFlight = null));
    return this.distancesInFlight;
  }

  private async run(): Promise<void> {
    this.state.set('loading');
    this.error.set(null);
    this.progress.set(null);
    this.missing.set(0);
    try {
      const all = await this.loadAll();
      const prices = all ?? (await this.loadEach());
      if (prices.length === 0) throw new PriceListMissingError();
      const terminals = this.terminals();
      this.allPrices.set(prices);
      this.prices.set(prices.filter((p) => terminals.get(p.terminalId)?.available !== false));
      this.coverage.set(all ? 'full' : 'partial');
      this.loadedAt = Date.now();
      this.fetchedAt.set(new Date(this.loadedAt).toISOString());
      this.state.set('ready');
    } catch (err) {
      this.error.set(toErrorKey('codex', 'loadCommodityPrices', err));
      this.state.set('error');
    } finally {
      this.progress.set(null);
    }
  }

  /** `?list=prices`. Null = this proxy does not answer that form (400 or another shape); other failures throw. */
  private async loadAll(): Promise<TerminalPrice[] | null> {
    if (batchKnownUnsupported()) return null;
    let body: AllBody | null;
    try {
      body = await this.get<AllBody | null>('?list=prices');
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 400) {
        // The function deployed before `?list=prices`: expected until it is redeployed, so a warning, not an error.
        logWarn('codex', 'price proxy does not answer ?list=prices yet, reading per commodity');
        rememberBatchUnsupported();
        return null;
      }
      throw err;
    }
    if (!body || body.scope !== 'all' || !Array.isArray(body.prices)) return null;
    this.terminals.set(readTerminals(body.terminals));
    return (body.prices as RawPrice[]).map(toTerminalPrice).filter((p): p is TerminalPrice => p !== null);
  }

  /** The forms every deployed proxy answers: the commodity list, then each commodity on its own. */
  private async loadEach(): Promise<TerminalPrice[]> {
    const list = await this.get<ListBody | null>('?list=commodities');
    const ids = (list?.commodities ?? []).filter((c) => c && typeof c.id === 'number').map((c) => c.id);
    if (ids.length === 0) throw new PriceListMissingError();
    const found: TerminalPrice[] = [];
    let failed = 0;
    let lastError: unknown = null;
    this.progress.set({ done: 0, of: ids.length });
    for (let i = 0; i < ids.length; i += PARALLEL) {
      await Promise.all(
        ids.slice(i, i + PARALLEL).map(async (id) => {
          try {
            const body = await this.get<{ prices?: unknown } | null>(`?id_commodity=${id}`);
            const rows = Array.isArray(body?.prices) ? (body.prices as RawPrice[]) : [];
            for (const r of rows) {
              const p = toTerminalPrice(r);
              if (p) found.push(p);
            }
          } catch (err) {
            failed++;
            lastError = err;
          }
        }),
      );
      this.progress.set({ done: Math.min(ids.length, i + PARALLEL), of: ids.length });
    }
    if (failed === ids.length) throw lastError;
    if (failed > 0) logWarn('codex', 'some commodity prices could not be read', { failed, of: ids.length });
    this.missing.set(failed);
    return found;
  }

  private get<T>(query: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(`${this.endpoint}${query}`).pipe(timeout(REQUEST_TIMEOUT_MS)));
  }
}
