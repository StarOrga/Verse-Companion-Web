import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';
import { add, anyDirection, glide, scale } from '../firework-physics';
import { Emit, KIND, Rgb } from '../firework-shells';

/** One light of something that moves. */
export interface Light {
  readonly p: Vec3;
  readonly c: Rgb;
  /** Core size in px on a 1000 px stage. */
  readonly s: number;
}

/** Hardly any air: a piece of a movement flies straight at an even pace. */
const FREE = 0.001;
const UP: Vec3 = [0, 1, 0];

/**
 * A picture of lights that moves in any way it likes: flies, beats, flaps its wings. A particle can only
 * follow the closed form of firework-physics.ts, so the movement is cut into short straight pieces: each
 * light is written once per piece and hands over to its successor where that one begins. `pose` names the
 * lights at time `t` (0..seconds), always the same ones in the same order.
 */
export function writeMotion(seconds: number, perSecond: number, pose: (t: number) => readonly Light[], emit: Emit, at = 0): void {
  const n = Math.max(1, Math.round(seconds * perSecond)), dt = seconds / n;
  const from = pose(0).slice(), since = from.map(() => 0);
  let end = pose(dt);
  for (let i = 1; i <= n; i++) {
    const next = i < n ? pose((i + 1) * dt) : null;
    for (let j = 0; j < from.length; j++) {
      const a = from[j], b = end[j], steps = i - since[j];
      // As long as it flies straight on at the same pace in the same colour, the piece simply lasts longer.
      if (next && steady(a, b, next[j], steps)) continue;
      since[j] = i;
      from[j] = b;
      if (a.c[0] + a.c[1] + a.c[2] < 0.03) continue;
      const life = steps * dt;
      emit({ p: a.p, v: scale(add(b.p, a.p, -1), 1 / glide(FREE, life)), up: UP, k: FREE, vt: 0, at: at + (i - steps) * dt, life, size: a.s, c1: a.c, c2: a.c, kind: KIND.light });
    }
    if (next) end = next;
  }
}

/** Whether a light that went from `a` to `b` in `steps` steps does the same again in the next one. */
function steady(a: Light, b: Light, next: Light, steps: number): boolean {
  for (let i = 0; i < 3; i++) {
    if (Math.abs(next.p[i] - b.p[i] - (b.p[i] - a.p[i]) / steps) > 2e-5 || Math.abs(next.c[i] - a.c[i]) > 0.012) return false;
  }
  return Math.abs(next.s - a.s) < 0.05;
}

/** A soft shine that stands for a while: about a fire, inside a pumpkin. */
export function writeShine(p: Vec3, size: number, seconds: number, colour: Rgb, emit: Emit, at = 0): void {
  for (let t = 0; t < seconds; t += 0.45) emit({ p, v: [0, 0, 0], up: UP, k: 1, vt: 0, at: at + t, life: 1.3, size, c1: colour, c2: colour, kind: KIND.flash });
}

/** Glitter that a standing picture sheds: it falls out of random lights of it. */
export function writeShed(seconds: number, n: number, pose: (t: number) => readonly Light[], loose: number, fall: number, rnd: () => number, emit: Emit, at = 0): void {
  const steps = 24, each = Math.ceil(n / steps);
  for (let i = 0; i < steps; i++) {
    const t = seconds * ((i + 0.5) / steps), list = pose(t);
    for (let j = 0; j < each; j++) {
      const q = list[Math.min(list.length - 1, Math.floor(rnd() * list.length))], late = (rnd() * seconds) / steps;
      if (q.c[0] + q.c[1] + q.c[2] < 0.1) continue;
      emit({ p: q.p, v: scale(anyDirection(rnd), loose * rnd()), up: UP, k: 2.2, vt: fall * (0.4 + rnd()), at: at + t + late, life: 0.5 + 1.1 * rnd(), size: q.s * (0.35 + 0.35 * rnd()), c1: q.c, c2: q.c, kind: KIND.ember });
    }
  }
}

/** Embers a moving thing leaves behind: born along `path`, they keep a little of its speed, sink and go out. */
export function writeTrail(
  seconds: number, n: number, path: (t: number) => Vec3,
  o: { readonly life: number; readonly size: number; readonly c1: Rgb; readonly c2: Rgb; readonly loose: number; readonly fall: number; readonly keep?: number },
  rnd: () => number, emit: Emit, at = 0,
): void {
  for (let i = 0; i < n; i++) {
    const t = seconds * ((i + rnd()) / n), p = path(t), q = path(Math.min(seconds, t + 0.02));
    const v = add(scale(add(q, p, -1), (o.keep ?? 0.12) / 0.02), anyDirection(rnd), o.loose * rnd());
    const r = rnd();
    emit({ p, v, up: UP, k: 2.6, vt: o.fall * (0.4 + rnd()), at: at + t, life: o.life * (0.25 + 0.75 * r * r), size: o.size * (0.5 + 0.8 * rnd() ** 2), c1: o.c1, c2: o.c2, kind: KIND.ember });
  }
}

/** Flames that stand on the ground: hot at the foot, torn into tongues, with sparks that fly far above them. */
export function writeFire(from: Vec3, width: number, height: number, seconds: number, n: number, c1: Rgb, c2: Rgb, rnd: () => number, emit: Emit): void {
  const swell = (t: number): number => Math.min(1, t / 0.9) * Math.min(1, (seconds - t) / 1.3);
  for (let i = 0; i < n; i++) {
    const t = seconds * ((i + rnd()) / n), s = 0.35 + 0.65 * swell(t);
    const x = (rnd() + rnd() + rnd() - 1.5) / 1.5, spark = rnd() < 0.07;
    // Tongues: the fire licks up in changing places, and leans in over its middle.
    const lick = 0.6 + 0.4 * Math.sin(t * 5.3 + x * 7) * Math.sin(t * 2.1 + x * 3);
    const top = height * s * (spark ? 1.3 + rnd() * 0.9 : lick * (1.05 - 0.75 * x * x)), life = spark ? 1.2 + rnd() * 0.9 : 0.45 + rnd() * 0.5;
    const k = spark ? 1 : 1.6, sway = spark ? width * (rnd() - 0.5) * 2.4 : -x * width * 0.55 + (rnd() - 0.5) * width * 0.35;
    const reach = glide(k, life);
    emit({
      p: [from[0] + x * width, from[1], from[2]], v: [sway / reach, top / reach, 0], up: UP, k, vt: 0, at: t, life,
      size: spark ? 0.8 + rnd() * 0.5 : 2.2 + rnd() * 2, c1, c2, kind: KIND.ember,
    });
  }
  // Its shine on the ground, breathing with the flames.
  for (let t = 0; t < seconds; t += 0.45) {
    emit({ p: from, v: [0, 0, 0], up: UP, k: 1, vt: 0, at: t, life: 1.3, size: height * (1.6 + rnd() * 0.5), c1: scale(c1, 0.5 * swell(t + 0.2)), c2: scale(c1, 0.5 * swell(t + 0.2)), kind: KIND.flash });
  }
}

export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
/** 0 → 1 between a and b, soft at both ends. */
export const ease = (x: number, a = 0, b = 1): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
