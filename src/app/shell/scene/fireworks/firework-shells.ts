import type { Vec3 } from '../../../verse/pages/briefing/planet/planet-world';
import { Body, add, anyDirection, ascent, cross, glide, positionAt, scale, sphereDirection, velocityAt } from './firework-physics';

/**
 * What a rocket is made of. A launch writes every particle of its life at once — the climbing
 * rocket, the embers its motor sheds, the burst, the sparks each star sheds on its own way down —
 * each with its birth time and its starting place and speed; the shader does the rest.
 *
 * A tail is never a line. It is a stream of embers that leave the burning body with part of its
 * speed, are braked by the air far sooner than the body itself, sink, cool from white-hot to a dull
 * glow and go out one by one. That is why it is dense and hot behind the head, wider and
 * ragged further back, and why it bends wherever the flight bends.
 */

/** How the shader treats a particle. */
export const KIND = {
  /** A burning star: holds its colour, changes to the second one, then goes out. */
  star: 0,
  /** An ember: cools down through its life and flickers. */
  ember: 1,
  /** The burst's flash: a soft glow. */
  flash: 2,
  /** The burst's light on the ground below it, lying flat on the planet. */
  ground: 3,
  /** Smoke, lit by its own burst. */
  smoke: 4,
  /** A star that strobes. */
  strobe: 5,
  /** A light that burns evenly through its whole life: the pieces of what moves (motion.ts) join without a seam. */
  light: 6,
  /** A light that comes, shimmers and goes. */
  glow: 7,
  /** A paper lantern: `c1` its flame, `c2` its paper. Drifts sideways. */
  lantern: 8,
  /** A snowflake: swings on its way down. */
  flake: 9,
  /** A ghost light: `c1` its heart, `c2` its glow. Wanders and flickers. */
  wisp: 10,
} as const;
export type Kind = (typeof KIND)[keyof typeof KIND];

export type Rgb = readonly [number, number, number];

export interface Particle extends Body {
  /** Seconds after the launch. */
  readonly at: number;
  readonly life: number;
  /** Core size in px on a 1000 px stage; for glows (flash, ground, smoke, lantern, wisp) the radius in planet radii. */
  readonly size: number;
  readonly c1: Rgb;
  readonly c2: Rgb;
  readonly kind: Kind;
}
export type Emit = (p: Particle) => void;

export type ShellType = 'peony' | 'chrysanthemum' | 'willow' | 'palm' | 'ring' | 'crossette' | 'crackle';

/** A burst of its own kind: what a rocket turns into at `at`, `t0` seconds after its launch. */
export type Burst = (s: ShellPlan, at: Body, t0: number, rnd: () => number, emit: Emit) => void;

export interface ShellPlan {
  readonly from: Vec3;
  readonly up: Vec3;
  /** Sideways lean over the whole climb (planet radii). */
  readonly lean: Vec3;
  /** Height of the burst (planet radii). */
  readonly height: number;
  /** Radius of the burst (planet radii). */
  readonly radius: number;
  /** Seconds of climb. */
  readonly climb: number;
  readonly type: ShellType;
  /** Opens instead of the burst of its type. */
  readonly burst?: Burst;
  readonly c1: Rgb;
  readonly c2: Rgb;
  readonly stars: number;
  /** Sparks each star sheds. */
  readonly sparks: number;
  /** Embers the motor sheds. */
  readonly exhaust: number;
  /** Core size of a star (px on a 1000 px stage). */
  readonly size: number;
  /** Seconds a star burns. */
  readonly burn: number;
  /** 0..1: how bright the burst flashes. Lowered when many go off at once. */
  readonly glare: number;
}

// The metals that burn in real shells.
export const RED: Rgb = [1, 0.2, 0.16], GREEN: Rgb = [0.25, 1, 0.42], BLUE: Rgb = [0.3, 0.52, 1], VIOLET: Rgb = [0.74, 0.36, 1];
export const GOLD: Rgb = [1, 0.7, 0.28], SILVER: Rgb = [0.86, 0.93, 1], AMBER: Rgb = [1, 0.5, 0.16], TEAL: Rgb = [0.24, 0.92, 0.95], PINK: Rgb = [1, 0.4, 0.66];
export const COLOURS: readonly Rgb[] = [RED, GREEN, BLUE, VIOLET, GOLD, SILVER, AMBER, TEAL, PINK];

