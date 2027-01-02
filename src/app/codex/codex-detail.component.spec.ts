import { groupIdenticalSlots } from './codex-equipped-stats';
import type { Mock } from 'vitest';
import { PageCornerService } from '../shell/corners/page-corner.service';
import { HqItemMarksService } from '../hq/data/hq-item-marks.service';
import { fakeItemMarks } from '../hq/data/hq-item-marks.testing';
import { provideNoShipBlueprints } from './ship-blueprint/ship-blueprint.testing';
import { ItemPathService } from '../hq/data/item-path.service';
import { NachschubService } from '../hq/nachschub/nachschub.service';
import { fakeItemPath } from '../shared/item-path/item-path.testing';
import { ComponentFixture, TestBed, fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { CodexHoloStageComponent } from './holo/codex-holo-stage.component';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { provideRouter } from '@angular/router';
import { compareKpiSheets } from './codex-build-compare';
import { defaultRankSheet, stockOccupants } from './codex-stock-sheet';
import { WEB_LOADOUT, WEB_SHIP, webAmmo, webPayloads } from './testing/web-nomad.fixture';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { SilThumbsService } from '../shared/sil-thumb/sil-thumbs.service';
import { CodexDetailComponent } from './codex-detail.component';
import { BlueprintDetail, CodexService, ResolvedEntity } from './codex.service';
import { HangarService } from '../hangar/hangar.service';
import { HqOwnershipService } from '../hq/hq-ownership.service';
import { AuthService } from '../auth/auth.service';
import { AccountPrefsService } from '../core/account-prefs.service';
import { RoleService } from '../auth/role.service';
import { UexShopService } from './uex-shop.service';
import { UpcomingShipsService } from './upcoming-ships.service';
import { ShipLinkService } from './ship-link.service';
import { ShipSkin, ShipSkinsService } from './ship-skins.service';
import { AssetPackageService } from './asset-package/asset-package.service';
import { RankShipInput, rankTargetShipInput } from './codex-rank';
import {
  NOMAD_POWER_FIXTURE,
  NOMAD_SHIP_STATS,
  fixtureOccupant,
  type OccupantFixture,
} from './testing/nomad-power.fixture';
import type { CodexBuild, ShipPayload, LoadoutEntry, CodexItemPort } from './codex.types';
import type { CodexKind, CodexListRow } from './codex.service';
import { CodexHoloForkGuard } from './holo/codex-holo-fork-guard';
import { LOCAL_DRAFT_STORAGE_KEY } from './codex-loadout-draft';
import type { SwapPick, SwapTarget } from './codex-swap-picker.component';
import { fakeSupabase } from '../testing/fake-supabase';
import { useBeta } from '../testing/use-beta';
import { providePatchDates } from '../testing/patch-dates';

// Port names driving `classifyShipModule`'s pattern rules (ship-module-sections.ts).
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
  hull: NOMAD_SHIP_STATS['hull'] as { hp: number | null; mass: number | null },
  armorHp: 0,
  cargoScu: 24,
  career: '@vehicle_focus_Light_Freight',
  stats: NOMAD_SHIP_STATS as never,
} as unknown as ShipPayload;

function makeCodexServiceStub(payload: ShipPayload = NOMAD_PAYLOAD): Partial<CodexService> {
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
    getDetail: async (kind) =>
      kind === 'ship'
        ? { classNameSlug: 'cnou_nomad', kind: 'ship', row: { role: null }, payload, ports: [], strings: [] }
        : {
            classNameSlug: 'klwe_laserrepeater_s3',
            kind: 'weapon',
            row: {},
            payload: entityPayloads.get('KLWE_LaserRepeater_S3_SCItem')?.payload ?? {},
            ports: [],
            strings: [],
          },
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
  };
}

/**
 * Renders the page under a fake clock — call inside `fakeAsync`.
 *
 * Why not `await fixture.whenStable()` on a ship page: "stable" means no
 * timer and no animation frame is pending anywhere in the zone, and the
 * Holotable's arrival keeps a REAL 1.3 s timer (plus an animation frame for
 * the KPI ink) pending right after the first render. Every `whenStable()`
 * after the setup therefore sat out the arrival on the wall clock — 1.3 s
 * per case on a quiet machine, past Jasmine's 5 s on a loaded CI runner or a
 * page that renders no frames (CI run 37609592589 and its reruns). Under
 * `fakeAsync` the arrival, the 0 ms cohort timer and every frame are fake
 * tasks: the spec says when time passes, and nothing waits for the clock.
 * A real HTTP request inside `fakeAsync` throws, so this also proves the
 * page talks to the stubs only.
 */
function renderOnFakeClock(): ComponentFixture<CodexDetailComponent> {
  void TestBed.compileComponents();
  const fixture = TestBed.createComponent(CodexDetailComponent);
  fixture.detectChanges();
  // The stubbed reads (microtasks) and the 0 ms cohort kick-off — not the arrival.
  tick();
  fixture.detectChanges();
  return fixture;
}

