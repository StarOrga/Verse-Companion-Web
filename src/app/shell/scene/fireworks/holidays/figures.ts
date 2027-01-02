import { Body, add, anyDirection, scale } from '../firework-physics';
import { Burst, Emit, KIND, Kind, Rgb, ShellPlan } from '../firework-shells';
import type { Vec3 } from '../../../../verse/pages/briefing/planet/planet-world';

/** One star of a picture: its place (−1..1, y up), colour, and size against the shell's own. */
export interface Dot {
  readonly x: number;
  readonly y: number;
  readonly c: Rgb;
  readonly s: number;
  readonly kind?: Kind;
}
export type Pt = readonly [number, number];

const TAU = Math.PI * 2;

/** `n` points at even distances along a line through `pts`. */
export function along(pts: readonly Pt[], n: number, closed = false): Pt[] {
  const line = closed ? [...pts, pts[0]] : pts, len: number[] = [0];
  for (let i = 1; i < line.length; i++) len.push(len[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const total = len[len.length - 1], out: Pt[] = [];
  for (let i = 0, j = 1; i < n; i++) {
    const at = total * (closed ? i / n : n > 1 ? i / (n - 1) : 0.5);
    while (j < line.length - 1 && len[j] < at) j++;
    const u = (at - len[j - 1]) / (len[j] - len[j - 1] || 1), a = line[j - 1], b = line[j];
    out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
  }
  return out;
}

const curve = (f: (a: number) => Pt, steps = 120, from = 0, to = TAU): Pt[] => Array.from({ length: steps }, (_, i) => f(from + ((to - from) * i) / (steps - (to - from === TAU ? 0 : 1))));
const dots = (pts: readonly Pt[], c: Rgb, s = 1, kind?: Kind): Dot[] => pts.map(([x, y]) => ({ x, y, c, s, kind }));
const move = (pts: readonly Pt[], dx: number, dy: number, k = 1, turn = 0): Pt[] => pts.map(([x, y]) => [dx + k * (x * Math.cos(turn) - y * Math.sin(turn)), dy + k * (x * Math.sin(turn) + y * Math.cos(turn))]);
const n = (count: number, share: number): number => Math.max(3, Math.round(count * share));

/** Point `a` of a heart's outline; 0 is the notch at the top, π the tip. */
export const heartAt = (a: number): Pt => [(16 * Math.sin(a) ** 3) / 17, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a) + 2.4) / 17];
const HEART = curve(heartAt);

export const heart = (count: number, c1: Rgb, c2: Rgb): Dot[] => [...dots(along(HEART, n(count, 0.62), true), c1), ...dots(move(along(HEART, n(count, 0.38), true), 0, 0.03, 0.62), c2, 0.85)];

/** Clover: heart-shaped leaves around the middle, and a bent stem. Three leaves, or the lucky four. */
export function clover(count: number, leaf: Rgb, vein: Rgb, leaves: 3 | 4): Dot[] {
  const out: Dot[] = [], share = 0.76 / leaves;
  for (let i = 0; i < leaves; i++) {
    const turn = (i / leaves) * TAU + (leaves === 4 ? TAU / 8 : 0), size = leaves === 4 ? 0.4 : 0.46;
    // The leaf's tip sits at the middle of the clover.
    const at = move([[0, size * 0.98 + 0.03]], 0, 0.12, 1, turn)[0];
    out.push(...dots(move(along(HEART, n(count, share * 0.8), true), at[0], at[1], size, turn), leaf));
    out.push(...dots(move(along([[0, -0.75], [0, 0.35]], n(count, share * 0.2)), at[0], at[1], size, turn), vein, 0.75));
  }
  out.push(...dots(along(curve((t) => [0.34 * t * t, 0.1 - 1.05 * t], 20, 0, 1), n(count, 0.18)), vein, 0.9));
  return out;
}

