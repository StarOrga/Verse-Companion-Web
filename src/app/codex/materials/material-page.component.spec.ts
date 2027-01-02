import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { BetaService } from '../../core/beta.service';
import de from '../../../../public/i18n/de.json';
import { MaterialPrice, WorkOrderPricesService } from '../../hq/mining/data/work-order-prices.service';
import { REFERENCE_GROUPS, bestRefineryFor, materialById } from '../../hq/mining/data/work-order-reference';
import { LoadState } from '../../hq/mining/data/work-order.types';
import { MaterialBlueprintsService } from './material-blueprints.service';
import { BLUEPRINTS_SHOWN, MaterialPageComponent } from './material-page.component';
import { MaterialBlueprint } from './material-page.util';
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

/** A blueprint lookup whose answers the test hands out one call at a time. */
function fakeBlueprints() {
  const calls: { id: string; resolve: (v: MaterialBlueprint[]) => void; reject: (e: unknown) => void }[] = [];
  return {
    calls,
    blueprintsNeeding: (id: string) => new Promise<MaterialBlueprint[]>((resolve, reject) => calls.push({ id, resolve, reject })),
  };
}

let bps: ReturnType<typeof fakeBlueprints>;
let prices: ReturnType<typeof fakePrices>;

async function mount(materialId: string, p = fakePrices('ready')): Promise<ComponentFixture<MaterialPageComponent>> {
  prices = p;
  bps = fakeBlueprints();
  TestBed.configureTestingModule({
    imports: [MaterialPageComponent],
    providers: [
      providePatchDates(),
      provideRouter([{ path: '**', children: [] }]),
      provideLocationMocks(),
      provideTranslateService({ fallbackLang: 'de' }),
      { provide: WorkOrderPricesService, useValue: p },
      { provide: MaterialBlueprintsService, useValue: bps },
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ materialId })), snapshot: { paramMap: convertToParamMap({ materialId }) } } },
    ],
  });
  const t = TestBed.inject(TranslateService);
  t.setTranslation('de', de);
  t.use('de');
  const fx = TestBed.createComponent(MaterialPageComponent);
  document.body.appendChild(fx.nativeElement);
  fx.detectChanges();
  await settle(fx);
  return fx;
}

async function settle(fx: ComponentFixture<unknown>): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
  await new Promise((r) => setTimeout(r, 0));
  fx.detectChanges();
}

const el = (fx: ComponentFixture<unknown>) => fx.nativeElement as HTMLElement;
const q = (fx: ComponentFixture<unknown>, sel: string) => el(fx).querySelector<HTMLElement>(sel);

afterEach(() => document.querySelectorAll('sc-codex-material, [ng-version]').forEach((n) => n.remove()));

