import type { ShipCargoGrid, ShipInterior, ShipInteriorPoi } from '../codex.types';
import { BOX_SIZES } from './cargo-boxes';
import { PackGrid, PlacedBox, barsIn, fillWith, isCovered, moveBox, packGrids, packLoads, turnedGrids } from './cargo-pack';

const grid = (pos: number[], dims: number[], port = 'g'): ShipCargoGrid => ({ port, cls: port, pos, dims, scu: 1, deck: 'd' });
const inside = (cargoGrids: ShipCargoGrid[], pois: Partial<ShipInteriorPoi>[] = []): ShipInterior =>
  ({ cargoGrids, pois: pois as ShipInteriorPoi[], lifts: [], cargoScuLocated: 0, cargoGaps: [] });
const hold = (x: number, y: number, z: number, over: Partial<PackGrid> = {}): PackGrid => ({ index: 0, x, y, z, scu: x * y * z, exit: 'stern', exitKnown: true, ...over });

/** Nothing floats, overlaps or sticks out. */
function sound(boxes: readonly PlacedBox[], grids: readonly PackGrid[]): boolean {
  const cells = new Set<string>();
  for (const b of boxes) {
    const g = grids.find((k) => k.index === b.grid)!;
    if (b.x < 0 || b.y < 0 || b.z < 0 || b.x + b.w > g.x || b.y + b.l > g.y || b.z + b.h > g.z) return false;
    for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.l; y++) for (let z = b.z; z < b.z + b.h; z++) {
      const key = `${b.grid}:${x}:${y}:${z}`;
      if (cells.has(key)) return false;
      cells.add(key);
    }
  }
  return boxes.every((b) => {
    if (b.z === 0) return true;
    for (let x = b.x; x < b.x + b.w; x++) for (let y = b.y; y < b.y + b.l; y++) if (!cells.has(`${b.grid}:${x}:${y}:${b.z - 1}`)) return false;
    return true;
  });
}

