import { craftableFromStock, materialRows, stockIngredientClasses } from './hq-craftable';
import { stockQtyOf } from '../nachschub/nachschub-stock';

const stock = (m: Record<string, number>) => (c: string) => m[c.toLowerCase()] ?? 0;

describe('craftableFromStock (Aus meinem Lager baubar)', () => {
  it('is craftable when every material is covered', () => {
    const r = craftableFromStock([{ className: 'Iron', qty: 2 }], stock({ iron: 2 }));
    expect(r).toEqual({ craftable: true, unknown: false, missing: [] });
  });

  it('is not craftable when the stock holds too little, and names what is missing', () => {
    const r = craftableFromStock([{ className: 'Iron', qty: 3 }], stock({ iron: 1.5 }));
    expect(r.craftable).toBe(false);
    expect(r.unknown).toBe(false);
    expect(r.missing).toEqual([{ className: 'Iron', need: 3, have: 1.5, missing: 1.5 }]);
  });

  it('never calls an unknown or empty need craftable', () => {
    expect(craftableFromStock(null, stock({ iron: 99 }))).toEqual({ craftable: false, unknown: true, missing: [] });
    expect(craftableFromStock(undefined, stock({})).craftable).toBe(false);
    expect(craftableFromStock([], stock({ iron: 99 })).unknown).toBe(true);
  });

  it('treats an unresolved ingredient or one without a positive quantity as unknown need', () => {
    expect(craftableFromStock([{ className: 'Iron', qty: 1 }, { className: null, qty: 1 }], stock({ iron: 5 })).unknown).toBe(true);
    expect(craftableFromStock([{ className: 'Iron', qty: 0 }], stock({ iron: 5 })).unknown).toBe(true);
    expect(craftableFromStock([{ className: 'Iron', qty: null }], stock({ iron: 5 })).craftable).toBe(false);
  });

  it('is not craftable from an empty stock', () => {
    const r = craftableFromStock([{ className: 'Iron', qty: 1 }, { className: 'Gold', qty: 1 }], stock({}));
    expect(r.craftable).toBe(false);
    expect(r.missing.map((m) => m.className)).toEqual(['Iron', 'Gold']);
  });

  it('checks several materials and adds up duplicate rows of one class', () => {
    const need = [{ className: 'Iron', qty: 1 }, { className: 'Gold', qty: 0.5 }, { className: 'iron', qty: 1 }];
    expect(craftableFromStock(need, stock({ iron: 2, gold: 0.5 })).craftable).toBe(true);
    const short = craftableFromStock(need, stock({ iron: 1.9, gold: 1 }));
    expect(short.craftable).toBe(false);
    expect(short.missing).toEqual([{ className: 'Iron', need: 2, have: 1.9, missing: 0.1 }]);
  });

  it('ignores float noise of stock sums', () => {
    expect(craftableFromStock([{ className: 'Gold', qty: 0.3 }], stock({ gold: 0.1 + 0.2 })).craftable).toBe(true);
  });
});

describe('stock rows for the craftable check', () => {
  const rows = [
    { class_name: 'Carryable_TBO_FL_32SCU_Commodity_Metal_Iron', qty: 4, location: 'Area18' },
    { class_name: 'BP_Helmet', qty: 1, location: 'Blueprints' },
    { class_name: 'Gold', qty: 0, location: 'Area18' },
  ];

  it('drops the Sammlung place and empty rows', () => {
    expect(materialRows(rows).map((r) => r.class_name)).toEqual(['Carryable_TBO_FL_32SCU_Commodity_Metal_Iron']);
  });

  it('lets a commodity crate stand for its recipe ingredient (the Nachschub stock rule)', () => {
    const m = materialRows(rows);
    expect(stockIngredientClasses(m)).toContain('Iron');
    expect(craftableFromStock([{ className: 'Iron', qty: 4 }], (c) => stockQtyOf(m, c)).craftable).toBe(true);
    expect(craftableFromStock([{ className: 'Iron', qty: 5 }], (c) => stockQtyOf(m, c)).craftable).toBe(false);
  });
});
