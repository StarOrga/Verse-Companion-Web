import type { Rgb, WorldId } from '../world/hq-world.model';
import { worldOf } from '../world/hq-world.model';
import { placeOfName } from '../plan/map/hq-places';

/**
 * The star chart of the HQ as pure geometry (2026-12): which bodies stand where, the camera of every page and the
 * projection to pixels. No DOM and no WebGL, so the labels, the CSS fallback and the engine read the same numbers.
 *
 * The chart is a schematic: real order of the orbits, free angles and enlarged bodies. It never claims a distance.
 */

export interface ChartBody {
  /** Unique over all systems ("pyro5"). */
  readonly id: string;
  /** Surface recipe ({@link WORLD_LOOKS}). */
  readonly look: WorldId;
  /** Name as the game writes it (a proper name, not UI copy). */
  readonly name: string;
  readonly system: string;
  readonly parent: string | null;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Radius in chart units. */
  readonly size: number;
  /** Radius of the orbit around the star (planets) in chart units. */
  readonly orbit: number;
}

export interface ChartSystem {
  readonly id: string;
  readonly star: Rgb;
  /** Chart units the overview has to show around the star. */
  readonly reach: number;
  readonly bodies: readonly ChartBody[];
}

type PlanetSpec = readonly [id: string, name: string, look: WorldId, orbit: number, deg: number, size: number, moons: readonly (readonly [string, string])[]];

function system(id: string, star: Rgb, planets: readonly PlanetSpec[]): ChartSystem {
  const bodies: ChartBody[] = [];
  for (const [pid, name, look, orbit, deg, size, moons] of planets) {
    const a = (deg * Math.PI) / 180;
    const p: ChartBody = { id: pid, look, name, system: id, parent: null, x: Math.sin(a) * orbit, y: 0, z: Math.cos(a) * orbit, size, orbit };
    bodies.push(p);
    moons.forEach(([mid, mname], i) => {
      const b = a + 1.1 + i * 2.2;
      const d = size + 0.55 + i * 0.26;
      bodies.push({ id: mid, look: mid, name: mname, system: id, parent: pid, x: p.x + Math.sin(b) * d, y: 0.12 * (i % 2 ? -1 : 1), z: p.z + Math.cos(b) * d, size: 0.21 + 0.03 * ((i + 1) % 2), orbit: d });
    });
  }
  return { id, star, reach: Math.max(...planets.map((p) => p[3] + p[5])), bodies };
}

export const CHART_SYSTEMS: readonly ChartSystem[] = [
  system('Stanton', [1, 0.86, 0.66], [
    ['hurston', 'Hurston', 'hurston', 3.5, 24, 0.95, [['arial', 'Arial'], ['aberdeen', 'Aberdeen'], ['magda', 'Magda'], ['ita', 'Ita']]],
    ['crusader', 'Crusader', 'crusader', 6.1, 136, 1.4, [['cellin', 'Cellin'], ['daymar', 'Daymar'], ['yela', 'Yela']]],
    ['arccorp', 'ArcCorp', 'arccorp', 8.3, 246, 1.02, [['lyria', 'Lyria'], ['wala', 'Wala']]],
    ['microtech', 'microTech', 'microtech', 10.4, 326, 1.12, [['calliope', 'Calliope'], ['clio', 'Clio'], ['euterpe', 'Euterpe']]],
  ]),
  system('Pyro', [1, 0.5, 0.26], [
    ['pyro', 'Pyro I', 'pyro', 2.9, 200, 0.7, []],
    ['monox', 'Monox', 'monox', 4.9, 20, 0.95, []],
    ['bloom', 'Bloom', 'bloom', 6.7, 118, 1.02, []],
    ['pyro5', 'Pyro V', 'crusader', 8.7, 292, 1.35, []],
    ['terminus', 'Terminus', 'terminus', 10.6, 60, 0.98, []],
  ]),
  system('Nyx', [0.72, 0.84, 1], [['delamar', 'Delamar', 'delamar', 5.2, 40, 0.95, []]]),
];

const BODIES = new Map(CHART_SYSTEMS.flatMap((s) => s.bodies).map((b) => [b.id, b] as const));
export const bodyById = (id: string | null | undefined): ChartBody | null => (id ? (BODIES.get(id) ?? null) : null);
export const systemById = (id: string | null | undefined): ChartSystem => CHART_SYSTEMS.find((s) => s.id.toLowerCase() === id?.toLowerCase()) ?? CHART_SYSTEMS[0];

const LAGRANGE: Readonly<Record<string, string>> = { hur: 'hurston', cru: 'crusader', arc: 'arccorp', mic: 'microtech' };

/**
 * The body a place stands on or orbits; null when the names say none (the place then lists as "no place on the chart",
 * it is never dropped). `names` run from the outermost to the innermost.
 */
