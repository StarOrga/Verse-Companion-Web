import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { type FakeResult, fakeSupabase } from '../../testing/fake-supabase';
import { UserEventStateService } from '../events/user-event-state.service';
import { SammlungService } from '../nachschub/sammlung.service';
import { HqAppConnectionService } from '../now/hq-app-connection.service';
import { HqSpotsService } from '../spots/hq-spots.service';
import { HqStartInsightsService } from '../start/hq-start-insights.service';
import { spotPlaceId, isKnownSpotPlace } from '../stock/hq-spot-places';
import { HqInventoryService } from './hq-inventory.service';
import { HqStatsService } from './hq-stats.service';

const AT = '2026-11-01T10:00:00+00:00';
const eventRow = (status: string) => ({ user_id: 'u1', event_id: 'ev', status, progress: {}, claimed: {}, updated_at: AT });

/** What u1 has on the server; u2 has nothing. */
const ROWS: Record<string, unknown> = {
  user_spots: [{ id: 's1', name: 'Hideout', system_code: null, parent_body: null, note: '', created_at: AT, updated_at: AT }],
  user_event_state: [eventRow('done')],
  user_news_collected: [{ news_id: 'n1' }],
  wallpaper_votes: [{ image_id: 'w1' }],
  hq_stats: { missions: { total: 7, series: [] } },
};

describe('another account in the same tab', () => {
  let user: ReturnType<typeof signal<{ id: string } | null>>;
  let gate: (target: string) => Promise<void> | null;

  beforeEach(() => {
    user = signal<{ id: string } | null>({ id: 'u1' });
    gate = () => null;
    const fake = fakeSupabase({
      answer: async (call): Promise<FakeResult> => {
        const data = user()?.id === 'u1' ? (ROWS[call.target] ?? []) : call.op === 'rpc' ? {} : [];
        await gate(call.target);
        return { data };
      },
    });
    TestBed.configureTestingModule({
      providers: [
        fake.provider,
        provideTranslateService(),
        { provide: AuthService, useValue: { user } },
        { provide: HqInventoryService, useValue: { items: signal([]) } },
        { provide: HqAppConnectionService, useValue: { gameLive: signal(false) } },
      ],
    });
  });

  it('sees nothing of the one before: spots, events, collection, statistics, insights', async () => {
    const spots = TestBed.inject(HqSpotsService);
    const events = TestBed.inject(UserEventStateService);
    const collection = TestBed.inject(SammlungService);
    const stats = TestBed.inject(HqStatsService);
    const insights = TestBed.inject(HqStartInsightsService);
    TestBed.tick();
    await Promise.all([spots.load(), events.load(), collection.load(), stats.load(), insights.load()]);
    expect([spots.spots().length, events.done().length, collection.news().size, collection.gallery().size, stats.stats()?.missions.total, insights.loaded()]).toEqual([1, 1, 1, 1, 7, true]);
    expect(isKnownSpotPlace(spotPlaceId('s1'))).toBe(true);

    user.set({ id: 'u2' });
    TestBed.tick();
    expect([spots.spots().length, events.done().length, collection.news().size, collection.gallery().size, stats.stats(), insights.loaded()]).toEqual([0, 0, 0, 0, null, false]);
    expect([spots.loaded(), events.loaded(), collection.loaded()]).toEqual([false, false, false]);
    expect(isKnownSpotPlace(spotPlaceId('s1'))).toBe(false);
  });

  it('an answer that arrives after the switch is dropped', async () => {
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    gate = () => wait;
    const spots = TestBed.inject(HqSpotsService);
    const events = TestBed.inject(UserEventStateService);
    const stats = TestBed.inject(HqStatsService);
    TestBed.tick();
    const late = Promise.all([spots.load(), events.load(), stats.load()]);
    user.set({ id: 'u2' });
    TestBed.tick();
    open();
    await late;
    expect([spots.spots().length, events.done().length, stats.stats()]).toEqual([0, 0, null]);
  });
});

describe('UserEventStateService: a poll and a write at once', () => {
  it('a read that started before the write does not bring the old state back', async () => {
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    const fake = fakeSupabase({
      answer: async (call) => {
        if (call.op === 'rpc') return { data: eventRow('done') };
        await wait;
        return { data: [eventRow('open')] };
      },
    });
    TestBed.configureTestingModule({ providers: [fake.provider, { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } }] });
    const svc = TestBed.inject(UserEventStateService);
    const poll = svc.load();
    expect(await svc.setStatus('ev', 'done')).toBe(true);
    open();
    await poll;
    expect(svc.stateOf('ev').status).toBe('done');
  });
});
