import { NavOriginService, originCrumb } from '../../../shared/page-header/nav-origin.service';
import {
  commodityTableLink,
  epochToIso,
  parseTerminalId,
  placeLine,
  shopRouteOf,
  sortOffers,
  toItemOffer,
  toShopTerminal,
  toVehicleOffer,
} from './shop.util';

describe('shop.util', () => {
  it('parseTerminalId accepts positive whole numbers only', () => {
    expect(parseTerminalId('93')).toBe(93);
    expect(parseTerminalId('0')).toBeNull();
    expect(parseTerminalId('-3')).toBeNull();
    expect(parseTerminalId('9a')).toBeNull();
    expect(parseTerminalId('')).toBeNull();
    expect(parseTerminalId(null)).toBeNull();
  });

  it('epochToIso reads UEX seconds, null for absent or zero', () => {
    expect(epochToIso(1_700_000_000)).toBe(new Date(1_700_000_000_000).toISOString());
    expect(epochToIso(0)).toBeNull();
    expect(epochToIso(null)).toBeNull();
  });

  it('toShopTerminal names the terminal like the buy view and picks station, city, outpost, moon, planet', () => {
    expect(toShopTerminal({ id: 93, fullname: 'Clothing Shop - ARC-L2', name: 'x', star_system_name: 'Stanton', planet_name: 'ArcCorp', space_station_name: 'ARC-L2' }))
      .toEqual({ id: 93, name: 'Clothing Shop - ARC-L2', system: 'Stanton', place: 'ARC-L2' });
    expect(toShopTerminal({ id: 5, name: 'TDD', city_name: null, planet_name: 'Hurston' })).toEqual({ id: 5, name: 'TDD', system: null, place: 'Hurston' });
    expect(toShopTerminal({ name: 'no id' })).toBeNull();
  });

  it('toItemOffer keeps only real prices; a row with neither price is dropped', () => {
    expect(toItemOffer({ id_item: 1, item_name: 'Hat', price_buy: 740, price_sell: 0, date_modified: 1_700_000_000 }))
      .toEqual({ kind: 'item', id: 1, name: 'Hat', buy: 740, sell: null, updatedAt: new Date(1_700_000_000_000).toISOString() });
    expect(toItemOffer({ id_item: 2, item_name: 'Nothing', price_buy: 0, price_sell: 0 })).toBeNull();
  });

  it('toVehicleOffer names the ship from the UEX ship list', () => {
    const names = new Map([[99, 'Anvil Carrack']]);
    expect(toVehicleOffer({ id_vehicle: 99, price_buy: 2_646_000 }, names)?.name).toBe('Anvil Carrack');
    expect(toVehicleOffer({ id_vehicle: 99, price_buy: 0 }, names)).toBeNull();
  });

  it('sortOffers sorts by name, keeps the newest of a double report and drops nameless rows', () => {
    const out = sortOffers([
      { kind: 'item', id: 2, name: 'Zeta', buy: 1, sell: null, updatedAt: '2026-01-01' },
      { kind: 'item', id: 1, name: 'Alpha', buy: 5, sell: null, updatedAt: '2026-01-01' },
      { kind: 'item', id: 1, name: 'Alpha', buy: 6, sell: null, updatedAt: '2026-02-01' },
      { kind: 'item', id: 3, name: '', buy: 1, sell: null, updatedAt: null },
    ]);
    expect(out.map((o) => `${o.name}:${o.buy}`)).toEqual(['Alpha:6', 'Zeta:1']);
  });

  it('placeLine leaves out what the name already says', () => {
    expect(placeLine('TDD Area 18', 'Area 18', 'Stanton')).toBe('Stanton');
    expect(placeLine('Shop', 'Lorville', 'Stanton')).toBe('Lorville · Stanton');
    expect(placeLine('Shop', null, null)).toBeNull();
  });

  it('commodityTableLink filters the table by name; shopRouteOf needs a terminal id', () => {
    expect(commodityTableLink('Gold')).toEqual({ link: ['/codex', 'commodities'], queryParams: { q: 'Gold' } });
    expect(shopRouteOf({ terminalId: 93 })).toEqual(['/codex', 'shops', '93']);
    expect(shopRouteOf({ terminalId: null })).toBeNull();
    expect(shopRouteOf({})).toBeNull();
  });

  it('originCrumb leads from a shop back to the filtered price table', () => {
    const origin = {
      searchArrival: () => null,
      previous: () => ({ path: '/codex/commodities', queryParams: { q: 'gold', system: 'Pyro' } }),
      titleFor: () => null,
    } as unknown as NavOriginService;
    expect(originCrumb(origin, null)).toEqual({ labelKey: 'codex.commodities.title', link: '/codex/commodities', queryParams: { q: 'gold', system: 'Pyro' } });
  });
});