async function setup(
  kind: 'ship' | 'weapon',
  skins: ShipSkin[] = [],
  payload: ShipPayload = NOMAD_PAYLOAD,
  svc: Partial<CodexService> = {},
) {
  configureSetup(kind, skins, payload, svc);
  await TestBed.compileComponents();
  const fixture: ComponentFixture<CodexDetailComponent> = TestBed.createComponent(CodexDetailComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function configureSetup(
  kind: 'ship' | 'weapon',
  skins: ShipSkin[] = [],
  payload: ShipPayload = NOMAD_PAYLOAD,
  svc: Partial<CodexService> = {},
): void {
  const className = kind === 'ship' ? 'cnou_nomad' : 'klwe_laserrepeater_s3';
  TestBed.configureTestingModule({
    imports: [CodexDetailComponent],
    providers: [
      fakeSupabase().provider,
      provideNoShipBlueprints(),
      provideRouter([]),
      { provide: ItemPathService, useValue: fakeItemPath() }, { provide: HqItemMarksService, useValue: fakeItemMarks() },
      { provide: NachschubService, useValue: { active: () => [], linesOf: () => [], ensureLoaded: async () => undefined } },
      provideTranslateService({}),
      providePatchDates(),
      { provide: CodexService, useValue: { ...makeCodexServiceStub(payload), ...svc } },
      {
        provide: ActivatedRoute,
        useValue: {
          paramMap: of(convertToParamMap({ kind, className })),
          snapshot: {
            paramMap: convertToParamMap({ kind, className }),
            queryParamMap: convertToParamMap({}),
          },
        },
      },
      {
        provide: HangarService,
        useValue: {
          roleLoadouts: signal([]),
          error: signal(null),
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
      { provide: AccountPrefsService, useValue: { prefs: signal(null), value: () => undefined, set: () => undefined } as unknown as Partial<AccountPrefsService> },
      { provide: RoleService, useValue: { isAdmin: signal(false) } as unknown as Partial<RoleService> },
      {
        provide: ShipSkinsService,
        useValue: {
          listSkins: async () => ({ skins, error: false }),
          assetUrl: (path: string | null) => path,
        } as Partial<ShipSkinsService>,
      },
      { provide: UexShopService, useValue: { whereToBuy: async () => [], whereToBuyShip: async () => [] } as Partial<UexShopService> },
      // No 3D package lookups against the real Supabase from a spec.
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
}

describe('CodexDetailComponent — ship load skeleton', () => {
  it('shows page header + holodeck skeleton while the ship loads, then replaces it with the stage', async () => {
    let release!: () => void;
    const stub = makeCodexServiceStub(NOMAD_PAYLOAD);
    const getDetail: CodexService['getDetail'] = (kind, className) =>
      new Promise((r) => { release = () => r(stub.getDetail!(kind, className)); });
    configureSetup('ship', [], NOMAD_PAYLOAD, { getDetail });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-page-header')).not.toBeNull();
    expect(el.querySelector('.skel-stage .skel-ring')).not.toBeNull();
    expect(el.querySelector('.skel-stage .skel-scan')).not.toBeNull();
    expect(el.querySelector('.skel-stage')?.getAttribute('role')).toBe('status');
    expect(el.querySelector('.skel-card')).toBeNull();
    release();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.skel-stage')).toBeNull();
    expect(el.querySelector('sc-codex-holo-stage')).not.toBeNull();
  });

  it('keeps the stage up and dims it while the next ship loads (no skeleton on a ship switch)', async () => {
    let release!: () => void;
    let calls = 0;
    const stub = makeCodexServiceStub(NOMAD_PAYLOAD);
    const getDetail: CodexService['getDetail'] = (kind, className) =>
      ++calls === 1
        ? stub.getDetail!(kind, className)
        : new Promise((r) => { release = () => r(stub.getDetail!(kind, className)); });
    configureSetup('ship', [], NOMAD_PAYLOAD, { getDetail });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-codex-holo-stage')).not.toBeNull();
    const stageBefore = el.querySelector('sc-codex-holo-stage');

    void (fixture.componentInstance as unknown as { load(k: string, c: string): Promise<void> }).load('ship', 'OTHER_SHIP');
    fixture.detectChanges();
    expect(el.querySelector('.skel-stage')).toBeNull();
    expect(el.querySelector('sc-codex-holo-stage')).toBe(stageBefore);
    expect(fixture.componentInstance.holdStage()).toBe(true);
    expect(fixture.componentInstance.holoStageOn()).toBe(true);

    release();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.componentInstance.holdStage()).toBe(false);
    expect(el.querySelector('.skel-stage')).toBeNull();
  });

  it('lifts the dim once the next ship is in, before the best-effort silhouette wait ends', async () => {
    let release!: () => void;
    let calls = 0;
    const stub = makeCodexServiceStub(NOMAD_PAYLOAD);
    const getDetail: CodexService['getDetail'] = (kind, className) =>
      ++calls === 1
        ? stub.getDetail!(kind, className)
        : new Promise((r) => { release = () => r(stub.getDetail!(kind, className)); });
    configureSetup('ship', [], NOMAD_PAYLOAD, { getDetail, silhouette: () => new Promise(() => undefined) } as Partial<CodexService>);
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const c = fixture.componentInstance;
    void (c as unknown as { load(k: string, c: string): Promise<void> }).load('ship', 'OTHER_SHIP');
    expect(c.holdDim()).toBe(true);
    release();
    await vi.waitFor(() => expect(c.holdDim()).toBe(false));
    expect(c.holdStage()).toBe(true);
    expect(c.holoStageOn()).toBe(true);
  });

  it('draws the real silhouette inside the stage skeleton (no backdrop) while a ship with a silhouette loads', async () => {
    configureSetup('ship', [], NOMAD_PAYLOAD, { getDetail: () => new Promise(() => undefined) });
    TestBed.overrideProvider(SilThumbsService, {
      useValue: {
        request: () => undefined,
        thumbOf: () => ({ viewBox: '0 0 100 40', path: 'M0 20 L100 20 L50 0 Z', transform: '' }),
      } as Partial<SilThumbsService>,
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    fixture.detectChanges();
    const stage = fixture.nativeElement.querySelector('.skel-stage.arrival') as HTMLElement;
    expect(stage).not.toBeNull();
    expect(stage.getAttribute('role')).toBe('status');
    expect(stage.querySelector('sc-ship-arrival svg path.outline')).not.toBeNull();
    expect(stage.querySelector('.sun, .star, .streak, .flash, canvas, img')).toBeNull();
    // The same skeleton box as before the silhouette was known: its ring and scan line stay, the hull joins them.
    expect(Array.from(stage.querySelectorAll('i')).map((i) => i.className)).toEqual(['skel-ring', 'skel-scan']);
  });

  it('keeps the stage skeleton when the ship has no silhouette', async () => {
    configureSetup('ship', [], NOMAD_PAYLOAD, { getDetail: () => new Promise(() => undefined) });
    TestBed.overrideProvider(SilThumbsService, {
      useValue: { request: () => undefined, thumbOf: () => null } as Partial<SilThumbsService>,
    });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-ship-arrival')).toBeNull();
    expect(el.querySelector('.skel-stage .skel-ring')).not.toBeNull();
  });

  it('shows the reserved item skeleton (no ship stage) for non-ship kinds', async () => {
    const stub = makeCodexServiceStub(NOMAD_PAYLOAD);
    configureSetup('weapon', [], NOMAD_PAYLOAD, { getDetail: () => new Promise(() => undefined) });
    await TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    fixture.detectChanges();
    expect(stub).toBeTruthy();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.skel-stage')).toBeNull();
    // Item pages hold the final panel heights while loading, so the late shell does not shift the page (mobile CLS).
    expect(el.querySelector('sc-skeleton.item-skel')).not.toBeNull();
    expect(el.querySelector('.detail-page.reserve')).not.toBeNull();
  });
});

describe('CodexDetailComponent — ship deck list (#796)', () => {
  // The classic view's Analyse card (the Holotable gets the same groups).
  const classic = async (fixture: ComponentFixture<CodexDetailComponent>) => {
    fixture.componentInstance.holoView.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const deckRow = (el: HTMLElement): string | null => {
    const dt = Array.from(el.querySelectorAll('dl.fact-grid dt')).find((n) => n.textContent?.trim() === 'codex.hull.decks');
    return dt ? (dt.nextElementSibling?.textContent ?? '').trim() : null;
  };

  it('renders the decks bottom-up in the hull facts, from the payload the page already loaded', async () => {
    const payload = {
      ...NOMAD_PAYLOAD,
      decks: [
        { key: 'Nomad_Upper_Deck', name: { en: 'Upper Deck', de: null }, order: 1 },
        { key: 'Nomad_Lower_Deck', name: null, order: 0 },
      ],
    } as ShipPayload;
    const fixture = await setup('ship', [], payload);
    expect(deckRow(await classic(fixture))).toBe('Lower Deck · Upper Deck');
  });

  it('renders no Decks row for a ship without decks', async () => {
    const fixture = await setup('ship');
    const el = await classic(fixture);
    expect(el.querySelector('dl.fact-grid')).not.toBeNull();
    expect(deckRow(el)).toBeNull();
  });
});

describe('CodexDetailComponent — ship classic Hardpoints card (#447)', () => {
  const port = (i: number): CodexItemPort => ({
    parentClassName: 'CNOU_Nomad', parentKind: 'ship', portName: `hardpoint_weapon_${i}`, minSize: 1, maxSize: 2,
    types: ['WeaponGun'], flags: [], portIndex: i, helperName: null, position: null, rotation: null,
  });
  const classicWithPorts = async () => {
    const fixture = await setup('ship');
    const cmp = fixture.componentInstance;
    cmp.holoView.set(false);
    cmp.detail.update((d) => (d ? { ...d, ports: [port(0), port(1), port(2)] } : d));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  };
  const tog = (el: HTMLElement) => el.querySelector('section.hp-card > h2 > button.fold-tog') as HTMLButtonElement;

  it('starts folded to its heading row and unfolds with count, hint and list', async () => {
    const fixture = await classicWithPorts();
    const el = fixture.nativeElement as HTMLElement;
    const card = el.querySelector('section.hp-card') as HTMLElement;
    expect(tog(el).getAttribute('aria-expanded')).toBe('false');
    expect((el.querySelector('#' + tog(el).getAttribute('aria-controls')) as HTMLElement).hidden).toBe(true);
    expect(card.querySelector('sc-codex-port-list, .ct, sc-hint-tip')).toBeNull();

    tog(el).click();
    fixture.detectChanges();
    expect(tog(el).getAttribute('aria-expanded')).toBe('true');
    expect(card.querySelector('sc-codex-port-list')).not.toBeNull();
    expect(card.querySelector('.ct')?.textContent?.trim()).toBe('3');
    expect(card.querySelector('sc-hint-tip')).not.toBeNull();
  });

  it('folds the Feste Hardpoints card the same way: heading row alone until unfolded', async () => {
    const fixture = await classicWithPorts();
    const el = fixture.nativeElement as HTMLElement;
    const card = el.querySelector('section.col-loadout-tail') as HTMLElement;
    expect(card).not.toBeNull();
    const fixedTog = () => card.querySelector('h2 > button.fold-tog') as HTMLButtonElement;
    expect(fixedTog().getAttribute('aria-expanded')).toBe('false');
    expect((el.querySelector('#' + fixedTog().getAttribute('aria-controls')) as HTMLElement).hidden).toBe(true);
    expect(card.querySelector('sc-codex-hardpoint-layout, .col-head .n, .ghost-toggle')).toBeNull();

    fixedTog().click();
    fixture.detectChanges();
    expect(fixedTog().getAttribute('aria-expanded')).toBe('true');
    expect(card.querySelector('sc-codex-hardpoint-layout')).not.toBeNull();
    expect(card.querySelector('.col-head .n')?.textContent?.trim()).toBe(String(fixture.componentInstance.tailModuleCount()));

    fixedTog().click();
    fixture.detectChanges();
    expect(fixedTog().getAttribute('aria-expanded')).toBe('false');
    expect(card.querySelector('sc-codex-hardpoint-layout')).toBeNull();
  });

  it('closes the page: Hardpoints, then Feste Hardpoints, then the data sheet', async () => {
    const fixture = await classicWithPorts();
    const el = fixture.nativeElement as HTMLElement;
    const order = Array.from(el.querySelectorAll('section.hp-card, .col-loadout-tail, sc-codex-spec-sheet'));
    expect(order.map((n) => n.matches('section.hp-card') ? 'hp' : n.matches('.col-loadout-tail') ? 'fixed' : 'sheet'))
      .toEqual(['hp', 'fixed', 'sheet']);
    expect(el.querySelectorAll('sc-codex-spec-sheet').length).toBe(1);
  });
});

describe('CodexDetailComponent — ship kind (Nomad fixture)', () => {
  let fixture: ComponentFixture<CodexDetailComponent>;

  beforeEach(async () => {
    fixture = await setup('ship');
  });


  it('states the role once — in the eyebrow beside the maker, not also as a chip', () => {
    const el: HTMLElement = fixture.nativeElement;
    const eyebrow = el.querySelector('.hero.stage .mfr')?.textContent?.trim() ?? '';
    const chips = Array.from(el.querySelectorAll('.hero.stage .hchip')).map((c) =>
      c.textContent?.trim(),
    );
    // Whatever role the fixture carries, it belongs to the eyebrow line.
    if (eyebrow.includes(' · ')) {
      const role = eyebrow.split(' · ').slice(1).join(' · ');
      expect(role.length).toBeGreaterThan(0);
      expect(chips).not.toContain(role);
    }
  });


  it('keeps the hangar control above the picture, not on it (#239)', async () => {
    // The hangar row belongs to the kill-switch view; the live page heads the ship with its own strip.
    TestBed.resetTestingModule();
    useBeta({ shell: false });
    fixture = await setup('ship');
    // The stage is the CLASSIC view; the Holotable is the default.
    fixture.componentInstance.holoView.set(false);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('header.hero.stage')).toBeTruthy();
    expect(el.querySelector('.hero.stage sc-hangar-picker')).toBeNull();
    // A row of its own above the masthead grid (#335), so the picture and the
    // Einordnung beside it start on one top line.
    expect(el.querySelector('.hero-stack > .stage-top')).toBeNull();
    const top = el.querySelector('.stage-top') as HTMLElement;
    expect(top).toBeTruthy();
    expect(top.nextElementSibling?.matches('.m-top.ship-mode')).toBe(true);
    // The picture and the ownership card share one box (#334: the 3D overlay covers both).
    const stack = el.querySelector('.m-top.ship-mode > .hero-stack') as HTMLElement;
    expect(stack.firstElementChild?.matches('.hero-pair')).toBe(true);
    expect(stack.firstElementChild?.firstElementChild?.matches('header.hero.stage')).toBe(true);
    // Same functions as before: the button is an anchor into the hangar.
    const btn = top.querySelector('sc-hangar-picker a.picker-btn') as HTMLAnchorElement;
    expect(btn?.getAttribute('href')).toContain('hangar');
  });

  // ── decision 1 (hard constraint): the two tank figures survived the move ──

  it('carries quantum fuel and hydrogen into the Analyse card', () => {
    const groups = fixture.componentInstance.shipFactGroups();
    const systems = groups.find((g) => g.titleKey === 'codex.analysis.ship.systems');
    const labels = systems?.rows.map((r) => r.labelKey) ?? [];
    expect(labels).toContain('codex.detail.quantumFuel');
    expect(labels).toContain('codex.detail.fuelCapacity');
  });

  // ── decision 3: the "Rumpf & Flug" block, and the two-masses bug with it ──

  it('no longer renders the Rumpf & Flug block', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.hull-grid')).toBeNull();
    expect(el.textContent).not.toContain('codex.hull.title');
  });

  it('keeps the "no flight data at all" sentence the deleted block owned', () => {
    const groups = fixture.componentInstance.shipFactGroups();
    const flight = groups.find((g) => g.titleKey === 'codex.analysis.ship.flightPerformance');
    // The Nomad fixture HAS flight data, so the note must stay silent here.
    expect(flight?.note).toBeNull();
    expect(flight?.rows.length).toBe(6);
  });

  // ── the concept's page skeleton ──────────────────────────────────────────
  // #t1 draws crumbrow > m-top > m-kpis > m-mission > m-cols, and #f1/#h1
  // close m-wrap with the dock. Nothing may wedge between the masthead and
  // the KPI strip: the strip is the sticky one, and every block placed above
  // it pushes the page's only live feedback channel further down. Anything
  // this app adds beyond the concept goes BELOW m-cols.
});

// ── feedback 140dfb7e: the census must agree with the loadout column ───────

/**
 * The Nomad as the admin sees it: three gun mounts plus a tractor beam that
 * the generic port classifier used to count as a fourth "weapon", and two
 * MSD-442 racks carrying four missiles each.
 */
const NOMAD_ARMED_PAYLOAD: ShipPayload = {
  ...NOMAD_PAYLOAD,
  defaultLoadout: [
    ...(NOMAD_PAYLOAD.defaultLoadout ?? []),
    { itemPortName: 'hardpoint_weapon_top_right', entityClassName: 'KLWE_LaserRepeater_S3_SCItem' },
    { itemPortName: 'hardpoint_weapon_bottom', entityClassName: 'KLWE_LaserRepeater_S3_SCItem' },
    { itemPortName: 'hardpoint_tractor_beam', entityClassName: 'CNOU_Nomad_TractorBeam' },
    ...(['left', 'right'] as const).map((side) => ({
      itemPortName: `hardpoint_missile_rack_${side}`,
      entityClassName: 'MSD_442_SCItem',
      entries: [1, 2, 3, 4].map((n) => ({
        itemPortName: `missile_slot_${n}`,
        entityClassName: 'MSD_442_Missile_SCItem',
      })),
    })),
  ],
};

describe('CodexDetailComponent — stage census (feedback 140dfb7e)', () => {
  let fixture: ComponentFixture<CodexDetailComponent>;

  beforeEach(async () => {
    fixture = await setup('ship', [], NOMAD_ARMED_PAYLOAD);
  });

  it('counts three weapon slots, not four: the tractor beam is airframe', () => {
    const chips = fixture.componentInstance.stageCounts();
    const weapons = chips.find((c) => c.group === 'weapons');
    expect(weapons?.count).toBe(3);
    // …which is exactly what the armament block says.
    const block = fixture.componentInstance.moduleSections().find((s) => s.section === 'weapons');
    expect(block?.slots.length).toBe(3);
  });

  it('counts the missiles the racks carry and names the rack count as detail', () => {
    const missiles = fixture.componentInstance.stageCounts().find((c) => c.group === 'missiles');
    expect(missiles?.count).toBe(8);
    expect(missiles?.labelKey).toBe('codex.moduleSection.missiles');
    expect(missiles?.detailKey).toBe('codex.detail.stageLaunchers');
    expect(missiles?.detailCount).toBe(2);
    expect(holoStage(fixture).stageCounts()).toEqual(fixture.componentInstance.stageCounts());
  });

});

describe('CodexDetailComponent — stage census, racks without a nested fit', () => {
  it('falls back to the rack count when the extract names no missile', async () => {
    // Same hull, racks without nested entries: "unknown", never "empty".
    const racksOnly: ShipPayload = {
      ...NOMAD_ARMED_PAYLOAD,
      defaultLoadout: (NOMAD_ARMED_PAYLOAD.defaultLoadout ?? []).map((e) =>
        e.itemPortName?.startsWith('hardpoint_missile_rack') ? { ...e, entries: undefined } : e,
      ),
    };
    const fx = await setup('ship', [], racksOnly);
    const missiles = fx.componentInstance.stageCounts().find((c) => c.group === 'missiles');
    expect(missiles?.count).toBe(2);
    expect(missiles?.labelKey).toBe('codex.detail.stageMissileRacks');
    expect(missiles?.detailKey).toBeNull();
  });
});

// ── feedback #235: "Raketen auch zusammenfassend machen … wie bei der
// Bewaffnung" — two racks that CIG names with distinct per-side class names
// (`_Left` / `_Right`, verbatim from the 4.9.0 Nomad extract) must still
// collapse into one grouped row, the way two identical gimbal mounts do.
const NOMAD_SIDED_RACKS_PAYLOAD: ShipPayload = {
  ...NOMAD_PAYLOAD,
  defaultLoadout: [
    ...(NOMAD_PAYLOAD.defaultLoadout ?? []),
    ...(['Left', 'Right'] as const).map((side) => ({
      itemPortName: `hardpoint_missile_rack_${side.toLowerCase()}`,
      entityClassName: `MRCK_S04_CNOU_Quad_S02_${side}`,
    })),
  ],
};

describe('CodexDetailComponent — missile rack grouping (feedback #235)', () => {
  // The Holotisch builds an open block's rows when it nears the viewport (@defer on viewport); the stub reports every block visible.
  const RealIO = globalThis.IntersectionObserver;
  beforeEach(() => {
    globalThis.IntersectionObserver = class {
      constructor(private readonly cb: IntersectionObserverCallback) {}
      observe(target: Element): void {
        setTimeout(() => this.cb([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver));
      }
      unobserve(): void {}
      disconnect(): void {}
      takeRecords(): IntersectionObserverEntry[] { return []; }
    } as unknown as typeof IntersectionObserver;
  });
  afterEach(() => { globalThis.IntersectionObserver = RealIO; });
  it('groups two racks with per-side class names into one row, like the weapons', async () => {
    const fixture = await setup('ship', [], NOMAD_SIDED_RACKS_PAYLOAD);
    const missiles = fixture.componentInstance
      .moduleSections()
      .find((s) => s.section === 'missiles');
    // Two hardpoints, but ONE group key — the row-collapsing the layout
    // component runs on `groupKey` therefore folds them into a single row.
    expect(missiles?.slots.length).toBe(2);
    const keys = new Set(missiles?.slots.map((s) => s.groupKey));
    expect(keys.size).toBe(1);
    const el: HTMLElement = fixture.nativeElement;
    // The Holotisch defers an open block's rows until it nears the viewport (@defer on viewport).
    const rows = () => el.querySelectorAll('sc-codex-hardpoint-layout .mod-sec[data-sec="missiles"] li.slot');
    await vi.waitFor(() => { fixture.detectChanges(); expect(rows().length).toBe(1); });
  });

  it('still keeps two DIFFERENT racks apart', async () => {
    const mixed: ShipPayload = {
      ...NOMAD_SIDED_RACKS_PAYLOAD,
      defaultLoadout: (NOMAD_SIDED_RACKS_PAYLOAD.defaultLoadout ?? []).map((e) =>
        e.itemPortName === 'hardpoint_missile_rack_right'
          ? { ...e, entityClassName: 'MRCK_S02_Different_Rack' }
          : e,
      ),
    };
    const fixture = await setup('ship', [], mixed);
    const missiles = fixture.componentInstance
      .moduleSections()
      .find((s) => s.section === 'missiles');
    const keys = new Set(missiles?.slots.map((s) => s.groupKey));
    expect(keys.size).toBe(2);
  });
});

describe('CodexDetailComponent — weapon kind (legacy regions)', () => {
  let fixture: ComponentFixture<CodexDetailComponent>;

  beforeEach(async () => {
    fixture = await setup('weapon');
  });

  it('does not render the ship-only masthead/mission-bar regions', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-codex-rank-card')).toBeNull();
    expect(el.querySelector('.mission-draft-bar')).toBeNull();
  });

  it('renders the legacy detail block', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.detail-page')).toBeTruthy();
  });
});

describe('CodexDetailComponent — armour hero icon (part glyph)', () => {
  it("passes the item's attach type to the hero icon (part glyph, not the generic item box)", async () => {
    const fixture = await setup('weapon', [], NOMAD_PAYLOAD, {
      silhouette: async () => null,
      getDetail: async () => ({
        classNameSlug: 'rsi_legs_01',
        kind: 'item',
        row: { attach_type: 'Char_Armor_Legs' },
        payload: {},
        ports: [],
        strings: [],
      }),
    });
    const el: HTMLElement = fixture.nativeElement;
    const icon = el.querySelector('.hero-icon path, sc-codex-item-stage .ico path')!;
    // armorLegs' glyph path (codex-category-icon.component.ts) — distinct from
    // the generic 'item' box, which is what a missing attachType binding renders.
    expect(icon.getAttribute('d')).toContain('M7.5 3.5 H16.5');
  });
});

describe('CodexDetailComponent — missile on the item stage', () => {
  beforeEach(() => localStorage.setItem('sc.codex.itemView', 'holo'));
  afterEach(() => localStorage.removeItem('sc.codex.itemView'));
  it('renders the holotable item stage with the missile values and rank, not the classic hero', async () => {
    const fixture = await setup('weapon', [], NOMAD_PAYLOAD, {
      silhouette: async () => null,
      getMissileCohort: async () => [],
      getDetail: async () => ({
        classNameSlug: 'misl_s02_ir_novp_rattler',
        kind: 'component',
        row: { attach_type: 'Missile', size: 2 },
        payload: {},
        ports: [],
        strings: [],
      }),
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.item-page sc-codex-item-stage')).not.toBeNull();
    expect(el.querySelector('header.hero')).toBeNull();
    expect(el.querySelector('.sh-pane sc-codex-rank-card')).not.toBeNull();
    // R5 (G1): the panel carries the two stations, one under the other, in place of the former ownership card.
    const stations = el.querySelector('.it-path sc-codex-own-stations sc-item-path.ip-primary');
    expect(stations, 'the two stations at the top of the item panel').not.toBeNull();
    expect(stations!.classList).toContain('ip-stacked');
    expect(Array.from(stations!.querySelectorAll('[data-station]')).map((x) => x.getAttribute('data-station'))).toEqual(['wish', 'own']);
  });
});

describe('CodexDetailComponent — crafting recipe (#187)', () => {
  beforeEach(() => localStorage.setItem('sc.codex.itemView', 'holo'));
  afterEach(() => localStorage.removeItem('sc.codex.itemView'));
  const BP = 'BP_CRAFT_KLWE_LaserRepeater_S3';
  const ingredient = (ingredientIndex: number, ingredientClassName: string, quantity: number) => ({
    blueprintClassName: BP,
    ingredientIndex,
    ingredientClassName,
    quantity,
    minQuality: 0,
    role: 'FRAME',
    nameLocalized: null,
    entityKind: null,
  });
  // SCU amounts as codex_blueprint_ingredients stores them: 32-bit floats.
  const RECIPE: BlueprintDetail = {
    classNameSlug: BP,
    row: { class_name: BP, craft_time_seconds: 90 },
    ingredients: [
      ingredient(0, 'Aluminum', 0.20000000298023224),
      ingredient(1, 'Gold', 0.014999999664723873),
      ingredient(2, 'Iron', 15),
    ],
  };

  it('prints each material amount in SCU without the float noise', async () => {
    const fixture = await setup('weapon', [], NOMAD_PAYLOAD, { getCraftingRecipe: async () => RECIPE });
    // The recipe lives behind the "Bezug" tab of the item page.
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('#dt-tab-bezug')!.click();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const section = Array.from(el.querySelectorAll('section')).find((s) =>
      s.querySelector('h2')?.textContent?.includes('codex.detail.craftedFrom'),
    );
    expect(section, 'recipe section').toBeTruthy();
    const amounts = Array.from(section!.querySelectorAll('.compat-meta .chip:not(.subtle)')).map((c) =>
      c.textContent!.trim(),
    );
    expect(amounts).toEqual(['0.2 SCU', '0.015 SCU', '15 SCU']);
  });

  it('names CIG slots in words and shows only a real quality floor, on the 0–1000 scale — as the blueprint page does', async () => {
    const recipe: BlueprintDetail = {
      ...RECIPE,
      ingredients: [
        { ...ingredient(0, 'Titanium', 2), role: 'SUBSTRATE', minQuality: 900 },
        { ...ingredient(1, 'Agricium', 0.36000001430511475), role: 'BARREL:', minQuality: 1 },
        { ...ingredient(2, 'Iron', 0.2), role: 'PROTECTIVE SHEATHING', minQuality: 0 },
      ],
    };
    const fixture = await setup('weapon', [], NOMAD_PAYLOAD, { getCraftingRecipe: async () => recipe });
    // The recipe lives behind the "Bezug" tab of the item page.
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('#dt-tab-bezug')!.click();
    fixture.detectChanges();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { codex: { detail: { minQuality: 'min. quality {{value}}' } } });
    translate.use('en');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const section = Array.from(el.querySelectorAll('section')).find((s) =>
      s.querySelector('h2')?.textContent?.includes('codex.detail.craftedFrom'),
    );
    expect(section, 'recipe section').toBeTruthy();
    const chips = Array.from(section!.querySelectorAll('.compat-list li')).map((li) =>
      Array.from(li.querySelectorAll('.chip')).map((c) => c.textContent!.trim()),
    );
    expect(chips).toEqual([
      ['Substrate', '2 SCU', 'min. quality 900 / 1,000'],
      ['Barrel', '0.36 SCU'],
      ['Protective Sheathing', '0.2 SCU'],
    ]);
  });
});

describe('CodexDetailComponent — crafting quality', () => {
  const STOCK = 'KLWE_LaserRepeater_S3_SCItem';
  const PORT = NOMAD_PAYLOAD.defaultLoadout!.find((e) => e.entityClassName === STOCK)!.itemPortName!;
  const KEY = 'sc.craftQuality.cnou_nomad';
  // The swap mirrors its draft into localStorage; left behind it opens in the next spec.
  afterEach(() => [KEY, 'scc-codex-loadout:v1'].forEach((k) => localStorage.removeItem(k)));

  it('gives a value saved per port to the stock gun there, and leaves it with that gun on a swap', async () => {
    localStorage.setItem(KEY, JSON.stringify({ [PORT]: [900] }));
    const recipe = {
      raw: { blueprint: { tiers: [{ recipe: { costs: { mandatoryCost: { options: [{
        nameInfo: { debugName: 'EMITTER' },
        context: [{ gameplayPropertyModifiers: { gameplayPropertyModifiers: [{
          gameplayPropertyRecord: { _RecordName_: 'CraftingGameplayPropertyDef.GPP_Weapon_FireRate' },
          valueRanges: [{ startQuality: 0, endQuality: 1000, modifierAtStart: 0.5, modifierAtEnd: 1.5 }],
        }] } }],
        options: [],
      }] } } } }] } },
    };
    const fixture = await setup('ship', [], NOMAD_PAYLOAD, {
      craftableOutputs: async () => new Map([[STOCK, 'BP_A'], ['BEHR_LaserCannon_S3', 'BP_B']]),
      blueprintPayload: async () => recipe,
      resolveEntities: async () => {
        const all = resolvedEntitiesFrom(NOMAD_POWER_FIXTURE);
        return all.set('BEHR_LaserCannon_S3', { ...all.get(STOCK)!, className: 'BEHR_LaserCannon_S3' });
      },
      getEntityPayloads: async (names) => {
        const all = entityPayloadsFrom(NOMAD_POWER_FIXTURE);
        const gun = all.get(STOCK)!;
        for (const className of [STOCK, 'BEHR_LaserCannon_S3']) {
          if (names.includes(className)) all.set(className, { ...gun, payload: { ...(gun.payload as object), className, weaponParams: { fireRate: 100 } } });
        }
        return all;
      },
    });
    const cmp = fixture.componentInstance;
    cmp.holoView.set(false); // crafting is a classic-view feature
    // The recipe index, then the recipe its stored qualities need.
    for (let i = 0; i < 2; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!))).toEqual([`${PORT}>${STOCK}`]);
    const fireRate = () =>
      (cmp.craftedOccupants().find((o) => o.slotKey === PORT)?.payload as { weaponParams: { fireRate: number } }).weaponParams.fireRate;
    expect(fireRate(), 'the stock gun is crafted').toBeCloseTo(140);
    cmp.onSwapPicked({
      className: 'BEHR_LaserCannon_S3',
      target: { port: 'Weapon', count: 1, className: STOCK, kind: 'weapon', name: null, size: 3, rawPorts: [PORT] } as SwapTarget,
    });
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    expect((cmp.craftedOccupants().find((o) => o.slotKey === PORT)?.payload as { className: string }).className).toBe('BEHR_LaserCannon_S3');
    expect(fireRate(), 'the other gun is not').toBe(100);
    expect(Object.keys(JSON.parse(localStorage.getItem(KEY)!)), 'the value stays with its gun').toEqual([`${PORT}>${STOCK}`]);
  });
});

describe('CodexDetailComponent — stale follow-up answers', () => {
  it('keeps a late recipe of an earlier load off the page', async () => {
    // A quick livery switch re-enters load(); the first load's recipe read
    // answering last used to paint the previous entity's recipe.
    let releaseFirst!: (bp: BlueprintDetail | null) => void;
    let calls = 0;
    const getCraftingRecipe: CodexService['getCraftingRecipe'] = () => {
      calls++;
      if (calls === 1) return new Promise<BlueprintDetail | null>((r) => (releaseFirst = r));
      return Promise.resolve({ classNameSlug: 'BP_NEW', row: {}, ingredients: [] } as unknown as BlueprintDetail);
    };
    const fixture = await setup('weapon', [], NOMAD_PAYLOAD, { getCraftingRecipe });
    const cmp = fixture.componentInstance;

    cmp.retryLoad();
    await fixture.whenStable();
    expect(cmp.recipe()?.classNameSlug).toBe('BP_NEW');

    releaseFirst({ classNameSlug: 'BP_OLD', row: {}, ingredients: [] } as unknown as BlueprintDetail);
    await fixture.whenStable();
    expect(cmp.recipe()?.classNameSlug).toBe('BP_NEW');
  });
});

describe('CodexDetailComponent — failed load (non-ship archive pages)', () => {
  it('offers a retry on the error card, and the retry loads the entry', async () => {
    let calls = 0;
    const stub = makeCodexServiceStub(NOMAD_PAYLOAD);
    const getDetail: CodexService['getDetail'] = async (kind, className) => {
      calls++;
      if (calls === 1) throw new Error('network down');
      return stub.getDetail!(kind, className);
    };
    const fixture = await setup('weapon', [], NOMAD_PAYLOAD, { getDetail });
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelector('.err')?.textContent).toContain('errors.generic');
    expect(el.querySelector('.err')?.textContent).not.toContain('network down');
    (el.querySelector('.err .retry') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(calls).toBe(2);
    expect(el.querySelector('.err')).toBeNull();
    expect(fixture.componentInstance.detail()?.classNameSlug).toBe('klwe_laserrepeater_s3');
  });
});

// ── D16 Schritt 6 (AUD-062): characterisation of codex-detail ────────────────
// These cases pin the page's CURRENT rendered behaviour through the DOM and
// the public methods only, so D17 (splitting codex-detail.component.ts) can
// prove the split changed nothing. Do not reach for private members here.

const WEAPON_PORT: CodexItemPort = {
  parentClassName: 'KLWE_LaserRepeater_S3_SCItem',
  parentKind: 'weapon',
  portName: 'magazine_attach',
  minSize: 1,
  maxSize: 2,
  types: ['WeaponAttachment'],
  flags: [],
  portIndex: 0,
  helperName: null,
  position: null,
  rotation: null,
};

/** The Nomad's first weapon hardpoint as a codex port, so a draft on it is saveable. */
const NOMAD_GUN_PORT: CodexItemPort = {
  ...WEAPON_PORT,
  parentClassName: 'CNOU_Nomad',
  parentKind: 'ship',
  portName: 'hardpoint_weapon_top_left',
  minSize: 3,
  maxSize: 3,
  types: ['WeaponGun'],
};

function skinRow(classNameSlug: string, nameLocalized: string): CodexListRow {
  return {
    classNameSlug,
    nameLocalized,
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
    payload: null,
    blueprintCategory: null,
    blueprintTier: null,
    craftTimeSec: null,
  };
}

interface CharacterisationOpts {
  params: { kind: string; className: string };
  svc?: Partial<CodexService>;
  hangar?: Partial<HangarService>;
  user?: { id: string } | null;
  shipLinks?: Partial<ShipLinkService>;
  forkGuard?: Partial<CodexHoloForkGuard>;
}

async function setupCharacterisation(opts: CharacterisationOpts): Promise<ComponentFixture<CodexDetailComponent>> {
  configureCharacterisation(opts);
  await TestBed.compileComponents();
  const fixture = TestBed.createComponent(CodexDetailComponent);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

function configureCharacterisation(opts: CharacterisationOpts): void {
  const params = convertToParamMap(opts.params);
  TestBed.configureTestingModule({
    imports: [CodexDetailComponent],
    providers: [
      fakeSupabase().provider,
      provideNoShipBlueprints(),
      provideRouter([]),
      { provide: ItemPathService, useValue: fakeItemPath() }, { provide: HqItemMarksService, useValue: fakeItemMarks() },
      { provide: NachschubService, useValue: { active: () => [], linesOf: () => [], ensureLoaded: async () => undefined } },
      provideTranslateService({}),
      providePatchDates(),
      { provide: CodexService, useValue: { ...makeCodexServiceStub(NOMAD_PAYLOAD), ...opts.svc } },
      {
        provide: ActivatedRoute,
        useValue: {
          paramMap: of(params),
          snapshot: { paramMap: params, queryParamMap: convertToParamMap({}) },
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
          error: signal(null),
          ...opts.hangar,
        } as Partial<HangarService>,
      },
      { provide: AuthService, useValue: { user: signal(opts.user ?? null) } as unknown as Partial<AuthService> },
      { provide: AccountPrefsService, useValue: { prefs: signal(null), value: () => undefined, set: () => undefined } as unknown as Partial<AccountPrefsService> },
      {
        provide: RoleService,
        useValue: { isAdmin: signal(false), isCollaborator: signal(false) } as unknown as Partial<RoleService>,
      },
      {
        provide: ShipSkinsService,
        useValue: {
          listSkins: async () => ({ skins: [], error: false }),
          assetUrl: (path: string | null) => path,
        } as Partial<ShipSkinsService>,
      },
      { provide: UexShopService, useValue: { whereToBuy: async () => [], whereToBuyShip: async () => [] } as Partial<UexShopService> },
      // No 3D package lookups against the real Supabase from a spec.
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
          saving: signal(false),
          loadForShip: async () => undefined,
          ...opts.shipLinks,
        } as unknown as Partial<ShipLinkService>,
      },
      ...(opts.forkGuard ? [{ provide: CodexHoloForkGuard, useValue: opts.forkGuard }] : []),
    ],
  });
}

/** The weapon stub's detail, with one expandable port. */
function weaponDetailWithPort(): CodexService['getDetail'] {
  const base = makeCodexServiceStub(NOMAD_PAYLOAD).getDetail!;
  return async (kind, className) => {
    const d = await base(kind, className);
    return d ? { ...d, ports: [WEAPON_PORT] } : d;
  };
}

/** The ship stub's detail, with the first weapon hardpoint as a joinable port. */
function shipDetailWithGunPort(): CodexService['getDetail'] {
  const base = makeCodexServiceStub(NOMAD_PAYLOAD).getDetail!;
  return async (kind, className) => {
    const d = await base(kind, className);
    return d ? { ...d, ports: [NOMAD_GUN_PORT] } : d;
  };
}

describe('CodexDetailComponent — characterisation (D16 step 6, safety net for D17)', () => {
  // A draft on the ship mirrors itself into localStorage; never leak it into the next case.
  // Cleared before as well: a spec elsewhere (random order) may leave one behind.
  beforeEach(() => localStorage.removeItem(LOCAL_DRAFT_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(LOCAL_DRAFT_STORAGE_KEY));

  describe('invalid route', () => {
    it('names an unknown category in the not-found state (h1, line, way back) and offers no retry', async () => {
      const getDetail = vi.fn().mockName('getDetail');
      const fixture = await setupCharacterisation({
        params: { kind: 'foo', className: 'x' },
        svc: { getDetail },
      });
      const el: HTMLElement = fixture.nativeElement;
      const h1 = el.querySelector('sc-not-found h1');
      expect(h1, 'not-found heading rendered').not.toBeNull();
      expect(h1!.textContent).toContain('codex.detail.notFoundPage.title');
      expect(el.querySelector('sc-not-found')!.textContent).toContain('codex.detail.invalidRoute');
      expect(el.querySelector('sc-not-found a.nf-back')?.getAttribute('href')).toContain('/codex');
      expect(el.querySelector('.err')).toBeNull();
      expect(getDetail).not.toHaveBeenCalled();
      expect(fixture.componentInstance.canRetry()).toBe(false);
    });
  });

  describe('unknown entry (AUD-L17)', () => {
    it('renders a not-found state with an h1 and a real anchor back to the kind index when the read finds no row', async () => {
      const getDetail = vi.fn().mockName('getDetail').mockResolvedValue(null);
      const fixture = await setupCharacterisation({
        params: { kind: 'ship', className: 'NOPE_Ship' },
        svc: { getDetail },
      });
      const el: HTMLElement = fixture.nativeElement;
      const h1s = el.querySelectorAll('h1');
      expect(h1s.length).toBe(1);
      expect(h1s[0].textContent).toContain('codex.detail.notFoundPage.title');
      const back = el.querySelector('a.nf-back') as HTMLAnchorElement | null;
      expect(back, 'way back is an anchor').not.toBeNull();
      expect(back!.getAttribute('href')).toContain('/codex/index');
      expect(el.querySelector('.err')).toBeNull();
    });

    it('keeps the error state with retry when the read itself failed', async () => {
      const getDetail = vi.fn().mockName('getDetail').mockRejectedValue(new Error('network down'));
      const fixture = await setupCharacterisation({
        params: { kind: 'item', className: 'NOPE' },
        svc: { getDetail },
      });
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('sc-not-found')).toBeNull();
      expect(el.querySelector('.err .retry')).not.toBeNull();
    });
  });

  describe('hardpoint compatibility (port fold-out)', () => {
    // The classic Hardpoints card starts folded (#447): unfold it before reaching a port.
    const unfoldHardpoints = (fixture: ComponentFixture<CodexDetailComponent>): HTMLElement => {
      const el: HTMLElement = fixture.nativeElement;
      const tog = el.querySelector('section.block > h2 > button.fold-tog[aria-expanded="false"]') as HTMLButtonElement | null;
      tog?.click();
      fixture.detectChanges();
      return el;
    };
    it('loads the compatible items once on the first open and serves re-opens from the cache', async () => {
      const getCompatibleItems = vi.fn().mockName('getCompatibleItems').mockResolvedValue([
        {
          kind: 'item',
          classNameSlug: 'mag_s1',
          nameLocalized: 'Magazine S1',
          manufacturerCode: 'KLWE',
          size: 1,
          grade: null,
        },
      ]);
      const fixture = await setupCharacterisation({
        params: { kind: 'weapon', className: 'klwe_laserrepeater_s3' },
        svc: { getDetail: weaponDetailWithPort(), getCompatibleItems },
      });
      const el = unfoldHardpoints(fixture);
      const head = el.querySelector('.hp-head') as HTMLButtonElement;
      expect(head, 'expandable port rendered').not.toBeNull();
      expect(head.disabled).toBe(false);
      expect(el.querySelector('.compat')).toBeNull();

      head.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(getCompatibleItems).toHaveBeenCalledTimes(1);
      expect(getCompatibleItems).toHaveBeenCalledWith({ types: ['WeaponAttachment'], minSize: 1, maxSize: 2 });
      expect(el.querySelector('.hp')!.classList).toContain('open');
      const link = el.querySelector('.compat a.compat-link') as HTMLAnchorElement;
      expect(link, 'compatible item is an anchor').not.toBeNull();
      expect(link.getAttribute('href')).toBe('/codex/item/mag_s1');
      expect(el.querySelector('.compat-head')?.textContent).toContain('codex.detail.compatCount');

      // Close, then open again: the answer is cached, no second read.
      head.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.compat')).toBeNull();
      head.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.compat')).not.toBeNull();
      expect(getCompatibleItems).toHaveBeenCalledTimes(1);
    });

    it('shows an error key inline when the compatible-items read fails', async () => {
      const getCompatibleItems = vi.fn().mockName('getCompatibleItems').mockRejectedValue(new Error('boom'));
      const fixture = await setupCharacterisation({
        params: { kind: 'weapon', className: 'klwe_laserrepeater_s3' },
        svc: { getDetail: weaponDetailWithPort(), getCompatibleItems },
      });
      const el = unfoldHardpoints(fixture);
      (el.querySelector('.hp-head') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
      const err = el.querySelector('.compat .err-inline');
      expect(err, 'inline error rendered').not.toBeNull();
      // A translated key, never the raw exception text (D05).
      expect(err!.textContent).toContain('errors.generic');
      expect(err!.textContent).not.toContain('boom');
    });

    it('shows the empty sentence when nothing fits', async () => {
      const fixture = await setupCharacterisation({
        params: { kind: 'weapon', className: 'klwe_laserrepeater_s3' },
        svc: { getDetail: weaponDetailWithPort(), getCompatibleItems: async () => [] },
      });
      const el = unfoldHardpoints(fixture);
      (el.querySelector('.hp-head') as HTMLButtonElement).click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(el.querySelector('.compat')?.textContent).toContain('codex.detail.compatNone');
    });
  });

  describe('saving the loadout draft', () => {
    function hangarStubs(createResult: unknown) {
      return {
        shipByClassName: vi.fn().mockName('shipByClassName').mockReturnValue({ id: 's1' }),
        addShip: vi.fn().mockName('addShip').mockResolvedValue(null),
        listConfigs: vi.fn().mockName('listConfigs').mockResolvedValue([]),
        createConfig: vi.fn().mockName('createConfig').mockResolvedValue(createResult),
        activateConfig: vi.fn().mockName('activateConfig').mockResolvedValue(true),
        updateConfig: vi.fn().mockName('updateConfig').mockImplementation(async (id: string, patch: { loadout: unknown }) => ({ id, loadout: patch.loadout })),
        forkFollowedLoadout: vi.fn().mockName('forkFollowedLoadout').mockResolvedValue(null),
      };
    }

    /** A ship page with a saveable gun port, on the fake clock — call inside `fakeAsync`. */
    function renderDraftPage(createResult: unknown) {
      const hangar = hangarStubs(createResult);
      const ensureEditable = vi.fn().mockName('ensureEditable').mockResolvedValue('own');
      configureCharacterisation({
        params: { kind: 'ship', className: 'cnou_nomad' },
        svc: { getDetail: shipDetailWithGunPort() },
        hangar: hangar as unknown as Partial<HangarService>,
        forkGuard: { ensureEditable } as unknown as Partial<CodexHoloForkGuard>,
      });
      const fixture = renderOnFakeClock();
      // The draft mirrors itself into the URL; keep the test page where it is.
      vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
      return { fixture, hangar, ensureEditable, cmp: fixture.componentInstance };
    }

    /** Runs a save to its end on the fake clock and proves it did end. */
    function save(cmp: CodexDetailComponent): void {
      let settled = false;
      void cmp.saveLoadoutDraft().finally(() => (settled = true));
      flushMicrotasks();
      expect(settled, 'save settled').toBe(true);
    }

    function pickNewGun(cmp: CodexDetailComponent): void {
      const pick: SwapPick = {
        className: 'BEHR_LaserCannon_S3',
        target: {
          port: 'Weapon Top Left',
          count: 1,
          className: 'KLWE_LaserRepeater_S3_SCItem',
          kind: 'weapon',
          name: null,
          size: 3,
          rawPorts: ['hardpoint_weapon_top_left'],
        } as SwapTarget,
      };
      cmp.onSwapPicked(pick);
    }

    it('does nothing while there is nothing saveable', fakeAsync(() => {
      const { cmp, hangar } = renderDraftPage({ id: 'c1', loadout: [], isActive: false });
      save(cmp);
      expect(hangar.shipByClassName).not.toHaveBeenCalled();
      expect(hangar.createConfig).not.toHaveBeenCalled();
      expect(hangar.updateConfig).not.toHaveBeenCalled();
    }));

    it('codex mode never saves; "In dein HQ übernehmen" creates a variant with the draft and opens it as ?v=', fakeAsync(() => {
      useBeta({ shell: false }); // live, the new variant opens under /hq/hangar/:id
      const { fixture, cmp, hangar } = renderDraftPage({
        id: 'c1',
        loadout: [],
        isActive: false,
      });
      pickNewGun(cmp);
      flushMicrotasks();
      expect(cmp.saveableEntries().length, 'draft is saveable').toBe(1);
      expect(cmp.personalMode(), 'no ?v= = codex mode').toBe(false);

      save(cmp);
      expect(hangar.updateConfig, 'codex mode never writes').not.toHaveBeenCalled();

      void cmp.addToHangar();
      flushMicrotasks();
      fixture.detectChanges();

      expect(hangar.createConfig).toHaveBeenCalledTimes(1);
      const [shipId, , , loadout] = vi.mocked(hangar.createConfig).mock.lastCall! as [string, string, string, unknown[]];
      expect(shipId).toBe('s1');
      expect(loadout).toEqual([
        expect.objectContaining({ portName: 'hardpoint_weapon_top_left', className: 'BEHR_LaserCannon_S3' }),
      ]);
      expect(hangar.updateConfig).not.toHaveBeenCalled();
      const nav = TestBed.inject(Router).navigate as Mock;
      expect(nav).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: expect.objectContaining({ v: 'c1' }) }));
      expect(cmp.saveError()).toBeNull();
    }));

    it('says the hangar was unreachable when the variant cannot be created', fakeAsync(() => {
      const { fixture, cmp, hangar } = renderDraftPage(null);
      pickNewGun(cmp);
      flushMicrotasks();

      void cmp.addToHangar();
      flushMicrotasks();
      fixture.detectChanges();

      expect(hangar.createConfig).toHaveBeenCalledTimes(1);
      expect(cmp.addFailed()).toBe(true);
      expect(hangar.updateConfig).not.toHaveBeenCalled();
      // No translate loader in the spec: instant() hands back the key itself.
      expect(cmp.saveError()).toBe('codex.loadout.saveErrorHangar');
      // Visible without waiting for the arrival or opening the right rail.
      expect((fixture.nativeElement as HTMLElement).textContent).toContain('codex.loadout.saveErrorHangar');
    }));

    it('drafts nothing when the pick carries no raw port', fakeAsync(() => {
      const { cmp } = renderDraftPage({ id: 'c1', loadout: [], isActive: false });
      cmp.onSwapPicked({
        className: 'BEHR_LaserCannon_S3',
        target: { port: 'x', count: 1, className: null, kind: null, name: null, size: null, rawPorts: [] } as SwapTarget,
      });
      expect(cmp.saveableEntries().length).toBe(0);
      expect(cmp.draftChangedCount()).toBe(0);
    }));
  });

  describe('livery picker', () => {
    it('lists the livery family as anchors to their own routes and marks the open one', async () => {
      const listSkinSiblings = vi.fn().mockName('listSkinSiblings').mockResolvedValue([
        skinRow('klwe_laserrepeater_s3', 'CF-337 Panther Repeater'),
        skinRow('klwe_laserrepeater_s3_ice01', 'CF-337 "Ice" Panther Repeater'),
      ]);
      const fixture = await setupCharacterisation({
        params: { kind: 'weapon', className: 'klwe_laserrepeater_s3' },
        svc: { listSkinSiblings },
      });
      await fixture.whenStable();
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;

      expect(listSkinSiblings).toHaveBeenCalledWith('weapon', 'klwe_laserrepeater_s3');
      const opts = Array.from(el.querySelectorAll<HTMLElement>('.skin-picker .sp-opt'));
      expect(opts.length).toBe(2);
      expect(opts.every((o) => o.tagName === 'A')).toBe(true);
      expect(opts.map((o) => o.getAttribute('href'))).toEqual([
        '/codex/weapon/klwe_laserrepeater_s3',
        '/codex/weapon/klwe_laserrepeater_s3_ice01',
      ]);
      expect(opts[0].getAttribute('aria-current')).toBe('true');
      expect(opts[0].classList).toContain('current');
      expect(opts[1].hasAttribute('aria-current')).toBe(false);
      expect(opts[0].textContent).toContain('codex.skinPicker.standard');
      expect(opts[1].textContent).toContain('Ice');
    });

    it('hides the picker for an entity without liveries', async () => {
      const fixture = await setupCharacterisation({
        params: { kind: 'weapon', className: 'klwe_laserrepeater_s3' },
      });
      expect((fixture.nativeElement as HTMLElement).querySelector('.skin-picker')).toBeNull();
    });
  });

});

// ── Holotable helpers ───────────────────────────────────────────────────────

function holoStage(fixture: ComponentFixture<CodexDetailComponent>): CodexHoloStageComponent {
  const de = fixture.debugElement.query(By.directive(CodexHoloStageComponent));
  expect(de, 'Holotable rendered').not.toBeNull();
  return de.componentInstance as CodexHoloStageComponent;
}

/** Runs the arrival to its end (what reduced motion or a repeat visit does). */
function arrive(fixture: ComponentFixture<CodexDetailComponent>): void {
  holoStage(fixture).phase.set('done');
  fixture.detectChanges();
}

function openDetails(fixture: ComponentFixture<CodexDetailComponent>): HTMLElement {
  const el: HTMLElement = fixture.nativeElement;
  (el.querySelector('.details-toggle') as HTMLButtonElement).click();
  fixture.detectChanges();
  const body = el.querySelector('.details-body') as HTMLElement;
  expect(body, 'details drawer open').not.toBeNull();
  return body;
}

// Every Holotable case runs on the fake clock (see renderOnFakeClock): the
// arrival's timers and frames never make a case wait for the wall clock.
describe('CodexDetailComponent — Holotable (Nomad fixture)', () => {
  beforeEach(() => configureSetup('ship'));

  it('hands the census, counted from the loadout blocks themselves, to the Holotable', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const cmp = fixture.componentInstance;
    const chips = cmp.stageCounts();
    const sections = cmp.moduleSections();
    // One chip per block, the airframe excluded.
    expect(chips.length).toBe(cmp.moduleCount() + cmp.tailModuleCount() - 1);
    expect(chips.find((c) => c.group === 'structure')).toBeUndefined();
    const weapons = chips.find((c) => c.group === 'weapons');
    expect(weapons?.count).toBe(sections.find((s) => s.section === 'weapons')?.slots.length);
    expect(weapons?.labelKey).toBe('codex.moduleSection.weapons');
    expect(holoStage(fixture).stageCounts()).toEqual(chips);
  }));

  it('has exactly one source for the equipped mass', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    arrive(fixture);
    const el: HTMLElement = fixture.nativeElement;
    // The columns live in the strip's dock: open it, then unfold every column ("Alle Werte"): the mass row sits in Bewegung.
    el.querySelector<HTMLButtonElement>('.hs-toggle')?.click();
    fixture.detectChanges();
    el.querySelectorAll<HTMLButtonElement>('.tile-expand').forEach((b) => b.click());
    fixture.detectChanges();
    const massRows = Array.from(el.querySelectorAll('.ptile[data-p="movement"] .vr[data-key="mass"]'));
    // The row stands in the page-end row and in the strip's dock — always
    // from the one source (the draft), never two values.
    if (massRows.length === 0) {
      // No equipment mass in this fixture: the value is hidden and named behind the gap counter.
      el.querySelectorAll<HTMLButtonElement>('.ptile[data-p="movement"] .gaps').forEach((b) => b.click());
      fixture.detectChanges();
      expect(el.querySelector('.ptile[data-p="movement"] .gap-list')?.textContent).toContain('codex.hull.equippedMass');
      return;
    }
    const values = new Set(massRows.map((r) => r.querySelector('.v')?.textContent?.trim()));
    expect(values.size).toBe(1);
  }));

  it('lists every loadout block once in the ports list, and the airframe card counts its blocks', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const cmp = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    // The Nomad fixture has more sections than blocks — that is the whole point.
    const sections = cmp.moduleSections().filter((s) => s.slots.length > 0);
    expect(cmp.moduleCount()).toBeLessThan(sections.length);
    // Four area columns (concept holotisch-unten r1): every section stands
    // once, in the column of the strip area it moves — no merged blocks.
    const listed = el.querySelectorAll('.holo-below .below-area .mod-sec').length;
    const withSlots = [...cmp.primaryModuleSections(), ...cmp.tailModuleSections()].filter((s) => s.slots.length > 0);
    expect(listed).toBe(withSlots.length);
    const body = openDetails(fixture);
    expect(body.querySelector('.col-loadout-tail .col-head .n')?.textContent?.trim()).toBe(String(cmp.tailModuleCount()));
  }));
});

