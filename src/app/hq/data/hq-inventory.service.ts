import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AnalyticsService } from '../../core/analytics.service';
import { AuthService } from '../../auth/auth.service';
import { REUSE_MS, WRITE_WAIT_MS, pause } from '../../core/deadline';
import { toErrorKey } from '../../core/describe-error';
import { logWarn } from '../../core/log';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { readLocation } from '../now/hq-live.util';
import { RESERVATIONS_MAX, RESERVATION_NOTE_MAX, availableOf, reservationsOf, takeOut } from '../stock/hq-stock-counter';
import { type BestandKind, kindsByClass } from './hq-codex-kind';
import type {
  HqCodexKindRow,
  HqFriendReservationRow,
  HqInventoryItemRow,
  HqInventoryRemovalRow,
  HqInventoryStack,
  HqInventoryStackRow,
  HqInventorySnapshotRow,
  HqAdditionKind,
  HqLiveEventRow,
  HqRemovalKind,
  HqReservationRow,
  HqShipStorageRow,
  HqStockReservation,
} from './hq-db.types';
import { resolveStacks, takeFromStacks } from './hq-quality';
import { type Addition, LAST_REMOVALS, type Removal, lastAdditions, lastRemovals } from './hq-removals';
import { parsePreviousSnapshot, parseQuality } from './hq-snapshot';

export { parsePreviousSnapshot, parseQuality, type PreviousSnapshot } from './hq-snapshot';

/** From this age (days) a snapshot's margin note turns `--sc-warning` (D39). */
export const HQ_STOCK_STALE_DAYS = 7;
export const HQ_LOCATION_MAX = 200;
export const HQ_ITEM_NAME_MAX = 160;
export const HQ_QTY_MAX = 1_000_000_000;

const DAY_MS = 86_400_000;

/** Stock amounts are SCU fractions too: sums and differences are trimmed to 6 decimals (float noise). */
const roundQty = (n: number): number => Math.round(n * 1e6) / 1e6;

export type HqAgeUnit = 'minutes' | 'hours' | 'days';
export interface HqAge {
  unit: HqAgeUnit;
  n: number;
  /** True from {@link HQ_STOCK_STALE_DAYS} days on. */
  stale: boolean;
}

/** Age of a snapshot as a coarse "vor n …" figure. Future/invalid timestamps count as "just now". */
export function snapshotAge(takenAt: string, now: number = Date.now()): HqAge {
  const t = Date.parse(takenAt);
  const ms = Number.isFinite(t) ? Math.max(0, now - t) : 0;
  if (ms < 3_600_000) return { unit: 'minutes', n: Math.floor(ms / 60_000), stale: false };
  if (ms < DAY_MS) return { unit: 'hours', n: Math.floor(ms / 3_600_000), stale: false };
  const n = Math.floor(ms / DAY_MS);
  return { unit: 'days', n, stale: n >= HQ_STOCK_STALE_DAYS };
}

/** One storage place with its snapshot and items. */
export interface HqLocation {
  snapshot: HqInventorySnapshotRow;
  items: HqInventoryItemRow[];
  /** Raw materials (unit scu) and pieces, split for the two rows of the Lager card. */
  materials: HqInventoryItemRow[];
  pieces: HqInventoryItemRow[];
}

export function groupLocations(
  snaps: readonly HqInventorySnapshotRow[],
  items: readonly HqInventoryItemRow[],
): HqLocation[] {
  return [...snaps]
    .sort((a, b) => b.taken_at.localeCompare(a.taken_at))
    .map((snapshot) => {
      const own = items.filter((i) => i.location === snapshot.location);
      return {
        snapshot,
        items: own,
        materials: own.filter((i) => i.unit === 'scu'),
        pieces: own.filter((i) => i.unit !== 'scu'),
      };
    });
}

/** An item row by place and name; `quality` (optional) names one of its stacks for takeOut / reserve. Absent/null = the item as a whole. */
export type HqStackRef = Pick<HqInventoryItemRow, 'location' | 'name'> & { quality?: number | null };

/** Who / what a reservation is for, and until when. At least a friend or a text. */
export interface HqReserveTarget {
  /** Free text ("Verkauf", "für die Crew"); may be empty when a friend is named. */
  note?: string;
  /** FriendEdgeRow.user_id of a current friend. */
  friendId?: string | null;
  /** Quality 1..1000 the reservation sits on; null/absent = any stack. */
  quality?: number | null;
  /** ISO time from which the reservation frees its amount by itself; null/absent = open-ended. */
  expiresAt?: string | null;
}

/** The place the player was last seen at (hq_live_state.state.location). */
export interface HqLastLocation {
  name: string;
  system: string | null;
}

const KINDS_CHUNK = 400;

/** Rows per request: the API cuts every answer at 1000 rows, without an error. */
export const INVENTORY_PAGE = 1000;
const INVENTORY_MAX_PAGES = 200;

interface PageAnswer { data?: unknown; error?: unknown }

/** Reads a list page by page; `page` must order by a unique key. A failed page fails the whole list, a cut one is never returned. */
async function readAll(page: (from: number, to: number) => PromiseLike<PageAnswer>): Promise<{ data: unknown[]; error: unknown }> {
  const data: unknown[] = [];
  for (let n = 0; n < INVENTORY_MAX_PAGES; n++) {
    const res = await page(n * INVENTORY_PAGE, (n + 1) * INVENTORY_PAGE - 1);
    if (res?.error) return { data: [], error: res.error };
    const rows = (res?.data ?? []) as unknown[];
    data.push(...rows);
    if (rows.length < INVENTORY_PAGE) break;
  }
  return { data, error: null };
}

