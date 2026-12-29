import type { Mock } from 'vitest';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { FpsListComponent } from './fps-list.component';
import { CodexListRow, CodexService } from './codex.service';
import { HangarService } from '../hangar/hangar.service';
import { HangarRoleLoadout } from '../hangar/hangar.types';
import { RoleService } from '../auth/role.service';
import { SetArsenalTransition } from './set/set-arsenal-transition';

const HELMET: CodexListRow = {
  classNameSlug: 'rsi_helmet_01',
  nameLocalized: 'Test Helmet',
  manufacturerCode: 'RSI',
  size: 1,
  grade: 'A',
  role: null,
  crewSize: null,
  weaponClass: null,
  componentKind: null,
  subType: 'Light',
  attachType: 'Char_Armor_Helmet',
  speed: null,
  isVariant: false,
  payload: {},
  blueprintCategory: null,
  blueprintTier: null,
  craftTimeSec: null,
};

const SET: HangarRoleLoadout = {
  id: 'set-1',
  name: 'Recon',
  role: 'fps',
  items: [],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};

describe('FpsListComponent (equip mode)', () => {
  async function setup(opts: {
    query: Record<string, string>;
    set?: HangarRoleLoadout | null;
    update?: Mock;
    /** Leave the first list query pending, to look at the loading state. */
    holdList?: boolean;
    /** What the list query returns (defaults to one helmet). */
    rows?: CodexListRow[];
    /** True selects an older patch than the live one (CodexService.viewingPastPatch). */
    viewingPastPatch?: boolean;
    selectBuild?: Mock;
    /** Replaces the default getRoleLoadout (resolves `set`), e.g. to make the read fail. */
    getRoleLoadout?: Mock;
  }): Promise<{
    fixture: ComponentFixture<FpsListComponent>;
    el: HTMLElement;
    update: Mock;
    selectBuild: Mock;
    viewingPastPatch: ReturnType<typeof signal<boolean>>;
    hopSpy: Mock;
  }> {
    const list = opts.holdList
      ? vi.fn().mockName('listFpsCatalog').mockReturnValue(new Promise(() => undefined))
      : vi.fn().mockName('listFpsCatalog').mockResolvedValue(opts.rows ?? [HELMET]);
    const update = opts.update ?? vi.fn().mockName('setRoleLoadoutSlot').mockResolvedValue(null);
    const viewingPastPatch = signal(opts.viewingPastPatch ?? false);
    const selectBuild = opts.selectBuild ?? vi.fn().mockName('selectBuild').mockReturnValue(true);

    const codex: Partial<CodexService> = {
      build: signal({ id: 'b1', entityCounts: {} }) as never,
      stale: signal(false) as never,
      latestLivePatch: signal(null) as never,
      buildLoading: signal(false) as never,
      buildRefresh: signal(0) as never,
      liveMovedNotice: signal<string | null>(null) as never,
      buildError: signal(null) as never,
      compareKeys: signal<string[]>([]).asReadonly(),
      compareCount: signal(0) as never,
      compareRejectedKind: signal(null) as never,
      loadCurrentBuild: vi.fn().mockName('loadCurrentBuild').mockResolvedValue(null),
      listFpsCatalog: list,
      isPinned: () => false,
      previewUrl: () => null,
      viewingPastPatch: viewingPastPatch as never,
      selectBuild: selectBuild as never,
    };
    const hangar: Partial<HangarService> = {
      getRoleLoadout: opts.getRoleLoadout ?? vi.fn().mockName('getRoleLoadout').mockResolvedValue(opts.set ?? null),
      setRoleLoadoutSlot: update,
    };

    await TestBed.configureTestingModule({
      imports: [FpsListComponent],
      providers: [
        { provide: ItemPathService, useValue: fakeItemPath() },
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        { provide: CodexService, useValue: codex },
        { provide: HangarService, useValue: hangar },
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(opts.query) } },
        },
      ],
    }).compileComponents();

    const hopSpy = vi.spyOn(TestBed.inject(SetArsenalTransition), 'hop').mockResolvedValue(true);

    const fixture = TestBed.createComponent(FpsListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, update, selectBuild, viewingPastPatch, hopSpy };
  }

  it('says so when the equip write is refused instead of looking like a dead click', async () => {
    const { fixture, el, update } = await setup({
      query: { cat: 'armor', equipInto: 'set-1' },
      set: SET,
      update: vi.fn().mockName('setRoleLoadoutSlot').mockResolvedValue(null),
    });

    (el.querySelector('.equip-btn') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(update).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.equip-err')).not.toBeNull();
    expect(el.querySelector('.equip-btn')!.classList).not.toContain('on');
  });

  it('marks the slot as equipped once the write lands, and clears an earlier error', async () => {
    const saved: HangarRoleLoadout = {
      ...SET,
      items: [{ slot: 'helmet', className: 'rsi_helmet_01', kind: 'item' }],
    };
    const update = vi.fn().mockName('setRoleLoadoutSlot').mockReturnValueOnce(Promise.resolve(null)).mockReturnValueOnce(Promise.resolve(saved));
    const { fixture, el, hopSpy } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: SET, update });

    for (let i = 0; i < 2; i++) {
      (el.querySelector('.equip-btn') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
    }

    expect(el.querySelector('.equip-err')).toBeNull();
    expect(el.querySelector('.equip-btn')!.classList).toContain('on');
    // L20: armour behaves like a weapon — the reader stays on the list and the
    // sticky bar confirms with the way back, instead of a hop to the set page.
    expect(hopSpy).not.toHaveBeenCalled();
    expect(el.querySelector('.equip-confirm')).not.toBeNull();
    expect(el.querySelector('.equip-confirm-back')!.getAttribute('href')).toBe('/hq/locker/set-1');
  });

  it('reads the one equip param for armour too: equipSlot=helmet narrows to helmets (L20)', async () => {
    const { fixture } = await setup({ query: { cat: 'armor', equipInto: 'set-1', equipSlot: 'helmet' }, set: SET });
    const cmp = fixture.componentInstance;
    expect(cmp.subType()).toBe('Helmet');
    expect(cmp.armorFittingRoleSlot()).toBe('helmet');
    // An armour position never narrows the weapon list to nothing.
    expect(cmp.fittingSlot()).toBeNull();
  });

  it('still honours the old armour link shape slot=Helmet', async () => {
    const { fixture } = await setup({ query: { cat: 'armor', slot: 'Helmet', equipInto: 'set-1' }, set: SET });
    expect(fixture.componentInstance.armorFittingRoleSlot()).toBe('helmet');
  });

  it('does not offer "add to set" inside equip mode', async () => {
    const { el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: SET });
    expect(el.querySelector('sc-add-to-set')).toBeNull();
  });

  it('folds the facets behind a "Filter (n)" toggle on phones only (L14)', async () => {
    const { fixture, el } = await setup({ query: { cat: 'armor' }, set: null });
    const cmp = fixture.componentInstance;
    cmp.isPhone.set(false);
    fixture.detectChanges();
    expect(el.querySelector('.filters-toggle')).toBeNull();
    expect(el.querySelector('.controls')!.classList).not.toContain('collapsed');

    cmp.isPhone.set(true);
    cmp.setManufacturer('RSI');
    fixture.detectChanges();
    const toggle = el.querySelector<HTMLButtonElement>('.filters-toggle')!;
    expect(el.querySelector('.controls')!.classList).toContain('collapsed');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-controls')).toBe('fps-facets');
    expect(cmp.activeFilterCount()).toBe(1);
    // The search stays reachable while the facets are folded.
    expect(el.querySelector('.search')).not.toBeNull();

    toggle.click();
    fixture.detectChanges();
    expect(el.querySelector('.controls')!.classList).not.toContain('collapsed');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('leads "back to the set" to the set page, not the landing', async () => {
    const { el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: SET });
    expect(el.querySelector('.equip-back')!.getAttribute('href')).toBe('/hq/locker/set-1');
  });

  it('confirms a landed equip in a sticky, polite bar that links back to the set', async () => {
    const saved: HangarRoleLoadout = { ...SET, items: [{ slot: 'helmet', className: 'rsi_helmet_01', kind: 'item' }] };
    const update = vi.fn().mockName('setRoleLoadoutSlot').mockResolvedValue(saved);
    const { fixture, el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: SET, update });
    const live = el.querySelector('.equip-confirm-live')!;
    // The live region is there before anything lands, so the message gets announced.
    expect(live.getAttribute('aria-live')).toBe('polite');
    expect(el.querySelector('.equip-confirm')).toBeNull();

    (el.querySelector('.equip-btn') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    const bar = el.querySelector('.equip-confirm-live .equip-confirm')!;
    expect(bar).not.toBeNull();
    expect(bar.classList).not.toContain('removed');
    expect(bar.textContent).toContain('fps.equip.confirmEquipped');
    expect(bar.querySelector('a.equip-confirm-back')!.getAttribute('href')).toBe('/hq/locker/set-1');
  });

  it('confirms a cleared slot as "removed" in the same bar', async () => {
    const carrying: HangarRoleLoadout = { ...SET, items: [{ slot: 'helmet', className: 'rsi_helmet_01', kind: 'item' }] };
    const update = vi.fn().mockName('setRoleLoadoutSlot').mockResolvedValue(SET);
    const { fixture, el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: carrying, update });

    (el.querySelector('.equip-btn.on') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    const bar = el.querySelector('.equip-confirm')!;
    expect(bar.classList).toContain('removed');
    expect(bar.textContent).toContain('fps.equip.confirmRemoved');
    expect(bar.querySelector('a.equip-confirm-back')!.getAttribute('href')).toBe('/hq/locker/set-1');
  });

  it('shows no confirmation when the write is refused', async () => {
    const { fixture, el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: SET });
    (el.querySelector('.equip-btn') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.equip-confirm')).toBeNull();
  });

  it('labels an equipped slot\'s button with what a click does: "Remove from <slot>"', async () => {
    const carrying: HangarRoleLoadout = { ...SET, items: [{ slot: 'helmet', className: 'rsi_helmet_01', kind: 'item' }] };
    const { fixture, el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: carrying });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', { fps: { equip: { removeFrom: 'Remove from {{slot}}' } }, hangar: { slots: { helmet: 'Helmet' } } });
    t.use('en');
    fixture.detectChanges();

    const btn = el.querySelector('.equip-btn.on') as HTMLButtonElement;
    expect(btn.textContent!.replace(/\s+/g, ' ').trim()).toBe('✕ Remove from Helmet');
    expect(btn.hasAttribute('aria-pressed')).toBe(false);
  });

  it('tells the reader when the linked set cannot be loaded', async () => {
    const { el } = await setup({ query: { cat: 'armor', equipInto: 'gone' }, set: null });
    expect(el.querySelector('.equip-band')).toBeNull();
    expect(el.querySelector('.equip-missing')).not.toBeNull();
    expect(el.querySelector('.equip-btn')).toBeNull();
  });

  it('tells a failed set read apart from a missing set and retries it', async () => {
    vi.spyOn(console, 'warn').mockReturnValue(undefined as never);
    const getRoleLoadout = vi.fn().mockName('getRoleLoadout').mockRejectedValue(new TypeError('Failed to fetch'));
    const { el, fixture } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, getRoleLoadout });

    const card = el.querySelector('.sc-card.err[role="alert"]');
    expect(card?.textContent).toContain('errors.network');
    expect(el.querySelector('.equip-missing')).toBeNull();

    getRoleLoadout.mockResolvedValue(SET);
    (card!.querySelector('button.retry') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(getRoleLoadout).toHaveBeenCalledTimes(2);
    expect(el.querySelector('.sc-card.err[role="alert"]')).toBeNull();
    expect(el.querySelector('.equip-band')).not.toBeNull();
  });

  it('gives a missing set two ways on: my sets, or the archive without the set', async () => {
    const { el, fixture } = await setup({ query: { cat: 'armor', equipInto: 'gone' }, set: null });
    const links = Array.from(el.querySelectorAll('.equip-missing a')).map((a) => a.textContent!.trim());
    expect(links).toEqual(['fps.equip.mySets', 'fps.equip.browseWithout']);

    // The archive without the set is the one Codex browse page, a real anchor.
    const browse = el.querySelectorAll('.equip-missing a')[1] as HTMLAnchorElement;
    expect(browse.getAttribute('href')).toContain('/codex/index');
    expect(fixture.componentInstance.browseParams()['kind']).toBeTruthy();
  });

  it('shows the pressed equip button as saving while its write is in flight', async () => {
    let release!: (v: HangarRoleLoadout | null) => void;
    const update = vi.fn().mockName('setRoleLoadoutSlot').mockReturnValue(new Promise<HangarRoleLoadout | null>((r) => (release = r)));
    const { fixture, el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: SET, update });

    (el.querySelector('.equip-btn') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('.equip-btn')!.textContent!.trim()).toBe('fps.equip.saving');

    release(null);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.equip-btn')!.textContent!.trim()).not.toBe('fps.equip.saving');
  });

  it('says so when a clear met a newer piece from another tab', async () => {
    const carrying: HangarRoleLoadout = { ...SET, items: [{ slot: 'helmet', className: 'rsi_helmet_01', kind: 'item' }] };
    const other: HangarRoleLoadout = { ...SET, items: [{ slot: 'helmet', className: 'rsi_helmet_02', kind: 'item' }] };
    const update = vi.fn().mockName('setRoleLoadoutSlot').mockResolvedValue(other);
    const { fixture, el, hopSpy } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: carrying, update });

    (el.querySelector('.equip-btn.on') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(update).toHaveBeenCalledWith('set-1', 'helmet', null, 'rsi_helmet_01');
    expect(el.querySelector('.equip-note')?.textContent).toContain('fps.equip.changedElsewhere');
    // A clear stays on the list — the reader may pick a replacement right away.
    expect(hopSpy).not.toHaveBeenCalled();
  });

  it('leaves a piece another tab put into the slot shown empty, and says so', async () => {
    const other: HangarRoleLoadout = { ...SET, items: [{ slot: 'helmet', className: 'rsi_helmet_02', kind: 'item' }] };
    const update = vi.fn().mockName('setRoleLoadoutSlot').mockResolvedValue(other);
    const { fixture, el } = await setup({ query: { cat: 'armor', equipInto: 'set-1' }, set: { ...SET, items: [] }, update });

    (el.querySelector('.equip-btn') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(vi.mocked(update).mock.lastCall![3], 'shown empty').toBeNull();
    expect(el.querySelector('.equip-note')?.textContent).toContain('fps.equip.changedElsewhere');
    expect(el.querySelector('.equip-confirm')).toBeNull();
  });

  it('shows no equip controls and no notice during ordinary browsing', async () => {
    const { el } = await setup({ query: { cat: 'armor' } });
    expect(el.querySelector('.equip-missing')).toBeNull();
    expect(el.querySelector('.equip-btn')).toBeNull();
  });

  it('disables equip and shows the past-patch note when an older patch is selected in equip mode', async () => {
    const { fixture, el, update } = await setup({
      query: { cat: 'armor', equipInto: 'set-1' },
      set: SET,
      viewingPastPatch: true,
    });

    const btn = el.querySelector('.equip-btn') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(el.querySelector('.equip-past-note')?.textContent).toContain('fps.equip.pastPatch');

    // A stale click (e.g. a synthetic event) must not slip through even if
    // the disabled attribute were somehow bypassed.
    fixture.componentInstance.equip(new Event('click', { cancelable: true }), { ...HELMET, detailKind: 'item' } as never, 'helmet');
    await fixture.whenStable();
    expect(update).not.toHaveBeenCalled();
  });

  it('re-enables equip once the reader switches back to the current patch', async () => {
    const selectBuild = vi.fn().mockName('selectBuild').mockReturnValue(true);
    const { fixture, el, viewingPastPatch } = await setup({
      query: { cat: 'armor', equipInto: 'set-1' },
      set: SET,
      viewingPastPatch: true,
      selectBuild,
    });

    (el.querySelector('.equip-past-back') as HTMLButtonElement).click();
    expect(selectBuild).toHaveBeenCalledWith(null);

    // The service call is what actually switches the build back — simulate
    // its effect on the signal the component reads.
    viewingPastPatch.set(false);
    fixture.detectChanges();
    expect((el.querySelector('.equip-btn') as HTMLButtonElement).disabled).toBe(false);
    expect(el.querySelector('.equip-past-note')).toBeNull();
  });

  it('shows no past-patch note outside equip mode, even on an older patch', async () => {
    const { el } = await setup({ query: { cat: 'armor' }, viewingPastPatch: true });
    expect(el.querySelector('.equip-past-note')).toBeNull();
  });

  it('does not announce "0 results" while the first page is still loading', async () => {
    const { el } = await setup({ query: { cat: 'weapon' }, holdList: true });
    const head = el.querySelector('.result-head .count')!.textContent!.trim();
    expect(head).toBe('codex.results.loading');
  });

  // The slot must be one the list carries (a stale ?slot= is cleared), and the
  // test bed has no translations: the band shows its keys, not interpolated text.
  it('dresses the equip band with the target set and the slot from a set-page link', async () => {
    const { el } = await setup({ query: { cat: 'armor', slot: 'Helmet', equipInto: 'set-1' }, set: SET });
    expect(el.querySelector('.band-title')!.textContent).toContain('fps.equip.band.titleSlot');
    expect(el.querySelector('.band-eyebrow')!.textContent).toContain('fps.equip.band.eyebrowSlot');
    expect(el.querySelector('.band-figure')).not.toBeNull();
  });

  it('shows no slot highlight or title-slot text in weapon equip mode', async () => {
    const { el } = await setup({ query: { cat: 'weapon', equipInto: 'set-1' }, set: SET, rows: [] });
    expect(el.querySelector('.equip-band')).not.toBeNull();
    expect(el.querySelector('.band-figure')).toBeNull();
    expect(el.querySelector('.band-title')!.textContent).toContain('fps.equip.targetSet');
  });

  it('carries the set ⇄ arsenal transition name on the band only while the hop is landing here', async () => {
    const { fixture, el } = await setup({ query: { cat: 'armor', slot: 'Helmet', equipInto: 'set-1' }, set: SET });
    const band = () => el.querySelector('.equip-band') as HTMLElement;
    expect(band().style.getPropertyValue('view-transition-name')).toBe('');

    const transition = TestBed.inject(SetArsenalTransition);
    transition.active.set({ slot: 'helmet', direction: 'toArsenal' });
    fixture.detectChanges();
    expect(band().style.getPropertyValue('view-transition-name')).toBe('set-slot');

    transition.active.set(null);
    fixture.detectChanges();
    expect(band().style.getPropertyValue('view-transition-name')).toBe('');
  });
});

