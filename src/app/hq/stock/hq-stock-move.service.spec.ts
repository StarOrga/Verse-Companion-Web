import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { AnalyticsService } from '../../core/analytics.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqSpotsService } from '../spots/hq-spots.service';
import { registerSpotPlaces } from './hq-spot-places';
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
      load: vi.fn().mockName('load').mockResolvedValue(undefined),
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

  it('moves a whole entry to a saved spot: place, row, stacks, reservations, then the source row; the log follows', async () => {
    const { svc, ops, inv, analytics } = setup();
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(true);
    expect(ops.map(tag)).toEqual([
      'snapshots.upsert@spot:s1',
      'items.insert@spot:s1',
      'stacks.upsert@spot:s1',
      'reservations.insert@spot:s1',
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
    expect((ops[5].payload as Record<string, unknown>[])[0]).toMatchObject({ location: 'spot:s1', at: '2026-11-07T12:00:00Z', kind: 'add', qty: 2 });
    expect(ops[6].filters['id']).toEqual(['m1']);
    expect(analytics.track).toHaveBeenCalledWith('hq:inventory_update', { change: 'move', whole: true, spot: true });
    expect(inv.load).toHaveBeenCalled();
    expect(svc.error()).toBeNull();
  });

  it('merges into the entry the target already holds: the total grows first, then the stack', async () => {
    const { svc, ops } = setup();
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville' })).toBe(true);
    expect(ops.slice(0, 4).map(tag)).toEqual(['items.update@Lorville', 'stacks.upsert@Lorville', 'reservations.insert@Lorville', 'items.delete@Area18']);
    expect(ops[0].payload).toEqual({ qty: 24 });
    expect((ops[1].payload as { qty: number }).qty).toBe(7);
  });

  it('moves a part out of the free amount: reservations and the log stay, the source shrinks', async () => {
    const { svc, ops, analytics } = setup({ items: [{ ...eisenA18, stacks: [{ quality: 940, qty: 5 }, { quality: 300, qty: 4 }, { quality: null, qty: 6 }] }] });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 8 })).toBe(true);
    // 6 unknown + 2 of Q300 leave; Lorville has a snapshot but no row here.
    expect(ops.map(tag)).toEqual(['items.insert@Lorville', 'stacks.upsert@Lorville', 'stacks.upsert@Area18', 'items.update@Area18', 'snapshots.update@Lorville']);
    expect(ops[0].payload).toMatchObject({ qty: 8 });
    expect(ops[1].payload).toMatchObject({ quality: 300, qty: 2 });
    expect(ops[2].payload).toMatchObject({ quality: 300, qty: 2 });
    expect(ops[3].payload).toEqual({ qty: 7 });
    expect(analytics.track).toHaveBeenCalledWith('hq:inventory_update', { change: 'move', whole: false, spot: false });
  });

  it('a failed write takes the target back and reports a translated error: a new target row goes again', async () => {
    const { svc, ops, analytics, inv } = setup({ fail: (o) => (o.table === 'hq_inventory_items' && o.op === 'delete' && o.filters['location'] === 'Area18' ? { code: '57014', message: 'canceling statement due to statement timeout' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'spot:s1' })).toBe(false);
    expect(ops.slice(4).map(tag)).toEqual(['items.delete@Area18', 'items.delete@spot:s1', 'snapshots.delete@spot:s1']);
    expect(svc.error()).toBe('errors.timeout');
    expect(analytics.track).not.toHaveBeenCalled();
    expect(inv.load).toHaveBeenCalled();
  });

  it('a failed merge restores the target: new reservations go, the stack and the total are set back', async () => {
    const { svc, ops } = setup({ fail: (o) => (o.table === 'hq_inventory_items' && o.op === 'delete' ? { code: 'XX000', message: 'boom' } : null) });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville' })).toBe(false);
    const back = ops.slice(4);
    expect(back.map(tag)).toEqual(['reservations.delete@id', 'stacks.upsert@Lorville', 'items.update@Lorville']);
    expect(back[0].filters['id']).toBe((ops[2].payload as { id: string }).id);
    expect((back[1].payload as { qty: number }).qty).toBe(2);
    expect(back[2].payload).toEqual({ qty: 9 });
    expect(svc.error()).toBe('errors.server');
  });

  it('a failed part restores the source stacks (its total was never lowered)', async () => {
    const { svc, ops } = setup({
      items: [{ ...eisenA18, stacks: [{ quality: 940, qty: 5 }, { quality: 300, qty: 4 }, { quality: null, qty: 6 }] }],
      fail: (o) => (o.table === 'hq_inventory_items' && o.op === 'update' && o.filters['location'] === 'Area18' ? { code: 'XX000', message: 'boom' } : null),
    });
    expect(await svc.move({ location: 'Area18', name: 'Eisen', to: 'Lorville', amount: 8 })).toBe(false);
    const back = ops.slice(4).map(tag);
    expect(back).toEqual(['stacks.upsert@Area18', 'stacks.upsert@Area18', 'items.delete@Lorville']);
    expect(ops.slice(4, 6).map((o) => (o.payload as { qty: number }).qty)).toEqual([5, 4]);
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
