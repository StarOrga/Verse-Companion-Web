import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../../auth/auth.service';
import { AnalyticsService } from '../../../core/analytics.service';
import { SupabaseClientProvider } from '../../../core/supabase.client';
import { SharedWorkOrdersService } from './shared-work-orders.service';
import { WorkOrderDraft } from './work-order.types';
import { WORK_ORDER_ERRORS, WorkOrdersService, reuseCrewIds, validate, workOrderErrorKey } from './work-orders.service';

interface RpcCall {
  name: string;
  args: Record<string, unknown>;
}
interface Result {
  data?: unknown;
  error?: unknown;
}

/** A recording stand-in for the Supabase client: one select chain on `hq_work_orders` and the RPCs. */
function fakeClient(rpc: (name: string, args: Record<string, unknown>) => Result | Promise<Result>, orders: () => Result) {
  const calls: RpcCall[] = [];
  const selects: { table: string; select: string; filters: Record<string, unknown> }[] = [];
  const from = (table: string) => {
    const q = { table, select: '', filters: {} as Record<string, unknown> };
    const b = {
      select: (s: string) => ((q.select = s), b),
      is: (k: string, v: unknown) => ((q.filters[k] = v), b),
      order: () => b,
      then: (resolve: (r: Result) => void) => {
        selects.push(q);
        resolve({ data: null, error: null, ...orders() });
      },
    };
    return b;
  };
  return {
    client: {
      from,
      rpc: (name: string, args: Record<string, unknown> = {}) => {
        calls.push({ name, args });
        return Promise.resolve(rpc(name, args)).then((r) => ({ data: null, error: null, ...r }));
      },
    },
    calls,
    selects,
  };
}

const ROW = {
  user_id: 'u1', id: 'o1', einsatz_id: 'e1', kind: 'ship', name: 'Quantainium run', status: 'sold', refinery_id: 'hur-l2', method_id: 'dinyx',
  refine_started_at: '2026-11-30T09:00:00Z', refine_minutes: 138, refine_fee: 2760, share_mode: 'equal', shortfall_rule: 'reimburse',
  sale_estimate: 400000, sold_for: 3000000000, sold_at: '2026-11-30T12:00:00Z', paid_at: null, deleted_at: null,
  created_at: '2026-11-30T08:00:00Z', updated_at: '2026-11-30T12:00:00Z', synced_at: '2026-11-30T12:00:01Z',
  lines: [{ order_id: 'o1', user_id: 'u1', ord: 1, material_id: 'gold', qty: 5.5 }, { order_id: 'o1', user_id: 'u1', ord: 0, material_id: 'quantanium', qty: 18 }],
  crew: [
    { order_id: 'o1', user_id: 'u1', id: 'c2', ord: 1, is_owner: false, member_user_id: 'friend-b', name: 'Bea', role: 'turret', shares: 1, payout: 1000, paid: false },
    { order_id: 'o1', user_id: 'u1', id: 'c1', ord: 0, is_owner: true, member_user_id: null, name: null, role: 'pilot', shares: 1, payout: 2000, paid: true },
  ],
  expenses: [{ order_id: 'o1', user_id: 'u1', ord: 0, label: 'QT fuel', amount: 4200, claimant_id: 'c2' }],
};
const OLDER = { ...ROW, id: 'o0', name: 'Older', einsatz_id: null, created_at: '2026-11-01T08:00:00Z', lines: [], crew: [ROW.crew[1]], expenses: [] };

async function settle(): Promise<void> {
  TestBed.tick();
  await new Promise((r) => setTimeout(r));
  TestBed.tick();
}

