// Wave 2 (item A) — the view toggle's persistence contract, kept in a
// SEPARATE file from codex-detail.component.spec.ts on purpose: that file
// "must stay green untouched" (no edits), so this one owns the new
// assertions instead, reusing the same Nomad fixture/stub shape.
import { HqItemMarksService } from '../hq/data/hq-item-marks.service';
import { fakeItemMarks } from '../hq/data/hq-item-marks.testing';
import { PageCornerService } from '../shell/corners/page-corner.service';
import { ItemPathService } from '../hq/data/item-path.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { provideNoShipBlueprints } from './ship-blueprint/ship-blueprint.testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { By } from '@angular/platform-browser';
import { CodexDetailComponent } from './codex-detail.component';
import { CodexHoloStageComponent } from './holo/codex-holo-stage.component';
import { CodexService, ResolvedEntity } from './codex.service';
import { HangarService } from '../hangar/hangar.service';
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
import { fakeSupabase } from '../testing/fake-supabase';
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

async function setup(
  queryParams: Record<string, string> = {},
  catalog: { skins: unknown[]; error: boolean } = { skins: [], error: false },
): Promise<ComponentFixture<CodexDetailComponent>> {
  await TestBed.configureTestingModule({
    imports: [CodexDetailComponent],
    providers: [
      fakeSupabase().provider,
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
          ships: signal([]),
          loadAll: async () => undefined,
          addShip: async () => null,
          shipByClassName: () => null,
          recentShips: signal([]),
          markShipPicked: () => undefined,
        } as Partial<HangarService>,
      },
      { provide: AuthService, useValue: { user: signal(null) } as Partial<AuthService> },
      { provide: RoleService, useValue: { isAdmin: signal(false) } as unknown as Partial<RoleService> },
      {
        provide: ShipSkinsService,
        useValue: { listSkins: async () => catalog as never, assetUrl: (p: string | null) => p } as Partial<ShipSkinsService>,
      },
      { provide: UexShopService, useValue: { whereToBuy: async () => [], whereToBuyShip: async () => [] } as Partial<UexShopService> },
      { provide: AssetPackageService, useValue: { findRow: async () => null, preloadShip: () => new Promise(() => undefined) } as Partial<AssetPackageService> },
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
  }).compileComponents();
  const fixture: ComponentFixture<CodexDetailComponent> = TestBed.createComponent(CodexDetailComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

describe('CodexDetailComponent — Holotable / classic view toggle', () => {
  const STORAGE_KEY = 'sc.codex.holoView';

  beforeEach(() => localStorage.removeItem(STORAGE_KEY));
  afterEach(() => localStorage.removeItem(STORAGE_KEY));

  it('defaults to the Holotable and switching to classic persists to localStorage', async () => {
    const fixture = await setup();
    const component = fixture.componentInstance;
    expect(component.holoView()).toBe(true);

    component.toggleHoloView();
    fixture.detectChanges();

    expect(component.holoView()).toBe(false);
    expect(localStorage.getItem(STORAGE_KEY)).toBe('classic');
  });

  it('a stored classic preference is mirrored into the url so a copied link lands in classic too (wave 5 A1.2)', async () => {
    localStorage.setItem(STORAGE_KEY, 'classic');
    const fixture = await setup();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.componentInstance['initHoloView']('cnou_nomad');
    expect(navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { view: 'classic' }, replaceUrl: true }));
  });

  it('a hangar pick stays in the classic view (carries ?view=classic)', async () => {
    const fixture = await setup({ view: 'classic' });
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.componentInstance.onShipPickerPick('aegs_gladius');
    expect(navigate).toHaveBeenCalledWith(['/codex', 'ship', 'aegs_gladius'], { queryParams: { view: 'classic' } });
  });

  it('a hangar pick from the Holotable keeps a clean url', async () => {
    const fixture = await setup();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    fixture.componentInstance.onShipPickerPick('aegs_gladius');
    expect(navigate).toHaveBeenCalledWith(['/codex', 'ship', 'aegs_gladius'], { queryParams: {} });
  });

  it('renders the classic masthead with the head strip, the view switch lives in the corner FAB when ?view=classic', async () => {
    const fixture = await setup({ view: 'classic' });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.m-top')).toBeTruthy();
    expect(el.querySelector('sc-codex-holo-stage')).toBeFalsy();
    expect(el.querySelector('.holo-toggle'), 'no Klassisch | Holotisch segment in the head').toBeNull();
    expect(el.querySelector('.c-head .sc-head-strip sc-codex-own-segment'), 'strip on the classic title row (F1)').toBeTruthy();
    expect(el.querySelector('.hero-stack > .hero-pair > .hero-own sc-codex-own-stations'), 'ownership stations directly under the picture (#323)').toBeTruthy();
    expect(el.querySelector('.hero-pair > .hero.stage + .hero-own'), 'right below the stage').toBeTruthy();
    expect(el.querySelector('.m-side sc-codex-own-stations'), 'no longer in the side column').toBeNull();
    const corner = TestBed.inject(PageCornerService);
    expect(corner.view()?.holo()).toBe(false);
    corner.view()!.toggle();
    expect(fixture.componentInstance.holoView(), 'the FAB toggles exactly like the old segment').toBe(true);
    expect(corner.share()?.url()).toBe(location.href);
  });

  it('a hull counts as "seen" only once the stage reported its arrival (wave 5 A3.1)', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    expect(c.holoSeenThisSession()).toBe(false);
    c.onHoloArrived(c.detail()!.classNameSlug);
    expect(c.holoSeenThisSession()).toBe(true);
  });

  it('a stored classic preference is overridden by `?view=holo` in the URL', async () => {
    localStorage.setItem(STORAGE_KEY, 'classic');
    const fixture = await setup({ view: 'holo' });
    expect(fixture.componentInstance.holoView()).toBe(true);
  });

  it('a stored holo preference is overridden by `?view=classic` in the URL', async () => {
    localStorage.setItem(STORAGE_KEY, 'holo');
    const fixture = await setup({ view: 'classic' });
    expect(fixture.componentInstance.holoView()).toBe(false);
  });

  it('renders the sc-codex-holo-stage element instead of the classic masthead when holoView is true', async () => {
    const fixture = await setup({ view: 'holo' });
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-codex-holo-stage')).toBeTruthy();
    expect(el.querySelector('.m-top')).toBeFalsy();
  });

  // The strip owns the energy state in the Holotable (concept round 10:
  // energy lives in the strip's expanded panel) — a second sticky dock
  // stacked on the strip is exactly the overlap the review found.
  it('mounts the energy dock in the classic view', async () => {
    const classic = await setup({ view: 'classic' });
    classic.detectChanges();
    expect((classic.nativeElement as HTMLElement).querySelector('sc-codex-energy-dock')).toBeTruthy();
  });

  it('the Holotable renders the strip and NO energy dock — the strip owns energy', async () => {
    const holo = await setup({ view: 'holo' });
    holo.detectChanges();
    const el: HTMLElement = holo.nativeElement;
    expect(el.querySelector('sc-codex-energy-dock')).toBeFalsy();
    expect(el.querySelector('sc-codex-holo-strip')).toBeTruthy();
  });

  // Every sheet key reaches the stage, not only the six of the active Einsatz
  // — otherwise "Bewegung"/"Signatur" render empty on a combat Einsatz.
  it('hands the stage every KPI key as a cell (allKpiCells), beyond the Einsatz band', async () => {
    const fixture = await setup({ view: 'holo' });
    fixture.detectChanges();
    const keys = fixture.componentInstance.allKpiCells().map((c) => c.key);
    expect(keys).toContain('boost');
    expect(keys).toContain('ir');
    expect(keys.length).toBeGreaterThan(fixture.componentInstance.kpiCells().length);
  });

  describe('a ship without a 3D model', () => {
    const stageOf = (fixture: ComponentFixture<CodexDetailComponent>) =>
      fixture.debugElement.query(By.directive(CodexHoloStageComponent)).componentInstance as CodexHoloStageComponent;

    const settle = async (fixture: ComponentFixture<CodexDetailComponent>) => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const SURFACE_KEY = 'sc.codex.holo.surface';
    afterEach(() => localStorage.removeItem(SURFACE_KEY));

    it('opens on the Akte and offers no other view, whatever view the reader has stored or the url asks for (#536)', async () => {
      localStorage.setItem(SURFACE_KEY, 'top');
      const fixture = await setup({ view: 'holo' });
      await settle(fixture);
      expect(stageOf(fixture).onlyAkte()).toBe(true);
      expect(stageOf(fixture).activeView()).toBe('akte');
      const el: HTMLElement = fixture.nativeElement;
      const dis = Array.from(el.querySelectorAll('.vw-thumb')).map((b) => b.getAttribute('aria-disabled'));
      // the last one is the cargo view: this fixture has a cargo figure but no measured grids
      expect(dis).toEqual([null, 'true', 'true', 'true', 'true', 'true', 'true']);
      expect(localStorage.getItem(SURFACE_KEY), 'the stored view stays').toBe('top');
    });

    it('a failed catalog read is not "no model": the table stays', async () => {
      const fixture = await setup({}, { skins: [], error: true });
      await settle(fixture);
      expect(stageOf(fixture).onlyAkte()).toBe(false);
      expect(stageOf(fixture).activeView()).toBe('simple');
    });

    it('a ship with a model opens on the table', async () => {
      const fixture = await setup({}, { skins: [{ skinId: 'standard', name: 'Standard', modelPath: '_hulls/x.glb', iconPath: null }], error: false });
      await settle(fixture);
      expect(stageOf(fixture).has3d()).toBe(true);
      expect(stageOf(fixture).activeView()).not.toBe('akte');
    });
  });
});
