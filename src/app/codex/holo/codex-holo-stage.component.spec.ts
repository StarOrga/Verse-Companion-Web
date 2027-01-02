import { computePowerSheet } from '../codex-power';
import { NOMAD_SHIP_STATS, nomadOccupants } from '../testing/nomad-power.fixture';
import { provideNoShipBlueprints } from '../ship-blueprint/ship-blueprint.testing';
import { ComponentFixture, TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexHoloStageComponent, HOLO_TONES, resetHoloArrivalSession } from './codex-holo-stage.component';
import { AnalyticsService } from '../../core/analytics.service';
import { ShipSkinsService } from '../ship-skins.service';
import { AssetPackageService } from '../asset-package/asset-package.service';
import { CodexDetail } from '../codex.service';
import { HoloSilhouette } from '../holo-silhouette';
import { ShipCapabilities } from '../codex-mission';
import type { LayoutSection, LayoutSlot } from '../codex-hardpoint-layout.component';
import type { KpiStripCell } from '../codex-kpi-sets';
import type { HardpointFrame } from '../hardpoint-map';
import { fakeSupabase } from '../../testing/fake-supabase';
import { vi } from 'vitest';
import { useBeta } from '../../testing/use-beta';

const CAPS: ShipCapabilities = { hasCargo: false, hasQuantum: true, hasMining: false, hasSalvage: false };

function detailWithPorts(portNames: string[]): CodexDetail {
  return {
    classNameSlug: 'cnou_nomad',
    kind: 'ship',
    row: { role: null },
    payload: {} as never,
    ports: portNames.map((portName, i) => ({
      parentClassName: 'CNOU_Nomad',
      parentKind: 'ship',
      portName,
      minSize: null,
      maxSize: null,
      types: [],
      flags: [],
      portIndex: i,
      helperName: null,
      position: null,
      rotation: null,
    })),
    strings: [],
  } as unknown as CodexDetail;
}

function silhouetteWithAnchor(portId: string): HoloSilhouette {
  return {
    schema: 1,
    kind: 'ship',
    classNameSlug: 'cnou_nomad',
    build: { channel: 'LIVE', patchVersion: '4.9.0', buildNumber: '1' },
    generatedAt: null,
    toolVersion: null,
    source: null,
    viewBox: '0 0 1000 1000',
    path: 'M0 0 L1000 0 L1000 1000 L0 1000 Z',
    bbox: { x: 0, y: 0, w: 1000, h: 1000 },
    scaleMPerUnit: null,
    anchors: [{ portId, x: 40, y: 60, side: null, depth: null, source: null, helper: null, clamped: false }],
    unresolved: [],
  };
}

function slot(rawPort: string, name: string): LayoutSlot {
  return {
    port: rawPort.replace(/_/g, ' '),
    rawPort,
    className: `${name}_class`,
    kind: 'weapon',
    name,
    size: 3,
    grade: null,
    manufacturerCode: 'AEGS',
  };
}

async function setup(inputs: Partial<{
  detail: CodexDetail;
  silhouette: HoloSilhouette | null;
  reducedMotion: boolean;
  primaryModuleSections: LayoutSection[];
  allKpiCells: KpiStripCell[];
  hardpointFrame: HardpointFrame | null;
  previewSilhouette: string | null;
  startCargo: 'room' | 'pack' | 'route' | null;
}> = {}): Promise<ComponentFixture<CodexHoloStageComponent>> {
  // No compileComponents(): the components are AOT-compiled, and its native
  // promise would escape fakeAsync (Angular code runs untransformed under Vitest).
  TestBed.configureTestingModule({
    imports: [CodexHoloStageComponent],
    providers: [
      // The lazy drawer builds services that ask the database whenever its chunk lands within the spec.
      fakeSupabase().provider,
      provideNoShipBlueprints(), provideRouter([]), provideTranslateService({})],
  });
  const fixture = TestBed.createComponent(CodexHoloStageComponent);
  fixture.componentRef.setInput('detail', inputs.detail ?? detailWithPorts([]));
  fixture.componentRef.setInput('displayName', 'Nomad');
  fixture.componentRef.setInput('activeMissionId', 'all');
  fixture.componentRef.setInput('shipCapabilities', CAPS);
  fixture.componentRef.setInput('silhouette', inputs.silhouette ?? null);
  fixture.componentRef.setInput('reducedMotion', inputs.reducedMotion ?? false);
  if (inputs.primaryModuleSections) fixture.componentRef.setInput('primaryModuleSections', inputs.primaryModuleSections);
  if (inputs.allKpiCells) fixture.componentRef.setInput('allKpiCells', inputs.allKpiCells);
  if (inputs.hardpointFrame !== undefined) fixture.componentRef.setInput('hardpointFrame', inputs.hardpointFrame);
  if (inputs.startCargo !== undefined) fixture.componentRef.setInput('startCargo', inputs.startCargo);
  if (inputs.previewSilhouette !== undefined) fixture.componentRef.setInput('previewSilhouette', inputs.previewSilhouette);
  fixture.detectChanges();
  return fixture;
}

function silhouetteWithBbox(bbox: HoloSilhouette['bbox']): HoloSilhouette {
  return { ...silhouetteWithAnchor('__none__'), anchors: [], bbox };
}

function cell(key: KpiStripCell['key'], value: number | null): KpiStripCell {
  return {
    key,
    labelKey: `codex.kpi.${key}`,
    format: 'int',
    value,
    delta: null,
    accent: false,
    gapKey: null,
    lowerIsBetter: false,
    tooltipKey: null,
    fromPower: false,
  };
}

beforeEach(() => resetHoloArrivalSession());

describe('CodexHoloStageComponent', () => {
  describe('wheelSideways (deck chips on one row)', () => {
    function row(scrollLeft = 0): HTMLElement {
      const el = document.createElement('div');
      Object.defineProperty(el, 'scrollWidth', { value: 900 });
      Object.defineProperty(el, 'clientWidth', { value: 500 });
      let left = scrollLeft;
      Object.defineProperty(el, 'scrollLeft', { get: () => left, set: (v: number) => { left = v; } });
      return el;
    }
    function wheel(target: HTMLElement, init: WheelEventInit): WheelEvent {
      const e = new WheelEvent('wheel', { cancelable: true, ...init });
      Object.defineProperty(e, 'currentTarget', { value: target });
      return e;
    }

    it('turns a vertical wheel into a sideways scroll while the row can move', async () => {
      const c = (await setup()).componentInstance;
      const el = row();
      const e = wheel(el, { deltaY: 100 });
      c.wheelSideways(e);
      expect(el.scrollLeft).toBe(100);
      expect(e.defaultPrevented).toBe(true);
    });

    it('leaves the page its scroll at the row end, for a trackpad swipe and with Shift', async () => {
      const c = (await setup()).componentInstance;
      const end = row(400);
      const atEnd = wheel(end, { deltaY: 100 });
      c.wheelSideways(atEnd);
      expect(atEnd.defaultPrevented).toBe(false);
      const diagonal = wheel(row(), { deltaY: 30, deltaX: 20 });
      c.wheelSideways(diagonal);
      expect(diagonal.defaultPrevented).toBe(false);
      const shifted = wheel(row(), { deltaY: 100, shiftKey: true });
      c.wheelSideways(shifted);
      expect(shifted.defaultPrevented).toBe(false);
    });

    it('counts a line-mode wheel (Firefox) as 16px a line', async () => {
      const c = (await setup()).componentInstance;
      const el = row();
      c.wheelSideways(wheel(el, { deltaY: 3, deltaMode: 1 }));
      expect(el.scrollLeft).toBe(48);
    });
  });

  it('renders the neutral placeholder when there is no silhouette', async () => {
    const fixture = await setup({ silhouette: null });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.silhouette-placeholder')).toBeTruthy();
    expect(el.querySelector('svg.silhouette')).toBeFalsy();
  });

  it('places a resolved pin for a port with a matching anchor', async () => {
    const fixture = await setup({
      detail: detailWithPorts(['hardpoint_gun_left']),
      silhouette: silhouetteWithAnchor('hardpoint_gun_left'),
    });
    const el: HTMLElement = fixture.nativeElement;
    const pin = el.querySelector('.pin');
    expect(pin).toBeTruthy();
    expect(pin!.classList.contains('unresolved')).toBe(false);
    expect((pin as HTMLElement).style.left).toBe('40%');
    expect((pin as HTMLElement).style.top).toBe('60%');
  });

  // #642: anchors exist per hardpoint node (a Nomad: 96) — only shown pins
  // use one, matched by port name whatever its case.
  it('matches a pin to its anchor by port name, case-insensitively, and ignores the other anchors', async () => {
    const sil = silhouetteWithAnchor('hardpoint_gun_left');
    const fixture = await setup({
      detail: detailWithPorts(['HardPoint_Gun_Left']),
      silhouette: { ...sil, anchors: [...sil.anchors, { ...sil.anchors[0], portId: 'hardpoint_seat_pilot', x: 10, y: 10 }] },
    });
    const pins = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.pin'));
    expect(pins.length).toBe(1);
    expect(pins[0].classList.contains('unresolved')).toBe(false);
    expect(pins[0].style.left).toBe('40%');
  });

  it('gives a port with no anchor the dashed unresolved ring, not an invented position', async () => {
    const fixture = await setup({
      detail: detailWithPorts(['hardpoint_gun_left', 'hardpoint_shield_generator_2']),
      silhouette: silhouetteWithAnchor('hardpoint_gun_left'),
    });
    const el: HTMLElement = fixture.nativeElement;
    const pins = Array.from(el.querySelectorAll('.pin'));
    expect(pins.length).toBe(2);
    const unresolved = pins.filter((p) => p.classList.contains('unresolved'));
    expect(unresolved.length).toBe(1);
  });

  it('reduced motion skips the arrival transformation (arrives immediately)', async () => {
    const fixture = await setup({ reducedMotion: true });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.holo-stage.arrived')).toBeTruthy();
    expect(el.querySelector('.holo-stage.reduced-motion')).toBeTruthy();
  });

  it('without reduced motion, arrival is deferred (not arrived on the first tick)', async () => {
    const fixture = await setup({ reducedMotion: false });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.holo-stage.arrived')).toBeFalsy();
  });

  // Pins are the ports the list shows — numbered in the list's display order
  // (weapons before shields, whatever order the buckets arrived in) — never
  // the extract's raw item-port rows (fuel controllers, docking tubes …).
  it('numbers the pins from the configurable blocks in display order, not from detail.ports', async () => {
    const fixture = await setup({
      detail: detailWithPorts(['controller_fuel', 'dockingtube_fuel']),
      primaryModuleSections: [
        { section: 'shields', slots: [slot('hardpoint_shield_generator', 'FR-66')] },
        { section: 'weapons', slots: [slot('hardpoint_gun_left', 'Laser Cannon'), slot('hardpoint_gun_right', 'Laser Cannon')] },
      ],
    });
    const pins = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.pin'));
    expect(pins.length).toBe(3);
    expect(fixture.componentInstance.pins().map((p) => p.index)).toEqual([1, 2, 3]); // the order stays; the numbers are no longer drawn (C10)
    expect(pins[0].getAttribute('aria-label')).toContain('Laser Cannon');
    expect(pins[2].getAttribute('aria-label')).toContain('FR-66');
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('controller_fuel');
  });

  it('a digit key no longer selects a pin (C11)', async () => {
    const fixture = await setup({
      primaryModuleSections: [{ section: 'weapons', slots: [slot('hardpoint_gun_left', 'Laser Cannon'), slot('hardpoint_gun_right', 'Repeater')] }],
    });
    fixture.componentInstance.onKeydown(new KeyboardEvent('keydown', { key: '2' }));
    fixture.detectChanges();
    expect(fixture.componentInstance.inspectedPort()).toBeNull();
  });

  it('the parts filters hide pins by kind; the last chip on stays on (C6)', async () => {
    const fixture = await setup({
      primaryModuleSections: [
        { section: 'weapons', slots: [slot('hardpoint_gun_left', 'Laser Cannon')] },
        { section: 'shields', slots: [slot('hardpoint_shield', 'FR-66')] },
      ],
    });
    const c = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    const chips = Array.from(el.querySelectorAll<HTMLButtonElement>('.holo-views .vf-chip'));
    expect(chips.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'true', 'true', 'true', 'false']);
    expect(c.tablePins().map((p) => p.portName)).toEqual(['hardpoint_gun_left', 'hardpoint_shield']);
    c.togglePartFilter('components');
    expect(c.tablePins().map((p) => p.portName)).toEqual(['hardpoint_gun_left']);
    expect(c.labelPins().map((p) => p.portName)).toEqual(['hardpoint_gun_left']);
    for (const id of ['missiles', 'other', 'weapons'] as const) c.togglePartFilter(id);
    expect([...c.partFilter()]).toEqual(['weapons']);
    chips[4].click();
    expect(c.hotspotScope()).toBe('all');
  });

  // The tiles read the FULL sheet: a combat Einsatz still fills "Bewegung".
  it('fills every column from allKpiCells with formatted values, the Einsatz lead first', async () => {
    const fixture = await setup({
      allKpiCells: [cell('sustainedDps', 1944.58), cell('shieldHp', 6336), cell('boost', 520), cell('ir', 14520)],
    });
    // The four tiles live in the strip's dock now (the page-end copy is gone): open it.
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.hs-toggle')!.click();
    fixture.detectChanges();
    const tiles = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.ptile'));
    expect(tiles.length).toBe(4);
    const nums = tiles.map((t) => t.querySelector('.vr.first .v')!.textContent!.trim());
    expect(nums[0]).toBe('1,945');
    expect(nums[2]).toBe('520');
    expect(nums[3]).toBe('14,520');
    expect(nums.some((n) => n.includes('1944.58'))).toBe(false);
  });
});

