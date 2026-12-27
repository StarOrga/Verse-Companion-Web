import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LANE_GAP_PX, LANE_ORDER, PhoneLaneService, ScLaneDirective, dockInLane, laneRows, measureLaneSurface } from './phone-lane';
import { isShipDetailUrl } from './ship-freeze';

const LANE_VARS = ['--sc-lane-shell-h', '--sc-lane-page-h', '--sc-lane-transient-h', '--sc-lane-reserve', '--sc-lane-page-end'];
const rootVar = (name: string) => document.documentElement.style.getPropertyValue(name);
const clearVars = () => LANE_VARS.forEach((v) => document.documentElement.style.removeProperty(v));

/** A bottom-anchored box, like a page bar or a tray. */
function box(height: number, position: 'fixed' | 'sticky' | 'static' = 'fixed', bottom = '16px'): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = `position: ${position}; bottom: ${bottom}; left: 0; width: 100px; height: ${height}px;`;
  document.body.appendChild(el);
  return el;
}

describe('laneRows (the lane order)', () => {
  it('stacks shell bar, page bar and transient bar from the bottom up, the dial and toasts above them', () => {
    expect(LANE_ORDER).toEqual(['shell', 'page', 'transient', 'dial', 'toast']);
    const r = laneRows(56, [
      { slot: 'transient', height: 120, fixed: false },
      { slot: 'page', height: 58, fixed: false },
    ]);
    // Each row is its surface plus one gap; the offsets a surface reads are sums of the rows below it.
    expect(r).toEqual({ shell: 56 + LANE_GAP_PX, page: 58 + LANE_GAP_PX, transient: 120 + LANE_GAP_PX, reserve: 0, pageKeepsLauncherLane: false });
    const pageBottom = r.shell;
    const transientBottom = pageBottom + r.page;
    const top = transientBottom + r.transient;
    expect(pageBottom).toBeGreaterThanOrEqual(56); // the page bar starts above the shell bar's top edge
    expect(transientBottom).toBeGreaterThanOrEqual(pageBottom + 58); // the transient bar starts above the page bar's
    expect(top).toBeGreaterThanOrEqual(transientBottom + 120); // toasts start above the transient bar's
  });

  it('an empty row costs nothing: no gap, the next row drops into its place', () => {
    expect(laneRows(0, [])).toEqual({ shell: 0, page: 0, transient: 0, reserve: 0, pageKeepsLauncherLane: true });
    expect(laneRows(56, [{ slot: 'transient', height: 40, fixed: true }]).page).toBe(0);
  });

  it('never covers the launcher: without a shell bar the page bar shares the launcher row and keeps its lane', () => {
    expect(laneRows(0, [{ slot: 'page', height: 58, fixed: false }]).pageKeepsLauncherLane).toBe(true);
    // With the shell bar the launcher sits in the bar's row, one row below: the page bar takes the full width.
    expect(laneRows(56, [{ slot: 'page', height: 58, fixed: false }]).pageKeepsLauncherLane).toBe(false);
  });

  it('a row is as tall as its tallest surface; only fixed surfaces reserve room at the page end', () => {
    const r = laneRows(0, [
      { slot: 'transient', height: 40, fixed: true },
      { slot: 'transient', height: 90, fixed: false },
      { slot: 'page', height: 48, fixed: true },
    ]);
    expect(r.transient).toBe(90 + LANE_GAP_PX);
    expect(r.reserve).toBe(48 + LANE_GAP_PX + 40 + LANE_GAP_PX);
  });
});