/** A blossom seen from above: rounded petals, a heart of stamens. `notch` splits each petal's tip, as the plum's and the cherry's. */
export function blossom(count: number, petals: number, petal: Rgb, middle: Rgb, notch = 0): Dot[] {
  const outline = curve((a) => {
    const w = Math.abs(Math.sin((a * petals) / 2)), r = 0.3 + 0.7 * w ** 0.6 - notch * Math.max(0, w - 0.94) * 4;
    return [r * Math.cos(a + TAU / 4), r * Math.sin(a + TAU / 4)];
  }, 240);
  const out = dots(along(outline, n(count, 0.7), true), petal), inner = n(count, 0.3);
  for (let i = 0; i < inner; i++) {
    const a = i * 2.399963, r = 0.24 * Math.sqrt((i + 0.5) / inner);
    out.push({ x: r * Math.cos(a), y: r * Math.sin(a), c: middle, s: 0.8 });
  }
  return out;
}

const eggWidth = (y: number): number => 0.72 * Math.sqrt(Math.max(0, 1 - y * y)) * (1 - 0.17 * y);

/** A painted egg: the shell's outline and rows of stripes, zigzags and dots. */
export function egg(count: number, shell: Rgb, paint: readonly Rgb[], pattern: number): Dot[] {
  const out = dots(along(curve((a) => [eggWidth(Math.sin(a)) * Math.sign(Math.cos(a)), Math.sin(a)], 200), n(count, 0.36), true), shell);
  const rows = [-0.62, -0.31, 0, 0.31, 0.6], each = 0.64 / rows.length;
  rows.forEach((y, i) => {
    const w = eggWidth(y) * 0.92, c = paint[i % paint.length], form = (i + pattern) % 3, m = n(count, each * (w / 0.6));
    // Bent like a line around a round body.
    const bend = (x: number): number => y - 0.07 * (1 - (x / w) ** 2);
    if (form === 0) out.push(...dots(along([[-w, y], [0, y - 0.07], [w, y]], m), c));
    else if (form === 1) out.push(...dots(along(Array.from({ length: 9 }, (_, j): Pt => [-w + (w * j) / 4, bend(-w + (w * j) / 4) + (j % 2 ? 0.09 : -0.05)]), m), c));
    else for (let j = 0; j < 5; j++) out.push(...dots(move(along(curve((a) => [Math.cos(a), Math.sin(a)], 12), n(m, 0.2), true), w * (j - 2) * 0.42, bend(w * (j - 2) * 0.42), 0.055), c));
  });
  return out;
}

/** A six-armed ice crystal; `form` changes its branches, no two need to look alike. */
export function snowflake(count: number, ice: Rgb, bright: Rgb, form: number): Dot[] {
  const out: Dot[] = [], a1 = 0.38 + 0.12 * form, twig = 0.3 - 0.06 * form;
  for (let i = 0; i < 6; i++) {
    const turn = (i / 6) * TAU, arm = (pts: Pt[], m: number, c: Rgb, s: number) => out.push(...dots(move(along(pts, m), 0, 0, 1, turn), c, s));
    arm([[0, 0.08], [0, 1]], n(count, 0.075), bright, 1);
    for (const side of [-1, 1]) {
      arm([[0, a1], [side * twig * 0.87, a1 + twig * 0.5]], n(count, 0.022), ice, 0.85);
      arm([[0, a1 + 0.3], [side * twig * 0.6, a1 + 0.3 + twig * 0.35]], n(count, 0.016), ice, 0.8);
    }
  }
  return out;
}

const STAR = Array.from({ length: 10 }, (_, i): Pt => {
  const a = TAU / 4 + (i / 10) * TAU, r = i % 2 ? 0.42 : 1;
  return [r * Math.cos(a), r * Math.sin(a)];
});
export const star = (count: number, c1: Rgb, c2: Rgb): Dot[] => [...dots(along(STAR, n(count, 0.68), true), c1), ...dots(move(along(STAR, n(count, 0.32), true), 0, 0, 0.5), c2, 0.8)];

/** Which part of a jack-o'-lantern a dot belongs to: the face flickers and laughs on its own. */
export interface FaceDot extends Dot {
  readonly part: 'skin' | 'stem' | 'eye' | 'mouth';
}

