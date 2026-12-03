import { type MovePlan, type MoveRow, grownStacks, isMovePlan, partStacks, planMove, shrunkStacks } from './hq-stock-move';

const row = (over: Partial<MoveRow> = {}): MoveRow => ({ location: 'Area18', name: 'Eisen', class_name: 'iron', qty: 15, unit: 'scu', stacks: [], reservations: [], ...over });
const res = (amount: number, quality: number | null = null, id = `r${amount}`) => ({ id, amount, note: 'Kaelis', at: '2026-11-08T10:00:00Z', quality });
const plan = (...a: Parameters<typeof planMove>): MovePlan => {
  const p = planMove(...a);
  if (!isMovePlan(p)) throw new Error(`blocked: ${p.block}`);
  return p;
};
const block = (...a: Parameters<typeof planMove>): string => {
  const p = planMove(...a);
  return isMovePlan(p) ? 'none' : p.block;
};

describe('planMove (HQ redesign C1)', () => {
  it('moves a whole entry to a saved spot with its stacks and reservations; the source row goes', () => {
    const src = row({ stacks: [{ quality: 940, qty: 5 }, { quality: 620, qty: 10 }], reservations: [res(4, 940)] });
    const p = plan(src, null, 'spot:s1');
    expect(p.whole).toBe(true);
    expect(p.source).toBeNull();
    expect(p.to).toBe('spot:s1');
    expect(p.target).toEqual({ existed: false, qtyBefore: 0, qty: 15, stacksBefore: [], stacks: [{ quality: 940, qty: 5 }, { quality: 620, qty: 10 }], className: 'iron' });
    expect(p.reservations.map((r) => r.amount)).toEqual([4]);
  });

  it('merges into the same item at the target: totals add, stacks add per quality, the target keeps its class name', () => {
    const src = row({ stacks: [{ quality: 620, qty: 10 }] });
    const tgt = row({ location: 'Lorville', class_name: 'iron_lorville', qty: 9, stacks: [{ quality: 620, qty: 4 }, { quality: 410, qty: 5 }] });
    const p = plan(src, tgt, 'Lorville');
    expect(p.target.existed).toBe(true);
    expect(p.target.qtyBefore).toBe(9);
    expect(p.target.qty).toBe(24);
    expect(p.target.stacks).toEqual([{ quality: 620, qty: 14 }, { quality: 410, qty: 5 }]);
    expect(p.target.className).toBe('iron_lorville');
  });

  it('an amount equal to the total is the whole entry; no amount is the whole entry', () => {
    expect(plan(row(), null, 'Lorville', 15).whole).toBe(true);
    expect(plan(row(), null, 'Lorville').amount).toBe(15);
  });

  it('a part leaves the unknown remainder first, then the lowest quality; reservations stay with the rest', () => {
    const src = row({ stacks: [{ quality: 940, qty: 5 }, { quality: 620, qty: 6 }], reservations: [res(2)] });
    // 4 unknown, 6 of Q620, 5 of Q940; 13 free.
    const p = plan(src, null, 'Lorville', 7);
    expect(p.whole).toBe(false);
    expect(p.reservations).toEqual([]);
    expect(p.target.qty).toBe(7);
    expect(p.target.stacks).toEqual([{ quality: 620, qty: 3 }]);
    expect(p.source).toEqual({ qtyBefore: 15, stacksBefore: [{ quality: 940, qty: 5 }, { quality: 620, qty: 6 }], qty: 8, stacks: [{ quality: 940, qty: 5 }, { quality: 620, qty: 3 }] });
  });

  it('a part never eats into a stack a reservation names', () => {
    const src = row({ qty: 10, stacks: [{ quality: 500, qty: 6 }, { quality: 900, qty: 4 }], reservations: [res(5, 500)] });
    expect(partStacks(src, 5)).toEqual([{ quality: 500, qty: 1 }, { quality: 900, qty: 4 }]);
  });

  it('a part larger than the free amount is blocked, the whole entry is not', () => {
    const src = row({ reservations: [res(10)] });
    expect(block(src, null, 'Lorville', 6)).toBe('reserved');
    expect(block(src, null, 'Lorville', 5)).toBe('none');
    expect(block(src, null, 'Lorville')).toBe('none');
  });

  it('blocks: no target, the same place, a bad amount, another unit at the target', () => {
    expect(block(row(), null, '  ')).toBe('noTarget');
    expect(block(row(), null, 'Area18')).toBe('samePlace');
    expect(block(row(), null, 'Lorville', 0)).toBe('amount');
    expect(block(row(), null, 'Lorville', 16)).toBe('amount');
    expect(block(row(), row({ location: 'Lorville', unit: 'pcs' }), 'Lorville')).toBe('unit');
  });

  it('blocks when the merged entry would break the limits of the database (50 reservations, 20 quality stacks)', () => {
    const many = (n: number, from: number) => Array.from({ length: n }, (_, i) => res(0.1, null, `x${from + i}`));
    expect(block(row({ reservations: many(30, 0) }), row({ location: 'Lorville', reservations: many(21, 100) }), 'Lorville')).toBe('tooManyReservations');
    const stacks = (n: number, from: number) => Array.from({ length: n }, (_, i) => ({ quality: from + i, qty: 1 }));
    expect(block(row({ qty: 15, stacks: stacks(15, 1) }), row({ location: 'Lorville', qty: 15, stacks: stacks(15, 500) }), 'Lorville')).toBe('tooManyQualities');
  });

  it('trims the target, so a spot place is written exactly as the database knows it', () => {
    expect(plan(row(), null, '  spot:s1 ').to).toBe('spot:s1');
  });

  it('stale stacks (more than the total) count as unknown and move as such', () => {
    const p = plan(row({ qty: 3, stacks: [{ quality: 700, qty: 9 }] }), null, 'Lorville');
    expect(p.target.stacks).toEqual([]);
  });

  it('grownStacks / shrunkStacks give the write order: larger and new ones, smaller and gone ones', () => {
    const before = [{ quality: 900, qty: 4 }, { quality: 500, qty: 6 }];
    const after = [{ quality: 900, qty: 4 }, { quality: 500, qty: 2 }, { quality: 300, qty: 1 }];
    expect(grownStacks(before, after)).toEqual([{ quality: 300, qty: 1 }]);
    expect(shrunkStacks(before, after)).toEqual([{ quality: 500, qty: 2 }]);
    expect(shrunkStacks(before, [{ quality: 900, qty: 4 }])).toEqual([{ quality: 500, qty: 0 }]);
  });
});
