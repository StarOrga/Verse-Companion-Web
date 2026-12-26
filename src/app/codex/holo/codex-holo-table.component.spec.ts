import { ApplicationRef } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { CodexHoloTableComponent, filterSchemaMarkers, parallaxOffset } from './codex-holo-table.component';
import { installFrameClock } from '../../testing/frames';
import { HoloPhase, StagePin } from './codex-holo-model';
import { ShipBlueprintService } from '../ship-blueprint/ship-blueprint.service';
import { fakeShipBlueprints } from '../ship-blueprint/ship-blueprint.testing';
import { AssetPackageService } from '../asset-package/asset-package.service';
import type { HardpointFrame, HardpointMarker } from '../hardpoint-map';
import { HoloAnchorFixture, JAVELIN_ANCHORS, NOMAD_ANCHORS, leaderPins } from '../testing/holo-anchors.fixture';
import { fakeSupabase } from '../../testing/fake-supabase';

function pin(portName: string, index: number, over: Partial<StagePin> = {}): StagePin {
  return {
    portName,
    index,
    x: 10 * index,
    y: 20,
    resolved: true,
    side: 'right',
    label: `Label ${portName}`,
    short: null,
    tone: 'accent',
    slot: null,
    section: null,
    ...over,
  };
}

const PINS: StagePin[] = [pin('hp_a', 1), pin('hp_b', 2), pin('hp_c', 3, { tone: 'gold' })];

