import { DestroyRef, Injectable, NgZone, inject } from '@angular/core';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { logWarn } from '../../core/log';
import { SupabaseClientProvider } from '../../core/supabase.client';

/** Quiet window after the last change before the listeners re-read (a routine run writes in bursts). */
export const FEEDBACK_LIVE_DEBOUNCE_MS = 400;

/** The tables whose changes make a board re-read. Both are in `supabase_realtime` (migration 20261216120000). */
export const FEEDBACK_LIVE_TABLES = ['admin_feedback', 'admin_feedback_messages'] as const;

/**
 * One live source for every admin view of the feedback board (admin feedback #475): the Feedback-Board
 * page, its docked panel and the beta "Feedback am Ort" dock all register here, and ONE Realtime channel
 * on `admin_feedback` + `admin_feedback_messages` tells them when anything changed — from another tab,
 * the dock, the routine or a second admin. The payload is never read (a DELETE payload is not
 * RLS-filtered); a listener just re-reads through its own RLS-guarded delta read.
 *
 * The channel opens with the first listener and closes with the last. Bursts collapse into one call
 * after {@link FEEDBACK_LIVE_DEBOUNCE_MS}. A channel that comes back after an error, and a tab that
 * becomes visible again, also notify once, so whatever the socket missed is caught up.
 */
@Injectable({ providedIn: 'root' })
export class FeedbackLiveService {
  private readonly sb = inject(SupabaseClientProvider);
  private readonly zone = inject(NgZone);

  private readonly listeners = new Set<() => void>();
  private channel: RealtimeChannel | null = null;
  private client: SupabaseClient | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** The channel was subscribed once and then dropped: the next SUBSCRIBED catches up. */
  private dropped = false;
  private readonly onVisible = (): void => {
    if (typeof document !== 'undefined' && !document.hidden) this.notify();
  };

  /** Listen for changes; the returned function (or the given DestroyRef) stops listening. */
  watch(onChange: () => void, destroyRef?: DestroyRef): () => void {
    const listener = (): void => onChange();
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.open();
    let stopped = false;
    const stop = (): void => {
      if (stopped) return;
      stopped = true;
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.close();
    };
    destroyRef?.onDestroy(stop);
    return stop;
  }

  private open(): void {
    const client = this.sb.client;
    this.client = client;
    this.dropped = false;
    const onChange = (): void => this.notify();
    // A client without Realtime (a stub): the views keep their own polling, silently.
    if (typeof (client as Partial<SupabaseClient>).channel !== 'function') return;
    let channel: RealtimeChannel;
    try {
      channel = client.channel(`admin-feedback-live-${Math.random().toString(36).slice(2, 10)}`);
    } catch (err) {
      logWarn('feedback-live', 'realtime unavailable', { err });
      return;
    }
    for (const table of FEEDBACK_LIVE_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, onChange);
    }
    this.channel = channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        if (this.dropped) {
          this.dropped = false;
          this.notify();
        }
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        this.dropped = true;
        logWarn('feedback-live', 'realtime channel dropped', { status });
      }
    });
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisible);
  }

  private close(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisible);
    const { channel, client } = this;
    this.channel = null;
    this.client = null;
    if (channel && client) void client.removeChannel(channel);
  }

  private notify(): void {
    if (this.listeners.size === 0) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.zone.run(() => {
        for (const listener of [...this.listeners]) {
          try {
            listener();
          } catch (err) {
            logWarn('feedback-live', 'listener failed', { err });
          }
        }
      });
    }, FEEDBACK_LIVE_DEBOUNCE_MS);
  }
}