/** Air drag on the climbing rocket, on an ember and on smoke (1/s). */
const ROCKET_DRAG = 0.3;
const EMBER_DRAG = 3.4;
/** Share of the climb the motor burns; the rest is coasting with a few last glimmers. */
const MOTOR = 0.72;

/** A burst's stars: drag and fall per type, as shares that scale with the burst's radius. */
const BURST: Readonly<Record<ShellType, { drag: number; fall: number; spread: number; burn: number; tail: number; emberSize: number }>> = {
  peony: { drag: 1.9, fall: 0.2, spread: 0.1, burn: 1, tail: 0.45, emberSize: 0.5 },
  chrysanthemum: { drag: 1.7, fall: 0.22, spread: 0.07, burn: 1.1, tail: 0.9, emberSize: 0.55 },
  willow: { drag: 1.35, fall: 0.42, spread: 0.22, burn: 1.55, tail: 1.5, emberSize: 0.55 },
  palm: { drag: 1.3, fall: 0.36, spread: 0.12, burn: 1.25, tail: 1.15, emberSize: 0.75 },
  ring: { drag: 1.9, fall: 0.18, spread: 0.02, burn: 1, tail: 0.5, emberSize: 0.5 },
  crossette: { drag: 1.5, fall: 0.2, spread: 0.05, burn: 0.62, tail: 0.6, emberSize: 0.6 },
  crackle: { drag: 1.8, fall: 0.24, spread: 0.12, burn: 0.95, tail: 0.6, emberSize: 0.5 },
};

/** The whole life of one rocket. Returns the seconds until it bursts. */
export function writeShell(s: ShellPlan, rnd: () => number, emit: Emit): number {
  const { v0, vt } = ascent(s.height, s.climb, ROCKET_DRAG);
  const reach = glide(ROCKET_DRAG, s.climb);
  const rocket: Body = { p: s.from, v: add(scale(s.up, v0), s.lean, 1 / reach), up: s.up, k: ROCKET_DRAG, vt };
  // The fuse lets go a moment before the top, so the burst still carries a little of the climb.
  const fuse = s.climb * 0.95;
  writeRocket(s, rocket, fuse, rnd, emit);
  (s.burst ?? writeBurst)(s, { ...rocket, p: positionAt(rocket, fuse), v: scale(velocityAt(rocket, fuse), 0.5) }, fuse, rnd, emit);
  return fuse;
}

