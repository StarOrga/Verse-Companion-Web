// #646 — a shared link (`?shared=`) and an own config (`?config=`) on the
// Holotable, on the real page with the same Nomad fixture/stub shape as
// codex-detail-holo-toggle.spec.ts.
import type { Mock } from 'vitest';
import { HqItemMarksService } from '../hq/data/hq-item-marks.service';
import { fakeItemMarks } from '../hq/data/hq-item-marks.testing';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { provideNoShipBlueprints } from './ship-blueprint/ship-blueprint.testing';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { useBeta } from '../testing/use-beta';
import { CodexDetailComponent } from './codex-detail.component';
import { CodexService, ResolvedEntity } from './codex.service';
import { HangarService } from '../hangar/hangar.service';
import { SharedLoadoutAdopter } from '../hangar/shared-loadout-adopter.service';
import type { PeekedSharedLoadout } from '../hangar/hangar.types';
import { HqOwnershipService } from '../hq/hq-ownership.service';
import { AuthService } from '../auth/auth.service';
import { RoleService } from '../auth/role.service';
import { UexShopService } from './uex-shop.service';
import { UpcomingShipsService } from './upcoming-ships.service';
import { ShipLinkService } from './ship-link.service';
import { ShipSkinsService } from './ship-skins.service';
import { AssetPackageService } from './asset-package/asset-package.service';
import { RankShipInput } from './codex-rank';
import { NOMAD_POWER_FIXTURE, fixtureOccupant, type OccupantFixture } from './testing/nomad-power.fixture';
import type { ShipPayload, LoadoutEntry } from './codex.types';
import type { CodexKind } from './codex.service';
import { providePatchDates } from '../testing/patch-dates';

const PORT_BY_SECTION: Record<string, string> = {
  powerPlants: 'hardpoint_powerplant_01',
  coolers: 'hardpoint_cooler_01',
  shields: 'hardpoint_shield_generator_01',
  weapons: 'hardpoint_weapon_top_left',
  structure: 'hardpoint_thruster_main_left',
  radar: 'hardpoint_radar_01',
  lifeSupport: 'hardpoint_life_support_01',
};

function loadoutEntriesFrom(fixtures: readonly OccupantFixture[]): LoadoutEntry[] {
  const seen = new Map<string, number>();
  return fixtures.map((fx) => {
    const n = (seen.get(fx.section) ?? 0) + 1;
    seen.set(fx.section, n);
    const base = PORT_BY_SECTION[fx.section] ?? `hardpoint_${fx.section}_01`;
    return { itemPortName: n === 1 ? base : `${base}_${n}`, entityClassName: fx.className };
  });
}

function entityPayloadsFrom(
  fixtures: readonly OccupantFixture[],
): Map<string, { kind: CodexKind; payload: unknown }> {
  const out = new Map<string, { kind: CodexKind; payload: unknown }>();
  for (const fx of fixtures) {
    const occ = fixtureOccupant(fx);
    out.set(fx.className, { kind: (fx.kind as CodexKind) ?? 'component', payload: occ.payload });
  }
  return out;
}

function resolvedEntitiesFrom(fixtures: readonly OccupantFixture[]): Map<string, ResolvedEntity> {
  const out = new Map<string, ResolvedEntity>();
  for (const fx of fixtures) {
    out.set(fx.className, {
      kind: (fx.kind as CodexKind) ?? 'component',
      className: fx.className,
      nameLocalized: fx.className,
      manufacturerCode: null,
      size: fx.size ?? null,
      grade: null,
    });
  }
  return out;
}

const NOMAD_PAYLOAD: ShipPayload = {
  entityKind: 'ship',
  className: 'CNOU_Nomad',
  role: null,
  crew: { size: 2 },
  vehicleName: { en_EN: 'Nomad' },
  dimensions: null,
  flight: { scmSpeed: 205, maxSpeed: 1180, boostSpeed: 340, pitch: 55, yaw: 55, roll: 90 },
  itemPorts: [],
  defaultLoadout: loadoutEntriesFrom(NOMAD_POWER_FIXTURE),
  hull: { hp: null, mass: null },
  armorHp: 0,
  cargoScu: 24,
  career: '@vehicle_focus_Light_Freight',
  stats: {} as never,
} as unknown as ShipPayload;

