import {
  BASE_RECOVERY,
  FEE_PER_SCU,
  MINUTES_PER_SCU,
  ROLE_WEIGHTS,
  YIELD_FACTOR,
  materialById,
  methodById,
  refineryById,
  unitOf,
  usesRefinery,
} from './work-order-reference';
import { MAX_AUEC, WorkOrder, WorkOrderCrewMember, WorkOrderKind, WorkOrderLine, WorkOrderStatus } from './work-order.types';

/**
 * The math of a crew work order: pure functions, no Angular, no I/O.
 *
 * Money is whole aUEC. The split is calculated with BigInt, so it is exact for every amount the app
 * accepts (each single amount up to {@link MAX_AUEC} = 9e15; see `PayoutTable.exact` for sums beyond).
 */

type RefineInput = Pick<WorkOrder, 'kind' | 'lines' | 'methodId'>;

/**
 * What a refinery hands back for `raw` units of one ore:
 * `round(raw x base recovery x (1 + station bonus) x method yield factor)`.
 * ROUNDED to the nearest whole unit, not cut: three real refinery reports match rounded and none floored
 * (2872 at -1 % gives 2417, 588 at -2 % gives 490, 281 at +2 % gives 244; docs/concepts/research/refining-reference.md § 7).
 * `bonus` is the station's bonus for that ore as a fraction (0.02 = +2 %, negative = malus).
 */
export function refinedAmount(raw: number, bonus = 0, yieldFactor = 1): number {
  const exact = raw * BASE_RECOVERY * (1 + bonus) * yieldFactor;
  if (!Number.isFinite(exact) || exact <= 0) return 0;
  // toPrecision drops the binary noise of the product first, so an exact .5 rounds up on every machine.
  return Math.round(Number(exact.toPrecision(12)));
}

/** SCU a line ends up as: ship ore after the refinery ({@link refinedAmount}), everything else as entered (cSCU / 100). */
export function refinedScu(order: Pick<WorkOrder, 'kind' | 'refineryId' | 'methodId'>, line: WorkOrderLine): number {
  if (!usesRefinery(order.kind)) return unitOf(order.kind) === 'cscu' ? line.qty / 100 : line.qty;
  const method = methodById(order.methodId);
  const bonus = refineryById(order.refineryId)?.bonus[line.materialId] ?? 0;
  return refinedAmount(line.qty, bonus, method ? YIELD_FACTOR[method.yieldTier] : 1);
}

/** Raw haul in SCU (gems entered in cSCU are converted). */
export function rawScu(order: Pick<WorkOrder, 'kind' | 'lines'>): number {
  const sum = order.lines.reduce((s, l) => s + l.qty, 0);
  return unitOf(order.kind) === 'cscu' ? sum / 100 : sum;
}

/**
 * The estimate that prefills the two typed refinery fields (fee in aUEC, run time in minutes) from the
 * method and the reference list. Both are 0 for kinds that sell raw or without a method. A form that
 * leaves its fields alone saves exactly these numbers ("unchanged = the estimate"); the stored order
 * always holds what was in the fields.
 */
export function estimateRefinery(order: RefineInput): { readonly fee: number; readonly minutes: number } {
  const method = methodById(order.methodId);
  if (!usesRefinery(order.kind) || !method) return { fee: 0, minutes: 0 };
  const raw = rawScu(order);
  return {
    fee: Math.round(raw * FEE_PER_SCU[method.costTier]),
    minutes: raw > 0 ? Math.max(5, Math.round(raw * MINUTES_PER_SCU[method.speedTier])) : 0,
  };
}

/**
 * Estimated sale total: refined amount x price per SCU. `priceOf` returns the price to use for a
 * material (`WorkOrderPricesService.priceOf(id).price`); without it the reference list's fallback price counts.
 */
export function estimateSale(
  order: Pick<WorkOrder, 'kind' | 'refineryId' | 'methodId' | 'lines'>,
  priceOf: (materialId: string) => number | null | undefined = () => null,
): number {
  const sum = order.lines.reduce((s, l) => s + refinedScu(order, l) * (priceOf(l.materialId) ?? materialById(l.materialId)?.price ?? 0), 0);
  return whole(sum);
}

