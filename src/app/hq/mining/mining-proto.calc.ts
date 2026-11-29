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
} from './mining-proto.data';
import { CrewMember, OrderEstimate, OrderLine, PayoutRow, WorkOrder, WorkOrderKind, WorkOrderStatus } from './mining-proto.types';

/**
 * PROTOTYPE math for a work order (concept/mining-crew-ops). Pure functions so
 * the production version can move them unchanged into a shared lib (and the
 * same numbers into an RPC's `settle`). All money is whole aUEC.
 */

/** SCU a line ends up as: ship ore after the refinery, everything else as entered (cSCU → SCU). */
export function refinedScu(order: Pick<WorkOrder, 'kind' | 'refineryId' | 'methodId'>, line: OrderLine): number {
  if (!usesRefinery(order.kind)) return unitOf(order.kind) === 'cscu' ? line.scu / 100 : line.scu;
  const method = methodById(order.methodId);
  const bonus = refineryById(order.refineryId)?.bonus[line.materialId] ?? 0;
  const factor = method ? YIELD_FACTOR[method.yieldTier] : 1;
  return Math.floor(line.scu * BASE_RECOVERY * (1 + bonus) * factor);
}

export function rawScu(order: Pick<WorkOrder, 'kind' | 'lines'>): number {
  const sum = order.lines.reduce((s, l) => s + l.scu, 0);
  return unitOf(order.kind) === 'cscu' ? sum / 100 : sum;
}

/** SAMPLE refinery fee: raw SCU × the method's cost tier. 0 for kinds that sell raw. */
export function refineFee(order: Pick<WorkOrder, 'kind' | 'lines' | 'methodId'>): number {
  const method = methodById(order.methodId);
  if (!usesRefinery(order.kind) || !method) return 0;
  return Math.round(rawScu(order) * FEE_PER_SCU[method.costTier]);
}

/** SAMPLE job duration the refinery would quote, in minutes. */
export function suggestedMinutes(order: Pick<WorkOrder, 'kind' | 'lines' | 'methodId'>): number {
  const method = methodById(order.methodId);
  if (!usesRefinery(order.kind) || !method) return 0;
  return Math.max(5, Math.round(rawScu(order) * MINUTES_PER_SCU[method.speedTier]));
}

export function grossEstimate(order: WorkOrder): number {
  return Math.round(order.lines.reduce((s, l) => s + refinedScu(order, l) * (materialById(l.materialId)?.price ?? 0), 0));
}

function weightOf(order: WorkOrder, m: CrewMember): number {
  if (order.shareMode === 'equal') return 1;
  if (order.shareMode === 'role') return ROLE_WEIGHTS[m.role];
  return Math.max(0, m.shares);
}

/**
 * The payout table. Expenses (and the refinery fee, paid by the owner at drop-off)
 * are reimbursed first; the rest is split by weight. When the sale does not cover
 * the costs, reimbursement is pro rata and nobody gets a share.
 */
export function estimate(order: WorkOrder): OrderEstimate {
  const gross = order.soldFor ?? grossEstimate(order);
  const fee = refineFee(order);
  const expenses = order.expenses.reduce((s, e) => s + e.amount, 0);
  const costs = fee + expenses;
  const net = Math.max(0, gross - costs);
  const cover = costs > 0 ? Math.min(1, gross / costs) : 1;
  const owner = order.crew.find((m) => m.isOwner) ?? order.crew[0];

  const claimed = new Map<string, number>();
  if (owner && fee > 0) claimed.set(owner.id, fee);
  for (const e of order.expenses) claimed.set(e.claimantId, (claimed.get(e.claimantId) ?? 0) + e.amount);

  const totalWeight = order.crew.reduce((s, m) => s + weightOf(order, m), 0);
  let handedOut = 0;
  const rows: PayoutRow[] = order.crew.map((member) => {
    const fraction = totalWeight > 0 ? weightOf(order, member) / totalWeight : 0;
    const share = Math.floor(net * fraction);
    const reimburse = Math.floor((claimed.get(member.id) ?? 0) * cover);
    handedOut += share + reimburse;
    return { member, fraction, share, reimburse, total: share + reimburse };
  });
  const remainder = order.crew.length ? Math.max(0, Math.min(gross, net + costs) - handedOut) : 0;
  const withRemainder = rows.map((r) =>
    owner && r.member.id === owner.id && remainder > 0 ? { ...r, share: r.share + remainder, total: r.total + remainder } : r,
  );
  return {
    refinedScu: order.lines.reduce((s, l) => s + refinedScu(order, l), 0),
    gross,
    refineFee: fee,
    expenses,
    net,
    payouts: withRemainder,
    remainder,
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

/** Milliseconds until the refinery job is done (≤ 0 = done), or null without a running job. */
export function refineRemainingMs(order: WorkOrder, now: number): number | null {
  if (!order.refineStartedAt || order.status !== 'refining') return null;
  return Date.parse(order.refineStartedAt) + order.refineMinutes * 60_000 - now;
}

/** "2 h 05 min" / "14 min" / "0 min" — compact, language-neutral units. */
export function formatDuration(ms: number): { h: number; m: number } {
  const total = Math.max(0, Math.ceil(ms / 60_000));
  return { h: Math.floor(total / 60), m: total % 60 };
}
