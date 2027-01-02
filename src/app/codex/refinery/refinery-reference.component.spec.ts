import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import de from '../../../../public/i18n/de.json';
import { MaterialPrice, WorkOrderPricesService } from '../../hq/mining/data/work-order-prices.service';
import { MATERIALS, REFERENCE_GROUPS, REFINERIES, REFINING_METHODS, bestRefineryFor, canRefine, isRefinable, materialById, salePriceId } from '../../hq/mining/data/work-order-reference';
import { LoadState } from '../../hq/mining/data/work-order.types';
import { SEARCH_PLACES } from '../../shell/fusion-bar/search-context';
import { useViewport } from '../../testing/viewport';
import { RefineryReferenceComponent } from './refinery-reference.component';
import { providePatchDates } from '../../testing/patch-dates';

function fakePrices(state: LoadState, live: Record<string, Partial<MaterialPrice>> = {}) {
  const loads: boolean[] = [];
  return {
    state: signal<LoadState>(state),
    error: signal<string | null>(state === 'error' ? 'errors.generic' : null),
    fetchedAt: signal<string | null>(null),
    load: (force = false) => (loads.push(force), Promise.resolve()),
    loads,
    priceOf: (id: string): MaterialPrice =>
      live[id]
        ? { materialId: id, price: 0, source: 'live', updatedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(), terminal: 'X', ...live[id] }
        : { materialId: id, price: materialById(id)?.price ?? 0, source: 'reference', updatedAt: REFERENCE_GROUPS.materialPrices.asOf, terminal: null },
  };
}

let prices: ReturnType<typeof fakePrices>;

async function mount(p = fakePrices('ready')): Promise<ComponentFixture<RefineryReferenceComponent>> {
  prices = p;
  TestBed.configureTestingModule({
    imports: [RefineryReferenceComponent],
    providers: [
      providePatchDates(),
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: WorkOrderPricesService, useValue: p },
    ],
  });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('de', de);
  t.use('de');
  const fx = TestBed.createComponent(RefineryReferenceComponent);
  document.body.appendChild(fx.nativeElement);
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
  return fx;
}

const el = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const tab = (fx: ComponentFixture<RefineryReferenceComponent>, t: string) => {
  (fx.componentInstance as unknown as { tab: { set(v: string): void } }).tab.set(t);
  fx.detectChanges();
};

afterEach(() => document.querySelectorAll('sc-refinery-reference, [ng-version]').forEach((n) => n.remove()));

describe('the reference list (work-order-reference.ts, research 2026-11-30)', () => {
  it('holds the sourced materials, nine methods and twenty stations, without rarity', () => {
    expect(MATERIALS.filter((m) => m.group === 'ore').length).toBe(27);
    expect(MATERIALS.filter((m) => m.group === 'gem').map((m) => m.id).sort()).toEqual(['aphorite', 'beradom', 'dolivine', 'feynmaline', 'glacosite', 'hadanite', 'janalite']);
    expect(MATERIALS.some((m) => 'rarity' in m)).toBe(false);
    expect(REFINING_METHODS.length).toBe(9);
    expect(REFINERIES.length).toBe(20);
    expect(REFINERIES.filter((r) => r.system === 'nyx').length).toBe(3);
    expect(new Set(REFINERIES.map((r) => r.id)).size).toBe(20);
    // every bonus key is a material of the list
    for (const r of REFINERIES) for (const id of Object.keys(r.bonus)) expect(materialById(id), `${r.id}:${id}`).toBeDefined();
    expect(REFINING_METHODS.find((m) => m.id === 'pyrometric')!.speedTier).toBe(3);
    expect(REFINING_METHODS.find((m) => m.id === 'kazen')!.speedTier).toBe(2);
  });
});

describe('the raw structural-salvage inputs (F4, research § 4 and § 6)', () => {
  it('lists the three raw inputs as salvage that refines into Construction Materials, with the Levski bonuses', () => {
    const raw = MATERIALS.filter((m) => m.refinesInto);
    expect(raw.map((m) => m.name)).toEqual(['Construction Material Salvage', 'Construction Material Rubble', 'Construction Material Pebbles']);
    for (const m of raw) {
      expect(m).toMatchObject({ group: 'salvage', kinds: ['salvage'], refinesInto: 'cmat', price: materialById('cmat')!.price });
      expect(isRefinable(m)).toBe(true);
      expect(salePriceId(m.id)).toBe('cmat');
    }
    expect(isRefinable(materialById('rmc')!)).toBe(false);
    const withBonus = REFINERIES.filter((r) => raw.some((m) => r.bonus[m.id])).map((r) => r.id);
    expect(withBonus).toEqual(['nyx-levski']);
    expect(bestRefineryFor('cm-rubble')).toMatchObject({ bonus: 0.09 });
    expect(bestRefineryFor('cm-salvage')).toMatchObject({ bonus: 0.08 });
    expect(bestRefineryFor('cm-pebbles')).toBeNull();
    expect(canRefine('salvage')).toBe(true);
    expect(canRefine('roc')).toBe(false);
  });
});

