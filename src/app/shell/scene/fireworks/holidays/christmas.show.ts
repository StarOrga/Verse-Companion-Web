import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';
import type { Act } from '../firework-acts';
import { add, anyDirection, cross, scale } from '../firework-physics';
import { BLUE, Burst, Emit, GOLD, GREEN, KIND, RED, Rgb, SILVER, ShellType } from '../firework-shells';
import type { ShowView } from '../firework-show';
import { Pt, along, figureBurst, snowflake, star } from './figures';
import { HolidayShow, frameAt, place, ride } from './holiday-show';
import { Light, ease, writeMotion, writeShine, writeTrail } from './motion';

const ICE: Rgb = [0.62, 0.86, 1], SNOW: Rgb = [0.86, 0.94, 1], WARM: Rgb = [1, 0.78, 0.42], PINE: Rgb = [0.12, 0.72, 0.3];
const BULBS: readonly Rgb[] = [WARM, RED, GREEN, WARM, BLUE, GOLD];

/** Snowflakes in the air over a stage of a million px², and how long one falls (s). */
const FLAKES = 330;
const FALL_S = 15;
/** The snow already stands in the sky when the curtain opens. */
const SNOWED_IN = 1;

const SLEIGH_S = 10.5;
const TREE = { grow: 1.8, stand: 6.4 } as const;

/** A reindeer at full gallop, looking along +x; `u` is the phase of its legs. */
function reindeer(u: number, lead: boolean): { x: number; y: number; c: Rgb; s: number }[] {
  const a = Math.sin(u), b = Math.sin(u + 2.2), c: Rgb = [1, 0.74, 0.4], out: { x: number; y: number; c: Rgb; s: number }[] = [];
  const line = (pts: readonly Pt[], n: number, k: Rgb = c, s = 1) => along(pts, n).forEach(([x, y]) => out.push({ x, y, c: k, s }));
  line([[-0.5, 0.1], [-0.42, 0.24], [0, 0.2], [0.34, 0.28], [0.58, 0.62], [0.66, 0.74], [0.9, 0.62], [0.72, 0.52], [0.48, 0.14], [0.1, 0], [-0.4, 0.02], [-0.5, 0.1]], 21);
  line([[0.38, 0.06], [0.52 + 0.16 * a, -0.18], [0.46 + 0.36 * a, -0.44]], 4);
  line([[0.32, 0.04], [0.42 + 0.16 * b, -0.18], [0.32 + 0.36 * b, -0.44]], 4);
  line([[-0.42, 0.06], [-0.48 - 0.16 * a, -0.18], [-0.42 - 0.36 * a, -0.44]], 4);
  line([[-0.36, 0.04], [-0.38 - 0.16 * b, -0.18], [-0.28 - 0.36 * b, -0.44]], 4);
  line([[0.62, 0.74], [0.5, 1.02], [0.62, 1.22]], 6, SILVER, 0.85);
  line([[0.52, 1], [0.34, 1.08]], 3, SILVER, 0.85);
  if (lead) out.push({ x: 0.92, y: 0.62, c: [1, 0.12, 0.08], s: 2.6 });
  return out;
}
const SLEIGH = [
  ...along([[-0.8, 0.72], [-0.74, 0.2], [-0.5, 0], [0.4, 0], [0.62, 0.22], [0.76, 0.56], [0.6, 0.5], [0.42, 0.3], [-0.1, 0.32], [-0.36, 0.5], [-0.62, 0.78], [-0.8, 0.72]], 38).map(([x, y]) => ({ x, y, c: RED, s: 1.05 })),
  ...along([[-0.92, -0.26], [0.6, -0.26], [0.92, -0.14], [1, 0.06]], 20).map(([x, y]) => ({ x, y, c: GOLD, s: 1 })),
  ...along([[-0.4, 0], [-0.4, -0.26]], 3).map(([x, y]) => ({ x, y, c: GOLD, s: 0.9 })),
  ...along([[0.3, 0], [0.3, -0.26]], 3).map(([x, y]) => ({ x, y, c: GOLD, s: 0.9 })),
  // The sack behind, and the one who holds the reins.
  ...along([[-0.6, 0.76], [-0.72, 1.06], [-0.44, 1.26], [-0.2, 1.04], [-0.26, 0.5]], 12).map(([x, y]) => ({ x, y, c: WARM, s: 0.95 })),
  ...along([[-0.06, 0.34], [-0.02, 0.8], [0.2, 0.84], [0.3, 0.34]], 12).map(([x, y]) => ({ x, y, c: RED, s: 1 })),
  ...along([[0.2, 0.72], [0.56, 0.62]], 5).map(([x, y]) => ({ x, y, c: RED, s: 0.9 })),
  ...along([[0, 1.06], [0.06, 0.92], [0.2, 0.9], [0.26, 1.04]], 7).map(([x, y]) => ({ x, y, c: SNOW, s: 1.05 })),
  ...along([[0, 1.1], [0.1, 1.32], [-0.14, 1.42]], 7).map(([x, y]) => ({ x, y, c: RED, s: 1 })),
  { x: -0.18, y: 1.4, c: SNOW, s: 1.5 },
];