/** A jack-o'-lantern: ribbed skin, a bent stem, eyes, a nose and a jagged grin with fire behind them. */
export function pumpkin(count: number, skin: Rgb, stem: Rgb, fire: Rgb): FaceDot[] {
  const out: FaceDot[] = [], put = (part: FaceDot['part'], pts: readonly Pt[], c: Rgb, s = 1) => out.push(...dots(pts, c, s).map((d) => ({ ...d, part })));
  // Two outer lobes, two further in, and the front one: only the parts nothing covers.
  put('skin', along(curve((a) => [Math.cos(a) * 0.98, Math.sin(a) * 0.72 - 0.08 + 0.05 * Math.cos(a * 6)], 160), n(count, 0.27), true), skin);
  for (const side of [-1, 1]) {
    put('skin', along(curve((a) => [side * (0.34 + 0.34 * Math.sin(a)), -0.08 + 0.72 * Math.cos(a)], 30, 0.12, Math.PI - 0.12), n(count, 0.08)), scaleRgb(skin, 0.5), 0.8);
  }
  put('stem', along([[-0.07, 0.62], [-0.05, 0.84], [0.1, 0.98], [0.2, 0.93], [0.08, 0.8], [0.08, 0.62]], n(count, 0.07)), stem);
  const fill = (part: 'eye' | 'mouth', shape: readonly Pt[], m: number) => {
    put(part, along(shape, n(m, 0.62), true), fire);
    put(part, move(along(shape, n(m, 0.38), true), ...inset(shape)), scaleRgb(fire, 0.75), 1.25);
  };
  for (const side of [-1, 1]) fill('eye', [[side * 0.56, 0.32], [side * 0.16, 0.12], [side * 0.5, 0.02]], n(count, 0.1));
  fill('eye', [[0, 0.04], [-0.08, -0.1], [0.08, -0.1]], n(count, 0.04));
  const upper: Pt[] = [[-0.7, -0.12], [-0.5, -0.27], [-0.38, -0.2], [-0.28, -0.32], [-0.1, -0.34], [0, -0.26], [0.1, -0.34], [0.28, -0.32], [0.38, -0.2], [0.5, -0.27], [0.7, -0.12]];
  const lower: Pt[] = [[0.52, -0.46], [0.34, -0.56], [0.24, -0.46], [0.12, -0.6], [-0.12, -0.6], [-0.24, -0.46], [-0.34, -0.56], [-0.52, -0.46]];
  put('mouth', along([...upper, ...lower], n(count, 0.24), true), fire);
  return out;
}

const scaleRgb = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
function inset(shape: readonly Pt[]): [number, number, number] {
  const x = shape.reduce((s, p) => s + p[0], 0) / shape.length, y = shape.reduce((s, p) => s + p[1], 0) / shape.length, k = 0.5;
  return [x * (1 - k), y * (1 - k), k];
}

/** A bat from the front, its wings at `flap` (−1 down .. 1 up). */
export function bat(count: number, wing: Rgb, eye: Rgb, flap: number): Dot[] {
  const half: Pt[] = [[0.05, 0.2], [0.1, 0.36], [0.17, 0.18], [0.3, 0.14], [0.62, 0.34], [1, 0.22], [0.86, 0.06], [0.72, -0.12], [0.6, -0.02], [0.44, -0.2], [0.3, -0.06], [0.16, -0.22], [0, -0.34]];
  const lift = ([x, y]: Pt): Pt => [x * (1 - 0.16 * Math.abs(flap)), y + flap * 0.5 * x ** 1.3 - flap * 0.08];
  const right = along(half.map(lift), n(count, 0.46)), out: Dot[] = [];
  for (const side of [-1, 1]) {
    out.push(...dots(right.map(([x, y]): Pt => [side * x, y]), wing));
    out.push({ x: side * 0.055, y: 0.1 - flap * 0.08, c: eye, s: 0.8 });
  }
  return out;
}