/** One row of the payout table. */
export interface PayoutRow {
  readonly member: WorkOrderCrewMember;
  /** Weight of this member, 0..1 of all weights. */
  readonly fraction: number;
  /** Share of the profit; negative under the shortfall rule `split` = this member's part of the loss. */
  readonly share: number;
  /** Advanced costs that come back to this member (the refinery fee counts for the owner). */
  readonly reimburse: number;
  /**
   * `share + reimburse`: what this member gets from the sale. Negative (rule `split` only) = this member
   * owes that amount to the owner, who holds the sale and settles; a negative total of the OWNER is
   * what the owner carries out of their own pocket.
   */
  readonly total: number;
}

export interface PayoutTable {
  /** Sale total the table is based on: `soldFor` once sold, else `saleEstimate`. */
  readonly gross: number;
  readonly refineFee: number;
  readonly expenses: number;
  /** `refineFee + expenses`. */
  readonly costs: number;
  /** `gross - costs`; negative = the sale did not cover the costs. */
  readonly net: number;
  /** `max(0, costs - gross)`. */
  readonly shortfall: number;
  readonly rows: readonly PayoutRow[];
  /** Whole aUEC lost to rounding down that went to the owner (negative: loss the owner took over). */
  readonly remainder: number;
  /** False only when a sum left the exact range (costs or a total beyond 2^53 - 1): do not save such a table. */
  readonly exact: boolean;
}

type PayoutInput = Pick<WorkOrder, 'crew' | 'expenses' | 'refineFee' | 'shareMode' | 'shortfallRule' | 'saleEstimate' | 'soldFor'>;

/** Weight in hundredths, so the fixed role weights (1.25, 0.75, 0.5) and 2-decimal share units are integers. */
function weightOf(mode: WorkOrder['shareMode'], m: WorkOrderCrewMember): bigint {
  if (mode === 'equal') return 100n;
  if (mode === 'role') return BigInt(Math.round((ROLE_WEIGHTS[m.role] ?? 0) * 100));
  return BigInt(Math.round(Math.max(0, Number.isFinite(m.shares) ? m.shares : 0) * 100));
}

/** A whole, non-negative amount no larger than {@link MAX_AUEC} (NaN, negatives and fractions are cut). */
export function whole(n: number | null | undefined): number {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_AUEC, Math.floor(n));
}

/**
 * The payout table.
 *
 * 1. Costs first. The refinery fee (paid by the owner at drop-off) and every expense go back to who
 *    advanced them. An expense whose claimant is not in the crew counts for the owner.
 * 2. The rest is split by weight: `equal` = the same for everyone, `role` = the fixed role weights,
 *    `custom` = the share units. Shares are rounded DOWN to whole aUEC and the leftover goes to the
 *    owner, so the rows always sum to the sale exactly.
 * 3. When the sale does not cover the costs, the order's shortfall rule decides:
 *    - `reimburse`: every claim is refunded pro rata (claim x gross / costs, rounded down; the leftover
 *      aUEC go to the owner's refund). Nobody gets a share, nobody pays in.
 *    - `split`: every claim is refunded in full and the loss (costs - gross) is split by the same
 *      weights as a NEGATIVE share, rounded towards zero; the leftover aUEC of the loss stay with the
 *      owner. A row's total can be negative: that member pays the amount in. The rows still sum to the sale.
 * Without an owner row the first member takes the owner's part; an empty crew gives no rows.
 * A `soldFor` that is not a finite number counts as "not sold" (the estimate is the base).
 */
