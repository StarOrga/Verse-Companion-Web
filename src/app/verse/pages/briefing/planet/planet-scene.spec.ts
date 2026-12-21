import type { Mock } from 'vitest';
import { fakeAsync, tick } from '@angular/core/testing';
import { CONTEXT_LOST_GRACE_MS, PlanetDrawer, PlanetScene, PlanetStatus, PlanetView, WAKE_RAMP_MS } from './planet-scene';
import { DAY_MS, project, sph } from './planet-world';

function drawer(): PlanetDrawer & { draw: Mock; clear: Mock } {
  return { draw: vi.fn().mockName('draw'), clear: vi.fn().mockName('clear'), dispose: vi.fn().mockName('dispose') } as never;
}

describe('Verse planet — scene', () => {
  const view: PlanetView = { cx: 200, cy: 200, r: 100, w: 400, h: 400 };
  let gl: HTMLCanvasElement, trains: HTMLCanvasElement, status: PlanetStatus[], first: ReturnType<typeof drawer>;

  /** A point on the planet's lit-by-city side, facing the viewer, at the frozen clock. */
  function nightFront(): readonly [number, number, number] {
    for (let lat = -1.2; lat < 1.2; lat += 0.1) {
      for (let lon = -3.1; lon < 3.1; lon += 0.1) {
        const v = sph(lat, lon), p = project(v, 0, view.cx, view.cy, view.r);
        if (p.ndl < -0.2 && p.z > 0.5) return v;
      }
    }
    throw new Error('no night side found');
  }

  function scene(reduce = false, rebuild: () => Promise<PlanetDrawer> = () => Promise.resolve(drawer())): PlanetScene {
    return new PlanetScene({
      glCanvas: gl, trainCanvas: trains, reduce, renderer: first, rebuild,
      world: { cities: [], edges: [] },
      onStatus: (s) => status.push(s),
    });
  }

  beforeEach(() => {
    gl = document.createElement('canvas');
    trains = document.createElement('canvas');
    status = [];
    first = drawer();
    vi.spyOn(Date, 'now').mockReturnValue(0); // rot 0: the scene and nightFront() agree
  });

  it('redraws the planet at 15 fps, and at once when it moved on screen', () => {
    const s = scene();
    s.draw(view, 1000);
    s.draw(view, 1030);
    expect(first.draw).toHaveBeenCalledTimes(1);
    s.draw({ ...view, cy: 201 }, 1040);
    expect(first.draw).toHaveBeenCalledTimes(2);
    s.draw({ ...view, cy: 201 }, 1110);
    expect(first.draw).toHaveBeenCalledTimes(3);
  });

  it('follows a dense screen up to two device pixels per CSS pixel, and redraws after a resize', () => {
    const s = scene();
    s.resize(300, 100, 3);
    expect([gl.width, gl.height, trains.width, trains.height]).toEqual([600, 200, 600, 200]);
    s.draw(view, 1000);
    s.resize(300, 100, 1);
    s.draw(view, 1001);
    expect(first.draw).toHaveBeenCalledTimes(2);
    expect(vi.mocked(first.draw).mock.lastCall![1]).toBe(1);
  });

  describe('pause without focus', () => {
    const TURN = (Math.PI * 2) / DAY_MS;
    const clock = (ms: number) => (Date.now as Mock).mockReturnValue(ms);
    /** The rotation the next draw uses (a new cy forces the pass past its 15 fps gate). */
    let cy = 0;
    const rotAt = (s: PlanetScene) => {
      s.draw({ ...view, cy: 200 + ++cy }, 1000 + cy);
      return vi.mocked(first.draw).mock.lastCall![0].rot as number;
    };

    it('stands while suspended, and does not jump on wake', () => {
      const s = scene();
      clock(60_000);
      const before = rotAt(s);
      expect(before).toBeCloseTo(60_000 * TURN, 6);
      s.suspend();
      clock(120_000);
      expect(rotAt(s), 'time passes, the turn stands').toBeCloseTo(before, 9);
      s.wake(0);
      expect(rotAt(s), 'no jump on the way back').toBeCloseTo(before, 9);
    });

    it('comes up to speed softly, then runs at full speed', () => {
      const s = scene();
      clock(60_000);
      const start = rotAt(s);
      s.suspend();
      clock(120_000);
      s.wake(0);
      clock(120_000 + WAKE_RAMP_MS / 2);
      const halfway = rotAt(s) - start;
      expect(halfway).toBeCloseTo((WAKE_RAMP_MS / 8) * 3 * TURN, 6);
      expect(halfway, 'slower than full speed').toBeLessThan((WAKE_RAMP_MS / 2) * TURN);
      clock(120_000 + WAKE_RAMP_MS);
      const ramped = rotAt(s) - start;
      expect(ramped).toBeCloseTo((WAKE_RAMP_MS / 2) * TURN, 6);
      clock(120_000 + WAKE_RAMP_MS + 10_000);
      expect(rotAt(s) - start - ramped, 'full speed from here on').toBeCloseTo(10_000 * TURN, 6);
    });

    it('a second pause during the soft start keeps the turn continuous', () => {
      const s = scene();
      clock(60_000);
      s.suspend();
      clock(120_000);
      s.wake(0);
      clock(120_000 + 500);
      const paused = rotAt(s);
      s.suspend();
      clock(200_000);
      s.wake(0);
      expect(rotAt(s)).toBeCloseTo(paused, 9);
    });

    it('the next visit starts from the wall clock again', () => {
      const s = scene();
      clock(60_000);
      s.suspend();
      clock(120_000);
      s.wake(0);
      s.clear();
      expect(rotAt(s)).toBeCloseTo(120_000 * TURN, 6);
    });
  });

  it('draws nothing below the viewport, and once more when disc and halo left upwards', () => {
    const s = scene();
    s.draw({ ...view, cy: 600 }, 1000);
    expect(first.draw).not.toHaveBeenCalled();
    s.draw({ ...view, cy: -100 }, 1100); // 1.08 r reach: still touches the canvas's top
    s.draw({ ...view, cy: -120 }, 1200); // gone: this one empties the canvas
    s.draw({ ...view, cy: -130 }, 1300); // and nothing changes from here on
    s.draw({ ...view, cy: -140 }, 1400);
    expect(first.draw).toHaveBeenCalledTimes(2);
    s.draw(view, 1500);
    expect(first.draw).toHaveBeenCalledTimes(3);
  });

  it('leaves the train layer alone while no train is lit, and wipes a gone train exactly once', () => {
    const s = scene();
    const ctx = trains.getContext('2d')!;
    const clear = vi.spyOn(ctx, 'clearRect');
    const net = (s as unknown as { net: { trains: object[]; position: () => readonly number[] } }).net;
    let now = 1000;
    const frames = (n: number) => { for (let i = 0; i < n; i++) s.draw(view, (now += 40)); };

    frames(3);
    expect(clear, 'an empty layer stays untouched').not.toHaveBeenCalled();

    const lit = nightFront();
    net.position = () => lit;
    net.trains.push({ visible: false });
    frames(3);
    expect(clear, 'a lit train repaints every frame').toHaveBeenCalledTimes(3);

    net.trains.length = 0;
    frames(4);
    expect(clear, 'the gone train is wiped once').toHaveBeenCalledTimes(4);
  });

  it('never moves trains under reduced motion', () => {
    const s = scene(true);
    const clear = vi.spyOn(trains.getContext('2d')!, 'clearRect').mockReturnValue(undefined as never);
    (s as unknown as { net: { trains: object[] } }).net.trains.push({ visible: false });
    s.draw(view, 1000);
    expect(first.draw).toHaveBeenCalledTimes(1);
    expect(clear).not.toHaveBeenCalled();
  });

  it('a lost context that stays lost hands over to the CSS planet', fakeAsync(() => {
    const s = scene();
    const ev = new Event('webglcontextlost', { cancelable: true });
    gl.dispatchEvent(ev);
    expect(ev.defaultPrevented, 'or the browser never restores it').toBe(true);
    s.draw(view, 1000);
    expect(first.draw).not.toHaveBeenCalled();
    tick(CONTEXT_LOST_GRACE_MS - 1);
    expect(status).toEqual([]);
    tick(1);
    expect(status).toEqual(['unavailable']);
  }));

  it('a context that comes back rebuilds and draws on, and takes the CSS planet away again', fakeAsync(() => {
    const next = drawer();
    const s = scene(false, () => Promise.resolve(next));
    gl.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    tick(CONTEXT_LOST_GRACE_MS);
    gl.dispatchEvent(new Event('webglcontextrestored'));
    tick();
    expect(status).toEqual(['unavailable', 'restored']);
    s.draw(view, 5000);
    expect(next.draw).toHaveBeenCalledTimes(1);
    expect(first.draw).not.toHaveBeenCalled();
  }));

  it('a failed rebuild stays with the CSS planet, without a blank stage', fakeAsync(() => {
    scene(false, () => Promise.reject(new Error('gone')));
    gl.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
    gl.dispatchEvent(new Event('webglcontextrestored'));
    tick(CONTEXT_LOST_GRACE_MS);
    expect(status[0]).toBe('unavailable');
  }));

  it('a parked scene empties both canvases', () => {
    const s = scene();
    const clear = vi.spyOn(trains.getContext('2d')!, 'clearRect').mockReturnValue(undefined as never);
    s.clear();
    expect(first.clear).toHaveBeenCalledTimes(1);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});
