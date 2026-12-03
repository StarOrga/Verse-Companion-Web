import { provideLocationMocks } from '@angular/common/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { AuthService } from '../../auth/auth.service';
import { AnalyticsService } from '../../core/analytics.service';
import { HangarService } from '../../hangar/hangar.service';
import { CodexService } from '../codex.service';
import { CommodityPricesService } from '../commodities/data/commodity-prices.service';
import { TerminalPrice } from '../commodities/data/commodity-prices.util';
import { TradeRoutesComponent } from './trade-routes.component';

const H = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
function p(over: Partial<TerminalPrice>): TerminalPrice {
  return {
    commodityId: 1, commodity: 'Gold', terminalId: 1, terminal: 'TDD Area 18', system: 'Stanton', place: 'Area 18',
    buy: null, sell: null, updatedAt: ago(H), scuBuy: null, scuSell: null, ...over,
  };
}

const SHIPS = [
  { shipClassName: 'RSI_Aurora', status: 'owned', customName: null },
  { shipClassName: 'MISC_Hull_C', status: 'wishlist', customName: null },
  { shipClassName: 'DRAK_Cutlass', status: 'owned', customName: null },
  // Owned AND wished: listed once, under the hangar.
  { shipClassName: 'DRAK_Cutlass', status: 'wishlist', customName: null },
];
const ROWS = new Map([
  ['RSI_Aurora', { classNameSlug: 'RSI_Aurora', nameLocalized: 'Aurora', payload: { cargoScu: 3 } }],
  ['MISC_Hull_C', { classNameSlug: 'MISC_Hull_C', nameLocalized: 'Hull C', payload: { cargoScu: 4608 } }],
  ['DRAK_Cutlass', { classNameSlug: 'DRAK_Cutlass', nameLocalized: 'Cutlass Black', payload: { cargoScu: 46 } }],
]);

interface Opts { prices?: TerminalPrice[]; ships?: typeof SHIPS; url?: string }

async function mount(o: Opts = {}): Promise<ComponentFixture<TradeRoutesComponent>> {
  const prices = {
    state: signal('ready'),
    error: signal<string | null>(null),
    prices: signal<readonly TerminalPrice[]>(o.prices ?? []),
    coverage: signal('full'),
    progress: signal(null),
    load: () => Promise.resolve(),
  };
  const ships = signal(o.ships ?? SHIPS);
  TestBed.configureTestingModule({
    imports: [TradeRoutesComponent],
    providers: [
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: CommodityPricesService, useValue: prices },
      { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
      { provide: HangarService, useValue: { ships, loadAll: () => Promise.resolve() } },
      { provide: CodexService, useValue: { getShipsByClassNames: () => Promise.resolve(ROWS) } },
      { provide: AnalyticsService, useValue: { track: () => undefined, flags: signal({}) } },
    ],
  });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('de', de);
  t.use('de');
  await TestBed.inject(Router).navigateByUrl(o.url ?? '/codex/trade-routes');
  const fx = TestBed.createComponent(TradeRoutesComponent);
  document.body.appendChild(fx.nativeElement);
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
  return fx;
}
const el = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const open = (fx: ComponentFixture<unknown>, field: string) => {
  el(fx).querySelector<HTMLButtonElement>(`[data-in="${field}"] .trigger`)!.click();
  fx.detectChanges();
};
const texts = (root: HTMLElement, sel: string) => Array.from(root.querySelectorAll<HTMLElement>(sel)).map((e) => e.textContent!.trim());

afterEach(() => document.querySelectorAll('sc-trade-routes, [ng-version]').forEach((n) => n.remove()));

describe('TradeRoutesComponent (/codex/trade-routes)', () => {
  it('offers hangar ships, then wish list ships under their own heading (r11-oq-wish-ships)', async () => {
    const fx = await mount();
    open(fx, 'ship');
    const panel = el(fx).querySelector<HTMLElement>('[data-in="ship"]')!;
    expect(texts(panel, '.group')).toEqual([de.codex.tradeRoutes.shipGroup.hangar, de.codex.tradeRoutes.shipGroup.wish]);
    expect(texts(panel, '.option .label').slice(1)).toEqual(['Cutlass Black · 46 SCU', 'Aurora · 3 SCU', 'Hull C · 4608 SCU']);
  });

  it('a wish list ship from a link fills in its cargo space', async () => {
    const fx = await mount({ url: '/codex/trade-routes?ship=MISC_Hull_C' });
    expect(el(fx).querySelector<HTMLInputElement>('[data-in="scu"]')!.value).toBe('4608');
    expect(el(fx).querySelector('[data-in="ship"] .trigger')!.textContent).toContain('Hull C');
  });

  it('owned ships alone carry no group heading', async () => {
    const fx = await mount({ ships: SHIPS.filter((s) => s.status === 'owned') });
    open(fx, 'ship');
    expect(el(fx).querySelectorAll('[data-in="ship"] .group').length).toBe(0);
  });

  it('tags a route on a possible outlier price and lists it last (r11-oq-uex-outliers)', async () => {
    const fx = await mount({
      url: '/codex/trade-routes?scu=10&budget=100000',
      prices: [
        p({ terminalId: 1, buy: 100 }),
        p({ terminalId: 2, terminal: 'Lorville', place: 'Lorville', sell: 150 }),
        p({ terminalId: 3, terminal: 'Orison', place: 'Orison', sell: 160 }),
        p({ terminalId: 4, terminal: 'New Babbage', place: 'New Babbage', sell: 900_000 }),
      ],
    });
    const cards = Array.from(el(fx).querySelectorAll<HTMLElement>('article[data-route]'));
    expect(cards.map((c) => c.getAttribute('data-route'))).toEqual(['1:1:3', '1:1:2', '1:1:4']);
    expect(cards[2].querySelector('[data-out="outlier"]')!.textContent!.trim()).toBe(de.codex.commodities.outlier.tag);
    expect(cards[0].querySelector('[data-out="outlier"]')).toBeNull();
  });

  it('the start place field filters as you type', async () => {
    const fx = await mount({
      prices: [
        p({ terminalId: 1, buy: 100 }),
        p({ terminalId: 2, terminal: 'Ruin Station', system: 'Pyro', place: 'Ruin Station', sell: 150 }),
      ],
    });
    open(fx, 'start');
    const f = el(fx).querySelector<HTMLInputElement>('[data-in="start"] .filter')!;
    f.value = 'ruin';
    f.dispatchEvent(new Event('input', { bubbles: true }));
    fx.detectChanges();
    expect(texts(el(fx).querySelector('[data-in="start"]')!, '.option .label')).toEqual(['Ruin Station · Pyro']);
  });
});
