import { type ChartMode, type ChartWindow, CHART_SYSTEMS, ChartLens, bodyById, chartBodyOf, chartSiteOf, discsOf, legPoints, mixPose, poseFor, poseGap, systemById } from './hq-chart.scene';
import { WORLD_BAKE } from '../world/hq-world.shaders';
import { HqChartEngine, isSoftwareRenderer, projectSpot, viewToBody } from './hq-chart.engine';

const DESKTOP: ChartWindow = { x: 80, y: 160, w: 860, h: 420 };
const PHONE: ChartWindow = { x: 16, y: 240, w: 358, h: 400 };
const stanton = systemById('stanton');
const focus = chartBodyOf('Stanton', 'ArcCorp')!;

describe('HQ star chart: scene', () => {
  it('shows every jump point and Lagrange station inside the opening', () => {
    for (const sys of CHART_SYSTEMS) {
      const lens = new ChartLens(poseFor('overview', sys, null, DESKTOP), DESKTOP);
      for (const x of sys.sites) {
        const p = lens.at(x.x, x.y, x.z);
        expect(p.x > DESKTOP.x - 8 && p.x < DESKTOP.x + DESKTOP.w + 8 && p.y > DESKTOP.y - 8 && p.y < DESKTOP.y + DESKTOP.h + 8, `${sys.id}/${x.name}`).toBe(true);
      }
    }
    const ids = systemById('stanton').sites.map((x) => x.name);
    for (const n of ['HUR-L1', 'HUR-L5', 'CRU-L1', 'ARC-L3', 'MIC-L2', 'Pyro', 'Terra', 'Nyx']) expect(ids).toContain(n);
  });

  it('finds a station or jump point by its code, its full name or its game id', () => {
    expect(chartSiteOf('Stanton', 'HUR-L1 Green Glade Station')?.name).toBe('HUR-L1');
    expect(chartSiteOf('RR_CRU_L4')?.name).toBe('CRU-L4');
    expect(chartSiteOf('Pyro', 'Checkmate')?.system).toBe(systemById('pyro').id);
    expect(chartSiteOf('Stanton', 'Area18')).toBeNull();
    for (const sys of CHART_SYSTEMS) for (const x of sys.sites) if (x.near) expect(x.near.system).toBe(sys.id);
  });

  // A loop the Direct3D compiler can unroll costs it 30 s on a Windows PC; until then no planet is drawn.
  it('no shader loop has a start the compiler knows', () => {
    const loops = WORLD_BAKE.match(/for \(int \w+ = [^;]+;/g) ?? [];
    expect(loops.length).toBeGreaterThan(3);
    for (const l of loops) expect(l).toMatch(/= zero( - 1)?;$/);
  });

  it('finds the body a place stands on by any of its names, and an unknown one on none', () => {
    expect(chartBodyOf('Stanton', 'New Babbage')?.name).toBe('microTech');
    expect(chartBodyOf('Stanton', 'ArcCorp', 'Area18')?.name).toBe('ArcCorp');
    expect(chartBodyOf('Nowhere at all')).toBeNull();
    // The system's name is no planet of it.
    expect(chartBodyOf('Pyro', 'Some Outpost')).toBeNull();
    expect(chartBodyOf('Pyro', 'Pyro I')?.name).toBe('Pyro I');
    // "Military" is not the moon Ita.
    expect(chartBodyOf('Military Outpost')).toBeNull();
    expect(systemById('PYRO').id.toLowerCase()).toBe('pyro');
    expect(systemById('unknown')).toBe(CHART_SYSTEMS[0]);
    expect(bodyById(null)).toBeNull();
  });

  for (const [name, win] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
    it(`shows every planet of every system inside the opening (${name})`, () => {
      for (const sys of CHART_SYSTEMS) {
        const lens = new ChartLens(poseFor('overview', sys, null, win), win);
        for (const b of sys.bodies.filter((x) => !x.parent)) {
          const p = lens.at(b.x, b.y, b.z);
          expect(p.x, `${sys.id}/${b.name}`).toBeGreaterThan(win.x - 8);
          expect(p.x, `${sys.id}/${b.name}`).toBeLessThan(win.x + win.w + 8);
          expect(p.y, `${sys.id}/${b.name}`).toBeGreaterThan(win.y - 8);
          expect(p.y, `${sys.id}/${b.name}`).toBeLessThan(win.y + win.h + 8);
        }
      }
    });
  }

  it('close view: the planet in focus fills the opening; the limb is wider than it', () => {
    const disc = (mode: ChartMode) => discsOf(stanton, new ChartLens(poseFor(mode, stanton, focus, DESKTOP), DESKTOP), DESKTOP, [], focus.id).find((d) => d.key === focus.id)!;
    expect(disc('close').r).toBeGreaterThan(DESKTOP.h * 0.3);
    expect(disc('close').r).toBeLessThan(DESKTOP.h * 0.6);
    expect(disc('limb').r).toBeGreaterThan(DESKTOP.w * 0.8);
    expect(disc('limb').y - disc('limb').r).toBeGreaterThan(DESKTOP.y);
  });

  it('slot view: each slot holds its own planet, also from another system, and the chart itself is gone', () => {
    const pyro = systemById('pyro').bodies[0];
    const slots = [{ key: 'a', body: focus.id, x: 200, y: 200, r: 26 }, { key: 'b', body: pyro.id, x: 300, y: 200, r: 26 }];
    const discs = discsOf(stanton, new ChartLens(poseFor('slots', stanton, focus, DESKTOP), DESKTOP), DESKTOP, slots, focus.id);
    expect(discs.map((d) => [d.key, Math.round(d.x), Math.round(d.r)]).sort()).toEqual([['a', 200, 26], ['b', 300, 26]]);
  });

  it('a flight ends exactly on its goal and takes the shorter way around', () => {
    const a = { ...poseFor('overview', stanton, null, DESKTOP), yaw: 3 };
    const b = { ...poseFor('plan', stanton, null, DESKTOP), yaw: -3 };
    expect(poseGap(mixPose(a, b, 1), b)).toBeLessThan(1e-6);
    expect(poseGap(mixPose(a, b, 0), a)).toBeLessThan(1e-6);
    expect(Math.abs(mixPose(a, b, 0.5).yaw)).toBeGreaterThan(3);
  });

  it('a leg of the route starts and ends on its bodies and lifts off the plane between them', () => {
    const to = chartBodyOf('Stanton', 'microTech')!;
    const pts = legPoints(focus, to, 10);
    expect(pts[0][0]).toBeCloseTo(focus.x);
    expect(pts[10][2]).toBeCloseTo(to.z);
    expect(pts[5][1]).toBeGreaterThan(Math.max(focus.y, to.y));
  });
});

describe('HQ star chart: engine helpers', () => {
  it('knows a processor-drawn WebGL by its name', () => {
    expect(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))')).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 15.0.7, 256 bits)')).toBe(true);
    expect(isSoftwareRenderer('ANGLE (NVIDIA GeForce RTX 4070)')).toBe(false);
    expect(isSoftwareRenderer(null)).toBe(false);
  });

  it('puts a spot in the middle of the disc that faces it, and hides one behind the limb', () => {
    expect(viewToBody(0, 0)).toHaveLength(9);
    const mid = projectSpot({ lon: 40, lat: 10 }, { lon: 40, lat: 10 });
    expect(mid.front).toBe(true);
    expect(Math.hypot(mid.x, mid.y)).toBeLessThan(1e-6);
    expect(projectSpot({ lon: 220, lat: 0 }, { lon: 40, lat: 0 }).front).toBe(false);
  });

  it('a lost context ends the drawing instead of asking for more frames', () => {
    const lost = Object.create(HqChartEngine.prototype) as { lost: boolean; draw: (f: unknown) => boolean };
    lost.lost = true;
    expect(lost.draw({})).toBe(false);
  });

  it('gives up without WebGL2 instead of throwing', () => {
    const canvas = document.createElement('canvas');
    canvas.getContext = (() => null) as typeof canvas.getContext;
    expect(HqChartEngine.create(canvas, { accent: [0, 1, 1], maxDpr: 1, onLost: () => undefined, onReady: () => undefined })).toBeNull();
  });
});
