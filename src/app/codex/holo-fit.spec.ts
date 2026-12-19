import { HOLO_FIT_POLARS, fitZoomAt, holoFitCurve, holoFitZooms } from './holo-fit';

// An ellipsoid hull of X × Y × Z, relative to its centre, as (rho, y) pairs.
function hull(x: number, y: number, z: number) {
  return (visit: (rho: number, y: number) => void) => {
    for (let a = 0; a < 64; a++) {
      for (let b = 0; b < 32; b++) {
        const t = (a / 64) * 2 * Math.PI;
        const p = (b / 31) * Math.PI;
        visit(Math.hypot((x / 2) * Math.sin(p) * Math.cos(t), (z / 2) * Math.sin(p) * Math.sin(t)), (y / 2) * Math.cos(p));
      }
    }
  };
}

describe('holo fit (#499)', () => {
  it('lets a long, flat hull zoom less the steeper it is seen from above', () => {
    const [low, start, steep] = holoFitZooms(hull(20, 6, 30), 15, 30, [85, 75, 50]);
    expect(start).toBeLessThan(low);
    expect(steep).toBeLessThan(start);
    expect(steep).toBeGreaterThanOrEqual(1);
  });

  it('samples the whole hand tilt and reads between the samples', () => {
    const curve = holoFitCurve(hull(20, 6, 30), 15, 30);
    expect(curve).not.toBeNull();
    const c = curve!;
    expect(c.polar0).toBe(HOLO_FIT_POLARS.from);
    expect(c.polar0 + (c.zooms.length - 1) * c.step).toBe(HOLO_FIT_POLARS.to);
    expect(fitZoomAt(c, 75)).toBeCloseTo(c.zooms[(75 - c.polar0) / c.step], 6);
    const mid = fitZoomAt(c, 76.25);
    const a = c.zooms[(75 - c.polar0) / c.step];
    const b = c.zooms[(77.5 - c.polar0) / c.step];
    expect(mid).toBeGreaterThanOrEqual(Math.min(a, b));
    expect(mid).toBeLessThanOrEqual(Math.max(a, b));
    // Beyond its ends the curve holds its last value.
    expect(fitZoomAt(c, 10)).toBe(c.zooms[0]);
    expect(fitZoomAt(c, 170)).toBe(c.zooms[c.zooms.length - 1]);
  });

  it('a single angle gives a flat curve; no framing gives none', () => {
    const one = holoFitCurve(hull(20, 6, 30), 15, 30, [75]);
    expect(one?.zooms.length).toBe(1);
    expect(fitZoomAt(one!, 40)).toBe(one!.zooms[0]);
    expect(holoFitCurve(hull(10, 10, 10), 0, 30)).toBeNull();
    expect(holoFitCurve(() => undefined, 5, 30)).toBeNull();
  });
});
