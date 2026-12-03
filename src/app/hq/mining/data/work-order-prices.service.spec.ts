import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { WorkOrderPricesService, priceAgeMs } from './work-order-prices.service';
import { MATERIALS, REFERENCE_AS_OF, REFERENCE_GROUPS, REFINERIES, REFINING_METHODS, ROLE_WEIGHTS, materialsOf } from './work-order-reference';

describe('WorkOrderPricesService (sale prices through the existing price proxy)', () => {
  let svc: WorkOrderPricesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(withXhr()), provideHttpClientTesting()] });
    svc = TestBed.inject(WorkOrderPricesService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const tick = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
  };
  const LIST = { source: 'uex', commodities: [{ id: 55, name: 'Quantainium' }, { id: 56, name: 'Quantainium (Raw)' }, { id: 33, name: 'Gold' }, { id: 63, name: 'Recycled Material Composite' }, { id: 900, name: 'Golden Medmon' }] };
  const price = (terminal: string, sell: number | null, updatedAt: string | null) => ({ commodityId: 1, commodity: '', terminalId: 1, terminal, buy: null, sell, buyAvg: null, sellAvg: null, updatedAt });

  const BATCH = '/commodity-prices?ids=33,55,63';
  const OLD_400 = { error: 'expected ?list=commodities or ?id_commodity=<int>' };
  const isList = (r: { url: string }) => r.url.endsWith('/functions/v1/commodity-prices?list=commodities');

  async function flushListOnly(): Promise<void> {
    const req = http.expectOne(isList);
    expect(req.request.method).toBe('GET');
    req.flush(LIST);
    await tick();
  }
  /** The list, then the function deployed today: it knows no `?ids=` and refuses it with 400. */
  async function flushList(): Promise<void> {
    await flushListOnly();
    http.expectOne((r) => r.url.endsWith(BATCH)).flush(OLD_400, { status: 400, statusText: 'Bad Request' });
    await tick();
  }
  const flushBatch = (prices: unknown[]) => http.expectOne((r) => r.url.endsWith(BATCH)).flush({ source: 'uex', ids: [33, 55, 63], prices });
  const batchPrice = (commodityId: number, terminal: string, sell: number | null, updatedAt: string | null) => ({ ...price(terminal, sell, updatedAt), commodityId });
  const flushPrices = (id: number, prices: unknown[]) => http.expectOne((r) => r.url.endsWith(`/commodity-prices?id_commodity=${id}`)).flush({ source: 'uex', prices });

  it('reads each material by its in-game name and keeps the best sale price with its age and terminal', async () => {
    const pending = svc.load();
    expect(svc.state()).toBe('loading');
    await flushList();
    flushPrices(55, [price('TDD Area18', 20110.4, '2026-11-29T10:00:00.000Z'), price('CRU-L1', 22480.6, '2026-11-28T08:00:00.000Z'), price('Buys only', null, '2026-11-30T00:00:00.000Z')]);
    flushPrices(33, [price('TDD Orison', 6300, null)]);
    flushPrices(63, []);
    await pending;
    expect(svc.state()).toBe('ready');
    expect(svc.fetchedAt()).not.toBeNull();
    expect(svc.priceOf('quantanium')).toEqual({ materialId: 'quantanium', price: 22481, source: 'live', updatedAt: '2026-11-28T08:00:00.000Z', terminal: 'CRU-L1', terminalId: 1 });
    expect(svc.priceOf('gold')).toEqual({ materialId: 'gold', price: 6300, source: 'live', updatedAt: null, terminal: 'TDD Orison', terminalId: 1 });
    expect([...svc.live().keys()].sort()).toEqual(['gold', 'quantanium']);
  });

  it('falls back to the list price and says so when there is no live price', async () => {
    const pending = svc.load();
    await flushList();
    flushPrices(55, []);
    flushPrices(33, []);
    flushPrices(63, []);
    await pending;
    // traded nowhere (rmc), not in the proxy's list (iron), unknown id
    expect(svc.priceOf('rmc')).toEqual({ materialId: 'rmc', price: MATERIALS.find((m) => m.id === 'rmc')!.price, source: 'reference', updatedAt: REFERENCE_GROUPS.materialPrices.asOf, terminal: null });
    expect(svc.priceOf('iron').source).toBe('reference');
    expect(svc.priceOf('nope')).toMatchObject({ price: 0, source: 'reference' });
  });

  it('a 200 answer without a commodity list is a failed load, not "no prices"; load() retries at once', async () => {
    for (const body of [{}, { source: 'uex', commodities: [] }, { error: 'upstream' }, null]) {
      const pending = svc.load();
      http.expectOne((r) => r.url.endsWith('/functions/v1/commodity-prices?list=commodities')).flush(body);
      await pending;
      expect(svc.state()).toBe('error');
      expect(svc.error()).toMatch(/^errors\./);
      expect(svc.fetchedAt()).toBeNull();
      expect(svc.live().size).toBe(0);
    }
    // not cached as "ready for ten minutes": the next load() asks again without force
    const retry = svc.load();
    await flushList();
    flushPrices(55, [price('CRU-L1', 100, null)]);
    flushPrices(33, []);
    flushPrices(63, []);
    await retry;
    expect(svc.state()).toBe('ready');
    expect(svc.error()).toBeNull();
    expect(svc.priceOf('quantanium').source).toBe('live');
  });

  it('a price list that cannot be read is an error state with an i18n key; load() retries', async () => {
    const pending = svc.load();
    http.expectOne((r) => r.url.includes('list=commodities')).flush('down', { status: 503, statusText: 'Service Unavailable' });
    await pending;
    expect([svc.state(), svc.error()]).toEqual(['error', 'errors.server']);
    expect(svc.priceOf('gold').source).toBe('reference');
    const again = svc.load();
    await flushList();
    for (const id of [55, 33, 63]) flushPrices(id, [price('T', 100, '2026-11-30T00:00:00.000Z')]);
    await again;
    expect([svc.state(), svc.error()]).toEqual(['ready', null]);
  });

  it('one failed material keeps its fallback; all failed is an error', async () => {
    const pending = svc.load();
    await flushList();
    flushPrices(55, [price('T', 21000, '2026-11-30T00:00:00.000Z')]);
    http.expectOne((r) => r.url.endsWith('id_commodity=33')).flush('x', { status: 502, statusText: 'Bad Gateway' });
    flushPrices(63, []);
    await pending;
    expect(svc.state()).toBe('ready');
    expect([svc.priceOf('quantanium').source, svc.priceOf('gold').source]).toEqual(['live', 'reference']);

    const forced = svc.load(true);
    await flushList();
    for (const id of [55, 33, 63]) http.expectOne((r) => r.url.endsWith(`id_commodity=${id}`)).flush('x', { status: 502, statusText: 'Bad Gateway' });
    await forced;
    expect(svc.state()).toBe('error');
  });

  it('does not ask again while the prices are fresh, unless forced', async () => {
    const pending = svc.load();
    await flushList();
    for (const id of [55, 33, 63]) flushPrices(id, []);
    await pending;
    await svc.load();
    http.expectNone((r) => r.url.includes('commodity-prices'));
    const forced = svc.load(true);
    await flushList();
    for (const id of [55, 33, 63]) flushPrices(id, []);
    await forced;
  });

  describe('batch form (`?ids=`)', () => {
    it('loads every material in ONE price request and keeps the best sale price per material', async () => {
      const pending = svc.load();
      await flushListOnly();
      const req = http.expectOne((r) => r.url.includes('commodity-prices?ids='));
      expect(req.request.method).toBe('GET');
      // unique and ascending, so the URL is the same for every visitor
      expect(req.request.url.endsWith(BATCH)).toBe(true);
      req.flush({
        source: 'uex',
        ids: [33, 55, 63],
        prices: [
          batchPrice(55, 'TDD Area18', 20110.4, '2026-11-29T10:00:00.000Z'),
          batchPrice(33, 'TDD Orison', 6300, null),
          batchPrice(55, 'CRU-L1', 22480.6, '2026-11-28T08:00:00.000Z'),
          batchPrice(55, 'Buys only', null, '2026-11-30T00:00:00.000Z'),
          batchPrice(900, 'Not asked for', 99999, null),
        ],
      });
      await pending;
      http.expectNone((r) => r.url.includes('id_commodity='));
      expect(svc.state()).toBe('ready');
      expect(svc.fetchedAt()).not.toBeNull();
      expect(svc.priceOf('quantanium')).toEqual({ materialId: 'quantanium', price: 22481, source: 'live', updatedAt: '2026-11-28T08:00:00.000Z', terminal: 'CRU-L1', terminalId: 1 });
      expect(svc.priceOf('gold')).toEqual({ materialId: 'gold', price: 6300, source: 'live', updatedAt: null, terminal: 'TDD Orison', terminalId: 1 });
      expect(svc.priceOf('rmc').source).toBe('reference');
      expect([...svc.live().keys()].sort()).toEqual(['gold', 'quantanium']);
    });

    it('a batch answer without any price is "nothing traded": ready, list prices', async () => {
      const pending = svc.load();
      await flushListOnly();
      flushBatch([]);
      await pending;
      expect([svc.state(), svc.error(), svc.live().size]).toEqual(['ready', null, 0]);
      expect(svc.priceOf('gold').source).toBe('reference');
    });

    it('the old function (400 on `?ids=`) falls back to one request per material', async () => {
      const pending = svc.load();
      await flushListOnly();
      http.expectOne((r) => r.url.endsWith(BATCH)).flush(OLD_400, { status: 400, statusText: 'Bad Request' });
      await tick();
      const each = http.match((r) => r.url.includes('id_commodity='));
      expect(each.map((r) => r.request.url.split('?')[1]).sort()).toEqual(['id_commodity=33', 'id_commodity=55', 'id_commodity=63']);
      for (const r of each) r.flush({ source: 'uex', prices: r.request.url.endsWith('=33') ? [price('TDD Orison', 6300, null)] : [] });
      await pending;
      expect([svc.state(), svc.error()]).toEqual(['ready', null]);
      expect(svc.priceOf('gold')).toMatchObject({ price: 6300, source: 'live', terminal: 'TDD Orison', terminalId: 1 });
    });

    it('a 200 that is not the batch shape falls back the same way', async () => {
      for (const body of [{}, null, { error: 'x' }, { source: 'uex', prices: [price('T', 1, null)] }, { ids: [33, 55, 63] }, { ids: 'all', prices: [] }]) {
        const pending = svc.load(true);
        await flushListOnly();
        http.expectOne((r) => r.url.endsWith(BATCH)).flush(body);
        await tick();
        flushPrices(55, [price('CRU-L1', 100, null)]);
        flushPrices(33, []);
        flushPrices(63, []);
        await pending;
        expect(svc.state()).toBe('ready');
        expect([...svc.live().keys()]).toEqual(['quantanium']);
      }
    });

    it('a batch that fails for another reason is an error state with an i18n key, without a request per material; load() retries', async () => {
      const pending = svc.load();
      await flushListOnly();
      http.expectOne((r) => r.url.endsWith(BATCH)).flush({ error: 'upstream returned no prices' }, { status: 502, statusText: 'Bad Gateway' });
      await pending;
      http.expectNone((r) => r.url.includes('id_commodity='));
      expect(svc.state()).toBe('error');
      expect(svc.error()).toMatch(/^errors\./);
      expect(svc.fetchedAt()).toBeNull();
      expect(svc.priceOf('gold').source).toBe('reference');
      const again = svc.load();
      await flushListOnly();
      flushBatch([batchPrice(33, 'T', 100, null)]);
      await again;
      expect([svc.state(), svc.error(), svc.priceOf('gold').source]).toEqual(['ready', null, 'live']);
    });
  });

  it('tells the age of a price', () => {
    const now = Date.parse('2026-11-30T12:00:00Z');
    expect(priceAgeMs({ updatedAt: '2026-11-30T10:00:00Z' }, now)).toBe(2 * 3_600_000);
    expect(priceAgeMs({ updatedAt: null }, now)).toBeNull();
    expect(priceAgeMs({ updatedAt: 'not a date' }, now)).toBeNull();
  });
});

