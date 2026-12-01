/**
 * Row and RPC types for the HQ (beta) tables. Hand-written mirror of
 * supabase/migrations/20261101000000 .. 20261101070000 (the repo keeps no
 * generated DB types). Column names are the wire names (snake_case).
 * Timestamps are ISO strings, numeric columns arrive as numbers.
 */

export type HqStepKind = 'buy' | 'mission' | 'mine' | 'refine' | 'craft' | 'transport' | 'pickup' | 'event';
export type HqActivity =
  | 'kopfgeld' | 'bunker' | 'medizin' | 'rennen' | 'bergbau' | 'fracht' | 'bergung' | 'erkunden' | 'piraterie';
export type HqSetKind = 'ship' | 'fps';
export type HqInventorySource = 'log' | 'search' | 'community' | 'ocr' | 'manual';

/** hq_supplies - sync table (LWW on updated_at, tombstone deleted_at, pull watermark synced_at). */
export interface HqSupplyRow {
  user_id: string;
  id: string;
  name: string;
  qty: number;
  done: boolean;
  entity_kind: string | null;
  class_name: string | null;
  set_kind: HqSetKind | null;
  /** hangar_ship_configs.id (ship) or hangar_role_loadouts.id (fps); null iff set_kind is null. */
  set_id: string | null;
  step_kind: HqStepKind | null;
  wanted: boolean;
  source: 'manual' | 'set' | 'search' | 'live' | 'wish' | 'wish_met';
  /** Migration 20261109000200: pick-up line over several places (route order = array order); null = an ordinary line. */
  gather?: HqGatherStop[] | null;
  /** Migration 20261109000600: minimum quality 1..1000 the supply must meet; null = any. */
  min_quality?: number | null;
  /** Exact quantity in `unit` (0.36 SCU); null = whole pieces in `qty`. Column from migration 20261106170000. */
  amount?: number | null;
  unit?: 'pcs' | 'scu' | null;
  /** Class name of the blueprint this material line was added for. */
  for_class_name?: string | null;
  /** hq_supply_packages.id (migration 20261108130100); null = a loose line. */
  package_id?: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  synced_at: string;
}

/** hq_einsaetze - sync table like hq_supplies. */
export interface HqEinsatzRow {
  user_id: string;
  id: string;
  title: string;
  activity: HqActivity | null;
  status: 'planned' | 'active' | 'done' | 'archived';
  planned_at: string | null;
  start_location: string | null;
  /** hq_supply_packages.id (migration 20261108130100). */
  package_id?: string | null;
  /** Migration 20261108190100: event Einsatz - sc_events.id + area {kind, systems, places, venues} instead of a fixed location. */
  event_id?: string | null;
  area?: Record<string, unknown> | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  synced_at: string;
}

