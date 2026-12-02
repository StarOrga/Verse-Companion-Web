import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { BATCH_UNSUPPORTED_KEY, CommodityPricesService, toTerminalPrice } from './commodity-prices.service';

describe('CommodityPricesService (every price at every terminal through the price proxy)', () => {
  let svc: CommodityPricesService;
  let http: HttpTestingController;

  beforeEach(() => {
    sessionStorage.removeItem(BATCH_UNSUPPORTED_KEY);
    TestBed.configureTestingModule({ providers: [provideHttpClient(withXhr()), provideHttpClientTesting()] });
    svc = TestBed.inject(CommodityPricesService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    sessionStorage.removeItem(BATCH_UNSUPPORTED_KEY);
  });

  const tick = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  const ends = (q: string) => (r: { url: string }) => r.url.endsWith(`/functions/v1/commodity-prices${q}`);
  const row = (commodityId: number, terminalId: number, extra: Record<string, unknown> = {}) => ({
    commodityId, commodity: `C${commodityId}`, terminalId, terminal: `T${terminalId}`, buy: null, sell: 100, buyAvg: null, sellAvg: null,
    updatedAt: '2026-12-01T10:00:00.000Z', ...extra,
  });
  const OLD_400 = { error: 'expected ?list=commodities or ?id_commodity=<int>' };

  it('reads ?list=prices once, with system and place, and reuses it inside ten minutes', async () => {
    const done = svc.load();
    expect(svc.state()).toBe('loading');
    http.expectOne(ends('?list=prices')).flush({ source: 'uex', scope: 'all', prices: [row(1, 2, { system: 'Stanton', place: 'Area 18', scuBuy: 40 }), { bogus: true }] });
    await done;
    expect(svc.state()).toBe('ready');
    expect(svc.coverage()).toBe('full');
    expect(svc.prices()).toEqual([expect.objectContaining({ commodityId: 1, terminalId: 2, system: 'Stanton', place: 'Area 18', scuBuy: 40, scuSell: null })]);
    await svc.load();
    http.expectNone(ends('?list=prices'));
  });

  it('falls back to the forms the deployed proxy answers when ?list=prices is refused with 400', async () => {
    const done = svc.load();
    http.expectOne(ends('?list=prices')).flush(OLD_400, { status: 400, statusText: 'Bad Request' });
    await tick();
    http.expectOne(ends('?list=commodities')).flush({ commodities: [{ id: 5, name: 'Gold' }, { id: 7, name: 'Zinc' }] });
    await tick();
    http.expectOne(ends('?id_commodity=5')).flush({ prices: [row(5, 1)] });
    http.expectOne(ends('?id_commodity=7')).flush({ prices: [row(7, 1), row(7, 2)] });
    await done;
    expect(svc.state()).toBe('ready');
    expect(svc.coverage()).toBe('partial');
    expect(svc.prices().length).toBe(3);
    expect(svc.prices()[0].system).toBeNull();
    expect(svc.progress()).toBeNull();
  });

  it('remembers a refused ?list=prices for the session: the next visit skips the 400 and does not log an error', async () => {
    const errors = vi.spyOn(console, 'error');
    const first = svc.load();
    http.expectOne(ends('?list=prices')).flush(OLD_400, { status: 400, statusText: 'Bad Request' });
    await tick();
    http.expectOne(ends('?list=commodities')).flush({ commodities: [{ id: 5, name: 'Gold' }] });
    await tick();
    http.expectOne(ends('?id_commodity=5')).flush({ prices: [row(5, 1)] });
    await first;
    expect(sessionStorage.getItem(BATCH_UNSUPPORTED_KEY)).toBe('1');
    const again = svc.load(true);
    await tick();
    http.expectNone(ends('?list=prices'));
    http.expectOne(ends('?list=commodities')).flush({ commodities: [{ id: 5, name: 'Gold' }] });
    await tick();
    http.expectOne(ends('?id_commodity=5')).flush({ prices: [row(5, 1)] });
    await again;
    expect(svc.state()).toBe('ready');
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });

  it('counts the commodities the fallback could not read, so the table does not read as complete', async () => {
    sessionStorage.setItem(BATCH_UNSUPPORTED_KEY, '1');
    const done = svc.load();
    await tick();
    http.expectOne(ends('?list=commodities')).flush({ commodities: [{ id: 5, name: 'Gold' }, { id: 7, name: 'Zinc' }, { id: 9, name: 'Tin' }] });
    await tick();
    http.expectOne(ends('?id_commodity=5')).flush({ prices: [row(5, 1)] });
    http.expectOne(ends('?id_commodity=7')).flush({ error: 'x' }, { status: 502, statusText: 'Bad Gateway' });
    http.expectOne(ends('?id_commodity=9')).flush({ error: 'x' }, { status: 504, statusText: 'Timeout' });
    await done;
    expect(svc.state()).toBe('ready');
    expect(svc.coverage()).toBe('partial');
    expect(svc.missing()).toBe(2);
  });

  it('treats a 200 in another shape as "form unknown" and falls back too', async () => {
    const done = svc.load();
    http.expectOne(ends('?list=prices')).flush({ commodities: [] });
    await tick();
    http.expectOne(ends('?list=commodities')).flush({ commodities: [{ id: 5, name: 'Gold' }] });
    await tick();
    http.expectOne(ends('?id_commodity=5')).flush({ prices: [row(5, 1)] });
    await done;
    expect(svc.coverage()).toBe('partial');
  });

  it('a proxy that is down is the translated error state; force retries', async () => {
    const done = svc.load();
    http.expectOne(ends('?list=prices')).flush({ error: 'upstream timeout' }, { status: 504, statusText: 'Gateway Timeout' });
    await done;
    expect(svc.state()).toBe('error');
    expect(svc.error()).toMatch(/^errors\./);
    expect(svc.prices()).toEqual([]);
    const again = svc.load(true);
    http.expectOne(ends('?list=prices')).flush({ scope: 'all', prices: [row(1, 1)] });
    await again;
    expect(svc.state()).toBe('ready');
  });

  it('an empty answer is an error, never an empty table', async () => {
    const done = svc.load();
    http.expectOne(ends('?list=prices')).flush({ scope: 'all', prices: [] });
    await done;
    expect(svc.state()).toBe('error');
  });

  it('maps raw rows defensively', () => {
    expect(toTerminalPrice(null)).toBeNull();
    expect(toTerminalPrice({ commodityId: 1 })).toBeNull();
    expect(toTerminalPrice({ commodityId: 1, terminalId: 2, buy: 0, sell: -1, scuBuy: 0 })).toEqual(
      expect.objectContaining({ buy: null, sell: null, scuBuy: null, system: null, place: null, updatedAt: null }),
    );
  });
});