/** Christmas: snow over the whole world, chains of lights on the towns, a tree of light at the outpost, and a sleigh. */
export class ChristmasShow extends HolidayShow {
  protected readonly hues: readonly Rgb[] = [ICE, GOLD, SNOW, RED, SILVER];
  private snow = -1;

  protected override get pace() {
    return { twinkle: [0.014, 0.045], rocket: [0.65, 1.7], hq: [8.4, 10], giant: [12, 17] } as const;
  }
  protected override get opening(): Readonly<Record<Act, number>> {
    return { twinkle: 0.2, rocket: 1.2, hq: 1.6, giant: 5 };
  }
  override get cost(): Readonly<Record<Act, number>> {
    return { twinkle: 4_000, rocket: 10_000, hq: 34_000, giant: 34_000 };
  }

  protected override hue(): Rgb {
    return this.pick(BULBS);
  }

  /** It snows as long as the towns are lit by themselves, and as much as the desk says. */
  protected override ambient(dt: number, v: ShowView): void {
    super.ambient(dt, v);
    if (!this.on.twinkle || !this.amount || v.r <= 0 || v.w <= 0 || this.roomFor(true) < this.cost.twinkle) return;
    const all = FLAKES * Math.min(2.4, (v.w * v.h) / 1e6) * (0.4 + 0.6 * this.density) * Math.min(2, this.amount), first = this.snow < 0;
    this.snow = (first ? all * SNOWED_IN : this.snow) + (dt * all) / FALL_S;
    const n = Math.floor(this.snow);
    if (n < 1) return;
    this.snow -= n;
    this.launch(true, (emit) => {
      for (let i = 0; i < n; i++) this.flake(v, first ? this.rnd() : 0, emit);
    }, true);
  }

  /** Large flakes are near: they fall faster. `along` lets one start part of the way down. */
  private flake(v: ShowView, along: number, emit: Emit): void {
    const { rnd } = this, near = rnd() ** 2.2, tall = v.h / v.r, life = FALL_S * (1.15 - 0.5 * near) * (0.9 + 0.2 * rnd()), x = (rnd() * v.w - v.cx) / v.r;
    const top = v.cy / v.r + 0.02, c = scale(SNOW, 0.42 + 0.4 * near);
    emit({ p: [x, top - along * tall, 0.5], v: [(rnd() - 0.5) * 0.004, -tall / life, 0], up: [0, 1, 0], k: 0.01, vt: 0, at: 0, life: life * (1.06 - along), size: 0.75 + 2 * near, c1: c, c2: c, kind: KIND.flake });
  }

