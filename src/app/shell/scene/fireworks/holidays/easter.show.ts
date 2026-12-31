import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';
import type { Act } from '../firework-acts';
import { add, anyDirection, scale } from '../firework-physics';
import { AMBER, Burst, Emit, GOLD, KIND, Rgb, ShellType, writeBurst } from '../firework-shells';
import type { ShowView } from '../firework-show';
import { Pt, along, blossom, egg, figureBurst, writeBurstLight } from './figures';
import { HolidayShow, place } from './holiday-show';
import { Light, clamp01, ease, writeFire, writeMotion, writeShed, writeShine } from './motion';

const SKY: Rgb = [0.45, 0.76, 1], LILAC: Rgb = [0.76, 0.56, 1], ROSE: Rgb = [1, 0.56, 0.74], LEMON: Rgb = [1, 0.9, 0.42], MINT: Rgb = [0.5, 1, 0.68], PEACH: Rgb = [1, 0.66, 0.42];
const PASTEL: readonly Rgb[] = [SKY, LILAC, ROSE, LEMON, MINT, PEACH];
const CRACK: readonly Pt[] = [[-0.74, 0.1], [-0.52, 0.24], [-0.34, 0.02], [-0.14, 0.24], [0.06, 0], [0.26, 0.22], [0.44, 0.02], [0.6, 0.2], [0.74, 0.08]];

/** A great painted egg: it swings into place, rocks, cracks along a zigzag, and breaks into a shower of sparks. */
const greatEgg: Burst = (s, at, t0, rnd, emit) => {
  const form = Math.floor(rnd() * 3), first = Math.floor(rnd() * PASTEL.length), paint = [1, 2, 3].map((i) => PASTEL[(first + i) % PASTEL.length]);
  const list = egg(Math.round(s.stars * 1.85), [1, 0.94, 0.84], paint, form), crack = along(CRACK.map(([x, y]): Pt => [x * 0.9, y]), 46), hold = 3.7;
  const size = (t: number): number => s.radius * (1 - Math.exp(-3.4 * t));
  const rock = (t: number): number => 0.17 * Math.sin((t - 1.1) * 9) * ease(t, 1.1, 1.5) * (0.55 + 0.45 * ease(t, 2.4, hold));
  writeBurstLight({ ...s, c1: PASTEL[first] }, at, t0, emit);
  const pose = (t: number): Light[] => {
    const lit = crack.map(([x, y], i) => ({ x, y, c: scale([1, 0.92, 0.62], clamp01((ease(t, 1.9, 3.2) * 1.2 - i / crack.length) * 8)), s: 1.25 }));
    return [...place(list, at.p, size(t), s.size * 0.85, 1, rock(t)), ...place(lit, at.p, size(t), s.size, 1, rock(t))];
  };
  writeMotion(hold, 14, pose, emit, t0);
  writeShed(hold - 0.4, s.sparks * 18, (t) => pose(t + 0.4), s.radius * 0.1, s.radius * 0.2, rnd, emit, t0 + 0.4);
  writeShine(at.p, s.radius, hold - 0.6, scale(PASTEL[first], 0.12 * s.glare), emit, t0 + 0.3);
  // Light breaks out of the crack.
  writeShine(at.p, s.radius * 0.7, 1, scale(GOLD, 0.4 * s.glare), emit, t0 + 2.7);
  for (const d of list) {
    // The upper half flies off, the lower one falls away.
    const up = d.y > 0.12, p = add(at.p, [d.x, d.y, 0], size(hold)), out = scale([d.x * 0.9, d.y * 0.5 + (up ? 0.9 : -0.25), 0], s.radius * (0.8 + 0.5 * rnd()));
    for (let i = 0; i < 4; i++) emit({ p, v: add(out, anyDirection(rnd), s.radius * 0.35), up: [0, 1, 0], k: 1.5, vt: s.radius * 0.3, at: t0 + hold, life: 0.9 + 1.3 * rnd(), size: s.size * (i ? 0.5 : 0.8), c1: d.c, c2: d.c, kind: i ? KIND.ember : KIND.star });
  }
  writeBurst({ ...s, type: 'chrysanthemum', c1: GOLD, c2: PASTEL[first], radius: s.radius * 1.05, stars: Math.round(s.stars * 0.55), sparks: Math.round(s.sparks * 0.8), burn: 2.2 }, { ...at, v: [0, 0, 0] }, t0 + hold, rnd, emit);
};

/** Easter: spring breaks out over the towns, eggs burst in the sky, and the outpost lights its Easter fire. */
export class EasterShow extends HolidayShow {
  protected readonly hues = PASTEL;

  protected override get pace() {
    return { twinkle: [0.014, 0.045], rocket: [0.55, 1.5], hq: [6, 7.5], giant: [9, 14] } as const;
  }
  protected override get opening(): Readonly<Record<Act, number>> {
    return { twinkle: 0.2, rocket: 0.9, hq: 1.2, giant: 4.2 };
  }
  override get cost(): Readonly<Record<Act, number>> {
    return { twinkle: 4_000, rocket: 10_000, hq: 30_000, giant: 34_000 };
  }

  /** A blossom that opens over a town, stands for a moment and drops its petals. */
  protected override pop(at: Vec3, radius: number, colour: Rgb, emit: Emit): void {
    const { rnd } = this, r = radius * 1.35, k = 3.2, p = add(at, at, radius * 0.8), petals = rnd() < 0.7 ? 5 : 6, turn = rnd() * 6;
    emit({ p: at, v: [0, 0, 0], up: at, k: 1, vt: 0, at: 0, life: 1.6, size: radius * 3.4, c1: colour, c2: colour, kind: KIND.ground });
    for (let i = 0; i < petals * 3; i++) {
      const a = turn + ((Math.floor(i / 3) + ((i % 3) - 1) * 0.24) / petals) * Math.PI * 2, far = i % 3 === 1 ? 1 : 0.8;
      emit({ p, v: [Math.cos(a) * r * far * k, Math.sin(a) * r * far * k, 0], up: [0, 1, 0], k, vt: radius * 0.35, at: 0, life: 1.7 + rnd() * 0.7, size: 0.95, c1: colour, c2: colour, kind: KIND.star });
    }
    emit({ p, v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: 0.05, life: 1.7, size: 1.3, c1: LEMON, c2: AMBER, kind: KIND.star });
  }

  protected override shells(big: boolean, byHand: boolean): readonly (ShellType | Burst)[] {
    const painted = figureBurst((n, s, rnd) => egg(n * (big ? 1.7 : 1.6), s.c1, [s.c2, this.pick(PASTEL), this.pick(PASTEL)], Math.floor(rnd() * 3)), { turn: 0.25 });
    const flower = figureBurst((n, s) => blossom(n, 6, s.c1, LEMON));
    if (byHand) return [painted];
    return big ? [painted, painted, painted, flower, flower, 'ring', 'palm'] : [painted, painted, flower, flower, 'peony', 'chrysanthemum'];
  }

  protected override giants(): readonly (ShellType | Burst)[] {
    return [greatEgg];
  }

  /** The Easter fire: high flames beside the outpost's tower, burning into one another. */
  protected override salute(v: ShowView): void {
    const { rnd } = this, { unit } = this.room(v), seconds = 8.5, berth = this.berth(6), at = this.ground(berth, this.pad(v) * 1.7);
    this.launch(true, (emit) => writeFire(at, this.pad(v) * 0.5, unit * (berth ? 0.09 : 0.13), seconds, Math.round(4_600 * this.fill), AMBER, [1, 0.24, 0.05], rnd, emit));
  }
}
