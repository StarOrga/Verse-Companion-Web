import { formatDuration, payoutTable, refineRemainingMs } from '../mining/data/work-order-payout';
import type { WorkOrder } from '../mining/data/work-order.types';
import type { HqStatsRange } from '../data/hq-db.types';

/**
 * What the HQ pages (Planen, Jetzt, Statistik) show of the crew work orders ("Crew-Auftraege"). Pure functions over
 * the saved orders of `WorkOrdersService`, so every page reads the same numbers the order pages calculate.
 */

/** The one number of an order card on Planen, by status. */
export type OrderFigure =
  | { readonly kind: 'left'; readonly h: number; readonly m: number }
  | { readonly kind: 'ready' }
  | { readonly kind: 'value'; readonly amount: number }
  | { readonly kind: 'owed'; readonly amount: number }
  | { readonly kind: 'none' };

/**
 * refining: the time left (or "ready" when the timer ran out) · ready / collected: the value of the haul (the sale
 * estimate) · sold: what the crew is still owed · paid: nothing (paid orders do not stand on Planen).
 */
export function orderFigure(o: WorkOrder, now: number): OrderFigure {
  switch (o.status) {
    case 'refining': {
      const ms = refineRemainingMs(o, now);
      if (ms == null) return { kind: 'none' };
      return ms > 0 ? { kind: 'left', ...formatDuration(ms) } : { kind: 'ready' };
    }
    case 'ready':
    case 'collected':
      return { kind: 'value', amount: o.saleEstimate };
    case 'sold':
      return { kind: 'owed', amount: owedToCrew(o) };
    default:
      return { kind: 'none' };
  }
}

/** Positive payouts of crew members (not the owner) that are not ticked "paid out" yet. */
export function owedToCrew(o: WorkOrder): number {
  return payoutTable(o).rows.filter((r) => !r.member.isOwner && !r.member.paid && r.total > 0).reduce((s, r) => s + r.total, 0);
}

/** Open orders (everything not paid out), the ones a refinery timer runs for first, then newest first. */
export function openOrders(orders: readonly WorkOrder[]): WorkOrder[] {
  const rank = (o: WorkOrder) => (o.status === 'refining' ? 0 : o.status === 'ready' ? 1 : 2);
  return orders.filter((o) => o.status !== 'paid').sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
}

/** One running refinery job for Jetzt: time left, or ready once it ran out. */
export interface RefineryTimer {
  readonly order: WorkOrder;
  /** Milliseconds left, 0 once ready. */
  readonly leftMs: number;
  readonly ready: boolean;
}

/** Every order in the refining state with a start time, the one that is ready first on top. */
export function refineryTimers(orders: readonly WorkOrder[], now: number): RefineryTimer[] {
  const out: RefineryTimer[] = [];
  for (const o of orders) {
    const ms = refineRemainingMs(o, now);
    if (ms == null) continue;
    out.push({ order: o, leftMs: Math.max(0, ms), ready: ms <= 0 });
  }
  return out.sort((a, b) => a.leftMs - b.leftMs);
}

const RANGE_DAYS: Readonly<Record<HqStatsRange, number>> = { '7d': 7, '30d': 30, '90d': 90 };

/** Paid-out totals of the owner's orders over a Statistik range. */
export interface PayoutTotals {
  /** Orders paid out in the range. */
  readonly count: number;
  /** What the owner paid out to the crew (the crew members' totals, reimbursements included). */
  readonly toCrew: number;
  /** The owner's own profit share (without the costs the owner got back). Negative = the owner carried a loss. */
  readonly ownShare: number;
}

/**
 * Sums the orders whose payout finished (`paidAt`) inside the last `range` days, from the saved order with
 * `payoutTable` (the same numbers the order page shows). Only the owner's own orders go in: shared orders are
 * another service and never reach this function.
 */
export function payoutTotals(orders: readonly WorkOrder[], range: HqStatsRange, now: number): PayoutTotals {
  const since = now - RANGE_DAYS[range] * 86_400_000;
  let count = 0;
  let toCrew = 0;
  let ownShare = 0;
  for (const o of orders) {
    if (o.status !== 'paid' || !o.paidAt) continue;
    const at = Date.parse(o.paidAt);
    if (Number.isNaN(at) || at < since || at > now) continue;
    const table = payoutTable(o);
    count++;
    for (const r of table.rows) {
      if (r.member.isOwner) ownShare += r.share;
      else toCrew += r.total;
    }
  }
  return { count, toCrew, ownShare };
}

/** The status and the result of an order linked to an Einsatz: the sale once sold, else the estimate. */
export function orderResult(o: WorkOrder): { readonly sold: boolean; readonly amount: number } {
  return o.soldFor !== null ? { sold: true, amount: o.soldFor } : { sold: false, amount: o.saleEstimate };
}