  /** A chain of lights hung over a town. */
  protected override pop(at: Vec3, radius: number, colour: Rgb, emit: Emit): void {
    const { rnd } = this, n = 5 + Math.floor(rnd() * 4), wide = radius * (2.4 + rnd()), a = (rnd() - 0.5) * 0.9, life = 2.6 + rnd() * 2, first = Math.floor(rnd() * BULBS.length), mono = rnd() < 0.35;
    // Along the ground: sideways, and a little up the screen.
    const side = cross([0, 1, 0], at), l = Math.hypot(...side) || 1, e1 = scale(side, 1 / l), e2 = cross(at, e1);
    emit({ p: at, v: [0, 0, 0], up: at, k: 1, vt: 0, at: 0, life: life * 0.9, size: radius * 3.2, c1: mono ? colour : WARM, c2: WARM, kind: KIND.ground });
    for (let i = 0; i < n; i++) {
      const u = (i / (n - 1)) * 2 - 1, p = add(add(add(at, e1, u * wide * Math.cos(a)), e2, u * wide * Math.sin(a)), at, radius * (0.25 + 0.7 * u * u)), c = mono ? colour : BULBS[(first + i) % BULBS.length];
      emit({ p, v: [0, 0, 0], up: at, k: 1, vt: 0, at: i * 0.07, life, size: 1.3, c1: c, c2: c, kind: KIND.glow });
    }
  }

  protected override shells(big: boolean, byHand: boolean): readonly (ShellType | Burst)[] {
    const crystal = figureBurst((n, _s, rnd) => snowflake(n * (big ? 1.6 : 1.5), ICE, SNOW, rnd() * 2 - 0.6), { turn: 0.3 });
    const gold = figureBurst((n) => star(n, GOLD, WARM), { tail: 0.3 });
    if (byHand) return [gold, gold, crystal];
    return big ? [crystal, crystal, crystal, gold, gold, 'willow'] : [crystal, crystal, gold, gold, 'peony', 'chrysanthemum'];
  }

  protected override giants(): readonly (ShellType | Burst)[] {
    return [figureBurst((n, _s, rnd) => snowflake(n * 2.3, ICE, SNOW, rnd() * 2 - 0.6), { tail: 0.35, turn: 0.3 }), figureBurst((n) => star(n * 1.4, GOLD, WARM), { tail: 0.8, turn: 0.3 })];
  }

  protected override giant(v: ShowView, byHand: boolean): void {
    if (!byHand && this.nextTurn('giant') % 2) super.giant(v, byHand);
    else if (this.room(v).sky >= this.room(v).unit * 0.3 || byHand) this.sleigh(v);
  }

  /** The tree of light: a chain winds up around it, turns slowly, the star on top lights last. */
  protected override salute(v: ShowView): void {
    const { rnd } = this, { unit, sky } = this.room(v), seconds = TREE.grow + TREE.stand, berth = this.berth(seconds - 0.4), foot = this.ground(berth, this.pad(v) * 1.8);
    const tall = Math.min(unit * (berth ? 0.13 : 0.19), sky * 0.55), wide = tall * 0.36, winds = 6.5, spin = rnd() < 0.5 ? 0.9 : -0.9;
    const bulbs = this.lights(120), needles = this.lights(250), top: Vec3 = [foot[0], foot[1] + tall * 1.07, 0], crown = star(34, GOLD, [1, 0.95, 0.75]);
    /** Point of the cone at height `h` (0..1), `a` around it; the back is dimmer than the front. */
    const cone = (h: number, a: number, t: number, c: Rgb, s: number): Light => {
      const z = Math.sin(a), lit = ease(t, h * TREE.grow, h * TREE.grow + 0.25);
      return { p: [foot[0] + Math.cos(a) * wide * (1 - h), foot[1] + tall * h + z * wide * (1 - h) * -0.12, 0], c: scale(c, lit * (0.62 + 0.38 * z)), s: s * (1 + 0.25 * z) };
    };
    const seeds = Array.from({ length: needles }, () => [1 - Math.sqrt(1 - rnd() * 0.98), rnd() * 6.28, rnd()] as const);
    this.launch(true, (emit) => {
      writeMotion(seconds, 5, (t): Light[] => {
        const list: Light[] = [];
        for (let i = 0; i < bulbs; i++) {
          const h = i / bulbs, blink = 0.72 + 0.28 * Math.sin(t * 3.2 + i * 1.9);
          list.push(cone(h, h * winds * Math.PI * 2 + spin * t, t, scale(BULBS[i % BULBS.length], blink), 1.75));
        }
        for (const [h, a, w] of seeds) list.push(cone(h, a + spin * t, t, scale(PINE, 0.5 + 0.5 * w), 1.1));
        const shine = ease(t, TREE.grow - 0.1, TREE.grow + 0.4);
        return [...list, ...place(crown, top, tall * 0.085 * (0.4 + 0.6 * shine), 1.5, shine * (0.88 + 0.12 * Math.sin(t * 4)))];
      }, emit);
      emit({ p: top, v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: TREE.grow, life: 1.1, size: tall * 0.5, c1: [1, 0.95, 0.8], c2: GOLD, kind: KIND.flash });
      writeShine(foot, tall * 0.75, seconds - 0.7, scale(WARM, 0.32), emit, 0.3);
      // It lets go of its lights: they glitter down to the ground.
      const fall = Math.round(620 * this.fill);
      for (let i = 0; i < fall; i++) {
        const h = 1 - Math.sqrt(1 - rnd() * 0.98), a = rnd() * 6.28, q = cone(h, a, 99, BULBS[i % BULBS.length], 1);
        emit({ p: q.p, v: scale(anyDirection(rnd), tall * 0.22), up: [0, 1, 0], k: 1.6, vt: tall * (0.12 + 0.2 * rnd()), at: seconds, life: 0.9 + 1.7 * rnd(), size: 1.2 + 0.5 * rnd(), c1: q.c, c2: GOLD, kind: i % 3 ? KIND.star : KIND.strobe });
      }
    });
  }

