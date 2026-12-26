/**
 * What the HQ planet looks like (HQ deck, 2026-12): one procedural look per celestial body a player can be at, and the
 * way from a stored place ("Stanton3_Area18") to that body and to a fixed spot on its surface. No DOM, no WebGL: the
 * engine (hq-world.engine.ts) and the CSS fallback both read this table.
 *
 * The Verse hub's baked photo maps cover three planets only and weigh 0.2 to 0.9 MB each; the HQ shows any body, so its
 * surface is computed on the GPU once per body (a few hundred bytes of parameters, no download).
 */

/** Surface recipe of the bake shader. */
export type WorldKind = 'rock' | 'city' | 'ice' | 'gas' | 'desert' | 'lava';
export const WORLD_KINDS: readonly WorldKind[] = ['rock', 'city', 'ice', 'gas', 'desert', 'lava'];

/** Linear-ish RGB, 0..1. */
export type Rgb = readonly [number, number, number];

export interface WorldLook {
  readonly kind: WorldKind;
  /** Low, middle and high ground (gas: dark band, light band, storm). */
  readonly low: Rgb;
  readonly mid: Rgb;
  readonly high: Rgb;
  /** Rim light and halo. */
  readonly air: Rgb;
  /** 0 = airless, 1 = thick. */
  readonly airDepth: number;
  /** Cloud cover 0..1. */
  readonly clouds: number;
  /** City lights (or lava glow) on the night side. */
  readonly glow: Rgb;
  readonly glowAmount: number;
  readonly seed: number;
}

const look = (kind: WorldKind, low: Rgb, mid: Rgb, high: Rgb, air: Rgb, airDepth: number, clouds: number, glow: Rgb, glowAmount: number, seed: number): WorldLook => ({
  kind, low, mid, high, air, airDepth, clouds, glow, glowAmount, seed,
});

const AMBER: Rgb = [1, 0.72, 0.38];
const COLD: Rgb = [0.55, 0.85, 1];

/** Keyed by the folded body name. */
export const WORLD_LOOKS: Readonly<Record<string, WorldLook>> = {
  arccorp: look('city', [0.1, 0.09, 0.1], [0.27, 0.21, 0.19], [0.5, 0.4, 0.34], [0.95, 0.6, 0.38], 0.75, 0.32, AMBER, 1, 3.1),
  hurston: look('desert', [0.2, 0.15, 0.1], [0.42, 0.32, 0.19], [0.62, 0.52, 0.36], [0.86, 0.72, 0.46], 0.85, 0.42, AMBER, 0.35, 11.7),
  microtech: look('ice', [0.05, 0.13, 0.2], [0.32, 0.42, 0.5], [0.62, 0.7, 0.78], [0.42, 0.72, 1], 0.9, 0.46, COLD, 0.3, 23.4),
  crusader: look('gas', [0.4, 0.24, 0.22], [0.6, 0.42, 0.35], [0.7, 0.56, 0.48], [1, 0.72, 0.62], 1, 0.3, [1, 0.85, 0.7], 0.08, 31.9),
  pyro: look('lava', [0.09, 0.05, 0.04], [0.3, 0.16, 0.09], [0.52, 0.32, 0.18], [1, 0.45, 0.16], 0.7, 0.24, [1, 0.36, 0.08], 0.9, 47.2),
  monox: look('desert', [0.26, 0.13, 0.08], [0.55, 0.3, 0.17], [0.78, 0.52, 0.34], [1, 0.56, 0.3], 0.7, 0.18, AMBER, 0.06, 53.8),
  bloom: look('rock', [0.14, 0.17, 0.13], [0.34, 0.37, 0.27], [0.6, 0.6, 0.47], [0.62, 0.85, 0.62], 0.7, 0.36, AMBER, 0.08, 59.3),
  terminus: look('ice', [0.12, 0.14, 0.17], [0.34, 0.34, 0.36], [0.66, 0.68, 0.7], [0.7, 0.8, 0.9], 0.6, 0.3, AMBER, 0.05, 61.6),
  delamar: look('rock', [0.09, 0.08, 0.08], [0.27, 0.24, 0.22], [0.47, 0.43, 0.39], [0.55, 0.62, 0.7], 0.12, 0, AMBER, 0.16, 71.5),
  // Moons.
  daymar: look('desert', [0.3, 0.21, 0.13], [0.55, 0.42, 0.27], [0.74, 0.62, 0.45], [0.9, 0.74, 0.5], 0.45, 0.06, AMBER, 0.04, 83.1),
  yela: look('ice', [0.16, 0.22, 0.28], [0.5, 0.58, 0.64], [0.86, 0.92, 0.96], [0.6, 0.82, 1], 0.4, 0.08, COLD, 0.05, 89.9),
  cellin: look('rock', [0.17, 0.15, 0.14], [0.37, 0.34, 0.31], [0.58, 0.55, 0.51], [0.7, 0.72, 0.74], 0.3, 0.05, AMBER, 0.03, 97.4),
  lyria: look('ice', [0.17, 0.2, 0.25], [0.47, 0.5, 0.57], [0.8, 0.84, 0.92], [0.66, 0.76, 1], 0.4, 0.12, COLD, 0.04, 101.3),
  wala: look('rock', [0.12, 0.2, 0.2], [0.3, 0.42, 0.41], [0.56, 0.66, 0.63], [0.5, 0.85, 0.85], 0.45, 0.1, AMBER, 0.04, 107.7),
  aberdeen: look('desert', [0.34, 0.27, 0.09], [0.6, 0.49, 0.17], [0.8, 0.7, 0.35], [0.95, 0.85, 0.4], 0.75, 0.3, AMBER, 0.03, 109.2),
  arial: look('rock', [0.22, 0.13, 0.1], [0.45, 0.3, 0.23], [0.66, 0.5, 0.4], [0.9, 0.65, 0.5], 0.4, 0.05, AMBER, 0.03, 113.6),
  magda: look('rock', [0.2, 0.17, 0.14], [0.42, 0.37, 0.31], [0.63, 0.57, 0.49], [0.76, 0.74, 0.7], 0.3, 0.04, AMBER, 0.03, 127.1),
  ita: look('rock', [0.24, 0.19, 0.16], [0.47, 0.4, 0.34], [0.68, 0.61, 0.53], [0.82, 0.74, 0.66], 0.3, 0.03, AMBER, 0.03, 131.8),
  calliope: look('ice', [0.12, 0.17, 0.25], [0.44, 0.5, 0.6], [0.84, 0.89, 0.97], [0.55, 0.76, 1], 0.4, 0.15, COLD, 0.03, 137.5),
  clio: look('ice', [0.2, 0.22, 0.25], [0.52, 0.55, 0.59], [0.88, 0.9, 0.93], [0.7, 0.82, 0.95], 0.4, 0.2, COLD, 0.03, 139.4),
  euterpe: look('ice', [0.14, 0.2, 0.24], [0.45, 0.55, 0.6], [0.82, 0.9, 0.95], [0.6, 0.85, 0.95], 0.4, 0.1, COLD, 0.03, 149.2),
  // Open space: Lagrange stations, an unknown place, nobody signed in to the game. A quiet blue-grey moon in the app's accent.
  deep: look('rock', [0.05, 0.08, 0.11], [0.15, 0.21, 0.27], [0.31, 0.41, 0.49], [0.32, 0.72, 0.92], 0.5, 0.1, COLD, 0.12, 5.5),
};

