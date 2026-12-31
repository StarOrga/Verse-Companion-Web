import { Vec3, normalize } from '../../../../verse/pages/briefing/planet/planet-world';
import type { Act } from '../firework-acts';
import { add, anyDirection, scale } from '../firework-physics';
import { AMBER, Burst, Emit, KIND, Rgb, ShellType, VIOLET } from '../firework-shells';
import type { ShowView } from '../firework-show';
import { bat, figureBurst, ghost, pumpkin, writeBurstLight } from './figures';
import { HolidayShow, limb, place } from './holiday-show';
import { Light, ease, writeFire, writeMotion, writeShed, writeShine } from './motion';

const ORANGE: Rgb = [1, 0.44, 0.06], FIRE: Rgb = [1, 0.72, 0.2], WITCH: Rgb = [0.35, 1, 0.22], POISON: Rgb = [0.66, 1, 0.2], PURPLE: Rgb = [0.56, 0.2, 1], PALE: Rgb = [0.72, 0.92, 1];

/** A great jack-o'-lantern: its face lights up, flickers, laughs, and it goes to pieces. */
const jack: Burst = (s, at, t0, rnd, emit) => {
  const list = pumpkin(Math.round(s.stars * 1.95), ORANGE, WITCH, FIRE), hold = 4.6, seed = rnd() * 9;
  const size = (t: number): number => s.radius * (1 - Math.exp(-3.2 * t));
  // Three laughs: it bobs, and the mouth tears open.
  const laugh = (t: number): number => ease(t, 1.7, 1.9) * (1 - ease(t, 3.7, 4)) * Math.abs(Math.sin((t - 1.7) * 6.2));
  writeBurstLight({ ...s, c1: ORANGE }, at, t0, emit);
  const pose = (t: number): Light[] => {
    const fire = ease(t, 0.7, 1.3) * (0.82 + 0.12 * Math.sin(t * 9 + seed) + 0.06 * Math.sin(t * 23)), h = laugh(t), k = size(t);
    return list.map((d): Light => {
      const y = d.part === 'mouth' ? -0.34 + (d.y + 0.34) * (1 + 0.55 * h) : d.part === 'eye' ? 0.15 + (d.y - 0.15) * (1 - 0.22 * h) : d.y;
      return { p: [at.p[0] + d.x * k, at.p[1] + (y + 0.06 * h) * k, at.p[2]], c: d.part === 'eye' || d.part === 'mouth' ? scale(d.c, fire) : d.c, s: s.size * 0.84 * d.s };
    });
  };
  writeMotion(hold, 11, pose, emit, t0);
  writeShed(hold - 0.5, s.sparks * 22, (t) => pose(t + 0.4), s.radius * 0.1, s.radius * 0.22, rnd, emit, t0 + 0.4);
  // The candle inside.
  writeShine(add(at.p, [0, 1, 0], -0.12 * s.radius), s.radius * 1.05, hold - 0.9, scale(ORANGE, 0.3 * s.glare), emit, t0 + 0.6);
  const k = size(hold);
  for (const d of list) for (let i = 0; i < 5; i++) {
    const p = add(at.p, [d.x, d.y, 0], k);
    emit({ p, v: add(scale([d.x, d.y, 0], s.radius * (0.7 + 1.5 * rnd())), anyDirection(rnd), s.radius * 0.4), up: [0, 1, 0], k: 1.6, vt: s.radius * 0.34, at: t0 + hold, life: 0.8 + 1.6 * rnd(), size: s.size * (i ? 0.5 : 0.85), c1: d.c, c2: i ? [1, 0.2, 0.02] : d.c, kind: i ? KIND.ember : KIND.star });
  }
  emit({ p: at.p, v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: t0 + hold, life: 0.6, size: k * 0.9, c1: scale(FIRE, 0.7 * s.glare), c2: ORANGE, kind: KIND.flash });
};

/** Halloween: candles and ghost lights over the towns, witch fire at the outpost, laughing pumpkins and bats of ember. */
export class HalloweenShow extends HolidayShow {
  protected readonly hues: readonly Rgb[] = [ORANGE, PURPLE, WITCH, ORANGE, VIOLET];

  protected override get pace() {
    return { twinkle: [0.008, 0.026], rocket: [0.6, 1.6], hq: [7, 9.5], giant: [8.5, 13] } as const;
  }
  override get cost(): Readonly<Record<Act, number>> {
    return { twinkle: 4_000, rocket: 10_000, hq: 30_000, giant: 40_000 };
  }

  protected override hue(): Rgb {
    return this.rnd() < 0.62 ? ORANGE : this.rnd() < 0.7 ? PURPLE : WITCH;
  }

