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
  /** Another tab or device saved a newer version: nothing was overwritten, the list was reloaded. */
  stale: 'errors.workOrder.stale',
  /** Sharing: the account is not a friend (or not reachable). */
  notAFriend: 'errors.workOrder.notAFriend',
  /** Sharing: the friend is not in the crew of the order. */
  notInCrew: 'errors.workOrder.notInCrew',
  /** "Received" before the order was sold. */
  notSold: 'errors.workOrder.notSold',
  /** The order does not exist (anymore) or is not shared with the reader. */
  notFound: 'errors.notFound',
  /** The order the form was editing is gone (deleted elsewhere): the form left for the list, nothing was saved. */
  gone: 'errors.workOrder.gone',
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

/** `p_order` of `hq_save_work_order`: the row plus the version the edit is based on (null = a new order). */
type SaveOrderJson = Partial<HqWorkOrderRow> & { base_updated_at: string | null };

interface RpcResult {
  data: unknown;
  error: unknown;
}

type PatchOf = WorkOrderPatch | ((current: WorkOrder) => WorkOrderPatch);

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
 *
 * An edit is a compare-and-swap: it carries the `updatedAt` this tab loaded, and the server writes it only
 * while that is still the stored version. A tab or device that is behind therefore overwrites nothing: its
 * save resolves to false with `saveError` = `errors.workOrder.stale` and the list is reloaded first (an order
 * that is gone after the reload, deleted elsewhere or not the user's, reads `errors.notFound`). A reload that
 * answers after a newer write of this tab keeps that write (`written`), so it never puts an older version back.
 * Writes of one order run one after the other, each on the result of the one before. A write that
 * resolves after the user changed (sign-out, another account) is dropped: it touches no signal.
 */
@Injectable({ providedIn: 'root' })
export class WorkOrdersService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);

  private readonly rows = signal<readonly WorkOrder[]>([]);
  private uid: string | null = null;
  private loadSeq = 0;
  /** Counts the writes that changed `rows` / `shares`; `written` holds the count of the last one per order id. */
  private writeSeq = 0;
  private readonly written = new Map<string, number>();
  /** Tail of the running write per order id: the next write of that order waits for it. */
  private readonly queues = new Map<string, Promise<unknown>>();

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
        this.written.clear();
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
      status: statusFlow({ kind, methodId: null })[0],
      einsatzId: null,
      crew: [{ id: newClientId(), name: '', userId: null, isOwner: true, role: kind === 'salvage' ? 'salvager' : kind === 'ship' ? 'pilot' : 'miner', shares: 1, paid: false, payout: 0 }],
      lines: [],
      expenses: [],
      refineryId: null,
      methodId: null,
      refineStartedAt: null,
      refineMinutes: 0,
      refineFee: 0,
      refineFeeTyped: false,
      refineMinutesTyped: false,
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
    const since = this.writeSeq;
    // A refresh keeps the rows on screen: only a first load (or one after an error) shows the loading state.
    if (this.state() !== 'ready') this.state.set('loading');
    this.error.set(null);
    try {
      const [orders, shares] = await Promise.all([
        this.sb.client.from('hq_work_orders').select(SELECT).is('deleted_at', null).order('created_at', { ascending: false }),
        this.sb.client.rpc('list_work_order_shares'),
      ]);
      if (orders.error) throw orders.error;
      if (shares.error) throw shares.error;
      if (this.uid !== uid || seq !== this.loadSeq) return;
      let rows: readonly WorkOrder[] = ((orders.data ?? []) as unknown as OrderRowWithParts[]).map(fromRow);
      let shared = groupShares((shares.data ?? []) as HqWorkOrderShareRow[]);
      // A write that finished while this load was running is newer than what the load read (it may have been
      // answered before the save): keep the written order, a created one and a deletion as they are here.
      const newer = [...this.written].filter(([, at]) => at > since).map(([id]) => id);
      if (newer.length) {
        const kept = this.rows().filter((o) => newer.includes(o.id));
        rows = [...rows.filter((o) => !newer.includes(o.id)), ...kept];
        const merged = new Map(shared);
        for (const id of newer) {
          const local = this.shares().get(id);
          if (local) merged.set(id, local);
          else merged.delete(id);
        }
        shared = merged;
      }
      this.rows.set(rows);
      this.shares.set(shared);
      this.state.set('ready');
    } catch (err) {
      if (this.uid !== uid || seq !== this.loadSeq) return;
      this.error.set(toErrorKey('hq', 'loadWorkOrders', err));
      this.state.set('error');
    }
  }

  /**
   * Save a new order. Resolves to it, or to null with `saveError` set. An Einsatz the server does not know
   * (yet) does not fail the order: it is saved without the link and comes back with `einsatzId: null`.
   */
  async create(draft: WorkOrderDraft): Promise<WorkOrder | null> {
    const uid = this.uid;
    const now = new Date().toISOString();
    const order = withPayouts(clean({ ...draft, id: newClientId(), soldAt: draft.soldFor === null ? null : now, paidAt: null, createdAt: now, updatedAt: now }));
    const saved = await this.write('createWorkOrder', order, null, null);
    if (!saved || this.uid !== uid) return null;
    this.rows.update((rows) => [...rows.filter((o) => o.id !== saved.id), saved]);
    this.touch(saved.id);
    const guests = saved.crew.filter((m) => !m.isOwner && !m.userId).length;
    this.analytics.track('hq:work_order_create', { kind: saved.kind, crew: saved.crew.length, guests, split: saved.shareMode, linked: saved.einsatzId !== null });
    return saved;
  }

  /**
   * Change an order (any field, including crew, lines and expenses as whole lists).
   *
   * `basedOn` = the `updatedAt` of the version the caller's values were read from (the form passes the one it
   * was filled from). When the list holds another version by now, nothing is sent: the save resolves to false
   * with `saveError` = `errors.workOrder.stale`, exactly like a save the server refuses as stale.
   */
  update(id: string, patch: WorkOrderPatch, basedOn?: string): Promise<boolean> {
    return this.apply('updateWorkOrder', id, patch, 'edit', basedOn);
  }

  /** Record the real sale: `soldFor` in whole aUEC, status `sold`. The payouts follow the sale from now on. */
  markSold(id: string, soldFor: number): Promise<boolean> {
    if (!Number.isFinite(soldFor) || soldFor < 0) {
      this.saveError.set(WORK_ORDER_ERRORS.invalid);
      return Promise.resolve(false);
    }
    return this.apply('sellWorkOrder', id, { soldFor: whole(soldFor), status: 'sold', soldAt: new Date().toISOString(), paidAt: null }, 'sold');
  }

  /**
   * Tick (or untick) "paid out" for one crew member. Once everyone is ticked a sold order becomes `paid`;
   * unticking one moves a paid order back to `sold`.
   */
  setPaid(id: string, memberId: string, paid: boolean): Promise<boolean> {
    let change: 'edit' | 'paid' = 'edit';
    return this.apply('payWorkOrder', id, (current) => {
      const crew = current.crew.map((m) => (m.id === memberId ? { ...m, paid } : m));
      const all = crew.length > 0 && crew.every((m) => m.paid);
      if (all && current.status === 'sold') {
        change = 'paid';
        return { crew, status: 'paid', paidAt: new Date().toISOString() };
      }
      if (!all && current.status === 'paid') return { crew, status: 'sold', paidAt: null };
      return { crew };
    }, () => change);
  }

  /** Delete an order for good (its lines, crew, expenses and shares go with it). The page asks first. */
  remove(id: string): Promise<boolean> {
    return this.enqueue(id, async () => {
      const uid = this.uid;
      const current = this.byId(id);
      if (!current) return this.missing();
      const now = stamp(current.updatedAt);
      const saved = await this.write('removeWorkOrder', { ...current, updatedAt: now }, current.updatedAt, now);
      if (!saved || this.uid !== uid) return false;
      this.rows.update((rows) => rows.filter((o) => o.id !== id));
      this.shares.update((m) => without(m, id));
      this.touch(id);
      this.analytics.track('hq:work_order_update', { change: 'remove' });
      return true;
    });
  }

  /**
   * Share an order with exactly these friends (user ids of crew members with an account); an empty list
   * stops sharing. The server refuses anybody who is not a friend of the owner or not in the crew.
   */
  share(id: string, friendIds: readonly string[]): Promise<boolean> {
    return this.enqueue(id, async () => {
      const uid = this.uid;
      if (!this.byId(id)) return this.missing();
      const res = await this.sb.client.rpc('share_work_order', { p_order: id, p_friend_ids: [...new Set(friendIds)] });
      if (this.uid !== uid) return false;
      if (res.error) {
        this.saveError.set(workOrderErrorKey('shareWorkOrder', res.error));
        return false;
      }
      const ids = (res.data ?? []) as string[];
      const before = this.shares().get(id) ?? [];
      const now = new Date().toISOString();
      const next = ids.map((friendId) => before.find((s) => s.friendId === friendId) ?? { friendId, sharedAt: now, receivedAt: null });
      this.shares.update((m) => (next.length ? new Map(m).set(id, next) : without(m, id)));
      this.touch(id);
      this.saveError.set(null);
      this.analytics.track('hq:work_order_share', { friends: next.length });
      return true;
    });
  }

  /** Marks an order as written just now, so a load that started earlier does not put its older version back. */
  private touch(id: string): void {
    this.written.set(id, ++this.writeSeq);
  }

  private missing(): Promise<boolean> {
    this.saveError.set(WORK_ORDER_ERRORS.notFound);
    return Promise.resolve(false);
  }

  /** Runs `job` after every earlier write of the same order has settled (jobs never reject). */
  private enqueue(id: string, job: () => Promise<boolean>): Promise<boolean> {
    const uid = this.uid;
    // A write that was still waiting when the user changed never starts.
    const start = (): Promise<boolean> => (this.uid === uid ? job() : Promise.resolve(false));
    const run = (this.queues.get(id) ?? Promise.resolve()).then(start, start);
    const tail = run.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(id, tail);
    void tail.then(() => {
      if (this.queues.get(id) === tail) this.queues.delete(id);
    });
    return run;
  }

  private apply(op: string, id: string, patch: PatchOf, change: 'edit' | 'sold' | 'paid' | (() => 'edit' | 'sold' | 'paid'), basedOn?: string): Promise<boolean> {
    return this.enqueue(id, async () => {
      const uid = this.uid;
      // Read inside the queue: the base of this write is the result of the write before it.
      const current = this.byId(id);
      if (!current) return this.missing();
      if (basedOn !== undefined && current.updatedAt !== basedOn) {
        // The caller's values come from an older version than the list holds (a reload, a write of this tab):
        // sending them on the new base would pass the server's check and overwrite what was added since.
        this.saveError.set(WORK_ORDER_ERRORS.stale);
        return false;
      }
      const fields = typeof patch === 'function' ? patch(current) : patch;
      const next = withPayouts(clean(reuseCrewIds(current, { ...current, ...fields, id: current.id, createdAt: current.createdAt, updatedAt: stamp(current.updatedAt) })));
      const saved = await this.write(op, next, current.updatedAt, null);
      if (!saved || this.uid !== uid) return false;
      this.rows.update((rows) => rows.map((o) => (o.id === id ? saved : o)));
      this.shares.update((m) => mirrorShares(m, current, saved));
      this.touch(id);
      this.analytics.track('hq:work_order_update', { change: typeof change === 'function' ? change() : change });
      return true;
    });
  }

  private send(order: WorkOrder, base: string | null, deletedAt: string | null): PromiseLike<RpcResult> {
    return this.sb.client.rpc('hq_save_work_order', {
      p_order: toRow(order, base, deletedAt),
      p_lines: deletedAt ? [] : order.lines.map((l) => ({ material_id: l.materialId, qty: l.qty })),
      p_crew: deletedAt ? [] : order.crew.map(crewToJson),
      p_expenses: deletedAt ? [] : order.expenses.map((e) => ({ label: e.label, amount: e.amount, claimant_id: e.claimantId })),
    });
  }

  /**
   * One atomic save. `base` = the `updatedAt` the edit is based on (null for a new order). Resolves to the
   * order as stored (the server's `updatedAt`; `einsatzId` null when the link was refused), or to null with
   * `saveError` set on a refused, stale or failed write. Null WITHOUT touching any signal when the user
   * changed while the request was running.
   */
  private async write(op: string, order: WorkOrder, base: string | null, deletedAt: string | null): Promise<WorkOrder | null> {
    const uid = this.uid;
    const problem = deletedAt ? null : validate(order);
    if (problem) {
      this.saveError.set(problem);
      return null;
    }
    try {
      let sent = order;
      let res = await this.send(sent, base, deletedAt);
      if (this.uid !== uid) return null;
      if (res.error && sent.einsatzId !== null && isEinsatzRefusal(res.error)) {
        // Einsaetze are local-first: the server may not know this one yet (or not any more). The order is
        // worth more than the link, so save it once more without it; the page sees the empty field.
        logWarn('hq', `${op}: Einsatz link refused, saved without it`, { error: res.error });
        sent = { ...sent, einsatzId: null };
        res = await this.send(sent, base, deletedAt);
        if (this.uid !== uid) return null;
      }
      const forbidden = !!res.error && codeOf(res.error) === '42501';
      if (res.error && !(forbidden && base !== null)) throw res.error;
      if (forbidden || res.data == null || res.data === false) {
        // Nothing was written: the stored version is not the one this edit is based on (another tab or
        // device), or the order is gone or not this user's (Postgres 17 answers NULL, 19 raises 42501).
        // Show what the server has; an order that is not in it any more reads "not found".
        await this.load();
        if (this.uid !== uid) return null;
        const gone = this.state() === 'ready' && !this.byId(order.id);
        this.saveError.set(gone ? WORK_ORDER_ERRORS.notFound : forbidden ? workOrderErrorKey(op, res.error) : WORK_ORDER_ERRORS.stale);
        return null;
      }
      this.saveError.set(null);
      // The server's updated_at is the base of the next save (its clock clamp may have replaced ours).
      return { ...sent, updatedAt: typeof res.data === 'string' ? res.data : sent.updatedAt };
    } catch (err) {
      if (this.uid !== uid) return null;
      this.saveError.set(workOrderErrorKey(op, err));
      return null;
    }
  }
}

