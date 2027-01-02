import { readOrbitMap, readTerminals } from './terminal-places';

describe('terminal places (answer of the price proxy)', () => {
  it('reads the terminals and leaves malformed ones out', () => {
    const map = readTerminals([{ id: 12, system: 'Stanton', place: 'Area 18', orbitId: 4, maxBox: 32, autoLoad: true }, { system: 'x' }, null, { id: 13, maxBox: 0, orbitId: 0, available: false }]);
    expect([...map.keys()]).toEqual([12, 13]);
    expect(map.get(12)).toEqual({ id: 12, system: 'Stanton', place: 'Area 18', planet: null, moon: null, orbitId: 4, orbit: null, maxBox: 32, autoLoad: true, available: true });
    expect(map.get(13)).toEqual(expect.objectContaining({ maxBox: null, orbitId: null, available: false }));
    expect(readTerminals(undefined).size).toBe(0);
  });

  it('a distance reads the same both ways round and names its patch', () => {
    const map = readOrbitMap({ versions: ['5.0.0'], legs: [[4, 190, 59, 0, 1798303312], [4, 5, 0, 0], ['x', 1, 2, 0], null], jumps: [] })!;
    expect(map.size).toBe(1);
    expect(map.distance(190, 4)).toEqual({ gm: 59, version: '5.0.0', at: '2026-12-26T16:41:52.000Z' });
    expect(map.distance(4, 5)).toBeNull();
  });

  it('an answer without distances is no map', () => {
    expect(readOrbitMap({ legs: [] })).toBeNull();
    expect(readOrbitMap(null)).toBeNull();
  });

  it('finds every chain of jumps without passing a system twice', () => {
    const jumps = [['A', 'B'], ['B', 'A'], ['B', 'C'], ['A', 'C']].map(([from, to], i) => ({ from, to, exit: i + 1, entry: i + 11 }));
    const map = readOrbitMap({ versions: [], legs: [[1, 2, 3, 0]], jumps })!;
    expect(map.chains('A', 'C').map((c) => c.map((j) => `${j.from}${j.to}`))).toEqual([['AB', 'BC'], ['AC']]);
    expect(map.chains('C', 'A')).toEqual([]);
  });
});