describe('measureLaneSurface', () => {
  it('counts a shown surface anchored to the bottom, fixed or sticky', () => {
    const fixed = box(58);
    const sticky = box(44, 'sticky');
    expect(measureLaneSurface(fixed, true)).toEqual({ height: 58, fixed: true });
    expect(measureLaneSurface(sticky, true)).toEqual({ height: 44, fixed: false });
    fixed.remove();
    sticky.remove();
  });

  it('is 0 while hidden, off-layout, not anchored or parked at the top (bottom: auto)', () => {
    const el = box(58);
    expect(measureLaneSurface(el, false).height).toBe(0);
    el.style.display = 'none';
    expect(measureLaneSurface(el, true).height).toBe(0);
    el.style.display = 'block';
    el.style.position = 'static';
    expect(measureLaneSurface(el, true).height).toBe(0);
    el.style.position = 'sticky';
    el.style.bottom = 'auto';
    expect(measureLaneSurface(el, true).height).toBe(0);
    el.remove();
  });
});

describe('PhoneLaneService', () => {
  let lane: PhoneLaneService;
  beforeEach(() => {
    TestBed.configureTestingModule({});
    lane = TestBed.inject(PhoneLaneService);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    clearVars();
  });

  it('a surface docks: its row is published; it undocks: the row is given back', () => {
    const bar = box(58, 'sticky');
    const handle = lane.dock('page', bar);
    expect(rootVar('--sc-lane-page-h')).toBe(`${58 + LANE_GAP_PX}px`);
    expect(rootVar('--sc-lane-transient-h')).toBe('0px');
    handle.undock();
    expect(rootVar('--sc-lane-page-h')).toBe('0px');
    bar.remove();
  });

  it('a bar hidden on scroll gives its row back and takes it again when it returns', () => {
    const bar = box(58, 'sticky');
    const handle = lane.dock('page', bar);
    handle.setShown(false);
    expect(rootVar('--sc-lane-page-h')).toBe('0px');
    handle.setShown(true);
    expect(rootVar('--sc-lane-page-h')).toBe('66px');
    handle.undock();
    bar.remove();
  });

  it('a growing bar is published in the next frame, not inside the observer (no "ResizeObserver loop")', async () => {
    const loops: string[] = [];
    const onError = (e: ErrorEvent) => loops.push(e.message);
    window.addEventListener('error', onError);
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const bar = box(58, 'sticky');
    const handle = lane.dock('transient', bar);
    await frame();
    // The bar's height follows the row it publishes, as a tray does that moves with its own offset.
    bar.style.height = 'calc(60px + var(--sc-lane-transient-h) / 2)';
    for (let i = 0; i < 12; i++) await frame();
    window.removeEventListener('error', onError);
    expect(loops).toEqual([]);
    expect(parseFloat(rootVar('--sc-lane-transient-h'))).toBeGreaterThan(100);
    handle.undock();
    bar.remove();
  });

  it('the shell bar is the bottom row; with it the page row no longer needs the launcher lane', () => {
    const bar = box(58, 'sticky');
    const handle = lane.dock('page', bar);
    expect(rootVar('--sc-lane-shell-h')).toBe('0px');
    expect(rootVar('--sc-lane-page-end')).toBe('var(--sc-fab-clear-inline)');
    lane.setShellBar(56);
    expect(rootVar('--sc-lane-shell-h')).toBe('64px');
    expect(rootVar('--sc-lane-page-end')).toBe('0px');
    lane.setShellBar(0);
    expect(rootVar('--sc-lane-page-end')).toBe('var(--sc-fab-clear-inline)');
    handle.undock();
    bar.remove();
  });

  it('a fixed tray reserves room at the page end, a sticky bar does not', () => {
    const tray = box(60, 'fixed');
    const sel = box(120, 'sticky');
    const a = lane.dock('transient', tray);
    const b = lane.dock('transient', sel);
    expect(rootVar('--sc-lane-transient-h')).toBe('128px');
    expect(rootVar('--sc-lane-reserve')).toBe('68px');
    a.undock();
    expect(rootVar('--sc-lane-reserve')).toBe('0px');
    b.undock();
    expect(lane.rows()).toEqual({ shell: 0, page: 0, transient: 0, reserve: 0, pageKeepsLauncherLane: true });
    tray.remove();
    sel.remove();
  });
});

