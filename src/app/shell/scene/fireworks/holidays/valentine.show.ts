import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';
import type { Act } from '../firework-acts';
import { add, anyDirection, scale } from '../firework-physics';
import { Burst, Emit, GOLD, KIND, PINK, RED, Rgb, ShellType } from '../firework-shells';
import type { ShowView } from '../firework-show';
import { along, figureBurst, heart, heartAt, writeBurstLight } from './figures';
import { HolidayShow, place } from './holiday-show';
import { Light, clamp01, ease, writeMotion, writeShed, writeShine, writeTrail } from './motion';

const ROSE: Rgb = [1, 0.28, 0.42], BLUSH: Rgb = [1, 0.68, 0.78];

/** A heartbeat over time: two soft pushes, then rest (0..1). */
export function beat(t: number, period = 1.15): number {
  const u = ((t % period) + period) % period, push = (at: number, w: number): number => Math.exp(-(((u - at) / w) ** 2));
  return push(0.12, 0.07) + 0.6 * push(0.38, 0.08);
}

/** A great heart that opens, beats, and lets go of its embers. */
const beatingHeart: Burst = (plan, at, t0, rnd, emit) => {
  const s = plan.c1 === BLUSH ? { ...plan, c1: plan.c2, c2: BLUSH } : plan;
  const list = heart(Math.round(s.stars * 1.5), s.c1, s.c2), core = heart(Math.round(s.stars * 0.4), s.c2, s.c1), hold = 4.4, sink = s.radius * 0.03;
  const size = (t: number): number => s.radius * (1 - Math.exp(-3.4 * t)) * (1 + 0.075 * beat(t - 1.1) * ease(t, 0.9, 1.1));
  const centre = (t: number): Vec3 => add(at.p, [0, 1, 0], -sink * t);
  writeBurstLight(s, at, t0, emit);
  const pose = (t: number): Light[] => {
    const glow = 0.8 + 0.2 * beat(t - 1.1);
    return [...place(list, centre(t), size(t), s.size * 0.9, glow), ...place(core, centre(t), size(t) * 0.36, s.size * 0.75, glow * ease(t, 0.3, 0.8))];
  };
  writeMotion(hold, 14, pose, emit, t0);
  writeShed(hold - 0.5, s.sparks * 28, (t) => pose(t + 0.4), s.radius * 0.12, s.radius * 0.22, rnd, emit, t0 + 0.4);
  writeShine(centre(1), s.radius * 1.15, hold - 0.6, scale(s.c1, 0.2 * s.glare), emit, t0 + 0.3);
  for (const d of list) {
    const p = add(centre(hold), [d.x, d.y, 0], size(hold));
    for (let i = 0; i < 3; i++) {
      emit({ p, v: add(scale([d.x, d.y, 0], s.radius * 0.35 * rnd()), anyDirection(rnd), s.radius * 0.12), up: [0, 1, 0], k: 1.6, vt: s.radius * (0.12 + 0.25 * rnd()), at: t0 + hold, life: 0.8 + 1.5 * rnd(), size: s.size * 0.62, c1: d.c, c2: RED, kind: KIND.ember });
    }
  }
  if (rnd() < 0.5) writeArrow(s.radius, centre(2), t0 + 1.9, rnd, emit);
};

/** Cupid's arrow, straight through. */
function writeArrow(radius: number, middle: Vec3, at: number, rnd: () => number, emit: Emit): void {
  const dir = rnd() < 0.5 ? 1 : -1, far = radius * 3.4, seconds = 1.5, tilt = 0.32, f: Vec3 = [dir * Math.cos(tilt), Math.sin(tilt), 0], n: Vec3 = [-f[1], f[0], 0];
  const path = (t: number): Vec3 => add(middle, f, -far + (2 * far * t) / seconds);
  const line = [...along([[-0.5, 0], [0.5, 0]], 18), ...along([[0.34, 0.11], [0.5, 0], [0.34, -0.11]], 9), ...along([[-0.36, 0.1], [-0.5, 0], [-0.36, -0.1]], 7), ...along([[-0.28, 0.1], [-0.42, 0], [-0.28, -0.1]], 7)];
  writeMotion(seconds, 12, (t) => {
    const show = ease(t, 0, 0.25) * (1 - ease(t, seconds - 0.3, seconds));
    return line.map(([x, y]): Light => ({ p: add(add(path(t), f, x * radius * 0.8), n, y * radius * 0.8), c: scale(GOLD, show), s: 1.7 }));
  }, emit, at);
  writeTrail(seconds, 420, path, { life: 1.1, size: 1.2, c1: GOLD, c2: ROSE, loose: radius * 0.08, fall: radius * 0.12, keep: 0.05 }, rnd, emit, at);
}

/** Valentine's Day: towns with a pulse, hearts for bursts, and two sparks that draw one together over the outpost. */
export class ValentineShow extends HolidayShow {
  protected readonly hues: readonly Rgb[] = [RED, PINK, ROSE, BLUSH, PINK];

