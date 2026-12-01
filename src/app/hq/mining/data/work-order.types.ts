/**
 * Domain model of a crew work order ("Crew-Auftrag"): one mining or salvage run with its crew, haul,
 * costs and payout split. Stored per owner in `hq_work_orders` (+ lines, crew, expenses) and shared with
 * friends in the crew through RPCs only (migration 20261130110000_hq_work_orders.sql).
 * All money is whole aUEC as a JS number, at most {@link MAX_AUEC}.
 */

/** Largest aUEC amount the app and the database accept: 9e15, below 2^53 - 1, so every sum stays exact. */
export const MAX_AUEC = 9_000_000_000_000_000;

/**
 * How the haul was won. Ship mining goes through a refinery; ROC / on-foot gems sell raw; salvage sells raw or,
 * with a refinery step (`methodId` set), sends its raw structural salvage through a refinery.
 */
export type WorkOrderKind = 'ship' | 'roc' | 'fps' | 'salvage';

/** Life cycle. An order without a refinery step skips `refining` and `ready` (it starts at `collected`). */
export type WorkOrderStatus = 'refining' | 'ready' | 'collected' | 'sold' | 'paid';

/** How the profit is split. A new order starts with `equal`. */
export type ShareMode = 'equal' | 'role' | 'custom';

/**
 * What happens when the sale does not cover the costs. A new order starts with `reimburse`.
 * - `reimburse`: "anteilig erstatten, kein Gewinnanteil" - costs are refunded pro rata, nobody gets a share.
 * - `split`: "den Verlust nach denselben Gewichten teilen" - costs are refunded in full and the loss is
 *   split by the weights of the split mode, so a payout can be negative (that member pays in).
 */
export type ShortfallRule = 'reimburse' | 'split';

/** Crew roles a share can be weighted by (split mode `role`). */
export type CrewRole = 'pilot' | 'miner' | 'turret' | 'scout' | 'hauler' | 'refiner' | 'salvager';

export interface WorkOrderCrewMember {
  /** Stable id of the crew row (uuid); expenses point at it. */
  readonly id: string;
  /** Display name. '' for the owner; a friend's name is a copy taken when added; a guest is only this name. */
  readonly name: string;
  /** A friend's account id. null for the owner and for a guest; only a member with a userId can be shared with. */
  readonly userId: string | null;
  readonly isOwner: boolean;
  readonly role: CrewRole;
  /** Split mode `custom`: share units (0 or more, up to 2 decimals). */
  readonly shares: number;
  /** The owner ticked "paid out" for this member. */
  readonly paid: boolean;
  /** Payout stored at the last save (what a friend sees). Use `payoutTable()` for the live number. */
  readonly payout: number;
}

export interface WorkOrderLine {
  /** Material id of the reference list (`MATERIALS`). */
  readonly materialId: string;
  /** Amount as entered: SCU for ship and salvage, cSCU for ROC and on-foot gems. */
  readonly qty: number;
}

export interface WorkOrderExpense {
  readonly label: string;
  readonly amount: number;
  /** Crew member who advanced it and is reimbursed first; null or an unknown id = the owner. */
  readonly claimantId: string | null;
}

export interface WorkOrder {
  readonly id: string;
  readonly kind: WorkOrderKind;
  readonly name: string;
  readonly status: WorkOrderStatus;
  /** Optional link to one of the owner's Einsaetze (`HqEinsatzService`); an id that service does not know = none. */
  readonly einsatzId: string | null;
  readonly crew: readonly WorkOrderCrewMember[];
  readonly lines: readonly WorkOrderLine[];
  readonly expenses: readonly WorkOrderExpense[];
  /**
   * Refinery station and method ids of the reference list; null for an order that sells raw. For a salvage order
   * `methodId` IS the switch: set = the order has a refinery step (`usesRefinery()`).
   */
  readonly refineryId: string | null;
  readonly methodId: string | null;
  /** When the refinery job started (ISO) and how long it runs: typed from the terminal, prefilled by `estimateRefinery()`. */
  readonly refineStartedAt: string | null;
  readonly refineMinutes: number;
  /** Refinery fee in aUEC: typed from the terminal, prefilled by `estimateRefinery()`. Paid by the owner. */
  readonly refineFee: number;
  /**
   * The owner typed the fee / the run time (from the terminal); false = the field followed the estimate. Only typed
   * values teach `estimateRefinery()`, so the estimate never learns from itself.
   */
  readonly refineFeeTyped: boolean;
  readonly refineMinutesTyped: boolean;
  readonly shareMode: ShareMode;
  readonly shortfallRule: ShortfallRule;
  /** Estimated sale total (`estimateSale()`), used for the payout until the order is sold. */
  readonly saleEstimate: number;
  /** Real sale total once sold, else null. */
  readonly soldFor: number | null;
  readonly soldAt: string | null;
  /** Set when every crew member is ticked "paid out". */
  readonly paidAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** What the page fills in for a new order (`WorkOrdersService.draft()` gives the start values). */
export type WorkOrderDraft = Omit<WorkOrder, 'id' | 'soldAt' | 'paidAt' | 'createdAt' | 'updatedAt'>;

/** Fields `WorkOrdersService.update()` accepts. */
export type WorkOrderPatch = Partial<Omit<WorkOrder, 'id' | 'createdAt' | 'updatedAt'>>;

/** A friend an order is shared with (owner's view). */
export interface WorkOrderShare {
  readonly friendId: string;
  readonly sharedAt: string;
  /** When that friend confirmed "received", else null. */
  readonly receivedAt: string | null;
}

/**
 * An order somebody shared with the signed-in user: the order and the reader's OWN share.
 * Other members' names and payouts, guest names and the single expenses are never sent.
 */
export interface SharedWorkOrder {
  readonly id: string;
  readonly kind: WorkOrderKind;
  readonly name: string;
  readonly status: WorkOrderStatus;
  readonly lines: readonly WorkOrderLine[];
  readonly refineryId: string | null;
  readonly methodId: string | null;
  readonly refineStartedAt: string | null;
  readonly refineMinutes: number;
  readonly shareMode: ShareMode;
  readonly shortfallRule: ShortfallRule;
  readonly saleEstimate: number;
  readonly soldFor: number | null;
  readonly refineFee: number;
  /** Sum of all expenses (the single lines stay with the owner). */
  readonly expensesTotal: number;
  /** Number of crew members including the owner. */
  readonly crewCount: number;
  readonly ownerId: string;
  readonly ownerName: string | null;
  readonly ownerHandle: string | null;
  readonly sharedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The reader's own crew row. `myPayout` is the owner's calculation at their last save; negative = pays in. */
  readonly myRole: CrewRole;
  readonly myShares: number;
  readonly myPayout: number;
  /** The owner ticked "paid out" for the reader. */
  readonly myPaid: boolean;
  /** When the reader confirmed "received", else null. */
  readonly myReceivedAt: string | null;
}

/** Load state every service of this folder exposes; `error` holds an `errors.*` i18n key. */
export type LoadState = 'idle' | 'loading' | 'ready' | 'error';
