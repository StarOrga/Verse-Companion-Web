import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../../../auth/auth.service';
import { AnalyticsService } from '../../../core/analytics.service';
import { toErrorKey } from '../../../core/describe-error';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import type { HqSharedWorkOrderRow } from '../../data/hq-db.types';
import { LoadState, SharedWorkOrder } from './work-order.types';
import { workOrderErrorKey } from './work-orders.service';

/**
 * Crew work orders that friends shared with the signed-in user (RPC `list_shared_work_orders`): the order
 * and the reader's own share, read-only. The server decides who sees what: only a friend of the owner
 * who is in the crew of that order, and nothing while either account is blocked, suspended or unapproved.
 * An order disappears from the list when the owner stops sharing, removes the reader from the crew,
 * deletes the order or the friendship ends. The one thing the reader may write is "received".
 */
@Injectable({ providedIn: 'root' })
export class SharedWorkOrdersService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);
  private uid: string | null = null;
  private loadSeq = 0;

  /** Orders shared with the reader, newest first. */
  readonly orders = signal<readonly SharedWorkOrder[]>([]);
  readonly state = signal<LoadState>('idle');
  /** i18n key of the failed load, else null. */
  readonly error = signal<string | null>(null);
  /** i18n key of the last failed "received" call, cleared by the next successful one. */
  readonly actionError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.auth.user()?.id ?? null;
      untracked(() => {
        if (id === this.uid) return;
        this.uid = id;
        this.orders.set([]);
        this.error.set(null);
        this.actionError.set(null);
        this.state.set('idle');
        if (id) void this.load();
      });
    });
  }

  byId(id: string): SharedWorkOrder | undefined {
    return this.orders().find((o) => o.id === id);
  }

  /** (Re)load the list. Never throws; a failure is `state() === 'error'` + `error()`. */
  async load(): Promise<void> {
    const uid = this.uid;
    if (!uid) return;
    const seq = ++this.loadSeq;
    if (this.state() !== 'ready') this.state.set('loading');
    this.error.set(null);
    const res = await this.sb.client.rpc('list_shared_work_orders');
    if (this.uid !== uid || seq !== this.loadSeq) return;
    if (res.error) {
      this.error.set(toErrorKey('hq', 'loadSharedWorkOrders', res.error));
      this.state.set('error');
      return;
    }
    this.orders.set(((res.data ?? []) as HqSharedWorkOrderRow[]).map(fromRow));
    this.state.set('ready');
  }

  /** Confirm (or take back) "I received my payout". Only once the order is sold; touches the reader's own share only. */
  async setReceived(id: string, received: boolean): Promise<boolean> {
    const uid = this.uid;
    const res = await this.sb.client.rpc('set_work_order_payout_received', { p_order: id, p_received: received });
    // Signed out (or switched account) while the call ran: the answer belongs to the old list.
    if (this.uid !== uid) return false;
    if (res.error) {
      this.actionError.set(workOrderErrorKey('receiveWorkOrderPayout', res.error));
      return false;
    }
    const at = typeof res.data === 'string' ? res.data : null;
    this.orders.update((list) => list.map((o) => (o.id === id ? { ...o, myReceivedAt: received ? (at ?? new Date().toISOString()) : null } : o)));
    this.actionError.set(null);
    this.analytics.track('hq:work_order_update', { change: received ? 'received' : 'edit' });
    return true;
  }
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0)) || 0;

function fromRow(r: HqSharedWorkOrderRow): SharedWorkOrder {
  return {
    id: r.order_id,
    kind: r.kind,
    name: r.name,
    status: r.status,
    lines: (r.lines ?? []).map((l) => ({ materialId: l.material_id, qty: num(l.qty) })),
    refineryId: r.refinery_id,
    methodId: r.method_id,
    refineStartedAt: r.refine_started_at,
    refineMinutes: num(r.refine_minutes),
    shareMode: r.share_mode,
    shortfallRule: r.shortfall_rule,
    saleEstimate: num(r.sale_estimate),
    soldFor: r.sold_for === null ? null : num(r.sold_for),
    refineFee: num(r.refine_fee),
    expensesTotal: num(r.expenses_total),
    crewCount: num(r.crew_count),
    ownerId: r.owner_id,
    ownerName: r.owner_name,
    ownerHandle: r.owner_handle,
    sharedAt: r.shared_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    myRole: r.my_role,
    myShares: num(r.my_shares),
    myPayout: num(r.my_payout),
    myPaid: r.my_paid,
    myReceivedAt: r.my_received_at,
  };
}
