import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexService } from '../../codex/codex.service';
import { signal } from '@angular/core';
import { AnalyticsService } from '../../core/analytics.service';
import { HqBlueprintPickerComponent, PickedBlueprint } from './hq-blueprint-picker.component';
import { HqCraftableService } from './hq-craftable';

const hit = (kind: string, classNameSlug: string, name: string) => ({ kind, classNameSlug, name: null, nameLocalized: name });

describe('HqBlueprintPickerComponent (Blaupause aus dem Katalog)', () => {
  let craft: ReturnType<typeof fakeCraft>;
  function fakeCraft() {
    return {
      onlyCraftable: signal(false),
      state: signal<'idle' | 'loading' | 'ready' | 'error'>('idle'),
      error: signal<string | null>(null),
      stockEmpty: signal(false),
      craftable: signal<readonly PickedBlueprint[]>([]),
      loadFromStock: vi.fn().mockName('loadFromStock').mockResolvedValue(undefined),
    };
  }
  beforeEach(() => (craft = fakeCraft()));

  function mount(hits: unknown[], owned: string[] = [], fail = false) {
    const searchAll = vi.fn().mockName('searchAll').mockImplementation(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve({ hits, totals: {} })));
    TestBed.configureTestingModule({
      imports: [HqBlueprintPickerComponent],
      providers: [provideTranslateService(), { provide: CodexService, useValue: { searchAll } }, { provide: HqCraftableService, useValue: craft }, { provide: AnalyticsService, useValue: { track: vi.fn() } }],
    });
    const f = TestBed.createComponent(HqBlueprintPickerComponent);
    f.componentRef.setInput('owned', new Set(owned));
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement, searchAll };
  }

  async function type(f: ReturnType<typeof mount>['f'], text: string): Promise<void> {
    vi.useFakeTimers();
    try {
      f.componentInstance.onInput(text);
      vi.advanceTimersByTime(250);
    } finally {
      vi.useRealTimers();
    }
    await f.whenStable();
    f.detectChanges();
  }

  it('offers only blueprints from the Codex, with their class name', async () => {
    const { f, el } = mount([hit('item', 'arrow_gun', 'Arrowhead Gun'), hit('blueprint', 'BP_Arrowhead', 'Arrowhead'), hit('blueprint', 'bp_arrowhead', 'Arrowhead')]);
    const got: PickedBlueprint[] = [];
    f.componentInstance.picked.subscribe((b) => got.push(b));
    await type(f, 'arrow');
    expect(f.componentInstance.hits().map((h) => h.className)).toEqual(['BP_Arrowhead']);
    (el.querySelector('.list li button') as HTMLButtonElement).click();
    expect(got).toEqual([{ className: 'BP_Arrowhead', name: 'Arrowhead' }]);
  });

  it('shows a blueprint already in the Sammlung without an add button', async () => {
    const { f, el } = mount([hit('blueprint', 'BP_Arrowhead', 'Arrowhead')], ['bp_arrowhead']);
    await type(f, 'arrow');
    expect(el.querySelector('.list li button')).toBeNull();
    expect(el.querySelector('.have')?.textContent).toContain('hq.bestand.bpPick.owned');
  });

  it('does not search for a single letter, and a failed search is a translated error', async () => {
    const one = mount([]);
    await type(one.f, 'a');
    expect(one.searchAll).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    const bad = mount([], [], true);
    await type(bad.f, 'arrow');
    expect(bad.el.querySelector('.err')?.textContent?.trim()).toMatch(/^errors\./);
  });

  describe('switch "Nur aus meinem Lager baubar"', () => {
    const names = (el: HTMLElement) => [...el.querySelectorAll('.list .nm')].map((n) => n.textContent?.trim());

    it('is off by default: the name search answers as before', async () => {
      const { f, el } = mount([hit('blueprint', 'BP_A', 'Alpha'), hit('blueprint', 'BP_B', 'Bravo')]);
      expect(el.querySelector('[role="switch"]')?.getAttribute('aria-checked')).toBe('false');
      await type(f, 'al');
      expect(names(el)).toEqual(['Alpha', 'Bravo']);
      expect(craft.loadFromStock).not.toHaveBeenCalled();
    });

    it('on: lists only the craftable blueprints, narrowed by the name, without a Codex search', async () => {
      craft.craftable.set([{ className: 'BP_A', name: 'Alpha' }, { className: 'BP_C', name: 'Charlie' }]);
      const { f, el, searchAll } = mount([hit('blueprint', 'BP_B', 'Bravo')]);
      (el.querySelector('[role="switch"]') as HTMLButtonElement).click();
      f.detectChanges();
      expect(craft.onlyCraftable()).toBe(true);
      expect(craft.loadFromStock).toHaveBeenCalled();
      craft.state.set('ready');
      f.detectChanges();
      expect(names(el)).toEqual(['Alpha', 'Charlie']);
      expect(el.querySelector('.list')?.getAttribute('aria-label')).toBe('hq.bestand.craftable.results');
      await type(f, 'char');
      expect(names(el)).toEqual(['Charlie']);
      expect(searchAll).not.toHaveBeenCalled();
    });

    it('on with nothing craftable: says why instead of a blank list', () => {
      craft.onlyCraftable.set(true);
      craft.state.set('ready');
      const { el } = mount([]);
      expect(el.querySelector('.list')).toBeNull();
      expect(el.querySelector('#bp-pick-msg')?.textContent?.trim()).toBe('hq.bestand.craftable.none');
    });

    it('on with an empty stock, while loading and after a failure', () => {
      craft.onlyCraftable.set(true);
      craft.state.set('loading');
      const { f, el } = mount([]);
      expect(el.querySelector('#bp-pick-msg')?.textContent?.trim()).toBe('hq.bestand.craftable.loading');
      craft.state.set('ready');
      craft.stockEmpty.set(true);
      f.detectChanges();
      expect(el.querySelector('#bp-pick-msg')?.textContent?.trim()).toBe('hq.bestand.craftable.emptyStock');
      craft.state.set('error');
      craft.error.set('errors.network');
      f.detectChanges();
      expect(el.querySelector('.err')?.textContent?.trim()).toBe('errors.network');
      craft.loadFromStock.mockClear();
      (el.querySelector('#bp-pick-msg button') as HTMLButtonElement).click();
      expect(craft.loadFromStock).toHaveBeenCalledTimes(1);
    });
  });
});
