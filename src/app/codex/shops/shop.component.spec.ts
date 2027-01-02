import { provideLocationMocks } from '@angular/common/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { LocaleService } from '../../core/locale/locale.service';
import { NavOriginService } from '../../shared/page-header/nav-origin.service';
import { CommodityPricesService, CommodityPricesState } from '../commodities/data/commodity-prices.service';
import { TerminalPrice } from '../commodities/data/commodity-prices.util';
import { ShopCatalogService } from './data/shop-catalog.service';
import { ShopOffer, ShopTerminal } from './data/shop.util';
import { ShopComponent } from './shop.component';
import { providePatchDates } from '../../testing/patch-dates';

const H = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
function p(over: Partial<TerminalPrice>): TerminalPrice {
  return {
    commodityId: 1, commodity: 'Gold', terminalId: 7, terminal: 'TDD Area 18', system: 'Stanton', place: 'Area 18',
    buy: null, sell: null, updatedAt: ago(H), scuBuy: null, scuSell: null, ...over,
  };
}
const PRICES = [
  p({ buy: 100, sell: 120, scuBuy: 4200 }),
  p({ commodityId: 2, commodity: 'Agricium', sell: 2500, updatedAt: ago(10 * 24 * H) }),
  p({ commodityId: 3, commodity: 'Elsewhere', terminalId: 8, buy: 5 }),
];
const TERMINAL: ShopTerminal = { id: 7, name: 'TDD Area 18', system: 'Stanton', place: 'Area 18' };

function fakePrices(state: CommodityPricesState, prices: TerminalPrice[] = PRICES) {
  const loads: boolean[] = [];
  return {
    state: signal(state),
    error: signal<string | null>(state === 'error' ? 'errors.generic' : null),
    prices: signal<readonly TerminalPrice[]>(state === 'ready' ? prices : []),
    allPrices: signal<readonly TerminalPrice[]>(state === 'ready' ? prices : []),
    terminals: signal<ReadonlyMap<number, { id: number; available: boolean }>>(new Map()),
    coverage: signal('full'),
    fetchedAt: signal<string | null>(null),
    progress: signal<{ done: number; of: number } | null>(null),
    load: (force = false) => (loads.push(force), Promise.resolve()),
    loads,
  };
}
interface CatalogOpts {
  terminal?: ShopTerminal | null;
  offers?: ShopOffer[];
  fail?: boolean;
  pending?: boolean;
}
function fakeCatalog(o: CatalogOpts = {}) {
  const calls: number[] = [];
  const answer = <T>(v: T): Promise<T> => (o.pending ? new Promise<T>(() => undefined) : o.fail ? Promise.reject(new Error('boom')) : Promise.resolve(v));
  return {
    calls,
    terminal: (id: number) => (calls.push(id), answer(o.terminal === undefined ? TERMINAL : o.terminal)),
    offers: () => answer(o.offers ?? []),
  };
}

let prices: ReturnType<typeof fakePrices>;
let catalog: ReturnType<typeof fakeCatalog>;
async function mount(ps = fakePrices('ready'), cat = fakeCatalog(), id = '7'): Promise<ComponentFixture<ShopComponent>> {
  prices = ps;
  catalog = cat;
  TestBed.configureTestingModule({
    imports: [ShopComponent],
    providers: [
      providePatchDates(),
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: CommodityPricesService, useValue: ps },
      { provide: ShopCatalogService, useValue: cat },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ terminalId: id }), queryParamMap: convertToParamMap({}) } } },
      {
        provide: NavOriginService,
        useValue: {
          searchArrival: () => null,
          previous: () => ({ path: '/codex/commodities', queryParams: { q: 'gold' } }),
          titleFor: () => null,
          rememberTitle: () => undefined,
          noteSearchArrival: () => undefined,
        },
      },
    ],
  });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('de', de);
  t.use('de');
  // Numbers follow the browser locale when no region is stored: CI's headless Chromium reads en-US ("4,200").
  TestBed.inject(LocaleService).setBrowserSignals({ languages: ['de-DE'] });
  const fx = TestBed.createComponent(ShopComponent);
  document.body.appendChild(fx.nativeElement);
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
  return fx;
}
const el = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const state = (fx: ComponentFixture<unknown>) => el(fx).querySelector('[data-state]')?.getAttribute('data-state') ?? null;

afterEach(() => document.querySelectorAll('sc-codex-shop, [ng-version]').forEach((n) => n.remove()));