describe('work order reference list', () => {
  it('carries an "as of" date and a source note for every group', () => {
    expect(REFERENCE_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const [id, g] of Object.entries(REFERENCE_GROUPS)) {
      expect(g.asOf).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(g.sourceKey).toBe(`miningData.source.${id}`);
    }
  });

  // The VALUES of the list (which materials and stations, which trust a group has earned, any price or
  // bonus) are maintained with the research and change with it; this spec only holds what the code relies on.
  it('says for every group how far its values can be trusted', () => {
    for (const g of Object.values(REFERENCE_GROUPS)) {
      expect(['names', 'sourced', 'formula', 'unverified', 'decision']).toContain(g.trust);
    }
    expect(REFERENCE_GROUPS.roleWeights.trust).toBe('decision');
    expect(REFERENCE_GROUPS.yieldFormula.trust).toBe('formula');
  });

  it('holds the materials per kind, the nine methods, the stations and the fixed role weights', () => {
    expect(REFINING_METHODS.length).toBe(9);
    expect(new Set(MATERIALS.map((m) => m.id)).size).toBe(MATERIALS.length);
    expect(new Set(REFINERIES.map((r) => r.id)).size).toBe(REFINERIES.length);
    expect(materialsOf('salvage').length).toBeGreaterThan(0);
    expect(materialsOf('roc').length).toBeGreaterThan(0);
    expect(materialsOf('fps').length).toBeGreaterThan(0);
    expect(materialsOf('ship').length).toBeGreaterThan(0);
    expect(MATERIALS.every((m) => Number.isFinite(m.price) && m.price >= 0)).toBe(true);
    const ids = new Set(MATERIALS.map((m) => m.id));
    expect(REFINERIES.every((r) => Object.keys(r.bonus).every((ore) => ids.has(ore)))).toBe(true);
    expect(ROLE_WEIGHTS).toEqual({ pilot: 1.25, miner: 1, salvager: 1, turret: 1, scout: 0.75, hauler: 0.75, refiner: 0.5 });
  });
});
