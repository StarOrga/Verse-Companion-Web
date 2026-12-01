import { FRESH_MS, TerminalPrice, ageLabel, bestOffers, isFresh, pricesAtTerminal, sortRows, systemsOf, terminalRoute } from './commodity-prices.util';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const H = 3_600_000;

function p(over: Partial<TerminalPrice>): TerminalPrice {
  return {
    commodityId: 1, commodity: 'Gold', terminalId: 1, terminal: 'T1', system: 'Stanton', place: 'Area 18',
    buy: null, sell: null, updatedAt: ago(H), scuBuy: null, scuSell: null, ...over,
  };
}

const PRICES: TerminalPrice[] = [
  p({ terminalId: 1, terminal: 'A', buy: 100, sell: 120 }),
  p({ terminalId: 2, terminal: 'B', buy: 90, sell: 130, updatedAt: ago(5 * 24 * H) }),
  p({ terminalId: 3, terminal: 'C', system: 'Pyro', place: 'Ruin Station', buy: 80, sell: 110 }),
  p({ commodityId: 2, commodity: 'Agricium', terminalId: 1, terminal: 'A', sell: 2500 }),
  p({ commodityId: 3, commodity: 'Waste', terminalId: 2, terminal: 'B', buy: null, sell: null }),
];

describe('commodity-prices.util', () => {
  it('names the cheapest buy and the best sell per commodity, each with its terminal and date', () => {
    const rows = bestOffers(PRICES, { now: NOW });
    const gold = rows.find((r) => r.commodityId === 1)!;
    expect(gold.buy).toEqual(expect.objectContaining({ price: 80, terminalId: 3, system: 'Pyro', place: 'Ruin Station' }));
    expect(gold.sell).toEqual(expect.objectContaining({ price: 130, terminalId: 2 }));
    const agr = rows.find((r) => r.commodityId === 2)!;
    expect(agr.buy).toBeNull();
    expect(agr.sell?.price).toBe(2500);
    // a commodity nobody trades is not a row
    expect(rows.some((r) => r.commodityId === 3)).toBe(false);
  });

  it('filters by system and freshness before choosing the best', () => {
    const stanton = bestOffers(PRICES, { system: 'Stanton', now: NOW }).find((r) => r.commodityId === 1)!;
    expect([stanton.buy?.terminalId, stanton.sell?.terminalId]).toEqual([2, 2]);
    const fresh = bestOffers(PRICES, { system: 'Stanton', freshOnly: true, now: NOW }).find((r) => r.commodityId === 1)!;
    expect([fresh.buy?.terminalId, fresh.sell?.terminalId]).toEqual([1, 1]);
    expect(bestOffers(PRICES, { system: 'Nyx', now: NOW })).toEqual([]);
  });

  it('a tie goes to the more recently updated price', () => {
    const rows = bestOffers([p({ terminalId: 1, sell: 50, updatedAt: ago(3 * H) }), p({ terminalId: 2, sell: 50, updatedAt: ago(H) })], { now: NOW });
    expect(rows[0].sell?.terminalId).toBe(2);
  });

  it('freshness and age labels follow the clock; an undated price is never fresh', () => {
    expect(isFresh(ago(FRESH_MS - 1), NOW)).toBe(true);
    expect(isFresh(ago(FRESH_MS + 1), NOW)).toBe(false);
    expect(isFresh(null, NOW)).toBe(false);
    expect(ageLabel(ago(5 * 60_000), NOW)).toEqual({ key: 'codex.commodities.age.min', params: { n: 5 } });
    expect(ageLabel(ago(5 * H), NOW)).toEqual({ key: 'codex.commodities.age.h', params: { n: 5 } });
    expect(ageLabel(ago(72 * H), NOW)).toEqual({ key: 'codex.commodities.age.d', params: { n: 3 } });
    expect(ageLabel(null, NOW).key).toBe('codex.commodities.age.unknown');
  });

  it('sorts by name, buy, sell and age; rows without the value sort last in both directions', () => {
    const rows = bestOffers(PRICES, { now: NOW });
    expect(sortRows(rows, 'name', 'asc', NOW).map((r) => r.commodity)).toEqual(['Agricium', 'Gold']);
    expect(sortRows(rows, 'name', 'desc', NOW).map((r) => r.commodity)).toEqual(['Gold', 'Agricium']);
    expect(sortRows(rows, 'buy', 'asc', NOW).map((r) => r.commodity)).toEqual(['Gold', 'Agricium']);
    expect(sortRows(rows, 'buy', 'desc', NOW).map((r) => r.commodity)).toEqual(['Gold', 'Agricium']);
    expect(sortRows(rows, 'sell', 'desc', NOW).map((r) => r.commodity)).toEqual(['Agricium', 'Gold']);
    expect(sortRows(rows, 'age', 'asc', NOW).length).toBe(2);
  });

  it('lists systems, the prices of one terminal and the shop route', () => {
    expect(systemsOf([...PRICES, p({ system: null })])).toEqual(['Pyro', 'Stanton']);
    expect(pricesAtTerminal(PRICES, 1).map((x) => x.commodity)).toEqual(['Agricium', 'Gold']);
    expect(terminalRoute(42)).toEqual(['/codex', 'shops', '42']);
  });
});