describe('CodexHoloStageComponent — column values (QA D2–D4)', () => {
  it('prints the equipment mass in tonnes under its own name and EM as plain "EM"', async () => {
    const fixture = await setup({ allKpiCells: [cell('mass', 1039397), cell('emLoad', 11200)] });
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('.hs-toggle')!.click();
    fixture.detectChanges();
    const mass = el.querySelector('.ptile[data-p="movement"] .vr[data-key="mass"]')!;
    expect(mass.querySelector('.v')!.textContent!.trim()).toBe('1,039 t');
    expect(mass.querySelector('.k')!.textContent).toContain('codex.hull.equippedMass');
    const em = el.querySelector('.ptile[data-p="signature"] .vr[data-key="emLoad"]')!;
    expect(em.querySelector('.k')!.textContent).toContain('codex.kpi.short.em');
  });
});

// ── Wave 5 (holodeck audit): overlaps, default silhouette, share, resets ──
describe('CodexHoloStageComponent — wave 5 fixes', () => {
  const manyPorts = Array.from({ length: 12 }, (_, i) => `hardpoint_gun_${i}`);

  it('above eight pins the table is dense: labels leave the canvas, a numbered key takes over', async () => {
    const fixture = await setup({ detail: detailWithPorts(manyPorts) });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.shipwrap.dense')).toBeTruthy();
    expect(el.querySelectorAll('.pin-key li').length).toBe(12);
    expect(el.querySelectorAll('.pin').length).toBe(12);
  });

  it('eight or fewer pins keep their labels on the canvas and no key is drawn', async () => {
    const fixture = await setup({ detail: detailWithPorts(manyPorts.slice(0, 6)) });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.shipwrap.dense')).toBeFalsy();
    expect(el.querySelector('.pin-key')).toBeFalsy();
  });

  it('a duplicated raw port name yields ONE pin (track keys stay unique)', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left', 'hardpoint_gun_left', 'hardpoint_gun_right']) });
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.pin').length).toBe(2);
  });

  it('the fallback ring hugs the silhouette bbox instead of a fixed circle', async () => {
    // A narrow, full-height hull: the ring is an ellipse — narrower than tall.
    const fixture = await setup({
      detail: detailWithPorts(['a', 'b', 'c', 'd']),
      silhouette: silhouetteWithBbox({ x: 300, y: 0, w: 400, h: 1000 }),
    });
    const pins = fixture.componentInstance.pins();
    const xs = pins.map((p) => p.x);
    const ys = pins.map((p) => p.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(Math.max(...ys) - Math.min(...ys));
    // Pin 1 sits on the nose (top centre) just outside the outline.
    expect(pins[0].x).toBeCloseTo(50, 0);
    expect(pins[0].y).toBeLessThan(0);
    expect(pins[0].side).toBe('below');
  });

  it('top and bottom ring pins stack their label vertically, flank pins go outward', async () => {
    const fixture = await setup({ detail: detailWithPorts(['n', 'e', 's', 'w']) });
    const sides = fixture.componentInstance.pins().map((p) => p.side);
    expect(sides).toEqual(['below', 'left', 'above', 'right']);
  });

  it('with no silhouette, the game icon is the default silhouette; a broken icon falls back to the artwork', async () => {
    const fixture = await setup({ silhouette: null, previewSilhouette: 'https://example.test/icon.webp' });
    fixture.componentRef.setInput('heroArt', ['https://example.test/render.jpg']);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('img.ghost-icon')).toBeTruthy();
    expect(el.querySelector('.ghost-art')).toBeFalsy();
    fixture.componentInstance.previewFailed.set(true);
    fixture.detectChanges();
    expect(el.querySelector('img.ghost-icon')).toBeFalsy();
    expect(el.querySelector('.ghost-art')).toBeTruthy();
  });

  it('with neither icon nor artwork the generic hull glyph is drawn — never an empty ring', async () => {
    const fixture = await setup({ silhouette: null });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.silhouette-placeholder .generic-hull')).toBeTruthy();
  });

  it('a ship without hardpoints says so on the table and in the inspector instead of "1 bis 0"', async () => {
    const fixture = await setup({ detail: detailWithPorts([]) });
    fixture.componentInstance.panelTab.set('parts'); // Einordnung is the default tab
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.table-empty')).toBeTruthy();
    expect(el.querySelector('.holo-panel .empty')!.textContent).toContain('codex.holo.stage.noPorts');
  });

  it('the bottom row: Akte first, then Außen; without coordinates or a model the views say why (C6, C7)', async () => {
    const fixture = await setup({ hardpointFrame: null });
    const el: HTMLElement = fixture.nativeElement;
    const views = () => Array.from(el.querySelectorAll<HTMLButtonElement>('.holo-views .vw-thumb'));
    expect(views().map((b) => b.dataset['view'])).toEqual(['akte', '3d', 'simple', 'top', 'side', 'front']);
    expect(views().map((b) => b.getAttribute('aria-disabled'))).toEqual([null, 'true', null, 'true', 'true', 'true']);
    expect(el.querySelector('.table-eyebrow'), 'no eyebrow above the table (C1)').toBeNull();
    expect(el.querySelector('.tools5, .sub-views')).toBeNull();
    fixture.componentInstance.has3d.set(true);
    fixture.detectChanges();
    expect(views()[1].getAttribute('aria-disabled')).toBeNull();
  });

  it('Akte is a view: it lies over the table and any other view closes it', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
    const c = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    const seen: string[] = [];
    c.viewChange.subscribe((v) => seen.push(v));
    el.querySelector<HTMLButtonElement>('.vw-thumb[data-view="akte"]')!.click();
    fixture.detectChanges();
    expect(c.activeView()).toBe('akte');
    expect(el.querySelector('.holo-akte.on')).toBeTruthy();
    expect(el.querySelector('.vw-thumb[data-view="akte"]')!.getAttribute('aria-checked')).toBe('true');
    el.querySelector<HTMLButtonElement>('.vw-thumb[data-view="simple"]')!.click();
    fixture.detectChanges();
    expect(c.activeView()).toBe('simple');
    expect(el.querySelector('.holo-akte.on')).toBeNull();
    expect(seen).toEqual(['akte', 'simple']);
  });

  describe('the cargo view', () => {
    const cargoDetail = (grids: unknown[]) => {
      const d = detailWithPorts(['hardpoint_gun_left']);
      return { ...d, payload: { ...(d.payload as object), cargoScu: 64, interior: { cargoGrids: grids, pois: [], lifts: [], cargoScuLocated: 64, cargoGaps: [] } } } as unknown as typeof d;
    };
    const GRID = { port: 'a', cls: 'a', pos: [0, 0, 0], dims: [5, 10, 2.5], scu: 64, deck: 'unassigned' };
    const thumb = (el: HTMLElement) => el.querySelector<HTMLButtonElement>('.vw-thumb[data-view="cargo"]');

    it('is one more view of a ship that carries cargo and lies over the table like the Akte', async () => {
      const fixture = await setup({ detail: cargoDetail([GRID]) });
      const c = fixture.componentInstance;
      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('sc-codex-holo-cargo'), 'built on its first visit').toBeNull();
      thumb(el)!.click();
      fixture.detectChanges();
      expect(c.activeView()).toBe('cargo');
      expect(el.querySelector('sc-codex-holo-cargo.on svg[data-grid="0"]')).toBeTruthy();
      expect(el.querySelector('sc-codex-holo-table')!.getAttribute('inert')).toBe('');
      el.querySelector<HTMLButtonElement>('.vw-thumb[data-view="akte"]')!.click();
      fixture.detectChanges();
      expect(c.activeView()).toBe('akte');
      expect(el.querySelector('sc-codex-holo-cargo:not(.on)'), 'kept with what was packed').toBeTruthy();
    });

    it('opens from a link, also on a hull without a 3D model', async () => {
      const fixture = await setup({ detail: cargoDetail([GRID]), startCargo: 'route' });
      expect(fixture.componentInstance.activeView()).toBe('cargo');
      expect(fixture.nativeElement.querySelector('sc-codex-holo-cargo [data-state="no-loads"]')).toBeTruthy();
    });

    it('says why it is off where the build places no hold', async () => {
      const fixture = await setup({ detail: cargoDetail([]), startCargo: 'room' });
      expect(thumb(fixture.nativeElement)!.getAttribute('aria-disabled')).toBe('true');
      expect(fixture.componentInstance.activeView()).not.toBe('cargo');
    });
  });

  it('the empty table head never covers the Akte: its minimise control can be clicked again (#386)', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLButtonElement>('.vw-thumb[data-view="akte"]')!.click();
    fixture.detectChanges();
    const head = el.querySelector<HTMLElement>('.table-head')!;
    const akte = el.querySelector<HTMLElement>('.holo-akte.on')!;
    expect(getComputedStyle(head).pointerEvents).toBe('none');
    akte.scrollIntoView({ block: 'center' });
    const r = akte.getBoundingClientRect();
    // Where the shrunk card's control sits: the Akte's top-left corner, inside the head row's height.
    const hit = document.elementFromPoint(r.left + 12, r.top + 12);
    expect(!!hit && head.contains(hit), 'the table head intercepts the click').toBe(false);
  });

  it('the source jump (#bezugsquelle) brings the Akte up: the sources live there, not on the table', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
    const c = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    const seen: string[] = [];
    c.viewChange.subscribe((v) => seen.push(v));
    expect(el.querySelector('.holo-akte.on'), 'the table is the default view').toBeNull();
    fixture.componentRef.setInput('openDetails', true);
    fixture.detectChanges();
    expect(c.activeView()).toBe('akte');
    expect(el.querySelector('.holo-akte.on')).toBeTruthy();
    expect(seen).toEqual(['akte']);
  });

  it('the toolbar has no Teilen any more and Escape closes the inspector (C9)', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
    const c = fixture.componentInstance;
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.share-wrap')).toBeNull();
    expect(el.querySelector('sc-codex-holo-share')).toBeNull();
    expect(el.querySelector('.holo-topbar .ht-centre sc-codex-holo-einsatz'), 'the Einsatz in the head centre (C4)').toBeTruthy();
    expect(el.querySelector('.holo-topbar .ht-right'), 'the hangar slot top right (C5)').toBeTruthy();
    c.inspectedPort.set('hardpoint_gun_left');
    c.onKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(c.inspectedPort()).toBeNull();
  });

  it('a raw-port pin (no loadout sections) still gives the inspector a target — but no dead swap button', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
    const c = fixture.componentInstance;
    c.inspectPin('hardpoint_gun_left');
    fixture.detectChanges();
    const target = c.inspectorTarget();
    expect(target).toBeTruthy();
    expect(target!.slot.rawPort).toBe('hardpoint_gun_left');
    expect(c.inspectorIsRawPort()).toBe(true);
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('.inspector .insp-actions')).toBeNull();
    expect(el.querySelector('.inspector')!.textContent).toContain('codex.holo.stage.rawPortHint');
  });

  it('a pin backed by a loadout slot keeps its swap / open actions', async () => {
    const fixture = await setup({
      primaryModuleSections: [{ section: 'weapons', slots: [slot('hardpoint_gun_left', 'Laser Cannon')] }],
    });
    const c = fixture.componentInstance;
    c.inspectPin('hardpoint_gun_left');
    fixture.detectChanges();
    expect(c.inspectorIsRawPort()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('.inspector .insp-actions')).toBeTruthy();
  });

  it('an off-centre bbox never pushes the fallback ring past the canvas', async () => {
    const fixture = await setup({
      detail: detailWithPorts(Array.from({ length: 40 }, (_, i) => `p${i}`)),
      silhouette: silhouetteWithBbox({ x: 0, y: 0, w: 300, h: 300 }),
    });
    for (const p of fixture.componentInstance.pins()) {
      expect(p.x).toBeGreaterThanOrEqual(-4.01);
      expect(p.x).toBeLessThanOrEqual(104.01);
      expect(p.y).toBeGreaterThanOrEqual(-4.01);
      expect(p.y).toBeLessThanOrEqual(104.01);
    }
  });

  describe('surfaces (3D | Schema with its sub-views)', () => {
    afterEach(() => localStorage.removeItem('sc.codex.holo.surface'));

    it('has no Einsatz bar on any surface; the views row stays on every surface', async () => {
      const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
      const c = fixture.componentInstance;
      const el = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();
      expect(el.querySelector('.rolebar')).toBeNull();
      expect(el.querySelector('.holo-views')).not.toBeNull();
      c.has3d.set(true);
      c.pickSurface('3d');
      fixture.detectChanges();
      expect(c.viewMode()).toBe('3d');
      expect(el.querySelector('.rolebar')).toBeNull();
      expect(el.querySelector('.vw-thumb[data-view="3d"]')!.getAttribute('aria-checked')).toBe('true');
    });

    it('a view the hull cannot show only says why, and the table falls back to Einfach', async () => {
      const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
      const c = fixture.componentInstance;
      const el = fixture.nativeElement as HTMLElement;
      fixture.detectChanges();
      const front = el.querySelector<HTMLButtonElement>('.vw-thumb[data-view="front"]')!;
      expect(front.getAttribute('aria-disabled'), 'no front view without a drawing').toBe('true');
      front.click();
      expect(c.surface()).toBe('simple');
      c.chosenSurface.set('front');
      expect(c.surface()).toBe('simple');
    });

    it('arrow keys walk the views like one radio group, skipping the disabled ones', async () => {
      const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
      const c = fixture.componentInstance;
      fixture.detectChanges();
      expect(c.activeView()).toBe('simple');
      c.onViewKey(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
      expect(c.activeView()).toBe('akte');
      c.onViewKey(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
      expect(c.activeView()).toBe('simple');
    });

    it('remembers a Schema sub-view across hulls, and 3D is the default again after picking it', async () => {
      const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
      const c = fixture.componentInstance;
      c.pickSurface('simple');
      expect(localStorage.getItem('sc.codex.holo.surface')).toBe('simple');
      fixture.componentRef.setInput('detail', { ...detailWithPorts(['hardpoint_gun_left']), classNameSlug: 'aegs_gladius' });
      fixture.detectChanges();
      expect(c.chosenSurface()).toBe('simple');
      c.pickSurface('3d');
      expect(localStorage.getItem('sc.codex.holo.surface')).toBeNull();
    });

    it('lights the part under inspection on the table', async () => {
      const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
      const c = fixture.componentInstance;
      c.inspectPin('hardpoint_gun_left');
      expect(c.tableActivePorts()).toContain('hardpoint_gun_left');
    });
  });

  it('switching to another hull resets inspector and view mode', async () => {
    const fixture = await setup({ detail: detailWithPorts(['hardpoint_gun_left']) });
    const c = fixture.componentInstance;
    c.inspectPin('hardpoint_gun_left');
    c.chosenSurface.set('simple');
    fixture.detectChanges();
    fixture.componentRef.setInput('detail', { ...detailWithPorts(['hardpoint_gun_left']), classNameSlug: 'aegs_gladius' });
    fixture.detectChanges();
    expect(c.inspectedPort()).toBeNull();
    expect(c.viewMode()).toBe('holo');
  });

  // Fake clock (REQ-28): the fixture is built INSIDE fakeAsync, so the reveal
  // timer the arrival effect starts lands on the fake queue, not on real time.
  it('the arrival re-plays for a new hull and reports the hull once it arrived', fakeAsync(() => {
    let fixture!: ComponentFixture<CodexHoloStageComponent>;
    void setup({ reducedMotion: false }).then((f) => (fixture = f));
    flushMicrotasks();
    const c = fixture.componentInstance;
    const arrived: string[] = [];
    c.arrivedShip.subscribe((slug) => arrived.push(slug));
    // No hero art in the fixture: the reveal starts at once and ends after REVEAL_MS (1300).
    tick(1299);
    expect(c.arrived()).toBe(false);
    tick(1);
    expect(c.arrived()).toBe(true);
    expect(arrived).toEqual(['cnou_nomad']);
    fixture.componentRef.setInput('detail', { ...detailWithPorts([]), classNameSlug: 'aegs_gladius' });
    fixture.detectChanges();
    expect(c.arrived()).toBe(false);
    flush();
    expect(arrived).toEqual(['cnou_nomad', 'aegs_gladius']);
  }));

  it('a missile pin keeps its gold tone when its position is only estimated', async () => {
    const fixture = await setup({
      primaryModuleSections: [
        { section: 'weapons', slots: [slot('hardpoint_gun_left', 'Laser Cannon')] },
        { section: 'missiles', slots: [slot('hardpoint_missile_rack', 'Rack')] },
      ],
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('.pin.unresolved').length).toBe(2);
    expect(el.querySelector('.pin.gold.unresolved')).toBeTruthy();
    expect(fixture.componentInstance.pinRing()).not.toBeNull();
  });

  it('with nothing inspected, the inspector lists the pins by block instead of an empty box', async () => {
    const fixture = await setup({
      primaryModuleSections: [
        { section: 'shields', slots: [slot('hardpoint_shield_generator', 'FR-66')] },
        { section: 'weapons', slots: [slot('hardpoint_gun_left', 'Laser Cannon'), slot('hardpoint_gun_right', 'Laser Cannon')] },
      ],
    });
    const c = fixture.componentInstance;
    c.panelTab.set('parts'); // Einordnung is the default tab
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const groups = Array.from(el.querySelectorAll('.holo-panel .pgroup'));
    expect(groups.length).toBe(2);
    expect(groups[0].querySelectorAll('.part').length).toBe(2);
    expect(el.querySelector('.holo-panel .empty')).toBeNull();
    c.inspectPin('hardpoint_shield_generator');
    fixture.detectChanges();
    expect(c.inspectedPort()).toBe('hardpoint_shield_generator');
    expect(el.querySelector('.inspector')!.textContent).toContain('FR-66');
  });

  it('the page title names the ship once, without repeating the maker word', async () => {
    const fixture = await setup();
    fixture.componentRef.setInput('displayName', 'Aegis Avenger Stalker');
    fixture.componentRef.setInput('manufacturerName', 'Aegis Dynamics');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('h1.ht-name')!.textContent!.trim()).toBe('Avenger Stalker');
    expect(el.querySelector('.ht-kicker')!.textContent).toContain('Aegis Dynamics');
  });

  it('a static tile that carries a sentence instead of a value shows the dash and keeps the sentence as tooltip', async () => {
    const fixture = await setup();
    fixture.componentRef.setInput('heroChips', [
      { key: 'crew', text: '3 crew' },
      { key: 'cargo', text: 'Laderaum · Kapazität nicht in den Spieldaten' },
    ]);
    fixture.detectChanges();
    const c = fixture.componentInstance;
    expect(c.staticChip('crew')).toBe('3');
    expect(c.staticChip('cargo')).toBe('—');
    expect(c.staticChipTitle('cargo')).toContain('Spieldaten');
    expect(c.staticChipTitle('crew')).toBeNull();
  });
});

