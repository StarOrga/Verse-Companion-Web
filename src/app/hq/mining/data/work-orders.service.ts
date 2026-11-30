import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../../../auth/auth.service';
import { AnalyticsService } from '../../../core/analytics.service';
import { toErrorKey } from '../../../core/describe-error';
import { logWarn } from '../../../core/log';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import type {
  HqWorkOrderCrewRow,
  HqWorkOrderExpenseRow,
  HqWorkOrderLineRow,
  HqWorkOrderRow,
  HqWorkOrderShareRow,
} from '../../data/hq-db.types';
import { newClientId } from '../../data/hq-supplies-sync';
import { payoutTable, statusFlow, whole } from './work-order-payout';
import { usesRefinery } from './work-order-reference';
import {
  LoadState,
  MAX_AUEC,
  WorkOrder,
  WorkOrderCrewMember,
  WorkOrderDraft,
  WorkOrderKind,
  WorkOrderPatch,
  WorkOrderShare,
} from './work-order.types';

/** Limits the database enforces (migration 20261130110000); the service checks them before it writes. */
export const WORK_ORDER_NAME_MAX = 80;
export const WORK_ORDER_LINES_MAX = 30;
export const WORK_ORDER_CREW_MAX = 20;
export const WORK_ORDER_EXPENSES_MAX = 30;
export const WORK_ORDER_MEMBER_NAME_MAX = 60;
export const WORK_ORDER_LABEL_MAX = 80;

/** The i18n keys this folder's services return next to the generic `errors.<kind>` of `toErrorKey`. */
export const WORK_ORDER_ERRORS = {
  /** A field is missing or out of range (name, crew, amounts). */
  invalid: 'errors.workOrder.invalid',
  /** A sum left the range the app calculates exactly. */
  tooLarge: 'errors.workOrder.tooLarge',
  /** The order or one of its lists hit its limit (200 orders, 30 lines, 20 crew, 30 expenses). */
  limit: 'errors.workOrder.limit',
  /** Another device saved a newer version; the list was reloaded. */
  stale: 'errors.workOrder.stale',
  /** Sharing: the account is not a friend (or not reachable). */
  notAFriend: 'errors.workOrder.notAFriend',
  /** Sharing: the friend is not in the crew of the order. */
  notInCrew: 'errors.workOrder.notInCrew',
  /** "Received" before the order was sold. */
  notSold: 'errors.workOrder.notSold',
  /** The order does not exist (anymore) or is not shared with the reader. */
  notFound: 'errors.notFound',
} as const;

/** Maps a failed write / RPC to an i18n key: the server's one-word codes first, then the generic translator. */
export function workOrderErrorKey(op: string, err: unknown): string {
  const o = (err ?? {}) as { message?: unknown; code?: unknown };
  const text = typeof o.message === 'string' ? o.message : '';
  const code = typeof o.code === 'string' ? o.code : '';
  const known =
    text === 'not_a_friend' ? WORK_ORDER_ERRORS.notAFriend
    : text === 'not_in_crew' ? WORK_ORDER_ERRORS.notInCrew
    : text === 'not_sold' ? WORK_ORDER_ERRORS.notSold
    : text === 'order_not_found' ? WORK_ORDER_ERRORS.notFound
    : code === '23514' && /row limit reached|at most \d+ rows/.test(text) ? WORK_ORDER_ERRORS.limit
    : code === '23514' || code === '22023' || code === '23505' ? WORK_ORDER_ERRORS.invalid
    : null;
  if (!known) return toErrorKey('hq', op, err);
  logWarn('hq', `${op} failed`, { error: err });
  return known;
}

const SELECT = '*, lines:hq_work_order_lines(*), crew:hq_work_order_crew(*), expenses:hq_work_order_expenses(*)';

type OrderRowWithParts = HqWorkOrderRow & {
  lines: HqWorkOrderLineRow[] | null;
  crew: HqWorkOrderCrewRow[] | null;
  expenses: HqWorkOrderExpenseRow[] | null;
};