describe('CodexDetailComponent — Holotable basics stand open (d-drawer)', () => {
  beforeEach(() => configureSetup('ship'));

  it('the sources live only in the Akte (no side card); #bezugsquelle is the Akte, the drawer keeps the rest', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    arrive(fixture);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.below-side, .side-card'), 'no side card').toBeNull();
    expect(el.querySelectorAll('#bezugsquelle').length, 'one jump target').toBe(1);
    expect(el.querySelector('sc-codex-holo-akte#bezugsquelle'), 'the Akte is the target').not.toBeNull();
    expect(el.querySelector('.details-body'), 'drawer still closed').toBeNull();
    const body = openDetails(fixture);
    expect(body.querySelector('#bezugsquelle')).toBeNull();
  }));
});

describe('CodexDetailComponent — rank scope default per view', () => {
  beforeEach(() => {
    configureSetup('ship');
    localStorage.removeItem('sc.codex.rankScope');
    localStorage.removeItem('sc.codex.rankScopeByShip');
  });
  afterEach(() => {
    localStorage.removeItem('sc.codex.rankScope');
    localStorage.removeItem('sc.codex.rankScopeByShip');
  });

  it('nobody chose: Alle in the classic view, Rolle in the Holotable', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const cmp = fixture.componentInstance;
    cmp.holoView.set(true);
    expect(cmp.rankScope()).toBe('role');
    cmp.holoView.set(false);
    expect(cmp.rankScope()).toBe('all');
  }));

  it('the classic choice stays in the classic view; the Holotable keeps its own per ship (concept r1-default)', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const cmp = fixture.componentInstance;
    cmp.holoView.set(false);
    cmp.setRankScope('career');
    expect(cmp.rankScope()).toBe('career');
    cmp.holoView.set(true);
    // The account-wide choice no longer overrides the Holotable.
    expect(cmp.rankScope()).toBe('role');
    cmp.setRankScope('all');
    expect(cmp.rankScope()).toBe('all');
    expect(JSON.parse(localStorage.getItem('sc.codex.rankScopeByShip')!)[cmp.shipClassName()].scope).toBe('all');
    cmp.holoView.set(false);
    expect(cmp.rankScope()).toBe('career');
  }));
});