export type WorldId = string;
export const DEEP_SPACE: WorldId = 'deep';

const fold = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Names a place path or the place catalogue uses for a body that is filed under another key. */
const ALIASES: Readonly<Record<string, WorldId>> = {
  stanton1: 'hurston', stanton2: 'crusader', stanton3: 'arccorp', stanton4: 'microtech',
  pyro1: 'pyro', pyroi: 'pyro', pyro2: 'monox', pyroii: 'monox', pyro3: 'bloom', pyroiii: 'bloom', pyro5: 'crusader', pyrov: 'crusader', pyro6: 'terminus', pyrovi: 'terminus',
};

/** Landing zones and stations by the body they stand on or orbit, matched inside a longer name ("Lorville CBD"). */
const SITES: readonly (readonly [string, WorldId])[] = [
  ['lorville', 'hurston'], ['everusharbor', 'hurston'], ['orison', 'crusader'], ['seraphim', 'crusader'], ['grimhex', 'yela'], ['area18', 'arccorp'], ['baijini', 'arccorp'],
  ['newbabbage', 'microtech'], ['porttressler', 'microtech'], ['levski', 'delamar'], ['ruinstation', 'terminus'], ['orbituary', 'bloom'], ['checkmate', 'monox'],
];

/**
 * The body to draw for a place: the innermost name that is a known body wins ("Stanton › Crusader › Daymar" is Daymar),
 * then the names' catalogue body. Nothing known: {@link DEEP_SPACE}.
 */
export function worldOf(...names: readonly (string | null | undefined)[]): WorldId {
  for (let i = names.length - 1; i >= 0; i--) {
    const f = fold(names[i] ?? '');
    if (!f) continue;
    if (f !== DEEP_SPACE && f in WORLD_LOOKS) return f;
    if (ALIASES[f]) return ALIASES[f];
    const site = SITES.find(([name]) => f.includes(name));
    if (site) return site[1];
  }
  return DEEP_SPACE;
}

export interface SurfaceSpot {
  /** Degrees. */
  readonly lon: number;
  readonly lat: number;
}

/**
 * A fixed spot for a place: the same name always lands on the same coordinates, in the calm middle latitudes. It marks
 * "this place on this body" and is no navigation data; the codex holds no surface coordinates the HQ could show.
 */
export function spotOf(place: string): SurfaceSpot {
  let h = 2166136261;
  for (const c of fold(place)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return { lon: (h % 3600) / 10 - 180, lat: ((h >>> 12) % 500) / 10 - 25 };
}

const css = (c: Rgb, k = 1): string => `rgb(${c.map((v) => Math.round(Math.min(1, v * k) * 255)).join(' ')})`;

/** The still disc shown until the first frame, and for good without WebGL. */
export function worldPoster(id: WorldId): string {
  const l = WORLD_LOOKS[id] ?? WORLD_LOOKS[DEEP_SPACE];
  return `radial-gradient(circle at 30% 26%, ${css(l.high)} 0%, ${css(l.mid)} 26%, ${css(l.low, 0.8)} 58%, rgb(2 6 10) 82%)`;
}

/** The three ground colours as CSS colours, lit side first (gradient stops of a small drawn planet). */
export function worldStops(id: WorldId): { high: string; mid: string; low: string } {
  const l = WORLD_LOOKS[id] ?? WORLD_LOOKS[DEEP_SPACE];
  return { high: css(l.high), mid: css(l.mid, 0.9), low: css(l.low, 0.6) };
}

/** Rim colour as a CSS colour (halo of the fallback disc, marker light). */
export function worldAir(id: WorldId): string {
  return css((WORLD_LOOKS[id] ?? WORLD_LOOKS[DEEP_SPACE]).air);
}