function makeCodexServiceStub(): Partial<CodexService> {
  const entityPayloads = entityPayloadsFrom(NOMAD_POWER_FIXTURE);
  const resolved = resolvedEntitiesFrom(NOMAD_POWER_FIXTURE);
  const cohort: RankShipInput[] = [
    { className: 'CNOU_Nomad', sizeClass: null, career: '@vehicle_focus_Light_Freight', sheet: {} },
  ];
  return {
    build: signal({
      id: 'build-1',
      patchVersion: '4.9.0',
      channel: 'LIVE',
      buildNumber: '1',
      schemaVersion: 3,
      isCurrent: true,
    }) as never,
    buildCheckedAt: signal<string | null>(null) as never,
    compareKeys: signal<string[]>([]) as never,
    getDetail: async () => ({
      classNameSlug: 'cnou_nomad',
      kind: 'ship',
      row: { role: null },
      payload: NOMAD_PAYLOAD,
      ports: [],
      strings: [],
    }),
    resolveEntities: async () => resolved,
    getEntityPayloads: async () => entityPayloads,
    getAmmoPayloads: async () => new Map(),
    resolveLocaleKeys: async () => new Map(),
    listSkinSiblings: async () => [],
    listEditionSiblings: async () => [],
    blueprintsUsingIngredient: async () => [],
    getCraftingRecipe: async () => null,
    getRankCohort: async () => cohort,
    previewUrl: () => null,
    getCompatibleItems: async () => [],
    isPinned: () => false,
    togglePin: async () => undefined,
    // Wave 2: optional-chained by the component, but stubbed anyway so the
    // holo-view toggle tests exercise the real (non-degraded) code path.
    silhouette: async () => null,
  } as Partial<CodexService>;
}

const GUN_PORT = 'hardpoint_weapon_top_left';
const SHARED_GUN = 'BEHR_LaserCannon_S3';

const PEEK: PeekedSharedLoadout = {
  shipClassName: 'cnou_nomad',
  loadout: [{ portName: GUN_PORT, className: SHARED_GUN, kind: 'weapon' }],
  name: 'Brawler',
  role: 'combat',
  channel: 'LIVE',
  patchVersion: '4.9.0',
  ownerName: 'Kestrel',
};

interface HangarStub {
  peekSharedLoadout?: Mock;
  listConfigs?: Mock;
  listAllConfigs?: Mock;
  updateConfig?: Mock;
}

/**
 * Runs every pending microtask and timer (fakeAsync) and re-renders until the
 * page has settled. Deterministic: no real clock, no whenStable() — a slow
 * machine only takes longer, it can never time a spec out half-way and leave
 * its continuation running into the next spec's TestBed.
 */
function settle(fixture: ComponentFixture<CodexDetailComponent>): void {
  // 120 turns: the strip's numbers count up frame by frame on appearance (cx-countup, ~900 ms of 16 ms frames).
  for (let i = 0; i < 4; i++) {
    flush(120);
    fixture.detectChanges();
  }
  flush(120);
  discardPeriodicTasks();
}