export function payoutTable(order: PayoutInput): PayoutTable {
  // A sale that is not a finite number (NaN from a broken input) is "not sold": the estimate counts, never 0.
  const sold = typeof order.soldFor === 'number' && Number.isFinite(order.soldFor) ? order.soldFor : null;
  const gross = whole(sold ?? order.saleEstimate);
  const refineFee = whole(order.refineFee);
  const crew = order.crew;
  const ownerAt = Math.max(0, crew.findIndex((m) => m.isOwner));
  const owner = crew[ownerAt];
  // Rows are told apart by position, not by id: two rows that share an id (`validate` refuses to save
  // them) must not both receive a claim or the owner's remainder, or the rows would sum past the sale.
  const firstAt = new Map<string, number>();
  crew.forEach((m, i) => {
    if (!firstAt.has(m.id)) firstAt.set(m.id, i);
  });
  const G = BigInt(gross);

  const claims = new Map<string, bigint>();
  let expensesBig = 0n;
  const claim = (id: string, amount: bigint) => claims.set(id, (claims.get(id) ?? 0n) + amount);
  if (owner && refineFee > 0) claim(owner.id, BigInt(refineFee));
  for (const e of order.expenses) {
    const amount = BigInt(whole(e.amount));
    expensesBig += amount;
    if (!owner) continue;
    claim(e.claimantId && crew.some((m) => m.id === e.claimantId) ? e.claimantId : owner.id, amount);
  }
  const C = BigInt(refineFee) + expensesBig;
  const short = G < C;
  const splitLoss = short && order.shortfallRule === 'split';

  const weights = crew.map((m) => weightOf(order.shareMode, m));
  const W = weights.reduce((s, w) => s + w, 0n);
  // What is split by weight: the profit, or (rule `split`) the loss as a positive amount.
  const pool = short ? (splitLoss ? C - G : 0n) : G - C;

  const parts = crew.map((member, i) => {
    const claimed = firstAt.get(member.id) === i ? (claims.get(member.id) ?? 0n) : 0n;
    const piece = W > 0n ? (pool * weights[i]) / W : 0n;
    return {
      member,
      fraction: W > 0n ? Number(weights[i]) / Number(W) : 0,
      share: short ? -piece : piece,
      reimburse: short && !splitLoss ? (C > 0n ? (claimed * G) / C : 0n) : claimed,
    };
  });

  // Whatever rounding left over belongs to the owner: the rows must sum to the sale.
  const handed = parts.reduce((s, p) => s + p.share + p.reimburse, 0n);
  const remainder = owner ? G - handed : 0n;
  const rows: PayoutRow[] = parts.map((p, i) => {
    let share = p.share;
    let reimburse = p.reimburse;
    if (owner && i === ownerAt && remainder !== 0n) {
      if (short && !splitLoss) reimburse += remainder;
      else share += remainder;
    }
    return { member: p.member, fraction: p.fraction, share: Number(share), reimburse: Number(reimburse), total: Number(share + reimburse) };
  });

  const safe = (v: bigint) => v >= BigInt(Number.MIN_SAFE_INTEGER) && v <= BigInt(Number.MAX_SAFE_INTEGER);
  const exact = safe(C) && safe(remainder) && parts.every((p) => safe(p.share + remainder) && safe(p.reimburse + remainder) && safe(p.share + p.reimburse + remainder));
  return {
    gross,
    refineFee,
    expenses: Number(expensesBig),
    costs: Number(C),
    net: Number(G - C),
    shortfall: short ? Number(C - G) : 0,
    rows,
    remainder: Number(remainder),
    exact,
  };
}

/** Status steps a kind walks through, in order. */
export function statusFlow(kind: WorkOrderKind): readonly WorkOrderStatus[] {
  return usesRefinery(kind) ? ['refining', 'ready', 'sold', 'paid'] : ['collected', 'sold', 'paid'];
}

export function nextStatus(order: Pick<WorkOrder, 'kind' | 'status'>): WorkOrderStatus | null {
  const flow = statusFlow(order.kind);
  const i = flow.indexOf(order.status);
  return i >= 0 && i < flow.length - 1 ? flow[i + 1] : null;
}

/** Milliseconds until the refinery job is done (0 or less = done), or null without a running job. */
export function refineRemainingMs(
  order: Pick<WorkOrder, 'status' | 'refineStartedAt' | 'refineMinutes'>,
  now: number,
): number | null {
  if (!order.refineStartedAt || order.status !== 'refining') return null;
  return Date.parse(order.refineStartedAt) + order.refineMinutes * 60_000 - now;
}

/** Hours and minutes of a duration, rounded up to the minute. */
export function formatDuration(ms: number): { h: number; m: number } {
  const total = Math.max(0, Math.ceil(ms / 60_000));
  return { h: Math.floor(total / 60), m: total % 60 };
}