describe('docking from a component', () => {
  const shown = signal(true);
  const off = signal(false);

  @Component({ selector: 'sc-lane-bar-host', template: '', host: { style: 'position: sticky; bottom: 16px; display: block; height: 58px; width: 100px' } })
  class BarHost {
    constructor() {
      dockInLane('page', () => shown());
    }
  }

  @Component({
    selector: 'sc-lane-tray-host',
    imports: [ScLaneDirective],
    template: `<div style="position: fixed; bottom: 16px; left: 0; width: 100px; height: 40px" scLane="transient" [scLaneOff]="off()"></div>`,
  })
  class TrayHost {
    protected readonly off = off;
  }

  /** Like the HQ page bar: hidden on scroll through a host class that takes it out of sight. */
  @Component({
    selector: 'sc-lane-hiding-bar-host',
    template: '',
    styles: [':host { position: sticky; bottom: 16px; display: block; height: 58px; width: 100px } :host(.hidden) { visibility: hidden }'],
    host: { '[class.hidden]': '!shown()' },
  })
  class HidingBarHost {
    protected readonly shown = shown;
    constructor() {
      dockInLane('page', () => shown());
    }
  }

  const mount = <T>(type: new () => T) => {
    const f = TestBed.createComponent(type);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
    TestBed.tick();
    return f;
  };

  beforeEach(() => {
    shown.set(true);
    off.set(false);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    clearVars();
  });

  it('dockInLane: the host takes the page row, follows its shown signal and leaves on destroy', () => {
    const f = mount(BarHost);
    expect(rootVar('--sc-lane-page-h')).toBe('66px');
    shown.set(false);
    f.detectChanges();
    TestBed.tick();
    expect(rootVar('--sc-lane-page-h')).toBe('0px');
    shown.set(true);
    f.detectChanges();
    TestBed.tick();
    expect(rootVar('--sc-lane-page-h')).toBe('66px');
    f.destroy();
    expect(rootVar('--sc-lane-page-h')).toBe('0px');
  });

  it('dockInLane: a bar that hides through its host class takes its row again when it returns', () => {
    const f = mount(HidingBarHost);
    expect(rootVar('--sc-lane-page-h')).toBe('66px');
    shown.set(false);
    f.detectChanges();
    TestBed.tick();
    expect(rootVar('--sc-lane-page-h')).toBe('0px');
    // The class is still on the host while the signal already says shown: measured before the render this read 0.
    shown.set(true);
    f.detectChanges();
    TestBed.tick();
    expect(rootVar('--sc-lane-page-h')).toBe('66px');
    f.destroy();
  });

  it('scLane: the element takes its row while it exists; scLaneOff keeps it out', () => {
    const f = mount(TrayHost);
    expect(rootVar('--sc-lane-transient-h')).toBe('48px');
    expect(rootVar('--sc-lane-reserve')).toBe('48px');
    f.destroy();
    expect(rootVar('--sc-lane-transient-h')).toBe('0px');
    off.set(true);
    const g = mount(TrayHost);
    expect(rootVar('--sc-lane-transient-h')).toBe('0px');
    g.destroy();
  });
});

describe('isShipDetailUrl (the frozen page)', () => {
  it('matches the Codex ship page and an own ship under HQ > Hangar, with query and fragment', () => {
    expect(isShipDetailUrl('/codex/ship/CNOU_Nomad')).toBe(true);
    expect(isShipDetailUrl('/codex/ship/CNOU_Nomad?view=classic#loadout')).toBe(true);
    expect(isShipDetailUrl('/hq/hangar/7f3c')).toBe(true);
  });
  it('leaves every other page alone', () => {
    for (const url of ['/codex', '/codex/weapon/x', '/codex/fps', '/hq', '/hq/storage', '/hq/hangar', '/hq/hangar/import', '/settings']) {
      expect(isShipDetailUrl(url)).toBe(false);
    }
  });
});
