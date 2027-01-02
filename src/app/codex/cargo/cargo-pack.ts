// Packing boxes into the cargo grids of a ship (tested in cargo-pack.spec.ts). Pure; the cargo view of the Holotable
// draws what this places. Coordinates are cells of one SCU inside one grid: x runs to starboard, y to the bow, z up.
//
// Rules: a box stands on the floor or with its whole base on other boxes, never turned onto its side. What leaves the
// ship first stands nearest to the way out.

import type { ShipCargoGrid, ShipInterior } from '../codex.types';
import { BOX_CELLS, BoxSize, boxPlan, cellsOf, isBoxSize } from './cargo-boxes';

/** One cargo grid as the view draws it: turned the way it lies in the ship. */
export interface PackGrid {
  /** Index in `interior.cargoGrids`. */
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly scu: number;
  /** Way out of this grid in ship directions: the nearest ramp or lift, else the stern. */
  readonly exit: 'bow' | 'stern' | 'port' | 'starboard';
  /** False = no ramp or lift is known, the stern is an assumption. */
  readonly exitKnown: boolean;
}

export interface PlacedBox {
  readonly id: number;
  readonly size: BoxSize;
  /** Which load it belongs to (index into the loads); -1 for the room view. */
  readonly load: number;
  readonly grid: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Cells along x and y as it stands. */
  readonly w: number;
  readonly l: number;
  readonly h: number;
}

/** A load to pack: in which boxes, and its place in the unloading order (0 = first stop). */
export interface PackLoad {
  readonly scu: number;
  readonly sizes: readonly number[] | null;
  readonly stop: number;
}

export interface PackResult {
  readonly boxes: readonly PlacedBox[];
  /** Boxes that found no place, by load. */
  readonly left: readonly { readonly load: number; readonly size: BoxSize }[];
  /** SCU of a load its box sizes cannot hold (46 SCU in boxes of 8: 6), by load. */
  readonly rest: readonly number[];
}

// ── The grids as they lie in the ship ─────────────────────────────────────