describe('CodexHoloStageComponent one panel (concept glas3)', () => {
  const sections = [
    { section: 'weapons', slots: [slot('hp_gun', 'Gun')] },
    { section: 'shields', slots: [slot('hp_shield', 'Shield')] },
    { section: 'coolers', slots: [slot('hp_cool', 'Cooler')] },
    { section: 'countermeasures', slots: [slot('hp_decoy', 'Decoy')] },
  ] as unknown as LayoutSection[];

  it('has one panel with three tabs, Einordnung first and open, Bauteile second', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelectorAll('.holo-panel').length).toBe(1);
    // The same panel component as every item page's shell panel, with a bounded (scrolling) pane.
    expect(el.querySelector('sc-codex-detail-panel.holo-panel[data-fit] #holo-tabpanel[role="tabpanel"]')).not.toBeNull();
    const tabs = [...el.querySelectorAll('[role="tab"]')].map((t) => t.id);
    expect(tabs).toEqual(['holo-tab-rank', 'holo-tab-parts', 'holo-tab-changes']);
    expect(c.panelTab()).toBe('rank');
    expect(el.querySelector('.rankbody')).not.toBeNull();
    expect(el.querySelector('.statics')).not.toBeNull();
    expect(el.querySelector('sc-codex-holo-inspector')).toBeNull();
    (el.querySelector('#holo-tab-parts') as HTMLButtonElement).click();
    f.detectChanges();
    expect(el.querySelector('sc-codex-holo-inspector')).not.toBeNull();
    expect(el.querySelector('.rankbody')).toBeNull();
    (el.querySelector('#holo-tab-changes') as HTMLButtonElement).click();
    f.detectChanges();
    expect(c.panelTabIndex()).toBe(2);
    // C17: the Werk opens on the patch comparison, "Deine Anpassungen" one switch away.
    expect(c.changeView()).toBe('patch');
    expect(el.querySelector('.chg-sw')).not.toBeNull();
    expect(el.querySelector('sc-codex-holo-changes')).toBeNull();
    c.changeView.set('mine');
    f.detectChanges();
    expect(el.querySelector('sc-codex-holo-changes')).not.toBeNull();
  });

  it('opens Änderungen on "Deine Anpassungen" while an exemplar is shown (C17)', async () => {
    const f = await setup();
    f.componentRef.setInput('inHangar', true);
    f.detectChanges();
    expect(f.componentInstance.changeView()).toBe('mine');
    f.componentRef.setInput('inHangar', false);
    f.detectChanges();
    expect(f.componentInstance.changeView()).toBe('patch');
  });

  it('the tabs are the shared pill, one control for the keyboard, and report the pick', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const el: HTMLElement = f.nativeElement;
    const track = vi.spyOn(TestBed.inject(AnalyticsService), 'track');
    expect(el.querySelector('sc-codex-detail-tabs [role="tablist"]')).not.toBeNull();
    const key = (k: string) => {
      el.querySelector('sc-codex-detail-tabs [role="tablist"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      f.detectChanges();
    };
    key('ArrowRight');
    expect(c.panelTab()).toBe('parts');
    expect(track).toHaveBeenCalledWith('codex:detail_tab_select', { kind: 'ship', tab: 'bauteile' });
    key('End');
    expect(c.panelTab()).toBe('changes');
    key('ArrowRight');
    expect(c.panelTab()).toBe('rank');
    expect(track).toHaveBeenCalledWith('codex:detail_tab_select', { kind: 'ship', tab: 'einordnung' });
    key('ArrowLeft');
    expect(c.panelTab()).toBe('changes');
    expect(track).toHaveBeenCalledWith('codex:detail_tab_select', { kind: 'ship', tab: 'aenderungen' });
  });

  it('selecting a part brings the Bauteile tab forward', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    c.panelTab.set('rank');
    c.inspectPin('hp_gun');
    expect(c.panelTab()).toBe('parts');
    c.panelTab.set('changes');
    c.onPartSelected({ id: 'x', portName: 'hp_shield', itemClass: 'S', swappable: true });
    expect(c.panelTab()).toBe('parts');
    expect(c.inspectedPort()).toBe('hp_shield');
    expect(c.viewerSelectedPort()).toBe('x');
    c.onPartSelected(null);
    expect(c.inspectedPort()).toBeNull();
    expect(c.viewerSelectedPort()).toBeNull();
  });

  it('the panel back control deselects and lands on the list of all parts; every select and deselect is one catalogue event', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const track = vi.spyOn(TestBed.inject(AnalyticsService), 'track');
    c.onPartIntent({ kind: 'select', source: 'model' });
    c.onPartSelected({ id: 'x', portName: 'hp_shield', itemClass: 'S', swappable: true });
    c.onInspectorBack();
    expect(c.inspectedPort()).toBeNull();
    expect(c.viewerSelectedPort()).toBeNull();
    // No jump to Einordnung: the panel stays on the parts list.
    expect(c.panelTab()).toBe('parts');
    // A back with nothing selected sends nothing.
    c.onInspectorBack();
    c.onListInspect('hp_gun');
    c.onPartIntent({ kind: 'deselect', via: 'empty' });
    c.onPartIntent({ kind: 'deselect', via: 'again' });
    c.onPartIntent({ kind: 'select', source: 'keyboard' });
    expect(track.mock.calls).toEqual([
      ['codex:part_select', { source: 'model' }],
      ['codex:part_deselect', { via: 'panel' }],
      ['codex:part_select', { source: 'list' }],
      ['codex:part_deselect', { via: 'empty' }],
      ['codex:part_deselect', { via: 'again' }],
      ['codex:part_select', { source: 'keyboard' }],
    ]);
    f.detectChanges();
    const back = (f.nativeElement as HTMLElement).querySelector('.inspector-close');
    if (back) expect(back.textContent).toContain('codex.holo.stage.backToParts');
  });

  it('a part with no loadout slot is named from the package, with nothing to swap', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const swaps: unknown[] = [];
    c.swapRequested.subscribe((t) => swaps.push(t));
    c.onPartSelected({ id: 'y', portName: 'hp_thruster', itemClass: 'AEGS_Thruster', swappable: false });
    expect(c.inspectorIsRawPort()).toBe(true);
    expect(c.inspectorTarget()?.slot.className).toBe('AEGS_Thruster');
    c.onPartSwap({ id: 'y', portName: 'hp_thruster', itemClass: 'AEGS_Thruster', swappable: false });
    expect(swaps).toEqual([]);
  });

  it('the Werk side is read under the pilot\'s pins too: an unchanged loadout shows no difference', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const occupants = nomadOccupants();
    const input = { occupants, shipStats: NOMAD_SHIP_STATS, schemaVersion: 3 };
    f.componentRef.setInput('occupants', occupants);
    f.componentRef.setInput('factoryOccupants', occupants);
    f.componentRef.setInput('shipStats', NOMAD_SHIP_STATS);
    f.componentRef.setInput('schemaVersion', 3);
    const row = computePowerSheet(input).groups.find((g) => g.key.startsWith('cooler') && g.allocated > 1)!;
    const sheet = computePowerSheet({ ...input, levels: { [row.key]: row.allocated - 1 } });
    expect(sheet.coolant.percent, 'the pin moves the cooling load').not.toBe(computePowerSheet(input).coolant.percent);
    f.componentInstance.onSheetChange(sheet);
    const sides = (f.componentInstance as unknown as { signatureSides: () => { current: { coolingLoad: number }; factory: { coolingLoad: number } } }).signatureSides();
    expect(sides.current.coolingLoad).toBe(sheet.coolant.percent);
    expect(sides.factory.coolingLoad).toBe(sides.current.coolingLoad);
  });

  it('a swap icon answers for its own part, whatever was inspected before', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const swaps: (string[] | undefined)[] = [];
    c.swapRequested.subscribe((t) => swaps.push(t.rawPorts));
    const loose = { id: 'y', portName: 'hp_thruster', itemClass: 'AEGS_Thruster', swappable: false };
    const gun = { id: 'z', portName: 'hp_gun', itemClass: 'G', swappable: true };
    c.onPartSelected(loose);
    c.onPartSwap(gun);
    c.onPartSwap(loose);
    c.onPortSwap('hp_cool');
    expect(swaps).toEqual([['hp_gun'], ['hp_cool']]);
  });

  it('the callout swap icon acts on the selected part', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const swaps: unknown[] = [];
    c.swapRequested.subscribe((t) => swaps.push(t));
    const sel = { id: 'z', portName: 'hp_gun', itemClass: 'G', swappable: true };
    c.onPartSelected(sel);
    c.onPartSwap(sel);
    expect(swaps.length).toBe(1);
  });

  it('one rule for the dots: the swappable ports are the pins of Einfach, countermeasures are not', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    expect([...c.swappablePorts()].sort()).toEqual(['hp_cool', 'hp_gun', 'hp_shield']);
    expect(c.tablePins().map((p) => p.portName).sort()).toEqual(['hp_cool', 'hp_gun', 'hp_shield']);
    expect(c.pins().length).toBe(4);
  });

  it('an Einsatz keeps its blocks lit from the section data; the default, Bergbau and Bergung quiet nothing', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    expect(c.relevantPorts()).toBeNull();
    f.componentRef.setInput('activeMissionId', 'combat');
    expect([...c.relevantPorts()!].sort()).toEqual(['hp_gun', 'hp_shield']);
    f.componentRef.setInput('activeMissionId', 'stealth');
    expect([...c.relevantPorts()!].sort()).toEqual(['hp_cool', 'hp_decoy', 'hp_shield']);
    f.componentRef.setInput('activeMissionId', 'mining');
    expect(c.relevantPorts()).toBeNull();
    f.componentRef.setInput('activeMissionId', 'salvage');
    expect(c.relevantPorts()).toBeNull();
  });

  it('the page takes the Einsatz hue, the default stays the accent token', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const stage = (f.nativeElement as HTMLElement).querySelector('.holo-stage') as HTMLElement;
    f.detectChanges();
    expect(stage.getAttribute('data-mission')).toBe('all');
    expect(stage.style.getPropertyValue('--holo-e')).toBe('var(--sc-mission-all)');
    f.componentRef.setInput('activeMissionId', 'stealth');
    f.detectChanges();
    expect(stage.style.getPropertyValue('--holo-e')).toBe('var(--sc-mission-stealth)');
  });

  it('a picked Einsatz on a ship of that class still shows: its own label, symbol hue and the lit parts', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    f.componentRef.setInput('rankShipClass', 'combat');
    f.detectChanges();
    expect(c.missionLabelKey()).toBe('codex.rank.class.combat');
    f.componentRef.setInput('activeMissionId', 'combat');
    f.detectChanges();
    expect(c.missionLabelKey()).toBe('codex.mission.combat');
    expect(c.missionLabelKey()).not.toBe(c.rankClassLabel());
    expect(c.missionHue()).toBe('var(--sc-mission-combat)');
    expect([...c.relevantPorts()!].sort()).toEqual(['hp_gun', 'hp_shield']);
    const stage = (f.nativeElement as HTMLElement).querySelector('.holo-stage') as HTMLElement;
    expect(stage.getAttribute('data-mission')).toBe('combat');
  });

  it('a ship opens on its class: the strip names it, the rank profile follows the class', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const c = f.componentInstance;
    const asked: string[] = [];
    c.rankProfileChange.subscribe((p) => asked.push(p));
    f.componentRef.setInput('rankShipClass', 'transport');
    f.detectChanges();
    expect(c.rankClassLabel()).toBe('codex.rank.class.transport');
    expect(c.missionSegments().find((m) => m.id === 'all')!.labelKey).toBe('codex.rank.class.transport');
    expect(asked[asked.length - 1]).toBe('transport');
  });

  it('a later ship arrives short: no hero wait, the values are there at once', fakeAsync(() => {
    let f!: ComponentFixture<CodexHoloStageComponent>;
    void setup({ primaryModuleSections: sections }).then((x) => (f = x));
    flush();
    f.detectChanges();
    flush();
    f.detectChanges();
    expect(f.componentInstance.phase()).toBe('done');
    const arrived: string[] = [];
    f.componentInstance.arrivedShip.subscribe((s) => arrived.push(s));
    f.componentRef.setInput('detail', { ...detailWithPorts(['hp_x']), classNameSlug: 'NEXT_Ship' });
    f.detectChanges();
    expect(f.componentInstance.phase()).toBe('done');
    expect(f.componentInstance.bodyReady()).toBe(true);
    tick(400);
    expect(arrived).toEqual(['NEXT_Ship']);
    f.destroy();
  }));
});

