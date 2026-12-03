import type { HqInventoryItemRow, HqStockReservation } from '../data/hq-db.types';
import { resolveStacks } from '../data/hq-quality';
import { RESERVATIONS_MAX, availableOf, reservationsOf, roundQty } from './hq-stock-counter';

/**
 * "Move" (HQ redesign C1): an existing stock entry changes its place in one step, saved spots (`spot:<id>`) included.
 * Pure planning; `HqStockMoveService` writes the plan.
 *
 * Rules:
 *  - The whole entry moves with everything that hangs on it: quality stacks, reservations, the Load log lines.
 *  - A part of it can move too (the stock knows amounts for take-out), but only out of the FREE amount: a reservation
 *    is a promise on this entry and is never split between two places.
 *  - A part leaves the "quality unknown" remainder first, then the lowest qualities, and never eats into a stack
 *    a reservation names.
 *  - A target that already holds the item (same name) takes the amount on top: totals add, stacks add per quality,
 *    the target keeps its own class name. Different units never merge.
 */

/** The DB allows this many quality stacks per item (hq_inventory_stack_guard). */
export const MOVE_QUALITIES_MAX = 20;

export type MoveRow = Pick<HqInventoryItemRow, 'location' | 'name' | 'class_name' | 'qty' | 'unit' | 'stacks' | 'reservations'>;

/** A known quality share (never the unknown remainder). */
export interface MoveStack {
  readonly quality: number;
  readonly qty: number;
}

/**
 * Why a move cannot happen; each has a sentence under `hq.bestand.move.block.*`. `spotGone` comes from the service
 * (the target is a `spot:` place whose spot was deleted), never from {@link planMove}.
 */
export type MoveBlock = 'spotGone' | 'noTarget' | 'samePlace' | 'amount' | 'reserved' | 'unit' | 'tooManyReservations' | 'tooManyQualities';

export interface MovePlan {
  readonly from: string;
  readonly to: string;
  readonly name: string;
  readonly unit: 'pcs' | 'scu';
  readonly amount: number;
  /** True when the whole entry moves (the source row goes, reservations and log follow). */
  readonly whole: boolean;
  /** What stays at the source; null when the row goes. `stacksBefore` is what it held (for a rollback). */
  readonly source: { readonly qtyBefore: number; readonly stacksBefore: readonly MoveStack[]; readonly qty: number; readonly stacks: readonly MoveStack[] } | null;
  readonly target: {
    readonly existed: boolean;
    readonly qtyBefore: number;
    readonly qty: number;
    readonly stacksBefore: readonly MoveStack[];
    readonly stacks: readonly MoveStack[];
    readonly className: string | null;
  };
  /** The reservations that move along (whole entry only), oldest first. */
  readonly reservations: readonly HqStockReservation[];
}

const known = (row: Pick<MoveRow, 'qty' | 'stacks'>): MoveStack[] =>
  resolveStacks(row.qty, row.stacks)
    .filter((s): s is { quality: number; qty: number } => s.quality !== null && s.qty > 0)
    .map((s) => ({ quality: s.quality, qty: roundQty(s.qty) }));

/** The largest part that can move without the reservations: the free amount. The whole entry can always move. */
export function movableFree(row: MoveRow): number {
  return availableOf(row);
}

/**
 * The quality shares a PART of `row` takes along: unknown remainder first, then the lowest qualities, each stack only
 * down to what its own reservations hold. Returns the known stacks that leave (the rest of `amount` is unknown).
 */
export function partStacks(row: MoveRow, amount: number): MoveStack[] {
  const stacks = known(row);
  const unknown = Math.max(0, roundQty(row.qty - stacks.reduce((t, s) => t + s.qty, 0)));
  let left = roundQty(amount - Math.min(unknown, amount));
  const out: MoveStack[] = [];
  for (const s of [...stacks].sort((a, b) => a.quality - b.quality)) {
    if (left <= 0) break;
    const held = reservationsOf(row)
      .filter((r) => r.quality === s.quality)
      .reduce((t, r) => t + Number(r.amount), 0);
    const cut = Math.min(Math.max(0, roundQty(s.qty - held)), left);
    if (cut <= 0) continue;
    out.push({ quality: s.quality, qty: cut });
    left = roundQty(left - cut);
  }
  return out;
}