describe('CodexDetailComponent — one share per page (concept codex-kopf-besitz C9)', () => {
  beforeEach(() => configureCharacterisation({ params: { kind: 'ship', className: 'cnou_nomad' } }));

  it('the stage toolbar has no Teilen; the corner share FAB gets the whole view URL', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const el: HTMLElement = fixture.nativeElement;
    const tools = Array.from(el.querySelectorAll<HTMLButtonElement>('.holo-views button')).map((b) => b.textContent ?? '');
    expect(tools.length, 'the views row is there').toBeGreaterThan(0);
    expect(tools.some((t) => t.includes('Teilen') || t.includes('↗'))).toBe(false);
    expect(el.querySelector('sc-codex-holo-share')).toBeNull();
    expect(TestBed.inject(PageCornerService).share()?.url()).toBe(location.href);
    fixture.destroy();
    expect(TestBed.inject(PageCornerService).share(), 'released with the page').toBeNull();
    expect(TestBed.inject(PageCornerService).view()).toBeNull();
  }));

  it('the share FAB opens the page popover: plain link + save & share (#645), Escape closes it (F3)', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const corner = TestBed.inject(PageCornerService);
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    try {
      corner.share()!.open!(trigger);
      fixture.detectChanges();
      tick();
      const pop = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.ship-share-pop');
      expect(pop, 'popover rendered').not.toBeNull();
      expect(pop!.getAttribute('role')).toBe('dialog');
      expect(pop!.querySelector('.link-copy'), 'plain link of this view').not.toBeNull();
      expect(corner.share()!.expanded!()).toBe(true);
      pop!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      tick();
      expect(fixture.componentInstance.sharePopoverOpen()).toBe(false);
    } finally {
      trigger.remove();
      fixture.destroy();
    }
  }));

  it('no primary path panel on the page: Wo zu kaufen keeps a compact secondary wish control (F2)', fakeAsync(() => {
    const fixture = renderOnFakeClock();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('sc-item-path.ip-primary')).toBeNull();
    fixture.componentInstance.holoView.set(false);
    fixture.detectChanges();
    expect(el.querySelector('.c-head h1'), 'classic title in the head row (F1)').not.toBeNull();
    expect(el.querySelector('.c-head .sc-head-strip')).not.toBeNull();
    expect(el.querySelectorAll('h1').length).toBe(1);
    fixture.destroy();
  }));
});

