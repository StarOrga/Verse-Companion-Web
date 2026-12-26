import { AnalyticsService } from '../core/analytics.service';
import { Injectable, computed, inject, signal, Injector } from '@angular/core';
import { logWarn } from '../core/log';
import { SupabaseClientProvider } from '../core/supabase.client';
import {
  FoundUser,
  FriendEdgeRow,
  FriendGraph,
  ReportCategory,
  emptyGraph,
  friendErrorKey,
  groupFriendEdges,
} from './friends.types';

/**
 * Signal store for the friend graph (migration 20260901181500).
 *
 * Every mutation is an RPC, never a table write: the tables carry no
 * INSERT/UPDATE/DELETE policy at all, and the SECURITY DEFINER functions pin
 * the actor to `auth.uid()`. That is also why nothing here passes a
 * "reporter"/"requester" id — the server decides who is acting.
 *
 * `error` (the last action) and `loadError` (the graph) hold an i18n KEY, not a message: the RPCs raise stable one-word
 * codes and `friendErrorKey()` maps them, so no raw SQL text can reach a
 * template.
 */
@Injectable({ providedIn: 'root' })
export class FriendsService {
  private readonly injector = inject(Injector);
  private readonly analytics = inject(AnalyticsService);
  /** Resolved on first use: holding this service (every HQ page does) creates no Supabase client. */
  private get sb(): SupabaseClientProvider {
    return this.injector.get(SupabaseClientProvider);
  }

  readonly graph = signal<FriendGraph>(emptyGraph());
  readonly loading = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly loadError = signal<string | null>(null);
  /** The graph was read at least once for this account: only then does "nobody" mean nobody. */
  readonly loaded = signal(false);

  readonly incomingCount = computed(() => this.graph().incoming.length);
  readonly friendCount = computed(() => this.graph().friends.length);

  /** Counts account changes, so an answer for the previous account is dropped. */
  private epoch = 0;

  /** Another account signed in, or nobody: nothing of the previous one stays (called by AppComponent). */
  reset(): void {
    this.epoch++;
    this.graph.set(emptyGraph());
    this.loading.set(false);
    this.busy.set(false);
    this.error.set(null);
    this.loadError.set(null);
    this.loaded.set(false);
  }

  /** Counts reads: an answer older than the newest one shown is dropped. */
  private reads = 0;
  private shownRead = 0;

  private async read(): Promise<void> {
    const epoch = this.epoch;
    const read = ++this.reads;
    const { data, error } = await this.sb.client.rpc('list_my_friend_edges');
    if (epoch !== this.epoch) return;
    if (error) throw error;
    if (read < this.shownRead) return;
    this.shownRead = read;
    this.graph.set(groupFriendEdges((data ?? []) as FriendEdgeRow[]));
    this.loadError.set(null);
    this.loaded.set(true);
  }

  /** The same read in the background: no loading state, and a failure keeps what is on screen. */
  async refresh(): Promise<void> {
    if (this.loading() || this.busy()) return;
    try {
      await this.read();
    } catch (e) {
      logWarn('friends', 'background refresh failed', e);
    }
  }

  /** Reloads the whole graph in one round trip. */
  async load(): Promise<void> {
    const epoch = this.epoch;
    this.loading.set(true);
    try {
      await this.read();
    } catch (e) {
      if (epoch === this.epoch) this.loadError.set(friendErrorKey(messageOf(e)));
    } finally {
      if (epoch === this.epoch) this.loading.set(false);
    }
  }

  /**
   * Exact-handle lookup. Resolves to `null` for "no such user" AND for
   * "blocked in either direction" — the server answers identically on purpose,
   * so this method cannot become a block detector.
   */
  async findByUsername(handle: string): Promise<FoundUser | null> {
    return this.run(async () => {
      const { data, error } = await this.sb.client.rpc('find_user_by_username', {
        handle: handle.trim(),
      });
      if (error) throw error;
      const rows = (data ?? []) as FoundUser[];
      return rows.length > 0 ? rows[0] : null;
    }, null);
  }

  /** Returns the server's verdict: `pending`, `accepted` (crossed requests) or `already_friends`. */
  async sendRequest(targetId: string): Promise<string | null> {
    const result = await this.run(async () => {
      const { data, error } = await this.sb.client.rpc('send_friend_request', { target: targetId });
      if (error) throw error;
      return (data as string | null) ?? 'pending';
    }, null);
    if (result) await this.load();
    return result;
  }

  async respond(requestId: string, accept: boolean): Promise<boolean> {
    const ok = await this.run(async () => {
      const { error } = await this.sb.client.rpc('respond_friend_request', {
        request_id: requestId,
        accept,
      });
      if (error) throw error;
      return true;
    }, false);
    if (ok && accept) this.analytics.track('social:friend_request_accept');
    if (ok || this.requestGone()) await this.load();
    return ok;
  }

  async withdraw(requestId: string): Promise<boolean> {
    const ok = await this.run(async () => {
      const { error } = await this.sb.client.rpc('withdraw_friend_request', {
        request_id: requestId,
      });
      if (error) throw error;
      return true;
    }, false);
    if (ok || this.requestGone()) await this.load();
    return ok;
  }

  async removeFriend(targetId: string): Promise<boolean> {
    const ok = await this.run(async () => {
      const { error } = await this.sb.client.rpc('remove_friend', { target: targetId });
      if (error) throw error;
      return true;
    }, false);
    if (ok) await this.load();
    return ok;
  }

  async block(targetId: string): Promise<boolean> {
    const ok = await this.run(async () => {
      const { error } = await this.sb.client.rpc('block_user', { target: targetId });
      if (error) throw error;
      return true;
    }, false);
    if (ok) await this.load();
    return ok;
  }

  async unblock(targetId: string): Promise<boolean> {
    const ok = await this.run(async () => {
      const { error } = await this.sb.client.rpc('unblock_user', { target: targetId });
      if (error) throw error;
      return true;
    }, false);
    if (ok) await this.load();
    return ok;
  }

  /** `created` on the first report, `duplicate` when one is already open. */
  async report(targetId: string, category: ReportCategory, reason: string): Promise<string | null> {
    return this.run(async () => {
      const { data, error } = await this.sb.client.rpc('report_user', {
        target: targetId,
        category,
        reason: reason.trim() || null,
      });
      if (error) throw error;
      return (data as string | null) ?? 'created';
    }, null);
  }

  /** The request was withdrawn, answered elsewhere or has expired: its row must not stay. */
  private requestGone(): boolean {
    const key = this.error();
    return key === 'friends.error.requestNotFound' || key === 'friends.error.requestExpired';
  }

  /** Shared busy/error envelope — `fallback` is what a failed call resolves to. */
  private async run<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    const epoch = this.epoch;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await fn();
      return epoch === this.epoch ? result : fallback;
    } catch (e) {
      if (epoch === this.epoch) this.error.set(friendErrorKey(messageOf(e)));
      return fallback;
    } finally {
      if (epoch === this.epoch) this.busy.set(false);
    }
  }
}

function messageOf(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e && typeof e === 'object' && 'message' in e) return String((e as { message: unknown }).message);
  return '';
}