const itemKey = (i: Pick<HqInventoryItemRow, 'location' | 'name'>): string => `${i.location}\u0000${i.name}`;

/** One write of the queue: `over` once it was given up, `at` the time of its last step. */
interface WriteTurn {
  over: boolean;
  at: number;
}

/** Reservation rows grouped by their item. */
function reservationsByItem(rows: readonly HqReservationRow[]): Map<string, HqStockReservation[]> {
  const out = new Map<string, HqStockReservation[]>();
  for (const r of rows) {
    const list = out.get(itemKey(r)) ?? [];
    list.push({ id: r.id, amount: Number(r.amount), note: r.note, at: r.created_at, friendId: r.friend_id, expiresAt: r.expires_at, quality: r.quality ?? null });
    out.set(itemKey(r), list);
  }
  for (const list of out.values()) list.sort((a, b) => a.at.localeCompare(b.at));
  return out;
}

/** Stored (known-quality) stack rows grouped by their item. */
function stacksByItem(rows: readonly HqInventoryStackRow[]): Map<string, HqInventoryStack[]> {
  const out = new Map<string, HqInventoryStack[]>();
  for (const r of rows) {
    const list = out.get(itemKey(r)) ?? [];
    list.push({ quality: r.quality, qty: Number(r.qty) });
    out.set(itemKey(r), list);
  }
  return out;
}

/**
 * Lager (D38/D39): inventory snapshots per place, their items, and where ships are stored.
 * Reads are RLS self-only. A manual entry ("liegt in …") writes source `manual`, touches only
 * its own item row and bumps the snapshot's `taken_at`.
 *
 * Bestand (migration 20261109000100): a row stays ONE per place and item with the total qty (what the released desktop
 * app writes); the optional quality split lives in `hq_inventory_stacks` and arrives as `row.stacks` (known qualities
 * plus the unknown remainder, summing to qty). Reservations live in `hq_inventory_reservations` and are merged into
 * `row.reservations` on load; manual removals are written to `hq_inventory_removals` and feed {@link lastRemovals}.
 */