export function chartBodyOf(...names: readonly (string | null | undefined)[]): ChartBody | null {
  const inner = names.filter(Boolean).at(-1) ?? '';
  const lagrange = /^(hur|cru|arc|mic)[-_ ]?l\d/i.exec(inner);
  if (lagrange) return bodyById(LAGRANGE[lagrange[1].toLowerCase()]);
  const inPyro = names.some((n) => /^pyro/i.test(n ?? ''));
  // "Pyro" alone is the system; its first planet carries the same key but is written "Pyro I".
  const world = worldOf(...names.filter((n) => n?.trim().toLowerCase() !== 'pyro'));
  if (world === 'crusader' && inPyro) return bodyById('pyro5');
  const hit = bodyById(world);
  if (hit) return hit;
  const planet = placeOfName(inner)?.planet;
  return planet ? bodyById(worldOf(planet)) : null;
}

// ── camera ──────────────────────────────────────────────────────────────────

/** Where the camera stands. `cx`/`cy` move the picture inside the window (shares of its size). */
export interface ChartPose {
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly dist: number;
  readonly cx: number;
  readonly cy: number;
  /** 0 = bodies on the chart, 1 = bodies in their slots (Storage). */
  readonly slots: number;
  /** Opacity of everything but the focused body (orbits, star, neighbours). */
  readonly around: number;
}

export type ChartMode = 'overview' | 'plan' | 'close' | 'slots' | 'limb';

/** The page's opening in the canvas, canvas px. */
export interface ChartWindow {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const FOV = (34 * Math.PI) / 180;
/** Focal length in px: one chart unit at distance 1. */
export const focal = (win: ChartWindow): number => Math.max(win.h, 320) / 2 / Math.tan(FOV / 2);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The side to look from: the usual one, or the nearest where no moon stands before the planet. */
function clearYaw(sys: ChartSystem, focus: ChartBody, front: number, dist: number): number {
  const covers = (yaw: number): boolean => sys.bodies.some((b) => {
    if (b.id === focus.id) return false;
    const [x, y, z] = [b.x - focus.x, b.y - focus.y, b.z - focus.z];
    const near = x * Math.sin(yaw) + z * Math.cos(yaw);
    // Behind the planet's middle a neighbour is a crescent at most; behind the camera it is not drawn at all.
    if (near < 0 || near > dist) return false;
    const grow = dist / Math.max(0.05, dist - near);
    return Math.hypot((x * Math.cos(yaw) - z * Math.sin(yaw)) * grow, y * grow) < focus.size * 0.9 + b.size * grow;
  });
  for (let i = 0; i <= 12; i++) for (const s of [1, -1]) if (!covers(front + 0.95 + s * i * 0.25)) return front + 0.95 + s * i * 0.25;
  return front + 0.95;
}

export function poseFor(mode: ChartMode, sys: ChartSystem, focus: ChartBody | null, win: ChartWindow): ChartPose {
  const f = focal(win);
  const planet = focus?.parent ? bodyById(focus.parent) : focus;
  // The place that matters stands in front, a little off the axis.
  const front = planet ? Math.atan2(planet.x, planet.z) : 0.6;
  if ((mode === 'close' || mode === 'limb') && focus) {
    const r = mode === 'limb' ? Math.max(win.w * 0.95, win.h * 1.2) : Math.min(win.h * 0.4, win.w * 0.4);
    const dist = (focus.size * f) / r;
    return {
      tx: focus.x, ty: focus.y, tz: focus.z, yaw: mode === 'close' ? clearYaw(sys, focus, front, dist) : front + 0.95, pitch: 0.2, dist,
      // Upright: the words stand on the left, so the planet comes in from the right.
      cx: mode === 'close' && win.w < win.h * 1.25 ? 0.76 : 0.5, cy: mode === 'limb' ? 1 + (r * 0.72) / win.h : win.w < win.h * 1.25 ? 0.6 : 0.5, slots: 0, around: mode === 'limb' ? 0 : 1,
    };
  }
  const portrait = win.w < win.h * 1.25;
  const pitch = mode === 'plan' ? (portrait ? 0.95 : 0.8) : portrait ? 0.78 : 0.5;
  const reach = sys.reach + 0.6;
  // Both the wide ellipse and its depth have to fit; the near side needs a little more room.
  const dist = Math.max((reach * f) / (win.w * 0.47), (reach * Math.sin(pitch) * f) / (win.h * 0.4)) + reach * 0.42 * Math.cos(pitch);
  return { tx: 0, ty: 0, tz: 0, yaw: wrap(front + 0.62), pitch, dist, cx: 0.5, cy: mode === 'plan' ? 0.48 : 0.46, slots: mode === 'slots' ? 1 : 0, around: mode === 'slots' ? 0 : 1 };
}

const KEYS = ['tx', 'ty', 'tz', 'pitch', 'cx', 'cy', 'slots', 'around'] as const;

/** Between two poses: the shorter way around, distance on a log scale (a zoom feels even). */
export function mixPose(a: ChartPose, b: ChartPose, k: number): ChartPose {
  if (k >= 1) return b;
  const out: Record<string, number> = {
    yaw: a.yaw + wrap(b.yaw - a.yaw) * k,
    dist: Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * k),
  };
  for (const key of KEYS) out[key] = a[key] + (b[key] - a[key]) * k;
  return out as unknown as ChartPose;
}