describe('cargo packing', () => {
  describe('the grids as they lie in the ship', () => {
    // One module of the Caterpillar: the three grids only fit beside each other when each is turned.
    const module = [grid([0.6, 32.6, -2.8], [5, 7.5, 5]), grid([-3.8, 32.6, -2.8], [5, 1.25, 2.5]), grid([1.2, 29.5, -2.8], [1.25, 6.25, 5])];

    it('turns grids that would stand in each other', () => {
      expect(turnedGrids(module)).toEqual([true, true, true]);
    });
    it('leaves grids alone that do not touch', () => {
      expect(turnedGrids([grid([0, 0, 0], [5, 10, 2.5]), grid([0, 30, 0], [5, 10, 2.5])])).toEqual([false, false]);
      // Carrack: three in a row, 10.4 m apart.
      expect(turnedGrids([grid([-5.2, 4.1, -15], [5, 5, 5]), grid([0, 4.8, -15], [5, 3.75, 2.5]), grid([5.2, 4.3, -15], [5, 5, 5])])).toEqual([false, false, false]);
    });
    it('lists them bow first with their way out: a ramp before a side door, the stern when nothing is known', () => {
      const main = grid([0, -4.5, -3.2], [5, 6.25, 2.5]);
      const rear = grid([0, -10.9, -3.2], [1.25, 3.75, 2.5]);
      const side = { cat: 'door' as const, pos: [5.1, -2.6, -1.3], deck: 'd', door: { kind: 'hangar' as const, panel: null, breachable: true } };
      const ramp = { cat: 'ramp' as const, pos: [0, -12.9, -3.5], deck: 'd' };
      expect(packGrids(inside([rear, main], [side as never, ramp as never])).map((g) => [g.index, g.x, g.y, g.z, g.exit, g.exitKnown])).toEqual([
        [1, 4, 5, 2, 'stern', true],
        [0, 1, 3, 2, 'stern', true],
      ]);
      expect(packGrids(inside([main], [side as never]))[0]).toMatchObject({ exit: 'starboard', exitKnown: true });
      expect(packGrids(inside([main]))[0]).toMatchObject({ exit: 'stern', exitKnown: false });
    });
    it('leaves out a grid that holds no whole SCU, and answers nothing without an interior', () => {
      expect(packGrids(inside([grid([0, 0, 0], [1.25, 1.25, 1])]))).toEqual([]);
      expect(packGrids(null)).toEqual([]);
    });
  });

  describe('one size alone', () => {
    it('lays the most bars, with a pinwheel where straight rows waste more', () => {
      // 5 x 5 in bars of 3: straight 7, pinwheel 8.
      expect(barsIn(5, 5, 3).length).toBe(8);
      expect(barsIn(4, 7, 4).length).toBe(7);
      expect(barsIn(3, 3, 4)).toEqual([]);
      expect(barsIn(2, 9, 4).length).toBe(4);
    });
    it('counts what fits into a C2', () => {
      const c2 = [hold(6, 9, 4), hold(8, 15, 4, { index: 1 })];
      expect(BOX_SIZES.map((s) => fillWith(s, c2).length)).toEqual([696, 348, 160, 80, 40, 26, 20]);
      for (const s of BOX_SIZES) expect(sound(fillWith(s, c2), c2)).toBe(true);
    });
  });

  describe('loads', () => {
    it('fills a hold to the last SCU and keeps every box on its base', () => {
      const g = [hold(4, 5, 2), hold(1, 3, 2, { index: 1 })];
      const r = packLoads([{ scu: 46, sizes: null, stop: 0 }], g);
      expect(r.boxes.reduce((s, b) => s + b.size, 0)).toBe(46);
      expect(r.left).toEqual([]);
      expect(sound(r.boxes, g)).toBe(true);
    });
    it('puts the first stop nearest to the way out', () => {
      const r = packLoads([{ scu: 32, sizes: [16], stop: 0 }, { scu: 32, sizes: [16], stop: 1 }], [hold(4, 8, 2)]);
      const y = (load: number) => r.boxes.filter((b) => b.load === load).map((b) => b.y);
      // The stern is at y = 0.
      expect(Math.max(...y(0))).toBeLessThan(Math.min(...y(1)));
      const bow = packLoads([{ scu: 32, sizes: [16], stop: 0 }, { scu: 32, sizes: [16], stop: 1 }], [hold(4, 8, 2, { exit: 'bow' })]);
      expect(Math.min(...bow.boxes.filter((b) => b.load === 0).map((b) => b.y))).toBeGreaterThan(0);
    });
    it('breaks a box into smaller allowed sizes when it finds no place, else names it', () => {
      const g = [hold(4, 4, 2)];
      expect(packLoads([{ scu: 32, sizes: [16, 32], stop: 0 }], g).boxes.map((b) => b.size)).toEqual([16, 16]);
      expect(packLoads([{ scu: 32, sizes: [32], stop: 0 }], g)).toMatchObject({ boxes: [], left: [{ load: 0, size: 32 }] });
    });
    it('says what the sizes of a load cannot hold', () => {
      expect(packLoads([{ scu: 46, sizes: [8], stop: 0 }], [hold(4, 8, 2)]).rest).toEqual([6]);
    });
  });

  describe('moving a box', () => {
    const g = [hold(4, 4, 2), hold(2, 2, 2, { index: 1 })];
    const box = (id: number, x: number, y: number, z: number): PlacedBox => ({ id, size: 4, load: 0, grid: 0, x, y, z, w: 2, l: 2, h: 1 });
    const two = [box(0, 0, 0, 0), box(1, 0, 0, 1)];

    it('drops it onto the floor or onto boxes, also in another hold', () => {
      expect(moveBox(1, { grid: 0, x: 2, y: 2 }, two, g)![1]).toMatchObject({ x: 2, y: 2, z: 0 });
      expect(moveBox(1, { grid: 1, x: 0, y: 0 }, two, g)![1]).toMatchObject({ grid: 1, z: 0 });
    });
    it('refuses what has something on top, hangs over an edge or leaves the hold', () => {
      expect(isCovered(two[0], two)).toBe(true);
      expect(moveBox(0, { grid: 0, x: 2, y: 2 }, two, g)).toBeNull();
      expect(moveBox(1, { grid: 0, x: 1, y: 0 }, two, g)).toBeNull();
      expect(moveBox(1, { grid: 0, x: 3, y: 3 }, two, g)).toBeNull();
    });
    it('turns it where it stands', () => {
      const long: PlacedBox = { id: 0, size: 16, load: 0, grid: 0, x: 0, y: 0, z: 0, w: 2, l: 4, h: 2 };
      expect(moveBox(0, { grid: 0, x: 0, y: 0, turn: true }, [long], g)![0]).toMatchObject({ w: 4, l: 2 });
    });
  });
});