describe('CodexDetailComponent — Holotable RSI pledge link', () => {
  // Concept holotisch-feinschliff C20: the Akte keeps "Bei RSI ansehen ↗"; the pledge-link form left the
  // Holotisch (its data and RLS stay, the classic view keeps the form).
  it('keeps the RSI link in the Akte as a new-tab anchor and offers no link form to a signed-out reader', fakeAsync(() => {
    configureCharacterisation({ params: { kind: 'ship', className: 'cnou_nomad' } });
    const fixture = renderOnFakeClock();
    const el: HTMLElement = fixture.nativeElement;
    const rsi = el.querySelector('sc-codex-holo-akte a.ak-rsi') as HTMLAnchorElement;
    expect(rsi).not.toBeNull();
    expect(rsi.target).toBe('_blank');
    expect(rsi.rel).toContain('noopener');
    const labels = Array.from(el.querySelectorAll('sc-codex-holo-stage button')).map((b) => b.textContent ?? '');
    expect(labels.some((l) => l.includes('codex.shipLink.add'))).toBe(false);
  }));

  it('shows no pledge-link form on the Holotisch for a signed-in reader either', fakeAsync(() => {
    configureCharacterisation({
      params: { kind: 'ship', className: 'cnou_nomad' },
      user: { id: 'u1' },
      hangar: { listConfigs: async () => [] } as Partial<HangarService>,
    });
    const fixture = renderOnFakeClock();
    const el: HTMLElement = fixture.nativeElement;
    const labels = Array.from(el.querySelectorAll('sc-codex-holo-stage button')).map((b) => b.textContent ?? '');
    expect(labels.some((l) => l.includes('codex.shipLink.add') || l.includes('codex.shipLink.edit'))).toBe(false);
    expect(el.querySelector('sc-codex-holo-stage .ship-link-form')).toBeNull();
  }));
});

