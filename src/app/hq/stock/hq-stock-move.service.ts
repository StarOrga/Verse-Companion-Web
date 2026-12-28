import { Injectable, inject, signal } from '@angular/core';
import { AuthService } from '../../auth/auth.service';
import { AnalyticsService } from '../../core/analytics.service';
import { toErrorKey } from '../../core/describe-error';
import { logWarn } from '../../core/log';
import { SupabaseClientProvider } from '../../core/supabase.client';
import type { HqInventoryItemRow } from '../data/hq-db.types';
import { HQ_LOCATION_MAX, HqInventoryService } from '../data/hq-inventory.service';
import { HqSpotsService } from '../spots/hq-spots.service';
import { isKnownSpotPlace, spotIdOf } from './hq-spot-places';
import { RESERVATION_NOTE_MAX, roundQty } from './hq-stock-counter';
import { type MoveBlock, type MovePlan, type MoveStack, grownStacks, isMovePlan, planMove, shrunkStacks } from './hq-stock-move';
import { MOVE_LINE_RETRY_MS, MOVE_LOG_KIND, isMoveLineUnknown, isMoveLogRow } from './hq-stock-move-log';

/** What a move is asked for: the entry (place + name), the target place and, for a part, the amount. */
export interface MoveRequest {
  readonly location: string;
  readonly name: string;
  readonly to: string;
  /** Absent / null = the whole entry. */
  readonly amount?: number | null;
}

interface Res {
  error: unknown;
}

/**
 * Writes a stock move (HQ redesign C1, rules in `hq-stock-move.ts`). The stock is keyed by its place string in four
 * tables and the client has no transaction, so the order is chosen so that the entry is never lost and a failure
 * leaves it where it was:
 *
 *   1. the target place gets its snapshot row if it has none (items reference it; with migration 20261129120100 this
 *      is also where the database refuses a `spot:` place whose spot is gone; the client refuses it before any write),
 *   2. the target row is created or grows, then its quality stacks (the stack guard wants the total first),
 *   3. the reservations are written again at the target (the DB pins a reservation's place and name on update),
 *   4. the move's own Load log line (`kind = 'move'`, from place and to place, migration 20261130100000). It never
 *      fails the move: a database that does not know the line yet refuses it, the service skips it and stops
 *      trying for this session,
 *   5. the source row goes (its stacks and reservations cascade) or shrinks (stacks first, then the total).
 *
 * Any failure up to here undoes the target writes and the log line again (compensating rollback) and reports a
 * translated error. After it, best effort only: the older Load log lines of a whole entry move to the new place
 * (the log table allows no update: copies with the original time, then the old lines go; move lines stay where
 * they are, they name both places) and the snapshots' container counts are corrected.
 */
