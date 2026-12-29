import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { FakeCall, FakeResult, chainArgs, fakeSupabase } from '../../testing/fake-supabase';
import type { HqEinsatzRow, HqEinsatzStepRow } from './hq-db.types';
import { EINSATZ_CACHE_KEY, HqEinsatzService, NewEinsatz, STEPS_ID_CHUNK, einsatzBadge, einsatzCacheKey, missionStep, EINSATZ_STEPS_MAX } from './hq-einsatz.service';

const steps: NewEinsatz['steps'] = [
  { kind: 'buy', label: 'S3 Repeater', location: 'Lorville', system: 'Stanton', className: 'REP_S3', qty: 1, supplyId: 's1', missionRef: null },
  { kind: 'mission', label: 'Bounty v3', location: 'Port Olisar', system: 'Stanton', className: null, qty: null, supplyId: null, missionRef: 'bounty-v3' },
  { kind: 'transport', label: 'Back home', location: null, system: null, className: null, qty: null, supplyId: null, missionRef: null },
];

describe('HqEinsatzService', () => {
  let einsaetze: HqEinsatzRow[];
  let stepRows: HqEinsatzStepRow[];
  let fake: ReturnType<typeof fakeSupabase>;

  const answer = (call: FakeCall): FakeResult => {
    const up = chainArgs(call, 'upsert');
    if (call.op === 'rpc' && call.target === 'hq_replace_einsatz_steps') {
      const a = call.args as { p_einsatz_id: string; p_steps: Partial<HqEinsatzStepRow>[] };
      stepRows = stepRows.filter((s) => s.einsatz_id !== a.p_einsatz_id);
      for (const r of a.p_steps) stepRows.push({ ...r, einsatz_id: a.p_einsatz_id } as HqEinsatzStepRow);
      return {};
    }
    if (call.target === 'hq_einsaetze') {
      if (up && failPush) return { error: { message: 'permission denied', code: '42501' } };
      const ids = chainArgs(call, 'in');
      if (ids) return { data: einsaetze.filter((e) => (ids[1] as string[]).includes(e.id)) };
      if (up) {
        if (rejectIds.size) {
          const rows = (up[0] as HqEinsatzRow[]).filter((r) => !rejectIds.has(r.id));
          return { data: rows.map((r) => ({ id: r.id })) };
        }
        for (const r of up[0] as HqEinsatzRow[]) {
          const i = einsaetze.findIndex((e) => e.id === r.id);
          const row = { ...r, synced_at: new Date().toISOString() } as HqEinsatzRow;
          if (i >= 0) einsaetze[i] = row;
          else einsaetze.push(row);
        }
        return { data: (up[0] as HqEinsatzRow[]).map((r) => ({ id: r.id })) };
      }
      return { data: einsaetze };
    }
    if (call.target === 'hq_einsatz_steps') {
      const ids = chainArgs(call, 'in')?.[1] as string[] | undefined;
      const range = chainArgs(call, 'range') as [number, number] | undefined;
      const all = stepRows
        .filter((s) => !ids || ids.includes(s.einsatz_id))
        .sort((a, b) => a.einsatz_id.localeCompare(b.einsatz_id) || a.ord - b.ord);
      if (truncateSteps) return { data: range && range[0] >= 10 ? [] : all.slice(0, 10), count: all.length };
      return { data: range ? all.slice(range[0], range[1] + 1) : all, count: all.length };
    }
    return {};
  };

  let rejectIds: Set<string>;
  let truncateSteps = false;
  let failPush = false;
  const user = signal<{ id: string } | null>({ id: 'u1' });

  function make(): HqEinsatzService {
    TestBed.resetTestingModule();
    fake = fakeSupabase({ answer });
    TestBed.configureTestingModule({ providers: [fake.provider, { provide: AuthService, useValue: { user } }] });
    const s = TestBed.inject(HqEinsatzService);
    TestBed.flushEffects();
    return s;
  }

  function clearStorage(): void {
    localStorage.removeItem(EINSATZ_CACHE_KEY);
    localStorage.removeItem(einsatzCacheKey('u1'));
    localStorage.removeItem(einsatzCacheKey('u2'));
  }

  beforeEach(() => {
    einsaetze = [];
    stepRows = [];
    rejectIds = new Set();
    truncateSteps = false;
    failPush = false;
    user.set({ id: 'u1' });
    clearStorage();
  });
  afterEach(clearStorage);

  it('computes the badge: one step = Einsatz, two or more = Einsatz xN', () => {
    expect(einsatzBadge({ steps: steps.slice(0, 1) as never })).toEqual({ multi: false, n: 1 });
    expect(einsatzBadge({ steps: steps as never })).toEqual({ multi: true, n: 3 });
  });

  it('runs one more pass for everybody who asks while one is running, and that pass has their edits', async () => {
    const s = make();
    const first = s.sync();
    s.create({ title: 'Pembroke run', steps });
    await Promise.all([first, ...Array.from({ length: 5 }, () => s.sync())]);
    const reads = () => fake.calls.filter((c) => c.target === 'hq_einsaetze' && !chainArgs(c, 'upsert')).length;
    // The sign-in pass and the shared one behind it.
    expect(reads()).toBe(2);
    expect(einsaetze.map((e) => e.title)).toEqual(['Pembroke run']);
    // The shared pass is spent: the next call reads again.
    await s.sync();
    expect(reads()).toBe(3);
  });

  it('creates an Einsatz with ordered steps and refuses an empty one', () => {
    const s = make();
    expect(s.create({ title: '  ', steps })).toBeNull();
    expect(s.create({ title: 'Pembroke', steps: [] })).toBeNull();
    const e = s.create({ title: 'Pembroke run', steps })!;
    expect(e.steps.map((x) => x.ord)).toEqual([0, 1, 2]);
    expect(einsatzBadge(e).n).toBe(3);
    expect(s.upcoming().length).toBe(1);
  });

  it('renames an Einsatz; a Nachschub Einsatz is held to 40 characters, a loose one is not', () => {
    const s = make();
    const loose = s.create({ title: 'Loose', steps })!;
    const pkg = s.create({ title: 'In a Nachschub', packageId: 'p1', steps })!;
    const long = 'x'.repeat(90);
    expect(s.rename(pkg.id, `  ${long}  `)).toBe(true);
    expect(s.items().find((e) => e.id === pkg.id)!.title.length).toBe(40);
    expect(s.rename(loose.id, long)).toBe(true);
    expect(s.items().find((e) => e.id === loose.id)!.title.length).toBe(90);
    expect(s.rename(pkg.id, '   ')).toBe(false);
    expect(s.rename('nope', 'Name')).toBe(false);
    expect(s.create({ title: long, packageId: 'p1', steps })!.title.length).toBe(40);
  });

  it('pushes the Einsatz and its steps, and a second device pulls both', async () => {
    const s = make();
    s.create({ title: 'Pembroke run', steps });
    await s.sync();
    expect(einsaetze.length).toBe(1);
    expect(stepRows.length).toBe(3);
    localStorage.removeItem(einsatzCacheKey('u1'));
    const other = make();
    await other.sync();
    expect(other.items()[0].title).toBe('Pembroke run');
    expect(other.items()[0].steps.map((x) => x.kind)).toEqual(['buy', 'mission', 'transport']);
  });

  it('more than one batch of edits all reach the server without another change', async () => {
    const s = make();
    // 50 with the first sync, 50 with the timer the edits set: the last 20 need the service to go on by itself.
    for (let i = 0; i < 120; i++) s.create({ title: `Run ${i}`, steps: steps.slice(0, 1) });
    await s.sync();
    expect(einsaetze.length).toBe(50);
    await vi.waitFor(() => expect(einsaetze.length).toBe(120), { timeout: 4000 });
  });

  it('rewrites the steps through the replace RPC, never with an upsert + trim', async () => {
    const s = make();
    s.create({ title: 'Run', steps });
    await s.sync();
    const rpc = fake.calls.filter((c) => c.op === 'rpc');
    expect(rpc.length).toBe(1);
    expect(rpc[0].target).toBe('hq_replace_einsatz_steps');
    expect((rpc[0].args as { p_steps: unknown[] }).p_steps.length).toBe(3);
    expect(fake.calls.some((c) => c.target === 'hq_einsatz_steps' && (chainArgs(c, 'upsert') || chainArgs(c, 'delete')))).toBe(false);
  });

  it('does not rewrite the steps of an Einsatz the server rejected as stale, and keeps the server version', async () => {
    const s = make();
    const e = s.create({ title: 'Mine', steps })!;
    einsaetze = [
      { user_id: 'u1', id: e.id, title: 'Server wins', activity: null, status: 'planned', planned_at: null, start_location: null,
        deleted_at: null, created_at: '', updated_at: '2099-01-01T00:00:00.000Z', synced_at: '2099-01-01T00:00:00.000Z' } as HqEinsatzRow,
    ];
    rejectIds.add(e.id);
    await s.sync();
    expect(fake.calls.some((c) => c.op === 'rpc')).toBe(false);
    expect(s.items()[0].title).toBe('Server wins');
    expect(s.items()[0].dirty).toBe(false);
  });

  it('pulls steps in chunks of 50 ids with explicit pages, and reads every row', async () => {
    const mk = (i: number) => `e${String(i).padStart(3, '0')}`;
    einsaetze = Array.from({ length: 60 }, (_, i) => ({
      user_id: 'u1', id: mk(i), title: `E${i}`, activity: null, status: 'planned', planned_at: null, start_location: null,
      deleted_at: null, created_at: '', updated_at: '2026-11-01T10:00:00.000Z', synced_at: `2026-11-01T10:00:${String(i % 60).padStart(2, '0')}.000Z`,
    })) as HqEinsatzRow[];
    stepRows = einsaetze.flatMap((e) =>
      Array.from({ length: 40 }, (_, ord) => ({ einsatz_id: e.id, user_id: 'u1', ord, kind: 'buy', label: 'L', location: null, system: null,
        class_name: null, qty: null, supply_id: null, mission_ref: null, state: 'todo', done_at: null, done_by: null }) as HqEinsatzStepRow),
    );
    const s = make();
    await s.sync();
    const stepCalls = fake.calls.filter((c) => c.target === 'hq_einsatz_steps');
    expect(stepCalls.length % 3).toBe(0); // 3 requests per pull (the sign-in sync may have run too)
    expect((chainArgs(stepCalls[0], 'in')![1] as string[]).length).toBe(STEPS_ID_CHUNK);
    expect(chainArgs(stepCalls[0], 'range')).toEqual([0, 999]);
    expect(chainArgs(stepCalls[1], 'range')).toEqual([1000, 1999]);
    expect(s.items().length).toBe(60);
    expect(s.items().every((e) => e.steps.length === 40)).toBe(true);
    expect(s.ready()).toBe(true);
  });

  it('never merges a truncated step list: a short page makes the pull fail instead', async () => {
    einsaetze = [
      { user_id: 'u1', id: 'e1', title: 'E', activity: null, status: 'planned', planned_at: null, start_location: null, deleted_at: null,
        created_at: '', updated_at: '2026-11-01T10:00:00.000Z', synced_at: '2026-11-01T10:00:00.000Z' } as HqEinsatzRow,
    ];
    stepRows = Array.from({ length: 30 }, (_, ord) => ({ einsatz_id: 'e1', user_id: 'u1', ord, kind: 'buy', label: 'L', location: null,
      system: null, class_name: null, qty: null, supply_id: null, mission_ref: null, state: 'todo', done_at: null, done_by: null }) as HqEinsatzStepRow);
    truncateSteps = true;
    const s = make();
    await s.sync();
    expect(s.items()).toEqual([]);
    expect(s.syncError()).not.toBeNull();
    expect(s.ready()).toBe(false);
  });

  it('caches per user and drops the cache after a final push on sign-out', async () => {
    const s = make();
    s.create({ title: 'Run', steps });
    await s.sync();
    expect(localStorage.getItem(einsatzCacheKey('u1'))).not.toBeNull();
    expect(localStorage.getItem(EINSATZ_CACHE_KEY)).toBeNull();
    s.setStatus(s.items()[0].id, 'active');
    user.set(null);
    TestBed.flushEffects();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(einsaetze[0].status).toBe('active');
    expect(localStorage.getItem(einsatzCacheKey('u1'))).toBeNull();
    expect(s.items()).toEqual([]);
  });

  it('keeps an unsent Einsatz when the last push on sign-out fails and syncs it on that account\'s next sign-in', async () => {
    const s = make();
    await s.sync();
    s.create({ title: 'Unsent run', steps });
    failPush = true; // the session is already gone: the server refuses the write
    user.set(null);
    TestBed.flushEffects();
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(s.items()).toEqual([]);
    expect(localStorage.getItem(einsatzCacheKey('u1'))).not.toBeNull();

    failPush = false;
    user.set({ id: 'u2' });
    TestBed.flushEffects();
    await s.sync();
    expect(s.items()).toEqual([]);
    expect(einsaetze).toEqual([]);

    user.set({ id: 'u1' });
    TestBed.flushEffects();
    await s.sync();
    expect(einsaetze.map((e) => e.title)).toEqual(['Unsent run']);
    expect(stepRows.length).toBe(3);
    expect(s.items()[0].dirty).toBe(false);
  });

  describe('addStep (search CTA "Zum Einsatz")', () => {
    it('appends a mission step after the highest ord, open, and marks the Einsatz dirty', () => {
      const s = make();
      const e = s.create({ title: 'Pembroke run', steps })!;
      expect(s.addStep(e.id, missionStep('CTR_Bounty_01', 'Bounty: Vanduul'))).toBe(true);
      const after = s.items().find((x) => x.id === e.id)!;
      expect(after.steps.length).toBe(4);
      expect(after.steps[3]).toEqual(expect.objectContaining({ ord: 3, kind: 'mission', missionRef: 'CTR_Bounty_01', label: 'Bounty: Vanduul', state: 'todo' }));
      expect(after.dirty).toBe(true);
    });
    it('reopens a finished Einsatz as active', () => {
      const s = make();
      const e = s.create({ title: 'Done run', steps: steps.slice(0, 1) })!;
      s.toggleStep(e.id, 0);
      expect(s.items()[0].status).toBe('done');
      s.addStep(e.id, missionStep('CTR_X', 'X'));
      expect(s.items()[0].status).toBe('active');
    });
    it('refuses an unknown Einsatz and a full one', () => {
      const s = make();
      expect(s.addStep('nope', missionStep('CTR_X', 'X'))).toBe(false);
      const many = Array.from({ length: EINSATZ_STEPS_MAX }, (_, i) => ({ ...steps[0], label: `s${i}` }));
      const full = s.create({ title: 'Full', steps: many })!;
      expect(s.addStep(full.id, missionStep('CTR_X', 'X'))).toBe(false);
    });
    it('missionStep falls back to the class name for an empty title', () => {
      expect(missionStep('CTR_Y', '  ').label).toBe('CTR_Y');
    });
  });

  describe('live agent API', () => {
    it('markStepDone ticks the first matching open step by live; unmarkStep reverts it', () => {
      const s = make();
      const e = s.create({ title: 'Run', steps })!;
      expect(s.markStepDone({ kind: 'buy', className: 'rep_s3' })).toEqual({ einsatzId: e.id, ord: 0 });
      expect(s.items()[0].steps[0].state).toBe('done');
      expect(s.items()[0].steps[0].doneBy).toBe('live');
      expect(s.markStepDone({ kind: 'buy', className: 'REP_S3' })).toBeNull();
      s.unmarkStep(e.id, 0);
      expect(s.items()[0].steps[0].state).toBe('todo');
      expect(s.items()[0].steps[0].doneBy).toBeNull();
    });

    it('does not match a step that contradicts the event, and matches missions by reference', () => {
      const s = make();
      s.create({ title: 'Run', steps });
      expect(s.markStepDone({ kind: 'buy', className: 'OTHER' })).toBeNull();
      expect(s.markStepDone({ kind: 'mission', missionRef: 'bounty-v2' })).toBeNull();
      expect(s.markStepDone({ kind: 'mission', missionRef: 'bounty-v3' })?.ord).toBe(1);
    });

    it('finishes the Einsatz when the last step is done and reopens it on undo', () => {
      const s = make();
      const e = s.create({ title: 'Run', steps: steps.slice(0, 1) })!;
      s.markStepDone({ kind: 'buy' });
      expect(s.items()[0].status).toBe('done');
      expect(s.upcoming()).toEqual([]);
      s.unmarkStep(e.id, 0);
      expect(s.items()[0].status).toBe('active');
    });
  });
});
