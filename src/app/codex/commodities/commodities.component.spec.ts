import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { SEARCH_PLACES } from '../../shell/fusion-bar/search-context';
import { useViewport } from '../../testing/viewport';
import { CommoditiesComponent } from './commodities.component';
import { CommodityPricesService, CommodityPricesState, PriceCoverage } from './data/commodity-prices.service';
import { TerminalPrice } from './data/commodity-prices.util';
import { providePatchDates } from '../../testing/patch-dates';

const H = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
function p(over: Partial<TerminalPrice>): TerminalPrice {
  return {
    commodityId: 1, commodity: 'Gold', terminalId: 1, terminal: 'TDD Area 18', system: 'Stanton', place: 'Area 18',
    buy: null, sell: null, updatedAt: ago(H), scuBuy: null, scuSell: null, ...over,
  };
}
const PRICES = [
  p({ terminalId: 1, buy: 100, sell: 120 }),
  p({ terminalId: 2, terminal: 'Ruin Station', system: 'Pyro', place: 'Ruin Station', buy: 80, sell: 110, updatedAt: ago(10 * 24 * H) }),
  p({ commodityId: 2, commodity: 'Agricium', terminalId: 1, sell: 2500 }),
];

function fake(state: CommodityPricesState, prices: TerminalPrice[] = PRICES, coverage: PriceCoverage = 'full') {
  const loads: boolean[] = [];
  return {
    state: signal(state),
    error: signal<string | null>(state === 'error' ? 'errors.generic' : null),
    prices: signal<readonly TerminalPrice[]>(state === 'ready' ? prices : []),
    coverage: signal(coverage),
    fetchedAt: signal<string | null>(null),
    progress: signal<{ done: number; of: number } | null>(null),
    missing: signal(0),
    load: (force = false) => (loads.push(force), Promise.resolve()),
    loads,
  };
}

let svc: ReturnType<typeof fake>;
async function mount(s = fake('ready'), url = '/codex/commodities'): Promise<ComponentFixture<CommoditiesComponent>> {
  svc = s;
  TestBed.configureTestingModule({
    imports: [CommoditiesComponent],
    providers: [
      providePatchDates(),
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: CommodityPricesService, useValue: s },
    ],
  });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('de', de);
  t.use('de');
  await TestBed.inject(Router).navigateByUrl(url);
  const fx = TestBed.createComponent(CommoditiesComponent);
  document.body.appendChild(fx.nativeElement);
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
  return fx;
}
const el = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const rowsOf = (fx: ComponentFixture<unknown>) => Array.from(el(fx).querySelectorAll<HTMLElement>('tbody tr')).map((r) => r.querySelector('th')!.textContent!.trim());
const comp = (fx: ComponentFixture<CommoditiesComponent>) => fx.componentInstance as unknown as {
  setSystem(v: string | null): void; setFresh(v: boolean): void; setQuery(v: string): void;
};

afterEach(() => document.querySelectorAll('sc-commodities, [ng-version]').forEach((n) => n.remove()));

