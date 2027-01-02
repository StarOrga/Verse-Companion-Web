// Cargo boxes and cargo grids (tested in cargo-boxes.spec.ts). Pure; shared by the trade route finder and the
// cargo view of the Holotable. A cell is one SCU, a cube of 1.25 m.

/** The box sizes of the game, in SCU, ascending. */
export const BOX_SIZES = [1, 2, 4, 8, 16, 24, 32] as const;
export type BoxSize = (typeof BOX_SIZES)[number];

/** Length, width and height of each box in cells. Boxes stand upright: they turn on the floor, they do not tip. */
export const BOX_CELLS: Readonly<Record<BoxSize, readonly [length: number, width: number, height: number]>> = {
  1: [1, 1, 1],
  2: [2, 1, 1],
  4: [2, 2, 1],
  8: [2, 2, 2],
  16: [4, 2, 2],
  24: [6, 2, 2],
  32: [8, 2, 2],
};

export const CELL_M = 1.25;

export function isBoxSize(n: unknown): n is BoxSize {
  return typeof n === 'number' && (BOX_SIZES as readonly number[]).includes(n);
}

/** Inner dimensions in metres → whole cells. The game stores 2.4999 for 2.5, so a hair's breadth counts as full. */
export function cellsOf(dims: readonly number[]): [x: number, y: number, z: number] {
  const c = (i: number) => Math.max(0, Math.floor((dims[i] ?? 0) / CELL_M + 0.02));
  return [c(0), c(1), c(2)];
}

/** Whether one box of this size stands in a grid of these cells, either way round. */
export function boxFits(size: BoxSize, cells: readonly number[]): boolean {
  const [l, w, h] = BOX_CELLS[size];
  const [x, y, z] = cells;
  return h <= z && ((l <= x && w <= y) || (w <= x && l <= y));
}

/** The box sizes at least one of the grids takes, ascending. */
export function sizesThatFit(grids: readonly { readonly dims: readonly number[] }[]): BoxSize[] {
  const cells = grids.map((g) => cellsOf(g.dims));
  return BOX_SIZES.filter((s) => cells.some((c) => boxFits(s, c)));
}

/** Boxes of one load: size → how many, largest first. */
export type BoxPlan = readonly { readonly size: BoxSize; readonly count: number }[];

/** Rest above which whole boxes of the largest size are taken unasked: two times 96, the common multiple of 16, 24 and 32. */
const EXACT_BELOW = 192;

/**
 * The fullest load out of these box sizes that is not more than `scu`, in as few boxes as possible. Largest first is
 * not enough: 48 SCU in boxes of 24 and 32 are two of 24, not one of 32. What no box holds stays behind, so the
 * returned `scu` may be smaller than the one asked for.
 */
export function boxPlan(scu: number, sizes: readonly number[]): { readonly boxes: BoxPlan; readonly scu: number } {
  const usable = [...new Set(sizes.filter(isBoxSize))].sort((a, b) => b - a);
  let left = Number.isFinite(scu) ? Math.max(0, Math.floor(scu)) : 0;
  if (!usable.length || left < usable[usable.length - 1]) return { boxes: [], scu: 0 };
  const counts = new Map<BoxSize, number>();
  const bulk = Math.max(0, Math.floor((left - EXACT_BELOW) / usable[0]));
  if (bulk) counts.set(usable[0], bulk);
  left -= bulk * usable[0];
  // Fewest boxes for every amount up to the rest (Infinity = not reachable), then back along the last box taken.
  const fewest = new Array<number>(left + 1).fill(Infinity);
  const last = new Array<BoxSize | null>(left + 1).fill(null);
  fewest[0] = 0;
  for (let n = 1; n <= left; n++) {
    for (const s of usable) {
      if (s <= n && fewest[n - s] + 1 < fewest[n]) {
        fewest[n] = fewest[n - s] + 1;
        last[n] = s;
      }
    }
  }
  let at = left;
  while (fewest[at] === Infinity) at--;
  for (let s = last[at]; at > 0 && s !== null; s = last[at]) {
    counts.set(s, (counts.get(s) ?? 0) + 1);
    at -= s;
  }
  const boxes = usable.filter((s) => counts.has(s)).map((size) => ({ size, count: counts.get(size)! }));
  return { boxes, scu: boxes.reduce((sum, b) => sum + b.size * b.count, 0) };
}

/** The most SCU of `scu` that boxes of these sizes hold (`boxPlan` without the boxes; cheap enough for every pair). */
export function loadableScu(scu: number, sizes: readonly number[]): number {
  const min = Math.min(...sizes);
  // The usual list (1, 2, 4, 8 …): every size is a multiple of the smallest one.
  if (Number.isFinite(min) && sizes.every((s) => s % min === 0) && (min < 16 || sizes.length === 1)) return Math.floor(Math.max(0, scu) / min) * min;
  return boxPlan(scu, sizes).scu;
}
