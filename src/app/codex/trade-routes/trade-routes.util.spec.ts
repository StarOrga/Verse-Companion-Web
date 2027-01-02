import type { TerminalPrice } from '../commodities/data/commodity-prices.util';
import { readOrbitMap, readTerminals } from '../commodities/data/terminal-places';
import {
  commonSizes,
  findRoutes,
  loadOf,
  nearness,
  parseStart,
  positiveNumber,
  returnCargo,
  sortRoutes,
  startPlace,
  startPlaces,
  startTerminal,
  terminalPlace,
  type TradeQuery,
} from './trade-routes.util';

const NOW = Date.parse('2026-12-02T12:00:00Z');
const hAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

function tp(p: Partial<TerminalPrice> & { commodityId: number; terminalId: number }): TerminalPrice {
  return {
    commodity: `C${p.commodityId}`,
    terminal: `T${p.terminalId}`,
    system: 'Stanton',
    place: null,
    buy: null,
    sell: null,
    updatedAt: hAgo(1),
    scuBuy: null,
    scuSell: null,
    ...p,
  };
}

const q = (over: Partial<TradeQuery> = {}): TradeQuery => ({ scu: 100, budget: 1_000_000, now: NOW, ...over });

describe('trade-routes util', () => {
  describe('boxes, places and travel', () => {
    const terminals = readTerminals([
      { id: 1, system: 'Stanton', place: 'Area 18', orbitId: 11 },
      { id: 2, system: 'Stanton', place: 'Lorville', orbitId: 12 },
      { id: 3, system: 'Stanton', place: 'Everus Harbor', orbitId: 12 },
      { id: 4, system: 'Pyro', place: 'Ruin Station', orbitId: 21 },
    ]);
    const map = readOrbitMap({
      versions: ['4.9'],
      legs: [[11, 12, 40, 0, 0], [11, 19, 20, 0, 0], [12, 19, 30, 0, 0], [21, 29, 10, 0, 0]],
      jumps: [{ from: 'Stanton', to: 'Pyro', exit: 19, entry: 29 }, { from: 'Pyro', to: 'Stanton', exit: 29, entry: 19 }],
    });
    const drive = { className: 'Q', name: 'Q', size: 1, speed: 1e9, spoolSec: 5, cooldownSec: 0, stageOneAccel: 1e9, stageTwoAccel: 1e9, engageSpeed: 1e9, fuelPerGm: null };
    const prices = [
      tp({ commodityId: 1, terminalId: 1, place: 'Area 18', buy: 100, boxes: [1, 2, 4, 8, 16] }),
      tp({ commodityId: 1, terminalId: 2, place: 'Lorville', sell: 150, boxes: [8, 16, 24] }),
      tp({ commodityId: 1, terminalId: 4, place: 'Ruin Station', system: 'Pyro', sell: 200, boxes: [24, 32] }),
    ];
    const base = q({ scu: 46, terminals, map, drive, stopMinutes: 5 });
    const to = (id: number, over: Partial<TradeQuery> = {}) => findRoutes(prices, { ...base, ...over }).routes.find((r) => r.sell.terminalId === id)!;

    it('keeps what every list that says something has in common', () => {
      expect(commonSizes([1, 2, 8], null, [8, 2])).toEqual([2, 8]);
      expect(commonSizes(null, [], undefined)).toBeNull();
      expect(commonSizes([1], [32])).toEqual([]);
    });
    it('loads whole boxes and says so', () => {
      expect(to(2)).toMatchObject({ load: 40, cap: 'box', sizes: [8, 16], profit: 2000 });
      expect(to(2, { shipSizes: [1, 2, 4, 8] }).sizes).toEqual([8]);
    });
    it('a pair without a common box size stays, but behind every other one', () => {
      const routes = findRoutes(prices, base).routes;
      expect(routes.map((r) => [r.sell.terminalId, r.sizes])).toEqual([[2, [8, 16]], [4, []]]);
      expect(routes[1].profit).toBeGreaterThan(routes[0].profit);
    });
    it('adds up quantum travel, jumps and the minutes at both stops', () => {
      // Each leg: 5 s spool-up, 1 s up, 1 s down, the rest at 1 Gm/s. To Lorville: 40 Gm.
      expect(to(2).travel).toMatchObject({ gm: 40, jumps: 0, refuel: false });
      expect(to(2).travel!.seconds).toBeCloseTo(600 + 46, 0);
      expect(to(2).perHour).toBeCloseTo((2000 * 3600) / to(2).travel!.seconds!, 5);
      expect(to(4).travel).toMatchObject({ gm: 30, jumps: 1 });
      expect(to(4).travel!.seconds).toBeCloseTo(600 + 26 + 120 + 16, 0);
    });
    it('the way from the start place counts, and an unknown one leaves the time open', () => {
      const start = { system: 'Stanton', name: 'Everus Harbor' };
      const from = { start: startPlace(start), startTerminal: startTerminal(start, terminals) };
      expect(from.startTerminal?.id).toBe(3);
      expect(to(2, from).travel).toMatchObject({ gm: 80 });
      expect(to(2, { ...from, startTerminal: null }).travel).toMatchObject({ gm: 40, seconds: null });
      expect(to(2, { ...from, startTerminal: null }).perHour).toBeNull();
    });
    it('flags a way longer than one tank, and has no time without a drive', () => {
      expect(to(2, { rangeGm: 39 }).travel!.refuel).toBe(true);
      expect(to(2, { rangeGm: 40 }).travel!.refuel).toBe(false);
      expect(to(2, { drive: null })).toMatchObject({ perHour: null, travel: { seconds: null, gm: 40 } });
      expect(to(2, { map: null }).travel).toBeNull();
    });
    it('sorts by profit per hour, pairs without a time last', () => {
      const same = prices.map((p) => ({ ...p, boxes: null }));
      const ids = (stopMinutes: number) => findRoutes(same, { ...base, stopMinutes, sort: 'perHour' }).routes.map((r) => r.sell.terminalId);
      // 50 a SCU in 46 s beats 100 a SCU in 162 s; with long stops the larger profit wins.
      expect(ids(0)).toEqual([2, 4]);
      expect(ids(30)).toEqual([4, 2]);
    });
    it('nearness follows the orbits: a city and the station above it are one planet system', () => {
      const near = findRoutes([...prices.slice(1), tp({ commodityId: 1, terminalId: 3, buy: 90 })], { ...base, shipSizes: null }).routes;
      expect(near.map((r) => [r.sell.terminalId, r.near])).toEqual([[4, 'far'], [2, 'body']]);
    });
    it('names the boxes when what the budget buys does not fill one', () => {
      expect(findRoutes(prices.slice(0, 2), { ...base, budget: 500 })).toEqual({ routes: [], empty: 'box' });
    });
    it('the return cargo starts at the same place under any of its terminals', () => {
      const back = [...prices, tp({ commodityId: 2, terminalId: 2, buy: 10 }), tp({ commodityId: 2, terminalId: 1, sell: 30 })];
      expect(returnCargo(back, to(2), base)).toMatchObject({ commodityId: 2, load: 46 });
    });
  });

  describe('loadOf', () => {
    it('is capped by the cargo space when everything else allows more', () => {
      expect(loadOf(100, 1_000_000, 10, null, null)).toEqual({ load: 100, cap: 'cargo' });
    });
    it('is capped by the budget', () => {
      expect(loadOf(100, 505, 10, null, null)).toEqual({ load: 50, cap: 'budget' });
    });
    it('is capped by the reported stock at the buy terminal', () => {
      expect(loadOf(100, 1_000_000, 10, 30, null)).toEqual({ load: 30, cap: 'stock' });
    });
    it('is capped by the reported demand at the sell terminal', () => {
      expect(loadOf(100, 1_000_000, 10, 80, 20)).toEqual({ load: 20, cap: 'demand' });
    });
    it('names the ship first on a tie', () => {
      expect(loadOf(50, 500, 10, 50, 50).cap).toBe('cargo');
    });
    it('treats a missing stock or demand figure as no limit, never as zero', () => {
      expect(loadOf(10, 1000, 10, null, null).load).toBe(10);
    });
    it('rounds a fractional cargo space down', () => {
      expect(loadOf(12.9, 1_000_000, 1, null, null).load).toBe(12);
    });
  });

  describe('findRoutes', () => {
    const prices = [
      tp({ commodityId: 1, terminalId: 10, place: 'Area 18', buy: 100 }),
      tp({ commodityId: 1, terminalId: 20, place: 'Lorville', sell: 150 }),
      tp({ commodityId: 1, terminalId: 30, place: 'Baijini Point', sell: 90 }),
      tp({ commodityId: 2, terminalId: 10, place: 'Area 18', buy: 1000 }),
      tp({ commodityId: 2, terminalId: 40, place: 'Orison', sell: 1300 }),
    ];

    it('computes load, investment, revenue, profit, margin and profit per SCU', () => {
      const [r] = findRoutes(prices, q()).routes.filter((x) => x.commodityId === 1);
      expect(r.load).toBe(100);
      expect(r.investment).toBe(10_000);
      expect(r.revenue).toBe(15_000);
      expect(r.profit).toBe(5_000);
      expect(r.marginPct).toBeCloseTo(50);
      expect(r.profitPerScu).toBe(50);
      expect(r.fresh).toBe(true);
    });

    it('drops pairs that lose money and pairs at the same terminal', () => {
      const res = findRoutes(prices, q());
      expect(res.routes.some((r) => r.sell.terminalId === 30)).toBe(false);
      expect(res.routes.every((r) => r.buy.terminalId !== r.sell.terminalId)).toBe(true);
    });

    it('sorts by profit per run by default, margin and per SCU on request', () => {
      expect(findRoutes(prices, q()).routes.map((r) => r.commodityId)).toEqual([2, 1]);
      expect(findRoutes(prices, q({ sort: 'margin' })).routes.map((r) => r.commodityId)).toEqual([1, 2]);
      expect(findRoutes(prices, q({ sort: 'perScu' })).routes.map((r) => r.commodityId)).toEqual([2, 1]);
    });

    it('keeps stale prices, marked, unless the fresh filter is on', () => {
      const stale = [tp({ commodityId: 1, terminalId: 1, buy: 10, updatedAt: hAgo(100) }), tp({ commodityId: 1, terminalId: 2, sell: 20 })];
      const all = findRoutes(stale, q());
      expect(all.routes.length).toBe(1);
      expect(all.routes[0].fresh).toBe(false);
      expect(all.routes[0].buy.fresh).toBe(false);
      expect(all.routes[0].sell.fresh).toBe(true);
      expect(findRoutes(stale, q({ freshOnly: true }))).toEqual({ routes: [], empty: 'fresh' });
    });

    it('never counts an undated price as fresh', () => {
      const undated = [tp({ commodityId: 1, terminalId: 1, buy: 10, updatedAt: null }), tp({ commodityId: 1, terminalId: 2, sell: 20 })];
      expect(findRoutes(undated, q({ freshOnly: true })).routes.length).toBe(0);
    });

    it('names the budget as the reason when it buys not one SCU', () => {
      expect(findRoutes(prices, q({ budget: 50 }))).toEqual({ routes: [], empty: 'budget' });
    });

    it('names "none" when no pair pays at all', () => {
      expect(findRoutes([tp({ commodityId: 1, terminalId: 1, buy: 10 }), tp({ commodityId: 1, terminalId: 2, sell: 5 })], q()).empty).toBe('none');
      expect(findRoutes([], q()).empty).toBe('none');
    });

    it('marks nearness and filters to one star system on request', () => {
      const mixed = [
        tp({ commodityId: 1, terminalId: 1, place: 'Area 18', buy: 10 }),
        tp({ commodityId: 1, terminalId: 2, place: 'Baijini Point', sell: 12 }),
        tp({ commodityId: 1, terminalId: 3, place: 'Lorville', sell: 13 }),
        tp({ commodityId: 1, terminalId: 4, system: 'Pyro', place: 'Ruin Station', sell: 30 }),
      ];
      const near = Object.fromEntries(findRoutes(mixed, q()).routes.map((r) => [r.sell.terminalId, r.near]));
      expect(near).toEqual({ 2: 'body', 3: 'system', 4: 'far' });
      expect(findRoutes(mixed, q({ sameSystem: true })).routes.map((r) => r.sell.terminalId)).toEqual([3, 2]);
      const onlyFar = [mixed[0], mixed[3]];
      expect(findRoutes(onlyFar, q({ sameSystem: true })).empty).toBe('system');
    });

    it('with a start place keeps only buys in its star system and says how near the buy is', () => {
      const two = [
        tp({ commodityId: 1, terminalId: 1, place: 'Area 18', buy: 10 }),
        tp({ commodityId: 1, terminalId: 2, system: 'Pyro', place: 'Checkmate', buy: 5 }),
        tp({ commodityId: 1, terminalId: 3, place: 'Lorville', sell: 20 }),
      ];
      const start = startPlace({ system: 'Stanton', name: 'Area 18' });
      const res = findRoutes(two, q({ start }));
      expect(res.routes.map((r) => r.buy.terminalId)).toEqual([1]);
      expect(res.routes[0].fromStart).toBe('here');
      expect(findRoutes([two[1], two[2]], q({ start })).empty).toBe('start');
    });
  });

  describe('returnCargo', () => {
    const prices = [
      tp({ commodityId: 1, terminalId: 1, place: 'Area 18', buy: 10 }),
      tp({ commodityId: 1, terminalId: 2, place: 'Lorville', sell: 20 }),
      tp({ commodityId: 2, terminalId: 3, place: 'Lorville', buy: 5 }),
      tp({ commodityId: 2, terminalId: 4, place: 'Area 18', sell: 9 }),
      tp({ commodityId: 3, terminalId: 3, place: 'Lorville', buy: 5 }),
      tp({ commodityId: 3, terminalId: 5, place: 'Orison', sell: 50 }),
    ];

    it('finds the best cargo from the sell place back to the buy place without a start', () => {
      const out = findRoutes(prices, q()).routes.find((r) => r.commodityId === 1)!;
      const back = returnCargo(prices, out, q());
      expect(back?.commodityId).toBe(2);
      expect(back?.buy.terminalId).toBe(3);
      expect(back?.sell.terminalId).toBe(4);
    });

    it('heads for the start place when there is one', () => {
      const start = startPlace({ system: 'Stanton', name: 'Orison' });
      const out = findRoutes(prices, q()).routes.find((r) => r.commodityId === 1)!;
      expect(returnCargo(prices, out, q({ start }))?.commodityId).toBe(3);
    });

    it('obeys the same budget and fresh limits, and is null when nothing pays', () => {
      const out = findRoutes(prices, q()).routes.find((r) => r.commodityId === 1)!;
      expect(returnCargo(prices, out, q({ budget: 4 }))).toBeNull();
      const back = returnCargo(prices, out, q({ scu: 3 }));
      expect(back?.load).toBe(3);
      expect(back?.cap).toBe('cargo');
      const stale = prices.map((p) => (p.terminalId === 4 ? { ...p, updatedAt: hAgo(200) } : p));
      expect(returnCargo(stale, out, q({ freshOnly: true }))).toBeNull();
    });

    it('is null when the sell place is unknown on the map', () => {
      const out = findRoutes([tp({ commodityId: 9, terminalId: 7, system: null, buy: 1 }), tp({ commodityId: 9, terminalId: 8, system: null, sell: 2 })], q()).routes[0];
      expect(returnCargo(prices, out, q())).toBeNull();
    });
  });

  describe('places and parsing', () => {
    it('places a terminal by its place name, else by its terminal name', () => {
      expect(terminalPlace({ place: 'Area 18', terminal: 'TDD', system: 'Stanton' })?.planet).toBe('ArcCorp');
      expect(terminalPlace({ place: 'Somewhere', terminal: 'Lorville TDD', system: 'Stanton' })?.planet).toBe('Hurston');
      expect(terminalPlace({ place: null, terminal: 'Nowhere', system: null })).toBeNull();
    });

    it('falls back to the star systems when a place is unknown', () => {
      expect(nearness({ at: null, system: 'Stanton' }, { at: null, system: 'stanton' })).toBe('system');
      expect(nearness({ at: null, system: 'Stanton' }, { at: null, system: 'Pyro' })).toBe('far');
      expect(nearness({ at: null, system: null }, { at: null, system: 'Pyro' })).toBe('unknown');
    });

    it('reads numbers from a link defensively', () => {
      expect(positiveNumber('400000')).toBe(400000);
      expect(positiveNumber('400.000')).toBe(400000);
      expect(positiveNumber('96')).toBe(96);
      expect(positiveNumber('-5')).toBeNull();
      expect(positiveNumber('abc')).toBeNull();
      expect(positiveNumber('')).toBeNull();
      expect(positiveNumber(null)).toBeNull();
      expect(positiveNumber('1e99')).toBe(1e12);
    });

    it('reads a start place as System|Place', () => {
      expect(parseStart('Stanton|Area 18')).toEqual({ system: 'Stanton', name: 'Area 18' });
      expect(parseStart('Area 18')).toBeNull();
      expect(parseStart('|x')).toBeNull();
      expect(parseStart('x|')).toBeNull();
    });

    it('lists start places once each, sorted by system and name', () => {
      const list = startPlaces([
        tp({ commodityId: 1, terminalId: 1, place: 'Lorville' }),
        tp({ commodityId: 2, terminalId: 1, place: 'Lorville' }),
        tp({ commodityId: 1, terminalId: 2, system: 'Pyro', place: 'Checkmate' }),
        tp({ commodityId: 1, terminalId: 3, place: 'Area 18' }),
        tp({ commodityId: 1, terminalId: 4, system: null, place: 'Ghost' }),
      ]);
      expect(list).toEqual([
        { system: 'Pyro', name: 'Checkmate' },
        { system: 'Stanton', name: 'Area 18' },
        { system: 'Stanton', name: 'Lorville' },
      ]);
    });

    it('sorts ties by profit, then name, stable', () => {
      const routes = findRoutes(
        [tp({ commodityId: 1, terminalId: 1, buy: 1 }), tp({ commodityId: 1, terminalId: 2, sell: 2 }), tp({ commodityId: 2, terminalId: 1, buy: 1 }), tp({ commodityId: 2, terminalId: 2, sell: 2 })],
        q(),
      ).routes;
      expect(sortRoutes(routes, 'perScu').map((r) => r.commodity)).toEqual(['C1', 'C2']);
    });
  });

  describe('possible outliers (r11-oq-uex-outliers)', () => {
    const prices = [
      tp({ commodityId: 1, terminalId: 1, buy: 100 }),
      tp({ commodityId: 1, terminalId: 2, sell: 150 }),
      tp({ commodityId: 1, terminalId: 3, sell: 160 }),
      tp({ commodityId: 1, terminalId: 4, sell: 2_000_000 }),
      tp({ commodityId: 2, terminalId: 1, buy: 100 }),
      tp({ commodityId: 2, terminalId: 2, sell: 120 }),
    ];
    const ids = (sort: 'profit' | 'margin' | 'perScu') =>
      findRoutes(prices, q({ sort })).routes.map((r) => `${r.commodityId}:${r.sell.terminalId}:${r.outlier ? 'x' : '-'}`);

    it('flags the route on a far-off price and ranks it after every other one, under every sort', () => {
      for (const sort of ['profit', 'margin', 'perScu'] as const) {
        expect(ids(sort)).toEqual(['1:3:-', '1:2:-', '2:2:-', '1:4:x']);
      }
    });

    it('keeps the route (nothing is hidden)', () => {
      expect(findRoutes(prices, q()).routes.some((r) => r.outlier && r.sell.price === 2_000_000)).toBe(true);
    });
  });
});
