import type { Mock } from 'vitest';
import { CodexBuildDiffService } from './codex-build-diff.service';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { provideNoShipBlueprints } from './ship-blueprint/ship-blueprint.testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexBrowseComponent } from './codex-browse.component';
import { ArmorRatingRow, CodexListRow, CodexService } from './codex.service';
import type { ItemRankRecord } from './codex-item-rank';
import { Location } from '@angular/common';
import { HangarService } from '../hangar/hangar.service';
import { AuthService } from '../auth/auth.service';
import { RoleService } from '../auth/role.service';
import { BetaService } from '../core/beta.service';
import { UpcomingShipsService } from './upcoming-ships.service';
import { useViewport } from '../testing/viewport';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { BuyOption, UexShopService } from './uex-shop.service';
import { WeaponFacetRow } from './codex-weapon-taxonomy';
import { HoloSilhouette } from './holo-silhouette';
import {
  ARMOR_SLOT_IDS,
  armorAttachTypeOf,
  fpsToBrowseParams,
  inferWeaponSuperGroup,
} from './codex-browse-params';

function row(className: string, patch: Partial<CodexListRow> = {}): CodexListRow {
  return {
    classNameSlug: className,
    nameLocalized: className,
    manufacturerCode: null,
    size: null,
    grade: null,
    role: null,
    crewSize: null,
    weaponClass: null,
    componentKind: null,
    subType: null,
    attachType: null,
    speed: null,
    isVariant: false,
    payload: {},
    ...patch,
  } as CodexListRow;
}

function silhouette(className: string): HoloSilhouette {
  return {
    schema: 1,
    kind: 'weapon',
    classNameSlug: className,
    build: { channel: 'LIVE', patchVersion: '4.3', buildNumber: '1' },
    generatedAt: null,
    toolVersion: null,
    source: null,
    viewBox: '0 0 10 10',
    path: 'M0 0L10 0L10 10Z',
    bbox: { x: 0, y: 0, w: 10, h: 10 },
    scaleMPerUnit: null,
    anchors: [],
    unresolved: [],
  } as unknown as HoloSilhouette;
}

describe('fpsToBrowseParams (old /codex/fps links)', () => {
  it('opens on-foot weapons for a bare link', () => {
    expect(fpsToBrowseParams({})).toEqual({ kind: 'weapon', wg: 'fps' });
  });

  it('translates cat=armor and the old slot token', () => {
    expect(fpsToBrowseParams({ cat: 'armor', slot: 'Helmet', q: 'pembroke' })).toEqual({
      kind: 'armor',
      slot: 'helmet',
      q: 'pembroke',
    });
  });

  it('maps the old weapon facet to its sub group and keeps the rest', () => {
    expect(fpsToBrowseParams({ cat: 'weapon', slot: 'Medium', mfr: 'BEHR', size: '2', v: '1' })).toEqual({
      kind: 'weapon',
      wg: 'fps',
      wsg: 'primary',
      mfr: 'BEHR',
      size: '2',
      v: '1',
    });
  });

  it('keeps the value ranges of the category of the link (r9-d-filters)', () => {
    expect(fpsToBrowseParams({ cat: 'weapon', dmgMin: '30', massMax: '6' })).toEqual({ kind: 'weapon', wg: 'fps', dmgMin: '30' });
    expect(fpsToBrowseParams({ cat: 'armor', massMax: '6', tminMin: '-40', dmgMin: '30' })).toEqual({ kind: 'armor', massMax: '6', tminMin: '-40' });
  });

  it('drops an unknown slot instead of filtering to zero rows', () => {
    expect(fpsToBrowseParams({ cat: 'armor', slot: 'Foo' })).toEqual({ kind: 'armor' });
  });
});

describe('browse params helpers', () => {
  it('infers the super group of a lone sub group, never for an ambiguous one', () => {
    expect(inferWeaponSuperGroup('utility')).toBe('ship');
    expect(inferWeaponSuperGroup('sidearm')).toBe('fps');
    expect(inferWeaponSuperGroup('other')).toBeNull();
    expect(inferWeaponSuperGroup('nope')).toBeNull();
  });

  it('knows the attach type of every armour slot', () => {
    expect(ARMOR_SLOT_IDS).toContain('helmet');
    expect(armorAttachTypeOf('helmet')).toBe('Char_Armor_Helmet');
    expect(armorAttachTypeOf('backpack')).toBe('Char_Armor_Backpack');
    expect(armorAttachTypeOf('cape')).toBeNull();
  });
});