/** A sheet ghost: round head, wavy hem, hollow eyes and mouth. */
export function ghost(count: number, sheet: Rgb, hollow: Rgb): Dot[] {
  const outline: Pt[] = [...curve((a): Pt => [0.62 * Math.cos(a), 0.3 + 0.66 * Math.sin(a)], 24, 0, Math.PI)];
  for (let i = 0; i <= 24; i++) outline.push([-0.7 + (1.4 * i) / 24, -0.82 + 0.13 * Math.cos((i / 24) * TAU * 3.5 + Math.PI)]);
  const eye = (x: number, y: number, k: number) => move(along(curve((a) => [0.7 * Math.cos(a), Math.sin(a)], 16), n(count, 0.08), true), x, y, k);
  return [...dots(along(outline, n(count, 0.76), true), sheet), ...dots(eye(-0.23, 0.36, 0.13), hollow, 0.9), ...dots(eye(0.23, 0.36, 0.13), hollow, 0.9), ...dots(eye(0, 0.02, 0.15), hollow, 0.9)];
}

/** A picture stands upright on the screen, turned a little out of its plane as no shell is ever square to the eye. */
export function facing(rnd: () => number, most = 0.4): (x: number, y: number) => Vec3 {
  const yaw = (rnd() - 0.5) * 2 * most, roll = (rnd() - 0.5) * 0.24, cr = Math.cos(roll), sr = Math.sin(roll), cy = Math.cos(yaw), sy = Math.sin(yaw);
  return (x, y) => {
    const a = x * cr - y * sr;
    return [a * cy, x * sr + y * cr, a * sy];
  };
}

/** Stars of a picture are braked hard: they are thrown into their place, then hang there and sink. */
const FIGURE_DRAG = 2.7;

/**
 * A shell packed as a picture. All stars start together at speeds in proportion to their distance from
 * the middle, so the air brakes the picture as a whole and it keeps its shape while it opens.
 */
export function figureBurst(picture: (count: number, s: ShellPlan, rnd: () => number) => readonly Dot[], o: { readonly tail?: number; readonly turn?: number } = {}): Burst {
  return (s, at, t0, rnd, emit) => {
    const face = facing(rnd, o.turn), list = picture(s.stars, s, rnd), vt = s.radius * 0.13;
    writeBurstLight(s, at, t0, emit);
    for (const d of list) {
      const dir = face(d.x, d.y), v = add(at.v, dir, s.radius * FIGURE_DRAG * (0.985 + rnd() * 0.03));
      const life = s.burn * (1.05 + rnd() * 0.3);
      emit({ p: at.p, v, up: s.up, k: FIGURE_DRAG, vt, at: t0, life, size: s.size * d.s * 0.92, c1: d.c, c2: d.c, kind: d.kind ?? KIND.star });
      // A few sparks each once it stands: they show what it is made of without smearing the picture.
      const sparks = Math.round(s.sparks * (o.tail ?? 0.16));
      for (let i = 0; i < sparks; i++) {
        const t = life * (0.35 + 0.6 * rnd()), e = (1 - Math.exp(-FIGURE_DRAG * t)) / FIGURE_DRAG, f = vt * (t - e);
        emit({
          p: [at.p[0] + v[0] * e - s.up[0] * f, at.p[1] + v[1] * e - s.up[1] * f, at.p[2] + v[2] * e - s.up[2] * f],
          v: scale(anyDirection(rnd), s.radius * 0.08 * rnd()), up: s.up, k: 3, vt: vt * (1 + 1.5 * rnd()), at: t0 + t, life: 0.3 + 0.7 * rnd(), size: s.size * 0.4, c1: d.c, c2: d.c, kind: KIND.ember,
        });
      }
    }
  };
}

/** The flash of a burst and its light on the ground below. */
export function writeBurstLight(s: ShellPlan, at: Body, t0: number, emit: Emit): void {
  const glow = scale(s.c1, s.glare), still = { v: [0, 0, 0] as Vec3, up: s.up, k: 1, vt: 0 };
  emit({ ...still, p: at.p, at: t0, life: 0.34 + s.radius * 1.4, size: s.radius * 0.8, c1: scale([1, 0.95, 0.85], s.glare * 0.8), c2: glow, kind: KIND.flash });
  emit({ ...still, p: s.up, at: t0, life: s.burn * 0.9, size: s.radius * 1.5 + s.height * 0.5, c1: glow, c2: glow, kind: KIND.ground });
}
