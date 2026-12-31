import { Vec3, normalize } from '../../../../verse/pages/briefing/planet/planet-world';
import type { Act } from '../firework-acts';
import { anyDirection, scale } from '../firework-physics';
import { AMBER, Burst, Emit, GOLD, KIND, RED, Rgb, ShellType, SILVER } from '../firework-shells';
import type { ShowView } from '../firework-show';
import { Pt, along, blossom, figureBurst } from './figures';
import { HolidayShow, frameAt, limb, ride } from './holiday-show';
import { Light, ease, mix, writeMotion, writeTrail } from './motion';

const CORAL: Rgb = [1, 0.36, 0.2], PLUM: Rgb = [1, 0.42, 0.56];
/** The paper of the lanterns: mostly red, some orange and gold. */
const PAPER: readonly Rgb[] = [[1, 0.2, 0.08], [1, 0.26, 0.08], [1, 0.4, 0.1], [1, 0.55, 0.18]];

/** So many lanterns fill the sky; beyond that fewer and fewer are let go, or they would melt into one white glare. */
const LANTERNS_FULL = 1_500;

const DRAGON_S = 9.5;
/** Seconds until the dragon's tail passes where its head was. */
const BODY_S = 2.3;

/** The dragon's head from the side, looking along +x: snout, open jaw, horns, mane, whisker. */
const HEAD: readonly { readonly line: readonly Pt[]; readonly n: number; readonly c: Rgb }[] = [
  { line: [[-0.5, 0.34], [-0.1, 0.52], [0.3, 0.42], [0.62, 0.34], [0.95, 0.42], [1.08, 0.26], [0.98, 0.08], [0.55, 0.04], [0.2, -0.04]], n: 20, c: GOLD },
  { line: [[0.2, -0.04], [0.5, -0.24], [0.86, -0.28], [0.8, -0.42], [0.4, -0.46], [-0.1, -0.36], [-0.5, -0.3]], n: 14, c: GOLD },
  { line: [[-0.05, 0.52], [-0.4, 0.86], [-0.9, 1.02]], n: 7, c: SILVER },
  { line: [[-0.22, 0.46], [-0.66, 0.66], [-1.15, 0.66]], n: 7, c: SILVER },
  { line: [[-0.5, 0.34], [-0.85, 0.3], [-0.62, 0.1], [-1, 0], [-0.65, -0.1], [-0.9, -0.34], [-0.5, -0.3]], n: 14, c: RED },
  { line: [[1.02, 0.3], [1.3, 0.62], [1.2, 0.95]], n: 6, c: AMBER },
];
const HEAD_DOTS = HEAD.flatMap((h) => along(h.line, h.n).map(([x, y]) => ({ x, y, c: h.c, s: 1 }))).concat([
  { x: 0.3, y: 0.24, c: [1, 1, 0.9], s: 1.7 }, { x: 0.36, y: 0.22, c: [1, 1, 0.9], s: 1.5 },
]);

/** Lunar New Year: lanterns by the thousand, firecrackers and fans in red and gold, and a dragon that hunts its pearl. */
export class LunarShow extends HolidayShow {
  protected readonly hues: readonly Rgb[] = [RED, GOLD, CORAL, AMBER, GOLD];
  /** About how many lanterns are in the air. */
  private aloft = 0;

  protected override get pace() {
    return { twinkle: [0.008, 0.026], rocket: [0.9, 2.2], hq: [6, 10], giant: [11, 16] } as const;
  }
  override get cost(): Readonly<Record<Act, number>> {
    return { twinkle: 4_000, rocket: 10_000, hq: 32_000, giant: 34_000 };
  }

  protected override hue(): Rgb {
    return this.pick(PAPER);
  }

  protected override get popsLast(): boolean {
    return true;
  }

  protected override ambient(dt: number, v: ShowView): void {
    super.ambient(dt, v);
    this.aloft *= Math.exp(-dt / 12);
  }

