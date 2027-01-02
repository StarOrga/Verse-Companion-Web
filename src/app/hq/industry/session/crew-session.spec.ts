import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../auth/auth.service';
import { AnalyticsService } from '../../../core/analytics.service';
import { FakeCall, FakeResult, fakeSupabase } from '../../../testing/fake-supabase';
import { WorkOrder, WorkOrderDraft } from '../../mining/data/work-order.types';
import { SalvageRunsService, readWrecks } from '../data/salvage-runs.service';
import { CrewSessionService, crewErrorKey } from './crew-session.service';
import { CrewSessionEntry, CrewSessionMember, CrewSessionState, JobData, crewShares, formatCrewCode, mergeCrewState, readCrewCode } from './crew-session.types';
import { orderMadeOf, orderOfJob } from './session-orders';

const session = (over: Partial<CrewSessionState['session']> = {}): CrewSessionState['session'] => ({
  id: 's1', code: 'ABCD2345', name: 'Night run', kind: 'mining', ownerId: 'u1', einsatzId: 'e1', state: 'open', shareMode: 'role', revision: 3, createdAt: '2027-01-01T10:00:00Z', changedAt: '2027-01-01T10:00:00Z', ...over,
});
const member = (userId: string, over: Partial<CrewSessionMember> = {}): CrewSessionMember => ({ userId, name: userId.toUpperCase(), role: 'miner', shares: 1, joinedAt: '2027-01-01T10:00:00Z', leftAt: null, ...over });
const job: JobData = { refineryId: 'arc-l1', methodId: null, startedAt: '2027-01-01T11:00:00.000Z', minutes: 84, fee: null, lines: [{ materialId: 'gold', scu: 4.5, quality: null }, { materialId: 'cm-rubble', scu: 1, quality: null }] };
const entry = (id: string, over: Partial<CrewSessionEntry> = {}): CrewSessionEntry => ({ id, type: 'job', data: job, authorId: 'u2', doneAt: null, deletedAt: null, changedAt: '2027-01-01T11:00:00Z', revision: 1, ...over } as CrewSessionEntry);

describe('crew session rules', () => {
  it('reads a code out of what people paste', () => {
    for (const t of ['ABCD2345', 'abcd-2345', ' AB CD 23 45 ', 'https://x.test/hq/session#ABCD2345']) expect(readCrewCode(t)).toBe('ABCD2345');
    for (const t of ['', 'ABCD234', 'ABCD234O', 'ABCD23456', null]) expect(readCrewCode(t)).toBeNull();
    expect(formatCrewCode('ABCD2345')).toBe('ABCD-2345');
  });
  it('shares by head, role or units, and nothing to who left', () => {
    const crew = [member('u1', { role: 'pilot' }), member('u2', { role: 'scout', shares: 3 }), member('u3', { leftAt: '2027-01-01T12:00:00Z', shares: 9 })];
    expect([...crewShares(crew, 'equal').values()]).toEqual([0.5, 0.5]);
    expect(crewShares(crew, 'role').get('u1')).toBeCloseTo(1.25 / 2);
    expect(crewShares(crew, 'custom').get('u2')).toBe(0.75);
    expect(crewShares(crew, 'custom').has('u3')).toBe(false);
    expect([...crewShares([member('u1', { shares: 0 })], 'custom').values()]).toEqual([0]);
  });
  it('merges what changed: replaced in place, deleted gone, another session starts new', () => {
    const before: CrewSessionState = { session: session(), members: [], entries: [entry('a'), entry('b')] };
    const next = mergeCrewState(before, { session: session({ revision: 5 }), members: [member('u1')], entries: [entry('a', { revision: 4 }), entry('b', { deletedAt: 'x' }), entry('c')] });
    expect(next.entries.map((e) => [e.id, e.revision])).toEqual([['a', 4], ['c', 1]]);
    expect(mergeCrewState(before, { session: session({ id: 's2' }), members: [], entries: [] }).entries).toEqual([]);
  });
});

describe('from a session to the payout', () => {
  const base: WorkOrderDraft = {
    kind: 'ship', name: '', status: 'refining', einsatzId: null, crew: [{ id: 'me', name: '', userId: null, isOwner: true, role: 'pilot', shares: 1, paid: false, payout: 0 }], lines: [], expenses: [], refineryId: null,
    methodId: null, refineStartedAt: null, refineMinutes: 0, refineFee: 0, refineFeeTyped: false, refineMinutesTyped: false, shareMode: 'equal', shortfallRule: 'reimburse', saleEstimate: 0, soldFor: null,
  };
  const state: CrewSessionState = { session: session(), members: [member('u1', { role: 'refiner' }), member('u2'), member('u3', { name: '' }), member('u4', { leftAt: 'x' })], entries: [] };

  it('takes crew, roles, split, operation and run time along', () => {
    const o = orderOfJob(state, job, base, new Set(['u2']), [], () => ({ price: 1000 }));
    expect(o.crew.map((c) => [c.name, c.userId, c.isOwner, c.role])).toEqual([['', null, true, 'refiner'], ['U2', 'u2', false, 'miner'], ['–', null, false, 'miner']]);
    expect(o).toMatchObject({ name: 'Night run', einsatzId: 'e1', shareMode: 'role', status: 'refining', refineryId: 'arc-l1', refineStartedAt: job.startedAt, refineMinutes: 84, refineMinutesTyped: true, refineFeeTyped: false });
    expect(o.lines).toEqual([{ materialId: 'gold', qty: 4.5 }]);
    expect(o.saleEstimate).toBeGreaterThan(0);
  });
  it('finds the order that was made of a job already', () => {
    const made = { id: 'o1', refineryId: 'arc-l1', refineStartedAt: '2027-01-01T12:00:00+01:00' } as WorkOrder;
    expect(orderMadeOf(job, [made])).toBe(made);
    expect(orderMadeOf({ ...job, refineryId: 'hur-l1' }, [made])).toBeNull();
  });
});