const addStacks = (a: readonly MoveStack[], b: readonly MoveStack[], sign: 1 | -1 = 1): MoveStack[] => {
  const m = new Map(a.map((s) => [s.quality, s.qty]));
  for (const s of b) m.set(s.quality, roundQty((m.get(s.quality) ?? 0) + sign * s.qty));
  return [...m.entries()]
    .filter(([, qty]) => qty > 0)
    .map(([quality, qty]) => ({ quality, qty }))
    .sort((x, y) => y.quality - x.quality);
};

/**
 * Plans moving `amount` of `source` (absent or the full amount = the whole entry) to the place `to`. `target` is the
 * row the target place already holds under the same name, if any.
 */
export function planMove(source: MoveRow, target: MoveRow | null | undefined, to: string | null | undefined, amount?: number | null): MovePlan | { block: MoveBlock } {
  const dest = (to ?? '').trim();
  if (!dest) return { block: 'noTarget' };
  if (dest === source.location) return { block: 'samePlace' };
  const want = amount == null ? source.qty : roundQty(Number(amount));
  if (!Number.isFinite(want) || want <= 0 || want > source.qty + 1e-9) return { block: 'amount' };
  const whole = want >= source.qty - 1e-9;
  if (!whole && want > movableFree(source) + 1e-9) return { block: 'reserved' };
  if (target && target.unit !== source.unit) return { block: 'unit' };

  const carried = whole ? reservationsOf(source) : [];
  if (carried.length + (target ? reservationsOf(target).length : 0) > RESERVATIONS_MAX) return { block: 'tooManyReservations' };

  const sourceStacks = known(source);
  const leaving = whole ? sourceStacks : partStacks(source, want);
  const targetBefore = target ? known(target) : [];
  const targetAfter = addStacks(targetBefore, leaving);
  if (targetAfter.length > MOVE_QUALITIES_MAX) return { block: 'tooManyQualities' };

  const qtyBefore = target ? target.qty : 0;
  return {
    from: source.location,
    to: dest,
    name: source.name,
    unit: source.unit,
    amount: whole ? source.qty : want,
    whole,
    source: whole ? null : { qtyBefore: source.qty, stacksBefore: sourceStacks, qty: roundQty(source.qty - want), stacks: addStacks(sourceStacks, leaving, -1) },
    target: {
      existed: !!target,
      qtyBefore,
      qty: roundQty(qtyBefore + (whole ? source.qty : want)),
      stacksBefore: targetBefore,
      stacks: targetAfter,
      className: target?.class_name ?? source.class_name ?? null,
    },
    reservations: carried,
  };
}

export const isMovePlan = (p: MovePlan | { block: MoveBlock }): p is MovePlan => !('block' in p);

/** Stacks of `after` that are new or larger than in `before` (written after the total grew). */
export function grownStacks(before: readonly MoveStack[], after: readonly MoveStack[]): MoveStack[] {
  const b = new Map(before.map((s) => [s.quality, s.qty]));
  return after.filter((s) => s.qty > (b.get(s.quality) ?? 0) + 1e-9);
}

/** Stacks of `before` that are smaller in `after` (qty > 0) or gone (qty 0); written before the total shrinks. */
export function shrunkStacks(before: readonly MoveStack[], after: readonly MoveStack[]): MoveStack[] {
  const a = new Map(after.map((s) => [s.quality, s.qty]));
  return before.filter((s) => (a.get(s.quality) ?? 0) < s.qty - 1e-9).map((s) => ({ quality: s.quality, qty: a.get(s.quality) ?? 0 }));
}