function writeRocket(s: ShellPlan, rocket: Body, fuse: number, rnd: () => number, emit: Emit): void {
  const motor = fuse * MOTOR;
  emit({ ...rocket, at: 0, life: motor, size: s.size * 1.15, c1: [1, 0.93, 0.78], c2: GOLD, kind: KIND.star });
  // Two directions square to the climb: the motor spins the rocket, so the exhaust leaves as a slow corkscrew.
  const side = cross(rocket.up, Math.abs(rocket.up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
  const e1 = scale(side, 1 / (Math.hypot(...side) || 1)), e2 = cross(rocket.up, e1);
  const spin = (13 + rnd() * 9) * (rnd() < 0.5 ? -1 : 1), phase = rnd() * 6.28;
  const puff = s.radius * 0.1;
  for (let i = 0; i < s.exhaust; i++) {
    const coasting = i > s.exhaust * 0.93;
    const t = coasting ? motor + rnd() * (fuse - motor) : motor * ((i + rnd()) / (s.exhaust * 0.93));
    const v = velocityAt(rocket, t);
    const a = phase + spin * t, out = puff * rnd() * 1.1, stray = anyDirection(rnd);
    // Thrown back out of the nozzle: it keeps only a little of the climb's speed.
    let ev = scale(v, 0.04 + rnd() * 0.2);
    ev = add(add(ev, e1, Math.cos(a) * out), e2, Math.sin(a) * out);
    ev = add(ev, stray, puff * 1.5 * rnd() ** 2);
    const hot = rnd();
    emit({
      p: positionAt(rocket, t), v: ev, up: rocket.up, k: EMBER_DRAG * (0.7 + rnd() * 0.6), vt: s.radius * (0.06 + rnd() * 0.12),
      at: t, life: (0.35 + 1.5 * hot * hot) * (0.6 + s.climb * 0.3), size: s.size * (0.26 + 0.5 * rnd() ** 2), c1: GOLD, c2: AMBER, kind: KIND.ember,
    });
  }
  // The motor's smoke, lit from the rocket above it while that is still near.
  const puffs = s.exhaust >= 400 ? Math.round(s.exhaust / 45) : 0;
  for (let i = 0; i < puffs; i++) {
    const t = motor * ((i + rnd()) / puffs);
    emit({ p: positionAt(rocket, t), v: scale(anyDirection(rnd), puff * 0.5), up: rocket.up, k: 1.5, vt: 0, at: t, life: 1 + rnd() * 0.8, size: s.radius * (0.12 + rnd() * 0.08), c1: GOLD, c2: [0.55, 0.42, 0.36], kind: KIND.smoke });
  }
}

/** Directions and speeds (share of the full one) of a burst's stars. */
function starField(s: ShellPlan, rnd: () => number): { d: Vec3; q: number; inner: boolean }[] {
  const { spread } = BURST[s.type];
  const out: { d: Vec3; q: number; inner: boolean }[] = [];
  const jitter = () => 1 - rnd() * spread;
  if (s.type === 'ring') {
    // A tilted ring around a small ball: a Saturn shell.
    const n = anyDirection(rnd), a = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
    const e1 = scale(a, 1 / Math.hypot(...a)), e2 = cross(n, e1), ring = Math.round(s.stars * 0.55);
    for (let i = 0; i < ring; i++) {
      const w = ((i + rnd() * 0.25) / ring) * Math.PI * 2;
      out.push({ d: add(scale(e1, Math.cos(w)), e2, Math.sin(w)), q: 1.12 * jitter(), inner: false });
    }
    for (let i = ring; i < s.stars; i++) out.push({ d: sphereDirection(i - ring, s.stars - ring, rnd), q: 0.55 * jitter(), inner: true });
    return out;
  }
  if (s.type === 'palm') {
    const n = Math.max(9, Math.round(s.stars * 0.16));
    for (let i = 0; i < n; i++) {
      const w = ((i + rnd() * 0.5) / n) * Math.PI * 2, lift = 0.15 + rnd() * 0.75, flat = Math.sqrt(1 - lift * lift);
      const side = cross(s.up, Math.abs(s.up[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]);
      const e1 = scale(side, 1 / (Math.hypot(...side) || 1)), e2 = cross(s.up, e1);
      out.push({ d: add(add(scale(s.up, lift), e1, Math.cos(w) * flat), e2, Math.sin(w) * flat), q: jitter(), inner: false });
    }
    return out;
  }
  // A ball, in the larger shells with a second, slower ball of the other colour inside (the pistil).
  const pistil = s.stars >= 60 && (s.type === 'peony' || s.type === 'chrysanthemum') ? Math.round(s.stars * 0.26) : 0;
  const outer = s.stars - pistil;
  for (let i = 0; i < outer; i++) out.push({ d: sphereDirection(i, outer, rnd), q: jitter(), inner: false });
  for (let i = 0; i < pistil; i++) out.push({ d: sphereDirection(i, pistil, rnd), q: 0.46 * jitter(), inner: true });
  return out;
}

/** The burst of a standard shell. */
export function writeBurst(s: ShellPlan, at: Body, t0: number, rnd: () => number, emit: Emit): void {
  const b = BURST[s.type];
  const field = starField(s, rnd);
  const speed = s.radius * b.drag, vt = s.radius * b.fall;
  const still: Omit<Body, 'p'> = { v: [0, 0, 0], up: s.up, k: 1, vt: 0 };
  const glow = scale(s.type === 'willow' || s.type === 'palm' ? GOLD : s.c1, s.glare);
  emit({ ...still, p: at.p, at: t0, life: 0.34 + s.radius * 1.4, size: s.radius * 0.95, c1: scale([1, 0.95, 0.85], s.glare), c2: glow, kind: KIND.flash });
  // The burst lights the ground below it, the more the lower it stands.
  const ground = s.radius * 1.5 + s.height * 0.5;
  emit({ ...still, p: scale(s.up, 1), at: t0, life: s.burn * 0.9, size: ground, c1: glow, c2: glow, kind: KIND.ground });
  const puffs = s.stars >= 50 ? Math.round(5 + s.radius * 30) : 0;
  for (let i = 0; i < puffs; i++) {
    const d = anyDirection(rnd);
    emit({ p: at.p, v: scale(d, speed * (0.25 + rnd() * 0.45)), up: s.up, k: 2.4, vt: vt * 0.12, at: t0 + 0.04, life: s.burn * (0.9 + rnd() * 0.6), size: s.radius * (0.3 + rnd() * 0.25), c1: glow, c2: [0.5, 0.45, 0.5], kind: KIND.smoke });
  }
  for (const f of field) {
    const c1 = f.inner ? s.c2 : s.type === 'willow' || s.type === 'palm' ? GOLD : s.c1;
    // Golden shells (willow, palm) draw their branches in gold and end in tips of the second colour.
    const c2 = f.inner || s.type !== 'peony' ? s.c2 : s.c1;
    const life = s.burn * b.burn * (0.82 + rnd() * 0.3) * (f.inner ? 0.8 : 1);
    const star: Body = { p: at.p, v: add(at.v, f.d, speed * f.q), up: s.up, k: b.drag, vt };
    const strobe = s.type === 'peony' && f.inner && s.radius > 0.06;
    emit({ ...star, at: t0, life, size: s.size * (f.inner ? 0.8 : 1), c1, c2, kind: strobe ? KIND.strobe : KIND.star });
    const own = s.type === 'palm' ? s.sparks * 3 : f.inner ? s.sparks * 0.4 : s.sparks;
    writeTail(star, t0, life, Math.round(own), s, b.tail, b.emberSize, c1, rnd, emit);
    if (s.type === 'crossette') writeSplit(star, t0, life, s, rnd, emit);
    if (s.type === 'crackle' && !f.inner) writeCrackle(star, t0, life, s, rnd, emit);
  }
}

/** The sparks a burning star sheds, spaced evenly along its path (not in time: it is fast at first). */
function writeTail(star: Body, t0: number, life: number, n: number, s: ShellPlan, tail: number, size: number, colour: Rgb, rnd: () => number, emit: Emit): void {
  const golden = s.type === 'willow' || s.type === 'palm' || s.type === 'crossette';
  const shed = life * 0.92, path = glide(star.k, shed), slow = Math.hypot(...star.v) * 0.05;
  for (let i = 0; i < n; i++) {
    // Even steps in distance while it flies outwards; the last third evenly in time, while it only falls.
    const u = (i + rnd()) / n;
    const t = u < 0.68 ? -Math.log(1 - star.k * path * 0.94 * (u / 0.68)) / star.k : shed * (0.45 + 0.55 * ((u - 0.68) / 0.32));
    const v = add(scale(velocityAt(star, t), 0.12 + rnd() * 0.16), anyDirection(rnd), slow * rnd());
    const r = rnd();
    emit({
      p: positionAt(star, t), v, up: star.up, k: EMBER_DRAG, vt: star.vt * (0.35 + rnd() * 0.5), at: t0 + t,
      life: tail * s.burn * (0.2 + 0.5 * r * r), size: s.size * size * (0.4 + 0.8 * rnd() ** 2), c1: golden ? GOLD : colour, c2: golden ? AMBER : colour, kind: KIND.ember,
    });
  }
}

/** Crossette: every star breaks into four, square to each other. */
function writeSplit(star: Body, t0: number, life: number, s: ShellPlan, rnd: () => number, emit: Emit): void {
  const p = positionAt(star, life), v = velocityAt(star, life), n = anyDirection(rnd);
  const a = cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]), e1 = scale(a, 1 / Math.hypot(...a)), e2 = cross(n, e1);
  for (let i = 0; i < 4; i++) {
    const d = i < 2 ? e1 : e2, piece: Body = { p, v: add(v, d, s.radius * 0.95 * (i % 2 ? -1 : 1)), up: star.up, k: 2.6, vt: star.vt };
    const burn = s.burn * (0.5 + rnd() * 0.12);
    emit({ ...piece, at: t0 + life, life: burn, size: s.size * 0.85, c1: s.c2, c2: s.c2, kind: KIND.star });
    writeTail(piece, t0 + life, burn, Math.ceil(s.sparks * 0.35), s, 0.5, 0.5, s.c2, rnd, emit);
  }
}

/** Crackling stars: each ends in a handful of tiny white pops. */
function writeCrackle(star: Body, t0: number, life: number, s: ShellPlan, rnd: () => number, emit: Emit): void {
  for (let i = 0; i < 5; i++) {
    const t = life * (0.82 + rnd() * 0.5), d = anyDirection(rnd);
    emit({ p: add(positionAt(star, t), d, s.radius * 0.05 * rnd()), v: scale(d, s.radius * 0.5), up: star.up, k: 5, vt: star.vt * 0.4, at: t0 + t, life: 0.09 + rnd() * 0.12, size: s.size * 0.95, c1: SILVER, c2: GOLD, kind: KIND.star });
  }
}

/** One of the thousands far down: a pop of a few sparks over a town, and its light on the ground. `sparse`: about half the sparks. */
export function writeTwinkle(from: Vec3, up: Vec3, radius: number, colour: Rgb, rnd: () => number, emit: Emit, sparse = false): void {
  const p = add(from, up, radius * (0.9 + rnd() * 0.8)), n = sparse ? 6 + Math.floor(rnd() * 4) : 9 + Math.floor(rnd() * 9), k = 2.6;
  const rise = 0.35 + rnd() * 0.25, climb: Body = { p: from, v: scale(up, (radius * 1.3) / glide(1, rise)), up, k: 1, vt: 0 };
  emit({ ...climb, at: 0, life: rise, size: 1, c1: GOLD, c2: GOLD, kind: KIND.ember });
  emit({ p, v: [0, 0, 0], up, k: 1, vt: 0, at: rise, life: 0.3, size: radius * 1.5, c1: colour, c2: colour, kind: KIND.flash });
  emit({ p: from, v: [0, 0, 0], up, k: 1, vt: 0, at: rise, life: 0.7, size: radius * 2.6, c1: colour, c2: colour, kind: KIND.ground });
  for (let i = 0; i < n; i++) {
    emit({ p, v: scale(sphereDirection(i, n, rnd), radius * k * (0.75 + rnd() * 0.3)), up, k, vt: radius * 0.4, at: rise, life: 0.6 + rnd() * 0.6, size: 0.85, c1: colour, c2: colour, kind: KIND.star });
  }
}

/** The shine over a town that celebrates for a while: a soft light on the ground, renewed every second. */
export function writeTownGlow(at: Vec3, radius: number, colour: Rgb, emit: Emit): void {
  emit({ p: at, v: [0, 0, 0], up: at, k: 1, vt: 0, at: 0, life: 3, size: radius, c1: colour, c2: colour, kind: KIND.ground });
}

/** A fountain standing on the ground: embers thrown up in a narrow cone, falling back in arcs. */
export function writeFountain(from: Vec3, up: Vec3, height: number, seconds: number, n: number, colour: Rgb, rnd: () => number, emit: Emit): void {
  const { v0, vt } = ascent(height, 0.75, 1.1);
  for (let i = 0; i < n; i++) {
    const t = seconds * ((i + rnd()) / n), swell = Math.min(1, t / 0.5) * Math.min(1, (seconds - t) / 0.8);
    const v = add(scale(up, v0 * (0.55 + rnd() * 0.5) * (0.4 + 0.6 * swell)), anyDirection(rnd), v0 * 0.17 * Math.sqrt(rnd()));
    emit({ p: from, v, up, k: 1.1, vt, at: t, life: 0.7 + rnd() * 0.8, size: 1.3 + rnd() * 0.9, c1: colour, c2: AMBER, kind: KIND.ember });
  }
}