  /** A lantern let go: it hangs over its town for a moment, then the warm air carries it up. */
  protected override pop(at: Vec3, radius: number, _colour: Rgb, emit: Emit): void {
    const { rnd } = this;
    if (this.aloft > LANTERNS_FULL && rnd() > (LANTERNS_FULL / this.aloft) ** 4) return;
    this.aloft++;
    const life = 9 + rnd() * 9, paper = this.pick(PAPER);
    // Up as the reader sees it, also from the towns right below the eye.
    const up = normalize([at[0], at[1] + 0.9, at[2] * 0.5]);
    emit({ p: at, v: [0, 0, 0], up, k: 0.5, vt: -(0.006 + 0.01 * rnd()), at: 0, life, size: radius * 2.1, c1: [1, 0.86, 0.5], c2: paper, kind: KIND.lantern });
    if (rnd() < 0.4) emit({ p: at, v: [0, 0, 0], up: at, k: 1, vt: 0, at: 0, life: 3, size: radius * 3.4, c1: paper, c2: paper, kind: KIND.ground });
  }

  protected override shells(big: boolean): readonly (ShellType | Burst)[] {
    const plum = figureBurst((n) => blossom(n * 0.9, 5, PLUM, GOLD, 0.5));
    return big ? [plum, plum, 'chrysanthemum', 'crackle', 'willow', 'peony'] : [plum, 'peony', 'crackle', 'chrysanthemum'];
  }

  protected override salute(v: ShowView): void {
    super.salute(v);
    if (this.rnd() < 0.6) this.crackers(v);
  }

  /** Two strings of firecrackers, burning down from the top. */
  private crackers(v: ShowView): void {
    const { rnd } = this, { unit } = this.room(v), pad = this.pad(v), seconds = 3.4, n = Math.round(150 * this.fill);
    this.launch(true, (emit) => {
      for (const side of [-1, 1]) {
        const x = side * pad * 1.25, foot = limb(x), tall = unit * 0.085;
        for (let i = 0; i < n; i++) {
          const u = (i + rnd()) / n, p: Vec3 = [x + (rnd() - 0.5) * unit * 0.006, foot + tall * (1 - u * 0.92), 0], at = u * seconds;
          for (let j = 0; j < 4; j++) {
            const d = anyDirection(rnd);
            emit({ p, v: scale(d, unit * (0.03 + 0.05 * rnd())), up: [0, 1, 0], k: 5, vt: unit * 0.03, at, life: 0.12 + rnd() * 0.3, size: 1 + rnd() * 0.5, c1: j ? GOLD : [1, 1, 0.9], c2: RED, kind: j ? KIND.ember : KIND.star });
          }
          if (i % 5 === 0) emit({ p, v: [(rnd() - 0.5) * unit * 0.02, unit * 0.02, 0], up: [0, 1, 0], k: 1, vt: 0, at, life: 1.6 + rnd(), size: unit * 0.014, c1: AMBER, c2: [0.5, 0.36, 0.34], kind: KIND.smoke });
        }
      }
    });
  }

  protected override giant(v: ShowView, byHand: boolean): void {
    if (this.nextTurn('giant') % 3 === 2) super.giant(v, byHand);
    else if (this.room(v).sky >= this.room(v).unit * 0.3 || byHand) this.dragon(v);
  }

  protected override giants(): readonly (ShellType | Burst)[] {
    return ['chrysanthemum', 'peony', 'willow', figureBurst((n) => blossom(n * 1.3, 5, PLUM, GOLD, 0.5))];
  }