describe('CodexBrowseComponent', () => {
  async function setup(
    opts: {
      rows?: CodexListRow[];
      query?: Record<string, string>;
      weaponFacets?: WeaponFacetRow[];
      silhouettes?: Map<string, HoloSilhouette>;
      armorCounts?: Map<string, number>;
      crossCounts?: Map<string, number>;
      /** UEX offers per row (package D). */
      offers?: BuyOption[];
      /** UEX does not answer. */
      offersDown?: boolean;
      /** The build diff behind `?fresh=1`. */
      diff?: { added: string[]; changed: string[]; dropped?: string[] };
      /** Beta shell flag; undefined = the real BetaService (shell off). */
      shell?: boolean;
      /** The value-range data (r9-d-filters): on-foot catalogs, weapon cohort, armour ratings. */
      fpsCatalog?: { weapon: CodexListRow[]; armor: CodexListRow[] };
      cohort?: ItemRankRecord[];
      ratings?: ArmorRatingRow[];
    } = {},
  ): Promise<{
    fixture: ComponentFixture<CodexBrowseComponent>;
    cmp: CodexBrowseComponent;
    listByKind: Mock;
    silhouettes: Mock;
    uex: { shipOffers: Mock; whereToBuyEntity: Mock };
  }> {
    const uex = {
      shipOffers: vi.fn().mockName('shipOffers').mockResolvedValue(opts.offers ?? []),
      whereToBuyEntity: vi.fn().mockName('whereToBuyEntity').mockResolvedValue(opts.offers ?? []),
    };
    if (opts.offersDown) for (const read of Object.values(uex)) read.mockRejectedValue(new Error('uex down'));
    const listByKind = vi.fn().mockName('listByKind').mockResolvedValue({ rows: opts.rows ?? [], count: (opts.rows ?? []).length });
    const silhouettes = vi.fn().mockName('silhouettes').mockResolvedValue(opts.silhouettes ?? new Map());
    const codex: Partial<CodexService> = {
      build: signal({ id: 'b1', patchVersion: '4.3.2', entityCounts: { ships: 10, weapons: 20, components: 5, items: 30 } }) as never,
      stale: signal(false) as never,
      latestLivePatch: signal(null) as never,
      buildLoading: signal(false) as never,
      buildRefresh: signal(0) as never,
      liveMovedNotice: signal<string | null>(null) as never,
      buildError: signal(null) as never,
      compareKeys: signal<string[]>([]).asReadonly(),
      compareCount: signal(0) as never,
      compareRejectedKind: signal(null) as never,
      viewingPastPatch: signal(false) as never,
      loadCurrentBuild: vi.fn().mockName('loadCurrentBuild').mockResolvedValue(null),
      listByKind,
      silhouettes,
      countItemsByAttachType: vi.fn().mockName('countItemsByAttachType').mockResolvedValue(opts.armorCounts ?? new Map()),
      blueprintCategories: vi.fn().mockName('blueprintCategories').mockResolvedValue([]),
      isPinned: () => false,
      previewUrl: () => null,
      weaponFacets: vi.fn().mockName('weaponFacets').mockResolvedValue(opts.weaponFacets ?? []),
      countSearchMatches: vi.fn().mockName('countSearchMatches').mockResolvedValue(opts.crossCounts ?? new Map()),
      facetValues: vi.fn().mockName('facetValues').mockImplementation(async (kind: string) =>
        kind === 'ship' ? { manufacturers: [{ code: 'AEGS', name: { de: 'Aegis Dynamics', en: 'Aegis Dynamics', key: '' } }], sizes: [], grades: [], componentKinds: [] } : null),
      countByKind: vi.fn().mockName('countByKind').mockImplementation(async (kind: string, f: { attachTypeIn?: string[]; attachTypeNotIn?: string[]; classNameMatch?: string; classNameNotMatch?: string; componentKind?: string }) => {
        if (kind === 'ammunition') return f.classNameMatch ? 70 : 170;
        if (kind === 'component') return f.componentKind === 'Shield' ? 67 : 0;
        if (f.attachTypeNotIn) return 9000;
        if (f.attachTypeIn?.includes('Missile')) return 66;
        if (f.attachTypeIn?.includes('Food')) return f.attachTypeIn.length > 3 ? 5000 : 280;
        return 0;
      }),
      suggestNames: vi.fn().mockName('suggestNames').mockResolvedValue([]),
      listFpsCatalog: vi.fn().mockName('listFpsCatalog').mockImplementation(async (c: 'weapon' | 'armor') => opts.fpsCatalog?.[c] ?? []),
      getItemRankCohort: vi.fn().mockName('getItemRankCohort').mockResolvedValue(opts.cohort ?? []),
      armorRating: vi.fn().mockName('armorRating').mockImplementation(async (names: readonly string[]) => ({
        rows: (opts.ratings ?? []).filter((r) => names.includes(r.className)),
      })),
    };
    const hangar: Partial<HangarService> = {
      roleLoadouts: signal([]),
      listAllConfigs: async () => [],
      ships: signal([]) as never,
      loadAll: vi.fn().mockName('loadAll').mockResolvedValue(undefined),
    };
    await TestBed.configureTestingModule({
      imports: [CodexBrowseComponent],
      providers: [
        { provide: ItemPathService, useValue: fakeItemPath() },
        provideNoShipBlueprints(),
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: CodexService, useValue: codex },
        { provide: HangarService, useValue: hangar },
        { provide: AuthService, useValue: { user: signal(null) } as unknown as Partial<AuthService> },
        ...(opts.query
          ? [{ provide: ActivatedRoute, useValue: { snapshot: { data: {}, queryParamMap: convertToParamMap(opts.query) } } }]
          : []),
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        { provide: UexShopService, useValue: uex },
        ...(opts.diff
          ? [{ provide: CodexBuildDiffService, useValue: { patchFresh: async () => opts.diff!, patchNew: async () => ({ added: opts.diff!.added.filter((cn) => !opts.diff!.dropped?.includes(cn)), editions: [], dropped: opts.diff!.dropped ?? [] }), addedClassNamesMemo: async () => opts.diff!.added } }]
          : []),
        ...(opts.shell === undefined
          ? []
          : [{ provide: BetaService, useValue: { state: signal({ verse: true, codex: true, shell: opts.shell }), isEnabled: () => () => opts.shell } }]),
        {
          provide: UpcomingShipsService,
          useValue: {
            feed: signal(null),
            loading: signal(false),
            error: signal(null),
            concept: signal([]),
            flightReadyMissing: signal([]),
            query: signal(''),
            ensureLoaded: vi.fn().mockName('ensureLoaded').mockResolvedValue(undefined),
            refresh: vi.fn().mockName('refresh').mockResolvedValue(undefined),
            isWished: () => false,
            artFor: () => [] as string[],
            searchLoadedShips: () => [],
          },
        },
      ],
    }).compileComponents();
    // The list reads the address bar (its own rewrites never reach the route's snapshot).
    if (opts.query) TestBed.inject(Location).replaceState('/?' + new URLSearchParams(opts.query));
    const fixture = TestBed.createComponent(CodexBrowseComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, cmp: fixture.componentInstance, listByKind, silhouettes, uex };
  }

  it('[fit] (#481): one page in its host, the list and the tree scroll inside, the list head stays', async () => {
    const { fixture } = await setup();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.classList.contains('fit')).toBe(false);
    fixture.componentRef.setInput('fit', true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(host.classList.contains('fit')).toBe(true);
    const list = host.querySelector<HTMLElement>('.list');
    const side = host.querySelector<HTMLElement>('.side');
    expect(list && getComputedStyle(list).overflowY).toBe('auto');
    expect(side && getComputedStyle(side).position).toBe('static');
    const head = host.querySelector<HTMLElement>('.list-head');
    expect(head && getComputedStyle(head).position).toBe('sticky');
  });

  it('?fresh=1 lists only what is new or updated in the last patch, and the switch lifts it', async () => {
    const { fixture, cmp, listByKind } = await setup({ query: { kind: 'component', fresh: '1' }, diff: { added: ['A', 'B'], changed: ['B', 'C'] } });
    await fixture.whenStable();
    expect(cmp.patchFresh()).toBe(true);
    expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toEqual(['A', 'B', 'C']);
    cmp.setPatchFresh(false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toBeUndefined();
  });

  it('?fresh=new lists only the really new entries, and no patch filter lists a re-filed record (#569)', async () => {
    const { fixture, cmp, listByKind } = await setup({ query: { kind: 'ship', fresh: 'new' }, diff: { added: ['NEW', 'REFILED'], changed: ['OLD'], dropped: ['REFILED'] } });
    await fixture.whenStable();
    expect(cmp.patchNew()).toBe(true);
    expect(cmp.patchFresh()).toBe(false);
    expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toEqual(['NEW']);
    cmp.setPatchFresh(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(cmp.patchNew()).toBe(false);
    expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toEqual(['NEW', 'OLD']);
  });

  describe('beside the area tree on a tablet', () => {
    useViewport(768, 1024);

    it('leaves the names room: the row actions fold behind their toggle', async () => {
      const { fixture } = await setup({ rows: [row('ANVL_F7C_Hornet_Mk2', { nameLocalized: 'Anvil F7C Hornet Mk II', size: 2 })] });
      const el = fixture.nativeElement as HTMLElement;
      // The page frame of a 768px touch screen (styles.scss).
      el.setAttribute('style', 'display: block; width: 702px; --sc-tap-min: 48px');
      fixture.detectChanges();
      expect(getComputedStyle(el.querySelector('.rows .acts-toggle')!).display).not.toBe('none');
      expect(getComputedStyle(el.querySelector('.rows .acts .pin')!).display).toBe('none');
      expect(el.querySelector('.rows .row .main')!.getBoundingClientRect().width).toBeGreaterThan(200);
    });
  });

  describe('a navigation to the list already on screen', () => {
    async function open(url: string) {
      const s = await setup({ rows: [row('X')] });
      const router = TestBed.inject(Router);
      const location = TestBed.inject(Location);
      router.initialNavigation();
      const settle = async () => {
        for (let i = 0; i < 3; i++) {
          await new Promise((r) => setTimeout(r));
          s.fixture.detectChanges();
          await s.fixture.whenStable();
        }
      };
      const go = async (to: string) => {
        await router.navigateByUrl(to);
        await settle();
      };
      await go(url);
      return { ...s, router, location, settle, go };
    }

    it('a link applies its category, search and facets and turns off what it does not name', async () => {
      const { cmp, listByKind, location, settle, go } = await open('/?kind=ship&mfr=AEGS&role=combat&v=1');
      expect(cmp.manufacturer()).toBe('AEGS');
      await go('/?kind=component&ck=Shield&q=fr-66');
      expect(cmp.category()).toBe('component');
      expect(cmp.searchInput()).toBe('fr-66');
      expect([cmp.manufacturer(), cmp.shipRole(), cmp.includeVariants()]).toEqual(['', '', false]);
      expect(listByKind.mock.lastCall![0]).toBe('component');
      expect(listByKind.mock.lastCall![1]).toEqual(expect.objectContaining({ search: 'fr-66', componentKind: 'Shield', manufacturer: undefined }));
      expect(location.path()).toBe('/?kind=component&ck=Shield&q=fr-66');
      // Its own URL writes are no arrivals: nothing loads again.
      const loads = listByKind.mock.calls.length;
      await settle();
      expect(listByKind.mock.calls.length).toBe(loads);
      // The router still holds this very URL after an in-place switch: the link works all the same.
      cmp.setCategory('ship');
      await settle();
      await go('/?kind=component&ck=Shield&q=fr-66');
      expect(cmp.category()).toBe('component');
    });

    it('Back restores the committed search the list pushed over', async () => {
      const { cmp, location, settle } = await open('/?kind=ship&q=gladius');
      cmp.onSearchInput('arrow');
      await new Promise((r) => setTimeout(r, 300)); // the typing pause
      await settle();
      expect(location.path()).toContain('q=arrow');
      location.back();
      await settle();
      expect(location.path()).toContain('q=gladius');
      expect(cmp.searchInput()).toBe('gladius');
    });

    it('Enter within the typing pause keeps the committed search as its own history entry', async () => {
      const { cmp, location, settle } = await open('/?kind=ship&q=gladius');
      cmp.onSearchInput('arrow');
      cmp.commitSearch();
      await settle();
      expect(location.path()).toContain('q=arrow');
      location.back();
      await settle();
      expect(location.path()).toContain('q=gladius');
      expect(cmp.searchInput()).toBe('gladius');
    });

    it('tells the bar which list is in view', async () => {
      const { cmp, fixture, settle } = await open('/?kind=armor');
      const chrome = TestBed.inject(ShellChromeService);
      expect(chrome.codexKind()).toBe('item');
      cmp.setCategory('weapon');
      await settle();
      expect(chrome.codexKind()).toBe('weapon');
      fixture.componentRef.setInput('inView', false);
      await settle();
      expect(chrome.codexKind()).toBeNull();
    });

    it('a parameter merged into the query (the cart) leaves the list alone and its URL complete', async () => {
      const { cmp, location, settle, router } = await open('/?kind=ship');
      cmp.setManufacturer('AEGS');
      await settle();
      await router.navigate([], { queryParams: { cart: '1' }, queryParamsHandling: 'merge' });
      await settle();
      expect(cmp.manufacturer()).toBe('AEGS');
      expect(location.path()).toContain('mfr=AEGS');
      expect(location.path()).toContain('cart=1');
    });
  });

  it('"New" asks for the added entries by name, so one beyond the first page is on top; it stays on after a kind switch', async () => {
    const { fixture, cmp, listByKind } = await setup({ query: { kind: 'ship', sort: 'new' }, diff: { added: ['z_new'], changed: [] } });
    const old = Array.from({ length: 60 }, (_, i) => row(`a_${String(i).padStart(2, '0')}`));
    listByKind.mockImplementation(async (_kind: string, f: { classNameIn?: string[] }) =>
      f.classNameIn ? { rows: [row('z_new')], count: 1 } : { rows: old, count: 61 },
    );
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    for (const kind of ['component', 'ship'] as const) {
      cmp.setCategory(kind);
      await settle();
      expect(cmp.sortNew(), kind).toBe(true);
      expect(cmp.rows()[0].classNameSlug, kind).toBe('z_new');
      expect(cmp.rows().length, kind).toBe(61);
    }
    expect(TestBed.inject(Location).path()).toContain('sort=new');
    // A kind without a build diff has no such sort.
    cmp.setCategory('blueprint');
    await settle();
    expect(cmp.sortNew()).toBe(false);
    expect(TestBed.inject(Location).path()).not.toContain('sort=');
  });

  describe('value ranges (r9-d-filters)', () => {
    const gun = (cls: string) => row(cls, { weaponClass: 'FPS' });
    const cohort = (cls: string, alpha: number): ItemRankRecord => ({ className: cls, name: cls, size: 1, kind: 'weapon', subType: 'Medium', metrics: { alpha } });
    const rating = (cls: string, mass: number | null): ArmorRatingRow => ({
      className: cls, slot: 'core', itemType: null,
      values: { damageReduction: null, tempMin: null, tempMax: null, radCapacity: null, radRate: null, gForce: null, mass, carryMicroScu: null },
      pct: {} as ArmorRatingRow['pct'],
    } as ArmorRatingRow);
    const data = {
      fpsCatalog: {
        weapon: [gun('a_rifle'), gun('b_pistol'), gun('c_unknown')],
        armor: [row('heavy_core', { attachType: 'Char_Armor_Torso' }), row('light_core', { attachType: 'Char_Armor_Torso' })],
      },
      // A ship gun in the cohort never reaches the FPS list's class names.
      cohort: [cohort('a_rifle', 40), cohort('b_pistol', 20), cohort('ship_gun', 900)],
      ratings: [rating('heavy_core', 18), rating('light_core', 6)],
    };
    const settle = async (fixture: ComponentFixture<CodexBrowseComponent>) => {
      for (let i = 0; i < 3; i++) {
        fixture.detectChanges();
        await fixture.whenStable();
      }
      fixture.detectChanges();
    };
    const rangeKeys = (fixture: ComponentFixture<CodexBrowseComponent>) =>
      Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.filterbar .facet.range')).map((n) => n.getAttribute('data-range'));
    const pause = () => new Promise((r) => setTimeout(r, 320));

    it('offers the weapon ranges on FPS weapons, next to the select facets', async () => {
      const { fixture } = await setup({ query: { kind: 'weapon', wg: 'fps' }, ...data });
      await settle(fixture);
      expect(rangeKeys(fixture)).toEqual(['dmg']);
    });

    it('offers the armour ranges the data has on armour', async () => {
      const { fixture } = await setup({ query: { kind: 'armor' }, ...data });
      await settle(fixture);
      expect(rangeKeys(fixture)).toEqual(['mass']);
    });

    it('offers no range on ship weapons and none on ships, and loads no range data there', async () => {
      const ship = await setup({ query: { kind: 'ship' }, ...data });
      await settle(ship.fixture);
      expect((ship.fixture.nativeElement as HTMLElement).querySelector('sc-fps-range-fields')).toBeNull();
      expect(ship.cmp.rangeDefs()).toEqual([]);
      expect(vi.mocked(ship.listByKind).mock.lastCall![1].classNameIn).toBeUndefined();
      expect(vi.mocked(TestBed.inject(CodexService).listFpsCatalog)).not.toHaveBeenCalled();
      TestBed.resetTestingModule();
      const shipGuns = await setup({ query: { kind: 'weapon', wg: 'ship' }, ...data });
      await settle(shipGuns.fixture);
      expect(rangeKeys(shipGuns.fixture)).toEqual([]);
    });

    it('a linked range narrows the server query through classNameIn and fills the field', async () => {
      const { fixture, cmp, listByKind } = await setup({ query: { kind: 'weapon', wg: 'fps', dmgMin: '30' }, ...data });
      await settle(fixture);
      expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toEqual(['a_rifle']);
      expect(vi.mocked(listByKind).mock.lastCall![1].weaponClass).toBe('FPS');
      const min = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('.filterbar [data-range="dmg"] input[data-bound="min"]')!;
      expect(min.value).toBe('30');
      expect(cmp.activeFilterCount()).toBe(1);
    });

    it('a linked inverted range keeps its values in the warning frame and filters nothing, like a typed one', async () => {
      const { fixture, cmp, listByKind } = await setup({ query: { kind: 'weapon', wg: 'fps', dmgMin: '60', dmgMax: '10' }, ...data });
      await settle(fixture);
      expect(cmp.rangeTexts()).toEqual({ 'dmg.min': '60', 'dmg.max': '10' });
      const pair = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.filterbar [data-range="dmg"] .range-fields')!;
      expect(pair.classList.contains('bad')).toBe(true);
      expect(pair.querySelector<HTMLInputElement>('input[data-bound="min"]')!.value).toBe('60');
      expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toBeUndefined();
      expect(cmp.activeFilterCount()).toBe(0);
    });

    it('a typed range re-queries after a pause and reaches the URL', async () => {
      const { fixture, cmp, listByKind } = await setup({ query: { kind: 'armor' }, ...data });
      await settle(fixture);
      expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toBeUndefined();
      cmp.setRangeText({ key: 'mass', bound: 'max', text: '10' });
      await pause();
      await settle(fixture);
      expect(vi.mocked(listByKind).mock.lastCall![0]).toBe('item');
      expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toEqual(['light_core']);
      expect(TestBed.inject(Location).path()).toContain('massMax=10');
      expect(cmp.barTokens().map((t) => [t.id, t.value])).toContainEqual(['range-mass', '≤ 10 kg']);
    });

    it('phone sheet: a range typed there survives the close in the URL (r11-oq-phone-filters)', async () => {
      const { fixture, cmp } = await setup({ query: { kind: 'armor' }, shell: false, ...data });
      await settle(fixture);
      let landed!: () => void;
      (cmp as unknown as { historySettled: () => Promise<void> }).historySettled = () => new Promise<void>((r) => (landed = r));
      const el = fixture.nativeElement as HTMLElement;
      el.querySelector<HTMLButtonElement>('.filter-fab')!.click();
      await settle(fixture);
      const max = document.querySelector<HTMLInputElement>('.sheet-filters [data-range="mass"] input[data-bound="max"]')!;
      max.value = '10';
      max.dispatchEvent(new Event('input'));
      // "Show results" right away, inside the typing pause: the range applies on close.
      document.querySelector<HTMLButtonElement>('sc-popup [scAction][tier="primary"]')!.click();
      await settle(fixture);
      expect(cmp.filtersOpen()).toBe(false);
      const location = TestBed.inject(Location);
      expect(location.path()).toContain('massMax=10');
      // The sheet's step back lands on the entry from before the sheet; the list state is mirrored onto it again.
      location.replaceState('/?kind=armor');
      landed();
      await settle(fixture);
      expect(location.path()).toContain('massMax=10');
    });

    it('beta shell: the phone filter button docks into the page row and opens the same sheet', async () => {
      const { fixture, cmp } = await setup({ query: { kind: 'armor' }, shell: true, ...data });
      await settle(fixture);
      const fab = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.filter-fab');
      expect(fab).not.toBeNull();
      expect(fab!.getAttribute('sclane')).toBe('page');
      fab!.click();
      await settle(fixture);
      expect(cmp.filtersOpen()).toBe(true);
      expect(document.querySelector('.sheet-filters [data-range="mass"]')).not.toBeNull();
      cmp.closeFilters();
      await settle(fixture);
    });

    it('a link to another list keeps the ranges it names', async () => {
      const { fixture, cmp } = await setup(data);
      await settle(fixture);
      const router = TestBed.inject(Router);
      await router.navigateByUrl('/?kind=weapon&wg=fps&dmgMin=30');
      await settle(fixture);
      await settle(fixture);
      expect(cmp.rangeTexts()).toEqual({ 'dmg.min': '30' });
      expect(TestBed.inject(Location).path()).toContain('dmgMin=30');
    });

    it('a switch to another kind drops the ranges and their URL keys', async () => {
      const { fixture, cmp, listByKind } = await setup({ query: { kind: 'weapon', wg: 'fps', dmgMin: '30' }, ...data });
      await settle(fixture);
      cmp.setCategory('ship');
      await settle(fixture);
      expect(cmp.rangeTexts()).toEqual({});
      expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toBeUndefined();
      expect(TestBed.inject(Location).path()).not.toContain('dmgMin');
    });

    it('a range that matches nothing shows the filtered empty state, and its reset clears the range', async () => {
      const { fixture, cmp, listByKind } = await setup({ query: { kind: 'armor', massMax: '1' }, ...data });
      await settle(fixture);
      expect(vi.mocked(listByKind).mock.lastCall![1].classNameIn).toEqual([]);
      const reset = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.empty .reset-all')!;
      expect(reset).not.toBeNull();
      reset.click();
      await settle(fixture);
      expect(cmp.rangeTexts()).toEqual({});
      expect(cmp.hasActiveFilters()).toBe(false);
    });
  });

  it('reads the legacy weaponClass param as the weapon super group', async () => {
    const { cmp, listByKind } = await setup({ query: { kind: 'weapon', weaponClass: 'Ship' } });
    expect(cmp.weaponGroup()).toBe('ship');
    expect(vi.mocked(listByKind).mock.lastCall![0]).toBe('weapon');
    expect(vi.mocked(listByKind).mock.lastCall![1].weaponClass).toBe('Ship');
  });

  it('infers the super group of a legacy wsg-only link (wsg=utility)', async () => {
    const { cmp, listByKind } = await setup({ query: { kind: 'weapon', wsg: 'utility' } });
    expect(cmp.weaponGroup()).toBe('ship');
    expect(cmp.weaponSubGroup()).toBe('utility');
    expect(vi.mocked(listByKind).mock.lastCall![1].attachTypeIn).toEqual(['TractorBeam', 'TowingBeam', 'SalvageHead']);
  });

  it('opens armour as items scoped to the slot attach type', async () => {
    const { cmp, listByKind } = await setup({ query: { kind: 'armor', slot: 'helmet' } });
    expect(cmp.category()).toBe('armor');
    expect(cmp.kind()).toBe('item');
    const [kind, filters] = vi.mocked(listByKind).mock.lastCall!;
    expect(kind).toBe('item');
    expect(filters.attachType).toBe('Char_Armor_Helmet');
  });

  it('package C: ship weapons hang under Schiffe; Waffen is on-foot only', async () => {
    const facet = (weaponClass: string, attachType: string): WeaponFacetRow =>
      ({ weaponClass, attachType, subType: null, isVariant: false }) as WeaponFacetRow;
    const { cmp } = await setup({
      query: { kind: 'weapon', wg: 'ship' },
      weaponFacets: [facet('Ship', 'WeaponGun'), facet('Ship', 'WeaponGun'), facet('Ship', 'TractorBeam'), facet('FPS', 'WeaponPersonal')],
      armorCounts: new Map([['Char_Armor_Helmet', 4], ['Char_Armor_Torso', 3]]),
    });
    const tree = cmp.areaTree();
    const ship = tree.find((n) => n.id === 'ship')!;
    expect(ship.count).toBe(10);
    expect(ship.open).toBe(true);
    expect(ship.current).toBe(false);
    const shipWeapons = ship.children.find((n) => n.id === 'ship-weapons')!;
    expect(shipWeapons.count).toBe(3);
    expect(shipWeapons.current).toBe(true);
    expect(shipWeapons.children.find((n) => n.id === 'ship-gun')?.count).toBe(2);
    expect(shipWeapons.children.find((n) => n.id === 'ship-utility')?.count).toBe(1);
    expect(ship.children.map((n) => n.id)).toEqual(['ship-weapons', 'ship-missiles', 'ship-modules', 'ship-ammo']);
    const weapon = tree.find((n) => n.id === 'weapon')!;
    expect(weapon.target).toEqual({ category: 'weapon', wg: 'fps' });
    expect(weapon.children.every((n) => n.target.wg === 'fps')).toBe(true);
    expect(weapon.open).toBe(false);
    expect(tree.find((n) => n.id === 'armor')?.count).toBe(7);
  });

  it('package C: items split into player groups; the hidden bucket only with the setting on', async () => {
    const { cmp, fixture, listByKind } = await setup({ query: { kind: 'item' } });
    await fixture.whenStable();
    const item = cmp.areaTree().find((n) => n.id === 'item')!;
    expect(item.current).toBe(true);
    expect(item.count).toBe(5000);
    expect(item.children.some((n) => n.id === 'ig-food')).toBe(true);
    expect(item.children.some((n) => n.id === 'ig-nonUsable')).toBe(false);
    const filters = vi.mocked(listByKind).mock.lastCall![1];
    expect(filters.attachTypeIn).toContain('Food');
    expect(filters.attachTypeIn).not.toContain('Door');
    expect(filters.attachTypeIn).not.toContain('Missile');
  });

  it('package C: munition is on-foot, ship ammunition sits under Schiffe', async () => {
    const { cmp, listByKind, fixture } = await setup({ query: { kind: 'ammunition', ag: 'vehicle' } });
    await fixture.whenStable();
    expect(vi.mocked(listByKind).mock.lastCall![1].classNameMatch).toBe('_S[0-9]+_');
    const tree = cmp.areaTree();
    expect(tree.find((n) => n.id === 'ship')!.children.find((n) => n.id === 'ship-ammo')?.current).toBe(true);
    expect(tree.find((n) => n.id === 'ammunition')?.current).toBe(false);
    cmp.applyArea(tree.find((n) => n.id === 'ammunition')!.target);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(cmp.ammoGroup()).toBe('fps');
    expect(vi.mocked(listByKind).mock.lastCall![1].classNameNotMatch).toBe('_S[0-9]+_');
  });

  it('package C: components, manufacturers and blueprints open their sub areas', async () => {
    const { cmp, listByKind, fixture } = await setup({ query: { kind: 'component', ck: 'Shield' } });
    await fixture.whenStable();
    const tree = cmp.areaTree();
    const comp = tree.find((n) => n.id === 'component')!;
    expect(comp.children.map((n) => n.id)).toEqual(['ck-Shield']);
    expect(comp.children[0].current).toBe(true);
    expect(vi.mocked(listByKind).mock.lastCall![1].componentKind).toBe('Shield');
    const makers = tree.find((n) => n.id === 'manufacturer')!;
    expect(makers.children.map((n) => n.label)).toEqual(['Aegis Dynamics']);
    cmp.applyArea(makers.children[0].target);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(cmp.category()).toBe('manufacturer');
    expect(vi.mocked(listByKind).mock.lastCall![1].manufacturer).toBe('AEGS');
    const bp = cmp.areaTree().find((n) => n.id === 'blueprint')!;
    expect(bp.children.map((n) => n.id)).toEqual(['bg-fps', 'bg-vehicle']);
  });

  it('package C: no component kind or blueprint group control in the filter bar any more', async () => {
    const { fixture } = await setup({ query: { kind: 'blueprint' } });
    expect(fixture.nativeElement.querySelector('.filterbar sc-segmented[ng-reflect-aria-label]')).toBeNull();
    const text = (fixture.nativeElement.querySelector('.filterbar') as HTMLElement | null)?.textContent ?? '';
    expect(text).not.toContain('codex.filters.blueprintGroup');
  });

  it('package B: reads role + crew from the URL and filters ships by career and crew range', async () => {
    const { cmp, listByKind } = await setup({ query: { kind: 'ship', role: 'industrial', crew: 'medium' } });
    expect(cmp.shipRole()).toBe('industrial');
    expect(cmp.crewBand()).toBe('medium');
    const [kind, filters] = vi.mocked(listByKind).mock.lastCall!;
    expect(kind).toBe('ship');
    expect(filters.careerIn).toEqual(['@vehicle_focus_resources']);
    expect(filters.crewMin).toBe(4);
    expect(filters.crewMax).toBe(8);
  });

  it('package B: an open crew band has no upper bound; an unknown role is ignored', async () => {
    const { cmp, listByKind } = await setup({ query: { kind: 'ship', role: 'pirate', crew: 'large' } });
    expect(cmp.shipRole()).toBe('');
    const filters = vi.mocked(listByKind).mock.lastCall![1];
    expect(filters.careerIn).toBeUndefined();
    expect(filters.crewMin).toBe(9);
    expect(filters.crewMax).toBeUndefined();
  });

  it('package B: role and crew belong to ships and reset on a kind switch', async () => {
    const { cmp, fixture, listByKind } = await setup({ query: { kind: 'ship', role: 'combat' } });
    expect(fixture.nativeElement.querySelectorAll('.filterbar .chip').length).toBe(8);
    cmp.setCategory('weapon');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(cmp.shipRole()).toBe('');
    expect(vi.mocked(listByKind).mock.lastCall![1].careerIn).toBeUndefined();
    expect(fixture.nativeElement.querySelector('.filterbar .chip')).toBeNull();
  });

  it('package B: the list head carries its own search, without a dropdown', async () => {
    const { cmp, fixture } = await setup({ query: { kind: 'ship' } });
    const input = fixture.nativeElement.querySelector('.list-head .ls-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    input.value = 'gladius';
    input.dispatchEvent(new Event('input'));
    expect(cmp.searchInput()).toBe('gladius');
    cmp.onListSearch('');
    expect(cmp.searchInput()).toBe('');
  });

  it('package D: ship rows show the cheapest price and how many places sell it', async () => {
    const offer = (price: number, place: string): BuyOption => ({ price, priceAvg: null, terminal: 'New Deal', location: place, place });
    const { fixture, uex } = await setup({
      query: { kind: 'ship' },
      rows: [{ ...row('AEGS_Gladius', { nameLocalized: 'Aegis Gladius' }), guid: 'g-1' }],
      offers: [offer(1250000, 'Lorville'), offer(1300000, 'Area18')],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(uex.shipOffers).toHaveBeenCalledWith({ guid: 'g-1', name: 'Aegis Gladius' });
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.row .price')?.textContent ?? '').toContain('codex.buy.from');
    expect(el.querySelector('.row .where-name')?.textContent?.trim()).toBe('Lorville – New Deal');
    expect(el.querySelector('.row .where-more')?.textContent ?? '').toContain('codex.buy.more');
  });

  it('#314: one price reads as a plain price, without "from" or a "more" count', async () => {
    const offer: BuyOption = { price: 1508220, priceAvg: null, terminal: 'Astro Armada', location: 'Area18', place: 'Area18' };
    const { fixture } = await setup({
      query: { kind: 'ship' },
      rows: [{ ...row('AEGS_Avenger_Stalker', { nameLocalized: 'Aegis Avenger Stalker' }), guid: 'g-2' }],
      offers: [offer],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const price = el.querySelector('.row .price')?.textContent ?? '';
    expect(price).toContain('codex.buy.price');
    expect(price).not.toContain('codex.buy.from');
    expect(el.querySelector('.row .where-name')?.textContent?.trim()).toBe('Area18 – Astro Armada');
    expect(el.querySelector('.row .where-more')).toBeNull();
  });

  it('package D: the shop button lists the offers; the Nachschub step is the item path', async () => {
    const offer: BuyOption = { price: 4200, priceAvg: null, terminal: 'Skutters', location: 'Area18 · ArcCorp', place: 'Area18' };
    const { fixture, uex } = await setup({ query: { kind: 'weapon', wg: 'fps' }, rows: [row('behr_p4ar', { nameLocalized: 'P4-AR Rifle' })], offers: [offer] });
    const shop = (fixture.nativeElement as HTMLElement).querySelector('.act.shop') as HTMLButtonElement;
    expect(shop).not.toBeNull();
    shop.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(uex.whereToBuyEntity).toHaveBeenCalledWith('weapon', 'P4-AR Rifle');
    const panel = (fixture.nativeElement as HTMLElement).querySelector('.buy') as HTMLElement;
    expect(panel.querySelectorAll('.offer').length).toBe(1);
    expect(panel.querySelector('.to-plan')?.getAttribute('href')).toBe('/hq/plan');
    // "Zum Nachschub" is the item path's step (#972), offered in the panel as its next step.
    const path = panel.querySelector('sc-item-path');
    expect(path).not.toBeNull();
    expect(panel.querySelector('.to-sup')).toBeNull();
  });

  it('a failed offers read says so with a retry, never "sold nowhere", and the retry asks again', async () => {
    const offer: BuyOption = { price: 900, priceAvg: null, terminal: 'New Deal', location: 'Lorville', place: 'Lorville' };
    for (const [kind, read] of [['ship', 'shipOffers'], ['weapon', 'whereToBuyEntity']] as const) {
      TestBed.resetTestingModule();
      const { fixture, uex } = await setup({ query: { kind }, rows: [row('thing', { nameLocalized: 'Thing' })], offers: [offer], offersDown: true });
      const el = fixture.nativeElement as HTMLElement;
      const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
      };
      el.querySelector<HTMLButtonElement>('.act.shop')!.click();
      await settle();
      expect(el.querySelector('.buy [role="alert"]')?.textContent, kind).toContain('codex.buy.error');
      expect(el.querySelector('.buy')!.textContent).not.toContain('codex.buy.none');
      uex[read].mockResolvedValue([offer]);
      el.querySelector<HTMLButtonElement>('.buy .buy-retry')!.click();
      await settle();
      expect(el.querySelector('.buy [role="alert"]')).toBeNull();
      expect(el.querySelectorAll('.buy .offer').length).toBe(1);
    }
  });

  it('package D: compare is an icon button, not a star', async () => {
    const { fixture } = await setup({ query: { kind: 'item' }, rows: [row('food_lemon', { nameLocalized: 'Lemon', attachType: 'Food' })] });
    const pin = (fixture.nativeElement as HTMLElement).querySelector('.act.pin') as HTMLElement;
    expect(pin.querySelector('svg')).not.toBeNull();
    expect(pin.textContent).not.toContain('★');
    expect(pin.textContent).not.toContain('☆');
  });

  it('r11-oq-phone-filters: with the beta shell on /codex keeps the phone filter button (the bar panel does not open there), Upcoming leaves it to the bar', async () => {
    const { fixture } = await setup({ query: { kind: 'ship' }, shell: true });
    expect(fixture.nativeElement.querySelector('.filter-fab')).not.toBeNull();
    TestBed.resetTestingModule();
    const upcoming = await setup({ query: { kind: 'upcoming' }, shell: true });
    expect(upcoming.fixture.nativeElement.querySelector('.filter-fab')).toBeNull();
  });

  it('keeps the phone filter button with the shell off', async () => {
    const { fixture } = await setup({ query: { kind: 'ship' }, shell: false });
    expect(fixture.nativeElement.querySelector('.filter-fab')).not.toBeNull();
  });

  it('d-filter: the bar panel carries the tree levels the sheet had (weapon groups, armor slots)', async () => {
    const facet = (attachType: string): WeaponFacetRow =>
      ({ weaponClass: 'Ship', attachType, subType: null, isVariant: false }) as WeaponFacetRow;
    const weapon = await setup({
      query: { kind: 'weapon', wg: 'ship' },
      weaponFacets: [facet('WeaponGun'), facet('TractorBeam')],
      shell: true,
    });
    const ids = weapon.cmp.barFacets().map((f) => f.id);
    expect(ids).toContain('weaponGroup');
    expect(ids).toContain('weaponSubGroup');
    const sub = weapon.cmp.barFacets().find((f) => f.id === 'weaponSubGroup')!;
    sub.set('utility');
    expect(weapon.cmp.weaponSubGroup()).toBe('utility');
    weapon.cmp.barFacets().find((f) => f.id === 'weaponGroup')!.set('fps');
    expect(weapon.cmp.weaponGroup()).toBe('fps');
    expect(weapon.cmp.weaponSubGroup(), 'a new super group drops the old sub group').toBe('');
    TestBed.resetTestingModule();

    const armor = await setup({ query: { kind: 'armor' }, shell: true });
    const slot = armor.cmp.barFacets().find((f) => f.id === 'armorSlot')!;
    expect(slot.options.map((o) => o.value)).toEqual([...ARMOR_SLOT_IDS]);
    slot.set('helmet');
    expect(armor.cmp.armorSlot()).toBe('helmet');
  });

  it('#315: an open group folds in and out by its disclosure button without leaving the area', async () => {
    const { fixture, cmp, listByKind } = await setup({ query: { kind: 'manufacturer' } });
    const el = fixture.nativeElement as HTMLElement;
    const row = () => el.querySelector('.side a.node[aria-current="page"]')!.closest('.node-row')!;
    const tog = () => row().querySelector('button.node-tog') as HTMLButtonElement;
    const makerLinks = () => Array.from(el.querySelectorAll('.side a.node')).filter((a) => (a.getAttribute('href') ?? '').includes('mfr='));
    expect(tog().getAttribute('aria-expanded')).toBe('true');
    expect(tog().getAttribute('aria-label')).toBeTruthy();
    expect(makerLinks().length).toBe(1);
    const calls = vi.mocked(listByKind).mock.calls.length;

    tog().click();
    fixture.detectChanges();
    expect(tog().getAttribute('aria-expanded')).toBe('false');
    expect(makerLinks().length).toBe(0);
    expect(cmp.category()).toBe('manufacturer');
    expect(vi.mocked(listByKind).mock.calls.length).toBe(calls);

    tog().click();
    fixture.detectChanges();
    expect(tog().getAttribute('aria-expanded')).toBe('true');
    expect(makerLinks().length).toBe(1);
  });

  it('#315: a plain click on the current group folds it; a modified click is left to the browser', async () => {
    const { fixture, cmp } = await setup({ query: { kind: 'manufacturer' } });
    const el = fixture.nativeElement as HTMLElement;
    const link = () => el.querySelector('.side a.node[aria-current="page"]') as HTMLAnchorElement;
    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link().dispatchEvent(plain);
    fixture.detectChanges();
    expect(plain.defaultPrevented).toBe(true);
    expect(cmp.category()).toBe('manufacturer');
    expect(cmp.areaTree().find((n) => n.id === 'manufacturer')!.open).toBe(false);
    const node = cmp.areaTree().find((n) => n.id === 'manufacturer')!;
    const ctrl = new MouseEvent('click', { cancelable: true, button: 0, ctrlKey: true });
    cmp.onAreaClick(ctrl, node);
    expect(ctrl.defaultPrevented).toBe(false);
    expect(cmp.areaTree().find((n) => n.id === 'manufacturer')!.open).toBe(false);
  });

  it('#315: a second plain click on an opened group link folds it again, and a third opens it, all in the same area', async () => {
    const { fixture, cmp, listByKind } = await setup({ query: { kind: 'ship' } });
    const el = fixture.nativeElement as HTMLElement;
    const groupLink = () => Array.from(el.querySelectorAll('.side a.node'))
      .find((a) => (a.getAttribute('href') ?? '').includes('kind=manufacturer') && !(a.getAttribute('href') ?? '').includes('mfr=')) as HTMLAnchorElement;
    const makers = () => cmp.areaTree().find((n) => n.id === 'manufacturer')!;
    const click = () => {
      const ev = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
      groupLink().dispatchEvent(ev);
      fixture.detectChanges();
      return ev;
    };
    // 1st click: switch to the manufacturers and open them.
    expect(makers().open).toBe(false);
    click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(cmp.category()).toBe('manufacturer');
    expect(makers().open).toBe(true);
    const calls = vi.mocked(listByKind).mock.calls.length;
    // 2nd click: folds in place.
    expect(click().defaultPrevented).toBe(true);
    expect(makers().open).toBe(false);
    expect(cmp.category()).toBe('manufacturer');
    // 3rd click: opens again, still the same area and no new list load.
    click();
    expect(makers().open).toBe(true);
    expect(cmp.category()).toBe('manufacturer');
    expect(vi.mocked(listByKind).mock.calls.length).toBe(calls);
  });

  it('#315: from a maker, a click on the open "Hersteller" group folds it instead of leaving the maker', async () => {
    const { fixture, cmp } = await setup({ query: { kind: 'ship' } });
    const makers = () => cmp.areaTree().find((n) => n.id === 'manufacturer')!;
    cmp.applyArea({ category: 'manufacturer', mfr: 'AEGS' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(makers().open).toBe(true);
    expect(makers().current).toBe(false);
    const ev = new MouseEvent('click', { cancelable: true, button: 0 });
    cmp.onAreaClick(ev, makers());
    fixture.detectChanges();
    expect(ev.defaultPrevented).toBe(true);
    expect(makers().open).toBe(false);
    expect(cmp.manufacturer()).toBe('AEGS');
  });

  it('#315: a closed group opens by hand, and a new area starts from its own open path again', async () => {
    const { fixture, cmp } = await setup({ query: { kind: 'manufacturer' } });
    const ship = () => cmp.areaTree().find((n) => n.id === 'ship')!;
    expect(ship().open).toBe(false);
    cmp.toggleNode(ship());
    cmp.toggleNode(cmp.areaTree().find((n) => n.id === 'manufacturer')!);
    expect(ship().open).toBe(true);
    expect(cmp.areaTree().find((n) => n.id === 'manufacturer')!.open).toBe(false);
    cmp.applyArea({ category: 'component' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(ship().open).toBe(false);
    expect(cmp.areaTree().find((n) => n.id === 'component')!.open).toBe(true);
    expect(cmp.areaTree().find((n) => n.id === 'manufacturer')!.open).toBe(false);
  });

  it('renders the tree entries as real links', async () => {
    const { fixture } = await setup({ query: { kind: 'ship' } });
    const links = Array.from(fixture.nativeElement.querySelectorAll('.side a.node')) as HTMLAnchorElement[];
    expect(links.length).toBeGreaterThan(3);
    expect(links.every((a) => !!a.getAttribute('href'))).toBe(true);
    expect(links.some((a) => a.getAttribute('href')!.includes('kind=armor'))).toBe(true);
  });

  it('never renders a raw class chip, a size bar or an untranslated sub type', async () => {
    const { fixture } = await setup({
      query: { kind: 'weapon' },
      rows: [row('KLWE_LaserRepeater_S3', { nameLocalized: 'Laser Repeater', subType: 'UNDEFINED', weaponClass: 'Ship', size: 3, grade: 'A' })],
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-class-chip')).toBeNull();
    expect(el.querySelector('.size-bar')).toBeNull();
    expect(el.querySelector('.kind-bar')).toBeNull();
    expect(el.textContent).not.toContain('UNDEFINED');
    expect(el.textContent).not.toContain('KLWE_LaserRepeater_S3');
    const link = el.querySelector('.rows a.row-link') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/codex/weapon/KLWE_LaserRepeater_S3');
    expect(link.querySelector('.size')?.textContent).toContain('S3');
    // The Ship/FPS weapon-class badge stays.
    expect(link.querySelector('.wc')?.textContent).toContain('codex.weaponClass.Ship');
  });

  it('draws the silhouette where one exists and the category icon otherwise', async () => {
    const { fixture, silhouettes } = await setup({
      query: { kind: 'weapon' },
      rows: [row('A_Gun'), row('B_Gun')],
      silhouettes: new Map([['A_Gun', silhouette('A_Gun')]]),
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(silhouettes).toHaveBeenCalledWith('weapon', expect.arrayContaining(['A_Gun', 'B_Gun']));
    const rows = Array.from(fixture.nativeElement.querySelectorAll('.rows li.row')) as HTMLElement[];
    expect(rows[0].querySelector('.sil:not(.icon) svg path')?.getAttribute('d')).toBe('M0 0L10 0L10 10Z');
    expect(rows[1].querySelector('.sil:not(.icon)')).toBeNull();
    expect(rows[1].querySelector('.sil.icon sc-codex-icon')).not.toBeNull();
  });

  it('draws the inner edges as a second path on a row whose silhouette has them, none otherwise', async () => {
    const { fixture } = await setup({
      query: { kind: 'weapon' },
      rows: [row('A_Gun'), row('B_Gun')],
      silhouettes: new Map([
        ['A_Gun', { ...silhouette('A_Gun'), edges: 'M1 1L5 5' }],
        ['B_Gun', silhouette('B_Gun')],
      ]),
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const rows = Array.from(fixture.nativeElement.querySelectorAll('.rows li.row')) as HTMLElement[];
    expect(rows[0].querySelectorAll('.sil svg path').length).toBe(2);
    expect(rows[0].querySelector('.sil svg path.edges')?.getAttribute('d')).toBe('M1 1L5 5');
    expect(rows[1].querySelectorAll('.sil svg path').length).toBe(1);
  });

  it('shows a translated error with retry on a failed load, never the empty state', async () => {
    const { fixture, cmp, listByKind } = await setup({ query: { kind: 'ship' } });
    listByKind.mockRejectedValue(new TypeError('Failed to fetch'));
    cmp.reload();
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const card = el.querySelector('.sc-card.err');
    expect(card?.textContent).toContain('errors.network');
    expect(card?.textContent).not.toContain('Failed to fetch');
    expect(card?.querySelector('button.retry')).not.toBeNull();
    expect(el.querySelector('.empty')).toBeNull();
  });

  it('names hits in other areas under the list', async () => {
    const { fixture } = await setup({
      query: { kind: 'weapon', q: 'sureg' },
      rows: [row('A_Gun')],
      crossCounts: new Map([['component', 1]]),
    });
    await fixture.whenStable();
    fixture.detectChanges();
    const also = fixture.nativeElement.querySelector('.also a.also-link') as HTMLAnchorElement | null;
    expect(also).not.toBeNull();
    expect(also!.getAttribute('href')).toContain('kind=component');
  });
});
