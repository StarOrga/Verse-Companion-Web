import { Injectable, computed, signal } from '@angular/core';
import { logWarn } from '../../core/log';
import { WorkOrder } from './mining-proto.types';

/**
 * PROTOTYPE data layer (concept/mining-crew-ops) — localStorage only, no
 * Supabase, no sync, no sharing. A friend added to the crew is a name copy;
 * nobody else sees the order. Production replaces this with owner-private
 * `hq_work_orders` (+ lines, expenses) on the hq_einsaetze sync pattern and,
 * for shared crews, RPC-only session tables (see the concept doc).
 */
const STORAGE_KEY = 'sc.proto.miningOrders';

@Injectable({ providedIn: 'root' })
export class MiningProtoStore {
  private readonly state = signal<readonly WorkOrder[]>(this.read());

  readonly orders = computed(() => [...this.state()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));

  byId(id: string): WorkOrder | undefined {
    return this.state().find((o) => o.id === id);
  }

  create(order: Omit<WorkOrder, 'id' | 'createdAt'>): string {
    const id = newId();
    this.write([...this.state(), { ...order, id, createdAt: new Date().toISOString() }]);
    return id;
  }

  update(id: string, patch: Partial<WorkOrder>): void {
    this.write(this.state().map((o) => (o.id === id ? { ...o, ...patch } : o)));
  }

  remove(id: string): WorkOrder | undefined {
    const gone = this.byId(id);
    this.write(this.state().filter((o) => o.id !== id));
    return gone;
  }

  restore(order: WorkOrder): void {
    if (!this.byId(order.id)) this.write([...this.state(), order]);
  }

  /** Drops the reader's orders and puts the three demo orders back. */
  resetDemo(): void {
    this.write(demoOrders(Date.now()));
  }

  private write(next: readonly WorkOrder[]): void {
    this.state.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (err) {
      logWarn('mining-proto', 'could not persist orders', err);
    }
  }

  private read(): readonly WorkOrder[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw) as WorkOrder[];
    } catch (err) {
      logWarn('mining-proto', 'stored orders unreadable, using demo', err);
    }
    // Persist the seed so the demo timer keeps its start time across reloads.
    const demo = demoOrders(Date.now());
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(demo));
    } catch (err) {
      logWarn('mining-proto', 'could not persist demo orders', err);
    }
    return demo;
  }
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Three orders in three states so a first visit shows the whole flow. Guests only (no real friend ids). */
export function demoOrders(now: number): WorkOrder[] {
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  return [
    {
      id: 'demo-ship',
      kind: 'ship',
      name: 'Quantanium · Aberdeen',
      createdAt: iso(70),
      crew: [
        { id: 'c-owner', name: '', userId: null, isOwner: true, role: 'pilot', shares: 1, paid: false },
        { id: 'c-nova', name: 'Nova_Kestrel', userId: null, isOwner: false, role: 'turret', shares: 1, paid: false },
        { id: 'c-brasko', name: 'Brasko', userId: null, isOwner: false, role: 'scout', shares: 1, paid: false },
      ],
      lines: [
        { materialId: 'quantanium', scu: 18 },
        { materialId: 'taranite', scu: 9 },
        { materialId: 'gold', scu: 5 },
        { materialId: 'inert', scu: 14 },
      ],
      refineryId: 'hur-l2',
      methodId: 'dinyx',
      refineStartedAt: iso(62),
      refineMinutes: 138,
      expenses: [{ id: 'e-fuel', label: 'QT fuel', amount: 4200, claimantId: 'c-nova' }],
      shareMode: 'role',
      soldFor: null,
      status: 'refining',
    },
    {
      id: 'demo-salvage',
      kind: 'salvage',
      name: 'Vulture · Yela',
      createdAt: iso(60 * 26),
      crew: [
        { id: 's-owner', name: '', userId: null, isOwner: true, role: 'salvager', shares: 1, paid: false },
        { id: 's-ivy', name: 'Ivy Okonkwo', userId: null, isOwner: false, role: 'hauler', shares: 1, paid: false },
      ],
      lines: [
        { materialId: 'rmc', scu: 24 },
        { materialId: 'cmat', scu: 8 },
      ],
      refineryId: null,
      methodId: null,
      refineStartedAt: null,
      refineMinutes: 0,
      expenses: [{ id: 'e-repair', label: 'Hull repair', amount: 6800, claimantId: 's-owner' }],
      shareMode: 'equal',
      soldFor: 231500,
      status: 'sold',
    },
    {
      id: 'demo-roc',
      kind: 'roc',
      name: 'Hadanite · Daymar',
      createdAt: iso(60 * 72),
      crew: [
        { id: 'r-owner', name: '', userId: null, isOwner: true, role: 'miner', shares: 2, paid: true },
        { id: 'r-kai', name: 'Kai Varga', userId: null, isOwner: false, role: 'miner', shares: 1, paid: true },
      ],
      lines: [
        { materialId: 'hadanite', scu: 340 },
        { materialId: 'aphorite', scu: 520 },
      ],
      refineryId: null,
      methodId: null,
      refineStartedAt: null,
      refineMinutes: 0,
      expenses: [],
      shareMode: 'custom',
      soldFor: 171300,
      status: 'paid',
    },
  ];
}
