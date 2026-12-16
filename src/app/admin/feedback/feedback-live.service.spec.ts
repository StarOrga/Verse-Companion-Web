import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { FEEDBACK_LIVE_DEBOUNCE_MS, FEEDBACK_LIVE_TABLES, FeedbackLiveService } from './feedback-live.service';

type Handler = () => void;
type StatusCb = (status: string) => void;

function fakeClient() {
  const handlers: { table: string; event: string; cb: Handler }[] = [];
  let statusCb: StatusCb | null = null;
  const channel = {
    on: vi.fn((_kind: string, filter: { table: string; event: string }, cb: Handler) => {
      handlers.push({ table: filter.table, event: filter.event, cb });
      return channel;
    }),
    subscribe: vi.fn((cb: StatusCb) => {
      statusCb = cb;
      return channel;
    }),
  };
  const client = {
    channel: vi.fn(() => channel),
    removeChannel: vi.fn(() => Promise.resolve('ok')),
  };
  return {
    client,
    channel,
    handlers,
    fire: (table: string) => handlers.filter((h) => h.table === table).forEach((h) => h.cb()),
    status: (s: string) => statusCb?.(s),
  };
}

describe('FeedbackLiveService', () => {
  let fake: ReturnType<typeof fakeClient>;
  let live: FeedbackLiveService;

  beforeEach(() => {
    vi.useFakeTimers();
    fake = fakeClient();
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseClientProvider, useValue: { client: fake.client } }],
    });
    live = TestBed.inject(FeedbackLiveService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens one channel for every listener, on both tables, and closes it with the last', () => {
    const stopA = live.watch(() => undefined);
    const stopB = live.watch(() => undefined);
    expect(fake.client.channel).toHaveBeenCalledTimes(1);
    expect(fake.handlers.map((h) => h.table).sort()).toEqual([...FEEDBACK_LIVE_TABLES].sort());
    expect(fake.handlers.every((h) => h.event === '*')).toBe(true);

    stopA();
    expect(fake.client.removeChannel).not.toHaveBeenCalled();
    stopB();
    stopB();
    expect(fake.client.removeChannel).toHaveBeenCalledTimes(1);
  });

  it('collapses a burst of changes into one call per listener', () => {
    const a = vi.fn();
    const b = vi.fn();
    live.watch(a);
    live.watch(b);
    fake.fire('admin_feedback');
    fake.fire('admin_feedback_messages');
    fake.fire('admin_feedback');
    expect(a).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FEEDBACK_LIVE_DEBOUNCE_MS);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('drops a pending call when the last listener leaves', () => {
    const a = vi.fn();
    const stop = live.watch(a);
    fake.fire('admin_feedback');
    stop();
    vi.advanceTimersByTime(FEEDBACK_LIVE_DEBOUNCE_MS * 2);
    expect(a).not.toHaveBeenCalled();
  });

  it('catches up once when the channel comes back after an error, not on the first subscribe', () => {
    const a = vi.fn();
    live.watch(a);
    fake.status('SUBSCRIBED');
    vi.advanceTimersByTime(FEEDBACK_LIVE_DEBOUNCE_MS);
    expect(a).not.toHaveBeenCalled();
    fake.status('CHANNEL_ERROR');
    fake.status('SUBSCRIBED');
    vi.advanceTimersByTime(FEEDBACK_LIVE_DEBOUNCE_MS);
    expect(a).toHaveBeenCalledTimes(1);
  });

  it('keeps the other listeners running when one throws', () => {
    const bad = vi.fn(() => {
      throw new Error('boom');
    });
    const good = vi.fn();
    live.watch(bad);
    live.watch(good);
    fake.fire('admin_feedback');
    vi.advanceTimersByTime(FEEDBACK_LIVE_DEBOUNCE_MS);
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('stays quiet without Realtime (a stub client)', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseClientProvider, useValue: { client: {} } }],
    });
    const stubbed = TestBed.inject(FeedbackLiveService);
    const stop = stubbed.watch(() => undefined);
    expect(() => stop()).not.toThrow();
  });
});