  /** A candle that flickers behind a carved face far below; now and then a ghost light rises from it. */
  protected override pop(at: Vec3, radius: number, colour: Rgb, emit: Emit): void {
    const { rnd } = this, still = { v: [0, 0, 0] as Vec3, up: at, k: 1, vt: 0 };
    emit({ ...still, p: at, at: 0, life: 3.2, size: radius * 6.5, c1: colour, c2: colour, kind: KIND.ground });
    for (let i = 0; i < 6; i++) {
      const p = add(at, anyDirection(rnd), radius * 0.35);
      emit({ ...still, p, vt: -radius * 0.3, at: i * 0.32 + rnd() * 0.2, life: 0.5 + 0.7 * rnd(), size: 1.2 + 0.9 * rnd(), c1: i % 3 ? colour : FIRE, c2: colour, kind: KIND.ember });
    }
    if (rnd() < 0.2) {
      const c = this.pick([PALE, WITCH, VIOLET]), up = normalize([at[0], at[1] + 0.9, at[2] * 0.5]);
      emit({ p: at, v: [0, 0, 0], up, k: 0.6, vt: -(0.008 + 0.014 * rnd()), at: 0.2, life: 5 + 4 * rnd(), size: radius * 1.6, c1: [0.95, 1, 0.95], c2: c, kind: KIND.wisp });
    }
  }

  protected override shells(big: boolean, byHand: boolean): readonly (ShellType | Burst)[] {
    const face = figureBurst((n) => pumpkin(n * 1.7, ORANGE, WITCH, FIRE), { turn: 0.25, tail: 0.1 }), spook = figureBurst((n) => ghost(n * 1.2, PALE, POISON), { turn: 0.25 });
    const wings = figureBurst((n) => bat(n * 1.1, PURPLE, POISON, 0.3), { turn: 0.2 });
    if (byHand) return [face, spook, wings];
    return big ? [face, face, spook, wings, 'willow', 'crackle'] : [spook, wings, 'peony', 'willow', 'crackle', 'chrysanthemum'];
  }

  protected override giants(): readonly (ShellType | Burst)[] {
    return [jack];
  }

  protected override giant(v: ShowView, byHand: boolean): void {
    super.giant(v, byHand);
    if (this.room(v).sky >= this.room(v).unit * 0.3) this.bats(v, 4 + Math.floor(this.rnd() * 3));
  }

  /** Witch fire, and what it wakes. */
  protected override salute(v: ShowView): void {
    const { rnd } = this, { unit } = this.room(v), berth = this.berth(6.5), at = this.ground(berth, this.pad(v) * 1.7);
    this.launch(true, (emit) => writeFire(at, this.pad(v) * 0.5, unit * (berth ? 0.09 : 0.13), 7.5, Math.round(4_200 * this.fill), WITCH, rnd() < 0.5 ? PURPLE : [0.05, 0.55, 0.2], rnd, emit));
    if (rnd() < 0.6) this.bats(v, 3, at);
  }

  /** Bats of ember: out of the fire they scatter, else they cross the sky from side to side. */
  private bats(v: ShowView, count: number, from?: Vec3): void {
    const { rnd } = this, { unit, sky } = this.room(v), dir = rnd() < 0.5 ? 1 : -1, high = Math.max(unit * 0.25, sky);
    this.launch(true, (emit) => {
      for (let i = 0; i < count; i++) {
        const seconds = from ? 3 + rnd() : 5 + rnd() * 2.5, k = unit * (from ? 0.014 + 0.01 * rnd() : 0.02 + 0.022 * rnd()), phase = rnd() * 6, speed = 10 + 4 * rnd(), wing = this.pick([ORANGE, PURPLE, AMBER]);
        const a: Vec3 = from ?? [-dir * (v.w / v.r) * (0.5 + 0.05 * rnd()), 0, -0.05], side = from ? rnd() - 0.5 : dir;
        const y0 = from ? 0 : high * (0.3 + 0.5 * rnd()), y1 = from ? high * (0.4 + 0.4 * rnd()) : high * (0.3 + 0.5 * rnd());
        const path = (t: number): Vec3 => {
          const u = t / seconds, x = from ? a[0] + side * unit * 1.1 * u : a[0] + dir * (v.w / v.r) * 1.06 * u;
          const base = from ? a[1] + 0.012 : from === undefined ? 1 - 0.35 * (1 - limb(x)) : 1;
          return [x + unit * 0.02 * Math.sin(t * 2.3 + phase), base + y0 + (y1 - y0) * u + unit * 0.028 * Math.sin(t * 3.4 + phase), -0.05];
        };
        const m = this.lights(32);
        writeMotion(seconds, 12, (t) => {
          const p = path(t), next = path(t + 0.05), flap = Math.sin(t * speed + phase), show = ease(t, 0, 0.35) * (1 - ease(t, seconds - 0.6, seconds));
          return place(bat(m, wing, POISON, flap), add(p, [0, 1, 0], -flap * k * 0.16), k, 1.25, show, Math.max(-0.5, Math.min(0.5, (next[0] - p[0]) * -6)));
        }, emit, i * 0.22);
      }
    });
  }
}