/**
 * The signed-in user's crew work orders (`hq_work_orders` with lines, crew and expenses; owner-only RLS).
 *
 * Online and server-first: nothing is kept in browser storage. `orders` fills after sign-in; a failed load
 * sets `state` to `'error'` and `error` to an i18n key, and `load()` is the retry. Every write is one atomic
 * RPC (`hq_save_work_order`); it resolves to the saved order / true on success, and to null / false with
 * `saveError` set to an i18n key otherwise. The payout of every crew member is recalculated and stored
 * with each save, so a friend the order is shared with reads the same number.
 */
@Injectable({ providedIn: 'root' })
export class WorkOrdersService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);

  private readonly rows = signal<readonly WorkOrder[]>([]);
  private uid: string | null = null;
  private loadSeq = 0;

  /** The user's orders, newest first. */
  readonly orders = computed(() => [...this.rows()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  readonly state = signal<LoadState>('idle');
  /** i18n key of the failed load, else null. */
  readonly error = signal<string | null>(null);
  /** i18n key of the last failed write (create, update, remove, share), cleared by the next successful one. */
  readonly saveError = signal<string | null>(null);
  /** Friends each order is shared with, by order id (orders without a share are absent). */
  readonly shares = signal<ReadonlyMap<string, readonly WorkOrderShare[]>>(new Map());

  constructor() {
    effect(() => {
      const id = this.auth.user()?.id ?? null;
      untracked(() => {
        if (id === this.uid) return;
        this.uid = id;
        this.rows.set([]);
        this.shares.set(new Map());
        this.error.set(null);
        this.saveError.set(null);
        this.state.set('idle');
        if (id) void this.load();
      });
    });
  }

  byId(id: string): WorkOrder | undefined {
    return this.rows().find((o) => o.id === id);
  }

  /** Orders linked to one Einsatz (the Einsatz shows their yield). */
  ofEinsatz(einsatzId: string): readonly WorkOrder[] {
    return this.orders().filter((o) => o.einsatzId === einsatzId);
  }

  /**
   * Start values of a new order: the owner as the only crew member, equal split, shortfall rule
   * `reimburse`, no Einsatz. The page fills the rest (and prefills fee / run time with `estimateRefinery()`).
   */
  draft(kind: WorkOrderKind = 'ship'): WorkOrderDraft {
    return {
      kind,
      name: '',
      status: statusFlow(kind)[0],
      einsatzId: null,
      crew: [{ id: newClientId(), name: '', userId: null, isOwner: true, role: kind === 'salvage' ? 'salvager' : usesRefinery(kind) ? 'pilot' : 'miner', shares: 1, paid: false, payout: 0 }],
      lines: [],
      expenses: [],
      refineryId: null,
      methodId: null,
      refineStartedAt: null,
      refineMinutes: 0,
      refineFee: 0,
      shareMode: 'equal',
      shortfallRule: 'reimburse',
      saleEstimate: 0,
      soldFor: null,
    };
  }

  /** (Re)load the orders and their shares. Never throws; a failure is `state() === 'error'` + `error()`. */
  async load(): Promise<void> {
    const uid = this.uid;
    if (!uid) return;
    const seq = ++this.loadSeq;
    this.state.set('loading');
    this.error.set(null);
    try {
      const [orders, shares] = await Promise.all([
        this.sb.client.from('hq_work_orders').select(SELECT).is('deleted_at', null).order('created_at', { ascending: false }),
        this.sb.client.rpc('list_work_order_shares'),
      ]);
      if (orders.error) throw orders.error;
      if (shares.error) throw shares.error;
      if (this.uid !== uid || seq !== this.loadSeq) return;
      this.rows.set(((orders.data ?? []) as unknown as OrderRowWithParts[]).map(fromRow));
      this.shares.set(groupShares((shares.data ?? []) as HqWorkOrderShareRow[]));
      this.state.set('ready');
    } catch (err) {
      if (this.uid !== uid || seq !== this.loadSeq) return;
      this.error.set(toErrorKey('hq', 'loadWorkOrders', err));
      this.state.set('error');
    }
  }

  /** Save a new order. Resolves to it, or to null with `saveError` set. */
  async create(draft: WorkOrderDraft): Promise<WorkOrder | null> {
    const now = new Date().toISOString();
    const order = withPayouts(clean({ ...draft, id: newClientId(), soldAt: draft.soldFor === null ? null : now, paidAt: null, createdAt: now, updatedAt: now }));
    if (!(await this.write('createWorkOrder', order, null))) return null;
    this.rows.update((rows) => [...rows.filter((o) => o.id !== order.id), order]);
    const guests = order.crew.filter((m) => !m.isOwner && !m.userId).length;
    this.analytics.track('hq:work_order_create', { kind: order.kind, crew: order.crew.length, guests, split: order.shareMode, linked: order.einsatzId !== null });
    return order;
  }

  /** Change an order (any field, including crew, lines and expenses as whole lists). */
  update(id: string, patch: WorkOrderPatch): Promise<boolean> {
    return this.apply('updateWorkOrder', id, patch, 'edit');
  }

  /** Record the real sale: `soldFor` in whole aUEC, status `sold`. The payouts follow the sale from now on. */
  markSold(id: string, soldFor: number): Promise<boolean> {
    return this.apply('sellWorkOrder', id, { soldFor: whole(soldFor), status: 'sold', soldAt: new Date().toISOString(), paidAt: null }, 'sold');
  }

  /**
   * Tick (or untick) "paid out" for one crew member. Once everyone is ticked a sold order becomes `paid`;
   * unticking one moves a paid order back to `sold`.
   */
  setPaid(id: string, memberId: string, paid: boolean): Promise<boolean> {
    const current = this.byId(id);
    if (!current) return this.missing();
    const crew = current.crew.map((m) => (m.id === memberId ? { ...m, paid } : m));
    const all = crew.length > 0 && crew.every((m) => m.paid);
    if (all && current.status === 'sold') {
      return this.apply('payWorkOrder', id, { crew, status: 'paid', paidAt: new Date().toISOString() }, 'paid');
    }
    if (!all && current.status === 'paid') return this.apply('payWorkOrder', id, { crew, status: 'sold', paidAt: null }, 'edit');
    return this.apply('payWorkOrder', id, { crew }, 'edit');
  }

  /** Delete an order for good (its lines, crew, expenses and shares go with it). The page asks first. */
  async remove(id: string): Promise<boolean> {
    const current = this.byId(id);
    if (!current) return this.missing();
    const now = stamp(current.updatedAt);
    if (!(await this.write('removeWorkOrder', { ...current, updatedAt: now }, now))) return false;
    this.rows.update((rows) => rows.filter((o) => o.id !== id));
    this.shares.update((m) => without(m, id));
    this.analytics.track('hq:work_order_update', { change: 'remove' });
    return true;
  }

  /**
   * Share an order with exactly these friends (user ids of crew members with an account); an empty list
   * stops sharing. The server refuses anybody who is not a friend of the owner or not in the crew.
   */
  async share(id: string, friendIds: readonly string[]): Promise<boolean> {
    if (!this.byId(id)) return this.missing();
    const res = await this.sb.client.rpc('share_work_order', { p_order: id, p_friend_ids: [...new Set(friendIds)] });
    if (res.error) {
      this.saveError.set(workOrderErrorKey('shareWorkOrder', res.error));
      return false;
    }
    const ids = (res.data ?? []) as string[];
    const before = this.shares().get(id) ?? [];
    const now = new Date().toISOString();
    const next = ids.map((friendId) => before.find((s) => s.friendId === friendId) ?? { friendId, sharedAt: now, receivedAt: null });
    this.shares.update((m) => (next.length ? new Map(m).set(id, next) : without(m, id)));
    this.saveError.set(null);
    this.analytics.track('hq:work_order_share', { friends: next.length });
    return true;
  }

  private missing(): Promise<boolean> {
    this.saveError.set(WORK_ORDER_ERRORS.notFound);
    return Promise.resolve(false);
  }

  private async apply(op: string, id: string, patch: WorkOrderPatch, change: 'edit' | 'sold' | 'paid'): Promise<boolean> {
    const current = this.byId(id);
    if (!current) return this.missing();
    const next = withPayouts(clean({ ...current, ...patch, id: current.id, createdAt: current.createdAt, updatedAt: stamp(current.updatedAt) }));
    if (!(await this.write(op, next, null))) return false;
    this.rows.update((rows) => rows.map((o) => (o.id === id ? next : o)));
    // A member who left the crew lost the share on the server (trigger); mirror it.
    const members = new Set(next.crew.map((m) => m.userId).filter((u): u is string => !!u));
    const kept = (this.shares().get(id) ?? []).filter((s) => members.has(s.friendId));
    this.shares.update((m) => (kept.length ? new Map(m).set(id, kept) : without(m, id)));
    this.analytics.track('hq:work_order_update', { change });
    return true;
  }

  /** One atomic save. False (with `saveError`) on a refused, stale or failed write. */
  private async write(op: string, order: WorkOrder, deletedAt: string | null): Promise<boolean> {
    const problem = deletedAt ? null : validate(order);
    if (problem) {
      this.saveError.set(problem);
      return false;
    }
    try {
      const res = await this.sb.client.rpc('hq_save_work_order', {
        p_order: toRow(order, deletedAt),
        p_lines: deletedAt ? [] : order.lines.map((l) => ({ material_id: l.materialId, qty: l.qty })),
        p_crew: deletedAt ? [] : order.crew.map(crewToJson),
        p_expenses: deletedAt ? [] : order.expenses.map((e) => ({ label: e.label, amount: e.amount, claimant_id: e.claimantId })),
      });
      if (res.error) throw res.error;
      if (res.data === false) {
        // Last write wins on the server: a newer version exists. Show it instead of the local one.
        this.saveError.set(WORK_ORDER_ERRORS.stale);
        void this.load();
        return false;
      }
      this.saveError.set(null);
      return true;
    } catch (err) {
      this.saveError.set(workOrderErrorKey(op, err));
      return false;
    }
  }
}

/** A later timestamp than the stored one, also when this device's clock runs behind (LWW needs it to grow). */
function stamp(previous: string): string {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString();
}

function without<V>(map: ReadonlyMap<string, V>, key: string): ReadonlyMap<string, V> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

/** Trims text, cuts amounts to whole aUEC and drops what a kind without a refinery cannot have. */
function clean(order: WorkOrder): WorkOrder {
  const refinery = usesRefinery(order.kind);
  return {
    ...order,
    name: order.name.trim(),
    crew: order.crew.map((m) => ({ ...m, name: m.isOwner ? '' : m.name.trim(), userId: m.isOwner ? null : m.userId, shares: Math.round(Math.max(0, m.shares || 0) * 100) / 100 })),
    lines: order.lines.map((l) => ({ materialId: l.materialId, qty: Math.round(l.qty * 100) / 100 })),
    expenses: order.expenses.map((e) => ({ label: e.label.trim(), amount: whole(e.amount), claimantId: e.claimantId })),
    refineryId: refinery ? order.refineryId : null,
    methodId: refinery ? order.methodId : null,
    refineStartedAt: refinery ? order.refineStartedAt : null,
    refineMinutes: refinery ? Math.max(0, Math.round(order.refineMinutes || 0)) : 0,
    refineFee: refinery ? whole(order.refineFee) : 0,
    saleEstimate: whole(order.saleEstimate),
    soldFor: order.soldFor === null ? null : whole(order.soldFor),
  };
}

/** The payout of every member as the table gives it, stored with the crew row. */
function withPayouts(order: WorkOrder): WorkOrder {
  const table = payoutTable(order);
  const byId = new Map(table.rows.map((r) => [r.member.id, r.total] as const));
  return { ...order, crew: order.crew.map((m) => ({ ...m, payout: table.exact ? (byId.get(m.id) ?? 0) : 0 })) };
}

/** An i18n key when the order cannot be saved, else null. Mirrors the database checks. */
export function validate(order: WorkOrder): string | null {
  const { invalid, limit, tooLarge } = WORK_ORDER_ERRORS;
  if (!order.name || order.name.length > WORK_ORDER_NAME_MAX) return invalid;
  if (!statusFlow(order.kind).includes(order.status)) return invalid;
  if (order.crew.filter((m) => m.isOwner).length !== 1) return invalid;
  if (order.crew.length > WORK_ORDER_CREW_MAX || order.lines.length > WORK_ORDER_LINES_MAX || order.expenses.length > WORK_ORDER_EXPENSES_MAX) return limit;
  const friends = order.crew.map((m) => m.userId).filter((u): u is string => !!u);
  if (new Set(friends).size !== friends.length) return invalid;
  if (order.crew.some((m) => !m.isOwner && (!m.name || m.name.length > WORK_ORDER_MEMBER_NAME_MAX))) return invalid;
  if (order.crew.some((m) => !(m.shares >= 0 && m.shares <= 9999.99))) return invalid;
  if (order.lines.some((l) => !l.materialId || !(l.qty > 0) || l.qty > 99_999_999.99)) return invalid;
  if (order.expenses.some((e) => !e.label || e.label.length > WORK_ORDER_LABEL_MAX)) return invalid;
  if (order.refineMinutes > 100_000) return invalid;
  const table = payoutTable(order);
  if (!table.exact || table.costs > MAX_AUEC) return tooLarge;
  return null;
}

function toRow(o: WorkOrder, deletedAt: string | null): Partial<HqWorkOrderRow> {
  return {
    id: o.id,
    einsatz_id: o.einsatzId,
    kind: o.kind,
    name: o.name,
    status: o.status,
    refinery_id: o.refineryId,
    method_id: o.methodId,
    refine_started_at: o.refineStartedAt,
    refine_minutes: o.refineMinutes,
    refine_fee: o.refineFee,
    share_mode: o.shareMode,
    shortfall_rule: o.shortfallRule,
    sale_estimate: o.saleEstimate,
    sold_for: o.soldFor,
    sold_at: o.soldAt,
    paid_at: o.paidAt,
    deleted_at: deletedAt,
    updated_at: o.updatedAt,
  };
}

function crewToJson(m: WorkOrderCrewMember): Partial<HqWorkOrderCrewRow> {
  return { id: m.id, is_owner: m.isOwner, member_user_id: m.userId, name: m.isOwner ? null : m.name, role: m.role, shares: m.shares, payout: m.payout, paid: m.paid };
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0)) || 0;
const byOrd = <T extends { ord: number }>(rows: readonly T[] | null): T[] => [...(rows ?? [])].sort((a, b) => a.ord - b.ord);

