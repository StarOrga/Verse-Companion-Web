import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { AnalyticsService } from '../../core/analytics.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqSpotsService } from '../spots/hq-spots.service';
import { registerSpotPlaces } from './hq-spot-places';
import { MOVE_LINE_RETRY_MS } from './hq-stock-move-log';
import { HqStockMoveService } from './hq-stock-move.service';

interface Op {
  table: string;
  op: 'upsert' | 'insert' | 'update' | 'delete';
  payload: unknown;
  filters: Record<string, unknown>;
}

/** A recording stand-in for the Supabase client: every awaited builder is one write; `fail` decides which one errors. */
function fakeClient(fail: (o: Op) => unknown = () => null) {
  const ops: Op[] = [];
  const from = (table: string) => {
    const o: Op = { table, op: 'delete', payload: null, filters: {} };
    const b = {
      upsert: (p: unknown) => ((o.op = 'upsert'), (o.payload = p), b),
      insert: (p: unknown) => ((o.op = 'insert'), (o.payload = p), b),
      update: (p: unknown) => ((o.op = 'update'), (o.payload = p), b),
      delete: () => ((o.op = 'delete'), b),
      eq: (k: string, v: unknown) => ((o.filters[k] = v), b),
      in: (k: string, v: unknown) => ((o.filters[k] = v), b),
      then: (resolve: (r: { error: unknown }) => void) => {
        ops.push(o);
        resolve({ error: fail(o) });
      },
    };
    return b;
  };
  return { client: { from }, ops };
}

const tag = (o: Op): string => `${o.table.replace('hq_inventory_', '')}.${o.op}@${String(o.filters['location'] ?? (o.payload as { location?: string } | null)?.location ?? (Array.isArray(o.payload) ? 'rows' : o.filters['id'] ? 'id' : '?'))}`;