describe('ShopComponent (/codex/shops/:terminalId)', () => {
  it('shows a loading state while neither source has answered', async () => {
    const fx = await mount(fakePrices('loading'), fakeCatalog({ pending: true }));
    expect(state(fx)).toBe('loading');
    expect(prices.loads).toEqual([false]);
    expect(catalog.calls).toEqual([7]);
  });

  it('lists what the terminal buys and sells, each price with its age, and links back to the filtered table', async () => {
    const fx = await mount();
    expect(el(fx).querySelector('h1')?.textContent).toContain('TDD Area 18');
    const rows = Array.from(el(fx).querySelectorAll<HTMLElement>('[data-out="commodities"] tbody tr'));
    expect(rows.map((r) => r.getAttribute('data-commodity'))).toEqual(['2', '1']);
    const gold = rows[1];
    const link = gold.querySelector<HTMLAnchorElement>('a[data-out="commodity-link"]')!;
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe('/codex/commodities?q=Gold');
    expect(gold.querySelector('[data-out="age"] [data-part="age"]')?.textContent?.trim()).toBe('vor 1 Std.');
    expect(rows[0].querySelector('[data-out="age"] [data-word="old"]')).not.toBeNull();
    expect(gold.querySelector('[data-out="age"] [data-word]')).toBeNull();
  });

  it('says that a patch removed the terminal, and still shows its last prices', async () => {
    const gone = fakePrices('ready');
    gone.prices.set([]);
    gone.terminals.set(new Map([[7, { id: 7, available: false }]]));
    const fx = await mount(gone);
    expect(el(fx).querySelector('[data-state="gone"]')?.textContent).toBe(de.codex.shops.gone);
    expect(el(fx).querySelectorAll('[data-out="commodities"] tbody tr').length).toBe(2);
  });

  it('shows stock only where UEX reports it, never a zero or a placeholder', async () => {
    const fx = await mount();
    const rows = Array.from(el(fx).querySelectorAll<HTMLElement>('[data-out="commodities"] tbody tr'));
    expect(rows[1].querySelector('[data-out="stock-buy"]')?.textContent).toContain('4.200');
    expect(rows[1].querySelector('[data-out="stock-sell"]')).toBeNull();
    expect(rows[0].querySelector('[data-out="stock-buy"]')).toBeNull();
    expect(rows[0].querySelector('[data-out="stock-sell"]')).toBeNull();
    expect(el(fx).querySelectorAll('.stock').length).toBe(1);
  });

  it('lists the items and ships the shop sells', async () => {
    const offers: ShopOffer[] = [
      { kind: 'item', id: 1, name: 'MC-Black Hat', buy: 740, sell: null, updatedAt: ago(2 * H) },
      { kind: 'vehicle', id: 99, name: 'Anvil Carrack', buy: 2_646_000, sell: null, updatedAt: ago(H) },
    ];
    const fx = await mount(fakePrices('ready', []), fakeCatalog({ offers }));
    expect(el(fx).querySelector('[data-out="item"] tbody th')?.textContent).toContain('MC-Black Hat');
    expect(el(fx).querySelector('[data-out="vehicle"] tbody th')?.textContent).toContain('Anvil Carrack');
    expect(el(fx).querySelector('[data-out="commodities"]')).toBeNull();
  });

  it('shows the translated error with a retry that asks both sources again', async () => {
    const fx = await mount(fakePrices('error'), fakeCatalog({ fail: true }));
    expect(state(fx)).toBe('error');
    el(fx).querySelector<HTMLButtonElement>('[data-action="retry"]')!.click();
    expect(prices.loads).toEqual([false, true]);
    expect(catalog.calls).toEqual([7, 7]);
  });

  it('keeps the commodities when only the item list fails, with its own retry', async () => {
    const fx = await mount(fakePrices('ready'), fakeCatalog({ fail: true }));
    expect(el(fx).querySelector('[data-out="commodities"]')).not.toBeNull();
    expect(el(fx).querySelector('[data-state="offers-error"]')).not.toBeNull();
  });

  it('says "not found" when UEX knows no such terminal', async () => {
    const fx = await mount(fakePrices('ready'), fakeCatalog({ terminal: null }), '4711');
    expect(state(fx)).toBe('notfound');
    expect(el(fx).querySelector('a[data-out="to-table"]')?.getAttribute('href')).toBe('/codex/commodities');
  });

  it('says "not found" for a malformed id without asking anything', async () => {
    const fx = await mount(fakePrices('idle'), fakeCatalog(), 'abc');
    expect(state(fx)).toBe('notfound');
    expect(catalog.calls).toEqual([]);
  });

  it('leads its parent crumb back to the filtered table', async () => {
    const fx = await mount();
    const crumb = Array.from(el(fx).querySelectorAll<HTMLAnchorElement>('sc-page-header a')).find((a) => a.getAttribute('href')?.startsWith('/codex/commodities'));
    expect(crumb?.getAttribute('href')).toBe('/codex/commodities?q=gold');
  });
});