/** hq_einsatz_steps - PK (einsatz_id, ord). "Einsatz xN" = number of steps. */
export interface HqEinsatzStepRow {
  einsatz_id: string;
  user_id: string;
  ord: number;
  kind: HqStepKind;
  label: string;
  location: string | null;
  system: string | null;
  class_name: string | null;
  qty: number | null;
  supply_id: string | null;
  mission_ref: string | null;
  state: 'todo' | 'done';
  done_at: string | null;
  done_by: 'user' | 'live' | null;
  event_id?: string | null;
  area?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

/**
 * rpc hq_replace_einsatz_steps(p_einsatz_id uuid, p_steps jsonb) -> integer (step count).
 * SECURITY INVOKER, one transaction: deletes all steps of the caller's Einsatz and inserts
 * `p_steps` (jsonb array, max 40; `ord` = array index). Errors: 23514 over 40 steps,
 * P0002 Einsatz missing/tombstoned. Use this instead of upserting steps one by one.
 * Tombstoning an Einsatz (deleted_at set) deletes its steps server-side.
 */
export interface HqReplaceEinsatzStepsArgs {
  p_einsatz_id: string;
  p_steps: HqEinsatzStepInput[];
}
export type HqEinsatzStepInput = Pick<HqEinsatzStepRow, 'kind' | 'label'> &
  Partial<
    Pick<
      HqEinsatzStepRow,
      'location' | 'system' | 'class_name' | 'qty' | 'supply_id' | 'mission_ref' | 'state' | 'done_at' | 'done_by'
    >
  >;

/** hq_live_events - desktop-written, idempotent by id; `applied` / `undone` are owned by the web. */
export interface HqLiveEventRow {
  user_id: string;
  id: string;
  /** GAMELOG_EVENT_TYPES value, e.g. 'shop.purchase'. */
  type: string;
  data: Record<string, unknown>;
  at: string;
  applied: Record<string, unknown> | null;
  undone: boolean;
  synced_at: string;
  updated_at: string;
}

/** hq_live_state - one row per user, Realtime-published. */
export interface HqLiveStateRow {
  user_id: string;
  state: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface HqInventorySnapshotRow {
  user_id: string;
  location: string;
  system: string | null;
  source: HqInventorySource;
  taken_at: string;
  item_count: number;
  created_at: string;
  updated_at: string;
}

export interface HqInventoryItemRow {
  user_id: string;
  location: string;
  name: string;
  class_name: string | null;
  qty: number;
  unit: 'pcs' | 'scu';
  /**
   * The split of `qty` by quality (migration 20261109000100), filled by {@link HqInventoryService}: known qualities best
   * first plus the unknown remainder (`quality: null`), summing to `qty`. The row stays ONE per place and item with the
   * total qty - exactly what the released desktop app writes (it writes no stacks: everything unknown).
   */
  stacks?: HqInventoryStack[];
  /**
   * The live reservations on this item. NOT a column any more: {@link HqInventoryService} fills it from
   * `hq_inventory_reservations` on load, so the stock helpers (`reservationsOf`, `availableOf`) keep working.
   */
  reservations?: HqStockReservation[] | null;
  updated_at: string;
}

/** One quality share of an item row's total (`quality` null = unknown). */
export interface HqInventoryStack {
  quality: number | null;
  qty: number;
}

/** hq_inventory_stacks - the stored (known-quality) shares of an item row; the unknown remainder is implied. */
export interface HqInventoryStackRow {
  user_id: string;
  location: string;
  name: string;
  quality: number;
  qty: number;
  updated_at: string;
}

/** Part of an item earmarked for a friend and/or a free text ("Spieler X", "Verkauf"), optionally of one quality and until `expiresAt`. */
export interface HqStockReservation {
  /** Quality the reservation sits on; null/absent = any stack. */
  quality?: number | null;
  amount: number;
  /** Free text; '' on a pure friend reservation. */
  note: string;
  /** Creation time (ISO). */
  at: string;
  /** hq_inventory_reservations.id; absent on a reservation that is not stored yet. */
  id?: string;
  /** The friend it is for (FriendEdgeRow.user_id), else null/absent. */
  friendId?: string | null;
  /** The reservation frees its amount by itself from this time on (ISO); null/absent = open-ended. */
  expiresAt?: string | null;
}

/** hq_inventory_reservations - one reservation on one stack. Owner-only; the friend reads hq_reservations_for_me(). */
export interface HqReservationRow {
  user_id: string;
  id: string;
  location: string;
  name: string;
  /** null = any stack. */
  quality: number | null;
  amount: number;
  note: string;
  friend_id: string | null;
  expires_at: string | null;
  friend_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

/** rpc hq_reservations_for_me() -> reservations a current friend made FOR the caller (newest first, max 200). */
export interface HqFriendReservationRow {
  id: string;
  owner_id: string;
  owner_name: string | null;
  location: string;
  item_name: string;
  /** null = quality unknown. */
  quality: number | null;
  amount: number;
  note: string;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
  /** The caller has acknowledged it (hq_reservations_mark_seen). */
  seen: boolean;
}

export type HqRemovalKind = 'take' | 'delete' | 'reduce' | 'handout';
/** #354: additions in the same log - `add` = stored (Einlagern), `raise` = amount corrected upwards. */
export type HqAdditionKind = 'add' | 'raise';
export const HQ_REMOVAL_KINDS: readonly HqRemovalKind[] = ['take', 'delete', 'reduce', 'handout'];
/** A stock move in the same log (migration 20261130100000): `location` = the target place, `from_location` = the source. */
export type HqMoveKind = 'move';

/**
 * hq_inventory_removals - one MANUAL change of the Bestand: a removal, (#354) an addition or a move
 * (owner-only, newest 200 kept, 90 days).
 */
export interface HqInventoryRemovalRow {
  user_id: string;
  id: string;
  at: string;
  location: string;
  name: string;
  class_name: string | null;
  qty: number;
  unit: 'pcs' | 'scu';
  quality: number | null;
  kind: HqRemovalKind | HqAdditionKind | HqMoveKind;
  /** Only on a `move` row, and absent until the migration is applied: the place the amount left. */
  from_location?: string | null;
}

/** One stop of a gather line (hq_supplies.gather): take `amount` of the line's item at `location`. */
export interface HqGatherStop {
  location: string;
  system?: string | null;
  amount: number;
  /** Quality of the stack the amount comes from; null/absent = unknown. */
  quality?: number | null;
  done: boolean;
}

/** rpc hq_codex_kinds(p_class_names) -> one row per class found in the LIVE codex builds (ship > weapon > item). */
export interface HqCodexKindRow {
  class_name: string;
  entity: 'item' | 'weapon' | 'ship';
  /** Items: Char_Armor_Helmet|Torso|Arms|Legs|Undersuit|Backpack, ...; weapons: WeaponGun, ...; ships: null. */
  attach_type: string | null;
  /** FPS weapons: Small|Medium|Large|Knife|Grenade|Gadget. */
  sub_type: string | null;
  weapon_class: 'FPS' | 'Ship' | null;
  role: string | null;
  /** Ships: payload.career (e.g. '@vehicle_focus_Combat'), the key shipRoleOf() maps. */
  career: string | null;
}

export interface HqShipStorageRow {
  user_id: string;
  ship_ref: string;
  location: string;
  source: HqInventorySource;
  taken_at: string;
  updated_at: string;
}

/** hq_community_reports - insert-only for clients (no select grant). */
export interface HqCommunityReportInsert {
  kind: 'price' | 'stock' | 'location';
  class_name: string;
  location: string;
  value: number;
}

/** rpc hq_community_median(p_kind, p_class_name) -> rows; only locations with >= 5 distinct reporters (accounts > 7 days old) AFTER outlier removal. */
export interface HqCommunityMedianRow {
  location: string;
  median: number;
  /** Reports kept after IQR outlier removal. */
  n: number;
  /** Day precision (midnight of the newest report's day). */
  newest: string;
}

/** rpc hq_fleet_patch() */
export interface HqFleetPatchLine {
  class_name: string;
  entity_kind: 'ship' | 'part';
  /** First path segment of the changed stat, e.g. 'flight'. */
  category: string;
  /** Dotted path of the changed numeric field. */
  path: string;
  old: number;
  new: number;
  /** Relative change in percent, one decimal (negative = nerf). */
  pct: number;
  set_kind: HqSetKind | null;
  set_id: string | null;
  set_name: string | null;
}
export interface HqFleetPatch {
  build: string | null;
  previous: string | null;
  /** At most 2 lines; empty = hide the patch lines. */
  lines: HqFleetPatchLine[];
}

/** rpc hq_stats(p_range). Series are sparse (date buckets with data only); zero-fill client-side. */
export type HqStatsRange = '7d' | '30d' | '90d';
export interface HqStatsPoint { bucket: string; value: number }
export interface HqStats {
  range: HqStatsRange;
  bucket: 'day' | 'week';
  auec: { earned: number; spent: number; net: number; series: HqStatsPoint[] };
  missions: { total: number; series: HqStatsPoint[] };
  contracts: { failed: number; abandoned: number; series: HqStatsPoint[] };
  deaths_claims: {
    deaths: number;
    claims: number;
    series: { bucket: string; deaths: number; claims: number }[];
  };
  crimestat: { total: number; series: HqStatsPoint[] };
  refinery: { total: number; series: HqStatsPoint[] };
  blueprints: { total: number; series: HqStatsPoint[] };
  /** #1191: paid fines (`crime.fined`); `amount` sums the payload's aUEC. */
  fines: { total: number; amount: number; series: HqStatsPoint[] };
  /** #1191: `fuel.low` warnings (hydrogen or quantum). */
  fuel: { total: number; series: HqStatsPoint[] };
}

/** hq_supply_packages - a Nachschub. Sync table like hq_supplies. */
export interface HqSupplyPackageRow {
  user_id: string;
  id: string;
  name: string;
  status: 'active' | 'archived';
  slot: number | null;
  snapshot: Record<string, number>;
  /** Migration 20261108190100: normal | event | sightseeing; event_id = sc_events.id (null for normal). */
  type?: 'normal' | 'event' | 'sightseeing' | 'verkauf';
  event_id?: string | null;
  /** Migration 20261109000200 (type verkauf): the aUEC goal (required for verkauf, null otherwise) and the earned progress. */
  goal_auec?: number | null;
  progress_auec?: number;
  archived_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  synced_at: string;
}

/** hq_work_orders - a crew work order (migration 20261130110000). Sync table like hq_einsaetze; money = bigint whole aUEC (<= 9e15). */
export interface HqWorkOrderRow {
  user_id: string;
  id: string;
  /** hq_einsaetze.id of the same user, ON DELETE SET NULL. */
  einsatz_id: string | null;
  kind: 'ship' | 'roc' | 'fps' | 'salvage';
  name: string;
  status: 'refining' | 'ready' | 'collected' | 'sold' | 'paid';
  refinery_id: string | null;
  method_id: string | null;
  refine_started_at: string | null;
  refine_minutes: number;
  refine_fee: number;
  /** true = the owner typed the fee / the run time; false = the field followed the app's estimate. */
  refine_fee_typed: boolean;
  refine_minutes_typed: boolean;
  share_mode: 'equal' | 'role' | 'custom';
  shortfall_rule: 'reimburse' | 'split';
  sale_estimate: number;
  sold_for: number | null;
  sold_at: string | null;
  paid_at: string | null;
  deleted_at: string | null;
  created_at: string;
  updated_at: string;
  synced_at: string;
}

/** hq_work_order_lines - PK (order_id, ord). */
export interface HqWorkOrderLineRow {
  order_id: string;
  user_id: string;
  ord: number;
  material_id: string;
  qty: number;
}

/** hq_work_order_crew - PK (order_id, id). member_user_id = a friend's account; neither owner nor member = a guest by name. */
export interface HqWorkOrderCrewRow {
  order_id: string;
  user_id: string;
  id: string;
  ord: number;
  is_owner: boolean;
  member_user_id: string | null;
  name: string | null;
  role: 'pilot' | 'miner' | 'turret' | 'scout' | 'hauler' | 'refiner' | 'salvager';
  shares: number;
  payout: number;
  paid: boolean;
}

/** hq_work_order_expenses - PK (order_id, ord). claimant_id = hq_work_order_crew.id (soft reference). */
export interface HqWorkOrderExpenseRow {
  order_id: string;
  user_id: string;
  ord: number;
  label: string;
  amount: number;
  claimant_id: string | null;
}

/** Row of the RPC list_work_order_shares() (owner view of the RPC-only table hq_work_order_shares). */
export interface HqWorkOrderShareRow {
  order_id: string;
  friend_id: string;
  shared_at: string;
  received_at: string | null;
}

/** Row of the RPC list_shared_work_orders(): an order shared with the caller and the caller's own share. */
export interface HqSharedWorkOrderRow {
  order_id: string;
  kind: HqWorkOrderRow['kind'];
  name: string;
  status: HqWorkOrderRow['status'];
  refinery_id: string | null;
  method_id: string | null;
  refine_started_at: string | null;
  refine_minutes: number;
  share_mode: HqWorkOrderRow['share_mode'];
  shortfall_rule: HqWorkOrderRow['shortfall_rule'];
  sale_estimate: number;
  sold_for: number | null;
  refine_fee: number;
  expenses_total: number;
  crew_count: number;
  lines: { material_id: string; qty: number }[];
  created_at: string;
  updated_at: string;
  owner_id: string;
  owner_name: string | null;
  owner_handle: string | null;
  shared_at: string;
  my_role: HqWorkOrderCrewRow['role'];
  my_shares: number;
  my_payout: number;
  my_paid: boolean;
  my_received_at: string | null;
}
