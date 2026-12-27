import type { StockItem } from './hq-stock-model';
import { buildTiles, categoryCounts, filterTiles, pageOf } from './hq-stock-tiles';

const row = (location: string, name: string, qty: number, class_name: string | null = null, unit: 'pcs' | 'scu' = 'pcs'): StockItem => ({
  location,
  name,
  qty,
  class_name,
  unit,
});

describe('buildTiles', () => {
  const rows = [
    row('Cutlass Black', 'Medpen', 2, 'medpen'),
    row('Lorville', 'Medpen', 5, 'medpen'),
    row('Lorville', 'P4-AR', 1, 'ksar_rifle_p4ar'),
    row('', 'Aluminium', 0.5, 'aluminium', 'scu'),
    row('Blueprints', 'Gallant', 1, 'gallant_bp'),
    row('Lorville', 'Leer', 0, 'empty'),
  ];

  it('folds one thing over all places, largest stack first', () => {
    const t = buildTiles(rows, 'Blueprints');
    const medpen = t.find((x) => x.key === 'medpen')!;
    expect(medpen.qty).toBe(7);
    expect(medpen.places).toEqual(['Lorville', 'Cutlass Black']);
  });

  it('skips the Sammlung place and empty rows, keeps place-free rows without a place', () => {
    const t = buildTiles(rows, 'Blueprints');
    expect(t.map((x) => x.key)).toEqual(['medpen', 'ksar_rifle_p4ar', 'aluminium']);
    expect(t[2].places).toEqual([]);
    expect(t[2].unit).toBe('scu');
  });

  it('filters by category and text and counts categories', () => {
    const t = buildTiles(rows, 'Blueprints');
    expect(filterTiles(t, 'weapons', '').map((x) => x.key)).toEqual(['ksar_rifle_p4ar']);
    expect(filterTiles(t, null, 'MED').map((x) => x.key)).toEqual(['medpen']);
    expect(categoryCounts(t).get('materials')).toBe(1);
  });
});

describe('pageOf', () => {
  it('pages a list and clamps the page', () => {
    const list = Array.from({ length: 43 }, (_, i) => i);
    expect(pageOf(list, 0, 22)).toEqual(expect.objectContaining({ from: 1, to: 22, pages: 2, total: 43 }));
    expect(pageOf(list, 9, 22)).toEqual(expect.objectContaining({ page: 1, from: 23, to: 43 }));
    expect(pageOf([], 0, 5)).toEqual(expect.objectContaining({ from: 0, to: 0, pages: 1 }));
  });
});