describe('CodexHoloTableComponent', () => {
  function setup(inputs: Record<string, unknown> = {}): ComponentFixture<CodexHoloTableComponent> {
    TestBed.configureTestingModule({
      imports: [CodexHoloTableComponent],
      providers: [fakeSupabase().provider, provideTranslateService({ fallbackLang: 'en' })],
    });
    const fixture = TestBed.createComponent(CodexHoloTableComponent);
    fixture.componentRef.setInput('pins', PINS);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    return fixture;
  }

  const pinButtons = (f: ComponentFixture<CodexHoloTableComponent>): HTMLButtonElement[] =>
    Array.from((f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('button.pin'));

  afterEach(() => TestBed.resetTestingModule());

  it('keeps the table hull under a 3D layer that has not drawn yet, then hands over (D11)', () => {
    const f = setup({ viewMode: 'holo', phase: 'done', shipClassName: 'AEGS_Gladius' });
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.shipwrap')).toBeTruthy();
    f.componentRef.setInput('viewMode', '3d');
    f.detectChanges();
    expect(el.querySelector('.viewer-hold')?.classList).toContain('held');
    expect(el.querySelector('.shipwrap')).toBeTruthy();
    f.componentInstance.markDrawn();
    f.detectChanges();
    expect(el.querySelector('.viewer-hold')?.classList).not.toContain('held');
    f.componentRef.setInput('viewMode', 'holo');
    f.detectChanges();
    expect(f.componentInstance.viewerDrawn()).toBe(false);
  });

  it('draws no part dots on the held hull while the 3D model loads — they come back with the 2D view', () => {
    const f = setup({ viewMode: 'holo', phase: 'done', shipClassName: 'AEGS_Gladius' });
    expect(pinButtons(f).length).toBe(PINS.length);
    f.componentRef.setInput('viewMode', '3d');
    f.detectChanges();
    expect((f.nativeElement as HTMLElement).querySelector('.shipwrap'), 'the hull is held').toBeTruthy();
    expect(pinButtons(f).length, 'no dots on the placeholder hull').toBe(0);
    expect((f.nativeElement as HTMLElement).querySelector('.table-empty'), 'no "no parts" note either').toBeNull();
    f.componentRef.setInput('viewMode', 'holo');
    f.detectChanges();
    expect(pinButtons(f).length).toBe(PINS.length);
  });

  it('ignores a stale "drawn" and holds the hull again when 3D comes back from a deck', () => {
    const f = setup({ viewMode: '3d', phase: 'done', shipClassName: 'ANVL_Liberator' });
    const c = f.componentInstance;
    const el = f.nativeElement as HTMLElement;
    const first = c.viewerEpoch();
    c.markDrawn(first);
    f.detectChanges();
    expect(c.viewerDrawn()).toBe(true);
    // A deck turns 3D inward: the hull viewer leaves; its late "drawn" changes nothing.
    f.componentRef.setInput('interior3d', { decks: [], interior: null, focus: null, focusLabel: null, groups: [], pick: null } as never);
    f.detectChanges();
    c.markDrawn(first);
    expect(c.viewerDrawn()).toBe(false);
    // Back to the hull: a new mount — held, the outline stays on the table, the old mount cannot unhold it.
    f.componentRef.setInput('interior3d', null);
    f.detectChanges();
    expect(c.viewerEpoch()).toBeGreaterThan(first);
    c.markDrawn(first);
    f.detectChanges();
    expect(c.viewerDrawn()).toBe(false);
    expect(el.querySelector('.viewer-hold')?.classList).toContain('held');
    expect(el.querySelector('.shipwrap')).toBeTruthy();
    c.markDrawn(c.viewerEpoch());
    f.detectChanges();
    expect(el.querySelector('.viewer-hold')?.classList).not.toContain('held');
  });

  describe('immersive stage (button entry only)', () => {
    function withTouch(coarse: boolean, landscape = false): MediaQueryList[] {
      const real = window.matchMedia.bind(window);
      const lists: MediaQueryList[] = [];
      vi.spyOn(window, 'matchMedia').mockImplementation((q: string) => {
        if (q.includes('pointer: coarse')) return { matches: coarse, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList;
        if (q.includes('max-height: 500px')) return { matches: landscape, media: q, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList;
        return real(q);
      });
      return lists;
    }
    const frame = (f: ComponentFixture<CodexHoloTableComponent>) => (f.nativeElement as HTMLElement).querySelector('.silhouette-frame')!;
    const q = <T extends HTMLElement>(f: ComponentFixture<CodexHoloTableComponent>, sel: string) => (f.nativeElement as HTMLElement).querySelector<T>(sel);

    afterEach(() => document.documentElement.classList.remove('sc-immersive'));

    it('a phone on its side does NOT enter by itself - the button does', () => {
      withTouch(true, true);
      const f = setup({ viewMode: '3d' });
      expect(frame(f).classList).not.toContain('phone-full');
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      expect(frame(f).classList).toContain('phone-full');
      expect(document.documentElement.classList).toContain('sc-immersive');
    });

    it('has no immersive button on a mouse desktop', () => {
      withTouch(false);
      expect(q(setup({ viewMode: '3d' }), '.imm-btn')).toBeNull();
    });

    it('the close button leaves it and drops html.sc-immersive and the inert rest', () => {
      withTouch(true);
      const f = setup({ viewMode: 'holo' });
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      expect(q(f, 'sc-holo-immersive-hud')).toBeTruthy();
      q<HTMLButtonElement>(f, 'sc-holo-immersive-hud .close')!.click();
      f.detectChanges();
      expect(frame(f).classList).not.toContain('phone-full');
      expect(document.documentElement.classList).not.toContain('sc-immersive');
    });

    it('Escape leaves it', () => {
      withTouch(true);
      const f = setup({ viewMode: 'holo' });
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      f.detectChanges();
      expect(frame(f).classList).not.toContain('phone-full');
    });

    it('the back gesture (popstate) leaves it without navigating again', () => {
      withTouch(true);
      const f = setup({ viewMode: 'holo' });
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      const back = vi.spyOn(history, 'back');
      window.dispatchEvent(new PopStateEvent('popstate'));
      f.detectChanges();
      expect(frame(f).classList).not.toContain('phone-full');
      expect(back).not.toHaveBeenCalled();
    });

    it('turns touch-action to none only while immersive', () => {
      withTouch(true);
      const f = setup({ viewMode: 'holo' });
      expect(getComputedStyle(frame(f)).touchAction).toBe('pan-y');
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      expect(getComputedStyle(frame(f)).touchAction).toBe('none');
    });

    it('portrait: the overlay clips (never scrolls) and its stage area leaves the bottom rail band', () => {
      withTouch(true);
      const f = setup({ viewMode: 'holo' });
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      const el = frame(f) as HTMLElement;
      // overflow: hidden still scrolls programmatically; the tap's focus / scrollIntoView slid hull and HUD off screen (QA iphone14 portrait).
      expect(getComputedStyle(el).overflow).toBe('clip');
      el.scrollTop = 120; el.scrollLeft = 80;
      expect([el.scrollTop, el.scrollLeft]).toEqual([0, 0]);
      const portrait = window.matchMedia('(orientation: portrait)').matches;
      const pb = parseFloat(getComputedStyle(el).paddingBottom);
      if (portrait) expect(pb).toBeGreaterThanOrEqual(64);
      expect(parseFloat(getComputedStyle(el).paddingTop)).toBeGreaterThanOrEqual(56);
    });

    it('the stats rail chips carry a visible short label and the full name as aria-label', () => {
      withTouch(true);
      const f = setup({ viewMode: 'holo' });
      f.componentRef.setInput('hudStats', [{ id: 'offensive', titleKey: 'codex.holo.strip.offensive', leadText: '228', leadShortKey: 'codex.kpi.short.alpha', leadLabelKey: null, pct: null, deltaText: null, deltaTone: null, ghost: null, say: '', subs: [] }]);
      q<HTMLButtonElement>(f, '.imm-btn')!.click();
      f.detectChanges();
      const btn = q<HTMLButtonElement>(f, 'sc-holo-immersive-hud .rail-btn')!;
      expect(btn.querySelector('.rl')?.textContent?.trim()).toBeTruthy();
      expect(btn.getAttribute('aria-label')).toContain('228');
    });
  });

  describe('tags and callout (C9/C10/C19)', () => {
    const slot = (over: Record<string, unknown> = {}) =>
      ({ port: 'p', rawPort: 'hp_a', className: 'X', kind: null, name: 'Mantis Cooler', size: 2, grade: 'A', manufacturerCode: null, portSize: 2,
         stats: [{ labelKey: 'codex.equipped.coolingRate', value: 1200, format: 'int' }], ...over }) as unknown as StagePin['slot'];
    const typed = [
      pin('hp_a', 1, { section: 'coolers', slot: slot() }),
      pin('hp_b', 2, { section: 'weapons', slot: slot({ size: 3, portSize: 3, name: 'Gatling' }) }),
    ];

    it('names a part by its type and size, with no numbers on the pin', () => {
      const f = setup({ pins: typed });
      const labels = pinButtons(f).map((b) => b.querySelector('.pin-label')!.textContent!.trim());
      expect(labels).toEqual(['codex.holo.partType.cooler S2', 'codex.moduleSection.weapons S3']);
      expect(pinButtons(f).every((b) => b.querySelector('i')!.textContent!.trim() === '')).toBe(true);
    });

    it('shows the picked part as the full callout (type, name, values) and the tag steps aside', () => {
      const f = setup({ pins: typed, inspectedPort: 'hp_a' });
      const el = f.nativeElement as HTMLElement;
      const co = el.querySelector('sc-holo-callout')!;
      expect(co.querySelector('.k-t')!.textContent).toContain('codex.holo.partType.cooler');
      expect(co.querySelector('.nm')!.textContent).toContain('Mantis Cooler');
      expect(co.querySelectorAll('.v > span').length).toBe(3);
      expect(el.querySelectorAll('sc-holo-callout').length).toBe(1);
    });

    it('swapping from the callout names the port', () => {
      const f = setup({ pins: typed, inspectedPort: 'hp_a' });
      const swaps: string[] = [];
      f.componentInstance.portSwap.subscribe((p) => swaps.push(p));
      (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('sc-holo-callout button.sw')!.click();
      expect(swaps).toEqual(['hp_a']);
    });

    it('marks parts that differ from the stock loadout with the diamond, and legends it', () => {
      const f = setup({ pins: typed, diffPorts: new Set(['hp_b']), viewMode: 'holo' });
      const el = f.nativeElement as HTMLElement;
      expect(pinButtons(f)[1].querySelector('sc-holo-diff-marker')).not.toBeNull();
      expect(pinButtons(f)[0].querySelector('sc-holo-diff-marker')).toBeNull();
      expect(el.querySelector('.legend-diff sc-holo-diff-marker')).not.toBeNull();
    });

    it('maps the stage filters to the viewer groups', () => {
      const f = setup({ partFilter: new Set(['weapons', 'other']) });
      expect([...f.componentInstance.viewerGroups()!].sort()).toEqual(['attachments', 'other', 'weapons']);
    });
  });

  describe('pins per phase', () => {
    for (const phase of ['wait', 'hero'] as HoloPhase[]) {
      it(`renders no pins while the arrival is in phase "${phase}"`, () => {
        const fixture = setup({ phase });
        expect(pinButtons(fixture).length).toBe(0);
        expect((fixture.nativeElement as HTMLElement).classList).toContain(`ph-${phase}`);
      });
    }

    for (const phase of ['reveal', 'done'] as HoloPhase[]) {
      it(`renders every pin in phase "${phase}"`, () => {
        const fixture = setup({ phase });
        expect(pinButtons(fixture).length).toBe(3);
        expect(pinButtons(fixture).map((b) => b.querySelector('i')!.textContent!.trim())).toEqual(['', '', '']); // no numbers (C10)
      });
    }

    it('marks gold pins, the inspected pin and unresolved pins', () => {
      const fixture = setup({
        pins: [pin('hp_a', 1), pin('hp_b', 2, { tone: 'gold' }), pin('hp_c', 3, { resolved: false })],
        inspectedPort: 'hp_a',
      });
      const [a, b, c] = pinButtons(fixture);
      expect(a.classList).toContain('sel');
      expect(a.getAttribute('aria-pressed')).toBe('true');
      expect(b.classList).toContain('gold');
      expect(c.classList).toContain('unresolved');
    });

    it('shows the empty text instead of pins when the hull has no ports', () => {
      const fixture = setup({ pins: [] });
      const el = fixture.nativeElement as HTMLElement;
      expect(pinButtons(fixture).length).toBe(0);
      expect(el.querySelector('.table-empty')!.textContent).toContain('codex.holo.stage.noPorts');
    });

    it('emits pinInspect on click and hovered on pointer enter / leave', () => {
      const fixture = setup();
      const inspected: string[] = [];
      const hovered: (string[] | null)[] = [];
      fixture.componentInstance.pinInspect.subscribe((p) => inspected.push(p));
      fixture.componentInstance.hovered.subscribe((h) => hovered.push(h));
      const [first] = pinButtons(fixture);
      first.dispatchEvent(new MouseEvent('mouseenter'));
      first.dispatchEvent(new MouseEvent('mouseleave'));
      first.click();
      expect(hovered).toEqual([['hp_a'], null]);
      expect(inspected).toEqual(['hp_a']);
    });
  });

  describe('still (reduced motion)', () => {
    const sweepAnimation = (f: ComponentFixture<CodexHoloTableComponent>): string =>
      getComputedStyle((f.nativeElement as HTMLElement).querySelector('.sweep')!).animationName;

    it('sets the still class on the host and stops the looping sweep', () => {
      const fixture = setup({ still: true });
      expect((fixture.nativeElement as HTMLElement).classList).toContain('still');
      expect(sweepAnimation(fixture)).toBe('none');
    });

    it('animates the sweep without still (unless the browser itself asks for reduced motion)', () => {
      const fixture = setup();
      expect((fixture.nativeElement as HTMLElement).classList).not.toContain('still');
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        expect(sweepAnimation(fixture)).toBe('none');
      } else {
        expect(sweepAnimation(fixture)).toContain('holo-sweep');
      }
    });
  });

  describe('dense table', () => {
    it('moves the labels into a numbered key that inspects on click', () => {
      const fixture = setup({ dense: true });
      const el = fixture.nativeElement as HTMLElement;
      const keys = Array.from(el.querySelectorAll<HTMLButtonElement>('.pin-key button.pk'));
      expect(keys.length).toBe(3);
      const inspected: string[] = [];
      fixture.componentInstance.pinInspect.subscribe((p) => inspected.push(p));
      keys[1].click();
      expect(inspected).toEqual(['hp_b']);
    });

    it('has no key on a sparse table', () => {
      const fixture = setup();
      expect((fixture.nativeElement as HTMLElement).querySelector('.pin-key')).toBeNull();
    });
  });

  it('shows the legend with the missile entry only when a gold pin exists', () => {
    const withGold = setup();
    const legendText = (withGold.nativeElement as HTMLElement).querySelector('.legend')!.textContent!;
    expect(legendText).toContain('codex.holo.stage.legendConfigurable');
    expect(legendText).toContain('codex.holo.stage.legendMissiles');
    expect(legendText).not.toContain('codex.holo.stage.legendUnresolved');
  });

  it('shows the unresolved legend entry when told there are unresolved pins', () => {
    const fixture = setup({ pins: [pin('hp_a', 1, { resolved: false })], hasUnresolved: true });
    const legendText = (fixture.nativeElement as HTMLElement).querySelector('.legend')!.textContent!;
    expect(legendText).toContain('codex.holo.stage.legendUnresolved');
    expect(legendText).not.toContain('codex.holo.stage.legendMissiles');
  });

  describe('schema view', () => {
    const FRAME: HardpointFrame = { min: [-2, -5, -1], max: [2, 5, 1], source: 'bbox' };
    const MARKERS: HardpointMarker[] = [
      { port: 'hp_a', label: 'A', itemName: null, position: [0, 4, 0], top: { x: 0.5, y: 0.1 }, side: { x: 0.9, y: 0.5 }, clamped: false },
      { port: 'hp_b', label: 'B', itemName: null, position: [1, -3, 0], top: { x: 0.75, y: 0.8 }, side: { x: 0.2, y: 0.5 }, clamped: false },
    ];

    async function schemaSetup(withDrawing: boolean) {
      const blueprints = fakeShipBlueprints();
      if (withDrawing) blueprints.set('AEGS_Gladius');
      TestBed.configureTestingModule({
        imports: [CodexHoloTableComponent],
        providers: [
          fakeSupabase().provider,
          provideTranslateService({ fallbackLang: 'en' }),
          { provide: ShipBlueprintService, useValue: blueprints },
          // No package for this hull: the extractor's positions are used.
          { provide: AssetPackageService, useValue: { findRow: () => Promise.resolve(null), manifest: () => Promise.reject(new Error('none')) } },
        ],
      });
      const fixture = TestBed.createComponent(CodexHoloTableComponent);
      const inputs: Record<string, unknown> = {
        pins: PINS, viewMode: 'schema', shipClassName: 'AEGS_Gladius', hardpointFrame: FRAME, hardpointMarkers: MARKERS,
      };
      for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture;
    }

    it('draws the blueprint schema with every positioned hardpoint, labelled like its pin', async () => {
      const fixture = await schemaSetup(true);
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('sc-ship-blueprint-schema')).not.toBeNull();
      expect(el.querySelector('sc-ship-hardpoint-map')).toBeNull();
      expect(el.querySelectorAll('sc-ship-blueprint-schema g.mk').length).toBe(2);
      expect(el.querySelector('.hp-list button')!.textContent).toContain('Label hp_a');
    });

    it('opens a hardpoint from the schema in the inspector (pinInspect)', async () => {
      const fixture = await schemaSetup(true);
      const seen: string[] = [];
      fixture.componentInstance.pinInspect.subscribe((p) => seen.push(p));
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.hp-list button')[1]!.click();
      expect(seen).toEqual(['hp_b']);
    });

    it('keeps the box map for a hull without a drawing', async () => {
      const fixture = await schemaSetup(false);
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelector('sc-ship-blueprint-schema')).toBeNull();
      expect(el.querySelector('sc-ship-hardpoint-map')).not.toBeNull();
    });
  });

  describe('leader lines (#642)', () => {
    /** StagePins as the stage builds them from a fixture: anchored pins resolved. */
    function stagePins(fx: HoloAnchorFixture): StagePin[] {
      return leaderPins(fx).map((p) => pin(p.portName, p.index, { x: p.x, y: p.y, resolved: p.resolved, label: `Label ${p.index}` }));
    }

    function leaderSetup(fx: HoloAnchorFixture, inputs: Record<string, unknown> = {}) {
      TestBed.configureTestingModule({
        imports: [CodexHoloTableComponent],
        providers: [fakeSupabase().provider, provideTranslateService({ fallbackLang: 'en' })],
      });
      const fixture = TestBed.createComponent(CodexHoloTableComponent);
      // A desktop-sized surface of its own, whatever the test window is.
      const host = fixture.nativeElement as HTMLElement;
      host.style.width = '980px';
      host.style.height = '640px';
      const pins = stagePins(fx);
      const all: Record<string, unknown> = { pins, silhouette: fx.silhouette, dense: pins.length > 8, ...inputs };
      for (const [k, v] of Object.entries(all)) fixture.componentRef.setInput(k, v);
      // Render; the frame measures itself after that render (afterNextRender —
      // run by the application tick; layout is synchronous); render again.
      fixture.detectChanges();
      TestBed.inject(ApplicationRef).tick();
      fixture.detectChanges();
      return fixture;
    }

    const labels = (f: ComponentFixture<CodexHoloTableComponent>) =>
      Array.from((f.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('.leader-labels button.ll'));
    const labelFor = (f: ComponentFixture<CodexHoloTableComponent>, port: string) =>
      labels(f).find((b) => b.dataset['port'] === port)!;
    const pinFor = (f: ComponentFixture<CodexHoloTableComponent>, index: number) =>
      pinButtons(f).find((b) => b.dataset['port'] === f.componentInstance.pins().find((p) => p.index === index)!.portName)!;


    it('labels every Nomad pin in a side column, joined by a leader line, instead of the key', () => {
      const fixture = leaderSetup(NOMAD_ANCHORS);
      const el = fixture.nativeElement as HTMLElement;
      expect(fixture.componentInstance.leader()).not.toBeNull();
      expect(labels(fixture).length).toBe(17);
      expect(el.querySelectorAll('svg.leaders path').length).toBe(17);
      expect(el.querySelector('.pin-key')).toBeNull();
      // The rendered label boxes never overlap.
      const rects = labels(fixture).map((b) => b.getBoundingClientRect());
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const [a, b] = [rects[i], rects[j]];
          const hit = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
          expect(hit, `label ${i + 1} × ${j + 1}`).toBe(false);
        }
      }
      // The dots stay keyboard-silent: the labels are the tab stops.
      expect(pinFor(fixture, 1).getAttribute('tabindex')).toBe('-1');
    });

    it('hovering a label lights its pin and line, hovering a pin lights its label', () => {
      const fixture = leaderSetup(NOMAD_ANCHORS);
      const hovered: (string[] | null)[] = [];
      fixture.componentInstance.hovered.subscribe((h) => hovered.push(h));
      const port3 = NOMAD_ANCHORS.pins[2];
      labelFor(fixture, port3).dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      expect(pinFor(fixture, 3).classList).toContain('active');
      expect((fixture.nativeElement as HTMLElement).querySelectorAll('svg.leaders path.active').length).toBe(1);
      expect(hovered).toEqual([[port3]]);
      labelFor(fixture, port3).dispatchEvent(new MouseEvent('mouseleave'));
      pinFor(fixture, 5).dispatchEvent(new MouseEvent('mouseenter'));
      fixture.detectChanges();
      expect(labelFor(fixture, NOMAD_ANCHORS.pins[4]).classList).toContain('active');
      expect(pinFor(fixture, 3).classList).not.toContain('active');
      expect(labelFor(fixture, port3).classList).not.toContain('active');
    });

    it('selection marks the pin and its label; a label click inspects the port', () => {
      const fixture = leaderSetup(NOMAD_ANCHORS, { inspectedPort: NOMAD_ANCHORS.pins[0] });
      const label1 = labelFor(fixture, NOMAD_ANCHORS.pins[0]);
      expect(label1.classList).toContain('sel');
      expect(label1.getAttribute('aria-pressed')).toBe('true');
      expect(pinFor(fixture, 1).classList).toContain('sel');
      const seen: string[] = [];
      fixture.componentInstance.pinInspect.subscribe((p) => seen.push(p));
      labelFor(fixture, NOMAD_ANCHORS.pins[1]).click();
      expect(seen).toEqual([NOMAD_ANCHORS.pins[1]]);
    });

    it('lights the label of a port the host marks active (hover elsewhere on the page)', () => {
      const fixture = leaderSetup(NOMAD_ANCHORS, { activePorts: [NOMAD_ANCHORS.pins[6]] });
      expect(labelFor(fixture, NOMAD_ANCHORS.pins[6]).classList).toContain('active');
    });

    it('keeps the numbered key for the Javelin (47 pins)', () => {
      const fixture = leaderSetup(JAVELIN_ANCHORS);
      const el = fixture.nativeElement as HTMLElement;
      expect(fixture.componentInstance.leader()).toBeNull();
      expect(labels(fixture).length).toBe(0);
      expect(el.querySelectorAll('.pin-key button.pk').length).toBe(47);
    });

    it('draws no inner-edge path for a silhouette without edges', () => {
      const plain = leaderSetup(NOMAD_ANCHORS);
      expect((plain.nativeElement as HTMLElement).querySelector('svg.silhouette path.hull')).not.toBeNull();
      expect((plain.nativeElement as HTMLElement).querySelector('svg.silhouette path.hull-edges')).toBeNull();
    });

    it('draws the inner edges under the outline only when the silhouette carries them', () => {
      const edged: HoloAnchorFixture = { ...NOMAD_ANCHORS, silhouette: { ...NOMAD_ANCHORS.silhouette, edges: 'M10 10L90 90' } };
      const fixture = leaderSetup(edged);
      const e = (fixture.nativeElement as HTMLElement).querySelector('svg.silhouette path.hull-edges')!;
      expect(e.getAttribute('d')).toBe('M10 10L90 90');
      expect(e.getAttribute('fill')).toBe('none');
    });

    it('keeps the numbered key for a silhouette without anchors', () => {
      const bare: HoloAnchorFixture = { ...NOMAD_ANCHORS, silhouette: { ...NOMAD_ANCHORS.silhouette, anchors: [] } };
      const fixture = leaderSetup(bare);
      expect(labels(fixture).length).toBe(0);
      expect((fixture.nativeElement as HTMLElement).querySelectorAll('.pin-key button.pk').length).toBe(17);
    });

    it('draws no leader lines outside the holo view', () => {
      const fixture = leaderSetup(NOMAD_ANCHORS, { viewMode: 'schema' });
      expect(fixture.componentInstance.leader()).toBeNull();
    });

    it('shows the leader lines complete under reduced motion (no draw-in)', () => {
      const fixture = leaderSetup(NOMAD_ANCHORS, { still: true });
      const path = (fixture.nativeElement as HTMLElement).querySelector('svg.leaders path')!;
      expect(getComputedStyle(path).animationName).toBe('none');
      expect(getComputedStyle(path).strokeDashoffset).toMatch(/^0(px)?$/);
    });
  });

  describe('parallax (cx-parallax)', () => {
    const rect = { left: 100, top: 100, width: 400, height: 400 };

    it('centres to zero and follows the pointer to the edges', () => {
      expect(parallaxOffset(rect, 600, null)).toEqual({ x: 0, y: 0 });
      expect(parallaxOffset(rect, 600, { x: 300, y: 300 })).toEqual({ x: 0, y: 0 });
      expect(parallaxOffset(rect, 600, { x: 500, y: 300 }).x).toBe(1);
      expect(parallaxOffset(rect, 600, { x: 100, y: 300 }).x).toBe(-1);
      expect(parallaxOffset(rect, 600, { x: 900, y: 300 }).x, 'clamped').toBe(1);
    });

    it('scrolling tilts the vertical axis by a third', () => {
      const below = parallaxOffset({ ...rect, top: 400 }, 600, null);
      expect(below.y).toBeCloseTo(1 / 3, 2);
      expect(parallaxOffset({ ...rect, width: 0 }, 600, { x: 1, y: 1 })).toEqual({ x: 0, y: 0 });
    });

    it('a pointer move sets --px/--py on the frame; reduced motion never does', () => {
      const frames = installFrameClock();
      const fixture = setup({ phase: 'done' });
      // A stage-sized host: on a desktop-wide window the frame takes its height
      // from the stage, and a bare fixture host has none.
      (fixture.nativeElement as HTMLElement).style.cssText = 'display:flex;flex-direction:column;position:relative;width:600px;height:600px;';
      TestBed.inject(ApplicationRef).tick();
      const frame = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.silhouette-frame')!;
      const r = frame.getBoundingClientRect();
      expect(r.height, 'the frame has a size to point at').toBeGreaterThan(0);
      frame.dispatchEvent(new PointerEvent('pointermove', { clientX: r.right - 1, clientY: r.top + r.height / 2, pointerType: 'mouse' }));
      frames.runFrame();
      expect(Number(frame.style.getPropertyValue('--px'))).toBeGreaterThan(0.9);
      fixture.destroy();
    });

    it('reduced motion leaves the layers in place', () => {
      const frames = installFrameClock();
      const fixture = setup({ phase: 'done', still: true });
      TestBed.inject(ApplicationRef).tick();
      const frame = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.silhouette-frame')!;
      frame.dispatchEvent(new PointerEvent('pointermove', { clientX: 0, clientY: 0, pointerType: 'mouse' }));
      frames.runFrame();
      expect(frame.style.getPropertyValue('--px')).toBe('');
      fixture.destroy();
    });
  });
});

describe('filterSchemaMarkers (concept holotisch-unten r1-callout)', () => {
  const mk = (port: string) => ({ port });
  it('keeps the points of the parts the table shows, plus the part picked elsewhere', () => {
    const all = [mk('a'), mk('b'), mk('c'), mk('d')];
    expect(filterSchemaMarkers(all, ['a', 'c'], null).map((m) => m.port)).toEqual(['a', 'c']);
    expect(filterSchemaMarkers(all, ['a', 'c'], 'd').map((m) => m.port)).toEqual(['a', 'c', 'd']);
  });
  it('a hull whose ports match none keeps every point instead of an empty drawing', () => {
    expect(filterSchemaMarkers([mk('a'), mk('b')], ['x'], null).length).toBe(2);
  });
});
