import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../../auth/auth.service';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { chainArgs, fakeSupabase } from '../../testing/fake-supabase';
import type { HqInventoryItemRow } from './hq-db.types';
import { HqInventoryService } from './hq-inventory.service';

/** A chainable, awaitable stand-in for a PostgREST builder: every call returns itself, awaiting yields `result`. */
function builder(result: { data: unknown; error: unknown }, calls: string[]) {
  const b: Record<string, unknown> = {};
  const proxy: object = new Proxy(b, {
    get: (_t, prop) => {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res(result);
      return (...args: unknown[]) => {
        calls.push(String(prop) + (prop === 'update' ? JSON.stringify(args[0]) : ''));
        return proxy;
      };
    },
  });
  return proxy;
}

describe('HqInventoryService.endReservation', () => {
  function make(fail: boolean) {
    const calls: string[] = [];
    const result = { data: [], error: fail ? { message: 'boom', code: '500' } : null };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseClientProvider, useValue: { client: { from: () => builder(result, calls) } } },
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
      ],
    });
    const svc = TestBed.inject(HqInventoryService);
    // After "add 3, reserve 4, undo add" the row holds 2 pieces but 4 stay reserved.
    svc.items.set([
      { location: 'L', name: 'Item', qty: 2, unit: 'pcs', class_name: null, reservations: [{ amount: 4, note: 'x', at: '2026-11-09T00:00:00Z' }] } as unknown as HqInventoryItemRow,
    ]);
    return { svc, calls };
  }

  it('hands out more than is left: the row goes instead of a silent refusal', async () => {
    const { svc, calls } = make(false);
    expect(await svc.endReservation({ location: 'L', name: 'Item' }, 0, true)).toBe(true);
    expect(calls).toContain('delete');
    expect(svc.error()).toBeNull();
  });

  it('a refused write always sets an error', async () => {
    const { svc } = make(false);
    expect(await svc.setAmount({ location: 'L', name: 'Item' }, 1e12)).toBe(false);
    expect(svc.error()).toBe('errors.generic');
  });
});

describe('HqInventoryService: load({ reuse })', () => {
  it('reads the six tables once for everything that opens with a page, and again for another account', async () => {
    const user = signal<{ id: string } | null>({ id: 'a' });
    const from = vi.fn().mockImplementation(() => builder({ data: [], error: null }, []));
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseClientProvider, useValue: { client: { from } } }, { provide: AuthService, useValue: { user } }],
    });
    const svc = TestBed.inject(HqInventoryService);
    TestBed.tick();
    await svc.load({ reuse: true });
    await svc.load({ reuse: true });
    expect(from).toHaveBeenCalledTimes(6);
    await svc.load();
    expect(from).toHaveBeenCalledTimes(12);
    user.set({ id: 'b' });
    TestBed.tick();
    await svc.load({ reuse: true });
    expect(from).toHaveBeenCalledTimes(18);
  });
});

describe('HqInventoryService: whose rows', () => {
  it('another account starts empty, and a late answer for the one before is dropped', async () => {
    const user = signal<{ id: string } | null>({ id: 'a' });
    const row = { location: 'L', name: 'Item', qty: 2, unit: 'pcs', class_name: null };
    let open: () => void = () => undefined;
    let gate: Promise<void> = Promise.resolve();
    const answer = (): object => new Proxy({}, { get: (_t, p) => (p === 'then' ? (res: (v: unknown) => unknown) => gate.then(() => res({ data: [row], error: null })) : () => answer()) });
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseClientProvider, useValue: { client: { from: () => answer() } } }, { provide: AuthService, useValue: { user } }],
    });
    const svc = TestBed.inject(HqInventoryService);
    TestBed.tick();
    await svc.load();
    expect(svc.items()).toHaveLength(1);

    gate = new Promise((res) => (open = res));
    const late = svc.load();
    user.set({ id: 'b' });
    TestBed.tick();
    expect(svc.items()).toEqual([]);
    expect(svc.loaded()).toBe(false);
    open();
    await late;
    expect(svc.items()).toEqual([]);
    expect(svc.loaded()).toBe(false);
    await svc.load();
    expect(svc.items()).toHaveLength(1);
  });
});

describe('HqInventoryService: every row counts', () => {
  const NOW = '2026-12-01T00:00:00Z';
  type Row = Record<string, unknown>;

  /** A server that answers at most 1000 rows per request, like the real API; `items` is what it holds. */
  function make(items: Row[], stacks: Row[] = []) {
    const server = fakeSupabase({
      answer: async (call) => {
        await gate;
        if (call.target === 'hq_inventory_stacks' || call.target === 'hq_inventory_items') {
          const up = chainArgs(call, 'upsert');
          if (up) {
            const row = up[0] as Row;
            const at = items.findIndex((i) => i['name'] === row['name'] && i['location'] === row['location']);
            if (at >= 0) items[at] = { ...items[at], ...row };
            else items.push(row);
            return {};
          }
          if (failReads) return { error: { message: 'boom', code: '500' } };
          const all = [...(call.target === 'hq_inventory_stacks' ? stacks : items)];
          const [from, to] = (chainArgs(call, 'range') as [number, number] | undefined) ?? [0, all.length];
          return { data: all.slice(from, Math.min(to + 1, from + 1000)) };
        }
        return { data: [] };
      },
    });
    TestBed.configureTestingModule({
      providers: [server.provider, { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } }],
    });
    return TestBed.inject(HqInventoryService);
  }
  const item = (n: number, qty = 5): Row => ({ user_id: 'u1', location: 'Area18', name: `Item ${String(n).padStart(4, '0')}`, qty, unit: 'pcs', class_name: null, updated_at: NOW });
  let gate: Promise<void> = Promise.resolve();
  let failReads = false;
  beforeEach(() => {
    gate = Promise.resolve();
    failReads = false;
  });

  it('reads past the 1000 rows the API answers at once, items and stacks', async () => {
    const items = Array.from({ length: 1203 }, (_, i) => item(i));
    const svc = make(items, items.map((i) => ({ location: i['location'], name: i['name'], quality: 700, qty: 2 })));
    await svc.load();
    expect(svc.items()).toHaveLength(1203);
    expect(svc.items()[1202].stacks?.find((s) => s.quality === 700)?.qty).toBe(2);
  });

  it('adds to an item beyond row 1000 instead of overwriting its amount', async () => {
    const items = Array.from({ length: 1203 }, (_, i) => item(i));
    const svc = make(items);
    await svc.load();
    expect(await svc.addStock('Area18', 'Item 1202', 1, 'pcs')).toBe(true);
    expect(items[1202]['qty']).toBe(6);
  });

  it('adding before the stock was loaded loads it first; when that fails nothing is written', async () => {
    const items = [item(1)];
    const svc = make(items);
    failReads = true;
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(false);
    expect(svc.error()).not.toBeNull();
    failReads = false;
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(true);
    expect(items[0]['qty']).toBe(6);
  });

  it('an addition shows its new amount even when an older read was still running', async () => {
    const items = [item(1)];
    const svc = make(items);
    await svc.load();
    let open: () => void = () => undefined;
    gate = new Promise((res) => (open = res));
    const older = svc.load();
    const added = svc.addStock('Area18', 'Item 0001', 1, 'pcs');
    open();
    await Promise.all([older, added]);
    expect(svc.items()[0].qty).toBe(6);
  });
});
