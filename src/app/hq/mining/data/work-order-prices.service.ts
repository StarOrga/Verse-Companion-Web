import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { toErrorKey } from '../../../core/describe-error';
import { logWarn } from '../../../core/log';
import { MATERIALS, REFERENCE_GROUPS, materialById } from './work-order-reference';
import { LoadState } from './work-order.types';

/** A sale price with where it comes from and how old it is. */
export interface MaterialPrice {
  readonly materialId: string;
  /** Whole aUEC per SCU. */
  readonly price: number;
  /**
   * `live` = the best sale price a terminal pays right now according to the price proxy (community data
   * of UEX); `reference` = the fallback of the maintained list (an unverified placeholder).
   */
  readonly source: 'live' | 'reference';
  /** Live: when that terminal's price last changed (ISO), null if the source gave no date. Reference: the list's "as of" day. */
  readonly updatedAt: string | null;
  /** Live: the terminal that pays this price. */
  readonly terminal: string | null;
}

interface CommodityListBody {
  commodities?: { id: number; name: string }[];
}
interface CommodityPricesBody {
  prices?: { sell: number | null; updatedAt: string | null; terminal: string }[];
}

/** The proxy answered 200 without a commodity list. */
class PriceListMissingError extends Error {
  /** Read by `describeError`: an upstream that answers nonsense is a server-side failure. */
  readonly status = 502;
  constructor() {
    super('commodity list missing in the price proxy response');
    this.name = 'PriceListMissingError';
  }
}

const REQUEST_TIMEOUT_MS = 15_000;
const PARALLEL = 4;
/** A second `load()` inside this window reuses what is there (the proxy caches for 10 minutes itself). */
export const PRICE_REFRESH_MS = 10 * 60_000;

/** Same idea as the shop lookup: names compared without case, accents or punctuation. */
function norm(name: string): string {
  return name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

/** Age of a price in milliseconds, or null when it carries no date. */
export function priceAgeMs(price: Pick<MaterialPrice, 'updatedAt'>, now: number = Date.now()): number | null {
  if (!price.updatedAt) return null;
  const t = Date.parse(price.updatedAt);
  return Number.isNaN(t) ? null : Math.max(0, now - t);
}

/**
 * Sale prices of the materials of the reference list, read through the existing price proxy (edge function
 * `commodity-prices`, public, no key in the client). Each material is matched to the proxy's commodity
 * list by its in-game name. A material without a live price (not traded, not matched, proxy down) falls
 * back to the list price and says so through `source: 'reference'`: a page must show source and age.
 */
@Injectable({ providedIn: 'root' })
export class WorkOrderPricesService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = `${environment.supabase.url}/functions/v1/commodity-prices`;
  private inFlight: Promise<void> | null = null;
  private loadedAt = 0;

  /** Live prices by material id (only materials that have one). */
  readonly live = signal<ReadonlyMap<string, MaterialPrice>>(new Map());
  readonly state = signal<LoadState>('idle');
  /** i18n key when the price list could not be read at all, else null. */
  readonly error = signal<string | null>(null);
  /** When the prices were last read from the proxy (ISO), null before the first success. */
  readonly fetchedAt = signal<string | null>(null);

  /** The price to calculate with: live if known, else the reference fallback. Reads `live`, so it is reactive. */
  priceOf(materialId: string): MaterialPrice {
    return (
      this.live().get(materialId) ?? {
        materialId,
        price: materialById(materialId)?.price ?? 0,
        source: 'reference',
        updatedAt: REFERENCE_GROUPS.materialPrices.asOf,
        terminal: null,
      }
    );
  }

  /**
   * Read the live prices (all materials of the list). Never throws. Does nothing while fresh prices are
   * there unless `force` is set; this is also the retry after an error.
   */
  load(force = false): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!force && this.state() === 'ready' && Date.now() - this.loadedAt < PRICE_REFRESH_MS) return Promise.resolve();
    this.inFlight = this.run().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async run(): Promise<void> {
    this.state.set('loading');
    this.error.set(null);
    try {
      const list = await this.get<CommodityListBody | null>('?list=commodities');
      // A 200 without the list (an empty body, an error object, a changed shape) is a failed load: ending
      // as `ready` would show the fallback prices for ten minutes as if nothing were traded.
      const commodities = list?.commodities;
      if (!Array.isArray(commodities) || commodities.length === 0) throw new PriceListMissingError();
      const idByName = new Map(
        commodities.filter((c) => c && typeof c.name === 'string' && typeof c.id === 'number').map((c) => [norm(c.name), c.id] as const),
      );
      const wanted = MATERIALS.map((m) => ({ id: m.id, commodity: idByName.get(norm(m.name)) })).filter(
        (w): w is { id: string; commodity: number } => typeof w.commodity === 'number',
      );
      const found = new Map<string, MaterialPrice>();
      let failed = 0;
      let lastError: unknown = null;
      for (let i = 0; i < wanted.length; i += PARALLEL) {
        await Promise.all(
          wanted.slice(i, i + PARALLEL).map(async (w) => {
            try {
              const best = bestSale((await this.get<CommodityPricesBody>(`?id_commodity=${w.commodity}`)).prices ?? []);
              if (best) found.set(w.id, { materialId: w.id, price: Math.round(best.sell), source: 'live', updatedAt: best.updatedAt, terminal: best.terminal || null });
            } catch (err) {
              failed++;
              lastError = err;
            }
          }),
        );
      }
      // A single failed material keeps its fallback; only when every request failed is it an error state.
      if (wanted.length > 0 && failed === wanted.length) throw lastError;
      if (failed > 0) logWarn('hq', 'some material prices could not be read', { failed, of: wanted.length });
      this.live.set(found);
      this.loadedAt = Date.now();
      this.fetchedAt.set(new Date(this.loadedAt).toISOString());
      this.state.set('ready');
    } catch (err) {
      this.error.set(toErrorKey('hq', 'loadMaterialPrices', err));
      this.state.set('error');
    }
  }

  private get<T>(query: string): Promise<T> {
    return firstValueFrom(this.http.get<T>(`${this.endpoint}${query}`).pipe(timeout(REQUEST_TIMEOUT_MS)));
  }
}

/** The terminal that pays the most; ties go to the more recently updated price. */
function bestSale(prices: NonNullable<CommodityPricesBody['prices']>): { sell: number; updatedAt: string | null; terminal: string } | null {
  let best: { sell: number; updatedAt: string | null; terminal: string } | null = null;
  for (const p of prices) {
    if (typeof p.sell !== 'number' || !(p.sell > 0)) continue;
    if (!best || p.sell > best.sell || (p.sell === best.sell && (p.updatedAt ?? '') > (best.updatedAt ?? ''))) {
      best = { sell: p.sell, updatedAt: p.updatedAt ?? null, terminal: p.terminal ?? '' };
    }
  }
  return best;
}
