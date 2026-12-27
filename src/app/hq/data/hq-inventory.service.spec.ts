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
  function make(items: Row[], stacks: Row[] = [], user = signal<{ id: string } | null>({ id: 'u1' })) {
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
            return call.target === 'hq_inventory_items' && onWrite ? onWrite() : {};
          }
          if (failReads) return { error: { message: 'boom', code: '500' } };
          const all = [...(call.target === 'hq_inventory_stacks' ? stacks : items)];
          const [from, to] = (chainArgs(call, 'range') as [number, number] | undefined) ?? [0, all.length];
          return { data: all.slice(from, Math.min(to + 1, from + 1000)) };
        }
        return { data: [] };
      },
    });
    calls = server.calls;
    TestBed.configureTestingModule({
      providers: [server.provider, { provide: AuthService, useValue: { user } }],
    });
    return TestBed.inject(HqInventoryService);
  }
  const item = (n: number, qty = 5): Row => ({ user_id: 'u1', location: 'Area18', name: `Item ${String(n).padStart(4, '0')}`, qty, unit: 'pcs', class_name: null, updated_at: NOW });
  let calls: unknown[] = [];
  let gate: Promise<void> = Promise.resolve();
  let failReads = false;
  /** What happens to a write of an item: stored without an answer that says so, stored but not answered yet, or never answered. */
  let onWrite: (() => Promise<object>) | null = null;
  beforeEach(() => {
    gate = Promise.resolve();
    failReads = false;
    onWrite = null;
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

  it('two additions at the same time both count, and a write for an account that is gone does nothing', async () => {
    const items = [item(1)];
    const user = signal<{ id: string } | null>({ id: 'u1' });
    const svc = make(items, [], user);
    await svc.load();
    expect(await Promise.all([svc.addStock('Area18', 'Item 0001', 1, 'pcs'), svc.addStock('Area18', 'Item 0001', 2, 'pcs')])).toEqual([true, true]);
    expect(items[0]['qty']).toBe(8);
    const late = svc.addStock('Area18', 'Item 0001', 1, 'pcs');
    user.set({ id: 'u2' });
    expect(await late).toBe(false);
    expect(items[0]['qty']).toBe(8);
  });

  it('a write that landed although it reported an error is counted by the next one', async () => {
    const items = [item(1)];
    const svc = make(items);
    await svc.load();
    onWrite = async () => ({ error: { message: 'Failed to fetch' } });
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(false);
    expect(svc.error()).not.toBeNull();
    expect(svc.items()[0].qty).toBe(6);
    onWrite = null;
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(true);
    expect(items[0]['qty']).toBe(7);
  });

  it('stored is stored: a failed read after the write is no reason to add again, and the next write reads first', async () => {
    const items = [item(1)];
    const svc = make(items);
    await svc.load();
    onWrite = async () => {
      failReads = true;
      return {};
    };
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(true);
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(false);
    expect(items[0]['qty']).toBe(6);
    onWrite = null;
    failReads = false;
    expect(await svc.addStock('Area18', 'Item 0001', 1, 'pcs')).toBe(true);
    expect(items[0]['qty']).toBe(7);
  });

  it('a write without an answer ends in an error, lets the next one through and takes no further step when it wakes up', async () => {
    const items = [item(1)];
    const stacks: Row[] = [];
    const svc = make(items, stacks);
    await svc.load();
    svc.writeWaitMs = 60;
    let wake: (v: object) => void = () => undefined;
    onWrite = () => new Promise((res) => (wake = res));
    const hung = svc.addStock('Area18', 'Item 0001', 1, 'pcs', null, null, 700);
    const next = svc.addStock('Area18', 'Item 0001', 2, 'pcs');
    expect(await hung).toBe(false);
    expect(svc.error()).toBe('errors.timeout');
    onWrite = null;
    expect(await next).toBe(true);
    expect(items[0]['qty']).toBe(8);
    const sent = calls.length;
    wake({});
    await new Promise((r) => setTimeout(r, 20));
    expect(calls.length).toBe(sent);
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

describe('HqInventoryService.undoTakeOut', () => {
  type Row = Record<string, unknown>;
  const key = (r: Row) => `${r['location']}|${r['name']}`;

  /** A small server with the three tables and the database's rule: reservations and stacks never exceed the total. */
  function make() {
    const db = {
      items: [{ location: 'Area18', name: 'Iron', qty: 10, unit: 'scu', class_name: 'iron', origin: 'ingame' }] as Row[],
      stacks: [{ location: 'Area18', name: 'Iron', quality: 500, qty: 3 }, { location: 'Area18', name: 'Iron', quality: 900, qty: 4 }] as Row[],
      res: [
        { id: 'old', location: 'Area18', name: 'Iron', amount: 3, note: 'A', quality: null, friend_id: null, expires_at: null, created_at: '2026-12-01T00:00:00Z' },
        { id: 'new', location: 'Area18', name: 'Iron', amount: 5, note: 'B', quality: null, friend_id: null, expires_at: null, created_at: '2026-12-02T00:00:00Z' },
      ] as Row[],
    };
    const sum = (l: Row[], k: string, f: string) => l.filter((r) => key(r) === k).reduce((t, r) => t + Number(r[f]), 0);
    let fresh = 0;
    const server = fakeSupabase({
      answer: (call) => {
        const table = call.target === 'hq_inventory_items' ? 'items' : call.target === 'hq_inventory_stacks' ? 'stacks' : call.target === 'hq_inventory_reservations' ? 'res' : null;
        if (!table) return { data: [] };
        const where = call.chain.filter(([m]) => m === 'eq').map(([, a]) => a as [string, unknown]).filter(([c]) => c !== 'user_id');
        const hit = (r: Row) => where.every(([c, v]) => r[c] === v);
        const next = { ...db, [table]: db[table].map((r) => ({ ...r })) };
        const put = (chainArgs(call, 'upsert') ?? chainArgs(call, 'insert'))?.[0] as Row | undefined;
        const patch = chainArgs(call, 'update')?.[0] as Row | undefined;
        if (put) {
          const same = (r: Row) => key(r) === key(put) && (table === 'items' || (table === 'stacks' && r['quality'] === put['quality']));
          const old = next[table].find(same);
          if (old) Object.assign(old, put);
          else next[table].push(table === 'res' ? { id: `r${++fresh}`, ...put } : { ...put });
        } else if (patch) next[table].filter(hit).forEach((r) => Object.assign(r, patch));
        else if (chainArgs(call, 'delete')) {
          const gone = next[table].filter(hit);
          next[table] = next[table].filter((r) => !hit(r));
          if (table === 'items') {
            next.stacks = next.stacks.filter((r) => !gone.some((g) => key(g) === key(r)));
            next.res = next.res.filter((r) => !gone.some((g) => key(g) === key(r)));
          }
        } else return { data: db[table] };
        for (const i of next.items) {
          if (sum(next.stacks, key(i), 'qty') > Number(i['qty']) || sum(next.res, key(i), 'amount') > Number(i['qty'])) return { error: { message: 'more than the total', code: '23514' } };
        }
        Object.assign(db, next);
        return { data: [] };
      },
    });
    TestBed.configureTestingModule({ providers: [server.provider, { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } }] });
    return { svc: TestBed.inject(HqInventoryService), db };
  }
  const state = (db: { items: Row[]; stacks: Row[]; res: Row[] }) => ({
    items: db.items.map((r) => [r['qty'], r['class_name'], r['origin']]),
    stacks: db.stacks.map((r) => [r['quality'], r['qty']]).sort((a, b) => Number(a[0]) - Number(b[0])),
    res: db.res.map((r) => [r['note'], r['amount'], r['created_at']]).sort(),
  });

  for (const amount of [4, 8, 10]) {
    it(`brings back the amount, its stacks and the cut reservations (${amount} of 10 taken)`, async () => {
      const { svc, db } = make();
      await svc.load();
      const start = state(db);
      const before = svc.items()[0];
      expect(await svc.takeOut(before, amount)).toBe(true);
      expect(state(db)).not.toEqual(start);
      expect(await svc.undoTakeOut(before, amount)).toBe(true);
      expect(state(db)).toEqual(start);
    });
  }

  it('a reservation that was only cut and has ended since stays ended', async () => {
    const { svc, db } = make();
    await svc.load();
    const before = svc.items()[0];
    await svc.takeOut(before, 4);
    await svc.endReservation(before, 1, false);
    expect(await svc.undoTakeOut(before, 4)).toBe(true);
    expect(db.res.map((r) => r['note'])).toEqual(['A']);
    expect(db.items[0]['qty']).toBe(10);
  });
});
