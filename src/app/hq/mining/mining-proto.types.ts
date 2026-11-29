/**
 * PROTOTYPE (concept/mining-crew-ops, 2026-11-29) — not shipped.
 * Domain model of a crew work order (mining or salvage). On this branch it
 * lives only in localStorage (`MiningProtoStore`); the production shape
 * (tables, RLS, RPCs) is in docs/concepts/mining-crew-ops-prototype.md.
 */

/** How the haul was won. Ship mining goes through a refinery; ROC/FPS gems and salvage sell raw. */
export type WorkOrderKind = 'ship' | 'roc' | 'fps' | 'salvage';

/** Life cycle. Kinds without a refinery skip `refining` and `ready` (they start at `collected`). */
export type WorkOrderStatus = 'refining' | 'ready' | 'collected' | 'sold' | 'paid';

export type ShareMode = 'equal' | 'custom' | 'role';

/** Crew roles a share can be weighted by (per-role split). */
export type CrewRole = 'pilot' | 'miner' | 'turret' | 'scout' | 'hauler' | 'refiner' | 'salvager';

export interface CrewMember {
  readonly id: string;
  /** Display name. A friend's name is copied at add time (the prototype has no live profile join). */
  readonly name: string;
  /** Friend's user id; null for the order owner ("Du") or a guest without an account. */
  readonly userId: string | null;
  readonly isOwner: boolean;
  readonly role: CrewRole;
  /** Custom split: share units (any positive number, up to 2 decimals). */
  readonly shares: number;
  /** Ticked once this member got their payout (status `paid` = all ticked). */
  readonly paid: boolean;
}

export interface OrderLine {
  /** Material id from the reference table (`MINING_MATERIALS`). */
  readonly materialId: string;
  /** Raw SCU (ship/salvage) or units (ROC/FPS gems, stored in cSCU / 100). */
  readonly scu: number;
}

export interface Expense {
  readonly id: string;
  readonly label: string;
  readonly amount: number;
  /** Crew member who paid it and is reimbursed before the split. */
  readonly claimantId: string;
}

export interface WorkOrder {
  readonly id: string;
  readonly kind: WorkOrderKind;
  readonly name: string;
  readonly createdAt: string;
  readonly crew: readonly CrewMember[];
  readonly lines: readonly OrderLine[];
  /** Refinery station id; null for kinds that sell raw. */
  readonly refineryId: string | null;
  readonly methodId: string | null;
  /** When the refinery job started (ISO) and how long it runs (minutes). */
  readonly refineStartedAt: string | null;
  readonly refineMinutes: number;
  readonly expenses: readonly Expense[];
  readonly shareMode: ShareMode;
  /** Final sale price, once sold. Until then the payout table shows the estimate. */
  readonly soldFor: number | null;
  readonly status: WorkOrderStatus;
}

/** One row of the payout table. */
export interface PayoutRow {
  readonly member: CrewMember;
  /** Fraction of the net profit, 0..1. */
  readonly fraction: number;
  readonly share: number;
  readonly reimburse: number;
  readonly total: number;
}

export interface OrderEstimate {
  readonly refinedScu: number;
  readonly gross: number;
  readonly refineFee: number;
  readonly expenses: number;
  readonly net: number;
  readonly payouts: readonly PayoutRow[];
  /** Rounding remainder (whole aUEC) that goes to the owner so the table sums exactly. */
  readonly remainder: number;
}