interface Rect { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

function rectOf(g: ShipCargoGrid, turned: boolean): Rect {
  const [a, b, h] = g.dims;
  const w = turned ? b : a;
  const l = turned ? a : b;
  return { x0: g.pos[0] - w / 2, x1: g.pos[0] + w / 2, y0: g.pos[1] - l / 2, y1: g.pos[1] + l / 2, z0: g.pos[2], z1: g.pos[2] + h };
}

/** Floor area two grids share while their heights overlap (m²); they never do in the ship. */
function clash(a: Rect, b: Rect): number {
  const over = (lo: number, hi: number, lo2: number, hi2: number) => Math.max(0, Math.min(hi, hi2) - Math.max(lo, lo2));
  return over(a.z0, a.z1, b.z0, b.z1) > 0.3 ? over(a.x0, a.x1, b.x0, b.x1) * over(a.y0, a.y1, b.y0, b.y1) : 0;
}

/** Overlap the rounding of the extract (positions to 0.1 m) explains on its own. */
const CLASH_M2 = 0.6;
/** Largest group of grids whose every combination is tried. */
const TRY_ALL = 12;

/**
 * Which grids lie turned by 90° in the ship. The build names a grid's own length and width, not how it is turned; but
 * two grids never stand in each other, so the turn that keeps them apart is the right one. Without a clash a grid
 * stays as it is named.
 */
export function turnedGrids(grids: readonly ShipCargoGrid[]): boolean[] {
  const turned = grids.map(() => false);
  const rects = grids.map((g) => [rectOf(g, false), rectOf(g, true)] as const);
  const square = grids.map((g) => Math.abs(g.dims[0] - g.dims[1]) < 0.1);
  const near = (i: number, j: number) => rects[i].some((a) => rects[j].some((b) => clash(a, b) > 0));
  const seen = new Set<number>();
  for (let s = 0; s < grids.length; s++) {
    if (seen.has(s)) continue;
    const group = [s];
    seen.add(s);
    // The group grows while it is walked: what touches a new member belongs to it too.
    for (const k of group) {
      for (let j = 0; j < grids.length; j++) if (!seen.has(j) && near(k, j)) (seen.add(j), group.push(j));
    }
    const free = group.filter((i) => !square[i]);
    if (!free.length || group.length < 2) continue;
    const cost = () => {
      let c = 0;
      for (let a = 0; a < group.length; a++) {
        for (let b = a + 1; b < group.length; b++) {
          const v = clash(rects[group[a]][Number(turned[group[a]])], rects[group[b]][Number(turned[group[b]])]);
          if (v > CLASH_M2) c += v;
        }
      }
      return c;
    };
    const best = { cost: cost(), set: free.map(() => false) };
    if (best.cost === 0) continue;
    if (free.length <= TRY_ALL) {
      for (let m = 1; m < 1 << free.length; m++) {
        free.forEach((i, k) => (turned[i] = !!(m & (1 << k))));
        const c = cost();
        if (c < best.cost - 1e-6) Object.assign(best, { cost: c, set: free.map((i) => turned[i]) });
      }
    } else {
      for (let round = 0, better = true; better && round < free.length; round++) {
        better = false;
        free.forEach((i) => {
          turned[i] = !turned[i];
          const c = cost();
          if (c < best.cost - 1e-6) (Object.assign(best, { cost: c, set: free.map((k) => turned[k]) }), (better = true));
          else turned[i] = !turned[i];
        });
      }
    }
    free.forEach((i, k) => (turned[i] = best.set[k]));
  }
  return turned;
}

/** The side of a grid that faces a point of the ship. */
function sideTowards(r: Rect, at: readonly number[]): PackGrid['exit'] {
  const dx = Math.max(r.x0 - at[0], 0, at[0] - r.x1);
  const dy = Math.max(r.y0 - at[1], 0, at[1] - r.y1);
  if (dy >= dx) return at[1] >= (r.y0 + r.y1) / 2 ? 'bow' : 'stern';
  return at[0] >= (r.x0 + r.x1) / 2 ? 'starboard' : 'port';
}

/** The located grids that hold at least one SCU, bow first, then port to starboard, then bottom up. */
export function packGrids(interior: ShipInterior | null): PackGrid[] {
  const all = (interior?.cargoGrids ?? []).map((g, index) => ({ g, index })).filter(({ g }) => cellsOf(g.dims).every((n) => n > 0));
  const turned = turnedGrids(all.map(({ g }) => g));
  // Cargo leaves over a ramp or a lift; only a ship without either is unloaded through a large side door.
  const pois = interior?.pois ?? [];
  const main = pois.filter((p) => p.cat === 'ramp' || p.cat === 'lift');
  const ways = main.length ? main : pois.filter((p) => p.cat === 'door' && (p.door?.kind === 'ramp' || p.door?.kind === 'hangar'));
  return all
    .map(({ g, index }, k): PackGrid & { pos: readonly number[] } => {
      const [a, b, z] = cellsOf(g.dims);
      const rect = rectOf(g, turned[k]);
      const dist = (p: readonly number[]) => Math.hypot(p[0] - g.pos[0], p[1] - g.pos[1], 2 * (p[2] - g.pos[2]));
      const way = ways.reduce<(typeof ways)[number] | null>((m, p) => (!m || dist(p.pos) < dist(m.pos) ? p : m), null);
      return {
        index, x: turned[k] ? b : a, y: turned[k] ? a : b, z, scu: a * b * z,
        exit: way ? sideTowards(rect, way.pos) : 'stern', exitKnown: !!way, pos: g.pos,
      };
    })
    .sort((p, q) => q.pos[1] - p.pos[1] || p.pos[0] - q.pos[0] || p.pos[2] - q.pos[2])
    .map(({ pos: _pos, ...rest }) => rest);
}

// ── One size alone: how many fit ──────────────────────────────────────────

interface Bar { x: number; y: number; w: number; l: number }

/**
 * The most bars of 1 × k that lie in a floor of a × b, with their places: straight rows plus, where both rests are
 * long, one pinwheel. This is the known best count for bars.
 */
export function barsIn(a: number, b: number, k: number): Bar[] {
  const out: Bar[] = [];
  const along = (x0: number, y0: number, w: number, l: number) => {
    for (let x = 0; x < w; x++) for (let y = 0; y + k <= l; y += k) out.push({ x: x0 + x, y: y0 + y, w: 1, l: k });
  };
  const across = (x0: number, y0: number, w: number, l: number) => {
    for (let y = 0; y < l; y++) for (let x = 0; x + k <= w; x += k) out.push({ x: x0 + x, y: y0 + y, w: k, l: 1 });
  };
  const r = a % k;
  const s = b % k;
  if (r + s > k && a >= k + r && b >= k + s) {
    across(k + r, 0, a - k - r, b);
    along(0, k + s, k + r, b - k - s);
    across(0, 0, k, s);
    along(k, 0, r, k);
    across(r, k, k, s);
    along(0, s, r, k);
    return out;
  }
  if (b >= k) {
    along(0, 0, a, b - s);
    across(0, b - s, a, s);
  } else {
    across(0, 0, a, b);
  }
  return out;
}

/** Every grid filled with boxes of one size, as many as fit. */
export function fillWith(size: BoxSize, grids: readonly PackGrid[]): PlacedBox[] {
  const [l, w, h] = BOX_CELLS[size];
  const out: PlacedBox[] = [];
  for (const g of grids) {
    const bars = barsIn(Math.floor(g.x / w), Math.floor(g.y / w), l / w);
    for (let z = 0; z + h <= g.z; z += h) {
      for (const b of bars) out.push({ id: out.length, size, load: -1, grid: g.index, x: b.x * w, y: b.y * w, z, w: b.w * w, l: b.l * w, h });
    }
  }
  return out;
}

// ── Loads ─────────────────────────────────────────────────────────────────

/** How high the boxes stand per cell of one grid. */
class Floor {
  private readonly top: Uint8Array;
  constructor(readonly g: PackGrid, boxes: readonly PlacedBox[] = []) {
    this.top = new Uint8Array(g.x * g.y);
    for (const b of boxes) if (b.grid === g.index) this.add(b);
  }