describe('CodexHoloStageComponent — a hull without a 3D model (#536)', () => {
  const PREF = 'sc.codex.holo.surface';
  interface Catalog { skins: { modelPath: string | null }[]; error: boolean }
  const NONE: Catalog = { skins: [{ modelPath: null }], error: false };
  const MODEL: Catalog = { skins: [{ modelPath: '_hulls/x.glb' }], error: false };
  /** The points a model-less hull may still have: one catch-all deck with an outline-less room. */
  const points = [{ key: 'unassigned', name: { en: 'All rooms', de: 'Alle Räume' }, order: 0, fallback: true, rooms: [
    { key: 'R1', name: { en: 'Cockpit', de: 'Cockpit' }, pos: [0, 0, 0], floorZ: null, height: null, shapes: [] },
  ] }];
  /** The same deck with a floor plan. */
  const planned = [{ ...points[0], rooms: [{ ...points[0].rooms[0], shapes: [[[-2, -2], [2, -2], [2, 2], [-2, 2]]] }] }];
  afterEach(() => localStorage.removeItem(PREF));

  /** The stage on a hull whose catalog answers only when `answer` is called. */
  async function pending(): Promise<{ f: ComponentFixture<CodexHoloStageComponent>; answer: (ship: string, c: Catalog) => Promise<void> }> {
    const waiting = new Map<string, (c: Catalog) => void>();
    TestBed.overrideProvider(ShipSkinsService, { useValue: { listSkins: (id: string) => new Promise<Catalog>((r) => waiting.set(id, r)), assetUrl: () => null } });
    TestBed.overrideProvider(AssetPackageService, { useValue: { preloadShip: () => new Promise(() => undefined), findRow: async () => null } }); // the bytes never arrive: no switch to 3D
    const f = await setup({ detail: detailWithPorts(['hp_gun']), reducedMotion: true });
    f.componentRef.setInput('decks', points);
    f.componentRef.setInput('shipClassName', 'A');
    f.detectChanges();
    return {
      f,
      answer: async (ship, c) => {
        waiting.get(ship)!(c);
        await new Promise((r) => setTimeout(r));
        f.detectChanges();
      },
    };
  }
  const thumb = (f: ComponentFixture<CodexHoloStageComponent>, id: string) =>
    (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`.vw-thumb[data-view="${id}"]`)!;

  it('does not go to the Akte while the catalog is loading, nor when it has a model or fails', async () => {
    const { f, answer } = await pending();
    const c = f.componentInstance;
    expect(c.activeView()).toBe('simple');
    await answer('A', MODEL);
    expect(c.onlyAkte()).toBe(false);
    expect(c.activeView()).toBe('simple');
    f.componentRef.setInput('shipClassName', 'B');
    f.detectChanges();
    await answer('B', { skins: [], error: true });
    expect(c.onlyAkte()).toBe(false);
    expect(thumb(f, 'simple').getAttribute('aria-disabled')).toBeNull();
  });

  it('shows only the Akte: rooms do not count as a model, every other view is disabled with its reason', async () => {
    const { f, answer } = await pending();
    const c = f.componentInstance;
    f.componentRef.setInput('decks', planned);
    await answer('A', NONE);
    expect(c.can3d(), 'the interior alone would offer 3D').toBe(true);
    expect(c.activeView()).toBe('akte');
    expect((f.nativeElement as HTMLElement).querySelector('.holo-akte.on')).toBeTruthy();
    expect(c.interiorOnTable()).toBe(false);
    for (const id of ['3d', 'simple', 'top', 'side', 'front']) {
      expect(thumb(f, id).getAttribute('aria-disabled'), id).toBe('true');
      expect(thumb(f, id).disabled, `${id} stays reachable for its tooltip`).toBe(false);
      thumb(f, id).click();
    }
    expect(c.viewGroups()[0].items.map((i) => i.disabledKey)).toEqual([null, ...Array(5).fill('codex.holo.stage.viewNeedsModel')]);
    expect(thumb(f, 'akte').getAttribute('aria-disabled')).toBeNull();
    expect(c.activeView()).toBe('akte');
    // The filters beside the views are off for the same reason.
    const chips = [...(f.nativeElement as HTMLElement).querySelectorAll('.holo-views .vf-chip')];
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.every((chip) => chip.getAttribute('aria-disabled') === 'true')).toBe(true);
  });

  it('nothing on the page leaves the Akte or writes the stored view', async () => {
    localStorage.setItem(PREF, 'side');
    const { f, answer } = await pending();
    const c = f.componentInstance;
    await answer('A', NONE);
    c.onHotkey(new KeyboardEvent('keydown', { key: 'v', cancelable: true }));
    c.onRoomSelect({ key: 'R1', deck: 'unassigned', label: 'Cockpit' });
    c.onInteriorPick({ kind: 'poi', index: 0 });
    c.pickSurface('simple');
    c.inspectPin('hp_gun');
    expect(c.activeView()).toBe('akte');
    expect(localStorage.getItem(PREF)).toBe('side');
  });

  it('the arrow keys reach the disabled views without choosing them', async () => {
    const { f, answer } = await pending();
    await answer('A', NONE);
    document.body.appendChild(f.nativeElement);
    const press = (key: string) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    thumb(f, 'akte').focus();
    press('ArrowRight');
    expect(document.activeElement).toBe(thumb(f, '3d'));
    press('ArrowRight');
    expect(document.activeElement).toBe(thumb(f, 'simple'));
    press('End');
    expect(document.activeElement).toBe(thumb(f, 'front'));
    press('ArrowRight');
    expect(document.activeElement).toBe(thumb(f, 'akte'));
    expect(f.componentInstance.activeView()).toBe('akte');
  });

  it('the next hull with a model is back on the reader\'s own view, even after a click on the Akte', async () => {
    const { f, answer } = await pending();
    const c = f.componentInstance;
    await answer('A', NONE);
    thumb(f, 'akte').click();
    f.componentRef.setInput('detail', { ...detailWithPorts(['hp_gun']), classNameSlug: 'aegs_gladius' });
    f.componentRef.setInput('shipClassName', 'B');
    f.detectChanges();
    await answer('B', MODEL);
    expect(c.activeView()).toBe('simple');
    expect(thumb(f, 'simple').getAttribute('aria-disabled')).toBeNull();
  });
});