describe('CodexDetailComponent — hangar legacy in the shell beta (B3)', () => {

  it('a /codex route is never HQ-hosted: input binding hands the host inputs undefined', async () => {
    const fixture = await setup('ship');
    // withComponentInputBinding() sets inputs the route does not carry to undefined.
    fixture.componentRef.setInput('hostClassName', undefined);
    fixture.componentRef.setInput('hostShipId', undefined);
    fixture.detectChanges();
    expect(fixture.componentInstance.hqHosted()).toBe(false);
    expect(fixture.componentInstance.hqShipId()).toBeNull();
  });

  it('classic page: the stage-top hangar row is gone with the shell beta (C24)', async () => {
    useBeta({ shell: true });
    const fixture = await setup('ship');
    fixture.componentInstance.holoView.set(false);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('header.hero.stage')).toBeTruthy();
    expect(el.querySelector('.stage-top')).toBeNull();
    expect(el.querySelector('sc-hangar-picker')).toBeNull();
  });

  it('classic page: the row stays without the shell beta (C24)', async () => {
    useBeta({ shell: false });
    const fixture = await setup('ship');
    fixture.componentInstance.holoView.set(false);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.stage-top sc-hangar-picker')).toBeTruthy();
  });

  describe('own-ship actions (C26)', () => {
    function ownFixture(): ComponentFixture<CodexDetailComponent> {
      configureSetup('ship');
      const own = {
        ship: { id: 'sh1', shipClassName: 'CNOU_Nomad', customName: null, status: 'owned', pinnedRank: null, selectedSkinId: null, notes: null, createdAt: '', updatedAt: '' },
        configs: [], equippedOn: [], inSets: [],
      };
      vi.spyOn(TestBed.inject(HqOwnershipService), 'lookup').mockReturnValue(own as never);
      return renderOnFakeClock();
    }

    it('the ownership card sits on top of the Holotable panel and under the classic picture, never in the head', fakeAsync(() => {
      const fixture = ownFixture();
      const cmp = fixture.componentInstance;
      const el: HTMLElement = fixture.nativeElement;
      // Holotisch (C5/C22): ownership lives only in the one hangar button of the head.
      expect(el.querySelector('.holo-panel sc-codex-own-stations'), 'no separate ownership stations').toBeNull();
      expect(el.querySelector('.holo-topbar sc-codex-own-ship-actions'), 'the icon row left the head').toBeNull();
      expect(el.querySelector('.holo-topbar .sc-head-strip sc-codex-holo-hangar-menu')).not.toBeNull();
      expect(el.querySelector('sc-codex-holo-stage sc-codex-own-segment'), 'no strip segment').toBeNull();
      cmp.holoView.set(false);
      fixture.detectChanges();
      expect(el.querySelector('.hero-stack > .hero-pair > .hero-own sc-codex-own-stations'), 'under the picture (#323)').not.toBeNull();
      // R5 (G1): the ship's classic view shows the two stations side by side (auto layout), no card.
      expect(el.querySelector('.hero-own sc-item-path.ip-primary [data-station="own"]'), 'the hangar station').not.toBeNull();
      expect(el.querySelector('.hero-own sc-item-path')!.classList).not.toContain('ip-stacked');
      expect(el.querySelector('.m-side sc-codex-own-stations'), 'not in the headline side column').toBeNull();
      expect(el.querySelector('sc-item-path[level]')?.closest('.crumb-aside'), 'no path panel in the head').toBeFalsy();
    }));

    it('has no data pill in the head for anyone (C3)', fakeAsync(() => {
      const fixture = ownFixture();
      fixture.componentInstance.holoView.set(false);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('.data-pill')).toBeNull();
      expect(el.querySelector('.crumb-aside .prov')).toBeNull();
    }));
  });
});