describe('CrewSessionService and SalvageRunsService', () => {
  let answers: Record<string, (args: Record<string, unknown>) => FakeResult>;
  let events: unknown[][];
  let fake: ReturnType<typeof fakeSupabase>;
  const user = signal<{ id: string } | null>({ id: 'u1' });
  const sent = (name: string) => fake.calls.filter((c: FakeCall) => c.target === name).map((c) => c.args);

  beforeEach(() => {
    events = [];
    answers = {};
    user.set({ id: 'u1' });
    fake = fakeSupabase({ answer: (c) => answers[c.target]?.((c.args ?? {}) as Record<string, unknown>) ?? { data: { ok: false, error: 'not-found' } } });
    TestBed.configureTestingModule({
      providers: [fake.provider, { provide: AuthService, useValue: { user } }, { provide: AnalyticsService, useValue: { track: (...a: unknown[]) => events.push(a) } }],
    });
  });

  it('asks only for what changed, keeps the state on a failed read and drops it when the reader is out', async () => {
    const svc = TestBed.inject(CrewSessionService);
    answers['crew_session_state'] = () => ({ data: { ok: true, session: session(), members: [member('u1')], entries: [entry('a')] } });
    expect(await svc.refresh('s1')).toBeNull();
    answers['crew_session_state'] = () => ({ data: { ok: true, session: session({ revision: 4 }), members: [member('u1')], entries: [] } });
    await svc.refresh('s1');
    expect(sent('crew_session_state')).toEqual([{ p_id: 's1', p_since: 0 }, { p_id: 's1', p_since: 3 }]);
    expect(svc.stateOf('s1')?.entries.length).toBe(1);
    expect(svc.jobs()).toMatchObject([{ id: 'a', sessionId: 's1', done: false, refineryId: 'arc-l1' }]);

    answers['crew_session_state'] = () => ({ error: { message: 'boom' } });
    expect(await svc.refresh('s1')).toMatch(/^errors\./);
    expect(svc.stateOf('s1')).not.toBeNull();
    answers['crew_session_state'] = () => ({ data: { ok: false, error: 'not-a-member' } });
    expect(await svc.refresh('s1')).toBe('errors.crewSession.not-a-member');
    expect(svc.stateOf('s1')).toBeNull();
  });

  it('names a refusal and sends nothing but the kind of an entry to the statistics', async () => {
    const svc = TestBed.inject(CrewSessionService);
    expect(await svc.join('ABCD2345')).toBeNull();
    expect(svc.actionError()).toBe('errors.crewSession.not-found');
    expect(crewErrorKey('something new')).toBe('errors.generic');
    answers['crew_session_put'] = () => ({ data: { ok: true } });
    await svc.put('s1', { type: 'rock', data: { signal: 7170, mass: null, resistance: null, instability: null, materialId: 'gold', rocks: 2, note: 'secret' } }, 'id1');
    expect(events).toEqual([['hq:crew_session_update', { type: 'rock' }]]);
  });

  it('forgets everything with the account', async () => {
    const svc = TestBed.inject(CrewSessionService);
    answers['crew_session_mine'] = () => ({ data: { ok: true, sessions: [session()] } });
    await svc.loadMine();
    expect(svc.mine().length).toBe(1);
    user.set(null);
    TestBed.tick();
    expect([svc.mine().length, svc.mineState()]).toEqual([0, 'idle']);
  });

  it('keeps the run log in step with what was stored', async () => {
    const svc = TestBed.inject(SalvageRunsService);
    answers['hq_salvage_runs'] = () => ({ data: [{ id: 'r1', started_at: '2027-01-01T10:00:00Z', ended_at: null, ship_class: null, wrecks: [{ id: 'w', rmcScu: -1, cmScu: 2 }, 7], auec: null }] });
    await svc.load();
    expect(svc.runs()[0].wrecks).toEqual([{ id: 'w', shipClass: null, label: '', rmcScu: null, cmScu: 2, partsAuec: null }]);
    answers['hq_salvage_runs'] = () => ({ error: { message: 'row limit reached' } });
    expect(await svc.start(null)).toBe(false);
    expect([svc.saveError(), svc.runs().length]).toEqual(['errors.salvageRun.limit', 1]);
    answers['hq_salvage_runs'] = () => ({});
    expect(await svc.start('DRAK_Vulture')).toBe(true);
    expect(svc.runs()[0]).toMatchObject({ shipClass: 'DRAK_Vulture', endedAt: null });
    expect(readWrecks('x')).toEqual([]);
  });
});
