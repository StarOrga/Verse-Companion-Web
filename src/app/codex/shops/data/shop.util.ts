// Pure helpers of the shop pages (/codex/shops/:terminalId, concept round 9 r9-d-shops), tested in shop.util.spec.ts.
// The data is UEX community data: the terminal list, the item and ship prices per terminal (uex-proxy) and the
// commodity prices (commodity-prices proxy, `TerminalPrice`). Nothing here estimates a figure UEX does not report.

import { Params } from '@angular/router';
import { terminalRoute } from '../../commodities/data/commodity-prices.util';

/** A UEX terminal (shop, trade terminal, ship dealer) as the shop page names it. */
export interface ShopTerminal {
  readonly id: number;
  readonly name: string;
  /** Star system; null when UEX names none. */
  readonly system: string | null;
  /** Station, city or outpost, else moon or planet; null when UEX names none. */
  readonly place: string | null;
}

/** One item or ship price at a terminal (UEX `items_prices` / `vehicles_purchases_prices`). */
export interface ShopOffer {
  readonly kind: 'item' | 'vehicle';
  readonly id: number;
  readonly name: string;
  /** UEC the terminal sells it for (you buy); null = not sold here. */
  readonly buy: number | null;
  /** UEC the terminal pays (you sell); null = not bought here. */
  readonly sell: number | null;
  /** When UEX last saw this price change (ISO), null when the report carries no date. */
  readonly updatedAt: string | null;
  /** The patch the report names; absent = it names none. */
  readonly gameVersion?: string;
}

type Raw = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const price = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

/** The patch a UEX report names, as a spreadable field. */
export function reportedVersion(r: Raw): { gameVersion?: string } {
  const v = str(r['game_version']);
  return v ? { gameVersion: v } : {};
}

/** A UEX unix date (seconds) as ISO, null when absent or not positive. */
export function epochToIso(v: unknown): string | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? new Date(v * 1000).toISOString() : null;
}

/** The terminal id of a route parameter: a positive whole number, else null (the page then says "not found"). */
export function parseTerminalId(param: string | null | undefined): number | null {
  if (!param || !/^\d{1,9}$/.test(param)) return null;
  const id = Number(param);
  return id > 0 ? id : null;
}

/** One row of UEX `terminals` as a `ShopTerminal`; null without id. Name: the way the item buy view names it. */
export function toShopTerminal(r: Raw | null | undefined): ShopTerminal | null {
  if (!r || typeof r['id'] !== 'number') return null;
  const name = str(r['fullname']) ?? str(r['nickname']) ?? str(r['name']) ?? str(r['displayname']) ?? '';
  const place =
    str(r['space_station_name']) ?? str(r['city_name']) ?? str(r['outpost_name']) ?? str(r['moon_name']) ?? str(r['planet_name']);
  return { id: r['id'], name, system: str(r['star_system_name']), place };
}

/** One row of UEX `items_prices` as an item offer; null without item id or without any price. */
export function toItemOffer(r: Raw | null | undefined): ShopOffer | null {
  if (!r || typeof r['id_item'] !== 'number') return null;
  const buy = price(r['price_buy']);
  const sell = price(r['price_sell']);
  if (buy === null && sell === null) return null;
  return { kind: 'item', id: r['id_item'], name: str(r['item_name']) ?? '', buy, sell, updatedAt: epochToIso(r['date_modified']), ...reportedVersion(r) };
}

/** One row of UEX `vehicles_purchases_prices` as a ship offer (names from the UEX ship list); null without a price. */
export function toVehicleOffer(r: Raw | null | undefined, names: ReadonlyMap<number, string>): ShopOffer | null {
  if (!r || typeof r['id_vehicle'] !== 'number') return null;
  const buy = price(r['price_buy']);
  if (buy === null) return null;
  const name = names.get(r['id_vehicle']) ?? '';
  return { kind: 'vehicle', id: r['id_vehicle'], name, buy, sell: null, updatedAt: epochToIso(r['date_modified']), ...reportedVersion(r) };
}

/** Offers sorted by name; one entry per item (the newest report wins when UEX lists an item twice). */
export function sortOffers(offers: readonly ShopOffer[]): ShopOffer[] {
  const byId = new Map<string, ShopOffer>();
  for (const o of offers) {
    const key = `${o.kind}:${o.id}`;
    const had = byId.get(key);
    if (!had || (o.updatedAt ?? '') > (had.updatedAt ?? '')) byId.set(key, o);
  }
  return [...byId.values()].filter((o) => o.name !== '').sort((a, b) => a.name.localeCompare(b.name));
}

/** "Place · System" under the shop's name, leaving out what its name already says. Null when nothing is known. */
export function placeLine(name: string, place: string | null, system: string | null): string | null {
  const parts = [place, system].filter((p): p is string => !!p && !name.includes(p));
  return parts.length ? parts.join(' · ') : null;
}

/** The commodity table filtered to one commodity (its name filter `q`), the way back from a shop page. */
export function commodityTableLink(commodity: string): { link: string[]; queryParams: Params } {
  return { link: ['/codex', 'commodities'], queryParams: { q: commodity } };
}

/** The shop page of a buy option that names its UEX terminal, else null (the shop then stays plain text). */
export function shopRouteOf(o: { terminalId?: number | null }): string[] | null {
  return typeof o.terminalId === 'number' && o.terminalId > 0 ? terminalRoute(o.terminalId) : null;
}