/** Largest visible difference of two poses, about 0..1 (the loop rests below a threshold). */
export function poseGap(a: ChartPose, b: ChartPose): number {
  return Math.max(Math.abs(wrap(a.yaw - b.yaw)), Math.abs(Math.log(a.dist / b.dist)), ...KEYS.map((k) => Math.abs(a[k] - b[k]) * (k.startsWith('t') ? 0.2 : 1)));
}

export interface ChartPoint {
  readonly x: number;
  readonly y: number;
  /** Distance along the view axis; <= 0 is behind the camera. */
  readonly depth: number;
}

/** The camera as a function of a chart point; `scale(depth)` is px per unit there. */
export class ChartLens {
  private readonly sy: number;
  private readonly cyw: number;
  private readonly sp: number;
  private readonly cp: number;
  readonly f: number;
  readonly ox: number;
  readonly oy: number;

  constructor(readonly pose: ChartPose, win: ChartWindow) {
    this.sy = Math.sin(pose.yaw);
    this.cyw = Math.cos(pose.yaw);
    this.sp = Math.sin(pose.pitch);
    this.cp = Math.cos(pose.pitch);
    this.f = focal(win);
    this.ox = win.x + win.w * pose.cx;
    this.oy = win.y + win.h * pose.cy;
  }

  /** Direction in view space: x right, y up, z towards the reader. */
  turn(x: number, y: number, z: number): readonly [number, number, number] {
    const rx = x * this.cyw - z * this.sy;
    const rz = x * this.sy + z * this.cyw;
    return [rx, y * this.cp - rz * this.sp, y * this.sp + rz * this.cp];
  }

  at(x: number, y: number, z: number): ChartPoint {
    const [vx, vy, vz] = this.turn(x - this.pose.tx, y - this.pose.ty, z - this.pose.tz);
    const depth = this.pose.dist - vz;
    const k = this.f / Math.max(depth, 0.05);
    return { x: this.ox + vx * k, y: this.oy - vy * k, depth };
  }

  /** Column-major world -> view rotation, for the stars. */
  matrix(): Float32Array {
    return new Float32Array([this.cyw, -this.sy * this.sp, this.sy * this.cp, 0, this.cp, this.sp, -this.sy, -this.cyw * this.sp, this.cyw * this.cp]);
  }
}

/** One drawn planet: canvas px. */
export interface ChartDisc {
  readonly key: string;
  readonly body: ChartBody;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly depth: number;
  readonly alpha: number;
}

export interface ChartSlot {
  readonly key: string;
  readonly body: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Narrow windows enlarge the bodies: at true scale a phone would show dots. */
export const bodyScale = (win: ChartWindow): number => (win.w < 560 ? 1.6 : win.w < 820 ? 1.35 : 1.25);

/** Every body on screen, far ones first. In the slot view each slot takes the planet its place stands on. */
export function discsOf(sys: ChartSystem, lens: ChartLens, win: ChartWindow, slots: readonly ChartSlot[], focus: string | null): ChartDisc[] {
  const m = lens.pose.slots;
  const grow = 1 + (bodyScale(win) - 1) * Math.min(1, lens.pose.dist / 14);
  const out: ChartDisc[] = [];
  for (const b of sys.bodies) {
    const p = lens.at(b.x, b.y, b.z);
    // The body in focus may stand right before the reader (the limb of Statistics); others would only fly in the face.
    if (p.depth < b.size * (b.id === focus ? 0.1 : 1.05)) continue;
    const r = (b.size * grow * lens.f) / p.depth;
    const near = b.id === focus ? 1 : lens.pose.around;
    const alpha = near * (1 - m);
    if (alpha > 0.01) out.push({ key: b.id, body: b, x: p.x, y: p.y, r, depth: p.depth, alpha });
  }
  if (m > 0.01) {
    for (const s of slots) {
      const b = bodyById(s.body);
      if (!b) continue;
      // From its place on the chart when it is drawn there, else from the middle of its slot, growing.
      const p = b.system === sys.id ? lens.at(b.x, b.y, b.z) : null;
      const from = p && p.depth > b.size ? { x: p.x, y: p.y, r: (b.size * grow * lens.f) / p.depth } : { x: s.x, y: s.y, r: 0 };
      const k = m * m * (3 - 2 * m);
      out.push({ key: s.key, body: b, x: from.x + (s.x - from.x) * k, y: from.y + (s.y - from.y) * k, r: from.r + (s.r - from.r) * k, depth: 0.5, alpha: Math.min(1, m * 1.6) });
    }
  }
  return out.sort((a, b) => b.depth - a.depth);
}

/** A leg of the route as chart points: a bow that lifts off the orbital plane, so it never runs through the star. */
export function legPoints(a: ChartBody, b: ChartBody, n = 40): [number, number, number][] {
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const lift = Math.min(3.2, 0.3 + d * 0.22);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    return [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t + Math.sin(Math.PI * t) * lift, a.z + (b.z - a.z) * t] as [number, number, number];
  });
}