  /** The height a base of w × l at x, y would stand on; null where it is outside, uneven or too high. */
  level(x: number, y: number, w: number, l: number, h: number): number | null {
    if (x < 0 || y < 0 || x + w > this.g.x || y + l > this.g.y) return null;
    const z = this.top[y * this.g.x + x];
    if (z + h > this.g.z) return null;
    for (let j = y; j < y + l; j++) for (let i = x; i < x + w; i++) if (this.top[j * this.g.x + i] !== z) return null;
    return z;
  }

  add(b: Pick<PlacedBox, 'x' | 'y' | 'z' | 'w' | 'l' | 'h'>): void {
    for (let j = b.y; j < b.y + b.l; j++) for (let i = b.x; i < b.x + b.w; i++) this.top[j * this.g.x + i] = Math.max(this.top[j * this.g.x + i], b.z + b.h);
  }
}

/** Cells between a base and the wall opposite the way out: 0 = deepest in the hold. */
function depth(g: PackGrid, x: number, y: number, w: number, l: number): number {
  if (g.exit === 'stern') return g.y - y - l;
  if (g.exit === 'bow') return y;
  return g.exit === 'port' ? g.x - x - w : x;
}

interface Spot { x: number; y: number; z: number; w: number; l: number }

function bestSpot(floor: Floor, size: BoxSize): Spot | null {
  const { g } = floor;
  const [long, wide, h] = BOX_CELLS[size];
  const alongExit = g.exit === 'stern' || g.exit === 'bow';
  let best: { s: Spot; d: number; side: number } | null = null;
  for (const [w, l] of long === wide ? [[wide, long]] : [[wide, long], [long, wide]]) {
    for (let y = 0; y + l <= g.y; y++) {
      for (let x = 0; x + w <= g.x; x++) {
        const z = floor.level(x, y, w, l, h);
        if (z === null) continue;
        // Deepest first, measured at the end nearer to the way out; then low; then from one side, so no gaps open.
        const d = depth(g, x, y, w, l) + (alongExit ? l : w);
        const side = alongExit ? x : y;
        if (!best || d < best.d || (d === best.d && (z < best.s.z || (z === best.s.z && side < best.side)))) best = { s: { x, y, z, w, l }, d, side };
      }
    }
  }
  return best?.s ?? null;
}

/**
 * Packs the loads: the last stop first and deepest, large boxes before small ones, the large grids before the small
 * ones. A box that finds no place is broken into the next smaller sizes the load allows before it counts as left over.
 */
export function packLoads(loads: readonly PackLoad[], grids: readonly PackGrid[]): PackResult {
  const floors = [...grids].sort((a, b) => b.scu - a.scu || a.index - b.index).map((g) => new Floor(g));
  const boxes: PlacedBox[] = [];
  const left: { load: number; size: BoxSize }[] = [];
  const rest = loads.map(() => 0);
  const order = loads.map((_, i) => i).sort((a, b) => loads[b].stop - loads[a].stop || loads[b].scu - loads[a].scu);
  for (const i of order) {
    const sizes = (loads[i].sizes ?? [1, 2, 4, 8, 16, 24, 32]).filter(isBoxSize);
    const plan = boxPlan(loads[i].scu, sizes);
    rest[i] = Math.max(0, Math.floor(loads[i].scu) - plan.scu);
    const queue = plan.boxes.flatMap((b) => Array.from({ length: b.count }, () => b.size));
    const full = new Set<BoxSize>();
    for (let k = 0; k < queue.length; k++) {
      const size = queue[k];
      let done = false;
      if (!full.has(size)) {
        for (const f of floors) {
          const s = bestSpot(f, size);
          if (!s) continue;
          const box = { id: boxes.length, size, load: i, grid: f.g.index, ...s, h: BOX_CELLS[size][2] };
          f.add(box);
          boxes.push(box);
          done = true;
          break;
        }
      }
      if (done) continue;
      full.add(size);
      const smaller = boxPlan(size, sizes.filter((n) => n < size));
      if (smaller.scu === size) {
        const parts = smaller.boxes.flatMap((b) => Array.from({ length: b.count }, () => b.size));
        // Behind the boxes still waiting that are at least as large, so large ones keep going first.
        let at = k + 1;
        while (at < queue.length && queue[at] >= parts[0]) at++;
        queue.splice(at, 0, ...parts);
      } else left.push({ load: i, size });
    }
  }
  return { boxes, left, rest };
}

// ── Moving one box by hand ────────────────────────────────────────────────

/** Something stands on this box, so it cannot be taken away. */
export function isCovered(box: PlacedBox, boxes: readonly PlacedBox[]): boolean {
  return boxes.some((b) => b.grid === box.grid && b.z === box.z + box.h && b.x < box.x + box.w && box.x < b.x + b.w && b.y < box.y + box.l && box.y < b.y + b.l);
}

/**
 * The box set down with its base at x, y of a grid (it drops onto whatever stands there), optionally turned. Null when
 * it does not fit there or something stands on it.
 */
export function moveBox(
  id: number, to: { readonly grid: number; readonly x: number; readonly y: number; readonly turn?: boolean },
  boxes: readonly PlacedBox[], grids: readonly PackGrid[],
): PlacedBox[] | null {
  const box = boxes.find((b) => b.id === id);
  const grid = grids.find((g) => g.index === to.grid);
  if (!box || !grid || isCovered(box, boxes)) return null;
  const w = to.turn ? box.l : box.w;
  const l = to.turn ? box.w : box.l;
  const z = new Floor(grid, boxes.filter((b) => b.id !== id)).level(to.x, to.y, w, l, box.h);
  if (z === null) return null;
  return boxes.map((b) => (b.id === id ? { ...b, grid: grid.index, x: to.x, y: to.y, z, w, l } : b));
}
