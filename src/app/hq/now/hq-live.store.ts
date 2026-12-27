import { Injectable, inject } from '@angular/core';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { HqLiveEventRow, HqLiveStateRow } from '../data/hq-db.types';

/** Rows PostgREST answers with at most in one request. */
const API_ROWS = 1000;

export type LiveStatus = 'SUBSCRIBED' | 'CLOSED' | 'CHANNEL_ERROR' | 'TIMED_OUT' | string;

export interface LiveSubscription {
  onState: (row: HqLiveStateRow) => void;
  onEvent: (row: HqLiveEventRow) => void;
  onStatus: (status: LiveStatus) => void;
}

/** Position in the event log: rows strictly after it are older, or as old with a smaller id. */
export interface LiveEventCursor {
  readonly at: string;
  readonly id: string;
}

/** A PostgREST filter value in quotes: an event id may hold a comma, a dot or a bracket. */
function quoted(v: string): string {
  return `"${v.replace(/["\\]/g, '\\$&')}"`;
}

/** Thin Supabase access of the live page (the one place that knows table names), swapped out in specs. */
@Injectable({ providedIn: 'root' })
export class HqLiveStore {
  private readonly sb = inject(SupabaseClientProvider);

  async fetchState(uid: string): Promise<HqLiveStateRow | null> {
    const { data, error } = await this.sb.client.from('hq_live_state').select('*').eq('user_id', uid).maybeSingle();
    if (error) throw error;
    return (data as HqLiveStateRow | null) ?? null;
  }

  /**
   * Newest first, ties by id. `before` = the oldest row already read: a burst writes several events with one
   * timestamp, so a page cut inside it goes on by id (time alone skipped the rest of the burst).
   */
  async fetchEvents(uid: string, limit: number, before?: LiveEventCursor): Promise<HqLiveEventRow[]> {
    let q = this.sb.client.from('hq_live_events').select('*').eq('user_id', uid);
    // `lte` keeps the read on the (user_id, at) index; the `or` alone would walk every newer row.
    if (before) q = q.lte('at', before.at).or(`at.lt."${before.at}",id.lt.${quoted(before.id)}`);
    const { data, error } = await q.order('at', { ascending: false }).order('id', { ascending: false }).limit(limit);
    if (error) throw error;
    return (data ?? []) as HqLiveEventRow[];
  }

  /**
   * The newest `limit` events of these types since `sinceIso`, newest first (the logbook, #896). Read in pages: the API
   * answers with at most {@link API_ROWS} rows, whatever the limit. An event that arrives between two pages moves the
   * rest down by one, so a row that comes twice counts once.
   */
  async fetchEventsOfTypes(uid: string, types: readonly string[], sinceIso: string, limit: number): Promise<HqLiveEventRow[]> {
    const byId = new Map<string, HqLiveEventRow>();
    for (let from = 0; from < limit; from += API_ROWS) {
      const to = Math.min(from + API_ROWS, limit) - 1;
      const { data, error } = await this.sb.client
        .from('hq_live_events')
        .select('id,type,at,data')
        .eq('user_id', uid)
        .in('type', [...types])
        .gte('at', sinceIso)
        .order('at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to);
      if (error) throw error;
      const rows = (data ?? []) as HqLiveEventRow[];
      for (const r of rows) byId.set(r.id, r);
      if (rows.length < to - from + 1) break;
    }
    return [...byId.values()];
  }

  /** Atomic claim: only one tab/device gets `true` for a not yet applied event. */
  async claim(uid: string, id: string, marker: Record<string, unknown>): Promise<boolean> {
    const { data, error } = await this.sb.client
      .from('hq_live_events')
      .update({ applied: marker })
      .eq('user_id', uid)
      .eq('id', id)
      .is('applied', null)
      .select('id');
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  }

  /**
   * Re-claim an event a crashed tab left `{kind:'pending'}`: only when the marker is older than
   * `olderThanIso` (its own `at`), so a claim that is still being worked on is never stolen.
   */
  async reclaimPending(uid: string, id: string, marker: Record<string, unknown>, olderThanIso: string): Promise<boolean> {
    const { data, error } = await this.sb.client
      .from('hq_live_events')
      .update({ applied: marker })
      .eq('user_id', uid)
      .eq('id', id)
      .eq('applied->>kind', 'pending')
      .lt('applied->>at', olderThanIso)
      .select('id');
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  }

  /** Atomic undo claim: only one tab/device gets `true` for a not yet undone event. */
  async claimUndo(uid: string, id: string): Promise<boolean> {
    const { data, error } = await this.sb.client
      .from('hq_live_events')
      .update({ undone: true })
      .eq('user_id', uid)
      .eq('id', id)
      .eq('undone', false)
      .select('id');
    if (error) throw error;
    return (data?.length ?? 0) > 0;
  }

  async patch(uid: string, id: string, patch: { applied?: Record<string, unknown>; undone?: boolean }): Promise<void> {
    const { error } = await this.sb.client.from('hq_live_events').update(patch).eq('user_id', uid).eq('id', id);
    if (error) throw error;
  }

  subscribe(uid: string, cb: LiveSubscription): () => void {
    const client = this.sb.client;
    const filter = `user_id=eq.${uid}`;
    // INSERT and UPDATE only: a DELETE payload is not RLS-filtered and would carry other users' ids.
    const onState = (p: { new: Record<string, unknown> }) => {
      if (p.new && 'state' in p.new) cb.onState(p.new as unknown as HqLiveStateRow);
    };
    const onEvent = (p: { new: Record<string, unknown> }) => {
      if (p.new && 'type' in p.new) cb.onEvent(p.new as unknown as HqLiveEventRow);
    };
    const channel = client
      .channel(`hq-live-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'hq_live_state', filter }, onState)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'hq_live_state', filter }, onState)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'hq_live_events', filter }, onEvent)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'hq_live_events', filter }, onEvent)
      .subscribe((status) => cb.onStatus(status));
    return () => {
      void client.removeChannel(channel);
    };
  }
}