describe('CodexDetailComponent — personal mode lives in HQ under the shell beta', () => {
  const OWN_SHIP = { id: 'sh1', shipClassName: 'CNOU_Nomad', customName: null, status: 'owned', pinnedRank: null, selectedSkinId: null, notes: null, createdAt: '', updatedAt: '' };


  function prepare(opts: {
    shell: boolean;
    query?: Record<string, string>;
    host?: boolean;
    configs?: { id: string; name: string; active: boolean }[];
  }): { fixture: ComponentFixture<CodexDetailComponent>; nav: Mock } {
    useBeta({ shell: opts.shell });
    configureSetup('ship');
    const query = convertToParamMap(opts.query ?? {});
    TestBed.overrideProvider(ActivatedRoute, {
      useValue: {
        paramMap: of(convertToParamMap(opts.host ? { id: 'sh1' } : { kind: 'ship', className: 'cnou_nomad' })),
        queryParamMap: of(query),
        snapshot: { paramMap: convertToParamMap({}), queryParamMap: query },
      },
    });
    const own = { ship: OWN_SHIP, configs: opts.configs ?? [], equippedOn: [], inSets: [] };
    const ownership = TestBed.inject(HqOwnershipService);
    vi.spyOn(ownership, 'lookup').mockReturnValue(own as never);
    vi.spyOn(ownership, 'shipFor').mockReturnValue(OWN_SHIP as never);
    vi.spyOn(ownership, 'ensureLoaded').mockResolvedValue(undefined);
    vi.spyOn(ownership, 'configById').mockImplementation(((id: string) =>
      opts.configs?.some((c) => c.id === id)
        ? { id, name: 'V', hangarShipId: 'sh1', isActive: true, loadout: [] }
        : null) as never);
    (TestBed.inject(HangarService).ships as unknown as ReturnType<typeof signal<unknown[]>>).set([OWN_SHIP]);
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    void TestBed.compileComponents();
    const fixture = TestBed.createComponent(CodexDetailComponent);
    if (opts.host) {
      fixture.componentRef.setInput('hostClassName', 'cnou_nomad');
      fixture.componentRef.setInput('hostShipId', 'sh1');
    }
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    return { fixture, nav };
  }

  it('Codex page: an old ?mine on an owned ship redirects to the HQ ship page', fakeAsync(() => {
    const { nav } = prepare({ shell: true, query: { mine: '' } });
    tick();
    expect(nav).toHaveBeenCalledWith(['/hq/hangar', 'sh1'], { queryParams: {}, replaceUrl: true });
  }));

  it('Codex page: an old ?v= on an own variant redirects to the HQ ship page with that variant', fakeAsync(() => {
    const { nav } = prepare({ shell: true, query: { v: 'c1' }, configs: [{ id: 'c1', name: 'V', active: true }] });
    tick();
    expect(nav).toHaveBeenCalledWith(['/hq/hangar', 'sh1'], { queryParams: { v: 'c1' }, replaceUrl: true });
  }));

  it('Codex page: a variant that is not one of the reader own is dropped, with the note', fakeAsync(() => {
    const { fixture, nav } = prepare({ shell: true, query: { v: 'someone-elses' } });
    tick();
    expect(nav).toHaveBeenCalledWith([], expect.objectContaining({ replaceUrl: true, queryParams: expect.objectContaining({ v: null }) }));
    expect(fixture.componentInstance.foreignVariant()).toBe(true);
    expect(fixture.componentInstance.personalMode()).toBe(false);
  }));

  it('Codex page: no personal mode, switch or own-ship actions, even for an owned ship', fakeAsync(() => {
    const { fixture } = prepare({ shell: true, configs: [{ id: 'c1', name: 'V', active: true }] });
    const cmp = fixture.componentInstance;
    cmp.mineFlag.set(true);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(cmp.showModeSwitch()).toBe(false);
    expect(el.querySelector('sc-codex-mode-switch')).toBeNull();
  }));

  it('without the shell beta the Codex keeps its personal ?v= mode', fakeAsync(() => {
    const { nav } = prepare({ shell: false, query: { v: 'c1' }, configs: [{ id: 'c1', name: 'V', active: true }] });
    tick();
    expect(nav).not.toHaveBeenCalledWith(['/hq/hangar', 'sh1'], expect.anything());
  }));

  describe('hosted at /hq/hangar/:id', () => {
    it('shows the personal view of the variant with own-ship actions, the variant switch and HQ crumbs', fakeAsync(() => {
      const { fixture } = prepare({
        shell: true, host: true, query: { v: 'c1' }, configs: [{ id: 'c1', name: 'V', active: true }],
      });
      const cmp = fixture.componentInstance;
      const el: HTMLElement = fixture.nativeElement;
      expect(cmp.hqHosted()).toBe(true);
      expect(cmp.kind()).toBe('ship');
      expect(cmp.personalMode(), '?v= on the HQ URL opens the variant').toBe(true);
      // Rename / note / pin / remove and the exemplar choice live in the hangar button's menu (C5).
      expect(el.querySelector('.sc-head-strip sc-codex-holo-hangar-menu'), 'the hangar button in the head').not.toBeNull();
      expect(el.querySelector('sc-codex-own-stations'), 'no separate ownership stations').toBeNull();
      expect(cmp.activeVariantId()).toBe('c1');
      expect(cmp.showModeSwitch()).toBe(true);
      expect(cmp.crumbs().map((c) => c.link)).toEqual(['/hq', '/hq/hangar']);
    }));
  });
});

describe('CodexDetailComponent — non-ship Klassisch / Holotisch', () => {
  const missile = () => setup('weapon', [], NOMAD_PAYLOAD, {
    silhouette: async () => null,
    getMissileCohort: async () => [],
    getDetail: async () => ({
      classNameSlug: 'misl_s02_ir_novp_rattler',
      kind: 'component',
      row: { attach_type: 'Missile', size: 2 },
      payload: {},
      ports: [],
      strings: [],
    }),
  });
  beforeEach(() => localStorage.removeItem('sc.codex.itemView'));
  afterEach(() => localStorage.removeItem('sc.codex.itemView'));

  it('opens Klassisch on the first visit and offers the toggle', async () => {
    const el: HTMLElement = (await missile()).nativeElement;
    expect(el.querySelector('.item-page')).toBeNull();
    expect(el.querySelector('header.hero')).not.toBeNull();
    // R5 (G4): the classic item page carries the same two stations right under its head.
    const stations = el.querySelector('.hero-stack > header.hero + sc-codex-own-stations sc-item-path.ip-primary');
    expect(stations, 'the stations under the classic head').not.toBeNull();
    expect(stations!.classList).not.toContain('ip-stacked');
    // The switch lives in the corner (view toggle FAB): the page registers it for non-ships too.
    const v = TestBed.inject(PageCornerService).view();
    expect(v).not.toBeNull();
    expect(v!.holo()).toBe(false);
  });

  it('switches to Holotisch, remembers it, and the Holotisch panel does not scroll inside', async () => {
    const fixture = await missile();
    const el: HTMLElement = fixture.nativeElement;
    TestBed.inject(PageCornerService).view()!.toggle();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el.querySelector('.item-page.flow sc-codex-item-stage')).not.toBeNull();
    expect(localStorage.getItem('sc.codex.itemView')).toBe('holo');
  });

  it('opens Holotisch afterwards when it was the last choice', async () => {
    localStorage.setItem('sc.codex.itemView', 'holo');
    const el: HTMLElement = (await missile()).nativeElement;
    expect(el.querySelector('.item-page sc-codex-item-stage')).not.toBeNull();
  });
});

