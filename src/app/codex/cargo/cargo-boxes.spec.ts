import { BOX_CELLS, BOX_SIZES, boxFits, boxPlan, cellsOf, loadableScu, sizesThatFit } from './cargo-boxes';

describe('cargo boxes', () => {
  it('every box holds as many cells as its name says', () => {
    for (const s of BOX_SIZES) expect(BOX_CELLS[s].reduce((a, b) => a * b, 1)).toBe(s);
  });

  it('turns inner metres into cells; a rounded 2.4999 is still two cells', () => {
    expect(cellsOf([5, 11.25, 2.5])).toEqual([4, 9, 2]);
    expect(cellsOf([2.4999, 1.2499, 3.7])).toEqual([2, 1, 2]);
    expect(cellsOf([])).toEqual([0, 0, 0]);
  });

  it('a box turns on the floor but never stands on its end', () => {
    expect(boxFits(32, [2, 8, 2])).toBe(true);
    expect(boxFits(32, [8, 2, 2])).toBe(true);
    expect(boxFits(32, [2, 2, 8])).toBe(false);
    expect(boxFits(8, [4, 4, 1])).toBe(false);
    expect(boxFits(4, [4, 4, 1])).toBe(true);
  });

  it('names the sizes a hold takes: Corsair up to 32, Cutlass Black up to 16, Carrack up to 16', () => {
    expect(sizesThatFit([{ dims: [5, 11.25, 2.5] }]).at(-1)).toBe(32);
    expect(sizesThatFit([{ dims: [5, 6.25, 2.5] }, { dims: [1.25, 3.75, 2.5] }]).at(-1)).toBe(16);
    expect(sizesThatFit([{ dims: [5, 5, 5] }, { dims: [5, 3.75, 2.5] }]).at(-1)).toBe(16);
    expect(sizesThatFit([])).toEqual([]);
  });

  it('splits a load into the fewest boxes the terminal deals in; the rest stays behind', () => {
    expect(boxPlan(72, [1, 2, 4, 8, 16, 24, 32])).toEqual({ boxes: [{ size: 32, count: 2 }, { size: 8, count: 1 }], scu: 72 });
    expect(boxPlan(46, [1, 2, 4, 8, 16])).toEqual({ boxes: [{ size: 16, count: 2 }, { size: 8, count: 1 }, { size: 4, count: 1 }, { size: 2, count: 1 }], scu: 46 });
    expect(boxPlan(30, [8, 16])).toEqual({ boxes: [{ size: 16, count: 1 }, { size: 8, count: 1 }], scu: 24 });
    expect(boxPlan(5, [8])).toEqual({ boxes: [], scu: 0 });
    expect(boxPlan(10, [3, 0, -1])).toEqual({ boxes: [], scu: 0 });
  });

  it('fills as much as the sizes allow, not just the largest first', () => {
    expect(boxPlan(48, [24, 32])).toEqual({ boxes: [{ size: 24, count: 2 }], scu: 48 });
    expect(boxPlan(40, [16, 24, 32])).toEqual({ boxes: [{ size: 24, count: 1 }, { size: 16, count: 1 }], scu: 40 });
    expect(boxPlan(4608, [24, 32])).toEqual({ boxes: [{ size: 32, count: 144 }], scu: 4608 });
    expect(boxPlan(1_000_000, [1, 2, 4, 8, 16, 24, 32]).scu).toBe(1_000_000);
  });

  it('the quick figure agrees with the plan for every list of sizes UEX reports', () => {
    const lists = ['1', '2', '4', '8', '16', '24', '1,2,4,8,16,24,32', '1,2,4,8', '4,8,16,24', '8,16', '8,16,24,32', '1,2', '24,32', '16,24,32'];
    for (const raw of lists) {
      const sizes = raw.split(',').map(Number);
      for (const scu of [0, 1, 7, 30, 46, 72, 100, 174, 333]) expect(loadableScu(scu, sizes), `${raw} @ ${scu}`).toBe(boxPlan(scu, sizes).scu);
    }
  });
});