describe('CommoditiesComponent (/codex/commodities)', () => {
  it('loads the prices and shows a loading state first', async () => {
    const fx = await mount(fake('loading'));
    expect(svc.loads).toEqual([false]);
    expect(el(fx).querySelector('[data-state="loading"]')).not.toBeNull();
    expect(el(fx).querySelector('table')).toBeNull();
    expect(el(fx).querySelector('h1')?.textContent).toContain('Warenpreise');
  });

  it('a failed load is the translated error state with retry, never an empty table', async () => {
    const fx = await mount(fake('error'));
    const err = el(fx).querySelector<HTMLElement>('[data-state="error"]')!;
    expect(err.getAttribute('role')).toBe('alert');
    expect(err.textContent).toContain(de.codex.commodities.error);
    expect(el(fx).querySelector('table')).toBeNull();
    expect(el(fx).querySelector('[data-state="empty"]')).toBeNull();
    err.querySelector<HTMLButtonElement>('[data-action="retry"]')!.click();
    expect(svc.loads).toEqual([false, true]);
  });

  it('lists every traded commodity with best buy and sell place and the age of each price', async () => {
    const fx = await mount();
    expect(rowsOf(fx)).toEqual(['Agricium', 'Gold']);
    const gold = el(fx).querySelector<HTMLElement>('tr[data-commodity="1"]')!;
    const buy = gold.querySelector<HTMLElement>('[data-side="buy"]')!;
    expect(buy.textContent).toContain('80');
    expect(buy.textContent).toContain('Ruin Station');
    expect(buy.textContent).toContain('Pyro');
    expect(buy.querySelector('[data-out="age"] [data-word]')).not.toBeNull();
    expect(buy.querySelector('sc-commodity-terminal [data-terminal="2"]')).not.toBeNull();
    // Every place the table names is a real anchor to its shop page (r9-d-shops, C-06).
    const shop = buy.querySelector<HTMLAnchorElement>('sc-commodity-terminal a[data-terminal="2"]')!;
    expect(shop.getAttribute('href')).toBe('/codex/shops/2');
    expect(gold.querySelector('[data-side="sell"]')!.textContent).toContain('120');
    expect(el(fx).querySelector('tr[data-commodity="2"] [data-side="buy"]')!.textContent).toContain(de.codex.commodities.noBuy);
    expect(el(fx).querySelector('table')!.closest('.sc-table-scroll')).not.toBeNull();
  });

  it('filters by system and fresh prices and writes them to the URL; an empty result says so', async () => {
    const fx = await mount();
    const loc = TestBed.inject(Location);
    comp(fx).setSystem('Pyro');
    fx.detectChanges();
    expect(rowsOf(fx)).toEqual(['Gold']);
    expect(loc.path()).toContain('system=Pyro');
    comp(fx).setFresh(true);
    fx.detectChanges();
    expect(loc.path()).toContain('fresh=1');
    expect(el(fx).querySelector('[data-state="empty"]')).not.toBeNull();
    expect(el(fx).querySelector('[data-action="reset"]')).not.toBeNull();
    el(fx).querySelector<HTMLButtonElement>('[data-action="reset"]')!.click();
    fx.detectChanges();
    expect(rowsOf(fx)).toEqual(['Agricium', 'Gold']);
    expect(loc.path()).not.toContain('system=');
  });

  it('reads filters and sort from a shared link and flips the sort on a header click', async () => {
    const fx = await mount(fake('ready'), '/codex/commodities?fresh=1&sort=sell');
    expect(rowsOf(fx)).toEqual(['Agricium', 'Gold']);
    const gold = el(fx).querySelector<HTMLElement>('tr[data-commodity="1"] [data-side="buy"]')!;
    expect(gold.textContent).toContain('100');
    el(fx).querySelector<HTMLButtonElement>('button[data-sort="sell"]')!.click();
    fx.detectChanges();
    expect(rowsOf(fx)).toEqual(['Gold', 'Agricium']);
    expect(TestBed.inject(Location).path()).toContain('dir=asc');
    expect(el(fx).querySelector('th[aria-sort="ascending"] button[data-sort="sell"]')).not.toBeNull();
  });

  it('the fallback source without systems switches the system filter off and says why', async () => {
    const fx = await mount(fake('ready', PRICES.map((x) => ({ ...x, system: null, place: null })), 'partial'), '/codex/commodities?system=Pyro');
    expect(el(fx).querySelector('[data-state="partial"]')).not.toBeNull();
    expect(rowsOf(fx)).toEqual(['Agricium', 'Gold']);
  });

  it('marks a far-off price as a possible outlier without hiding it (r11-oq-uex-outliers)', async () => {
    const fx = await mount(fake('ready', [
      ...PRICES,
      p({ terminalId: 3, terminal: 'Lorville', sell: 110 }),
      p({ terminalId: 4, terminal: 'Orison', sell: 23_000_000 }),
    ]));
    const gold = el(fx).querySelector<HTMLElement>('tr[data-commodity="1"]')!;
    const sell = gold.querySelector<HTMLElement>('[data-side="sell"]')!;
    expect(sell.textContent).toContain('23');
    const tag = sell.querySelector<HTMLElement>('[data-out="outlier"]')!;
    expect(tag.textContent!.trim()).toBe(de.codex.commodities.outlier.tag);
    expect(tag.hasAttribute('title')).toBe(false);
    // Two buy reports only: no verdict on that side.
    expect(gold.querySelector('[data-side="buy"] [data-out="outlier"]')).toBeNull();
  });

  it('is found by the quick search', () => {
    expect(SEARCH_PLACES.find((s) => s.id === 'commodities')?.link).toEqual(['/codex', 'commodities']);
  });

  it('keeps the three-column table from tablet width up, with the per-cell side labels hidden', async () => {
    const fx = await mount();
    expect(getComputedStyle(el(fx).querySelector('thead')!).position).not.toBe('absolute');
    const label = el(fx).querySelector<HTMLElement>('[data-out="cell-label"]')!;
    expect(getComputedStyle(label).display).toBe('none');
  });

  for (const width of [390, 360]) {
    describe(`on a phone (${width}px, r11-oq-phone-table)`, () => {
      useViewport(width, 844);
      const LONG = p({ commodityId: 3, commodity: 'Recycled Material Composite', terminalId: 9,
        terminal: 'Admin - Baijini Point Orbital Station Long Name', place: 'ArcCorp Lagrange Point 1', buy: 1_234_567, sell: 2_345_678 });

      it('stacks one block per commodity: name, buy and sell under each other, nothing off screen', async () => {
        const fx = await mount(fake('ready', [...PRICES, LONG]));
        const scroll = el(fx).querySelector<HTMLElement>('.sc-table-scroll')!;
        expect(scroll.scrollWidth).toBeLessThanOrEqual(scroll.clientWidth + 1);
        const row = el(fx).querySelector<HTMLElement>('tr[data-commodity="3"]')!;
        const name = row.querySelector('th')!.getBoundingClientRect();
        const buy = row.querySelector('[data-side="buy"]')!.getBoundingClientRect();
        const sell = row.querySelector('[data-side="sell"]')!.getBoundingClientRect();
        expect(buy.top).toBeGreaterThanOrEqual(name.bottom - 1);
        expect(sell.top).toBeGreaterThanOrEqual(buy.bottom - 1);
        expect(sell.right).toBeLessThanOrEqual(width);
        expect(sell.left).toBeGreaterThanOrEqual(0);
        const labels = Array.from(row.querySelectorAll<HTMLElement>('[data-out="cell-label"]'));
        expect(labels.map((l) => l.textContent!.trim())).toEqual([de.codex.commodities.col.buy, de.codex.commodities.col.sell]);
        expect(getComputedStyle(labels[0]).display).toBe('block');
        // The place stays a real anchor to its shop page.
        expect(row.querySelector('[data-side="sell"] sc-commodity-terminal a')!.getAttribute('href')).toBe('/codex/shops/9');
      });

      it('flips the sort direction next to the picker, kept in the URL like a header click', async () => {
        const fx = await mount(fake('ready'), '/codex/commodities?sort=sell');
        expect(rowsOf(fx)).toEqual(['Agricium', 'Gold']);
        const btn = el(fx).querySelector<HTMLButtonElement>('button[data-filter="dir"]')!;
        const box = btn.getBoundingClientRect();
        expect(box.width).toBeGreaterThan(0);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(btn.getAttribute('aria-label')).toBe(de.codex.commodities.dirToAsc);
        btn.click();
        fx.detectChanges();
        expect(rowsOf(fx)).toEqual(['Gold', 'Agricium']);
        expect(TestBed.inject(Location).path()).toContain('dir=asc');
        expect(btn.getAttribute('aria-label')).toBe(de.codex.commodities.dirToDesc);
      });

      it('keeps the sort reachable without the column headers', async () => {
        const fx = await mount();
        const sort = el(fx).querySelector<HTMLElement>('[data-filter="sort"] .trigger')!.getBoundingClientRect();
        expect(sort.width).toBeGreaterThan(0);
        expect(sort.right).toBeLessThanOrEqual(width);
        expect(getComputedStyle(el(fx).querySelector('thead')!).position).toBe('absolute');
      });
    });
  }
});