describe('Codex > Raffinerie & Material', () => {
  it('calculates the refined amount with the rounded formula and its value at the live price with its age', async () => {
    const fx = await mount(fakePrices('ready', { quantanium: { price: 150_000 } }));
    // 32 x 0.85 x 1.02 (HUR-L2) x 1 (Dinyx) = 27.744 -> 28
    expect(el(fx).querySelector('[data-out="refined"]')?.textContent?.replace(/\D/g, '')).toBe('28');
    expect(el(fx).querySelector('[data-out="value"]')?.textContent?.replace(/\D/g, '')).toBe(String(28 * 150_000));
    expect(el(fx).querySelector('[data-out="price-source"]')?.textContent).toContain('vor 2 Std.');
    expect(el(fx).querySelector('[data-out="bonus"]')?.textContent?.trim()).toBe('+2 %');
    expect(el(fx).textContent).not.toMatch(/Gebühr \/ SCU|Min\./);
  });

  it('marks a fallback price as from the list', async () => {
    const fx = await mount();
    const src = el(fx).querySelector('[data-out="price-source"]')!;
    expect(src.querySelector('[data-price="reference"] [data-part="version"]')?.textContent).toBe('Spiel 4.10');
    expect(src.textContent).toContain('Preis aus der Liste');
  });

  it('shows a failed price load as an error with retry, the page stays usable with list prices', async () => {
    const fx = await mount(fakePrices('error'));
    const box = el(fx).querySelector('[data-state="price-error"]')!;
    expect(box.getAttribute('role')).toBe('alert');
    box.querySelector('button')!.click();
    expect(prices.loads).toContain(true);
    expect(el(fx).querySelector('[data-out="refined"]')).not.toBeNull();
  });

  it('links to the order list and to a new order, and leads back to the Codex', async () => {
    const fx = await mount();
    expect(el(fx).querySelector('a[data-link="orders"]')?.getAttribute('href')).toBe('/hq/mining');
    expect(el(fx).querySelector('a[data-link="new"]')?.getAttribute('href')).toBe('/hq/mining/new');
    expect(el(fx).querySelector('nav.crumbs a')?.getAttribute('href')).toBe('/codex');
    expect(el(fx).querySelectorAll('h1').length).toBe(1);
  });

  it('tabs: materials with price source and best bonus, methods as tiers with the contested costs marked, stations by system', async () => {
    const fx = await mount();
    expect(el(fx).querySelectorAll('[data-material]').length).toBe(MATERIALS.length);
    expect(el(fx).querySelector('[data-material="beryl"]')?.textContent).toContain('+8 %');
    expect(el(fx).querySelectorAll('sc-mining-ref-note').length).toBeGreaterThanOrEqual(2);

    tab(fx, 'methods');
    expect(el(fx).querySelectorAll('[data-method]').length).toBe(9);
    expect(el(fx).querySelectorAll('[data-contested]').length).toBe(2);
    expect(el(fx).querySelector('[data-tab="methods"]')!.textContent).not.toMatch(/\d+\s*aUEC/);

    tab(fx, 'refineries');
    expect(el(fx).querySelectorAll('[data-station]').length).toBe(20);
    const levski = el(fx).querySelector('[data-station="nyx-levski"]')!;
    expect(levski.querySelectorAll('.chip.up').length).toBeGreaterThan(10);
    const arcL4 = el(fx).querySelector('[data-station="arc-l4"]')!;
    expect(arcL4.querySelectorAll('.chip.down').length).toBe(10);

    tab(fx, 'sources');
    expect(el(fx).querySelectorAll('[data-source]').length).toBe(9);
    expect(el(fx).textContent).toContain('UEX Corp');
    expect(el(fx).textContent).toContain('CC BY-SA 4.0');
    const ext = [...el(fx).querySelectorAll<HTMLAnchorElement>('a[target="_blank"]')];
    expect(ext.every((a) => a.rel.includes('noopener'))).toBe(true);
  });

  it('names no Regolith anywhere', async () => {
    const fx = await mount();
    for (const t of ['materials', 'methods', 'refineries', 'sources']) {
      tab(fx, t);
      expect(el(fx).textContent).not.toMatch(/regolith/i);
    }
  });

  describe('on a phone (390 x 844)', () => {
    useViewport(390, 844);
    it('nothing runs off the right edge in any tab', async () => {
      const fx = await mount();
      for (const t of ['materials', 'methods', 'refineries', 'sources']) {
        tab(fx, t);
        const host = el(fx);
        const right = host.getBoundingClientRect().right;
        const over = [...host.querySelectorAll<HTMLElement>('*')].filter((n) => !n.closest('.sc-table-scroll, .tabs') && n.getBoundingClientRect().right > right + 1);
        expect(over.map((n) => n.className || n.tagName), t).toEqual([]);
      }
    });
  });
});

describe('every material row links to its material page (r9-d-mining, C-14)', () => {
  it('renders each material name as a real anchor to /codex/materials/<id>', async () => {
    const fx = await mount();
    const rows = [...el(fx).querySelectorAll<HTMLElement>('[data-tab="materials"] tbody tr')];
    expect(rows.length).toBe(MATERIALS.length);
    for (const row of rows) {
      const a = row.querySelector<HTMLAnchorElement>('th a[data-out="material-link"]');
      expect(a).not.toBeNull();
      expect(a!.getAttribute('href')).toBe(`/codex/materials/${row.dataset['material']}`);
    }
  });
});

describe('search finds the two Crew-Auftraege pages', () => {
  it('has places for the reference and the order list', () => {
    expect(SEARCH_PLACES.find((p) => p.id === 'refinery')?.link).toEqual(['/codex', 'refinery']);
    expect(SEARCH_PLACES.find((p) => p.id === 'crewOrders')?.link).toEqual(['/hq', 'mining']);
    expect(SEARCH_PLACES.find((p) => p.id === 'crewOrders')?.keywords).toContain('crew-aufträge');
    expect(SEARCH_PLACES.find((p) => p.id === 'refinery')?.keywords).toContain('raffinerie');
  });
});