describe('Codex > material page (r9-d-mining)', () => {
  it('shows the value, the best refinery with its bonus and loads the blueprints', async () => {
    const fx = await mount('gold', fakePrices('ready', { gold: { price: 30_000, terminal: 'Area18 TDD' } }));
    expect(q(fx, 'h1')?.textContent).toContain('Gold');
    expect(el(fx).querySelectorAll('h1').length).toBe(1);
    expect(q(fx, '[data-out="value"]')?.textContent?.replace(/\D/g, '')).toBe('30000');
    expect(q(fx, '[data-out="meaning"]')?.textContent).toContain(de.codex.materials.meaningRefined);
    expect(q(fx, '[data-out="price-source"]')?.textContent).toContain('UEX');
    expect(q(fx, '[data-out="terminal"]')?.textContent).toContain('Area18 TDD');
    const best = bestRefineryFor('gold')!;
    expect(q(fx, '[data-out="best"]')?.textContent).toContain(best.refinery.name);
    expect(q(fx, '[data-out="bonus"]')?.textContent).toContain(`+${Math.round(best.bonus * 100)} %`);
    expect(q(fx, '[data-state="bp-loading"]')).not.toBeNull();
    expect(bps.calls.map((c) => c.id)).toEqual(['gold']);
  });

  it('lists the blueprints that need it as real anchors, capped with "show all"', async () => {
    const fx = await mount('aslarite');
    const rows = Array.from({ length: BLUEPRINTS_SHOWN + 2 }, (_, i) => ({ className: `BP_CRAFT_X${String(i).padStart(3, '0')}`, name: `Blueprint ${String(i).padStart(3, '0')}` }));
    bps.calls[0].resolve(rows);
    await settle(fx);
    let links = el(fx).querySelectorAll<HTMLAnchorElement>('a[data-out="blueprint-link"]');
    expect(links.length).toBe(BLUEPRINTS_SHOWN);
    expect(links[0].getAttribute('href')).toBe('/codex/blueprint/BP_CRAFT_X000');
    q(fx, '[data-action="show-all"]')!.click();
    fx.detectChanges();
    links = el(fx).querySelectorAll<HTMLAnchorElement>('a[data-out="blueprint-link"]');
    expect(links.length).toBe(BLUEPRINTS_SHOWN + 2);
    expect(q(fx, '[data-action="show-all"]')).toBeNull();
  });

  it('says in one line when no blueprint needs it', async () => {
    const fx = await mount('hadanite');
    bps.calls[0].resolve([]);
    await settle(fx);
    expect(q(fx, '[data-state="bp-none"]')?.textContent).toContain(de.codex.materials.bpNone);
    // A gem is sold raw: no refinery.
    expect(q(fx, '[data-out="no-refine"]')).not.toBeNull();
    expect(q(fx, '[data-out="meaning"]')?.textContent).toContain(de.codex.materials.meaningRaw);
  });

  it('shows a failed blueprint load as an error with retry, the rest of the page stays', async () => {
    const fx = await mount('gold');
    bps.calls[0].reject(new Error('network'));
    await settle(fx);
    expect(q(fx, '[data-state="bp-error"]')).not.toBeNull();
    expect(q(fx, '[data-out="value"]')).not.toBeNull();
    expect(q(fx, '[data-out="best"]')).not.toBeNull();
    q(fx, '[data-action="retry-blueprints"]')!.click();
    await settle(fx);
    expect(bps.calls.length).toBe(2);
    bps.calls[1].resolve([{ className: 'BP_A', name: 'Alpha' }]);
    await settle(fx);
    expect(q(fx, '[data-state="bp-error"]')).toBeNull();
    expect(el(fx).querySelectorAll('a[data-out="blueprint-link"]').length).toBe(1);
  });

  it('shows a failed price load as an error with retry in the value block, with the list price marked', async () => {
    const fx = await mount('gold', fakePrices('error'));
    const block = q(fx, '[data-block="value"]')!;
    expect(block.querySelector('[data-state="price-error"]')).not.toBeNull();
    expect(block.querySelector('[data-price]')?.getAttribute('data-price')).toBe('reference');
    (block.querySelector('[data-action="retry-prices"]') as HTMLElement).click();
    expect(prices.loads).toContain(true);
  });

  it('raw structural salvage sells as its product and names the product', async () => {
    const fx = await mount('cm-rubble');
    expect(q(fx, '[data-out="meaning"]')?.textContent).toContain('Construction Materials');
    // Levski is the one station with a bonus for the raw rubble (+9 %); the pebbles have none anywhere.
    expect(q(fx, '[data-out="best"]')?.textContent).toContain('Levski');
    expect(q(fx, '[data-out="bonus"]')?.textContent).toContain('+9 %');
    TestBed.resetTestingModule();
    const fx2 = await mount('cm-pebbles');
    expect(q(fx2, '[data-out="no-bonus"]')).not.toBeNull();
  });

  it('an unknown id shows a translated "not found" state with a link back to the reference, no blueprint request', async () => {
    const fx = await mount('unobtainium');
    expect(q(fx, '[data-state="notfound"]')?.textContent).toContain(de.codex.materials.notFoundBody);
    expect(q(fx, 'a[data-out="to-reference"]')?.getAttribute('href')).toBe('/codex/refinery');
    expect(bps.calls.length).toBe(0);
  });

  it('claims no find location: no location, probability or map wording, one line says none is available', async () => {
    const fx = await mount('quantanium');
    bps.calls[0].resolve([]);
    await settle(fx);
    expect(q(fx, '[data-out="no-locations"]')?.textContent?.trim()).toBe(de.codex.materials.noLocations);
    const text = (el(fx).textContent ?? '').replace(de.codex.materials.noLocations, '');
    for (const word of ['Fundort', 'Wahrscheinlich', 'Karte', 'Vorkommen', '%  Chance', 'Spawn']) expect(text).not.toContain(word);
    expect(el(fx).querySelector('sc-starmap, canvas')).toBeNull();
  });

  it('leads back to the refinery reference by default', async () => {
    const fx = await mount('gold');
    const crumbs = [...el(fx).querySelectorAll<HTMLAnchorElement>('sc-page-header a')].map((a) => a.getAttribute('href'));
    expect(crumbs).toContain('/codex/refinery');
  });
});

describe('Codex > material page: best sell place links its shop (r11-oq-material-links, beta shell only)', () => {
  const live = { gold: { price: 30_000, terminal: 'Admin - Pyro Gateway (Nyx)', terminalId: 42 } };
  const withShell = (on: boolean) =>
    TestBed.overrideProvider(BetaService, { useValue: { isEnabled: () => signal(on) } as unknown as BetaService });
  afterEach(() => TestBed.resetTestingModule());

  it('beta shell: the terminal is a real anchor to its shop page', async () => {
    withShell(true);
    const fx = await mount('gold', fakePrices('ready', live));
    const a = q(fx, '[data-out="terminal"] a[data-out="shop-link"]') as HTMLAnchorElement | null;
    expect(a?.getAttribute('href')).toBe('/codex/shops/42');
    expect(a?.textContent?.trim()).toBe('Admin - Pyro Gateway (Nyx)');
    expect(q(fx, '[data-out="terminal"]')?.textContent).toContain(de.codex.materials.bestSellAt);
  });

  it('beta shell without a terminal id: plain text, no dead link', async () => {
    withShell(true);
    const fx = await mount('gold', fakePrices('ready', { gold: { price: 30_000, terminal: 'Area18 TDD', terminalId: null } }));
    expect(q(fx, '[data-out="terminal"] a')).toBeNull();
    expect(q(fx, '[data-out="terminal"]')?.textContent).toContain('Area18 TDD');
  });

  it('classic shell: the best sell place stays plain text', async () => {
    withShell(false);
    const fx = await mount('gold', fakePrices('ready', live));
    expect(q(fx, '[data-out="terminal"] a')).toBeNull();
    expect(q(fx, '[data-out="terminal"]')?.textContent).toContain('Admin - Pyro Gateway (Nyx)');
  });
});