@Injectable({ providedIn: 'root' })
export class HqStockMoveService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly auth = inject(AuthService);
  private readonly inv = inject(HqInventoryService);
  private readonly analytics = inject(AnalyticsService);
  private readonly spots = inject(HqSpotsService);

  /** i18n key of the last failed move, never raw text. */
  readonly error = signal<string | null>(null);

  /** Until when no move line is tried: set when the database refused one as unknown (migration not applied). */
  private moveLineRetryAt = 0;

  /**
   * The plan for a request against the loaded stock, or why it cannot happen. The target is trimmed before anything
   * else, so a `spot:` place is always written in the exact form the database recognises as a spot; a `spot:` target
   * whose spot is not one of the loaded live spots is refused (`spotGone`).
   */
  plan(req: MoveRequest): MovePlan | { block: MoveBlock } {
    const to = req.to.trim().slice(0, HQ_LOCATION_MAX).trim();
    const source = this.rowAt(req.location, req.name);
    if (!source) return { block: 'amount' };
    if (spotIdOf(to) !== null && this.spots.loaded() && !isKnownSpotPlace(to)) return { block: 'spotGone' };
    return planMove(source, this.rowAt(to, req.name), to, req.amount);
  }

  private rowAt(location: string, name: string): HqInventoryItemRow | undefined {
    return this.inv.items().find((i) => i.location === location && i.name === name);
  }

  /** Moves the entry. False on a blocked plan or a failed write; then {@link error} holds the key and the entry is unchanged. */
  move(req: MoveRequest): Promise<boolean> {
    this.error.set(null);
    return this.inv.exclusive((live) => this.moveNow(req, live)).then((moved) => {
      // Given up or refused by the queue: the stock service knows why.
      if (!moved && !this.error()) this.error.set(this.inv.error() ?? 'errors.generic');
      return moved;
    });
  }

  private async moveNow(req: MoveRequest, live: () => boolean): Promise<boolean> {
    const userId = this.auth.user()?.id;
    const source = this.rowAt(req.location, req.name);
    const plan = this.plan(req);
    if (!userId || !source) {
      this.error.set('errors.generic');
      return false;
    }
    if (!isMovePlan(plan)) {
      this.error.set(`hq.bestand.move.block.${plan.block}`);
      return false;
    }
    this.error.set(null);
    const c = this.sb.client;
    const ok = (r: Res): void => {
      if (r.error) throw r.error;
      if (!live()) throw new Error('the move was given up');
    };
    const items = () => c.from('hq_inventory_items' as never);
    const stacksT = () => c.from('hq_inventory_stacks' as never);
    const resT = () => c.from('hq_inventory_reservations' as never);
    const snaps = () => c.from('hq_inventory_snapshots' as never);
    const writeStack = async (location: string, s: MoveStack): Promise<Res> =>
      s.qty > 0
        ? stacksT().upsert({ user_id: userId, location, name: plan.name, quality: s.quality, qty: roundQty(s.qty) } as never, { onConflict: 'user_id,location,name,quality' })
        : stacksT().delete().eq('user_id', userId).eq('location', location).eq('name', plan.name).eq('quality', s.quality);

    const snapshotMade = !this.inv.snapshots().some((s) => s.location === plan.to);
    const newReservationIds: string[] = [];
    let targetTouched = false;
    let sourceStacksTouched = false;
    let logLineId: string | null = null;

    try {
      // 1. the target place
      if (snapshotMade) {
        ok(await snaps().upsert({ user_id: userId, location: plan.to, source: 'manual', taken_at: new Date().toISOString(), item_count: 1 } as never, { onConflict: 'user_id,location' }));
      }
      // 2. the target row, then its stacks
      targetTouched = true;
      if (plan.target.existed) {
        ok(await items().update({ qty: plan.target.qty } as never).eq('user_id', userId).eq('location', plan.to).eq('name', plan.name));
      } else {
        const origin = (source as unknown as { origin?: string | null }).origin;
        ok(await items().insert({ user_id: userId, location: plan.to, name: plan.name, qty: plan.target.qty, unit: plan.unit, class_name: plan.target.className, ...(origin ? { origin } : {}) } as never));
      }
      for (const s of grownStacks(plan.target.stacksBefore, plan.target.stacks)) ok(await writeStack(plan.to, s));
      // 3. the reservations again at the target
      for (const r of plan.reservations) {
        const id = crypto.randomUUID();
        newReservationIds.push(id);
        ok(
          await resT().insert({
            user_id: userId,
            id,
            location: plan.to,
            name: plan.name,
            quality: r.quality ?? null,
            amount: roundQty(r.amount),
            note: r.note.slice(0, RESERVATION_NOTE_MAX),
            friend_id: r.friendId ?? null,
            expires_at: r.expiresAt ?? null,
            created_at: r.at,
          } as never),
        );
      }
      // 4. the move's own log line (skipped, never fatal)
      logLineId = await this.writeMoveLine(userId, plan);
      // 5. the source row goes or shrinks
      if (!plan.source) {
        ok(await items().delete().eq('user_id', userId).eq('location', plan.from).eq('name', plan.name));
      } else {
        sourceStacksTouched = true;
        for (const s of shrunkStacks(plan.source.stacksBefore, plan.source.stacks)) ok(await writeStack(plan.from, s));
        ok(await items().update({ qty: plan.source.qty } as never).eq('user_id', userId).eq('location', plan.from).eq('name', plan.name));
      }
    } catch (err) {
      if (!live()) {
        // Other writes may have changed both places since: the old amounts must not come back. Nothing is lost, the
        // source goes last, so at worst both places hold the entry.
        logWarn('hq', 'move given up between two steps', err);
        return false;
      }
      await this.rollback(userId, plan, { snapshotMade, targetTouched, sourceStacksTouched, newReservationIds, logLineId }, writeStack);
      // The database's own refusal of a dead spot (check_violation before anything else was written) reads as that.
      const spotRefused = !targetTouched && spotIdOf(plan.to) !== null && (err as { code?: string } | null)?.code === '23514';
      if (spotRefused) logWarn('hq', 'move: target spot refused', err);
      this.error.set(spotRefused ? 'hq.bestand.move.block.spotGone' : toErrorKey('hq', 'inventory.move', err));
      await this.inv.reload();
      return false;
    }

    if (plan.whole) await this.moveLog(userId, plan);
    if (live()) await this.fixCounts(userId, plan);
    this.analytics.track('hq:inventory_update', { change: 'move', whole: plan.whole, spot: spotIdOf(plan.to) !== null });
    await this.inv.reload();
    return true;
  }

  /** Takes the target writes back (best effort; every step is logged, none throws). */
  private async rollback(
    userId: string,
    plan: MovePlan,
    done: { snapshotMade: boolean; targetTouched: boolean; sourceStacksTouched: boolean; newReservationIds: readonly string[]; logLineId: string | null },
    writeStack: (location: string, s: MoveStack) => Promise<Res>,
  ): Promise<void> {
    const c = this.sb.client;
    const step = async (what: string, run: () => PromiseLike<Res>): Promise<void> => {
      try {
        const r = await run();
        if (r.error) logWarn('hq', `move rollback: ${what}`, r.error);
      } catch (err) {
        logWarn('hq', `move rollback: ${what}`, err);
      }
    };
    // The move did not happen, so its log line goes first (it hangs on no other row).
    const logLineId = done.logLineId;
    if (logLineId) await step('log line', () => c.from('hq_inventory_removals' as never).delete().eq('user_id', userId).eq('id', logLineId));
    if (done.sourceStacksTouched && plan.source) {
      // The source total was not lowered (that write is the last one), so its stacks fit again as they were.
      for (const s of plan.source.stacksBefore) await step('source stack', () => writeStack(plan.from, s));
    }
    if (done.targetTouched) {
      if (!plan.target.existed) {
        // A row this move created: it goes, its stacks and reservations cascade.
        await step('target row', () => c.from('hq_inventory_items' as never).delete().eq('user_id', userId).eq('location', plan.to).eq('name', plan.name));
      } else {
        for (const id of done.newReservationIds) await step('reservation', () => c.from('hq_inventory_reservations' as never).delete().eq('user_id', userId).eq('id', id));
        const before = new Map(plan.target.stacksBefore.map((s) => [s.quality, s.qty]));
        for (const s of grownStacks(plan.target.stacksBefore, plan.target.stacks)) await step('target stack', () => writeStack(plan.to, { quality: s.quality, qty: before.get(s.quality) ?? 0 }));
        await step('target total', () => c.from('hq_inventory_items' as never).update({ qty: plan.target.qtyBefore } as never).eq('user_id', userId).eq('location', plan.to).eq('name', plan.name));
      }
    }
    if (done.snapshotMade) {
      await step('target place', () => c.from('hq_inventory_snapshots' as never).delete().eq('user_id', userId).eq('location', plan.to));
    }
  }

  /**
   * Writes the move's own Load log line and returns its id, or null when there is none. Never throws: a database
   * without migration 20261130100000 refuses the line (unknown `from_location` column or the `kind` check), any
   * other failure is logged as well; either way the move goes on without the line.
   */
  private async writeMoveLine(userId: string, plan: MovePlan): Promise<string | null> {
    if (Date.now() < this.moveLineRetryAt) return null;
    const id = crypto.randomUUID();
    try {
      const source = this.rowAt(plan.from, plan.name);
      const { error } = await this.sb.client.from('hq_inventory_removals' as never).insert({
        user_id: userId,
        id,
        location: plan.to,
        from_location: plan.from,
        name: plan.name,
        class_name: source?.class_name ?? plan.target.className,
        qty: roundQty(plan.amount),
        unit: plan.unit,
        kind: MOVE_LOG_KIND,
      } as never);
      if (!error) return id;
      if (isMoveLineUnknown(error)) {
        this.moveLineRetryAt = Date.now() + MOVE_LINE_RETRY_MS;
        logWarn('hq', 'move: the database does not know the move log line yet, skipped', error);
      } else {
        logWarn('hq', 'move: log line not written', error);
      }
    } catch (err) {
      logWarn('hq', 'move: log line not written', err);
    }
    return null;
  }

  /** The Load log follows a whole entry: its lines are written again under the new place, then the old ones go. */
  private async moveLog(userId: string, plan: MovePlan): Promise<void> {
    // A move line names both of its places and stays where it is.
    const lines = this.inv.removals().filter((m) => m.location === plan.from && m.name === plan.name && !isMoveLogRow(m));
    if (!lines.length) return;
    try {
      const c = this.sb.client;
      const ins = await c
        .from('hq_inventory_removals' as never)
        .insert(lines.map((m) => ({ user_id: userId, at: m.at, location: plan.to, name: m.name, class_name: m.class_name, qty: m.qty, unit: m.unit, quality: m.quality, kind: m.kind })) as never);
      if (ins.error) throw ins.error;
      const del = await c
        .from('hq_inventory_removals' as never)
        .delete()
        .eq('user_id', userId)
        .in('id', lines.map((m) => m.id));
      if (del.error) throw del.error;
    } catch (err) {
      logWarn('hq', 'move: log lines stay at the old place', err);
    }
  }

  /** Container counts of the two places (shown as "containers" per place); never fails the move. */
  private async fixCounts(userId: string, plan: MovePlan): Promise<void> {
    const count = (location: string, delta: number): number => Math.max(0, Math.min(400, this.inv.items().filter((i) => i.location === location).length + delta));
    const writes: [string, number][] = [];
    if (!plan.target.existed) writes.push([plan.to, count(plan.to, 1)]);
    if (!plan.source) writes.push([plan.from, count(plan.from, -1)]);
    for (const [location, item_count] of writes) {
      try {
        const r = await this.sb.client.from('hq_inventory_snapshots' as never).update({ item_count } as never).eq('user_id', userId).eq('location', location);
        if (r.error) throw r.error;
      } catch (err) {
        logWarn('hq', 'move: container count not updated', err);
      }
    }
  }
}
