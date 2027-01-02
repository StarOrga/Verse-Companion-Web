import { newClientId } from '../../data/hq-supplies-sync';
import { MaterialPrice } from '../../mining/data/work-order-prices.service';
import { EstimateSample, estimateRefinery, estimateSale } from '../../mining/data/work-order-payout';
import { materialById, usesRefinery } from '../../mining/data/work-order-reference';
import { WorkOrder, WorkOrderCrewMember, WorkOrderDraft } from '../../mining/data/work-order.types';
import { WORK_ORDER_CREW_MAX, WORK_ORDER_MEMBER_NAME_MAX, WORK_ORDER_NAME_MAX } from '../../mining/data/work-orders.service';
import { CrewSessionState, JobData } from './crew-session.types';

/**
 * From a session to the payout (contract, "From a session to the payout"): one crew work order per refinery job, with
 * the members, their roles and shares, and the operation of the session. Pure.
 *
 * `base` = the owner's empty draft. A member is linked to his account only when he is a friend (`friends`): an order
 * can be shared with friends alone, everybody else is there by name.
 */
export function orderOfJob(
  state: CrewSessionState,
  job: JobData,
  base: WorkOrderDraft,
  friends: ReadonlySet<string>,
  history: readonly EstimateSample[],
  priceOf: (materialId: string) => Pick<MaterialPrice, 'price'>,
): WorkOrderDraft {
  const { session, members } = state;
  const kind = session.kind === 'salvage' ? 'salvage' : 'ship';
  const mine = members.find((m) => m.userId === session.ownerId);
  const crew: WorkOrderCrewMember[] = [
    ...base.crew.filter((c) => c.isOwner).map((c) => ({ ...c, role: mine?.role ?? c.role, shares: mine?.shares ?? c.shares })),
    ...members
      .filter((m) => m.leftAt === null && m.userId !== session.ownerId)
      .map((m) => ({
        id: newClientId(), name: (m.name || '–').slice(0, WORK_ORDER_MEMBER_NAME_MAX), userId: friends.has(m.userId) ? m.userId : null, isOwner: false,
        role: m.role, shares: m.shares, paid: false, payout: 0,
      })),
  ].slice(0, WORK_ORDER_CREW_MAX);
  const lines = job.lines.filter((l) => materialById(l.materialId)?.kinds.includes(kind)).map((l) => ({ materialId: l.materialId, qty: l.scu }));
  const shape = { kind, refineryId: job.refineryId, methodId: job.methodId, lines } as const;
  const refines = usesRefinery(shape);
  const estimate = estimateRefinery(shape, history);
  return {
    ...base,
    ...shape,
    refineryId: refines ? job.refineryId : null,
    name: session.name.slice(0, WORK_ORDER_NAME_MAX),
    status: refines ? 'refining' : 'collected',
    einsatzId: session.einsatzId,
    crew,
    refineStartedAt: refines ? job.startedAt : null,
    refineMinutes: refines ? (job.minutes ?? estimate.minutes) : 0,
    refineFee: refines ? (job.fee ?? estimate.fee) : 0,
    refineMinutesTyped: refines && job.minutes !== null,
    refineFeeTyped: refines && job.fee !== null,
    shareMode: session.shareMode,
    saleEstimate: estimateSale(shape, (id) => priceOf(id).price),
  };
}

/** The reader's order that was made of this job already; null = none yet. */
export function orderMadeOf(job: JobData, orders: readonly WorkOrder[]): WorkOrder | null {
  const at = Date.parse(job.startedAt);
  return orders.find((o) => o.refineStartedAt !== null && Date.parse(o.refineStartedAt) === at && o.refineryId === job.refineryId) ?? null;
}
