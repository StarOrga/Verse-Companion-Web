import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { HangarService } from '../../hangar/hangar.service';
import { NewsService } from '../../news/news.service';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { HqInventoryService } from '../data/hq-inventory.service';
import type { Nachschub } from '../nachschub/nachschub.model';
import { NachschubService } from '../nachschub/nachschub.service';
import { HqLiveService } from '../now/hq-live.service';
import type { EventRow } from './event-logic';
import { EventHqService } from './event-hq.service';
import { normalizeSheet } from './event-sheet';
import { EventSheetService } from './event-sheet.service';
import { UserEventStateService } from './user-event-state.service';

const field = (value: unknown) => ({ value, confidence: 1, source: 'admin', review: 'approved' });

const event: EventRow = {
  id: 'ev', name: 'Ev', startDate: '2000-01-01', endDate: '2999-12-31', dateStatus: 'confirmed', status: 'scheduled', hidden: false, freeFly: false,
  sheet: normalizeSheet({ schema: 1, fields: { area: field({ kind: 'places', systems: ['stanton'], places: ['lorville'] }), venues: field(['verse']) } }),
};
const n: Nachschub = { id: 'n', name: 'N', status: 'active', slot: 1, snapshot: {}, createdAt: '2026-11-02', archivedAt: null, type: 'event', eventId: 'ev' };

describe('EventHqService offer freshness (F9)', () => {
  const state = signal<Record<string, unknown> | null>(null);

  beforeEach(() => {
    state.set({ location: { system: 'Stanton', place: 'Lorville' }, presence: { gameRunning: true, at: new Date().toISOString() } });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user: () => null } },
        { provide: EventSheetService, useValue: { events: signal([event]), byId: signal(new Map([['ev', event]])), loaded: signal(true), error: signal(null), load: () => Promise.resolve() } },
        { provide: UserEventStateService, useValue: { states: signal(new Map()), done: signal([]), loaded: signal(true), error: signal(null), stateOf: () => ({ status: 'open', progress: {}, claimed: {} }) } },
        { provide: NewsService, useValue: { patchLines: () => [] } },
        { provide: NachschubService, useValue: { active: () => [n], packages: signal([n]), loaded: signal(true) } },
        { provide: HqEinsatzService, useValue: { ofPackage: () => [], ready: signal(false) } },
        { provide: HqInventoryService, useValue: {} },
        { provide: HangarService, useValue: {} },
        { provide: HqLiveService, useValue: { state, events: signal([]) } },
      ],
    });
  });

  it('offers while the life sign is fresh and withdraws once it is stale', () => {
    const svc = TestBed.inject(EventHqService);
    const now = Date.now();
    state.set({ location: { system: 'Stanton', place: 'Lorville' }, presence: { gameRunning: true, at: new Date(now).toISOString() } });
    expect(svc.offer(null, null, now)?.nachschubId).toBe('n');
    // Same state object, ten minutes later: the life sign is stale, so there is no offer any more.
    expect(svc.offer(null, null, now + 10 * 60 * 1000)).toBeNull();
  });

  it('no app signal, no offer', () => {
    const svc = TestBed.inject(EventHqService);
    state.set(null);
    expect(svc.offer(null, null, Date.now())).toBeNull();
  });
});

