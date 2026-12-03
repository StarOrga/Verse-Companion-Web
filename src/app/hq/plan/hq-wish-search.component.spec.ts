import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexService } from '../../codex/codex.service';
import { SearchWishlistService } from '../../codex/search/search-wishlist.service';
import { HqCraftableService } from '../stock/hq-craftable';
import { HqWishSearchComponent } from './hq-wish-search.component';

const hit = (kind: string, classNameSlug: string, name: string) => ({ kind, classNameSlug, name: null, nameLocalized: name });

describe('HqWishSearchComponent — switch "Nur aus meinem Lager baubar" (r11-oq-craftable-gaps)', () => {
  function fakeCraft(craftable: string[]) {
    return {
      onlyCraftable: signal(false),
      needsPending: signal(0),
      needsError: signal<string | null>(null),
      check: (c: string) => ({ craftable: craftable.includes(c) }),
      ensureNeeds: vi.fn().mockName('ensureNeeds').mockResolvedValue(undefined),
    };
  }

  async function mount(hits: unknown[], craft: ReturnType<typeof fakeCraft>) {
    TestBed.configureTestingModule({
      imports: [HqWishSearchComponent],
      providers: [
        provideTranslateService(),
        { provide: CodexService, useValue: { searchAll: () => Promise.resolve({ hits, totals: {} }) } },
        { provide: SearchWishlistService, useValue: { ensureLoaded: () => undefined, has: () => false } },
        { provide: HqCraftableService, useValue: craft },
      ],
    });
    const f = TestBed.createComponent(HqWishSearchComponent);
    f.detectChanges();
    vi.useFakeTimers();
    try {
      (f.componentInstance as unknown as { onInput(v: string): void }).onInput('gun');
      await vi.advanceTimersByTimeAsync(300);
    } finally {
      vi.useRealTimers();
    }
    await Promise.resolve();
    f.detectChanges();
    return { f, el: f.nativeElement as HTMLElement };
  }

  const names = (el: HTMLElement) => [...el.querySelectorAll('.list .nm')].map((n) => n.firstChild?.textContent?.trim());
  const HITS = [hit('weapon', 'gun_a', 'Gun A'), hit('blueprint', 'BP_GUN_A', 'Gun A Blueprint'), hit('blueprint', 'BP_GUN_B', 'Gun B Blueprint')];

  afterEach(() => TestBed.resetTestingModule());

  it('switch off: every hit is listed', async () => {
    const craft = fakeCraft(['BP_GUN_A']);
    const { el } = await mount(HITS, craft);
    expect(names(el)).toEqual(['Gun A', 'Gun A Blueprint', 'Gun B Blueprint']);
    expect(craft.ensureNeeds).not.toHaveBeenCalled();
  });

  it('switch on: only blueprints the stock covers, and their need is looked up', async () => {
    const craft = fakeCraft(['BP_GUN_A']);
    craft.onlyCraftable.set(true);
    const { el } = await mount(HITS, craft);
    expect(names(el)).toEqual(['Gun A Blueprint']);
    expect(craft.ensureNeeds).toHaveBeenCalledWith(['BP_GUN_A', 'BP_GUN_B']);
  });

  it('switch on with no craftable hit: says so instead of "nothing found"', async () => {
    const craft = fakeCraft([]);
    craft.onlyCraftable.set(true);
    const { el } = await mount(HITS, craft);
    expect(el.querySelector('.list')).toBeNull();
    expect(el.querySelector('#ws-msg')?.textContent).toContain('hq.flow.search.noneCraftable');
  });

  it('switch on while the need is still loading: shows the loading line', async () => {
    const craft = fakeCraft([]);
    craft.onlyCraftable.set(true);
    craft.needsPending.set(1);
    const { el } = await mount(HITS, craft);
    expect(el.querySelector('#ws-msg')?.textContent).toContain('hq.bestand.craftable.loading');
  });
});