describe('CodexDetailComponent — every baseline is the same calculation', () => {
  interface Baselines {
    rankShipInput: () => RankShipInput | null;
    draftStore: { savedDraftState: { set: (m: Map<string, string | null>) => void } };
  }
  const build = { id: 'older-build', schemaVersion: 3 } as CodexBuild;
  const open = async (entityReads = vi.fn(async (names: string[]) => webPayloads(names))) => {
    const fixture = await setup('ship', [], WEB_SHIP, {
      resolveEntities: async () => new Map(),
      getEntityPayloads: entityReads as unknown as CodexService['getEntityPayloads'],
      getAmmoPayloads: async (names) => webAmmo(names),
    });
    return { cmp: fixture.componentInstance, entityReads };
  };

  // A swap mirrors its draft into localStorage; left behind it opens in the next spec.
  afterEach(() => localStorage.removeItem('scc-codex-loadout:v1'));

  it('a ship page loads although the names of its parts cannot be read', async () => {
    const fixture = await setup('ship', [], WEB_SHIP, { resolveEntities: async () => { throw new Error('timeout'); } });
    expect(fixture.componentInstance.detail()).not.toBeNull();
    expect(fixture.componentInstance.error()).toBeNull();
  });

  it('a build compared with itself shows no delta, with its own parts read by its id', async () => {
    const { cmp, entityReads } = await open();
    const side = await cmp.resolvePatchComparisonSide(cmp.detail()!, build);
    const active = cmp.stockKpiSheet();
    expect(active.shieldRegen).toBeGreaterThan(0);
    expect(active.alpha).toBe(60);
    expect(side.kpiSheet).toEqual(active);
    expect(compareKpiSheets(active, side.kpiSheet).filter((c) => c.changed)).toEqual([]);
    expect(side.occupants).toEqual(cmp.patchActiveOccupants());
    expect(entityReads.mock.lastCall![2 as never]).toBe('older-build');
  });

  it('a compared build that lost a part row fails the comparison instead of printing a drop', async () => {
    const { cmp, entityReads } = await open();
    entityReads.mockImplementation(async (names: string[]) => webPayloads(names.filter((n) => n !== 'WEB')));
    await expect(cmp.resolvePatchComparisonSide(cmp.detail()!, build)).rejects.toThrow('incomplete');
  });

  it('saved configuration and factory panels leave the reserve generator out like the stock sheet', async () => {
    const { cmp } = await open();
    const stock = cmp.stockKpiSheet();
    (cmp as unknown as Baselines).draftStore.savedDraftState.set(new Map());
    expect(cmp.savedKpiSheet()).toEqual(stock);
    expect(cmp.factoryDefensivePanel()!.shieldRegen).toBe(stock.shieldRegen);
    expect(cmp.factoryOffensivePanel()!.footerSustainedDps).toBeCloseTo(stock.sustainedDps!, 1);
  });

  it('a gimbal and the gun in it swapped together: the gun still counts, the stock one does not', async () => {
    const gun = webPayloads().get('GUN')!;
    const gunB = { ...gun, payload: { ...(gun.payload as object), className: 'GUN_B', weaponParams: { fireRate: 600, ammoClassName: 'GUN_AMMO' } } };
    const fixture = await setup('ship', [], WEB_SHIP, {
      resolveEntities: async (names) => new Map(names.map((n) => [n, { kind: 'weapon', className: n } as never])),
      getEntityPayloads: async (names) => (names.includes('GUN_B') ? webPayloads(names).set('GUN_B', gunB) : webPayloads(names)),
      getAmmoPayloads: async (names) => webAmmo(names),
    });
    const cmp = fixture.componentInstance;
    const swap = async (port: string, className: string) => {
      cmp.onSwapPicked({ className, target: { port, count: 1, className: null, kind: null, name: null, size: null, rawPorts: [port] } as SwapTarget });
      await new Promise((r) => setTimeout(r));
      return cmp.offensivePanel()!.footerAlpha;
    };
    expect(cmp.offensivePanel()!.footerAlpha, 'three guns of 20').toBe(60);
    expect(await swap('hardpoint_weapon_top', 'TURRET'), 'the stock gun leaves with its mount').toBe(40);
    expect(await swap('hardpoint_weapon_top.hardpoint_class_2', 'GUN_B')).toBe(60);
    const chips = [...cmp.occupantsBySection().values()].flat().map((o) => (o.payload as { className?: string } | null)?.className);
    expect(chips).toContain('GUN_B');
  });

  it('one of two folded generators swapped: the row splits instead of claiming two of the new part', async () => {
    const web = webPayloads().get('WEB')!;
    const other = { ...web, payload: { ...(web.payload as object), className: 'OTHER' } };
    const fixture = await setup('ship', [], WEB_SHIP, {
      resolveEntities: async (names) => new Map(names.map((n) => [n, { kind: 'component', className: n } as never])),
      getEntityPayloads: async (names) => (names.includes('OTHER') ? webPayloads(names).set('OTHER', other) : webPayloads(names)),
      getAmmoPayloads: async (names) => webAmmo(names),
    });
    const cmp = fixture.componentInstance;
    const rows = () => groupIdenticalSlots(cmp.moduleSections().find((s) => s.section === 'shields')!.slots).map((g) => `${g.count}x ${g.slot.className}`);
    const swap = async (rawPorts: string[]) => {
      cmp.onSwapPicked({ className: 'OTHER', target: { port: 'Shield', count: rawPorts.length, className: 'WEB', kind: 'component', name: null, size: 1, rawPorts } as SwapTarget });
      await new Promise((r) => setTimeout(r));
    };
    expect(rows(), 'two active, one in reserve').toEqual(['2x WEB', '1x WEB']);
    await swap(['hardpoint_shield_generator_01']);
    expect(rows()).toEqual(['1x OTHER', '1x WEB', '1x WEB']);
    await swap(['hardpoint_shield_generator_01', 'hardpoint_shield_generator_02']);
    expect(rows(), 'swapped as a whole it stays one row').toEqual(['2x OTHER', '1x WEB']);
  });

  // #541: the remote turrets of the Idris-M (LIVE 5.0.0) — no catalog record for the gun turrets, cameras the game calls "Remote Turret".
  describe('remote turrets of a capital ship', () => {
    const gun = [{ itemPortName: 'hardpoint_class_2', entityClassName: 'GUN' }];
    const mount = (itemPortName: string) => ({ itemPortName, entityClassName: 'GIMBAL', entries: gun });
    const ai = (itemPortName: string, side: string) => ({
      itemPortName, entityClassName: `AEGS_Idris_SCItem_AI_Turret_${side}`, entries: [mount('turret_left'), mount('turret_right')],
    });
    const IDRIS = {
      ...WEB_SHIP,
      defaultLoadout: [
        { itemPortName: 'hardpoint_camera_turret_upper', entityClassName: 'AEGS_Idris_Remote_Camera_Turret_Upper' },
        { itemPortName: 'hardpoint_camera_turret_lower', entityClassName: 'AEGS_Idris_Remote_Camera_Turret_Lower' },
        ...[1, 2, 3].map((n) => ({
          itemPortName: `hardpoint_pdc_0${n}`, entityClassName: 'Turret_PDC_BEHR_A',
          entries: [{ itemPortName: 'hardpoint_turret_weapon', entityClassName: 'GUN' }],
        })),
        ai('hardpoint_front_left_turret', 'Top_Left'),
        ai('hardpoint_front_right_turret', 'Top_Right'),
        ai('hardpoint_rear_tail_turret_right', 'Bottom_Right'),
        ai('hardpoint_rear_tail_turret_left', 'Bottom_Left'),
      ],
    } as unknown as ShipPayload;
    const turretPart = (className: string, subType: string) =>
      [className, { kind: 'weapon' as const, payload: { className, entityKind: 'weapon', attachType: 'Turret', subType, stats: {} } }] as const;
    const PARTS = new Map<string, { kind: 'weapon'; payload: unknown }>([
      turretPart('AEGS_Idris_Remote_Camera_Turret_Upper', 'GunTurret'),
      turretPart('AEGS_Idris_Remote_Camera_Turret_Lower', 'GunTurret'),
      turretPart('Turret_PDC_BEHR_A', 'PDCTurret'),
      turretPart('OTHER_MOUNT', 'GunTurret'),
    ]);
    const openIdris = async () => {
      const fixture = await setup('ship', [], IDRIS, {
        resolveEntities: async (names) =>
          new Map(names.filter((n) => PARTS.has(n)).map((n) => [n, { kind: 'weapon', className: n, size: 4, nameLocalized: n.includes('Camera') ? 'Remote Turret' : n.includes('PDC') ? 'M2C "Swarm"' : n } as never])),
        getEntityPayloads: async (names) => new Map([...webPayloads(names), ...names.flatMap((n) => (PARTS.has(n) ? [[n, PARTS.get(n)!] as const] : []))]),
        getAmmoPayloads: async (names) => webAmmo(names),
      });
      const cmp = fixture.componentInstance;
      const rows = () => groupIdenticalSlots(cmp.moduleSections().find((s) => s.section === 'remoteTurrets')!.slots);
      return { cmp, rows };
    };

    it('lists four gun turrets with their eight mounts first, then point defence, then the cameras', async () => {
      const { cmp, rows } = await openIdris();
      expect(rows().map((g) => [g.count, g.slot.name])).toEqual([
        [4, 'codex.detail.stageRemoteTurret'],
        [3, 'M2C "Swarm"'],
        [2, 'codex.detail.stageCameraTurret'],
      ]);
      expect(rows()[0].slot.children!.map((c) => [c.className, c.count * rows()[0].count])).toEqual([['GIMBAL', 8]]);
      const guns = cmp.factorySummaryOccupants().filter((o) => (o.payload as { className?: string } | null)?.className === 'GUN');
      expect(guns.reduce((n, o) => n + (o.count || 1), 0), 'one gun per mount, one per point-defence turret').toBe(11);
      expect(cmp.stageCounts().map((c) => [c.count, c.labelKey])).toEqual([
        [4, 'codex.moduleSection.remoteTurrets'],
        [3, 'codex.detail.stagePointDefense'],
        [2, 'codex.detail.stageCameraTurrets'],
      ]);
    });

    it('keeps the row whole when all four are swapped and splits it when only one is', async () => {
      const { cmp, rows } = await openIdris();
      const swap = async (rawPorts: string[]) => {
        cmp.onSwapPicked({ className: 'OTHER_MOUNT', target: { port: 'Mount', count: rawPorts.length, className: 'GIMBAL', kind: 'weapon', name: null, size: 4, rawPorts } as SwapTarget });
        await new Promise((r) => setTimeout(r));
      };
      const turrets = rows()[0].ports.map((p) => p.rawPort!);
      const seats = turrets.flatMap((t) => [`${t}.turret_left`, `${t}.turret_right`]);
      await swap(seats.slice(0, 2));
      expect(rows().map((g) => g.count)).toEqual([1, 3, 3, 2]);
      await swap(seats);
      expect(rows().map((g) => g.count)).toEqual([4, 3, 2]);
      expect(rows()[0].slot.children![0].className).toBe('OTHER_MOUNT');
    });
  });

  it('an untouched ship ranks with the sheet its own cohort row carries', async () => {
    const { cmp } = await open();
    const row = defaultRankSheet(stockOccupants(WEB_LOADOUT, webPayloads(), webAmmo()), rankTargetShipInput(WEB_SHIP), 3);
    expect(cmp.poweredOccupants().length).toBeGreaterThan(0);
    expect((cmp as unknown as Baselines).rankShipInput()!.sheet).toEqual(row);
  });
});
