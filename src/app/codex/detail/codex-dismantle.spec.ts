import type { MaterialPrice } from '../../hq/mining/data/work-order-prices.service';
import { scrapInfo } from '../../hq/data/scrap-info';
import { dismantleValue, dismantleView } from './codex-dismantle';

const name = (c: string) => c.replace(/_/g, ' ');
const price = (map: Record<string, number>, source: MaterialPrice['source'] = 'live') => (id: string): MaterialPrice => ({
  materialId: id,
  price: map[id] ?? 0,
  source,
  updatedAt: null,
  terminal: null,
});

describe('dismantleView (#1223)', () => {
  it('lists the yield with names and reference-list ids', () => {
    const raw = [{ material: 'Iron', amount: 0.245 }, { material: 'Laranite', amount: 0.07 }, { material: 'Fancy_Widget', amount: 1 }];
    const v = dismantleView(scrapInfo({ dismantle_yield: raw, dismantlable: true }), raw, '15 s', name)!;
    expect(v.state).toBe('yes');
    expect(v.time).toBe('15 s');
    expect(v.empty).toBe(false);
    expect(v.lines.map((l) => [l.name, l.amount, l.materialId])).toEqual([
      ['Iron', 0.245, 'iron'],
      ['Laranite', 0.07, 'laranite'],
      ['Fancy Widget', 1, null],
    ]);
  });

  it('marks an all-blacklisted yield ([]) apart from an unknown one (null)', () => {
    expect(dismantleView(scrapInfo({ dismantle_yield: [], dismantlable: true }), [], null, name)?.empty).toBe(true);
    const unknownYield = dismantleView(scrapInfo({ dismantle_yield: null, dismantlable: true }), null, null, name)!;
    expect(unknownYield.state).toBe('yes');
    expect(unknownYield.empty).toBe(false);
    expect(unknownYield.lines).toEqual([]);
  });

  it('says "no" for a blacklisted item and nothing when the row knows nothing at all', () => {
    expect(dismantleView(scrapInfo({ dismantlable: false }), null, null, name)?.state).toBe('no');
    expect(dismantleView(scrapInfo({}), null, null, name)).toBeNull();
    // A dismantle time alone is still worth a line.
    expect(dismantleView(scrapInfo({}), null, '15 s', name)?.state).toBe('unknown');
  });
});

describe('dismantleValue (#1223)', () => {
  const lines = dismantleView(
    scrapInfo({ dismantle_yield: [{ material: 'Iron', amount: 0.5 }, { material: 'Tin', amount: 2 }] }),
    null, null, name,
  )!.lines;

  it('prices each line at its sale price and sums them', () => {
    const v = dismantleValue(lines, price({ iron: 1000, tin: 100 }));
    expect(v.lines.map((l) => l.value)).toEqual([500, 200]);
    expect(v.total).toBe(700);
    expect(v.partial).toBe(false);
    expect(v.usesReference).toBe(false);
  });

  it('leaves a material without a price out and calls the total partial', () => {
    const v = dismantleValue(lines, price({ iron: 1000 }));
    expect(v.lines[1].value).toBeNull();
    expect(v.total).toBe(500);
    expect(v.partial).toBe(true);
  });

  it('has no total when nothing is priced, and flags list prices', () => {
    expect(dismantleValue(lines, price({})).total).toBeNull();
    expect(dismantleValue(lines, price({ iron: 1, tin: 1 }, 'reference')).usesReference).toBe(true);
  });

  it('never prices a material that is not on the reference list', () => {
    const odd = [{ material: 'Fancy_Widget', name: 'Fancy Widget', amount: 1, materialId: null }];
    const v = dismantleValue(odd, () => { throw new Error('must not be asked'); });
    expect(v.total).toBeNull();
    expect(v.partial).toBe(true);
  });
});