describe('CodexHoloStageComponent — the beta table opens on a view that has something to draw (#536)', () => {
  beforeEach(() => useBeta({ shell: true }));
  afterEach(() => {
    localStorage.removeItem('sc.codex.holo.surface');
  });

  /** A hull with a model whose bytes are ready, on the beta table. */
  async function open(inputs: Parameters<typeof setup>[0]): Promise<CodexHoloStageComponent> {
    TestBed.overrideProvider(ShipSkinsService, { useValue: { listSkins: async () => ({ skins: [{ modelPath: '_hulls/x.glb' }], error: false }), assetUrl: () => null } });
    TestBed.overrideProvider(AssetPackageService, { useValue: { preloadShip: async () => undefined, findRow: async () => null } });
    const f = await setup({ detail: detailWithPorts(['hp_gun']), reducedMotion: true, ...inputs });
    f.componentRef.setInput('shipClassName', 'MISC_Raptor');
    f.detectChanges();
    // Two rounds: the catalog's answer starts the preload, the preload's end lets the default decide.
    for (let round = 0; round < 2; round++) {
      await new Promise((r) => setTimeout(r));
      f.detectChanges();
    }
    return f.componentInstance;
  }

  it('leads with 3D when Einfach has neither an outline, a top-down icon nor a deck', async () => {
    const c = await open({});
    expect(c.has3d()).toBe(true);
    expect(c.surface()).toBe('3d');
    // Einfach stays on offer, it only does not lead.
    c.pickSurface('simple');
    TestBed.tick();
    expect(c.surface()).toBe('simple');
  });

  it('an Einfach remembered from another hull gives way there and stays stored; a remembered Einfach with an outline holds', async () => {
    localStorage.setItem('sc.codex.holo.surface', 'simple');
    expect((await open({})).surface()).toBe('3d');
    expect(localStorage.getItem('sc.codex.holo.surface')).toBe('simple');
    TestBed.resetTestingModule();
    expect((await open({ silhouette: silhouetteWithAnchor('hp_gun') })).surface()).toBe('simple');
  });

  it('stays on Einfach with an outline, and with the top-down icon as long as that loads', async () => {
    expect((await open({ silhouette: silhouetteWithAnchor('hp_gun') })).surface()).toBe('simple');
    TestBed.resetTestingModule();
    const icon = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><path d="M0 0h8v8H0z"/></svg>');
    const c = await open({ previewSilhouette: icon });
    expect(c.previewFailed()).toBe(false);
    expect(c.surface()).toBe('simple');
    c.previewFailed.set(true);
    TestBed.tick();
    expect(c.surface()).toBe('3d');
  });
});