  /** Santa's sleigh behind four reindeer: over the horizon, across the sky, a trail of embers behind it. */
  private sleigh(v: ShowView): void {
    const { rnd } = this, { unit } = this.room(v), dir = rnd() < 0.5 ? 1 : -1, k = unit * 0.034, wave = unit * 0.022, phase = rnd() * 6;
    const way = this.skyway(v, this.flight(v), dir), speed = 1 / SLEIGH_S;
    const path = (t: number): Vec3 => add(way(t * speed), [0, 1, 0], wave * Math.sin(t * 1.3 + phase));
    // How long the way takes over one length of the team, so that each of them rides on the path itself.
    const gap = (k * 2.05) / (Math.hypot(...add(way(0.52), way(0.48), -1)) / (0.04 * SLEIGH_S));
    this.launch(true, (emit) => {
      writeMotion(SLEIGH_S, 8, (t): Light[] => {
        const show = ease(t, 0, 0.4) * (1 - ease(t, SLEIGH_S - 0.5, SLEIGH_S)), list: Light[] = [];
        const seat = frameAt(path, t, 0.12);
        for (const d of SLEIGH) list.push({ p: ride(seat, d.x * k, d.y * k), c: scale(d.c, show), s: 1.35 * d.s });
        for (let i = 1; i <= 4; i++) {
          const o = frameAt(path, t + gap * i, 0.12);
          for (const d of reindeer(t * 7.5 + i * 1.7, i === 4)) list.push({ p: ride(o, d.x * k * 0.92, d.y * k * 0.92), c: scale(d.c, show), s: 1.25 * d.s });
          // The reins hang from one to the next.
          const back = frameAt(path, t + gap * (i - 1), 0.12), from = ride(back, k * 0.6, k * 0.5), to = ride(o, -k * 0.3, k * 0.2);
          for (const u of [0.25, 0.5, 0.75]) list.push({ p: add(add(from, add(to, from, -1), u), [0, 1, 0], -k * 0.12 * Math.sin(u * Math.PI)), c: scale(GOLD, 0.6 * show), s: 0.8 });
        }
        return list;
      }, emit);
      writeTrail(SLEIGH_S, Math.round(5_200 * this.fill), (t) => ride(frameAt(path, t, 0.12), -k * 0.9, -k * 0.25), { life: 2.6, size: 1.35, c1: GOLD, c2: WARM, loose: unit * 0.02, fall: unit * 0.018, keep: 0.06 }, rnd, emit);
      writeTrail(SLEIGH_S, Math.round(1_500 * this.fill), (t) => ride(frameAt(path, t + gap * (1 + 3 * rnd()), 0.12), 0, -k * 0.45), { life: 0.9, size: 0.9, c1: SNOW, c2: ICE, loose: unit * 0.015, fall: unit * 0.02 }, rnd, emit);
    });
  }
}
