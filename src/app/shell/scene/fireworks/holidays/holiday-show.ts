import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';
import { add, scale } from '../firework-physics';
import type { Act } from '../firework-acts';
import type { Rgb } from '../firework-shells';
import { FireworkShow, ShowView } from '../firework-show';
import { Dot } from './figures';
import { Light } from './motion';

/** The height of the planet's edge at `x` (planet radii from the middle). */
export const limb = (x: number): number => Math.sqrt(Math.max(0, 1 - x * x));

/** Lights of a picture at `centre`, `k` planet radii large. */
export const place = (list: readonly Dot[], centre: Vec3, k: number, size: number, glow = 1, turn = 0): Light[] => {
  const c = Math.cos(turn) * k, s = Math.sin(turn) * k;
  return list.map((d) => ({ p: [centre[0] + d.x * c - d.y * s, centre[1] + d.x * s + d.y * c, centre[2]], c: glow === 1 ? d.c : scale(d.c, glow), s: d.s * size }));
};

/** What the holidays have in common beside New Year's machinery: their own colours, and places that keep out of each other's way. */
export abstract class HolidayShow extends FireworkShow {
  /** The holiday's colours. The first one of a pair leads. */
  protected abstract readonly hues: readonly Rgb[];
  protected time = 0;
  /** When each place around the outpost is free again. */
  private readonly berths: number[] = [];
  private readonly turns: Partial<Record<Act, number>> = {};
  private left = Math.random() < 0.5;

  protected override ambient(dt: number, _v: ShowView): void {
    this.time += dt;
  }

  protected override pair(): readonly [Rgb, Rgb] {
    const i = Math.min(this.hues.length - 1, Math.floor(this.rnd() * this.hues.length));
    return [this.hues[i], this.hues[(i + 1 + Math.floor(this.rnd() * (this.hues.length - 1))) % this.hues.length]];
  }

  protected override hue(): Rgb {
    return this.pick(this.hues);
  }

  /** How many lights a picture gets of the `n` it is drawn with: enough to stay readable on any device. */
  protected lights(n: number): number {
    return Math.round(n * (0.5 + 0.5 * this.fill));
  }

  /** A picture must be seen whole: smaller than a burst, and lower in the sky. */
  protected override giantSize(v: ShowView, unit: number, sky: number): { rise: number; radius: number } {
    const { rnd } = this;
    return { rise: 0.5 + rnd() * 0.13, radius: Math.min(unit * (0.17 + rnd() * 0.05) * (v.h > v.w ? 1.5 : 1), sky * 0.34) };
  }

  /** …and beside the title: left and right in turn, on an upright phone near the middle. */
  protected override giantLane(v: ShowView): number {
    const { rnd } = this;
    this.left = !this.left;
    const x = v.h > v.w ? 0.36 + rnd() * 0.08 : 0.12 + rnd() * 0.1;
    return this.left ? x : 1 - x;
  }

  /** Counts through the kinds of an act, so that they take turns. */
  protected nextTurn(act: Act): number {
    const n = this.turns[act] ?? 0;
    this.turns[act] = n + 1;
    return n;
  }

  /**
   * A place at the outpost for something that stands there for `seconds`: its middle, or beside what already
   * stands (0, 1, −1, 2, −2 …). Pressed often enough they fill the horizon and share places from then on.
   */
  protected berth(seconds: number): number {
    let i = 0;
    while (i < 14 && (this.berths[i] ?? 0) > this.time) i++;
    if (i === 14) i = Math.floor(this.rnd() * 14);
    this.berths[i] = this.time + seconds;
    return (i % 2 ? 1 : -1) * Math.ceil(i / 2);
  }

  /** The point on the horizon `berth` steps of `step` beside the outpost. */
  protected ground(berth: number, step: number): Vec3 {
    const x = berth * step;
    return [x, limb(x), 0];
  }

  /** How high something flies across the sky: between the outpost and the search field, which on a phone reaches further down. */
  protected flight(v: ShowView): number {
    const { unit, sky } = this.room(v);
    return v.h > v.w ? unit * (0.24 + this.rnd() * 0.08) : Math.max(unit * 0.25, sky) * (0.36 + this.rnd() * 0.14);
  }

  /**
   * A way across the sky: up from behind the horizon on one side, down behind it on the other, `height` above it
   * in the middle. `at` runs 0..1.
   */
  protected skyway(v: ShowView, height: number, dir: number): (at: number) => Vec3 {
    const half = Math.min(0.72, (v.w / v.r) * 0.5), a = -half * dir;
    return (at) => {
      const x = a + 2 * half * dir * at;
      return [x, limb(x) - 0.05 + height * Math.max(0, Math.sin(Math.PI * Math.max(0, Math.min(1, at)))) ** 0.75, -0.06];
    };
  }
}

/** The frame that rides along a path: forward, and the side that points up. */
export function frameAt(path: (t: number) => Vec3, t: number, h = 0.03): { p: Vec3; f: Vec3; n: Vec3 } {
  const p = path(t), d = add(path(t + h), path(t - h), -1), l = Math.hypot(d[0], d[1]) || 1;
  const f: Vec3 = [d[0] / l, d[1] / l, 0], s = f[0] >= 0 ? 1 : -1;
  return { p, f, n: [-f[1] * s, f[0] * s, 0] };
}
export const ride = (o: { p: Vec3; f: Vec3; n: Vec3 }, x: number, y: number): Vec3 => [o.p[0] + o.f[0] * x + o.n[0] * y, o.p[1] + o.f[1] * x + o.n[1] * y, o.p[2]];