const codeOf = (err: unknown): string => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
};

/** The server refused `einsatz_id` (trigger hq_work_orders_c_einsatz, or the FK for an id nobody has). */
function isEinsatzRefusal(err: unknown): boolean {
  const code = codeOf(err);
  const text = String((err as { message?: unknown } | null)?.message ?? '');
  return (code === '23514' || code === '23503') && /einsatz/i.test(text);
}

/**
 * The editor mints a new row id for every member it adds, so "remove a friend, add them again" would give
 * the same account a new crew row. Keep the stored row id for an account the order already knows (and move
 * the expenses that point at the new id), unless another member of the new crew holds that id.
 */
export function reuseCrewIds(current: WorkOrder, next: WorkOrder): WorkOrder {
  const taken = new Set(next.crew.map((m) => m.id));
  const renamed = new Map<string, string>();
  for (const m of next.crew) {
    if (m.isOwner || !m.userId) continue;
    const stored = current.crew.find((c) => !c.isOwner && c.userId === m.userId);
    if (!stored || stored.id === m.id || taken.has(stored.id)) continue;
    renamed.set(m.id, stored.id);
    taken.add(stored.id);
  }
  if (!renamed.size) return next;
  return {
    ...next,
    crew: next.crew.map((m) => (renamed.has(m.id) ? { ...m, id: renamed.get(m.id)! } : m)),
    expenses: next.expenses.map((e) => (e.claimantId && renamed.has(e.claimantId) ? { ...e, claimantId: renamed.get(e.claimantId)! } : e)),
  };
}