describe('CodexHoloStageComponent sound (cx-sound)', () => {
  let started: { freq: number; gain: number }[];
  let realCtx: unknown;

  class FakeParam {
    value = 0;
    last = 0;
    setValueAtTime(v: number) { this.value = v; this.last = Math.max(this.last, v); return this; }
    exponentialRampToValueAtTime(v: number) { this.last = Math.max(this.last, v); return this; }
  }
  class FakeCtx {
    state = 'running';
    currentTime = 0;
    destination = {};
    createOscillator() {
      const frequency = new FakeParam();
      const node = {
        type: 'sine',
        frequency,
        connect: (g: { gain: FakeParam }) => ({ connect: () => { node.gainNode = g; } }),
        gainNode: null as { gain: FakeParam } | null,
        start: () => started.push({ freq: frequency.value, gain: node.gainNode?.gain.last ?? 0 }),
        stop: () => undefined,
      };
      return node;
    }
    createGain() { return { gain: new FakeParam() }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }

  beforeEach(() => {
    started = [];
    realCtx = (window as unknown as { AudioContext: unknown }).AudioContext;
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeCtx;
    localStorage.removeItem('sc.codex.holo.sound');
  });
  afterEach(() => {
    (window as unknown as { AudioContext: unknown }).AudioContext = realCtx;
    localStorage.removeItem('sc.codex.holo.sound');
  });

  it('is off by default and silent until switched on', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    expect(c.soundOn()).toBe(false);
    c.has3d.set(true);
    c.pickSurface('3d');
    expect(started.length, 'no sound while off').toBe(0);
  });

  it('plays quiet tones once on: toggle blip, view + Einsatz switch, every gain <= 0.05', async () => {
    const fixture = await setup();
    const c = fixture.componentInstance;
    c.toggleSound();
    expect(started.length, 'confirmation blip').toBe(1);
    c.has3d.set(true);
    c.pickSurface('3d');
    expect(started.length, 'view switch tick').toBe(2);
    fixture.componentRef.setInput('activeMissionId', 'combat');
    fixture.detectChanges();
    expect(started.length, 'Einsatz switch tick').toBe(3);
    c.tone('arrive');
    expect(started.length, 'arrival = two notes').toBe(5);
    expect(started.every((s) => s.gain > 0 && s.gain <= 0.05)).toBe(true);
    expect(Object.values(HOLO_TONES).flat().every((n) => n.gain <= 0.05)).toBe(true);
  });
});