  protected override get pace() {
    return { twinkle: [0.008, 0.026], rocket: [0.55, 1.5], hq: [6.5, 9.5], giant: [9, 14] } as const;
  }
  override get cost(): Readonly<Record<Act, number>> {
    return { twinkle: 4_000, rocket: 10_000, hq: 30_000, giant: 34_000 };
  }

  /** A town's heartbeat: two pushes of light on the ground, and a tiny heart that floats off. */
  protected override pop(at: Vec3, radius: number, colour: Rgb, emit: Emit): void {
    const { rnd } = this, still = { p: at, v: [0, 0, 0] as Vec3, up: at, k: 1, vt: 0 };
    for (const [t, k] of [[0, 1], [0.27, 0.7]]) emit({ ...still, at: t, life: 0.85, size: radius * 7 * k, c1: colour, c2: colour, kind: KIND.ground });
    const r = radius * 1.5, from = add(at, at, radius);
    for (let i = 0; i < 11; i++) {
      const [x, y] = heartAt((i / 11) * Math.PI * 2);
      emit({ p: from, v: [x * r * 3, y * r * 3, 0], up: [0, 1, 0], k: 3, vt: -radius * 0.8, at: 0.05, life: 1.1 + rnd() * 0.25, size: 1.05, c1: colour, c2: colour, kind: KIND.star });
    }
  }

  protected override shells(big: boolean, byHand: boolean): readonly (ShellType | Burst)[] {
    const h = figureBurst((n, s) => heart(n * (big ? 1 : 0.8), s.c1, s.c2));
    if (byHand) return [h];
    return big ? [h, h, h, 'willow', 'ring', 'peony'] : [h, h, h, 'peony', 'chrysanthemum'];
  }

  protected override giants(): readonly (ShellType | Burst)[] {
    return [beatingHeart];
  }

  /**
   * Two sparks leave the outpost to the left and to the right, each draws one half of a heart, and they meet at
   * its notch. The line they burned into the sky beats twice and flies apart.
   */
  protected override salute(v: ShowView, byHand: boolean): void {
    if (!byHand && this.nextTurn('hq') % 3 === 2) return super.salute(v, byHand);
    const { rnd } = this, { unit, sky } = this.room(v), berth = this.berth(6.5), foot = this.ground(berth, unit * 0.2);
    const k = Math.min(unit * (berth ? 0.075 : 0.1), sky * 0.3), draw = 2.2, hold = 2.5, [c1, c2] = this.pair();
    const middle: Vec3 = [foot[0], foot[1] + k * 1.12, 0], at = (a: number): Vec3 => { const [x, y] = heartAt(a); return [middle[0] + x * k, middle[1] + y * k, 0]; };
    const n = this.lights(110), halves = [1, -1];
    this.launch(true, (emit) => {
      for (const side of halves) {
        // From the tip (π) up and around to the notch (0), fast at first.
        const angle = (t: number): number => side * Math.PI * (1 - clamp01(t / draw) ** 0.8);
        writeMotion(draw, 24, (t) => [{ p: at(angle(t)), c: [1, 0.96, 0.9], s: 3.2 }, { p: at(angle(t)), c: c1, s: 6 }], emit);
        writeTrail(draw, Math.round(900 * this.fill), (t) => at(angle(t)), { life: 1, size: 1.2, c1: GOLD, c2: c1, loose: k * 0.22, fall: k * 0.35 }, rnd, emit);
        for (let i = 0; i < n; i++) {
          const t = draw * ((i + 0.5) / n);
          emit({ p: at(angle(t)), v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: t, life: draw - t, size: 1.5, c1, c2: c1, kind: KIND.light });
        }
      }
      const line = Array.from({ length: n * 2 }, (_, i) => heartAt((((i % n) + 0.5) / n) * Math.PI * (i < n ? 1 : -1))).map(([x, y]) => ({ x, y, c: c1, s: 1 }));
      const inner = line.filter((_, i) => i % 2 === 0).map((d) => ({ ...d, c: c2 }));
      emit({ p: at(0), v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: draw, life: 0.6, size: k * 1.1, c1: [1, 0.9, 0.85], c2: c1, kind: KIND.flash });
      writeMotion(hold, 14, (t) => {
        const b = beat(t - 0.1);
        return [...place(line, middle, k * (1 + 0.1 * b), 1.5 + 0.5 * b), ...place(inner, middle, k * 0.62 * (1 + 0.16 * b), 1.3, ease(t, 0, 0.5))];
      }, emit, draw);
      for (const d of line) for (let i = 0; i < 4; i++) {
        emit({ p: [middle[0] + d.x * k, middle[1] + d.y * k, 0], v: add(scale([d.x, d.y, 0], k * (0.8 + 1.6 * rnd())), anyDirection(rnd), k * 0.4), up: [0, 1, 0], k: 1.8, vt: k * 0.6, at: draw + hold, life: 0.7 + 1.2 * rnd(), size: 1.1 + 0.6 * rnd(), c1: i % 2 ? c1 : c2, c2: RED, kind: KIND.ember });
      }
    });
  }
}
