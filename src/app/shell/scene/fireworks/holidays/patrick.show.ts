import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';
import type { Act } from '../firework-acts';
import { anyDirection, ascent, scale } from '../firework-physics';
import { AMBER, Burst, Emit, GOLD, GREEN, KIND, Rgb, ShellType, writeFountain, writeTwinkle } from '../firework-shells';
import type { ShowView } from '../firework-show';
import { clover, figureBurst } from './figures';
import { HolidayShow, limb } from './holiday-show';
import { writeShine } from './motion';

const EMERALD: Rgb = [0.08, 0.9, 0.36], LIME: Rgb = [0.6, 1, 0.3], MINT: Rgb = [0.55, 1, 0.72];
/** From the outside in. */
const RAINBOW: readonly Rgb[] = [[1, 0.12, 0.1], [1, 0.45, 0.08], [1, 0.85, 0.12], [0.18, 0.95, 0.25], [0.12, 0.72, 1], [0.22, 0.3, 1], [0.62, 0.2, 1]];
const RAINBOW_S = 8;

/** St. Patrick's Day: a green world, clovers for bursts, and a rainbow that ends in the outpost's pot of gold. */
export class PatrickShow extends HolidayShow {
  protected readonly hues: readonly Rgb[] = [EMERALD, GREEN, LIME, MINT, GOLD];
  private arcs = 0;

  protected override get pace() {
    return { twinkle: [0.012, 0.04], rocket: [0.5, 1.4], hq: [6, 9], giant: [9, 14] } as const;
  }
  override get cost(): Readonly<Record<Act, number>> {
    return { twinkle: 4_000, rocket: 10_000, hq: 32_000, giant: 34_000 };
  }

  protected override ambient(dt: number, v: ShowView): void {
    super.ambient(dt, v);
    this.arcs *= Math.exp(-dt / 5);
  }

  /** Every pop leaves its green on the ground for a while: together they turn the planet green. */
  protected override pop(at: Vec3, radius: number, colour: Rgb, emit: Emit): void {
    writeTwinkle(at, at, radius, colour, this.rnd, emit);
    emit({ p: at, v: [0, 0, 0], up: at, k: 1, vt: 0, at: 0.4, life: 5, size: radius * 13, c1: scale(EMERALD, 0.8), c2: scale(EMERALD, 0.8), kind: KIND.ground });
  }

  protected override shells(big: boolean, byHand: boolean): readonly (ShellType | Burst)[] {
    const three = figureBurst((n) => clover(n * 1.15, EMERALD, LIME, 3)), four = figureBurst((n) => clover(n * 1.25, GREEN, GOLD, 4));
    if (byHand) return [three, three, four];
    return big ? [three, three, four, 'palm', 'willow', 'chrysanthemum'] : [three, three, 'peony', 'chrysanthemum', 'crackle'];
  }

  protected override giants(): readonly (ShellType | Burst)[] {
    return [figureBurst((n) => clover(n * 1.6, EMERALD, LIME, 3), { tail: 0.4 }), figureBurst((n) => clover(n * 1.7, GREEN, GOLD, 4), { tail: 0.4 })];
  }

  protected override giant(v: ShowView, byHand: boolean): void {
    const n = this.nextTurn('giant');
    // The desk's button says rainbow: the reader gets one, on the left and on the right in turn.
    if (byHand) this.rainbow(v, n % 2 ? -1 : 1);
    else if (n % 2) super.giant(v, byHand);
    else if (this.room(v).sky >= this.room(v).unit * 0.3) this.rainbow(v, n % 4 ? -1 : 1);
  }

  /** The pot of gold: a wide fountain, and coins that jump out of it and turn in the light. */
  protected override salute(v: ShowView, byHand: boolean): void {
    if (!byHand && this.nextTurn('hq') % 3 === 2) super.salute(v, byHand);
    const { unit } = this.room(v), berth = this.berth(5.5);
    this.launch(true, (emit) => this.gold(this.ground(berth, this.pad(v) * 1.9), unit * (berth ? 0.09 : 0.13), 5, emit));
  }

  private gold(from: Vec3, height: number, seconds: number, emit: Emit): void {
    const { rnd } = this, coins = Math.round(230 * this.fill), flight = 1.05, { v0, vt } = ascent(height, flight, 0.5);
    writeFountain(from, [0, 1, 0], height * 0.62, seconds, Math.round(2_400 * this.fill), GOLD, rnd, emit);
    for (let i = 0; i < coins; i++) {
      const t = seconds * ((i + rnd()) / coins), k = 0.7 + 0.45 * rnd(), side = (rnd() + rnd() - 1) * height * 0.75;
      // A coin flashes each time its face turns to the light.
      emit({ p: from, v: [side, v0 * k, 0], up: [0, 1, 0], k: 0.5, vt: vt * 0.92, at: t, life: flight * 1.95 * k, size: 2 + rnd() * 0.6, c1: [1, 0.84, 0.36], c2: GOLD, kind: KIND.strobe });
      emit({ p: from, v: [side, v0 * k, 0], up: [0, 1, 0], k: 0.5, vt: vt * 0.92, at: t, life: flight * 1.95 * k, size: 1.4, c1: AMBER, c2: AMBER, kind: KIND.star });
    }
    writeShine(from, height * 0.9, seconds, scale(GOLD, 0.4), emit);
  }

  /** It grows out of the outpost to the horizon, stands, and pours its colours down as glitter. */
  private rainbow(v: ShowView, side: number): void {
    const { rnd } = this, { unit, sky } = this.room(v);
    // Those that share the sky step outwards and share the light.
    const crowd = this.arcs++, half = Math.min((v.w / v.r) * 0.235, Math.max(unit * 0.3, sky) * 0.72) * (1 + 0.12 * (crowd % 3)), small = Math.min(1, Math.min(v.w, v.h) / 900), dim = (0.34 + 0.28 * small) / (1 + 0.5 * crowd);
    const band = half * 0.2, n = Math.round(6_500 * Math.max(0.4, this.fill) * Math.max(0.5, small)), drop = 1 - limb(half * 2) + 0.03, grow = 2.2;
    this.launch(true, (emit) => {
      for (let i = 0; i < n; i++) {
        const u = (i + rnd()) / n, across = rnd(), colour = RAINBOW[Math.min(6, Math.floor(across * 7))], a = Math.PI * u, r = half * 1.02 - band * across;
        const at = grow * u + rnd() * 0.15, life = RAINBOW_S - at - 1.3 * rnd();
        const p: Vec3 = [side * (half - r * Math.cos(a)), 0.995 - drop * u * u + r * Math.sin(a) * 1.05, -0.03];
        emit({ p, v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at, life, size: 1.7 + 0.9 * rnd(), c1: scale(colour, dim), c2: scale(colour, dim), kind: KIND.glow });
        if (i % 3 === 0) emit({ p, v: scale(anyDirection(rnd), unit * 0.01), up: [0, 1, 0], k: 1.2, vt: unit * (0.04 + 0.08 * rnd()), at: at + life * 0.82, life: 1.4 + 1.6 * rnd(), size: 1.1, c1: colour, c2: GOLD, kind: KIND.ember });
      }
      this.gold([0, 1, 0], unit * 0.07, RAINBOW_S - 1, (q) => emit({ ...q, at: q.at + 0.3 }));
    });
  }
}