describe('HqStockMoveService (HQ redesign C1)', () => {
  const eisenA18 = { location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', stacks: [{ quality: 940, qty: 5 }, { quality: null, qty: 10 }], reservations: [{ id: 'r1', amount: 4, note: 'Kaelis', at: '2026-11-08T10:00:00Z', quality: 940, friendId: null, expiresAt: null }] };
  const eisenLor = { location: 'Lorville', name: 'Eisen', class_name: 'iron', qty: 9, unit: 'scu', stacks: [{ quality: 940, qty: 2 }, { quality: null, qty: 7 }], reservations: [] };

  function setup(opts: { fail?: (o: Op) => unknown; items?: unknown[]; spotsLoaded?: boolean } = {}) {
    const fake = fakeClient(opts.fail);
    const inv = {
      items: signal(opts.items ?? [eisenA18, eisenLor]),
      snapshots: signal([{ location: 'Area18' }, { location: 'Lorville' }]),
      removals: signal([{ id: 'm1', at: '2026-11-07T12:00:00Z', location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 2, unit: 'scu', quality: null, kind: 'add' }]),
      reload: vi.fn().mockName('reload').mockResolvedValue(undefined),
      exclusive: (write: (live: () => boolean) => Promise<boolean>) => write(() => true),
      error: signal<string | null>(null),
    };
    const analytics = { track: vi.fn().mockName('track') };
    registerSpotPlaces([{ id: 's1', name: 'Höhle 7', system_code: 'STANTON', parent_body: 'Daymar' }]);
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: fake },
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: HqInventoryService, useValue: inv },
        { provide: AnalyticsService, useValue: analytics },
        { provide: HqSpotsService, useValue: { loaded: signal(opts.spotsLoaded ?? true), spots: signal([]) } },
      ],
    });
    return { svc: TestBed.inject(HqStockMoveService), ops: fake.ops, inv, analytics };
  }

  afterEach(() => registerSpotPlaces([]));

  it('moves a whole entry to a saved spot: place, row, stacks, reservations, the move line, then the source row; the log follows', async () => {
    const { svc, ops, inv, analytics } = setup();
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(true);
    expect(ops.map(tag)).toEqual([
      'snapshots.upsert@spot:s1',
      'items.insert@spot:s1',
      'stacks.upsert@spot:s1',
      'reservations.insert@spot:s1',
      'removals.insert@spot:s1',
      'items.delete@Area18',
      'removals.insert@rows',
      'removals.delete@id',
      'snapshots.update@spot:s1',
      'snapshots.update@Area18',
    ]);
    expect(ops[1].payload).toEqual({ user_id: 'u1', location: 'spot:s1', name: 'Eisen', qty: 15, unit: 'scu', class_name: 'iron' });
    expect(ops[2].payload).toEqual({ user_id: 'u1', location: 'spot:s1', name: 'Eisen', quality: 940, qty: 5 });
    const r = ops[3].payload as Record<string, unknown>;
    expect(r).toMatchObject({ location: 'spot:s1', name: 'Eisen', amount: 4, note: 'Kaelis', quality: 940, created_at: '2026-11-08T10:00:00Z' });
    expect(r['id']).not.toBe('r1');
    // The move's own line: one row, from place and to place, the whole amount.
    const line = ops[4].payload as Record<string, unknown>;
    expect(line).toEqual({ user_id: 'u1', id: line['id'], location: 'spot:s1', from_location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', kind: 'move' });
    expect(typeof line['id']).toBe('string');
    expect((ops[6].payload as Record<string, unknown>[])[0]).toMatchObject({ location: 'spot:s1', at: '2026-11-07T12:00:00Z', kind: 'add', qty: 2 });
    expect(ops[7].filters['id']).toEqual(['m1']);
    expect(analytics.track).toHaveBeenCalledWith('hq:inventory_update', { change: 'move', whole: true, spot: true });
    expect(inv.reload).toHaveBeenCalled();
    expect(svc.error()).toBeNull();
  });

  it('merges into the entry the target already holds: the total grows first, then the stack', async () => {
    const { svc, ops } = setup();
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville' })).toBe(true);
    expect(ops.slice(0, 5).map(tag)).toEqual(['items.update@Lorville', 'stacks.upsert@Lorville', 'reservations.insert@Lorville', 'removals.insert@Lorville', 'items.delete@Area18']);
    expect(ops[0].payload).toEqual({ qty: 24 });
    expect((ops[1].payload as { qty: number }).qty).toBe(7);
  });

  it('moves a part out of the free amount: reservations and the older log lines stay, the source shrinks; the line carries the part', async () => {
    const { svc, ops, analytics } = setup({ items: [{ ...eisenA18, stacks: [{ quality: 940, qty: 5 }, { quality: 300, qty: 4 }, { quality: null, qty: 6 }] }] });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 8 })).toBe(true);
    // 6 unknown + 2 of Q300 leave; Lorville has a snapshot but no row here.
    expect(ops.map(tag)).toEqual(['items.insert@Lorville', 'stacks.upsert@Lorville', 'removals.insert@Lorville', 'stacks.upsert@Area18', 'items.update@Area18', 'snapshots.update@Lorville']);
    expect(ops[0].payload).toMatchObject({ qty: 8 });
    expect(ops[1].payload).toMatchObject({ quality: 300, qty: 2 });
    expect(ops[2].payload).toMatchObject({ location: 'Lorville', from_location: 'Area18', qty: 8, unit: 'scu', kind: 'move' });
    expect(ops[3].payload).toMatchObject({ quality: 300, qty: 2 });
    expect(ops[4].payload).toEqual({ qty: 7 });
    expect(analytics.track).toHaveBeenCalledWith('hq:inventory_update', { change: 'move', whole: false, spot: false });
  });

  for (const [what, refusal] of [
    ['PostgREST does not know the from_location column', { code: 'PGRST204', message: "Could not find the 'from_location' column of 'hq_inventory_removals' in the schema cache" }],
    ['Postgres has no such column', { code: '42703', message: 'column "from_location" of relation "hq_inventory_removals" does not exist' }],
    ['the kind check knows no move', { code: '23514', message: 'new row for relation "hq_inventory_removals" violates check constraint "hq_inv_rem_kind"' }],
  ] as const) {
    it(`migration not applied (${what}): the move line is skipped, the move succeeds, and it is not tried again for a while`, async () => {
      const isLine = (o: Op): boolean => o.table === 'hq_inventory_removals' && o.op === 'insert' && !Array.isArray(o.payload);
      const { svc, ops, analytics } = setup({ fail: (o) => (isLine(o) ? refusal : null) });
      expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(true);
      expect(svc.error()).toBeNull();
      // Everything after the refused line still happened: the source row went, the older lines followed, no rollback.
      expect(ops.map(tag)).toEqual([
        'snapshots.upsert@spot:s1',
        'items.insert@spot:s1',
        'stacks.upsert@spot:s1',
        'reservations.insert@spot:s1',
        'removals.insert@spot:s1',
        'items.delete@Area18',
        'removals.insert@rows',
        'removals.delete@id',
        'snapshots.update@spot:s1',
        'snapshots.update@Area18',
      ]);
      expect(analytics.track).toHaveBeenCalledWith('hq:inventory_update', { change: 'move', whole: true, spot: true });
      // The next move does not ask the database again.
      const before = ops.length;
      expect(await svc.move({ location: 'Lorville', name: 'Eisen', to: 'spot:s1' })).toBe(true);
      expect(ops.slice(before).some(isLine)).toBe(false);
    });
  }

  it('migration not applied: after the pause the line is tried again (the migration may land while the tab stays open)', async () => {
    const isLine = (o: Op): boolean => o.table === 'hq_inventory_removals' && o.op === 'insert' && !Array.isArray(o.payload);
    let applied = false;
    const { svc, ops } = setup({ fail: (o) => (isLine(o) && !applied ? { code: '42703', message: 'column "from_location" of relation "hq_inventory_removals" does not exist' } : null) });
    const t0 = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(t0);
    try {
      expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
      applied = true;
      clock.mockReturnValue(t0 + MOVE_LINE_RETRY_MS - 1);
      let before = ops.length;
      expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
      expect(ops.slice(before).some(isLine)).toBe(false);
      clock.mockReturnValue(t0 + MOVE_LINE_RETRY_MS);
      before = ops.length;
      expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
      expect(ops.slice(before).filter(isLine).length).toBe(1);
    } finally {
      clock.mockRestore();
    }
  });

  it('a line refused by another check is not read as a missing migration: the next move tries again', async () => {
    const isLine = (o: Op): boolean => o.table === 'hq_inventory_removals' && o.op === 'insert' && !Array.isArray(o.payload);
    const { svc, ops } = setup({ fail: (o) => (isLine(o) ? { code: '23514', message: 'new row for relation "hq_inventory_removals" violates check constraint "hq_inv_rem_move"' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
    const before = ops.length;
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
    expect(ops.slice(before).filter(isLine).length).toBe(1);
  });

  it('any other failure of the move line is logged and does not fail the move; the next move tries again', async () => {
    const isLine = (o: Op): boolean => o.table === 'hq_inventory_removals' && o.op === 'insert' && !Array.isArray(o.payload);
    let failing = true;
    const { svc, ops } = setup({ fail: (o) => (isLine(o) && failing ? { code: '57014', message: 'canceling statement due to statement timeout' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
    expect(svc.error()).toBeNull();
    failing = false;
    const before = ops.length;
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 2 })).toBe(true);
    expect(ops.slice(before).filter(isLine).length).toBe(1);
  });

  it('a whole move leaves earlier move lines where they are (they name both places) and carries only the other lines', async () => {
    const { svc, ops, inv } = setup();
    inv.removals.set([
      { id: 'm1', at: '2026-11-07T12:00:00Z', location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 2, unit: 'scu', quality: null, kind: 'add' },
      { id: 'v1', at: '2026-11-06T12:00:00Z', location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', quality: null, kind: 'move', from_location: 'Lorville' } as never,
    ]);
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(true);
    const carried = ops.find((o) => o.table === 'hq_inventory_removals' && Array.isArray(o.payload))!;
    expect((carried.payload as { kind: string }[]).map((p) => p.kind)).toEqual(['add']);
    expect(ops.find((o) => o.table === 'hq_inventory_removals' && o.op === 'delete')!.filters['id']).toEqual(['m1']);
  });

  it('a failed write takes the target and the move line back and reports a translated error: a new target row goes again', async () => {
    const { svc, ops, analytics, inv } = setup({ fail: (o) => (o.table === 'hq_inventory_items' && o.op === 'delete' && o.filters['location'] === 'Area18' ? { code: '57014', message: 'canceling statement due to statement timeout' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(false);
    expect(ops.slice(4).map(tag)).toEqual(['removals.insert@spot:s1', 'items.delete@Area18', 'removals.delete@id', 'items.delete@spot:s1', 'snapshots.delete@spot:s1']);
    // The compensating delete names exactly the line this move wrote.
    expect(ops[6].filters).toEqual({ user_id: 'u1', id: (ops[4].payload as { id: string }).id });
    expect(svc.error()).toBe('errors.timeout');
    expect(analytics.track).not.toHaveBeenCalled();
    expect(inv.reload).toHaveBeenCalled();
  });

  it('a failed write after a skipped move line has no line to take back', async () => {
    const { svc, ops } = setup({
      fail: (o) =>
        o.table === 'hq_inventory_removals' && o.op === 'insert'
          ? { code: 'PGRST204', message: 'no such column' }
          : o.table === 'hq_inventory_items' && o.op === 'delete' && o.filters['location'] === 'Area18'
            ? { code: 'XX000', message: 'boom' }
            : null,
    });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(false);
    expect(ops.slice(5).map(tag)).toEqual(['items.delete@Area18', 'items.delete@spot:s1', 'snapshots.delete@spot:s1']);
  });

  it('a failed merge restores the target: the move line and new reservations go, the stack and the total are set back', async () => {
    const { svc, ops } = setup({ fail: (o) => (o.table === 'hq_inventory_items' && o.op === 'delete' ? { code: 'XX000', message: 'boom' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville' })).toBe(false);
    const back = ops.slice(5);
    expect(back.map(tag)).toEqual(['removals.delete@id', 'reservations.delete@id', 'stacks.upsert@Lorville', 'items.update@Lorville']);
    expect(back[0].filters['id']).toBe((ops[3].payload as { id: string }).id);
    expect(back[1].filters['id']).toBe((ops[2].payload as { id: string }).id);
    expect((back[2].payload as { qty: number }).qty).toBe(2);
    expect(back[3].payload).toEqual({ qty: 9 });
    expect(svc.error()).toBe('errors.server');
  });

  it('a failed part restores the source stacks (its total was never lowered)', async () => {
    const { svc, ops } = setup({
      items: [{ ...eisenA18, stacks: [{ quality: 940, qty: 5 }, { quality: 300, qty: 4 }, { quality: null, qty: 6 }] }],
      fail: (o) => (o.table === 'hq_inventory_items' && o.op === 'update' && o.filters['location'] === 'Area18' ? { code: 'XX000', message: 'boom' } : null),
    });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 8 })).toBe(false);
    const back = ops.slice(5).map(tag);
    expect(back).toEqual(['removals.delete@id', 'stacks.upsert@Area18', 'stacks.upsert@Area18', 'items.delete@Lorville']);
    expect(ops.slice(6, 8).map((o) => (o.payload as { qty: number }).qty)).toEqual([5, 4]);
  });

  it('refuses a spot that is gone before any write, and never writes an untrimmed spot place', async () => {
    const { svc, ops } = setup();
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:deleted' })).toBe(false);
    expect(ops).toEqual([]);
    expect(svc.error()).toBe('hq.bestand.move.block.spotGone');
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: '  spot:s1  ' })).toBe(true);
    expect(ops.filter((o) => o.op !== 'delete' && o.op !== 'update').every((o) => JSON.stringify(o.payload).includes('"location":"spot:s1"'))).toBe(true);
  });

  it('reads the refusal of the database for a dead spot (spots not loaded yet) as "spot gone", nothing else written', async () => {
    const { svc, ops } = setup({ spotsLoaded: false, fail: (o) => (o.table === 'hq_inventory_snapshots' && o.op === 'upsert' ? { code: '23514', message: 'not one of your saved spots' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:deleted' })).toBe(false);
    expect(ops.map(tag)).toEqual(['snapshots.upsert@spot:deleted', 'snapshots.delete@spot:deleted']);
    expect(svc.error()).toBe('hq.bestand.move.block.spotGone');
  });

  it('a blocked plan writes nothing and names its reason', async () => {
    const { svc, ops } = setup();
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 12 })).toBe(false);
    expect(ops).toEqual([]);
    expect(svc.error()).toBe('hq.bestand.move.block.reserved');
  });
});
