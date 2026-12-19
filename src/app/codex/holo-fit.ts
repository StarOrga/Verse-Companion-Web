/**
 * Fit of a turning hologram hull into its canvas (admin feedback #392, #499).
 *
 * Pure math, no three.js: the landing's turntable directive reads the curve
 * every frame, and importing it must not pull the deferred viewer chunk in.
 */

/** Camera polar angle of the landing hologram's start view (15 deg above the horizon). */
export const HOLO_POLAR_DEG = 75;
/** Orbit radius (%) at which model-viewer's framing holds the bounding sphere with a little air. */
export const HOLO_FIT_BASE = 105;
/**
 * Share of the canvas half-height the hull may take. 0.9 leaves a little
 * more air above and below than the 0.94 of #392, which still cut the
 * hull's lowest edge at the canvas bottom (admin feedback #499).
 */
export const HOLO_FIT_MARGIN = 0.9;
/** Polar angles the fit curve samples (deg): the start view ± the hand tilt (25 deg) and a little beyond. */
export const HOLO_FIT_POLARS = { from: 45, to: 105, step: 2.5 } as const;

/**
 * Largest zoom per camera polar angle at which the hull, turned once about
 * its axis, keeps its full height on the canvas: `zooms[i]` belongs to
 * `polar0 + i · step` degrees.
 */
export interface HoloFitCurve {
  readonly polar0: number;
  readonly step: number;
  readonly zooms: readonly number[];
}

/**
 * The fit zoom for every polar angle in `polars` (deg), in one pass over the
 * vertices. `points` hands every vertex over as its distance from the turn
 * axis (`rho`) and its height (`y`), both relative to the orbit target;
 * `radius` is model-viewer's framing sphere, `fovDeg` its framed vertical
 * field of view. Perspective counts: a vertex nearer the camera stands
 * taller. Each zoom is at least 1 (model-viewer's own framing holds the whole
 * hull) and Infinity when the framing is unreadable.
 */
export function holoFitZooms(
  points: (visit: (rho: number, y: number) => void) => void,
  radius: number,
  fovDeg: number,
  polars: readonly number[],
  base = HOLO_FIT_BASE,
  margin = HOLO_FIT_MARGIN,
): number[] {
  const n = polars.length;
  const half = (fovDeg / 2) * (Math.PI / 180);
  if (!(radius > 0) || !(half > 0) || !(margin > 0) || n === 0) return polars.map(() => Number.POSITIVE_INFINITY);
  const k = 1 / (margin * Math.tan(half));
  const sp = new Float64Array(n);
  const cp = new Float64Array(n);
  const need = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const phi = polars[i] * (Math.PI / 180);
    sp[i] = Math.sin(phi);
    cp[i] = Math.cos(phi);
  }
  // A vertex turning at radius rho: its depth towards the camera is sp·rho·cos + cp·y and its
  // screen height -cp·rho·cos + sp·y; the camera distance it needs is depth + |height| / (margin·tan),
  // piecewise linear in cos, so the turn's extremes (cos = ±1) bound it.
  points((rho, y) => {
    for (let i = 0; i < n; i++) {
      const s = sp[i];
      const c = cp[i];
      const a = s * rho + c * y + Math.abs(s * y - c * rho) * k;
      const b = -s * rho + c * y + Math.abs(s * y + c * rho) * k;
      const m = a > b ? a : b;
      if (m > need[i]) need[i] = m;
    }
  });
  const distance = ((base / 100) * radius) / Math.sin(half);
  const out = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    out[i] = need[i] > 0 ? Math.max(1, Math.floor((distance / need[i]) * 100) / 100) : Number.POSITIVE_INFINITY;
  }
  return out;
}

/**
 * The fit curve over {@link HOLO_FIT_POLARS}, or over evenly spaced `only`
 * angles (one angle: a flat curve); null when the framing is unreadable.
 */
export function holoFitCurve(
  points: (visit: (rho: number, y: number) => void) => void,
  radius: number,
  fovDeg: number,
  only?: readonly number[],
): HoloFitCurve | null {
  const { from, to, step } = HOLO_FIT_POLARS;
  const polars: number[] = only ? [...only] : [];
  if (!only) for (let p = from; p <= to + 1e-9; p += step) polars.push(p);
  if (!polars.length) return null;
  const zooms = holoFitZooms(points, radius, fovDeg, polars);
  const spacing = polars.length > 1 ? polars[1] - polars[0] : 1;
  return zooms.every((z) => Number.isFinite(z)) ? { polar0: polars[0], step: spacing, zooms } : null;
}

/**
 * The fit zoom at `polarDeg`, linear between the samples (in radius, so the
 * camera distance moves evenly) and clamped to the curve's ends. Allocates
 * nothing: the turntable calls it every frame of a tilt.
 */
export function fitZoomAt(curve: HoloFitCurve, polarDeg: number): number {
  const z = curve.zooms;
  const last = z.length - 1;
  if (last < 0) return Number.POSITIVE_INFINITY;
  const t = (polarDeg - curve.polar0) / curve.step;
  if (!(t > 0)) return z[0];
  if (t >= last) return z[last];
  const i = Math.floor(t);
  const f = t - i;
  const r = (1 - f) / z[i] + f / z[i + 1];
  return 1 / r;
}

/** Orbit radius in % for a base radius and a zoom factor (zoom ≤ 0 or NaN counts as 1). */
export function orbitRadius(base: number, zoom: number): number {
  const z = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  return Math.round((base / z) * 10) / 10;
}