/** Must run inside fakeAsync(). */
function setup(
  queryParams: Record<string, string>,
  hangar: HangarStub,
  adoptAndOpen = vi.fn().mockName('adoptAndOpen').mockResolvedValue(true),
): ComponentFixture<CodexDetailComponent> {
  TestBed.configureTestingModule({
    imports: [CodexDetailComponent],
    providers: [
      provideNoShipBlueprints(),
      provideRouter([]),
      { provide: ItemPathService, useValue: fakeItemPath() }, { provide: HqItemMarksService, useValue: fakeItemMarks() },
      provideTranslateService({}),
      providePatchDates(),
      { provide: CodexService, useValue: makeCodexServiceStub() },
      {
        provide: ActivatedRoute,
        useValue: {
          paramMap: of(convertToParamMap({ kind: 'ship', className: 'cnou_nomad' })),
          queryParamMap: of(convertToParamMap(queryParams)),
          snapshot: {
            paramMap: convertToParamMap({ kind: 'ship', className: 'cnou_nomad' }),
            queryParamMap: convertToParamMap(queryParams),
          },
        },
      },
      {
        provide: HangarService,
        useValue: {
          roleLoadouts: signal([]),
          listAllConfigs: async () => [],
          ships: signal([{ id: 'ship-1', shipClassName: 'cnou_nomad' }]),
          loadAll: async () => undefined,
          addShip: async () => null,
          shipByClassName: () => ({ id: 'ship-1' }),
          recentShips: signal([]),
          markShipPicked: () => undefined,
          error: signal(null),
          ...hangar,
        } as unknown as Partial<HangarService>,
      },
      { provide: SharedLoadoutAdopter, useValue: { adoptAndOpen } },
      { provide: AuthService, useValue: { user: signal(null), whenReady: async () => undefined } as unknown as Partial<AuthService> },
      { provide: HqOwnershipService, useValue: fakeOwnership() },
      { provide: RoleService, useValue: { isAdmin: signal(false) } as unknown as Partial<RoleService> },
      {
        provide: ShipSkinsService,
        useValue: { listSkins: async () => ({ skins: [], error: false }), assetUrl: (p: string | null) => p } as Partial<ShipSkinsService>,
      },
      { provide: UexShopService, useValue: { whereToBuy: async () => [], whereToBuyShip: async () => [] } as Partial<UexShopService> },
      { provide: AssetPackageService, useValue: { findRow: async () => null } as Partial<AssetPackageService> },
      {
        provide: UpcomingShipsService,
        useValue: { ensureLoaded: async () => undefined, heroArtFor: () => [] } as Partial<UpcomingShipsService>,
      },
      {
        provide: ShipLinkService,
        useValue: {
          myLinks: signal(new Map()),
          globalLinks: signal(new Map()),
          loadForShip: async () => undefined,
        } as Partial<ShipLinkService>,
      },
    ],
  });
  void TestBed.compileComponents();
  flushMicrotasks();
  vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  const fixture: ComponentFixture<CodexDetailComponent> = TestBed.createComponent(CodexDetailComponent);
  fixture.detectChanges();
  settle(fixture);
  return fixture;
}

/** The reader's own variants of the Nomad for the next setup(). */
let ownedConfigs: { id: string; name: string; isActive: boolean; loadout: unknown[] }[] = [];

/** HQ ownership over `ownedConfigs` — the Nomad is in the hangar, nothing else. */
function fakeOwnership(): Partial<HqOwnershipService> {
  const own = () => ({
    ship: { id: 'ship-1', shipClassName: 'cnou_nomad' },
    configs: ownedConfigs.map((c) => ({ id: c.id, name: c.name, active: c.isActive })),
    equippedOn: [],
    inSets: [],
  });
  return {
    ensureLoaded: async () => undefined,
    invalidate: () => undefined,
    lookup: ((cn: string | null | undefined) => (cn?.toLowerCase() === 'cnou_nomad' ? own() : null)) as HqOwnershipService['lookup'],
    configById: ((id: string | null | undefined) => ownedConfigs.find((c) => c.id === id) ?? null) as HqOwnershipService['configById'],
  };
}