function weapon(classNameSlug: string, nameLocalized: string, subType: string): CodexListRow {
  return { ...HELMET, classNameSlug, nameLocalized, subType, attachType: null, weaponClass: 'FPS' };
}

describe('FpsListComponent (honest slot fitting)', () => {
  async function render(query: Record<string, string>, set: HangarRoleLoadout, rows: CodexListRow[]) {
    const setSlot = vi.fn().mockName('setRoleLoadoutSlot').mockImplementation(async (_id: string, slot: string, piece: { className: string; kind: string } | null) => ({
        ...set,
        items: piece ? [{ slot, className: piece.className, kind: piece.kind }] : [],
      }));
    await TestBed.configureTestingModule({
      imports: [FpsListComponent],
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        {
          provide: CodexService,
          useValue: {
            build: signal({ id: 'b1', entityCounts: {} }),
            stale: signal(false),
            latestLivePatch: signal(null),
            buildLoading: signal(false),
            buildRefresh: signal(0),
            liveMovedNotice: signal<string | null>(null),
            buildError: signal(null),
            compareKeys: signal<string[]>([]).asReadonly(),
            compareCount: signal(0),
            compareRejectedKind: signal(null),
            loadCurrentBuild: async () => null,
            listFpsCatalog: async (category: string) => (category === 'weapon' ? rows : []),
            isPinned: () => false,
            previewUrl: () => null,
            viewingPastPatch: signal(false),
            selectBuild: () => true,
          } as unknown as Partial<CodexService>,
        },
        {
          provide: HangarService,
          useValue: { getRoleLoadout: async () => set, setRoleLoadoutSlot: setSlot } as Partial<HangarService>,
        },
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FpsListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const buttonsOf = (name: string): string[] => {
      // The equip buttons sit next to the card link, inside the card's wrapper.
      const wrap = Array.from(el.querySelectorAll('.card-wrap')).find((w) => w.querySelector('a.card .name')?.textContent?.trim() === name);
      return Array.from(wrap?.querySelectorAll('.equip-btn') ?? []).map((b) => b.getAttribute('data-slot')!);
    };
    return { fixture, el, setSlot, buttonsOf };
  }

  const PISTOL = weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small');
  const RIFLE = weapon('behr_rifle_ballistic_01', 'P4-AR Rifle', 'Medium');
  const MULTITOOL = weapon('grin_multitool_01', 'Pyro RYT Multi-Tool', 'Gadget');
  const MEDGUN = weapon('crlf_medgun_01', 'ParaMed Medical Device', 'Small');

  it('offers a pistol only the slots a pistol fills', async () => {
    const { buttonsOf } = await render({ cat: 'weapon', equipInto: 'set-1' }, SET, [PISTOL, RIFLE]);
    expect(buttonsOf('Arclight Pistol')).toEqual(['secondary', 'sidearm']);
    expect(buttonsOf('P4-AR Rifle')).toEqual(['primary', 'secondary']);
  });

  it('never offers a gun for a mining set, but the multi-tool for its tool slots', async () => {
    const mining: HangarRoleLoadout = { ...SET, role: 'mining' };
    const { buttonsOf } = await render({ cat: 'weapon', equipInto: 'set-1' }, mining, [PISTOL, MULTITOOL]);
    expect(buttonsOf('Arclight Pistol')).toEqual([]);
    // The multi-tool is a Gadget too, so the mining set's gadget position takes it as well.
    expect(buttonsOf('Pyro RYT Multi-Tool')).toEqual(['multitool', 'mining-attachment', 'gadget']);
  });

  it('offers a knife the melee position and a grenade the throwable one', async () => {
    const knife = weapon('kdid_knife_01', 'Test Knife', 'Knife');
    const grenade = weapon('bhnd_grenade_frag_01', 'Test Grenade', 'Grenade');
    const { buttonsOf } = await render({ cat: 'weapon', equipInto: 'set-1' }, SET, [knife, grenade, PISTOL]);
    expect(buttonsOf('Test Knife')).toEqual(['melee']);
    expect(buttonsOf('Test Grenade')).toEqual(['throwable']);
    expect(buttonsOf('Arclight Pistol')).toEqual(['secondary', 'sidearm']);
  });

  it('in slot mode lists only what fits the slot the set page sent the reader to fill', async () => {
    const knife = weapon('kdid_knife_01', 'Test Knife', 'Knife');
    const { el } = await render({ cat: 'weapon', equipInto: 'set-1', equipSlot: 'primary' }, SET, [PISTOL, RIFLE, knife]);
    const names = Array.from(el.querySelectorAll('a.card .name')).map((n) => n.textContent!.trim());
    expect(names).toEqual(['P4-AR Rifle']);
    expect(el.querySelector('.equip-only')?.textContent).toContain('fps.equip.onlyFitting');
  });

  it('puts the ParaMed into the medgun slot of a medical set, not into a gun slot', async () => {
    const medical: HangarRoleLoadout = { ...SET, role: 'medical' };
    const { buttonsOf } = await render({ cat: 'weapon', equipInto: 'set-1' }, medical, [MEDGUN]);
    expect(buttonsOf('ParaMed Medical Device')).toEqual(['medgun']);
  });

  it('offers only the slot the set page asked for (?equipSlot=)', async () => {
    const { buttonsOf } = await render(
      { cat: 'weapon', equipInto: 'set-1', equipSlot: 'sidearm' },
      SET,
      [PISTOL, RIFLE],
    );
    expect(buttonsOf('Arclight Pistol')).toEqual(['sidearm']);
    expect(buttonsOf('P4-AR Rifle')).toEqual([]);
  });

  it('shows a livery folded into its card as equipped, and clears the slot from there', async () => {
    const base = weapon('gmni_smg_ballistic_01', 'C54 SMG', 'Medium');
    const livery = weapon('gmni_smg_ballistic_01_grey_red01', 'C54 "Justified" SMG', 'Medium');
    const carrying: HangarRoleLoadout = {
      ...SET,
      items: [{ slot: 'primary', className: livery.classNameSlug, kind: 'weapon' }],
    };
    const { el, fixture, setSlot } = await render({ cat: 'weapon', equipInto: 'set-1' }, carrying, [base, livery]);

    // Equipped, so its label is the "remove from" action rather than the slot name.
    const primary = el.querySelector('.equip-btn.on') as HTMLButtonElement;
    expect(el.querySelectorAll('a.card').length).toBe(1);
    expect(primary.classList).toContain('on');

    primary.click();
    await fixture.whenStable();
    // The clear names the livery the set holds, so a newer piece that another
    // tab put in the slot meanwhile is not the one that gets removed.
    expect(setSlot).toHaveBeenCalledWith('set-1', 'primary', null, livery.classNameSlug);
  });
});

describe('FpsListComponent (whole catalog)', () => {
  async function browse(query: Record<string, string>, rows: CodexListRow[], armor: CodexListRow[] = []) {
    await TestBed.configureTestingModule({
      imports: [FpsListComponent],
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        {
          provide: CodexService,
          useValue: {
            build: signal({ id: 'b1', entityCounts: {} }),
            stale: signal(false),
            latestLivePatch: signal(null),
            buildLoading: signal(false),
            buildRefresh: signal(0),
            liveMovedNotice: signal<string | null>(null),
            buildError: signal(null),
            compareKeys: signal<string[]>([]).asReadonly(),
            compareCount: signal(0),
            compareRejectedKind: signal(null),
            loadCurrentBuild: async () => null,
            listFpsCatalog: async (category: string) => (category === 'weapon' ? rows : armor),
            isPinned: () => false,
            previewUrl: () => null,
            viewingPastPatch: signal(false),
            selectBuild: () => true,
          } as unknown as Partial<CodexService>,
        },
        { provide: HangarService, useValue: { getRoleLoadout: async () => null } as Partial<HangarService> },
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FpsListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const names = () => Array.from(el.querySelectorAll('a.card .name')).map((n) => n.textContent!.trim());
    return { fixture, el, cmp: fixture.componentInstance, names };
  }

  it('folds every livery into its gun, even when the base record sorts after its paint jobs', async () => {
    // Paged by 60 on the server, `C54 "…" SMG` sorted onto page one and the
    // base `C54 SMG` onto page two: seven separate cards and an estimated count.
    const liveries = ['Justified', 'Luckbringer', 'Ochelo', 'Scorched'].map((l, i) =>
      weapon(`gmni_smg_ballistic_01_skin0${i}`, `C54 "${l}" SMG`, 'Medium'),
    );
    const { names, cmp } = await browse({ cat: 'weapon' }, [...liveries, weapon('gmni_smg_ballistic_01', 'C54 SMG', 'Medium')]);
    expect(names()).toEqual(['C54 SMG']);
    expect(cmp.total()).toBe(1);
  });

  it('restores search and facets from the URL, and ignores a slot the category cannot have', async () => {
    const { names, cmp } = await browse(
      { cat: 'weapon', q: 'arclight', slot: 'Foo' },
      [weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small'), weapon('behr_rifle_ballistic_01', 'P4-AR Rifle', 'Medium')],
    );
    expect(cmp.subType()).toBe('');
    expect(cmp.searchInput()).toBe('arclight');
    expect(names()).toEqual(['Arclight Pistol']);
  });

  it('labels armour by position and weight class, never with raw tokens like "UNDEFINED"', async () => {
    const piece = (cls: string, name: string, attach: string, sub: string): CodexListRow => ({
      ...HELMET, classNameSlug: cls, nameLocalized: name, attachType: attach, subType: sub,
    });
    const { el } = await browse({ cat: 'armor' }, [], [
      piece('rsi_torso_01', 'Test Torso', 'Char_Armor_Torso', 'Heavy'),
      piece('rsi_undersuit_01', 'Test Undersuit', 'Char_Armor_Undersuit', 'UNDEFINED'),
    ]);
    const badges = Array.from(el.querySelectorAll('.badge')).map((b) => b.textContent!.trim());
    expect(badges).toContain('codex.landing.paperdoll.torso');
    expect(badges).toContain('fps.weight.heavy');
    expect(badges).not.toContain('UNDEFINED');
    expect(badges).not.toContain('Heavy');
  });

  it('keeps the pin and equip controls outside the card link', async () => {
    const { el } = await browse({ cat: 'weapon' }, [weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small')]);
    expect(el.querySelector('a.card button')).toBeNull();
    expect(el.querySelector('.card-wrap > .pin')).not.toBeNull();
  });

  it('offers "add to set" on every card of the plain archive, next to the link (L09)', async () => {
    const { el } = await browse({ cat: 'weapon' }, [weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small')]);
    expect(el.querySelector('.card-wrap > .ats-row sc-add-to-set')).not.toBeNull();
    expect(el.querySelector('a.card sc-add-to-set')).toBeNull();
  });

  it('offers its facets as themed selects, and picking one filters the list', async () => {
    const guns = [
      weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small'),
      weapon('behr_rifle_ballistic_01', 'P4-AR Rifle', 'Medium'),
    ];
    const { el, fixture, names } = await browse({ cat: 'weapon' }, guns);

    // A native select opens as an unthemed OS menu (admin feedback fd58a5eb).
    expect(el.querySelector('.facet select')).toBeNull();
    const typeSelect = el.querySelector('.facet sc-select') as HTMLElement;
    (typeSelect.querySelector('.trigger') as HTMLButtonElement).click();
    fixture.detectChanges();
    const primary = Array.from(typeSelect.querySelectorAll('[role=option]')).find((o) =>
      o.textContent!.includes('codex.weaponGroup.fps.primary'),
    ) as HTMLElement;
    primary.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(names()).toEqual(['P4-AR Rifle']);
    // The facet is a div, not a label — a label would forward option clicks to the trigger.
    expect(typeSelect.closest('label')).toBeNull();
  });

  it('reads * in the search as a wildcard, like the placeholder example klwe_*', async () => {
    const guns = [
      weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small'),
      weapon('behr_rifle_ballistic_01', 'P4-AR Rifle', 'Medium'),
    ];
    const prefix = await browse({ cat: 'weapon', q: 'klwe_*' }, guns);
    expect(prefix.names()).toEqual(['Arclight Pistol']);
    TestBed.resetTestingModule();

    const inner = await browse({ cat: 'weapon', q: 'behr*ballistic' }, guns);
    expect(inner.names()).toEqual(['P4-AR Rifle']);
    TestBed.resetTestingModule();

    // Wildcards alone narrow nothing; regex characters stay literal.
    expect((await browse({ cat: 'weapon', q: '*' }, guns)).names().length).toBe(2);
    TestBed.resetTestingModule();
    expect((await browse({ cat: 'weapon', q: 'p4-ar [*' }, guns)).names()).toEqual([]);
  });

  it('keeps the category\'s own size on its tab after the reader switches tabs', async () => {
    const piece = (cls: string, attach: string): CodexListRow => ({ ...HELMET, classNameSlug: cls, nameLocalized: cls, attachType: attach });
    const armor = [
      piece('rsi_helmet_01', 'Char_Armor_Helmet'),
      piece('rsi_torso_01', 'Char_Armor_Torso'),
      piece('rsi_legs_01', 'Char_Armor_Legs'),
    ];
    const { cmp, fixture } = await browse({ cat: 'armor', slot: 'Helmet' }, [weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small')], armor);
    expect(cmp.total()).toBe(1);

    cmp.setCategory('weapon');
    fixture.detectChanges();
    await fixture.whenStable();
    // Three armour pieces exist — the helmet facet narrowed the list, not the category.
    expect(cmp.categoryCount('armor')).toBe(3);
  });

  it('restores a weapon type outside the known six, and drops facets the category does not carry', async () => {
    const guns = [
      weapon('klwe_pistol_energy_01', 'Arclight Pistol', 'Small'),
      weapon('odd_weapon_01', 'Odd Weapon', 'Weapon'),
    ];
    const odd = await browse({ cat: 'weapon', slot: 'Weapon' }, guns);
    expect(odd.cmp.subType()).toBe('Weapon');
    expect(odd.names()).toEqual(['Odd Weapon']);
    TestBed.resetTestingModule();

    const stale = await browse({ cat: 'weapon', size: 'abc', mfr: 'NOPE', grade: 'Z' }, guns);
    expect([stale.cmp.size(), stale.cmp.manufacturer(), stale.cmp.grade()]).toEqual(['', '', '']);
    expect(stale.names().length).toBe(2);
  });
});

// D16 Schritt 6 — REQ-20: the FPS list keeps its state in the URL, so Back
// from a detail page, a reload or a shared link lands on the same list.
describe('FpsListComponent — URL mirror (D16, REQ-20)', () => {
  async function setupRouted() {
    await TestBed.configureTestingModule({
      imports: [FpsListComponent],
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        {
          provide: CodexService,
          useValue: {
            build: signal({ id: 'b1', entityCounts: {} }),
            stale: signal(false),
            latestLivePatch: signal(null),
            buildLoading: signal(false),
            buildRefresh: signal(0),
            liveMovedNotice: signal<string | null>(null),
            buildError: signal(null),
            compareKeys: signal<string[]>([]).asReadonly(),
            compareCount: signal(0),
            compareRejectedKind: signal(null),
            loadCurrentBuild: async () => null,
            listFpsCatalog: async () => [HELMET],
            isPinned: () => false,
            previewUrl: () => null,
            viewingPastPatch: signal(false),
            selectBuild: () => true,
          } as unknown as Partial<CodexService>,
        },
        { provide: HangarService, useValue: { getRoleLoadout: async () => null } as Partial<HangarService> },
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        // No ActivatedRoute stub: the real root route, so the URL tree can be built.
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FpsListComponent);
    const replace = vi.spyOn(TestBed.inject(Location), 'replaceState');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, cmp: fixture.componentInstance, replace };
  }

  it('writes cat, slot and q with replaceState', async () => {
    const { fixture, cmp, replace } = await setupRouted();
    expect(replace).toHaveBeenCalled();
    expect(vi.mocked(replace).mock.lastCall![0]).toContain('cat=weapon');

    cmp.setCategory('armor');
    fixture.detectChanges();
    expect(vi.mocked(replace).mock.lastCall![0]).toContain('cat=armor');

    cmp.setSubType('Light');
    fixture.detectChanges();
    expect(vi.mocked(replace).mock.lastCall![0]).toContain('slot=Light');

    vi.useFakeTimers();
    try {
      cmp.onSearchInput('helm');
      vi.advanceTimersByTime(1000);
    } finally {
      vi.useRealTimers();
    }
    fixture.detectChanges();
    const url = vi.mocked(replace).mock.lastCall![0] as string;
    expect(url).toContain('cat=armor');
    expect(url).toContain('slot=Light');
    expect(url).toContain('q=helm');
  });

  async function searchFor(term: string) {
    const ctx = await setupRouted();
    vi.useFakeTimers();
    try {
      ctx.cmp.onSearchInput(term);
      vi.advanceTimersByTime(1000);
    } finally {
      vi.useRealTimers();
    }
    ctx.fixture.detectChanges();
    await ctx.fixture.whenStable();
    ctx.fixture.detectChanges();
    return { ...ctx, el: ctx.fixture.nativeElement as HTMLElement };
  }

  it('trims the search before it reaches the URL (L28)', async () => {
    const { replace } = await searchFor('  helm  ');
    const url = vi.mocked(replace).mock.lastCall![0] as string;
    expect(url).toContain('q=helm');
    expect(url).not.toMatch(/q=(%20|\+)/);
  });

  it('points an empty tab at the other one with the same search, as a real link (L08)', async () => {
    const { el, cmp } = await searchFor('zzz');
    expect(el.querySelector('a.card')).toBeNull();
    const hint = el.querySelector('.empty .empty-elsewhere');
    expect(hint).not.toBeNull();
    expect(hint!.textContent).toContain('fps.empty.nothingIn');
    const link = hint!.querySelector('a.try-other') as HTMLAnchorElement;
    expect(link.textContent).toContain('fps.empty.searchIn');
    expect(link.getAttribute('href')).toContain('cat=armor');
    expect(link.getAttribute('href')).toContain('q=zzz');

    const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    expect(cmp.category()).toBe('armor');
  });

  it('offers no other tab while the search box is empty', async () => {
    const { el } = await searchFor('');
    expect(el.querySelector('.empty-elsewhere')).toBeNull();
  });
});

describe('FpsListComponent — equip button and slot-keeping reset (L11 / L12)', () => {
  async function equipMode() {
    await TestBed.configureTestingModule({
      imports: [FpsListComponent],
      providers: [
        provideRouter([]),
        provideLocationMocks(),
        provideTranslateService({ fallbackLang: 'en' }),
        {
          provide: CodexService,
          useValue: {
            build: signal({ id: 'b1', entityCounts: {} }),
            stale: signal(false),
            latestLivePatch: signal(null),
            buildLoading: signal(false),
            buildRefresh: signal(0),
            liveMovedNotice: signal<string | null>(null),
            buildError: signal(null),
            compareKeys: signal<string[]>([]).asReadonly(),
            compareCount: signal(0),
            compareRejectedKind: signal(null),
            loadCurrentBuild: async () => null,
            listFpsCatalog: async () => [HELMET],
            isPinned: () => false,
            previewUrl: () => null,
            viewingPastPatch: signal(false),
            selectBuild: () => true,
          } as unknown as Partial<CodexService>,
        },
        { provide: HangarService, useValue: { getRoleLoadout: async () => SET } as Partial<HangarService> },
        { provide: RoleService, useValue: { isCollaborator: signal(false) } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({ cat: 'armor', slot: 'Helmet', equipInto: 'set-1' }) } },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(FpsListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, cmp: fixture.componentInstance, el: fixture.nativeElement as HTMLElement };
  }

  it('labels the equip button with the action, "Equip as Helmet", not a bare "In slot: Helmet"', async () => {
    const { fixture, el } = await equipMode();
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', { fps: { equip: { equipAs: 'Equip as {{slot}}' } }, hangar: { slots: { helmet: 'Helmet' } } });
    t.use('en');
    fixture.detectChanges();
    const btn = el.querySelector('.equip-btn') as HTMLButtonElement;
    expect(btn.textContent!.replace(/\s+/g, ' ').trim()).toBe('Equip as Helmet');
    expect(el.querySelector('.equip-label')).toBeNull();
  });

  it('"reset search & filters" keeps the slot the set page sent the reader to fill', async () => {
    const { fixture, cmp, el } = await equipMode();
    cmp.setManufacturer('RSI');
    cmp.setGrade('A');
    cmp.searchInput.set('x');
    fixture.detectChanges();
    expect(cmp.hasActiveFilters()).toBe(true);

    cmp.resetAll();
    fixture.detectChanges();
    expect(cmp.subType()).toBe('Helmet');
    expect(cmp.manufacturer()).toBe('');
    expect(cmp.grade()).toBe('');
    expect(cmp.searchInput()).toBe('');
    // Only the pinned slot left: nothing for the toolbar reset to do.
    expect(cmp.hasActiveFilters()).toBe(false);
    expect(el.querySelector('.toolbar .reset, button.reset')).toBeNull();
  });

  it('drops the subtitle and the armour stats note in equip mode, so the first card stays in view', async () => {
    const { el } = await equipMode();
    expect(el.querySelector('header .hint')).toBeNull();
    expect(el.querySelector('.partial-note')).toBeNull();
  });
});
