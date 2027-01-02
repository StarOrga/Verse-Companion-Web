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
import { readOrbitMap, readTerminals } from '../commodities/data/terminal-places';
import { CargoLoadService } from '../cargo/cargo-load.service';
import { PatchTimelineService } from '../../shared/data-age/patch-timeline.service';
import { TradeRoutesComponent } from './trade-routes.component';
import { CargoShip, ShipFit, TradeShipService } from './trade-ship.service';
import { QuantumDrive } from './travel.util';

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

const DRIVE: QuantumDrive = {
  className: 'QDRV_A', name: 'Atlas', size: 1, speed: 2e8, spoolSec: 4.6, cooldownSec: 10,
  stageOneAccel: 4e6, stageTwoAccel: 2e7, engageSpeed: 1e6, fuelPerGm: 0.01,
};
const TERMINALS = readTerminals([
  { id: 1, system: 'Stanton', place: 'Area 18', orbitId: 11 },
  { id: 2, system: 'Stanton', place: 'Lorville', orbitId: 12 },
]);
const MAP = readOrbitMap({ versions: ['4.9'], legs: [[11, 12, 40, 0, 1_790_000_000]], jumps: [] });

interface Opts { prices?: TerminalPrice[]; ships?: typeof SHIPS; url?: string; fleet?: CargoShip[]; fit?: ShipFit; places?: boolean }

async function mount(o: Opts = {}): Promise<ComponentFixture<TradeRoutesComponent>> {
  const prices = {
    state: signal('ready'),
    error: signal<string | null>(null),
    prices: signal<readonly TerminalPrice[]>(o.prices ?? []),
    coverage: signal('full'),
    progress: signal(null),
    terminals: signal(o.places ? TERMINALS : new Map()),
    distances: signal(o.places ? MAP : null),
    load: () => Promise.resolve(),
    loadDistances: () => Promise.resolve(),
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
      {
        provide: TradeShipService,
        useValue: { cargoShips: () => Promise.resolve(o.fleet ?? []), drives: () => Promise.resolve([DRIVE]), fit: () => Promise.resolve(o.fit ?? null) },
      },
      { provide: PatchTimelineService, useValue: { timeline: signal(null), live: signal('5.0'), ensureLoaded: () => undefined } },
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

beforeEach(() => localStorage.removeItem('sc-cargo-loads'));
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

  it('offers every other ship that carries cargo as a third group', async () => {
    const fx = await mount({ fleet: [{ className: 'RSI_Aurora', name: 'Aurora', scu: 3 }, { className: 'CRUS_C2', name: 'C2 Hercules', scu: 696 }] });
    open(fx, 'ship');
    const panel = el(fx).querySelector<HTMLElement>('[data-in="ship"]')!;
    expect(texts(panel, '.group')).toEqual([de.codex.tradeRoutes.shipGroup.hangar, de.codex.tradeRoutes.shipGroup.wish, de.codex.tradeRoutes.shipGroup.other]);
    expect(texts(panel, '.option .label').at(-1)).toBe('C2 Hercules · 696 SCU');
  });

  describe('with places, distances and the ship\'s drive', () => {
    const prices = [
      p({ terminalId: 1, buy: 100, boxes: [1, 2, 4, 8, 16], updatedAt: ago(30 * H) }),
      p({ terminalId: 2, terminal: 'L19', place: 'Lorville', sell: 150, boxes: [8, 16, 24] }),
    ];
    const fit: ShipFit = { driveClass: 'QDRV_A', quantumFuel: 1, boxSizes: [1, 2, 4, 8, 16, 24, 32], hasGrids: true };
    const url = '/codex/trade-routes?ship=DRAK_Cutlass&budget=100000&stop=5';

    it('shows travel time, profit per hour, whole boxes and the stand of prices and distance', async () => {
      const fx = await mount({ prices, fit, places: true, url });
      const card = el(fx).querySelector<HTMLElement>('article[data-route]')!;
      const say = (sel: string) => card.querySelector(sel)!.textContent!.replace(/\s+/g, ' ').trim();
      // 46 SCU in the sizes both terminals take (8 and 16): 40 SCU.
      expect(card.getAttribute('data-cap')).toBe('box');
      expect(say('[data-out="boxes"]')).toBe('Kisten: 2 × 16, 1 × 8 SCU');
      expect(say('[data-out="way"]')).toMatch(/^Reise: ≈ 1[3-5] min · 40 Gm$/);
      expect(say('[data-out="per-hour"]')).toContain('aUEC pro Stunde');
      expect([...card.querySelectorAll('sc-data-age [data-word]')].map((n) => n.getAttribute('data-word'))).toContain('older');
      expect(card.querySelectorAll('sc-data-age').length).toBe(2);
      expect(card.querySelectorAll('sc-data-age')[1].textContent).toContain('4.9');
    });

    it('says that one tank is not enough', async () => {
      const fx = await mount({ prices, fit: { ...fit, quantumFuel: 0.3 }, places: true, url });
      expect(el(fx).querySelector('[data-out="way"] .warn')!.textContent).toBe(de.codex.tradeRoutes.refuel);
    });

    it('takes a load along and links the ship\'s cargo view', async () => {
      const fx = await mount({ prices, fit, places: true, url });
      const button = () => el(fx).querySelector<HTMLButtonElement>('[data-action="take"]')!;
      button().click();
      fx.detectChanges();
      expect(button().getAttribute('aria-pressed')).toBe('true');
      expect(TestBed.inject(CargoLoadService).loads()).toEqual([
        { id: '1:1:2', commodity: 'Gold', scu: 40, sizes: [8, 16], from: 'TDD Area 18', to: 'L19 · Lorville' },
      ]);
      expect(el(fx).querySelector('[data-link="cargo"]')!.getAttribute('href')).toBe('/codex/ships/DRAK_Cutlass?view=holo&p=cargo&cargo=route');
      button().click();
      fx.detectChanges();
      expect(el(fx).querySelector('[data-block="taken"]')).toBeNull();
    });

    it('without a drive there is a distance but no time and no profit per hour', async () => {
      const fx = await mount({ prices, places: true, url: '/codex/trade-routes?scu=46&budget=100000' });
      expect(el(fx).querySelector('[data-out="way"]')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Reise: 40 Gm');
      expect(el(fx).querySelector('[data-out="per-hour"]')).toBeNull();
    });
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