describe('CodexDetailComponent — shared link / own config on the Holotable (#646)', () => {
  // ?v= on the Codex page is the kill-switch view; live, an own variant opens under /hq/hangar/:id
  // (codex-detail.component.spec.ts, "personal mode lives in HQ").
  const oldShell = () => useBeta({ shell: false });

  beforeEach(() => {
    localStorage.removeItem('sc.codex.holoView');
    ownedConfigs = [];
  });
  // Switching to the classic view stores the preference; left behind, it hides
  // the Holotable from whichever Codex spec the random order runs next.
  afterEach(() => localStorage.removeItem('sc.codex.holoView'));

  it('?shared= puts the peeked loadout on the table READ-ONLY with the banner', fakeAsync(() => {
    const hangar = {
      peekSharedLoadout: vi.fn().mockName('peek').mockResolvedValue(PEEK),
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([]),
    };
    const fixture = setup({ view: 'holo', shared: 'tok' }, hangar);
    const c = fixture.componentInstance;
    expect(hangar.peekSharedLoadout).toHaveBeenCalledWith('tok');
    expect(c.draftReadOnly()).toBe(true);
    expect(c.sharedDraft()).toEqual(expect.objectContaining({ status: 'ready', ownerName: 'Kestrel', configName: 'Brawler' }));
    expect(c.draftChangedCount()).toBe(1);
    const banner = (fixture.nativeElement as HTMLElement).querySelector('.shared-banner');
    expect(banner?.textContent).toContain('codex.holo.shared.banner');
    // Read-only: the swap picker never opens.
    const open = vi.spyOn(c, 'openSwapPicker').mockReturnValue(undefined as never);
    c.onHoloSwapRequested({} as never);
    expect(open).not.toHaveBeenCalled();
  }));

  it('switching to the classic view leaves the read-only shared view', fakeAsync(() => {
    const hangar = {
      peekSharedLoadout: vi.fn().mockName('peek').mockResolvedValue(PEEK),
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([]),
    };
    const fixture = setup({ view: 'holo', shared: 'tok' }, hangar);
    const c = fixture.componentInstance;
    expect(c.draftReadOnly()).toBe(true);
    c.toggleHoloView();
    expect(c.draftReadOnly()).toBe(false);
    expect(c.sharedDraft()).toBeNull();
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { view: 'classic', shared: null } }),
    );
  }));

  it('a failed peek is an error banner with retry; the retry loads it', fakeAsync(() => {
    const hangar = {
      peekSharedLoadout: vi.fn().mockName('peek').mockRejectedValue({ message: 'Failed to fetch' }),
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([]),
    };
    const fixture = setup({ view: 'holo', shared: 'tok' }, hangar);
    const c = fixture.componentInstance;
    expect(c.sharedDraft()?.status).toBe('error');
    expect(c.draftReadOnly()).toBe(false);
    hangar.peekSharedLoadout.mockResolvedValue(PEEK);
    c.retrySharedDraft();
    settle(fixture);
    expect(c.sharedDraft()?.status).toBe('ready');
    expect(c.draftReadOnly()).toBe(true);
  }));

  it('a link for another hull keeps stock and says so', fakeAsync(() => {
    const hangar = {
      peekSharedLoadout: vi.fn().mockName('peek').mockResolvedValue({ ...PEEK, shipClassName: 'AEGS_Gladius' }),
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([]),
    };
    const fixture = setup({ view: 'holo', shared: 'tok' }, hangar);
    expect(fixture.componentInstance.sharedDraft()?.status).toBe('unavailable');
    expect(fixture.componentInstance.draftChangedCount()).toBe(0);
  }));

  it('adopt hands the token to the adopter', fakeAsync(() => {
    const hangar = {
      peekSharedLoadout: vi.fn().mockName('peek').mockResolvedValue(PEEK),
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([]),
    };
    const adopt = vi.fn().mockName('adoptAndOpen').mockResolvedValue(true);
    const fixture = setup({ view: 'holo', shared: 'tok' }, hangar, adopt);
    void fixture.componentInstance.adoptSharedDraft();
    settle(fixture);
    expect(adopt).toHaveBeenCalledWith('tok', 'cnou_nomad');
  }));

  it('legacy ?config= becomes ?v= and opens THAT variant as the (saved) draft — not stock', fakeAsync(() => {
    oldShell();
    const adopted = {
      id: 'cfg-adopted',
      hangarShipId: 'ship-1',
      name: 'Brawler',
      role: 'combat',
      isActive: false,
      loadout: [{ portName: GUN_PORT, className: SHARED_GUN, kind: 'weapon' }],
      followsOwner: true,
      ownerName: 'Kestrel',
    };
    const configs = [{ id: 'other', hangarShipId: 'ship-1', name: 'Stock', isActive: true, loadout: [] }, adopted];
    ownedConfigs = configs;
    const hangar = {
      peekSharedLoadout: vi.fn().mockName('peek'),
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue(configs),
      listAllConfigs: vi.fn().mockName('listAllConfigs').mockResolvedValue(configs),
    };
    const fixture = setup({ view: 'holo', config: 'cfg-adopted' }, hangar);
    const c = fixture.componentInstance;
    const nav = TestBed.inject(Router).navigate as Mock;
    expect(nav).toHaveBeenCalledWith([], expect.objectContaining({
      queryParams: { config: null, v: 'cfg-adopted' },
      replaceUrl: true,
    }));
    expect(c.personalMode()).toBe(true);
    expect(c.activeVariantId()).toBe('cfg-adopted');
    expect(c.draftReadOnly()).toBe(false);
    expect(c.activeHangarConfig()?.id).toBe('cfg-adopted');
    expect(c.draftChangedCount()).toBe(1);
    expect(c.sharedDraft()).toBeNull();
    expect(hangar.peekSharedLoadout).not.toHaveBeenCalled();
    // Personal mode: the parent crumb leads to HQ, the switch names the variant.
    expect(c.crumbs()).toEqual([expect.objectContaining({ labelKey: 'codex.personal.hqCrumb', link: '/hq/hangar' })]);
    expect(c.showModeSwitch()).toBe(true);
  }));

  it('?v= of the reader puts that variant on the table and keeps v in the URL', fakeAsync(() => {
    oldShell();
    const mine = { id: 'cfg-mine', hangarShipId: 'ship-1', name: 'Brawler', isActive: true,
      loadout: [{ portName: GUN_PORT, className: SHARED_GUN, kind: 'weapon' }] };
    ownedConfigs = [mine];
    const fixture = setup({ view: 'holo', v: 'cfg-mine' }, {
      listAllConfigs: vi.fn().mockName('listAllConfigs').mockResolvedValue([mine]),
    });
    const c = fixture.componentInstance;
    expect(c.personalMode()).toBe(true);
    expect(c.activeHangarConfig()?.id).toBe('cfg-mine');
    expect(c.foreignVariant()).toBe(false);
    const nav = TestBed.inject(Router).navigate as Mock;
    expect(vi.mocked(nav).mock.calls.some(([, extras]) => (extras as { queryParams?: Record<string, unknown> })?.queryParams?.['v'] === null), 'v stays').toBe(false);
  }));

  it('classic view: the last part of an own variant put back to stock keeps the save bar, and share saves it first', fakeAsync(() => {
    oldShell();
    const mine = { id: 'cfg-mine', hangarShipId: 'ship-1', name: 'Brawler', isActive: true,
      loadout: [{ portName: GUN_PORT, className: SHARED_GUN, kind: 'weapon' }] };
    ownedConfigs = [mine];
    const updateConfig = vi.fn().mockName('updateConfig').mockImplementation(async (id: string, patch: object) => ({ ...mine, id, ...patch }));
    const fixture = setup({ view: 'classic', v: 'cfg-mine' }, {
      listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([mine]),
      listAllConfigs: vi.fn().mockName('listAllConfigs').mockResolvedValue([mine]),
      updateConfig,
    });
    const c = fixture.componentInstance;
    const save = () => (fixture.nativeElement as HTMLElement).querySelector('sc-codex-loadout-save-bar .save');
    expect(c.holoView()).toBe(false);
    c.onRevertPaths([GUN_PORT]);
    settle(fixture);
    expect(c.draft().size, 'the table shows stock').toBe(0);
    expect(updateConfig, 'nothing saves by itself in the classic view').not.toHaveBeenCalled();
    expect(save(), 'the only save button stays').toBeTruthy();

    let shared: { loadout: unknown[] } | null = null;
    void c.saveDraftForShare().then((cfg) => (shared = cfg));
    settle(fixture);
    expect(updateConfig).toHaveBeenCalledWith('cfg-mine', { loadout: [] });
    expect(shared!.loadout, 'the link carries the stock state').toEqual([]);
    expect(save(), 'saved: nothing left to save').toBeNull();
  }));

  it('a foreign ?v= falls back to codex mode, drops v and says how variants are shared', fakeAsync(() => {
    oldShell();
    const fixture = setup({ view: 'holo', v: 'cfg-someone-else' }, {
      listAllConfigs: vi.fn().mockName('listAllConfigs').mockResolvedValue([]),
    });
    const c = fixture.componentInstance;
    expect(c.personalMode()).toBe(false);
    expect(c.foreignVariant()).toBe(true);
    expect(c.activeHangarConfig()).toBeNull();
    const nav = TestBed.inject(Router).navigate as Mock;
    expect(nav).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { v: null }, replaceUrl: true }));
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.foreign-note')?.textContent).toContain('codex.personal.foreignVariant');
  }));
});