describe('CodexHoloStageComponent lower part (concept holotisch-unten r1, d2)', () => {
  const sections = [
    { section: 'weapons', slots: [slot('hp_gun', 'Gun')] },
    { section: 'missiles', slots: [slot('hp_rack', 'Rack')] },
    { section: 'shields', slots: [slot('hp_shield', 'Shield')] },
    { section: 'quantum', slots: [slot('hp_qd', 'Drive')] },
    { section: 'coolers', slots: [slot('hp_cool', 'Cooler')] },
  ] as unknown as LayoutSection[];

  it('the parts come first in four columns over the strip areas, each section where it counts (C4/C5)', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const el: HTMLElement = f.nativeElement;
    const areas = Array.from(el.querySelectorAll<HTMLElement>('.holo-below .below-area'));
    expect(areas.map((a) => a.dataset['p'])).toEqual(['offensive', 'defensive', 'movement', 'signature']);
    const secs = (a: HTMLElement) => Array.from(a.querySelectorAll('[data-sec]')).map((d) => d.getAttribute('data-sec'));
    expect(secs(areas[0])).toEqual(['weapons', 'missiles']);
    expect(secs(areas[1])).toEqual(['shields']);
    expect(secs(areas[2])).toEqual(['quantum']);
    expect(secs(areas[3])).toEqual(['coolers']);
    // No "Antrieb & Systeme" merge across columns.
    expect(el.querySelector('.holo-below .mod-sec.merged')).toBeNull();
    // The page ends with the parts: the perspective tiles are gone (the strip's fold-out panels replace them).
    expect(el.querySelector('sc-codex-holo-perspectives.below-persp')).toBeNull();
  });

  it('has no side column below the first screen (sources live in the Akte) and holds no chip filter row (C6/C8)', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.holo-below .below-side')).toBeNull();
    expect(el.querySelector('.holo-below .chip, .holo-below [role="toolbar"]')).toBeNull();
  });

  it('the strip carries the four perspective areas in its dock (C9)', async () => {
    const f = await setup({ primaryModuleSections: sections });
    const el: HTMLElement = f.nativeElement;
    (el.querySelector('sc-codex-holo-strip .hs-toggle') as HTMLButtonElement).click();
    f.detectChanges();
    const dock = el.querySelector('sc-codex-holo-strip .hs-panel')!;
    expect(dock.querySelector('.hp-energy')).toBeTruthy();
    expect(dock.querySelector('sc-codex-holo-perspectives.in-dock.row')).toBeTruthy();
  });

  const room = (key: string) => ({ key, name: null, pos: [0, 0, 0], floorZ: null, height: 3, shapes: [[[-2, -2], [2, -2], [2, 2], [-2, 2]]] });
  // pickSurface remembers a Schema sub-view; no spec may hand it to the next.
  afterEach(() => localStorage.removeItem('sc.codex.holo.surface'));
  const named = (key: string, en: string) => ({ ...room(key), name: { en, de: en } });
  const twoDecks = [
    { key: 'D1', name: { en: 'Deck 1', de: 'Deck 1' }, order: 0, rooms: [named('R1', 'Cockpit'), named('R2', 'Cargo Bay')] },
    { key: 'D2', name: { en: 'Deck 2', de: 'Deck 2' }, order: 1, rooms: [named('R4', 'Engineering')] },
    { key: 'D3', name: null, order: 2 },
  ];
  /** A freighter with its interior (concept 20261117-1810): 48 of 96 SCU located, on Deck 2. */
  function shipWithInterior(): CodexDetail {
    const d = detailWithPorts(['hp_gun']);
    return {
      ...d,
      payload: {
        role: '@vehicle_class_MediumFreight',
        cargoScu: 96,
        interior: {
          pois: [
            { cat: 'door', pos: [0, 0, 0], deck: 'D1', door: { kind: 'room', breachable: true, panel: null } },
            { cat: 'lift', pos: [1, 1, 0], deck: 'D2', room: 'R4' },
            { cat: 'medBed', pos: [1, 1, 0], deck: 'D1', room: 'R1' },
          ],
          cargoGrids: [{ port: 'g1', cls: 'Grid', dims: [2.5, 2.5, 2.5], pos: [0, 0, 0], scu: 48, deck: 'D2', room: 'R4' }],
          lifts: [{ at: [1, 1], stops: [0, 3], decks: ['D1', 'D2'] }],
          cargoScuLocated: 48,
          cargoGaps: [{ port: 'g2', reason: 'noClass' }],
        },
      },
    } as unknown as CodexDetail;
  }

  it('B1: one view group „Ansicht“ (Akte · 3D · Einfach · Oben · Seite · Front), no Außen/Innen and no deck thumbnails', async () => {
    const f = await setup();
    f.componentRef.setInput('decks', twoDecks);
    f.detectChanges();
    const c = f.componentInstance;
    expect(c.viewGroups().length).toBe(1);
    expect(c.viewGroups()[0].items.map((i) => i.id)).toEqual(['akte', '3d', 'simple', 'top', 'side', 'front']);
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('.vw-thumb[data-view^="deck:"]')).toBeNull();
    // Decks with rooms make 3D possible even without a hull model (the interior in its ghost).
    expect(c.viewGroups()[0].items.find((i) => i.id === '3d')!.disabledKey).toBeNull();
  });

  it('B1: the deck filter offers Alle, Alle Decks and every deck with rooms; it applies to Einfach and to 3D', async () => {
    const f = await setup();
    const c = f.componentInstance;
    expect(c.deckFilterChips()).toEqual([]);
    f.componentRef.setInput('decks', twoDecks);
    f.detectChanges();
    expect(c.deckFilterChips().map((d) => d.id)).toEqual(['hull', 'all', 'D1', 'D2']);
    const el: HTMLElement = f.nativeElement;
    // Einfach: "Alle Decks" is a 3D view only.
    c.pickSurface('simple');
    f.detectChanges();
    expect(el.querySelector('.vd-chip[data-deck="all"]')!.getAttribute('aria-disabled')).toBe('true');
    el.querySelector<HTMLButtonElement>('.vd-chip[data-deck="D2"]')!.click();
    f.detectChanges();
    expect(c.deckFilter()).toBe('D2');
    expect(c.tableDeck()?.key).toBe('D2');
    expect(el.querySelector('sc-ship-deck-plan.deck-sheet')).toBeTruthy();
    expect(el.querySelector('sc-codex-holo-table .shipwrap')).toBeNull();
    // With a deck on, the parts filters make way.
    expect(el.querySelector('.vf-chip.all')).toBeNull();
    // 3D keeps the deck: the interior in the hull's ghost.
    c.pickSurface('3d');
    f.detectChanges();
    expect(c.interior3d()?.focus).toBe('D2');
    expect(c.tableDeck()).toBeNull();
    // "Alle Decks" in 3D: every deck equal.
    c.pickDeck('*');
    expect(c.interior3d()?.focus).toBeNull();
    // Picking a part goes back to the hull, where its marker is.
    c.inspectPin('hp_gun');
    expect(c.deckFilter()).toBeNull();
    expect(c.tableDeck()).toBeNull();
  });

  it('B8/B9: a ship opens on its role preset — groups and start deck — and nothing of a change survives a new hull', async () => {
    const f = await setup({ detail: shipWithInterior() });
    f.componentRef.setInput('decks', twoDecks);
    // A new hull applies the preset (the decks arrive with the detail on the page).
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter' });
    f.detectChanges();
    const c = f.componentInstance;
    expect(c.rolePreset()).toBe('cargo');
    expect([...c.interiorGroups()].sort()).toEqual(['cargo', 'doors', 'ways']);
    // Cargo preset: the deck with the most SCU.
    expect(c.deckFilter()).toBe('D2');
    expect(c.presetUntouched()).toBe(true);
    c.toggleGroup('med');
    expect(c.interiorGroups().has('med')).toBe(true);
    expect(c.presetUntouched()).toBe(false);
    c.resetPreset();
    expect(c.interiorGroups().has('med')).toBe(false);
    expect(c.presetUntouched()).toBe(true);
    c.toggleGroup('med');
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter_2' });
    f.detectChanges();
    expect(c.interiorGroups().has('med')).toBe(false);
  });

  it('#542: chips only for groups the ship has; one missing on this deck stays in place, greyed out', async () => {
    const f = await setup();
    f.componentRef.setInput('decks', twoDecks);
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter' });
    f.detectChanges();
    const c = f.componentInstance;
    const el: HTMLElement = f.nativeElement;
    const chips = () => [...el.querySelectorAll<HTMLButtonElement>('.ig-chip')];
    const chip = (g: string) => el.querySelector<HTMLButtonElement>(`.ig-chip[data-g="${g}"]`)!;
    const off = () => chips().filter((b) => b.getAttribute('aria-disabled') === 'true').map((b) => b.dataset['g']);
    expect(c.tableDeck()?.key).toBe('D2');
    expect(chips().map((b) => b.dataset['g'])).toEqual(['cargo', 'ways', 'med', 'doors']);
    expect(off()).toEqual(['med', 'doors']);
    // Doors are in the preset, but none stands here: not shown as on, reachable for the reason, a click changes nothing.
    expect(chip('doors').getAttribute('aria-pressed')).toBe('false');
    expect(chip('doors').classList.contains('on')).toBe(false);
    expect(chip('doors').disabled).toBe(false);
    chip('doors').click();
    expect(c.interiorGroups().has('doors')).toBe(true);
    expect(c.presetUntouched()).toBe(true);
    // The other deck: the same chips in the same order, the selection kept.
    c.pickDeck('D1');
    f.detectChanges();
    expect(chips().map((b) => b.dataset['g'])).toEqual(['cargo', 'ways', 'med', 'doors']);
    expect(off()).toEqual(['cargo', 'ways']);
    expect(chip('doors').getAttribute('aria-pressed')).toBe('true');
    chip('med').click();
    expect(c.interiorGroups().has('med')).toBe(true);
    c.resetPreset();
    expect(c.presetUntouched()).toBe(true);
    // 3D with every deck: nothing is missing.
    c.pickSurface('3d');
    c.pickDeck('*');
    f.detectChanges();
    expect(chips().length).toBe(4);
    expect(off()).toEqual([]);
  });

  it('#542: a group only on a deck without a floor plan has a chip in 3D, none in Einfach', async () => {
    const f = await setup();
    const bare = { ...twoDecks[1], key: 'D9', order: 3, rooms: [{ ...named('R9', 'Cockpit'), shapes: [], tris: [] }] };
    f.componentRef.setInput('decks', [...twoDecks, bare]);
    const d = shipWithInterior();
    const interior = (d.payload as unknown as { interior: { pois: object[] } }).interior;
    const pois = [...interior.pois, { cat: 'fireExt', pos: [0, 0, 0], deck: 'D9', room: 'R9' }];
    f.componentRef.setInput('detail', { ...d, classNameSlug: 'misc_bare', payload: { ...(d.payload as object), interior: { ...interior, pois } } });
    f.detectChanges();
    const c = f.componentInstance;
    const fire = () => f.nativeElement.querySelector('.ig-chip[data-g="fire"]');
    expect(c.tableDeck()).not.toBeNull();
    expect(fire()).toBeNull();
    c.pickSurface('3d');
    c.pickDeck('*');
    f.detectChanges();
    expect(fire()).not.toBeNull();
  });

  it('#542: a ship with nothing to switch on shows no chips row, preset and reset included', async () => {
    const f = await setup();
    f.componentRef.setInput('decks', twoDecks);
    const d = shipWithInterior();
    const payload = d.payload as unknown as { interior: object };
    f.componentRef.setInput('detail', { ...d, classNameSlug: 'misc_empty', payload: { ...payload, interior: { ...payload.interior, pois: [], cargoGrids: [] } } });
    f.detectChanges();
    const c = f.componentInstance;
    c.pickSurface('simple');
    c.pickDeck('D1');
    f.detectChanges();
    expect(c.tableDeck()?.key).toBe('D1');
    expect(c.interior()).not.toBeNull();
    expect(f.nativeElement.querySelector('sc-codex-holo-interior-chips')).toBeNull();
  });

  /** The Raptor's extract (#536): one catch-all deck, its only room a bare point, the elements all on it. */
  const pointRoom = { ...named('R9', 'Cockpit'), shapes: [], tris: [] };
  const pointDeck = { key: 'unassigned', name: { en: 'All rooms', de: 'Alle Räume' }, order: 0, fallback: true, rooms: [pointRoom] };
  const raptor = (slug: string): CodexDetail => {
    const d = detailWithPorts(['hp_gun']);
    return { ...d, classNameSlug: slug, payload: { role: '@vehicle_class_cleaning', interior: {
      pois: [{ cat: 'door', pos: [1, 0.1, -0.2], deck: 'unassigned', door: { kind: 'inner', breachable: false, panel: null } }],
      cargoGrids: [], lifts: [], cargoScuLocated: 0, cargoGaps: [],
    } } } as unknown as CodexDetail;
  };

  it('#536: a ship whose only deck has no outlines opens on its hull; the deck is greyed out with its reason', async () => {
    const f = await setup({ silhouette: silhouetteWithAnchor('hp_gun') });
    f.componentRef.setInput('decks', [pointDeck]);
    f.componentRef.setInput('detail', raptor('misc_raptor'));
    f.detectChanges();
    const c = f.componentInstance;
    const el: HTMLElement = f.nativeElement;
    expect(c.interior()).not.toBeNull();
    expect(c.presetDeck()).toBeNull();
    expect(c.deckFilter()).toBeNull();
    expect(c.presetUntouched()).toBe(true);
    expect(c.activeView()).toBe('simple');
    expect(el.querySelector('sc-ship-deck-plan.deck-sheet')).toBeNull();
    expect(el.querySelector('sc-codex-holo-table .shipwrap')).toBeTruthy();
    // No hull model in this fixture and no floor plan: the 3D view has nothing to show either.
    expect(c.can3d()).toBe(false);
    expect(c.deckFilterChips().map((d) => [d.id, d.disabledKey])).toEqual([['hull', null], ['unassigned', 'codex.holo.interior.deckNoPlan']]);
    const chip = el.querySelector<HTMLButtonElement>('.vd-chip[data-deck="unassigned"]')!;
    expect(chip.getAttribute('aria-disabled')).toBe('true');
    expect(chip.disabled, 'stays reachable for its tooltip').toBe(false);
    chip.click();
    // No side door either: the search, an element pick and the 3D scene's deck click.
    c.onRoomSelect({ key: 'R9', deck: 'unassigned', label: 'Cockpit' });
    c.onInteriorPick({ kind: 'poi', index: 0 });
    c.pickDeck('unassigned');
    f.detectChanges();
    expect(c.deckFilter()).toBeNull();
    expect(c.interiorPick()).toBeNull();
    expect(c.roomRefs()).toEqual([]);
    expect(el.querySelector('sc-ship-deck-plan.deck-sheet')).toBeNull();
  });

  it('#536: beside decks with a floor plan the start deck skips the one without, even when it holds the most', async () => {
    const f = await setup();
    f.componentRef.setInput('decks', [...twoDecks.slice(0, 1), { ...pointDeck, key: 'D2', fallback: false }]);
    // The freighter's SCU all sit on D2.
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter' });
    f.detectChanges();
    const c = f.componentInstance;
    expect(c.deckFilter()).toBe('D1');
    expect(c.tableDeck()?.key).toBe('D1');
    expect(c.deckFilterChips().filter((d) => d.disabledKey === 'codex.holo.interior.deckNoPlan').map((d) => d.id)).toEqual(['D2']);
    // "Alle Decks" in 3D still draws every element: one on the plan-less deck can be picked there.
    c.pickSurface('3d');
    c.pickDeck('*');
    c.onInteriorPick({ kind: 'grid', index: 0 });
    expect(c.interiorPick()).toEqual({ kind: 'grid', index: 0 });
    expect(c.interior3d()?.focus).toBeNull();
  });

  it('#536: a floor that is only a triangle mesh counts as a floor plan', async () => {
    const f = await setup();
    f.componentRef.setInput('decks', [{ ...pointDeck, rooms: [{ ...pointRoom, tris: [[[0, 0], [2, 0], [0, 2]]] }] }]);
    f.componentRef.setInput('detail', raptor('misc_mesh'));
    f.detectChanges();
    expect(f.componentInstance.deckFilter()).toBe('unassigned');
    expect(f.componentInstance.tableDeck()?.key).toBe('unassigned');
  });

  it('B5/B6/B10: a room fills Bauteile, an element is picked on its deck, the cargo gap is named', async () => {
    const f = await setup({ detail: shipWithInterior() });
    f.componentRef.setInput('decks', twoDecks);
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter' });
    f.detectChanges();
    const c = f.componentInstance;
    c.pickSurface('simple');
    expect(c.cargoGap()).toEqual({ located: 48, total: 96 });
    c.onRoomSelect({ key: 'R4', deck: 'D2', label: 'Engineering' });
    f.detectChanges();
    expect(c.panelTab()).toBe('parts');
    const card = c.roomCard()!;
    expect(card.deckLabel).toBe('Deck 2');
    expect(card.contents?.scu).toBe(48);
    expect(card.contents?.elements).toBe(2);
    const el: HTMLElement = f.nativeElement;
    expect(el.querySelector('sc-codex-holo-interior .card h3')?.textContent?.trim()).toBe('Engineering');
    // The med bed stands on Deck 1: picking it moves the filter there and lets the room go.
    c.onInteriorPick({ kind: 'poi', index: 2 });
    f.detectChanges();
    expect(c.deckFilter()).toBe('D1');
    expect(c.deckRoom()).toBeNull();
    expect(c.tableDeck()?.pick).toEqual({ kind: 'poi', index: 2 });
    expect(el.querySelector('sc-ship-deck-plan .ov-pick')).toBeTruthy();
    expect(el.querySelector('.vd-gap')).toBeTruthy();
  });

  it('B11: deck pick, group toggle, element pick and parts search each send their event, never the search text', async () => {
    const f = await setup({ detail: shipWithInterior() });
    f.componentRef.setInput('decks', twoDecks);
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter' });
    f.detectChanges();
    const c = f.componentInstance;
    const track = vi.spyOn(TestBed.inject(AnalyticsService), 'track');
    c.pickSurface('simple');
    c.pickDeck('D1');
    expect(track).toHaveBeenCalledWith('codex:deck_select', { ship: 'misc_freighter', deck: 'D1', view: '2d' });
    c.toggleGroup('med');
    expect(track).toHaveBeenCalledWith('codex:interior_filter_toggle', { group: 'med', on: true });
    c.onInteriorPick({ kind: 'poi', index: 1 });
    expect(track).toHaveBeenCalledWith('codex:interior_element_select', { ship: 'misc_freighter', kind: 'lift', deck: 'D2' });
    c.onPartsSearch({ scope: 'both', hits: 3 });
    expect(track).toHaveBeenCalledWith('codex:parts_search', { scope: 'both', hits: 3 });
    expect(JSON.stringify(track.mock.calls)).not.toMatch(/query|text|term/);
  });

  it('B7: a search hit jumps to it — a room opens on its deck, an element type picks its first element', async () => {
    const f = await setup({ detail: shipWithInterior() });
    f.componentRef.setInput('decks', twoDecks);
    f.componentRef.setInput('detail', { ...shipWithInterior(), classNameSlug: 'misc_freighter' });
    f.detectChanges();
    const c = f.componentInstance;
    c.panelTab.set('parts');
    f.detectChanges();
    const el: HTMLElement = f.nativeElement;
    const search = (q: string) => {
      const input = el.querySelector<HTMLInputElement>('sc-codex-holo-interior .srch input')!;
      expect(el.querySelector('sc-codex-holo-interior .srch svg')).toBeTruthy(); // the magnifier
      input.value = q;
      input.dispatchEvent(new Event('input'));
      f.detectChanges();
      return Array.from(el.querySelectorAll<HTMLButtonElement>('sc-codex-holo-interior .hits .row'));
    };
    const rooms = search('Engineering');
    expect(rooms.length).toBeGreaterThan(0);
    rooms[0].click();
    f.detectChanges();
    expect(c.deckFilter()).toBe('D2');
    expect(c.deckRoom()).toBe('R4');
    // No translations in the spec: the element type is found by its group / label key.
    const lifts = search('lift');
    expect(lifts.length).toBe(1);
    lifts[0].click();
    f.detectChanges();
    expect(c.interiorPick()).toEqual({ kind: 'poi', index: 1 });
  });

  it('old builds without an interior show no interior, never zeros', async () => {
    const f = await setup();
    f.componentRef.setInput('decks', twoDecks);
    f.detectChanges();
    const c = f.componentInstance;
    expect(c.interior()).toBeNull();
    expect(c.deckFilter()).toBeNull();
    expect(c.cargoGap()).toBeNull();
    expect(f.nativeElement.querySelector('.ig')).toBeNull();
  });
});
