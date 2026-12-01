import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { ShopOffer, ShopTerminal, sortOffers, toItemOffer, toShopTerminal, toVehicleOffer } from './shop.util';

const REQUEST_TIMEOUT_MS = 20_000;

interface UexEnvelope {
  status?: unknown;
  data?: unknown;
}

/** UEX answered without its `ok` envelope (the proxy passes UEX's own errors through). */
export class UexAnswerError extends Error {
  /** Read by `describeError`: an upstream that answers nonsense is a server-side failure. */
  readonly status = 502;
  constructor(resource: string) {
    super(`UEX answered ${resource} without data`);
    this.name = 'UexAnswerError';
  }
}

/**
 * What one shop or terminal is and what it sells, read through the `uex-proxy` edge function (the UEX token stays
 * server-side). Unlike `UexShopService` (best-effort, item → shops) this answers the other direction, shop →
 * items and ships, and THROWS on a failure so the shop page can show its error state with retry.
 *
 * Every form used here is answered by the proxy deployed today: `terminals`, `items_prices?id_terminal=`,
 * `vehicles_purchases_prices?id_terminal=`, `vehicles`. The terminal list and the ship names are read once per tab.
 */
@Injectable({ providedIn: 'root' })
export class ShopCatalogService {
  private readonly http = inject(HttpClient);
  private readonly endpoint = `${environment.supabase.url}/functions/v1/uex-proxy`;
  private terminals: Promise<Map<number, ShopTerminal>> | null = null;
  private vehicleNames: Promise<Map<number, string>> | null = null;

  /** The terminal with this UEX id, null when UEX does not know it. Throws when UEX cannot be read. */
  async terminal(id: number): Promise<ShopTerminal | null> {
    if (!this.terminals) {
      this.terminals = this.list('terminals').then((rows) => {
        const out = new Map<number, ShopTerminal>();
        for (const r of rows) {
          const t = toShopTerminal(r);
          if (t) out.set(t.id, t);
        }
        return out;
      });
      // A failed read is asked again on the retry instead of caching the failure.
      this.terminals.catch(() => (this.terminals = null));
    }
    return (await this.terminals).get(id) ?? null;
  }

  /** Every item and ship this terminal sells or buys according to UEX, sorted by name. Throws on a failure. */
  async offers(id: number): Promise<ShopOffer[]> {
    const [items, vehicles] = await Promise.all([
      this.list('items_prices', { id_terminal: String(id) }),
      this.list('vehicles_purchases_prices', { id_terminal: String(id) }),
    ]);
    const names = vehicles.length ? await this.vehicleNameMap() : new Map<number, string>();
    const out: ShopOffer[] = [];
    for (const r of items) {
      const o = toItemOffer(r);
      if (o) out.push(o);
    }
    for (const r of vehicles) {
      const o = toVehicleOffer(r, names);
      if (o) out.push(o);
    }
    return sortOffers(out);
  }

  private vehicleNameMap(): Promise<Map<number, string>> {
    if (!this.vehicleNames) {
      this.vehicleNames = this.list('vehicles').then((rows) => {
        const out = new Map<number, string>();
        for (const r of rows) {
          const name = (typeof r['name_full'] === 'string' && r['name_full']) || (typeof r['name'] === 'string' && r['name']) || '';
          if (typeof r['id'] === 'number' && name) out.set(r['id'], name);
        }
        return out;
      });
      this.vehicleNames.catch(() => (this.vehicleNames = null));
    }
    return this.vehicleNames;
  }

  private async list(resource: string, params: Record<string, string> = {}): Promise<Record<string, unknown>[]> {
    let url = `${this.endpoint}?resource=${encodeURIComponent(resource)}`;
    for (const [k, v] of Object.entries(params)) url += `&${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
    const res = await firstValueFrom(this.http.get<UexEnvelope | null>(url).pipe(timeout(REQUEST_TIMEOUT_MS)));
    if (!res || res.status !== 'ok' || !Array.isArray(res.data)) throw new UexAnswerError(resource);
    return res.data as Record<string, unknown>[];
  }
}