@Injectable({ providedIn: 'root' })
export class HqInventoryService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);

  readonly snapshots = signal<readonly HqInventorySnapshotRow[]>([]);
  readonly items = signal<readonly HqInventoryItemRow[]>([]);
  readonly shipStorage = signal<readonly HqShipStorageRow[]>([]);
  /** The caller's manual removals, newest first (feeds {@link lastRemovals}). */
  readonly removals = signal<readonly HqInventoryRemovalRow[]>([]);
  /** Reservations friends made FOR the caller (the friend's side of D2). */
  readonly friendReservations = signal<readonly HqFriendReservationRow[]>([]);
  /** Codex lane / sub-kind / ship role per lower-cased class name, filled by {@link ensureKinds}. */
  readonly kinds = signal<ReadonlyMap<string, BestandKind>>(new Map());
  readonly loading = signal(false);
  readonly loaded = signal(false);
  /** i18n key of the last failed load/save, never raw text. */
  readonly error = signal<string | null>(null);

  readonly locations = computed(() => groupLocations(this.snapshots(), this.items()));

  private inFlight: Promise<void> | null = null;
  /** The end of the last stock write (see {@link exclusive}). */
  private writes: Promise<unknown> = Promise.resolve();
  /** The write whose turn it is. */
  private turn: WriteTurn = { over: false, at: 0 };
  /** The rows may differ from the server (a write or the read after it failed): the next write reads first. */
  private stale = false;
  /** See {@link WRITE_WAIT_MS}; specs shorten it. */
  writeWaitMs = WRITE_WAIT_MS;
  private loadedAt = 0;
  private readonly kindsAsked = new Set<string>();
  private uid: string | null = null;

  constructor() {
    // Another account (or none) must not see the rows of the one before; the next page that needs them loads again.
    effect(() => {
      const id = this.auth.user()?.id ?? null;
      untracked(() => this.ownedBy(id));
    });
  }

  private ownedBy(id: string | null): void {
    const before = this.uid;
    this.uid = id;
    if (!before || before === id) return;
    this.inFlight = null;
    this.stale = false;
    this.loadedAt = 0;
    this.snapshots.set([]);
    this.items.set([]);
    this.shipStorage.set([]);
    this.removals.set([]);
    this.friendReservations.set([]);
    this.loaded.set(false);
    this.loading.set(false);
    this.error.set(null);
  }

  /**
   * `reuse`: for a page or service that opens and needs the stock, takes what arrived within {@link REUSE_MS}. The shell,
   * the page frame and the page itself all ask while one page opens; each used to read the six tables again.
   */
  load({ reuse = false } = {}): Promise<void> {
    if (!this.inFlight) {
      if (reuse && !this.error() && this.loadedAt && Date.now() - this.loadedAt < REUSE_MS) return Promise.resolve();
      const mine: Promise<void> = this.loadOnce().finally(() => {
        if (this.inFlight === mine) this.inFlight = null;
      });
      this.inFlight = mine;
    }
    return this.inFlight;
  }

  /** The rows after a write: a read that was already running started before it and would bring the old amounts back. */
  async reload(): Promise<void> {
    this.stale = true;
    if (this.inFlight) await this.inFlight;
    this.turn.at = Date.now();
    await this.load();
    if (this.loadedAt) this.stale = false;
  }

  /** A failed write may have written a part: read what is there now, then say what failed (a read clears the error). */
  private async writeFailed(turn: WriteTurn, op: string, err: unknown): Promise<false> {
    if (turn.over) return false; // its queue has reported it already, and another write may be running
    const key = toErrorKey('hq', `inventory.${op}`, err);
    this.error.set(key);
    await this.reload();
    if (!turn.over) this.error.set(key);
    return false;
  }

  /** The client for the steps of one write: every step counts as progress, and a write given up takes no further one. */
  private writer(turn: WriteTurn): Pick<SupabaseClient, 'from'> {
    const client = this.sb.client;
    const from = (table: string): unknown => {
      if (turn.over) throw new Error('the write was given up');
      turn.at = Date.now();
      return client.from(table);
    };
    return { from: from as SupabaseClient['from'] };
  }

  /** Sums are built on the loaded rows: without them the amount already stored would be overwritten. */
  private async ready(): Promise<boolean> {
    if (!this.loaded()) await this.load();
    return this.loaded();
  }

  /**
   * Runs stock writes one after the other. Each one works out the new amounts from the loaded rows, so two at a time
   * would both start from the same amount and the second would overwrite the first. A write whose account is gone when
   * its turn comes does nothing. Never call it from inside a write: that waits for itself.
   *
   * A write without progress for {@link WRITE_WAIT_MS} is given up with an error, so it cannot hold up the others. It
   * may still land, so the next one reads first. `live` says whether the write may take its next step.
   */
  exclusive(write: (live: () => boolean) => Promise<boolean>): Promise<boolean> {
    const uid = this.auth.user()?.id ?? null;
    const run = this.writes.then(async () => {
      if ((this.auth.user()?.id ?? null) !== uid) return false;
      if (this.stale) await this.reload();
      if (this.stale || (this.auth.user()?.id ?? null) !== uid) return false;
      return this.takeTurn(write);
    });
    this.writes = run.catch(() => undefined);
    return run;
  }

  private takeTurn(write: (live: () => boolean) => Promise<boolean>): Promise<boolean> {
    const turn: WriteTurn = { over: false, at: Date.now() };
    this.turn = turn;
    let done = false;
    const watch = async (): Promise<boolean> => {
      for (let left = this.writeWaitMs; left > 0; left = turn.at + this.writeWaitMs - Date.now()) {
        await pause(left);
        if (done) return false;
      }
      turn.over = true;
      this.stale = true;
      this.error.set(toErrorKey('hq', 'inventory.write', new Error('TimeoutError: no answer to a stock write')));
      return false;
    };
    const work = write(() => {
      turn.at = Date.now();
      return !turn.over;
    }).finally(() => (done = true));
    return Promise.race([work, watch()]);
  }

  private async loadOnce(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    const uid = this.auth.user()?.id ?? null;
    const gone = (): boolean => (this.auth.user()?.id ?? null) !== uid;
    try {
      const c = this.sb.client;
      const [s, i, st, rs, rm, sk] = await Promise.all([
        c.from('hq_inventory_snapshots' as never).select('*').order('taken_at', { ascending: false }),
        readAll((from, to) =>
          c.from('hq_inventory_items' as never).select('*').order('name', { ascending: true }).order('location', { ascending: true }).range(from, to),
        ),
        c.from('hq_ship_storage' as never).select('*').order('taken_at', { ascending: false }),
        readAll((from, to) =>
          c.from('hq_inventory_reservations' as never).select('*').order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, to),
        ),
        c.from('hq_inventory_removals' as never).select('*').order('at', { ascending: false }).limit(LAST_REMOVALS * 10),
        readAll((from, to) =>
          c.from('hq_inventory_stacks' as never).select('*').order('location', { ascending: true }).order('name', { ascending: true }).order('quality', { ascending: true }).range(from, to),
        ),
      ]);
      if (gone()) return;
      if (s.error) throw s.error;
      if (i.error) throw i.error;
      if (st.error) throw st.error;
      // The two newer tables degrade to "nothing": a build running ahead of the migration still shows the stock.
      if (rs.error) logWarn('hq', 'reservations load failed', rs.error);
      if (rm?.error) logWarn('hq', 'removals load failed', rm.error);
      if (sk.error) logWarn('hq', 'stacks load failed', sk.error);
      const byItem = reservationsByItem(rs.error ? [] : ((rs.data) as unknown as HqReservationRow[]));
      const stacks = stacksByItem(sk.error ? [] : ((sk.data) as unknown as HqInventoryStackRow[]));
      this.snapshots.set((s.data ?? []) as unknown as HqInventorySnapshotRow[]);
      this.items.set(
        (i.data as unknown as HqInventoryItemRow[]).map((row) => ({
          ...row,
          qty: Number(row.qty),
          stacks: resolveStacks(Number(row.qty), stacks.get(itemKey(row))),
          reservations: byItem.get(itemKey(row)) ?? [],
        })),
      );
      this.shipStorage.set((st.data ?? []) as unknown as HqShipStorageRow[]);
      this.removals.set(rm?.error ? [] : ((rm?.data ?? []) as unknown as HqInventoryRemovalRow[]));
      this.loaded.set(true);
      this.loadedAt = Date.now();
    } catch (err) {
      this.loadedAt = 0;
      if (!gone()) this.error.set(toErrorKey('hq', 'inventory.load', err));
    } finally {
      if (!gone()) this.loading.set(false);
    }
  }

  /**
   * The last ten removals (manual ones included), newest first, independent of sessions: manual removals from
   * `hq_inventory_removals` plus the drops the desktop's replaced snapshots show in `events` (`HqLiveService.events()`).
   */
  lastRemovals(events: readonly Pick<HqLiveEventRow, 'id' | 'type' | 'at' | 'applied' | 'undone'>[] = [], limit: number = LAST_REMOVALS): Removal[] {
    return lastRemovals(this.removals(), events, this.items(), limit);
  }

  /** #354 Ladeprotokoll: the last manual additions (Einlagern, amount raised), newest first. */
  lastAdditions(): Addition[] {
    return lastAdditions(this.removals());
  }

  /** The place the player was last seen at (live state), null without a live signal. Entry default for manual rows. */
  async lastKnownLocation(): Promise<HqLastLocation | null> {
    try {
      const { data, error } = await this.sb.client.from('hq_live_state' as never).select('state').maybeSingle();
      if (error) throw error;
      return readLocation(((data as { state?: Record<string, unknown> } | null)?.state ?? null) as Record<string, unknown> | null);
    } catch (err) {
      logWarn('hq', 'last known location failed', err);
      return null;
    }
  }

  /**
   * Looks up the Codex lane (weapons / armor / ship / other), sub-kind and ship role of `classNames` once and keeps
   * them in {@link kinds}. Already asked names are not asked again; a failure is logged and retried on the next call.
   */
  async ensureKinds(classNames: readonly string[]): Promise<void> {
    const todo = [...new Set(classNames.map((c) => c.trim()).filter((c) => c && !this.kindsAsked.has(c.toLowerCase())))];
    if (!todo.length) return;
    for (const c of todo) this.kindsAsked.add(c.toLowerCase());
    try {
      const merged = new Map(this.kinds());
      for (let o = 0; o < todo.length; o += KINDS_CHUNK) {
        const { data, error } = await this.sb.client.rpc('hq_codex_kinds' as never, { p_class_names: todo.slice(o, o + KINDS_CHUNK) } as never);
        if (error) throw error;
        for (const [k, v] of kindsByClass((data ?? []) as unknown as HqCodexKindRow[])) merged.set(k, v);
      }
      this.kinds.set(merged);
    } catch (err) {
      for (const c of todo) this.kindsAsked.delete(c.toLowerCase());
      logWarn('hq', 'codex kinds failed', err);
    }
  }

  /** Reservations friends made for the caller (newest first); an empty list while the migration is missing. */
  async loadFriendReservations(): Promise<void> {
    try {
      const { data, error } = await this.sb.client.rpc('hq_reservations_for_me' as never);
      if (error) throw error;
      this.friendReservations.set(((data ?? []) as unknown as HqFriendReservationRow[]).map((r) => ({ ...r, amount: Number(r.amount) })));
    } catch (err) {
      logWarn('hq', 'friend reservations failed', err);
      this.friendReservations.set([]);
    }
  }

  /** The friend acknowledges reservations made for them (clears the "new" mark). */
  async markFriendReservationsSeen(ids: readonly string[]): Promise<boolean> {
    if (!ids.length) return true;
    try {
      const { error } = await this.sb.client.rpc('hq_reservations_mark_seen' as never, { p_ids: [...ids] } as never);
      if (error) throw error;
      this.friendReservations.update((l) => l.map((r) => (ids.includes(r.id) ? { ...r, seen: true } : r)));
      return true;
    } catch (err) {
      logWarn('hq', 'mark seen failed', err);
      return false;
    }
  }

  /**
   * Undo of a replaced snapshot (desktop `inventory.snapshot` event, `applied.previous`): puts the
   * previous snapshot and its items back. False on an unusable `previous` or a failed write.
   */
  restoreSnapshot(previous: unknown): Promise<boolean> {
    return this.exclusive(() => this.restoreSnapshotNow(previous));
  }

  private async restoreSnapshotNow(previous: unknown): Promise<boolean> {
    const userId = this.auth.user()?.id;
    const snap = parsePreviousSnapshot(previous);
    if (!userId || !snap) return false;
    this.error.set(null);
    const turn = this.turn;
    try {
      const c = this.writer(turn);
      const s = await c.from('hq_inventory_snapshots' as never).upsert(
        {
          user_id: userId,
          location: snap.location,
          system: snap.system,
          source: snap.source,
          taken_at: snap.takenAt,
          item_count: Math.min(400, snap.items.length),
        } as never,
        { onConflict: 'user_id,location' },
      );
      if (s.error) throw s.error;
      const del = await c.from('hq_inventory_items' as never).delete().eq('user_id', userId).eq('location', snap.location);
      if (del.error) throw del.error;
      if (snap.items.length) {
        const ins = await c
          .from('hq_inventory_items' as never)
          .insert(snap.items.map((i) => ({ user_id: userId, location: snap.location, ...i })) as never);
        if (ins.error) throw ins.error;
      }
      // Stored is stored, also when the read after it fails: a "no" here would have it written twice.
      await this.reload();
      return true;
    } catch (err) {
      return this.writeFailed(turn, 'restore', err);
    }
  }

  /** The item row `item` names at `location` (by name, else by class name). */
  private itemOf(location: string, item: string, classRef: string | null): HqInventoryItemRow | undefined {
    return this.items().find((i) => i.location === location && (i.name === item.trim() || (!!classRef && i.class_name === classRef)));
  }

  /** The known (stored) stacks of an item row. */
  private knownOf(have: HqInventoryItemRow): HqInventoryStack[] {
    return (have.stacks ?? []).filter((s) => s.quality !== null);
  }

  /**
   * Adds `qty` to what already lies at `location`. Without `quality` the item's total grows (the unknown remainder);
   * with a `quality` that stack grows and so does the total. (addManual overwrites.)
   */
  addStock(location: string, item: string, qty: number, unit: 'pcs' | 'scu', classRef: string | null = null, origin: 'pledge' | 'ingame' | null = null, quality?: number | null): Promise<boolean> {
    return this.exclusive(() => this.addStockNow(location, item, qty, unit, classRef, origin, quality));
  }

  private async addStockNow(location: string, item: string, qty: number, unit: 'pcs' | 'scu', classRef: string | null, origin: 'pledge' | 'ingame' | null, quality: number | null | undefined): Promise<boolean> {
    const turn = this.turn;
    if (!(await this.ready()) || turn.over) return false;
    const loc = location.trim();
    const have = this.itemOf(loc, item, classRef);
    // One row holds one unit: an exact SCU amount must not land in a row counted in pieces. (A piece
    // count on an SCU row stays the stepper's old behaviour: it adds to the row's own unit.)
    if (have && unit === 'scu' && have.unit !== 'scu') return false;
    const ql = parseQuality(quality ?? null);
    const cur = ql === null ? 0 : (this.knownOf(have ?? ({ stacks: [] } as unknown as HqInventoryItemRow)).find((s) => s.quality === ql)?.qty ?? 0);
    return this.addManualNow(loc, have?.name ?? item, ql === null ? roundQty((have?.qty ?? 0) + qty) : roundQty(cur + qty), have?.unit ?? unit, classRef ?? have?.class_name ?? null, origin, ql);
  }

  /**
   * Takes `qty` back out of a place (undo of {@link addStock}); the row goes at zero. False on failure. No removal is
   * logged; the matching fresh `add` line of the Ladeprotokoll (same place, item and amount, last 10 minutes) goes.
   */
  removeStock(location: string, item: string, qty: number, classRef: string | null = null, quality?: number | null): Promise<boolean> {
    return this.exclusive(() => this.removeStockNow(location, item, qty, classRef, quality));
  }

  private async removeStockNow(location: string, item: string, qty: number, classRef: string | null, quality: number | null | undefined): Promise<boolean> {
    const turn = this.turn;
    if (!(await this.ready()) || turn.over) return false;
    const loc = location.trim();
    const have = this.itemOf(loc, item, classRef);
    const userId = this.auth.user()?.id;
    if (!have || !userId) return false;
    await this.dropFreshAddition(userId, have, qty);
    if (turn.over) return false;
    return this.writeRow(have, roundQty(have.qty - qty), takeFromStacks(have.qty, have.stacks, Math.min(qty, have.qty), quality), null, 'remove');
  }

  // --- Counter (feedback #304): take out, correct, delete, reserve -------------------------------

  /** The item row as loaded, by its key. */
  private rowOf(r: HqStackRef): HqInventoryItemRow | undefined {
    return this.items().find((i) => i.location === r.location && i.name === r.name);
  }

  /**
   * Writes an item row's new total and, when given, its new known stacks and reservations. Order keeps the DB guards
   * satisfied: reservations and stacks that shrink go first, then the item qty (or its delete, which takes the stacks
   * and reservations along), then stacks that grow, then reservations that grow and new ones. `stacks` null = leave as is. A `removal` is
   * logged after the write (best effort).
   */
  private async writeRow(
    have: HqInventoryItemRow,
    qty: number,
    stacks: HqInventoryStack[] | null,
    reservations: HqStockReservation[] | null,
    op: string,
    removal?: { kind: HqRemovalKind | HqAdditionKind; amount: number; quality?: number | null },
  ): Promise<boolean> {
    const userId = this.auth.user()?.id;
    if (!userId || !Number.isFinite(qty) || qty < 0 || qty > HQ_QTY_MAX) {
      this.error.set('errors.generic');
      return false;
    }
    this.error.set(null);
    const turn = this.turn;
    try {
      const c = this.writer(turn);
      const at = (t: string) => c.from(t as never).delete().eq('user_id', userId).eq('location', have.location).eq('name', have.name);
      const grown: HqStockReservation[] = [];
      const resize = async (r: HqStockReservation) => {
        const res = await c.from('hq_inventory_reservations' as never).update({ amount: roundQty(r.amount) } as never).eq('user_id', userId).eq('id', r.id as string);
        if (res.error) throw res.error;
      };
      if (reservations && qty > 0) {
        const keep = new Map(reservations.filter((r) => r.id).map((r) => [r.id as string, r]));
        for (const old of reservationsOf(have)) {
          if (!old.id) continue;
          const next = keep.get(old.id);
          if (!next) {
            const res = await c.from('hq_inventory_reservations' as never).delete().eq('user_id', userId).eq('id', old.id);
            if (res.error) throw res.error;
          } else if (next.amount > old.amount) grown.push(next);
          else if (next.amount !== old.amount) await resize(next);
        }
      }
      // Stacks: gone or smaller first (before the total shrinks), bigger or new ones after the total grew.
      const before = new Map(this.knownOf(have).map((s) => [s.quality as number, s.qty]));
      const after = new Map((stacks ?? []).filter((s) => s.quality !== null && s.qty > 0).map((s) => [s.quality as number, roundQty(s.qty)]));
      const writeStack = async (q: number, v: number) => {
        const r = await c
          .from('hq_inventory_stacks' as never)
          .upsert({ user_id: userId, location: have.location, name: have.name, quality: q, qty: v } as never, { onConflict: 'user_id,location,name,quality' });
        if (r.error) throw r.error;
      };
      if (stacks && qty > 0) {
        for (const [q, v] of before) {
          if (!after.has(q)) {
            const r = await c.from('hq_inventory_stacks' as never).delete().eq('user_id', userId).eq('location', have.location).eq('name', have.name).eq('quality', q);
            if (r.error) throw r.error;
          } else if ((after.get(q) as number) < v) await writeStack(q, after.get(q) as number);
        }
      }
      const t = c.from('hq_inventory_items' as never);
      const { error } =
        qty <= 0
          ? await at('hq_inventory_items')
          : qty === have.qty
            ? { error: null }
            : await t.update({ qty: roundQty(qty) } as never).eq('user_id', userId).eq('location', have.location).eq('name', have.name);
      if (error) throw error;
      if (stacks && qty > 0) {
        for (const [q, v] of after) if (v > (before.get(q) ?? 0)) await writeStack(q, v);
      }
      for (const r of grown) await resize(r);
      if (reservations && qty > 0) {
        for (const r of reservations.filter((x) => !x.id)) {
          const ins = await c.from('hq_inventory_reservations' as never).insert(this.reservationInsert(have, userId, r) as never);
          if (ins.error) throw ins.error;
        }
      }
      if (removal && removal.amount > 0) await this.logRemoval(userId, have, removal.amount, removal.kind, removal.quality ?? null);
      // Stored is stored, also when the read after it fails: a "no" here would have it written twice.
      await this.reload();
      return true;
    } catch (err) {
      return this.writeFailed(turn, op, err);
    }
  }

  private reservationInsert(have: HqInventoryItemRow, userId: string, r: HqStockReservation): Record<string, unknown> {
    return {
      user_id: userId,
      location: have.location,
      name: have.name,
      quality: r.quality ?? null,
      amount: roundQty(r.amount),
      note: r.note.slice(0, RESERVATION_NOTE_MAX),
      friend_id: r.friendId ?? null,
      expires_at: r.expiresAt ?? null,
      // Its place in the order (the newest shrinks first) comes back with a reservation that is put back.
      ...(r.at ? { created_at: r.at } : {}),
    };
  }

  /** D3: one row per manual removal so "zuletzt aufgebraucht" counts it. A failed log never fails the removal. */
  private async logRemoval(
    userId: string,
    have: Pick<HqInventoryItemRow, 'location' | 'name' | 'class_name' | 'unit'>,
    amount: number,
    kind: HqRemovalKind | HqAdditionKind,
    quality: number | null,
  ): Promise<void> {
    try {
      const { error } = await this.sb.client.from('hq_inventory_removals' as never).insert({
        user_id: userId,
        location: have.location,
        name: have.name,
        class_name: have.class_name,
        qty: roundQty(amount),
        unit: have.unit,
        quality,
        kind,
      } as never);
      if (error) throw error;
    } catch (err) {
      logWarn('hq', 'removal log failed', err);
    }
  }

  /** #354: an undone Einlagern leaves no `add` line behind (best effort, like the log itself). */
  private async dropFreshAddition(userId: string, have: HqInventoryItemRow, qty: number): Promise<void> {
    const since = Date.now() - 10 * 60_000;
    const hit = this.removals().find(
      (m) => m.kind === 'add' && m.location === have.location && m.name === have.name && Math.abs(Number(m.qty) - qty) < 1e-6 && Date.parse(m.at) >= since,
    );
    if (!hit) return;
    try {
      const { error } = await this.sb.client.from('hq_inventory_removals' as never).delete().eq('user_id', userId).eq('id', hit.id);
      if (error) throw error;
    } catch (err) {
      logWarn('hq', 'addition log drop failed', err);
    }
  }

  /**
   * Takes `amount` out of an item: with `ref.quality` from that stack, else the unknown remainder first, then the
   * lowest qualities. Free stock first, then the newest reservations shrink. 0 left = the row goes.
   */
  takeOut(row: HqStackRef, amount: number, kind: Extract<HqRemovalKind, 'take' | 'reduce'> = 'take'): Promise<boolean> {
    return this.exclusive(() => this.takeOutNow(row, amount, kind));
  }

  private async takeOutNow(row: HqStackRef, amount: number, kind: Extract<HqRemovalKind, 'take' | 'reduce'>): Promise<boolean> {
    const have = this.rowOf(row);
    if (!have || !(amount > 0)) return false;
    const cut = Math.min(amount, have.qty);
    const before = reservationsOf(have);
    const next = takeOut(have.qty, before, cut);
    const changed = next.reservations.length !== before.length || next.reservations.some((r, i) => r.amount !== before[i].amount);
    const q = row.quality ?? null;
    return this.writeRow(have, next.qty, takeFromStacks(have.qty, have.stacks, cut, q), changed ? next.reservations : null, 'take', { kind, amount: cut, quality: q });
  }

  /**
   * Undo of a {@link takeOut} without a quality: `before` is the row as it was, `amount` what was taken. Puts back the
   * amount, its quality stacks and what the take-out cut from reservations. What happened to the row since then stays:
   * the amounts are added to today's row, and a reservation that was only cut and has ended since does not come back.
   */
  undoTakeOut(before: HqInventoryItemRow, amount: number): Promise<boolean> {
    return this.exclusive(() => this.undoTakeOutNow(before, amount));
  }

  private async undoTakeOutNow(before: HqInventoryItemRow, amount: number): Promise<boolean> {
    const turn = this.turn;
    if (!(await this.ready()) || turn.over) return false;
    const back = Math.min(amount, before.qty);
    if (!(back > 0)) return false;
    const left = new Map(takeFromStacks(before.qty, before.stacks, back, null).map((s) => [s.quality, s.qty]));
    const kept = new Map(takeOut(before.qty, reservationsOf(before), back).reservations.map((r) => [r.id, r.amount]));

    let have = this.rowOf(before);
    const added = !have;
    if (!have) {
      const origin = (before as unknown as { origin?: 'pledge' | 'ingame' | null }).origin ?? null;
      if (!(await this.addManualNow(before.location, before.name, back, before.unit, before.class_name, origin, null))) return false;
      have = this.rowOf(before);
      if (!have || turn.over) return false;
    }
    const stacks = new Map(this.knownOf(have).map((s) => [s.quality, s.qty]));
    for (const s of this.knownOf(before)) {
      const taken = roundQty(s.qty - (left.get(s.quality) ?? 0));
      if (taken > 0) stacks.set(s.quality, roundQty((stacks.get(s.quality) ?? 0) + taken));
    }
    const reservations = reservationsOf(have);
    for (const r of reservationsOf(before)) {
      const cut = roundQty(r.amount - (kept.get(r.id) ?? 0));
      if (!(cut > 0)) continue;
      const at = reservations.findIndex((x) => x.id === r.id);
      if (at >= 0) reservations[at] = { ...reservations[at], amount: roundQty(reservations[at].amount + cut) };
      else if (!kept.has(r.id)) reservations.push({ ...r, id: undefined });
    }
    const total = added ? have.qty : roundQty(have.qty + back);
    return this.writeRow(have, total, [...stacks].map(([quality, qty]) => ({ quality, qty })), reservations, 'add', added ? undefined : { kind: 'add', amount: back });
  }

  /** Correction of the TOTAL: sets the row's amount; reservations above the new amount shrink (newest first). A reduction is logged as a removal. */
  setAmount(row: HqStackRef, qty: number): Promise<boolean> {
    return this.exclusive(() => this.setAmountNow(row, qty));
  }

  private async setAmountNow(row: HqStackRef, qty: number): Promise<boolean> {
    const have = this.rowOf(row);
    if (!have || !Number.isFinite(qty) || qty <= 0) return false;
    if (qty >= have.qty) return this.writeRow(have, qty, null, null, 'correct', { kind: 'raise', amount: roundQty(qty - have.qty) });
    return this.takeOutNow({ location: row.location, name: row.name }, roundQty(have.qty - qty), 'reduce');
  }

  /** Deletes the row from the list, its stacks and reservations with it. Logged as a removal of the whole amount. */
  deleteRow(row: HqStackRef): Promise<boolean> {
    return this.exclusive(() => this.deleteRowNow(row));
  }

  private async deleteRowNow(row: HqStackRef): Promise<boolean> {
    const have = this.rowOf(row);
    return have ? this.writeRow(have, 0, null, null, 'remove', { kind: 'delete', amount: have.qty }) : false;
  }

  /**
   * Reserves `amount` of the free stock. `target` is a free text (old form) or {@link HqReserveTarget} (friend, text,
   * expiry, quality). With `quality` it must fit that stack's free amount, else the item's. False when neither a friend nor
   * a text is given, the amount exceeds the free stock or the list is full.
   */
  reserve(row: HqStackRef, amount: number, target: string | HqReserveTarget): Promise<boolean> {
    return this.exclusive(() => this.reserveNow(row, amount, target));
  }

  private async reserveNow(row: HqStackRef, amount: number, target: string | HqReserveTarget): Promise<boolean> {
    const have = this.rowOf(row);
    const t: HqReserveTarget = typeof target === 'string' ? { note: target } : target;
    const note = (t.note ?? '').trim().slice(0, RESERVATION_NOTE_MAX);
    const quality = t.quality ?? row.quality ?? null;
    if (!have || (!note && !t.friendId) || !(amount > 0) || amount > this.freeFor(have, quality)) return false;
    const list = reservationsOf(have);
    if (list.length >= RESERVATIONS_MAX) return false;
    return this.writeRow(have, have.qty, null, [...list, { amount: roundQty(amount), note, at: new Date().toISOString(), friendId: t.friendId ?? null, expiresAt: t.expiresAt ?? null, quality }], 'reserve');
  }

  /** What can still be reserved: the item's free amount, or for one quality that stack's amount minus its reservations. */
  private freeFor(have: HqInventoryItemRow, quality: number | null): number {
    if (quality === null) return availableOf(have);
    const stack = this.knownOf(have).find((s) => s.quality === quality)?.qty ?? 0;
    const taken = reservationsOf(have).filter((r) => r.quality === quality).reduce((t, r) => t + r.amount, 0);
    return Math.min(availableOf(have), Math.max(0, roundQty(stack - taken)));
  }

  /** Edits a stored reservation (amount, text, friend, expiry, quality); `null` clears friend / expiry / quality. The DB re-checks the stack and the friendship. */
  updateReservation(row: HqStackRef, id: string, patch: { amount?: number } & HqReserveTarget): Promise<boolean> {
    return this.exclusive(() => this.updateReservationNow(row, id, patch));
  }

  private async updateReservationNow(row: HqStackRef, id: string, patch: { amount?: number } & HqReserveTarget): Promise<boolean> {
    const have = this.rowOf(row);
    const userId = this.auth.user()?.id;
    const cur = have ? reservationsOf(have).find((r) => r.id === id) : undefined;
    if (!have || !userId || !cur) return false;
    const amount = patch.amount ?? cur.amount;
    const note = patch.note !== undefined ? patch.note.trim().slice(0, RESERVATION_NOTE_MAX) : cur.note;
    const friendId = patch.friendId !== undefined ? patch.friendId : (cur.friendId ?? null);
    const quality = patch.quality !== undefined ? patch.quality : (cur.quality ?? null);
    if (!(amount > 0) || amount > roundQty(this.freeFor(have, quality) + (quality === (cur.quality ?? null) ? cur.amount : 0)) || (!note && !friendId)) return false;
    this.error.set(null);
    const turn = this.turn;
    try {
      const { error } = await this.writer(turn)
        .from('hq_inventory_reservations' as never)
        .update({ amount: roundQty(amount), note, friend_id: friendId, quality, expires_at: patch.expiresAt !== undefined ? patch.expiresAt : (cur.expiresAt ?? null) } as never)
        .eq('user_id', userId)
        .eq('id', id);
      if (error) throw error;
      // Stored is stored, also when the read after it fails: a "no" here would have it written twice.
      await this.reload();
      return true;
    } catch (err) {
      return this.writeFailed(turn, 'reserve', err);
    }
  }

  /**
   * Ends reservation `index`: `handedOut` = it left the store (the amount goes out of the row - of the reservation's
   * quality stack if it names one - logged as a `handout` removal), otherwise it is released back into the free stock.
   */
  endReservation(row: HqStackRef, index: number, handedOut: boolean): Promise<boolean> {
    return this.exclusive(() => this.endReservationNow(row, index, handedOut));
  }

  private async endReservationNow(row: HqStackRef, index: number, handedOut: boolean): Promise<boolean> {
    const have = this.rowOf(row);
    const list = have ? reservationsOf(have) : [];
    const r = list[index];
    if (!have || !r) return false;
    const rest = list.filter((_, i) => i !== index);
    // Never below zero: an undo of addStock can leave a row with fewer pieces than were reserved.
    const out = handedOut ? Math.max(0, roundQty(have.qty - r.amount)) : have.qty;
    const stacks = handedOut ? takeFromStacks(have.qty, have.stacks, r.amount, r.quality ?? null) : null;
    return this.writeRow(have, out, stacks, rest, handedOut ? 'handOut' : 'release', handedOut ? { kind: 'handout', amount: r.amount, quality: r.quality ?? null } : undefined);
  }

  /**
   * "liegt in …": put `qty` of `item` into `location` (source `manual`). Without `quality` (null) `qty` is the item's new
   * TOTAL (the old behaviour, what the released app writes). With a `quality` 1..1000 `qty` is that quality's new stack
   * and the total follows (total - old stack + new stack); an existing split stays. False on invalid input or failure.
   */
  addManual(location: string, item: string, qty: number, unit: 'pcs' | 'scu', classRef: string | null = null, origin: 'pledge' | 'ingame' | null = null, quality: number | null = null): Promise<boolean> {
    return this.exclusive(() => this.addManualNow(location, item, qty, unit, classRef, origin, quality));
  }

  private async addManualNow(location: string, item: string, qty: number, unit: 'pcs' | 'scu', classRef: string | null, origin: 'pledge' | 'ingame' | null, quality: number | null): Promise<boolean> {
    const loc = location.trim().slice(0, HQ_LOCATION_MAX);
    const name = item.trim().slice(0, HQ_ITEM_NAME_MAX);
    const q = Number(qty);
    const ql = parseQuality(quality);
    if (!loc || !name || !Number.isFinite(q) || q <= 0 || q > HQ_QTY_MAX) return false;
    const userId = this.auth.user()?.id;
    const turn = this.turn;
    if (!userId || (ql !== null && !(await this.ready())) || turn.over) return false;
    this.error.set(null);
    try {
      const c = this.writer(turn);
      const now = new Date().toISOString();
      const existing = this.snapshots().find((s) => s.location === loc);
      const have = this.items().find((i) => i.location === loc && i.name === name);
      const oldStack = ql === null ? 0 : (this.knownOf(have ?? ({ stacks: [] } as unknown as HqInventoryItemRow)).find((s) => s.quality === ql)?.qty ?? 0);
      const total = ql === null ? q : roundQty((have?.qty ?? 0) - oldStack + q);
      const count = this.items().filter((i) => i.location === loc && i.name !== name).length + 1;
      const snap = await c.from('hq_inventory_snapshots' as never).upsert(
        {
          user_id: userId,
          location: loc,
          source: existing?.source ?? 'manual',
          taken_at: now,
          item_count: Math.min(400, count),
        } as never,
        { onConflict: 'user_id,location' },
      );
      if (snap.error) throw snap.error;
      const row = await c
        .from('hq_inventory_items' as never)
        .upsert({ user_id: userId, location: loc, name, qty: total, unit, class_name: classRef?.trim().slice(0, 200) || null, ...(origin ? { origin } : {}) } as never, {
          onConflict: 'user_id,location,name',
        });
      if (row.error) throw row.error;
      if (ql !== null) {
        const st = await c
          .from('hq_inventory_stacks' as never)
          .upsert({ user_id: userId, location: loc, name, quality: ql, qty: q } as never, { onConflict: 'user_id,location,name,quality' });
        if (st.error) throw st.error;
      }
      // #354 Ladeprotokoll: what grew is logged as an addition (best effort, never fails the add).
      const grew = roundQty(total - (have?.qty ?? 0));
      if (grew > 0) await this.logRemoval(userId, { location: loc, name, class_name: classRef?.trim().slice(0, 200) || null, unit }, grew, 'add', ql);
      this.analytics.track('hq:inventory_add', { unit });
      // Stored is stored, also when the read after it fails: a "no" here would have it added again.
      await this.reload();
      return true;
    } catch (err) {
      return this.writeFailed(turn, 'add', err);
    }
  }
}