/**
 * What the server did to the shares of an order with this save, mirrored locally: a friend who left the
 * crew lost the share; "received" is cleared for a friend whose payout changed and for everybody when the
 * order left sold / paid.
 */
function mirrorShares(map: ReadonlyMap<string, readonly WorkOrderShare[]>, before: WorkOrder, after: WorkOrder): ReadonlyMap<string, readonly WorkOrderShare[]> {
  const list = map.get(after.id);
  if (!list) return map;
  const payoutOf = (o: WorkOrder) => new Map(o.crew.filter((m) => !!m.userId).map((m) => [m.userId as string, m.payout] as const));
  const was = payoutOf(before);
  const now = payoutOf(after);
  const settled = (o: WorkOrder) => o.status === 'sold' || o.status === 'paid';
  const unsold = settled(before) && !settled(after);
  const kept = list
    .filter((s) => now.has(s.friendId))
    .map((s) => (s.receivedAt && (unsold || was.get(s.friendId) !== now.get(s.friendId)) ? { ...s, receivedAt: null } : s));
  return kept.length ? new Map(map).set(after.id, kept) : without(map, after.id);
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

/** Trims text, cuts amounts to whole aUEC and drops what an order without a refinery step cannot have. */
function clean(order: WorkOrder): WorkOrder {
  const refinery = usesRefinery(order);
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
    refineFeeTyped: refinery && order.refineFeeTyped === true,
    refineMinutesTyped: refinery && order.refineMinutesTyped === true,
    saleEstimate: whole(order.saleEstimate),
    soldFor: order.soldFor === null || !Number.isFinite(order.soldFor) ? null : whole(order.soldFor),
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
  if (!statusFlow(order).includes(order.status)) return invalid;
  if (order.crew.filter((m) => m.isOwner).length !== 1) return invalid;
  // Two rows with one id would be one row on the server (and one payout counted twice in the table).
  if (new Set(order.crew.map((m) => m.id)).size !== order.crew.length) return invalid;
  // A sold or paid-out order names its sale (database check hq_work_orders_sold).
  if ((order.status === 'sold' || order.status === 'paid') && (order.soldFor === null || !Number.isFinite(order.soldFor))) return invalid;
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

function toRow(o: WorkOrder, base: string | null, deletedAt: string | null): SaveOrderJson {
  return {
    id: o.id,
    // Sent exactly as loaded (microseconds and all): the server compares it with the stored updated_at.
    base_updated_at: base,
    einsatz_id: o.einsatzId,
    kind: o.kind,
    name: o.name,
    status: o.status,
    refinery_id: o.refineryId,
    method_id: o.methodId,
    refine_started_at: o.refineStartedAt,
    refine_minutes: o.refineMinutes,
    refine_fee: o.refineFee,
    refine_fee_typed: o.refineFeeTyped,
    refine_minutes_typed: o.refineMinutesTyped,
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
    refineFeeTyped: r.refine_fee_typed === true,
    refineMinutesTyped: r.refine_minutes_typed === true,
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