function fromRow(r: OrderRowWithParts): WorkOrder {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    status: r.status,
    einsatzId: r.einsatz_id,
    crew: byOrd(r.crew).map((m) => ({ id: m.id, name: m.name ?? '', userId: m.member_user_id, isOwner: m.is_owner, role: m.role, shares: num(m.shares), paid: m.paid, payout: num(m.payout) })),
    lines: byOrd(r.lines).map((l) => ({ materialId: l.material_id, qty: num(l.qty) })),
    expenses: byOrd(r.expenses).map((e) => ({ label: e.label, amount: num(e.amount), claimantId: e.claimant_id })),
    refineryId: r.refinery_id,
    methodId: r.method_id,
    refineStartedAt: r.refine_started_at,
    refineMinutes: num(r.refine_minutes),
    refineFee: num(r.refine_fee),
    shareMode: r.share_mode,
    shortfallRule: r.shortfall_rule,
    saleEstimate: num(r.sale_estimate),
    soldFor: r.sold_for === null ? null : num(r.sold_for),
    soldAt: r.sold_at,
    paidAt: r.paid_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function groupShares(rows: readonly HqWorkOrderShareRow[]): ReadonlyMap<string, readonly WorkOrderShare[]> {
  const map = new Map<string, WorkOrderShare[]>();
  for (const r of rows) {
    const list = map.get(r.order_id) ?? [];
    list.push({ friendId: r.friend_id, sharedAt: r.shared_at, receivedAt: r.received_at });
    map.set(r.order_id, list);
  }
  return map;
}
