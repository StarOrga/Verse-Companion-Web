import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BetaService } from '../../core/beta.service';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { WorkOrderPricesService } from '../../hq/mining/data/work-order-prices.service';
import { CodexRecipeCardComponent, RecipeView } from './codex-recipe-card.component';

describe('CodexRecipeCardComponent', () => {
  async function render(recipe: RecipeView): Promise<HTMLElement> {
    await TestBed.configureTestingModule({
      imports: [CodexRecipeCardComponent],
      providers: [provideRouter([]), provideTranslateService({})],
    }).compileComponents();
    const fixture = TestBed.createComponent(CodexRecipeCardComponent);
    fixture.componentRef.setInput('recipe', recipe);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('lists every material with its role, amount and quality floor', async () => {
    const el = await render({
      craftTime: '2 min',
      blueprintSlug: 'BP_CRAFT_AMRS_LaserCannon_S1',
      rows: [
        { key: 1, name: 'Agricium', role: 'Frame', qty: '0.4', minQuality: '500' },
        { key: 2, name: 'Copper', role: null, qty: null, minQuality: null },
      ],
    });

    expect(el.querySelector('h2 .ct')?.textContent).toBe('2 min');
    const items = el.querySelectorAll('.compat-list li');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Agricium');
    expect(items[0].textContent).toContain('Frame');
    expect(items[0].textContent).toContain('0.4 SCU');
    expect(items[0].textContent).toContain('codex.detail.minQuality');
    // A row without role/amount/floor shows just its name — no empty chips.
    expect(items[1].querySelectorAll('.chip').length).toBe(0);
  });

  it('links the blueprint as a real anchor', async () => {
    const el = await render({ craftTime: null, blueprintSlug: 'BP_Foo', rows: [] });
    const a = el.querySelector('a.compat-link') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/codex/blueprint/BP_Foo');
  });

  it('says "no ingredients" and drops the craft-time badge when the blueprint names neither', async () => {
    const el = await render({ craftTime: null, blueprintSlug: 'BP_Foo', rows: [] });
    expect(el.querySelector('.compat-list')).toBeNull();
    expect(el.querySelector('.muted')?.textContent).toContain('codex.detail.noIngredients');
    expect(el.querySelector('h2 .ct')).toBeNull();
  });
});

describe('CodexRecipeCardComponent — material links (r11-oq-material-links, beta shell only)', () => {
  async function render(on: boolean): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [CodexRecipeCardComponent],
      providers: [provideRouter([]), provideTranslateService({}), { provide: BetaService, useValue: { isEnabled: () => signal(on) } }],
    });
    const fixture = TestBed.createComponent(CodexRecipeCardComponent);
    fixture.componentRef.setInput('recipe', {
      craftTime: null,
      blueprintSlug: 'BP_Foo',
      rows: [
        { key: 1, name: 'Gold', role: null, qty: '1', minQuality: null },
        { key: 2, name: 'Fancy Widget', role: null, qty: null, minQuality: null },
        { key: 3, name: 'Druckeis', role: null, qty: null, minQuality: null, className: 'Pressurized_Ice' },
      ],
    } satisfies RecipeView);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('beta shell: a reference material links to its material page, anything else stays plain', async () => {
    const el = await render(true);
    const items = el.querySelectorAll('.compat-list li');
    expect(items[0].querySelector('a[data-out="material-link"]')?.getAttribute('href')).toBe('/codex/materials/gold');
    expect(items[1].querySelector('a[data-out="material-link"]')).toBeNull();
    // The class name wins over a localized display name.
    expect(items[2].querySelector('a[data-out="material-link"]')?.getAttribute('href')).toBe('/codex/materials/ice');
  });

  it('classic shell: no material link', async () => {
    const el = await render(false);
    expect(el.querySelector('a[data-out="material-link"]')).toBeNull();
  });
});

describe('CodexRecipeCardComponent — dismantle block (#1223)', () => {
  const prices = {
    load: () => Promise.resolve(),
    priceOf: (id: string) => ({ materialId: id, price: id === 'iron' ? 1000 : 0, source: 'live' as const, updatedAt: null, terminal: null }),
  };

  async function render(dismantle: RecipeView['dismantle']): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [CodexRecipeCardComponent],
      providers: [provideRouter([]), provideTranslateService({}), { provide: WorkOrderPricesService, useValue: prices }],
    });
    const fixture = TestBed.createComponent(CodexRecipeCardComponent);
    fixture.componentRef.setInput('recipe', { craftTime: null, blueprintSlug: 'BP_Foo', rows: [], dismantle } satisfies RecipeView);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('counts an item in pieces and a resource in SCU', async () => {
    await render({ state: 'no', time: null, empty: false, lines: [] });
    const fixture = TestBed.createComponent(CodexRecipeCardComponent);
    const base = { role: null, minQuality: null };
    fixture.componentRef.setInput('recipe', {
      craftTime: null, blueprintSlug: 'BP_Foo',
      rows: [{ key: 0, name: 'Agricium', qty: '1.16', ...base }, { key: 1, name: 'Hadanite', qty: '23', unit: 'count', ...base }],
    } satisfies RecipeView);
    fixture.detectChanges();
    const chips = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.compat-meta .chip')].map((c) => c.textContent);
    expect(chips).toEqual(['1.16 SCU', '×23']);
  });

  it('lists the yield with its amount and an estimated value', async () => {
    const el = await render({
      state: 'yes', time: '15 s', empty: false,
      lines: [
        { material: 'Iron', name: 'Iron', amount: 0.5, materialId: 'iron' },
        { material: 'Fancy_Widget', name: 'Fancy Widget', amount: 1, materialId: null },
      ],
    });
    const block = el.querySelector('[data-block="dismantle"]')!;
    expect(block.querySelector('h3 .ct')?.textContent).toBe('15 s');
    const items = block.querySelectorAll('li');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toMatch(/0[.,]5 SCU/);
    expect(items[0].textContent).toContain('500 aUEC');
    expect(items[1].textContent).not.toContain('aUEC');
    const total = block.querySelector('[data-out="dismantle-value"]')!.textContent!;
    expect(total).toContain('codex.detail.dismantle.valuePartial');
    expect(total).toContain('500 aUEC');
  });

  it('says so when the item cannot be dismantled', async () => {
    const el = await render({ state: 'no', time: null, empty: false, lines: [] });
    expect(el.querySelector('[data-out="dismantle-state"]')?.textContent).toContain('codex.detail.dismantle.no');
    expect(el.querySelector('[data-out="dismantle-value"]')).toBeNull();
  });

  it('tells an all-blacklisted yield apart from an unknown one', async () => {
    let el = await render({ state: 'yes', time: null, empty: true, lines: [] });
    expect(el.querySelector('[data-out="dismantle-state"]')?.textContent).toContain('codex.detail.dismantle.nothing');
    TestBed.resetTestingModule();
    el = await render({ state: 'yes', time: null, empty: false, lines: [] });
    expect(el.querySelector('[data-out="dismantle-state"]')?.textContent).toContain('codex.detail.dismantle.yesUnknown');
  });

  it('draws no dismantle block without dismantle data', async () => {
    const el = await render(null);
    expect(el.querySelector('[data-block="dismantle"]')).toBeNull();
  });
});