describe('WorkOrdersService (crew work orders, owner side)', () => {
  function setup(opts: { rpc?: (name: string, args: Record<string, unknown>) => Result | Promise<Result>; orders?: () => Result; uid?: string | null } = {}) {
    const user = signal<{ id: string } | null>(opts.uid === null ? null : { id: opts.uid ?? 'u1' });
    const fake = fakeClient(
      opts.rpc ?? ((name) => (name === 'hq_save_work_order' ? { data: true } : { data: [] })),
      opts.orders ?? (() => ({ data: [OLDER, ROW] })),
    );
    const analytics = { track: vi.fn().mockName('track') };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: fake },
        { provide: AuthService, useValue: { user } },
        { provide: AnalyticsService, useValue: analytics },
      ],
    });
    return { svc: TestBed.inject(WorkOrdersService), fake, analytics, user };
  }
  const saves = (fake: { calls: RpcCall[] }) => fake.calls.filter((c) => c.name === 'hq_save_work_order');

  function draft(svc: WorkOrdersService, extra: Partial<WorkOrderDraft> = {}): WorkOrderDraft {
    const d = svc.draft('salvage');
    return {
      ...d,
      name: '  Vulture run ',
      crew: [...d.crew, { id: 'g1', name: ' Nova ', userId: null, isOwner: false, role: 'hauler', shares: 1, paid: false, payout: 0 }],
      lines: [{ materialId: 'rmc', qty: 24 }],
      saleEstimate: 1001,
      ...extra,
    };
  }

  it('loads the orders of the signed-in user with lines, crew, expenses and shares, newest first', async () => {
    const { svc, fake } = setup({ rpc: () => ({ data: [{ order_id: 'o1', friend_id: 'friend-b', shared_at: '2026-11-30T10:00:00Z', received_at: null }] }) });
    await settle();
    expect(svc.state()).toBe('ready');
    expect(fake.selects[0]).toEqual({ table: 'hq_work_orders', select: '*, lines:hq_work_order_lines(*), crew:hq_work_order_crew(*), expenses:hq_work_order_expenses(*)', filters: { deleted_at: null } });
    expect(svc.orders().map((o) => o.id)).toEqual(['o1', 'o0']);
    const o = svc.byId('o1')!;
    expect(o.lines).toEqual([{ materialId: 'quantanium', qty: 18 }, { materialId: 'gold', qty: 5.5 }]);
    expect(o.crew.map((m) => [m.id, m.isOwner, m.userId, m.name])).toEqual([['c1', true, null, ''], ['c2', false, 'friend-b', 'Bea']]);
    expect(o.expenses).toEqual([{ label: 'QT fuel', amount: 4200, claimantId: 'c2' }]);
    expect(o).toMatchObject({ einsatzId: 'e1', soldFor: 3000000000, refineFee: 2760, refineMinutes: 138, shareMode: 'equal', shortfallRule: 'reimburse' });
    expect(svc.shares().get('o1')).toEqual([{ friendId: 'friend-b', sharedAt: '2026-11-30T10:00:00Z', receivedAt: null }]);
    expect(svc.ofEinsatz('e1').map((x) => x.id)).toEqual(['o1']);
  });

  it('a failed load is an error state with an i18n key, and load() is the retry', async () => {
    let fail = true;
    const { svc } = setup({ orders: () => (fail ? { error: { code: 'XX000', message: 'internal detail' } } : { data: [ROW] }) });
    await settle();
    expect(svc.state()).toBe('error');
    expect(svc.error()).toBe('errors.server');
    expect(svc.orders()).toEqual([]);
    fail = false;
    await svc.load();
    expect(svc.state()).toBe('ready');
    expect(svc.error()).toBeNull();
    expect(svc.orders().length).toBe(1);
  });

  it('a refresh keeps the list on screen: no loading state once it is ready', async () => {
    const { svc } = setup({ orders: () => ({ data: [ROW] }) });
    await settle();
    expect(svc.state()).toBe('ready');
    const seen: string[] = [];
    const run = svc.load();
    seen.push(svc.state());
    await run;
    expect(seen).toEqual(['ready']);
    expect(svc.orders().length).toBe(1);
  });

  it('loads nothing while signed out and clears on sign-out', async () => {
    const { svc, fake, user } = setup();
    await settle();
    expect(svc.orders().length).toBe(2);
    user.set(null);
    await settle();
    expect(svc.orders()).toEqual([]);
    expect(svc.state()).toBe('idle');
    expect(fake.selects.length).toBe(1);
  });

  it('a new order starts with the owner alone, the equal split and the pro-rata shortfall rule', () => {
    const { svc } = setup({ uid: null });
    const d = svc.draft('ship');
    expect(d).toMatchObject({ kind: 'ship', status: 'refining', shareMode: 'equal', shortfallRule: 'reimburse', einsatzId: null, soldFor: null });
    expect(d.crew.map((m) => [m.isOwner, m.role])).toEqual([[true, 'pilot']]);
    expect(svc.draft('roc').status).toBe('collected');
    expect(svc.draft('salvage').crew[0].role).toBe('salvager');
  });

  it('F4/F1: saves a salvage order with a refinery step as refining, with its typed marks, and reads them back', async () => {
    const { svc, fake } = setup({ orders: () => ({ data: [{ ...ROW, refine_fee_typed: true, refine_minutes_typed: false }, { ...ROW, id: 'o0', created_at: '2026-11-29T08:00:00Z' }] }) });
    await settle();
    // read: a row with the columns, and one from before they existed
    expect([svc.byId('o1')!.refineFeeTyped, svc.byId('o1')!.refineMinutesTyped]).toEqual([true, false]);
    expect([svc.byId('o0')!.refineFeeTyped, svc.byId('o0')!.refineMinutesTyped]).toEqual([false, false]);
    const d = draft(svc, { status: 'refining', refineryId: 'nyx-levski', methodId: 'dinyx', refineStartedAt: '2026-12-01T10:00:00Z', refineMinutes: 45, refineFee: 3210, refineFeeTyped: true, refineMinutesTyped: true, lines: [{ materialId: 'cm-rubble', qty: 40 }] });
    const saved = await svc.create(d);
    expect(saved).toMatchObject({ kind: 'salvage', status: 'refining', methodId: 'dinyx', refineFee: 3210, refineMinutes: 45, refineFeeTyped: true, refineMinutesTyped: true });
    expect((saves(fake)[0].args as { p_order: Record<string, unknown> }).p_order).toMatchObject({ kind: 'salvage', status: 'refining', refinery_id: 'nyx-levski', method_id: 'dinyx', refine_started_at: '2026-12-01T10:00:00Z', refine_minutes: 45, refine_fee: 3210, refine_fee_typed: true, refine_minutes_typed: true });
    // the same order without the step: refinery fields and marks are dropped, and "refining" is not one of its statuses
    expect(await svc.create({ ...d, methodId: null })).toBeNull();
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.invalid);
    const raw = await svc.create({ ...d, methodId: null, status: 'collected' });
    expect(raw).toMatchObject({ status: 'collected', refineryId: null, methodId: null, refineStartedAt: null, refineFee: 0, refineMinutes: 0, refineFeeTyped: false, refineMinutesTyped: false });
    // a refining order cannot be "collected"; a ROC order gets no step from a method
    expect(await svc.create({ ...d, status: 'collected' })).toBeNull();
    expect(await svc.create({ ...d, kind: 'roc' })).toBeNull();
  });

  it('creates an order through one atomic save and stores every payout', async () => {
    const { svc, fake, analytics } = setup();
    await settle();
    const order = await svc.create(draft(svc));
    expect(order).not.toBeNull();
    const call = saves(fake)[0].args as { p_order: Record<string, unknown>; p_lines: unknown[]; p_crew: Record<string, unknown>[]; p_expenses: unknown[] };
    expect(call.p_order).toMatchObject({ id: order!.id, kind: 'salvage', name: 'Vulture run', status: 'collected', share_mode: 'equal', shortfall_rule: 'reimburse', sale_estimate: 1001, sold_for: null, einsatz_id: null, deleted_at: null, refine_fee: 0 });
    expect(call.p_lines).toEqual([{ material_id: 'rmc', qty: 24 }]);
    // 1001 split equally: 500 each, the leftover 1 aUEC to the owner
    expect(call.p_crew.map((m) => [m['is_owner'], m['name'], m['member_user_id'], m['payout']])).toEqual([[true, null, null, 501], [false, 'Nova', null, 500]]);
    expect(svc.byId(order!.id)?.crew.map((m) => m.payout)).toEqual([501, 500]);
    expect(svc.saveError()).toBeNull();
    expect(analytics.track).toHaveBeenCalledWith('hq:work_order_create', { kind: 'salvage', crew: 2, guests: 1, split: 'equal', linked: false });
  });

  it('refuses an incomplete order before it reaches the server', async () => {
    const { svc, fake } = setup();
    await settle();
    expect(await svc.create(draft(svc, { name: '   ' }))).toBeNull();
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.invalid);
    expect(await svc.create(draft(svc, { lines: Array.from({ length: 31 }, () => ({ materialId: 'rmc', qty: 1 })) }))).toBeNull();
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.limit);
    expect(await svc.create(draft(svc, { expenses: [{ label: 'a', amount: 9e15, claimantId: null }, { label: 'b', amount: 9e15, claimantId: null }] }))).toBeNull();
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.tooLarge);
    expect(saves(fake).length).toBe(0);
  });

  it('a failed save keeps the list and reports an i18n key, never the raw text', async () => {
    const { svc } = setup({ rpc: (name) => (name === 'hq_save_work_order' ? { error: { code: '23514', message: 'hq_work_orders: row limit reached (200 live)' } } : { data: [] }) });
    await settle();
    expect(await svc.create(draft(svc))).toBeNull();
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.limit);
    expect(svc.orders().length).toBe(2);
  });

  it('records the sale past 2 billion aUEC and recalculates the payouts from it', async () => {
    const { svc, fake, analytics } = setup({ orders: () => ({ data: [{ ...ROW, status: 'ready', sold_for: null, sold_at: null }] }) });
    await settle();
    expect(await svc.markSold('o1', 3_000_007_161)).toBe(true);
    const o = svc.byId('o1')!;
    expect(o).toMatchObject({ status: 'sold', soldFor: 3_000_007_161 });
    expect(o.soldAt).not.toBeNull();
    // costs 2760 (fee, owner) + 4200 (fuel, Bea) = 6960; rest 3 000 000 201 split in two, the odd aUEC to the owner
    expect(o.crew.map((m) => m.payout)).toEqual([1_500_000_101 + 2760, 1_500_000_100 + 4200]);
    expect(o.crew.reduce((s, m) => s + m.payout, 0)).toBe(3_000_007_161);
    const sent = saves(fake)[0].args['p_order'] as Record<string, unknown>;
    expect(sent['sold_for']).toBe(3_000_007_161);
    expect(Date.parse(sent['updated_at'] as string)).toBeGreaterThan(Date.parse(ROW.updated_at));
    expect(analytics.track).toHaveBeenCalledWith('hq:work_order_update', { change: 'sold' });
  });

  it('ticking the last member moves a sold order to paid, unticking moves it back', async () => {
    const { svc, analytics } = setup();
    await settle();
    expect(await svc.setPaid('o1', 'c2', true)).toBe(true);
    expect(svc.byId('o1')).toMatchObject({ status: 'paid' });
    expect(svc.byId('o1')!.paidAt).not.toBeNull();
    expect(analytics.track).toHaveBeenCalledWith('hq:work_order_update', { change: 'paid' });
    expect(await svc.setPaid('o1', 'c1', false)).toBe(true);
    expect(svc.byId('o1')).toMatchObject({ status: 'sold', paidAt: null });
  });

  it('updates the shortfall rule and the Einsatz link; a stale save reloads instead of overwriting', async () => {
    let accept = true;
    const { svc, fake } = setup({ rpc: (name) => (name === 'hq_save_work_order' ? { data: accept } : { data: [] }) });
    await settle();
    expect(await svc.update('o1', { shortfallRule: 'split', einsatzId: null })).toBe(true);
    expect(saves(fake)[0].args['p_order']).toMatchObject({ shortfall_rule: 'split', einsatz_id: null });
    accept = false;
    expect(await svc.update('o1', { name: 'Loses' })).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.stale);
    await settle();
    expect(fake.selects.length).toBe(2);
    expect(svc.byId('o1')?.name).toBe('Quantainium run');
  });

  it('deletes an order with a tombstone save', async () => {
    const { svc, fake, analytics } = setup();
    await settle();
    expect(await svc.remove('o1')).toBe(true);
    const args = saves(fake)[0].args;
    expect((args['p_order'] as Record<string, unknown>)['deleted_at']).toEqual(expect.any(String));
    expect([args['p_lines'], args['p_crew'], args['p_expenses']]).toEqual([[], [], []]);
    expect(svc.byId('o1')).toBeUndefined();
    expect(analytics.track).toHaveBeenCalledWith('hq:work_order_update', { change: 'remove' });
    expect(await svc.remove('nope')).toBe(false);
    expect(svc.saveError()).toBe('errors.notFound');
  });

  it('shares with friends of the crew, unshares with an empty list, and names a refusal', async () => {
    let refuse: string | null = null;
    const { svc, fake, analytics } = setup({
      rpc: (name, args) =>
        name === 'share_work_order' ? (refuse ? { error: { code: '22023', message: refuse } } : { data: args['p_friend_ids'] }) : name === 'hq_save_work_order' ? { data: true } : { data: [] },
    });
    await settle();
    expect(await svc.share('o1', ['friend-b', 'friend-b'])).toBe(true);
    expect(fake.calls.find((c) => c.name === 'share_work_order')?.args).toEqual({ p_order: 'o1', p_friend_ids: ['friend-b'] });
    expect(svc.shares().get('o1')?.map((s) => s.friendId)).toEqual(['friend-b']);
    expect(analytics.track).toHaveBeenCalledWith('hq:work_order_share', { friends: 1 });
    refuse = 'not_a_friend';
    expect(await svc.share('o1', ['stranger'])).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.notAFriend);
    refuse = 'not_in_crew';
    expect(await svc.share('o1', ['friend-c'])).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.notInCrew);
    expect(svc.shares().get('o1')?.length).toBe(1);
    refuse = null;
    expect(await svc.share('o1', [])).toBe(true);
    expect(svc.shares().has('o1')).toBe(false);
  });

  it('removing a friend from the crew drops the local share like the server does', async () => {
    const { svc } = setup({ rpc: (name, args) => (name === 'share_work_order' ? { data: args['p_friend_ids'] } : name === 'hq_save_work_order' ? { data: true } : { data: [] }) });
    await settle();
    await svc.share('o1', ['friend-b']);
    const o = svc.byId('o1')!;
    expect(await svc.update('o1', { crew: o.crew.filter((m) => m.isOwner), expenses: [] })).toBe(true);
    expect(svc.shares().has('o1')).toBe(false);
  });

  it('maps server codes to i18n keys and everything else through the error translator', () => {
    setup({ uid: null });
    expect(workOrderErrorKey('x', { code: 'P0002', message: 'order_not_found' })).toBe('errors.notFound');
    expect(workOrderErrorKey('x', { code: '22023', message: 'not_sold' })).toBe(WORK_ORDER_ERRORS.notSold);
    expect(workOrderErrorKey('x', { code: '23514', message: 'hq_work_order_crew: at most 20 rows per order' })).toBe(WORK_ORDER_ERRORS.limit);
    expect(workOrderErrorKey('x', { code: '23514', message: 'violates check constraint' })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(workOrderErrorKey('x', { code: '42501', message: 'not approved' })).toBe('errors.forbidden');
    expect(workOrderErrorKey('x', new TypeError('Failed to fetch'))).toMatch(/^errors\.(network|offline)$/);
  });

  // ---- red-team fixes (implement-B-redteam.md)
  const pOrder = (c: RpcCall) => c.args['p_order'] as Record<string, unknown>;
  function deferred(): { promise: Promise<Result>; resolve: (r: Result) => void } {
    let resolve!: (r: Result) => void;
    const promise = new Promise<Result>((r) => (resolve = r));
    return { promise, resolve };
  }

  it('R1: an edit sends the updated_at it loaded, a new order sends none, and the next edit builds on the stored one', async () => {
    const STORED = '2026-11-30T12:30:00.123456+00:00';
    const { svc, fake } = setup({ rpc: (name) => (name === 'hq_save_work_order' ? { data: STORED } : { data: [] }) });
    await settle();
    expect(await svc.update('o1', { name: 'First edit' })).toBe(true);
    expect(pOrder(saves(fake)[0])['base_updated_at']).toBe(ROW.updated_at);
    expect(svc.byId('o1')?.updatedAt).toBe(STORED);
    expect(await svc.update('o1', { name: 'Second edit' })).toBe(true);
    expect(pOrder(saves(fake)[1])['base_updated_at']).toBe(STORED);
    await svc.create(draft(svc));
    expect(pOrder(saves(fake)[2])['base_updated_at']).toBeNull();
    expect(await svc.remove('o1')).toBe(true);
    expect(pOrder(saves(fake)[3])['base_updated_at']).toBe(STORED);
  });

  it('R1: a refused stale save (the server answers NULL) overwrites nothing, reloads and reports "changed elsewhere"', async () => {
    let name = ROW.name;
    const { svc, fake, analytics } = setup({ rpc: (n) => (n === 'hq_save_work_order' ? { data: null } : { data: [] }), orders: () => ({ data: [{ ...ROW, name }] }) });
    await settle();
    name = 'Changed in the other tab';
    expect(await svc.update('o1', { name: 'Stale rename' })).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.stale);
    expect(fake.selects.length).toBe(2);
    expect(svc.byId('o1')?.name).toBe('Changed in the other tab');
    expect(analytics.track).not.toHaveBeenCalledWith('hq:work_order_update', expect.anything());
    expect(await svc.remove('o1')).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.stale);
    expect(svc.byId('o1')).toBeDefined();
  });

  it('D1: a list reload that answers after a newer save keeps the saved version (and a deletion stays deleted)', async () => {
    const SAVED = '2026-11-30T13:00:00.000001+00:00';
    let hold = false;
    const waiting: ((r: Result) => void)[] = [];
    const { svc } = setup({
      rpc: (n) => (n === 'hq_save_work_order' ? { data: SAVED } : hold ? new Promise<Result>((r) => waiting.push(r)) : { data: [] }),
    });
    await settle();
    // The reload reads the orders now (the old version) but its second request answers only after the save.
    hold = true;
    const reload = svc.load();
    await settle();
    hold = false;
    expect(await svc.update('o1', { shortfallRule: 'split' })).toBe(true);
    expect(await svc.remove('o0')).toBe(true);
    waiting.forEach((r) => r({ data: [] }));
    await reload;
    expect(svc.state()).toBe('ready');
    expect(svc.byId('o1')?.shortfallRule).toBe('split');
    expect(svc.byId('o1')?.updatedAt).toBe(SAVED);
    expect(svc.byId('o0')).toBeUndefined();
    // A reload that starts after the save reads the server again.
    await svc.load();
    expect(svc.byId('o1')?.shortfallRule).toBe('reimburse');
    expect(svc.byId('o0')).toBeDefined();
  });

  it('D1: an edit based on an older version than the list holds is refused before it is sent', async () => {
    const { svc, fake } = setup();
    await settle();
    expect(await svc.update('o1', { name: 'From a stale form' }, '2026-11-30T11:00:00Z')).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.stale);
    expect(saves(fake).length).toBe(0);
    expect(svc.byId('o1')?.name).toBe(ROW.name);
    expect(await svc.update('o1', { name: 'From the current form' }, ROW.updated_at)).toBe(true);
    expect(saves(fake).length).toBe(1);
  });

  it('R1: an order that is gone after the reload (deleted elsewhere, or not the user\'s) is "not found" for NULL and for 42501 alike', async () => {
    for (const answer of [{ data: null }, { data: false }, { error: { code: '42501', message: 'new row violates row-level security policy (USING expression) for table "hq_work_orders"' } }]) {
      TestBed.resetTestingModule();
      let present = true;
      const { svc } = setup({ rpc: (n) => (n === 'hq_save_work_order' ? answer : { data: [] }), orders: () => ({ data: present ? [ROW] : [] }) });
      await settle();
      present = false;
      expect(await svc.update('o1', { name: 'Edit' })).toBe(false);
      expect(svc.saveError()).toBe('errors.notFound');
      expect(svc.orders()).toEqual([]);
    }
  });

  it('R10: a write that resolves after the user changed is dropped: no order, no share, no error for the new user', async () => {
    const gate = deferred();
    const { svc, user, analytics } = setup({ rpc: (n) => (n === 'hq_save_work_order' || n === 'share_work_order' ? gate.promise : { data: [] }), orders: () => ({ data: user()?.id === 'u1' ? [ROW] : [] }) });
    await settle();
    const edit = svc.update('o1', { name: 'Late' });
    const made = svc.create(draft(svc));
    const shared = svc.share('o1', ['friend-b']);
    const queued = svc.setPaid('o1', 'c2', true);
    await settle();
    user.set({ id: 'u2' });
    await settle();
    expect(svc.orders()).toEqual([]);
    gate.resolve({ data: '2026-11-30T13:00:00+00:00' });
    expect([await edit, await made, await shared, await queued]).toEqual([false, null, false, false]);
    await settle();
    expect(svc.orders()).toEqual([]);
    expect(svc.shares().size).toBe(0);
    expect(svc.saveError()).toBeNull();
    expect(analytics.track).not.toHaveBeenCalled();
  });

  it('R10: a failed write that resolves after sign-out leaves no error behind', async () => {
    const gate = deferred();
    const { svc, user } = setup({ rpc: (n) => (n === 'hq_save_work_order' ? gate.promise : { data: [] }) });
    await settle();
    const edit = svc.update('o1', { name: 'Late' });
    await settle();
    user.set(null);
    await settle();
    gate.resolve({ error: { code: 'XX000', message: 'boom' } });
    expect(await edit).toBe(false);
    expect([svc.orders(), svc.saveError()]).toEqual([[], null]);
  });

  it('R10: writes of one order run one at a time, each on the result of the one before', async () => {
    // the saves are sent in this order: o1 first edit, o0, then (after the first resolved) o1 second edit
    const gates = [deferred(), deferred(), deferred()];
    let n = 0;
    const { svc, fake } = setup({ rpc: (name) => (name === 'hq_save_work_order' ? gates[n++].promise : { data: [] }) });
    await settle();
    const first = svc.update('o1', { name: 'One' });
    const second = svc.update('o1', { shortfallRule: 'split' });
    const other = svc.update('o0', { name: 'Other order' });
    await settle();
    // o1's second write waits; another order is not held up
    expect(saves(fake).map((c) => pOrder(c)['id'])).toEqual(['o1', 'o0']);
    gates[0].resolve({ data: '2026-11-30T12:00:05+00:00' });
    expect(await first).toBe(true);
    await settle();
    expect(saves(fake).length).toBe(3);
    // built on the first write's result, not on the snapshot from before it
    expect(pOrder(saves(fake)[2])).toMatchObject({ id: 'o1', name: 'One', shortfall_rule: 'split', base_updated_at: '2026-11-30T12:00:05+00:00' });
    gates[1].resolve({ data: '2026-11-30T12:00:06+00:00' });
    gates[2].resolve({ data: '2026-11-30T12:00:07+00:00' });
    expect([await second, await other]).toEqual([true, true]);
    expect(svc.byId('o1')).toMatchObject({ name: 'One', shortfallRule: 'split' });
  });

  it('R7: an Einsatz the server refuses saves the order without the link instead of failing it', async () => {
    const { svc, fake } = setup({
      rpc: (name, args) =>
        name !== 'hq_save_work_order' ? { data: [] }
        : (args['p_order'] as Record<string, unknown>)['einsatz_id'] ? { error: { code: '23514', message: 'hq_work_orders: einsatz_id is not an Einsatz of this user' } }
        : { data: '2026-11-30T12:00:05+00:00' },
    });
    await settle();
    const made = await svc.create(draft(svc, { einsatzId: 'local-only' }));
    expect(made).not.toBeNull();
    expect(made!.einsatzId).toBeNull();
    expect(saves(fake).map((c) => pOrder(c)['einsatz_id'])).toEqual(['local-only', null]);
    expect(svc.saveError()).toBeNull();
    // an existing order whose Einsatz was deleted on the server: the edit goes through, the link is empty
    expect(await svc.update('o1', { name: 'Renamed' })).toBe(true);
    expect(svc.byId('o1')).toMatchObject({ name: 'Renamed', einsatzId: null });
    expect(saves(fake).length).toBe(4);
  });

  it('R7: only one retry, and only for the Einsatz link: any other refusal stays an error', async () => {
    const { svc, fake } = setup({ rpc: (name) => (name === 'hq_save_work_order' ? { error: { code: '23514', message: 'new row violates check constraint "hq_work_orders_name_len"' } } : { data: [] }) });
    await settle();
    expect(await svc.update('o1', { name: 'x' })).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.invalid);
    expect(saves(fake).length).toBe(1);
    expect(svc.byId('o1')?.einsatzId).toBe('e1');
  });

  it('R4: a friend who is removed and added again keeps the stored crew row id (and the expenses that name it)', async () => {
    const { svc, fake } = setup();
    await settle();
    const o = svc.byId('o1')!;
    const readded = { ...o.crew[1], id: 'new-row-id' };
    expect(await svc.update('o1', { crew: [o.crew[0], readded], expenses: [{ label: 'QT fuel', amount: 4200, claimantId: 'new-row-id' }] })).toBe(true);
    const args = saves(fake)[0].args as { p_crew: Record<string, unknown>[]; p_expenses: Record<string, unknown>[] };
    expect(args.p_crew.map((m) => [m['id'], m['member_user_id']])).toEqual([['c1', null], ['c2', 'friend-b']]);
    expect(args.p_expenses[0]['claimant_id']).toBe('c2');
    // the account swapped onto a row whose old id another member now holds: left as sent (the server sorts it out)
    const swapped = reuseCrewIds(o, { ...o, crew: [o.crew[0], { ...o.crew[1], id: 'c3' }, { ...o.crew[1], id: 'c2', userId: null, name: 'Guest' }] });
    expect(swapped.crew.map((m) => m.id)).toEqual(['c1', 'c3', 'c2']);
  });

  it('R5: the owner\'s view drops "received" when that friend\'s payout changes and when the order is un-sold', async () => {
    const shareRow = { order_id: 'o1', friend_id: 'friend-b', shared_at: '2026-11-30T10:00:00Z', received_at: '2026-11-30T12:30:00Z' };
    // the payouts as the app stores them for this order (3 000 000 000 sold, fee 2760 owner, fuel 4200 Bea, equal split)
    const stored = { ...ROW, crew: [{ ...ROW.crew[0], payout: 1_500_000_720 }, { ...ROW.crew[1], payout: 1_499_999_280 }] };
    const { svc } = setup({ rpc: (name) => (name === 'hq_save_work_order' ? { data: true } : { data: [shareRow] }), orders: () => ({ data: [stored] }) });
    await settle();
    expect(svc.shares().get('o1')?.[0].receivedAt).toBe('2026-11-30T12:30:00Z');
    // same sale, same payouts (a rename): the mark stays
    expect(await svc.update('o1', { name: 'Renamed' })).toBe(true);
    expect(svc.shares().get('o1')?.[0].receivedAt).toBe('2026-11-30T12:30:00Z');
    // another sale = another payout for Bea
    expect(await svc.markSold('o1', 2_000_000_000)).toBe(true);
    expect(svc.shares().get('o1')?.[0]).toMatchObject({ friendId: 'friend-b', receivedAt: null });
    await svc.load();
    expect(svc.shares().get('o1')?.[0].receivedAt).toBe('2026-11-30T12:30:00Z');
    // un-sell with the payout unchanged
    const before = svc.byId('o1')!.crew.map((m) => m.payout);
    expect(await svc.update('o1', { status: 'ready', soldFor: null, soldAt: null, saleEstimate: 3000000000 })).toBe(true);
    expect(svc.byId('o1')!.crew.map((m) => m.payout)).toEqual(before);
    expect(svc.shares().get('o1')?.[0].receivedAt).toBeNull();
  });

  it('R10: a sale that is not a number is refused before it reaches the server', async () => {
    const { svc, fake } = setup();
    await settle();
    expect(await svc.markSold('o1', Number.NaN)).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.invalid);
    expect(await svc.update('o1', { soldFor: Number.NaN })).toBe(false);
    expect(svc.saveError()).toBe(WORK_ORDER_ERRORS.invalid);
    expect(saves(fake).length).toBe(0);
  });

  it('R8/R10: validate rejects duplicate crew ids and a sold order without a sale', () => {
    const { svc } = setup({ uid: null });
    const base = { ...draft(svc), name: 'ok', id: 'x', soldAt: null, paidAt: null, createdAt: '', updatedAt: '' };
    expect(validate({ ...base, crew: [...base.crew, { ...base.crew[1], name: 'Twin' }] })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(validate({ ...base, status: 'sold' })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(validate({ ...base, status: 'paid', soldFor: Number.NaN })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(validate({ ...base, status: 'sold', soldFor: 0 })).toBeNull();
  });

  it('validate mirrors the database checks', () => {
    const { svc } = setup({ uid: null });
    const base = { ...draft(svc), name: 'ok', id: 'x', soldAt: null, paidAt: null, createdAt: '', updatedAt: '' };
    expect(validate(base)).toBeNull();
    expect(validate({ ...base, status: 'refining' })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(validate({ ...base, crew: base.crew.map((m) => ({ ...m, isOwner: false, name: 'n' })) })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(validate({ ...base, crew: [...base.crew, { ...base.crew[1], id: 'g2', name: '' }] })).toBe(WORK_ORDER_ERRORS.invalid);
    expect(validate({ ...base, lines: [{ materialId: 'rmc', qty: 0 }] })).toBe(WORK_ORDER_ERRORS.invalid);
  });
});

describe('SharedWorkOrdersService (orders shared with me)', () => {
  const SHARED = {
    order_id: 'o9', kind: 'ship', name: 'Shared run', status: 'sold', refinery_id: 'hur-l2', method_id: 'dinyx', refine_started_at: null, refine_minutes: 60,
    share_mode: 'role', shortfall_rule: 'split', sale_estimate: 400000, sold_for: 3000000000, refine_fee: 2760, expenses_total: 4200, crew_count: 4,
    lines: [{ material_id: 'quantanium', qty: 18 }], created_at: '2026-11-30T08:00:00Z', updated_at: '2026-11-30T12:00:00Z',
    owner_id: 'owner-a', owner_name: 'Ada', owner_handle: 'ada', shared_at: '2026-11-30T10:00:00Z',
    my_role: 'turret', my_shares: 1, my_payout: -1533, my_paid: false, my_received_at: null,
  };

  function setup(rpc: (name: string, args: Record<string, unknown>) => Result) {
    const fake = fakeClient(rpc, () => ({ data: [] }));
    const analytics = { track: vi.fn().mockName('track') };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: fake },
        { provide: AuthService, useValue: { user: signal({ id: 'friend-b' }) } },
        { provide: AnalyticsService, useValue: analytics },
      ],
    });
    return { svc: TestBed.inject(SharedWorkOrdersService), fake, analytics };
  }

  it('lists the orders shared with the reader: the order and the own share, nothing of other members', async () => {
    const { svc, fake } = setup(() => ({ data: [SHARED] }));
    await settle();
    expect(fake.calls.map((c) => c.name)).toEqual(['list_shared_work_orders']);
    expect(fake.selects).toEqual([]);
    const o = svc.byId('o9')!;
    expect(o).toMatchObject({ name: 'Shared run', status: 'sold', soldFor: 3000000000, crewCount: 4, expensesTotal: 4200, ownerName: 'Ada', myRole: 'turret', myPayout: -1533, myPaid: false, myReceivedAt: null, shortfallRule: 'split' });
    expect(o.lines).toEqual([{ materialId: 'quantanium', qty: 18 }]);
    expect(Object.keys(o).some((k) => /crew$|expenses$|guest/i.test(k))).toBe(false);
  });

  it('a failed load is an error state the page can retry', async () => {
    let fail = true;
    const { svc } = setup(() => (fail ? { error: { code: '57014', message: 'canceling statement due to statement timeout' } } : { data: [SHARED] }));
    await settle();
    expect([svc.state(), svc.error()]).toEqual(['error', 'errors.timeout']);
    fail = false;
    await svc.load();
    expect([svc.state(), svc.error(), svc.orders().length]).toEqual(['ready', null, 1]);
  });

  it('confirms "received" for the own payout and takes it back', async () => {
    const { svc, fake, analytics } = setup((name, args) => (name === 'list_shared_work_orders' ? { data: [SHARED] } : { data: args['p_received'] ? '2026-11-30T13:00:00Z' : null }));
    await settle();
    expect(await svc.setReceived('o9', true)).toBe(true);
    expect(fake.calls[1]).toEqual({ name: 'set_work_order_payout_received', args: { p_order: 'o9', p_received: true } });
    expect(svc.byId('o9')?.myReceivedAt).toBe('2026-11-30T13:00:00Z');
    expect(analytics.track).toHaveBeenCalledWith('hq:work_order_update', { change: 'received' });
    expect(await svc.setReceived('o9', false)).toBe(true);
    expect(svc.byId('o9')?.myReceivedAt).toBeNull();
  });

  it('names why "received" was refused', async () => {
    let message = 'not_sold';
    const { svc } = setup((name) => (name === 'list_shared_work_orders' ? { data: [SHARED] } : { error: { code: message === 'not_sold' ? '22023' : 'P0002', message } }));
    await settle();
    expect(await svc.setReceived('o9', true)).toBe(false);
    expect(svc.actionError()).toBe(WORK_ORDER_ERRORS.notSold);
    message = 'order_not_found';
    expect(await svc.setReceived('o9', true)).toBe(false);
    expect(svc.actionError()).toBe('errors.notFound');
    expect(svc.byId('o9')?.myReceivedAt).toBeNull();
  });
});
