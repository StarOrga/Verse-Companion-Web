// Travel time of a trade route (tested in travel.util.spec.ts). Pure: nothing here knows a page or a service.
//
// What is known: the distance between two orbits in whole Gm (UEX, measured by players) and the figures of the
// quantum drive (game data). What is not: the way through an atmosphere, landing, loading. Those minutes are the
// player's own (`stopMinutes`), never an estimate of ours.

import { DataStand, oldestPatch, oldestStand } from '../../shared/data-age/data-age';
import type { OrbitMap, TerminalInfo } from '../commodities/data/terminal-places';

const GM = 1e9;

/** The figures of a quantum drive the time depends on, straight from the game data (m, s). */
export interface QuantumDrive {
  readonly className: string;
  readonly name: string;
  readonly size: number;
  readonly speed: number;
  readonly spoolSec: number;
  readonly cooldownSec: number;
  readonly stageOneAccel: number;
  readonly stageTwoAccel: number;
  readonly engageSpeed: number;
  /** Quantum fuel in SCU per Gm; null when the build names none. */
  readonly fuelPerGm: number | null;
}

/**
 * A jump through a tunnel: about two minutes from end to end (Star Citizen Wiki, "Alpha 4.0"). Measured for
 * Stanton - Pyro; the page says so.
 */
export const JUMP_SECONDS = 120;

/** One stretch of quantum travel. `gm` null = inside one orbit (a planet and its moons): UEX names no distance. */
export interface Leg {
  readonly gm: number | null;
  /** Game version the distance was measured in; '' = not named, null on a short hop. */
  readonly version: string | null;
  /** When UEX last confirmed the distance (ISO); null = not named, or a short hop. */
  readonly at: string | null;
}

export interface Way {
  readonly legs: readonly Leg[];
  readonly jumps: number;
}

/**
 * Seconds of one quantum hop: spool-up, then acceleration in two stages (stage one up to the engage speed, then a
 * rate growing evenly from stage one to stage two until cruise), cruise, and the same braking again. A short hop
 * never reaches cruise, so the peak is solved for. Model: measurements of the community in 4.10
 * (starcitizen.tools, "Guide:Quantum travel mechanics"); the same as in the desktop app (`verse-nav/quantum.js`).
 */
export function quantumSeconds(gm: number, d: QuantumDrive): number | null {
  const metres = gm * GM;
  const { speed: vmax, stageOneAccel: a1, stageTwoAccel: a2 } = d;
  if (!(metres >= 0) || !(vmax > 0) || !(a1 > 0) || !(a2 > 0)) return null;
  const engage = Math.min(vmax, Math.max(0, d.engageSpeed));
  const t1 = engage / a1;
  const s1 = (engage * engage) / (2 * a1);
  const t2 = (2 * (vmax - engage)) / (a1 + a2);
  const growth = t2 > 0 ? (a2 - a1) / t2 : 0;
  const way = (t: number) => s1 + engage * t + (a1 * t * t) / 2 + (growth * t ** 3) / 6;
  const ramp = way(t2);
  let travel: number;
  if (2 * ramp <= metres) travel = 2 * (t1 + t2) + (metres - 2 * ramp) / vmax;
  else if (metres / 2 <= s1) travel = 2 * Math.sqrt(metres / a1);
  else {
    let low = 0;
    let high = t2;
    for (let i = 0; i < 50; i++) {
      const mid = (low + high) / 2;
      if (way(mid) < metres / 2) low = mid;
      else high = mid;
    }
    travel = 2 * (t1 + high);
  }
  return Math.max(0, d.spoolSec) + travel;
}

/**
 * The way from one terminal to another: nothing inside one place, a short hop inside one orbit, one leg inside a
 * star system, and to another system the leg to the gateway, the jump and the leg behind it (the shortest chain of
 * jumps). Null when a side has no orbit or UEX names no distance for a leg: unknown, not zero.
 */
export function wayBetween(a: TerminalInfo | null | undefined, b: TerminalInfo | null | undefined, map: OrbitMap): Way | null {
  if (!a || !b) return null;
  if (a.id === b.id || (a.place !== null && a.place === b.place && a.orbitId === b.orbitId)) return { legs: [], jumps: 0 };
  if (a.orbitId === null || b.orbitId === null || !a.system || !b.system) return null;
  if (a.system === b.system) {
    const leg = legOf(a.orbitId, b.orbitId, map);
    return leg ? { legs: [leg], jumps: 0 } : null;
  }
  let best: { way: Way; gm: number } | null = null;
  for (const chain of map.chains(a.system, b.system)) {
    const legs: Leg[] = [];
    let at = a.orbitId;
    for (const jump of chain) {
      const leg = legOf(at, jump.exit, map);
      if (!leg) break;
      legs.push(leg);
      at = jump.entry;
    }
    const last = legs.length === chain.length ? legOf(at, b.orbitId, map) : null;
    if (!last) continue;
    legs.push(last);
    const gm = legs.reduce((s, l) => s + (l.gm ?? 0), 0);
    if (!best || chain.length < best.way.jumps || (chain.length === best.way.jumps && gm < best.gm)) {
      best = { way: { legs, jumps: chain.length }, gm };
    }
  }
  return best?.way ?? null;
}

function legOf(from: number, to: number, map: OrbitMap): Leg | null {
  return from === to ? { gm: null, version: null, at: null } : map.distance(from, to);
}

/** Whole Gm of a way; null when it only hops inside one orbit (no distance is known, and it is small). */
export function wayGm(way: Way): number | null {
  const known = way.legs.filter((l) => l.gm !== null);
  return known.length || !way.legs.length ? known.reduce((s, l) => s + (l.gm ?? 0), 0) : null;
}

/** The stand of a way's distances: the oldest patch and the oldest confirmation; null for a way without a distance. */
export function wayStand(way: Way): DataStand | null {
  const known = way.legs.filter((l) => l.gm !== null);
  if (!known.length) return null;
  return { gameVersion: oldestPatch(known.map((l) => l.version)), at: oldestStand(known)?.at ?? null, source: 'uex' };
}

/**
 * Quantum seconds of a way, without the minutes at the stops. A hop inside one orbit counts its spool-up only (the
 * flight itself takes seconds), a jump counts `JUMP_SECONDS`. Null = a figure is missing.
 */
export function waySeconds(way: Way, drive: QuantumDrive): number | null {
  let sum = way.jumps * JUMP_SECONDS;
  for (const leg of way.legs) {
    const s = quantumSeconds(leg.gm ?? 0, drive);
    if (s === null) return null;
    sum += s;
  }
  return sum;
}

/** How far a full quantum tank carries the ship, in Gm; null when the tank or the drive's use is unknown. */
export function rangeGm(fuelScu: number | null | undefined, drive: Pick<QuantumDrive, 'fuelPerGm'> | null): number | null {
  return fuelScu && fuelScu > 0 && drive?.fuelPerGm && drive.fuelPerGm > 0 ? fuelScu / drive.fuelPerGm : null;
}

/** "28 min" / "1 h 04 min": whole minutes, at least one. The unit words come from the page (i18n). */
export function minutesOf(seconds: number): { h: number; min: number } {
  const total = Math.max(1, Math.round(seconds / 60));
  return { h: Math.floor(total / 60), min: total % 60 };
}