  /**
   * The dragon: its body is the glow its head leaves behind. Every ember stays where it was born and burns
   * for as long as the body is long there, so the body follows each bend of the flight, as a dragon does
   * that is danced.
   */
  private dragon(v: ShowView): void {
    const { rnd } = this, { unit, sky } = this.room(v), dir = rnd() < 0.5 ? 1 : -1, wave = unit * 0.05, phase = rnd() * 6;
    const way = this.skyway(v, Math.max(unit * 0.25, sky) * (0.36 + rnd() * 0.14), dir), size = unit * 0.036, thick = unit * 0.0125;
    const path = (t: number): Vec3 => {
      const u = t / DRAGON_S, p = way(u);
      return [p[0] + wave * 0.35 * Math.sin(t * 2.9 + phase), p[1] + wave * Math.sin(t * 2.1 + phase), p[2]];
    };
    const n = Math.round(7_500 * this.fill), head = HEAD_DOTS;
    this.launch(true, (emit) => {
      for (let i = 0; i < n; i++) {
        const t = DRAGON_S * ((i + rnd()) / n), o = frameAt(path, t);
        // Across the body: bright along the back and the belly, the scales between them in bands.
        const y = Math.sin(rnd() * Math.PI - Math.PI / 2), rim = Math.abs(y), band = Math.sin(t * 34) > 0.2;
        const c = rim > 0.86 ? GOLD : band ? mix(RED, AMBER, 0.35) : scale(RED, 0.75);
        const life = BODY_S * (1 - 0.72 * rim ** 3) * (0.82 + 0.18 * rnd());
        emit({ p: ride(o, 0, y * thick), v: scale(anyDirection(rnd), thick * 0.05), up: [0, 1, 0], k: 1, vt: thick * 0.05, at: t, life, size: 1.15 + 0.7 * rnd(), c1: c, c2: c, kind: KIND.glow });
      }
      // The crest: a flame on the back every few steps.
      for (let t = 0.1; t < DRAGON_S; t += 0.085) {
        const o = frameAt(path, t);
        for (let j = 0; j < 5; j++) emit({ p: ride(o, -j * thick * 0.22, thick * (1 + j * 0.2)), v: [0, 0, 0], up: [0, 1, 0], k: 1, vt: 0, at: t, life: BODY_S * 0.72, size: 1.25 - j * 0.12, c1: GOLD, c2: AMBER, kind: KIND.glow });
      }
      writeMotion(DRAGON_S, 14, (t): Light[] => {
        const o = frameAt(path, t), show = ease(t, 0, 0.3) * (1 - ease(t, DRAGON_S - 0.3, DRAGON_S)), nod = 0.12 * Math.sin(t * 5);
        const list = head.map((d): Light => ({ p: ride(o, (d.x * Math.cos(nod) - d.y * Math.sin(nod)) * size, (d.x * Math.sin(nod) + d.y * Math.cos(nod)) * size), c: scale(d.c, show), s: 1.5 * d.s }));
        const pearl = ride(o, size * (2.5 + 0.3 * Math.sin(t * 3)), size * 0.7 * Math.sin(t * 4.2));
        list.push({ p: pearl, c: scale([1, 0.97, 0.88], show), s: 5 }, { p: pearl, c: scale(GOLD, 0.6 * show), s: 9 });
        return list;
      }, emit);
      writeTrail(DRAGON_S, Math.round(1_600 * this.fill), (t) => ride(frameAt(path, t), size * 2.6, 0), { life: 0.9, size: 1, c1: GOLD, c2: AMBER, loose: unit * 0.03, fall: unit * 0.03 }, rnd, emit);
      // Its breath, now and then.
      for (const from of [2.6, 5.4]) {
        for (let i = 0; i < 260 * this.fill; i++) {
          const t = from + rnd() * 0.7, o = frameAt(path, t), reach = size * (3 + 4 * rnd());
          emit({ p: ride(o, size * 0.95, -size * 0.1), v: [o.f[0] * reach * 2.2 + (rnd() - 0.5) * size * 3, o.f[1] * reach * 2.2 + (rnd() - 0.5) * size * 3, 0], up: [0, 1, 0], k: 2.2, vt: -size * 0.5, at: t, life: 0.4 + 0.5 * rnd(), size: 1.8 + rnd(), c1: AMBER, c2: RED, kind: KIND.ember });
        }
      }
    });
  }
}
