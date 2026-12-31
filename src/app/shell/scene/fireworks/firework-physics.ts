import type { Vec3 } from '../../../verse/pages/briefing/planet/planet-world';

/**
 * The flight of everything that burns: linear air drag plus gravity, in closed form.
 *
 *   v' = −k·v − g·up   →   x(t) = x0 + v0·e − up·vt·(t − e),   e = (1 − e^(−k·t)) / k,   vt = g / k
 *
 * Closed form means a particle is written once, at launch, and the vertex shader finds its place
 * at any time by itself (firework-gl.ts): no per-frame simulation, no per-frame upload. The
 * functions here are the same formula for the CPU, which needs to know where a rocket or a star
 * is when it sheds a spark. Lengths are planet radii, times seconds.
 */
export interface Body {
  readonly p: Vec3;
  readonly v: Vec3;
  /** Direction away from the planet's centre. */
  readonly up: Vec3;
  /** Drag (1/s). Always > 0. */
  readonly k: number;
  /** Terminal fall speed (radii/s) = gravity / drag. */
  readonly vt: number;
}

/** Seconds of undamped flight that the drag leaves of `t`. */
export const glide = (k: number, t: number): number => (1 - Math.exp(-k * t)) / k;

export function positionAt(b: Body, t: number): Vec3 {
  const e = glide(b.k, t), f = b.vt * (t - e);
  return [b.p[0] + b.v[0] * e - b.up[0] * f, b.p[1] + b.v[1] * e - b.up[1] * f, b.p[2] + b.v[2] * e - b.up[2] * f];
}

export function velocityAt(b: Body, t: number): Vec3 {
  const d = Math.exp(-b.k * t), f = b.vt * (1 - d);
  return [b.v[0] * d - b.up[0] * f, b.v[1] * d - b.up[1] * f, b.v[2] * d - b.up[2] * f];
}

/** Launch speed and terminal speed that bring a rocket to rest at height `h` after `t` seconds, with drag `k`. */
export function ascent(h: number, t: number, k: number): { v0: number; vt: number } {
  const e = glide(k, t), lift = Math.exp(k * t) - 1;
  const vt = h / (lift * e - (t - e));
  return { v0: vt * lift, vt };
}

export const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Evenly spread directions (golden spiral) with a little disorder: a shell packs its stars in a sphere, not at random. */
export function sphereDirection(i: number, n: number, rnd: () => number): Vec3 {
  const y = Math.max(-1, Math.min(1, 1 - (2 * (i + 0.5)) / n + (rnd() - 0.5) * 0.14));
  const a = i * 2.399963 + (rnd() - 0.5) * 0.35;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

/** A random direction. */
export function anyDirection(rnd: () => number): Vec3 {
  const y = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

/** Rotation matrix (row-major) about the unit axis `a`. */
export function rotation(a: Vec3, angle: number): readonly number[] {
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  const [x, y, z] = a;
  return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
}

export const turn = (m: readonly number[], v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