describe('EventHqService claim / resume / end pass', () => {
  const reward = { id: 'r1', name: 'Reward', className: 'ITEM_X' } as never;
  const invError = signal<string | null>(null);

  function setup(opts: { addStock: boolean; loaded?: boolean; nsLoaded?: boolean; user?: { id: string } | null }) {
    const claim = vi.fn().mockResolvedValue(true);
    const fulfil = vi.fn().mockResolvedValue(undefined);
    const reload = vi.fn().mockResolvedValue(true);
    const applyEventEnds = vi.fn().mockResolvedValue(undefined);
    const user = signal<{ id: string } | null>(opts.user ?? null);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        { provide: EventSheetService, useValue: { events: signal([event]), byId: signal(new Map([['ev', event]])), loaded: signal(opts.loaded ?? true), error: signal(null), load: () => Promise.resolve() } },
        { provide: UserEventStateService, useValue: { states: signal(new Map()), done: signal([]), loaded: signal(true), error: signal(null), stateOf: () => ({ status: 'open', progress: {}, claimed: {} }), claim, setStatus: vi.fn().mockResolvedValue(true), load: () => Promise.resolve() } },
        { provide: NewsService, useValue: { patchLines: () => [] } },
        { provide: NachschubService, useValue: { active: () => [n], packages: signal([n]), loaded: signal(opts.nsLoaded ?? true), fulfilEventReward: fulfil, reload, update: vi.fn().mockResolvedValue(true), ensureLoaded: () => Promise.resolve(), applyEventEnds } },
        { provide: HqEinsatzService, useValue: { ofPackage: () => [], ready: signal(true) } },
        { provide: HqInventoryService, useValue: { addStock: () => Promise.resolve(opts.addStock), error: invError } },
        { provide: HangarService, useValue: { error: signal(null) } },
        { provide: HqLiveService, useValue: { state: signal(null), events: signal([]) } },
      ],
    });
    return { svc: TestBed.inject(EventHqService), claim, fulfil, reload, applyEventEnds, user };
  }

  it('a failed Bestand write re-reports the claim as not stored and keeps the dialog open', async () => {
    invError.set('errors.hq.inventory.add');
    const { svc, claim, fulfil } = setup({ addStock: false });
    expect(await svc.claim('ev', reward, 'ingame', true, false)).toBe(false);
    expect(claim).toHaveBeenCalledTimes(2);
    expect(claim.mock.calls[1][3]).toBe(false);
    expect(fulfil).not.toHaveBeenCalled();
    expect(svc.claimError()).toBe('errors.hq.inventory.add');
  });

  it('a stored claim fulfils the wishlist once', async () => {
    const { svc, claim, fulfil } = setup({ addStock: true });
    expect(await svc.claim('ev', reward, 'ingame', true, false)).toBe(true);
    expect(claim).toHaveBeenCalledTimes(1);
    expect(fulfil).toHaveBeenCalled();
  });

  /** The state service as it behaves: a report is what the next read returns. */
  function claims(add: (origin: string) => boolean) {
    const env = setup({ addStock: true });
    const state = { status: 'open', progress: {}, claimed: {} as Record<string, unknown> };
    let up = true;
    const states = TestBed.inject(UserEventStateService) as unknown as { stateOf: () => unknown };
    states.stateOf = () => state;
    env.claim.mockImplementation(async (_e: string, id: string, channel: string, stored: boolean) => {
      if (up) state.claimed[id] = { channel, stored, at: '', by: 'user' };
      return up;
    });
    const stored: string[] = [];
    const inv = TestBed.inject(HqInventoryService) as unknown as { addStock: (...a: unknown[]) => Promise<boolean> };
    inv.addStock = async (...a) => {
      const origin = a[5] as string;
      if (!add(origin)) return false;
      stored.push(`${String(a[1])}:${String(a[4])}:${origin}`);
      return true;
    };
    return { ...env, state, stored, server: (v: boolean) => (up = v) };
  }

  it('"both" that failed halfway stores only the missing half on the retry', async () => {
    let up = false;
    const c = claims((o) => up || o === 'pledge');
    expect(await c.svc.claim('ev', reward, 'both', true, false)).toBe(false);
    expect(c.state.claimed['r1']).toEqual(expect.objectContaining({ channel: 'pledge', stored: true }));
    expect(c.svc.settledClaims('ev')).toEqual({});
    up = true;
    expect(await c.svc.claim('ev', reward, 'both', true, false)).toBe(true);
    expect(c.stored).toEqual(['Reward:ITEM_X:pledge', 'Reward:ITEM_X:ingame']);
    expect(c.state.claimed['r1']).toEqual(expect.objectContaining({ channel: 'both', stored: true }));
    expect(c.fulfil.mock.calls.map((x) => x[1])).toEqual([1, 1]);
    expect(Object.keys(c.svc.settledClaims('ev'))).toEqual(['r1']);
  });

  it('a ship that is in the Hangar counts as stored although its origin could not be written', async () => {
    const c = claims(() => true);
    const ships: { id: string; status: string; qty: number }[] = [];
    Object.assign(TestBed.inject(HangarService), {
      shipByClassName: () => ships[0],
      addShip: async () => (ships.push({ id: 's', status: 'owned', qty: 1 }), ships[0]),
      updateShip: async (_id: string, patch: { qty?: number }) => {
        if (!patch.qty) return false;
        ships[0].qty = patch.qty;
        return true;
      },
    });
    expect(await c.svc.claim('ev', reward, 'ingame', true, true)).toBe(true);
    expect(await c.svc.claim('ev', reward, 'ingame', true, true)).toBe(true);
    expect(ships).toEqual([{ id: 's', status: 'owned', qty: 1 }]);
  });

  it('a claim that failed and is then confirmed without storing is settled', async () => {
    const c = claims(() => false);
    expect(await c.svc.claim('ev', reward, 'ingame', true, false)).toBe(false);
    expect(c.svc.settledClaims('ev')).toEqual({});
    expect(await c.svc.claim('ev', reward, 'ingame', false, false)).toBe(true);
    expect(Object.keys(c.svc.settledClaims('ev'))).toEqual(['r1']);
  });

  it('nothing landed and the correction failed too: the retry still stores it', async () => {
    let up = false;
    const c = claims(() => {
      c.server(up);
      return up;
    });
    expect(await c.svc.claim('ev', reward, 'ingame', true, false)).toBe(false);
    expect(c.state.claimed['r1']).toEqual(expect.objectContaining({ stored: true }));
    up = true;
    c.server(true);
    expect(await c.svc.claim('ev', reward, 'ingame', true, false)).toBe(true);
    expect(c.stored).toEqual(['Reward:ITEM_X:ingame']);
  });

  it('a reward without a class is stored by its name; a ship without one is recorded as not stored', async () => {
    const c = claims(() => true);
    const bare = { id: 'r2', name: 'Medal', className: null } as never;
    expect(await c.svc.claim('ev', bare, 'ingame', true, false)).toBe(true);
    expect(c.stored).toEqual(['Medal:null:ingame']);
    const ship = { id: 'r3', name: 'Ship', className: null } as never;
    expect(await c.svc.claim('ev', ship, 'ingame', true, true)).toBe(true);
    expect(c.state.claimed['r3']).toEqual(expect.objectContaining({ stored: false }));
  });

  it('resume reloads the Nachschuebe before it looks for a free slot', async () => {
    const { svc, reload } = setup({ addStock: true });
    await svc.resume('n');
    expect(reload).toHaveBeenCalled();
  });

  it('end pass runs per user and not after a failed load', async () => {
    const failed = setup({ addStock: true, loaded: false, user: { id: 'a' } });
    failed.svc.ensure();
    await new Promise((r) => setTimeout(r, 0));
    TestBed.tick();
    expect(failed.applyEventEnds).not.toHaveBeenCalled();
  });

  it('end pass waits for the Nachschub list too (a failed list load does not use it up)', async () => {
    const failed = setup({ addStock: true, nsLoaded: false, user: { id: 'a' } });
    failed.svc.ensure();
    await new Promise((r) => setTimeout(r, 0));
    TestBed.tick();
    expect(failed.applyEventEnds).not.toHaveBeenCalled();
  });
});
