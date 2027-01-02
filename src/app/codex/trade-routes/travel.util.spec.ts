import { TerminalInfo, readOrbitMap } from '../commodities/data/terminal-places';
import { JUMP_SECONDS, QuantumDrive, minutesOf, quantumSeconds, rangeGm, wayBetween, wayGm, wayStand, waySeconds } from './travel.util';

/** Tarsus Expedition, size 1, from the 5.0 game data. */
const EXPEDITION: QuantumDrive = {
  className: 'QDRV_TARS_S01_Expedition_SCItem', name: 'Expedition', size: 1, speed: 189309104, spoolSec: 4.6, cooldownSec: 11.4,
  stageOneAccel: 8112136, stageTwoAccel: 21154770, engageSpeed: 1500, fuelPerGm: 0.0098,
};
const MAP = readOrbitMap({
  versions: ['5.0.0', '4.7.1'],
  legs: [[4, 190, 59, 0, 1798303312], [4, 360, 17, 0, 1798303312], [242, 398, 60, 1, 1779810000], [4, 394, 20, 0], [325, 397, 13, 0], [325, 396, 11, 0], [242, 395, 50, 0]],
  jumps: [
    { from: 'Stanton', to: 'Pyro', exit: 360, entry: 398 },
    { from: 'Pyro', to: 'Nyx', exit: 395, entry: 396 },
    { from: 'Stanton', to: 'Nyx', exit: 394, entry: 397 },
  ],
})!;
function t(id: number, system: string, orbitId: number | null, place: string): TerminalInfo {
  return { id, system, place, planet: null, moon: null, orbitId, orbit: null, maxBox: null, autoLoad: false, available: true };
}
const AREA18 = t(12, 'Stanton', 4, 'Area 18');
const TRESSLER = t(24, 'Stanton', 190, 'Port Tressler');
const SAMSON = t(20, 'Stanton', 4, "Samson & Son's");
const SEER = t(80, 'Pyro', 242, 'Seer');
const LEVSKI = t(90, 'Nyx', 325, 'Levski');

describe('travel time of a trade route', () => {
  it('matches the quantum model of the desktop app to the second', () => {
    // node modules/shared/verse-nav/quantum.js, same drive
    const app: [number, number][] = [[0, 4.6], [0.05, 9.338], [1, 23.434], [3, 35.306], [17, 109.259], [59, 331.118]];
    for (const [gm, sec] of app) expect(quantumSeconds(gm, EXPEDITION)!).toBeCloseTo(sec, 1);
  });

  it('a drive without its figures has no time, never a guessed one', () => {
    expect(quantumSeconds(10, { ...EXPEDITION, speed: 0 })).toBeNull();
    expect(waySeconds({ legs: [{ gm: 10, version: null, at: null }], jumps: 0 }, { ...EXPEDITION, stageOneAccel: NaN })).toBeNull();
  });

  it('one leg inside a star system, with the patch the distance comes from', () => {
    const way = wayBetween(AREA18, TRESSLER, MAP)!;
    expect(way).toEqual({ legs: [{ gm: 59, version: '5.0.0', at: '2026-12-26T16:41:52.000Z' }], jumps: 0 });
    expect(wayGm(way)).toBe(59);
    expect(wayStand(way)).toEqual({ gameVersion: '5.0', at: '2026-12-26T16:41:52.000Z', source: 'uex' });
  });

  it('inside one orbit there is a hop but no distance: spool-up counts, the flight takes seconds', () => {
    const way = wayBetween(AREA18, SAMSON, MAP)!;
    expect(way).toEqual({ legs: [{ gm: null, version: null, at: null }], jumps: 0 });
    expect(wayGm(way)).toBeNull();
    expect(wayStand(way)).toBeNull();
    expect(waySeconds(way, EXPEDITION)).toBeCloseTo(4.6);
  });

  it('two terminals of one place are no way at all', () => {
    const way = wayBetween(TRESSLER, { ...TRESSLER, id: 25 }, MAP)!;
    expect(way).toEqual({ legs: [], jumps: 0 });
    expect([wayGm(way), waySeconds(way, EXPEDITION)]).toEqual([0, 0]);
  });

  it('another star system: the leg to the gateway, the jump, the leg behind it', () => {
    const way = wayBetween(AREA18, SEER, MAP)!;
    expect(way.jumps).toBe(1);
    expect(way.legs.map((l) => l.gm)).toEqual([17, 60]);
    expect(wayStand(way)).toEqual({ gameVersion: '4.7', at: '2026-05-26T15:40:00.000Z', source: 'uex' });
    expect(waySeconds(way, EXPEDITION)).toBeCloseTo(quantumSeconds(17, EXPEDITION)! + quantumSeconds(60, EXPEDITION)! + JUMP_SECONDS);
  });

  it('takes the way with the fewest jumps, not the one through a third system', () => {
    const way = wayBetween(AREA18, LEVSKI, MAP)!;
    expect(way.jumps).toBe(1);
    expect(way.legs.map((l) => l.gm)).toEqual([20, 13]);
  });

  it('a missing orbit or distance is unknown, never zero', () => {
    expect(wayBetween(AREA18, t(1, 'Stanton', null, 'X'), MAP)).toBeNull();
    expect(wayBetween(AREA18, t(1, 'Stanton', 777, 'X'), MAP)).toBeNull();
    expect(wayBetween(AREA18, t(1, 'Terra', 5, 'X'), MAP)).toBeNull();
    expect(wayBetween(AREA18, null, MAP)).toBeNull();
  });

  it('the range comes from the tank and what the drive burns', () => {
    expect(rangeGm(0.6, EXPEDITION)).toBeCloseTo(61.2, 1);
    expect(rangeGm(null, EXPEDITION)).toBeNull();
    expect(rangeGm(0.6, { fuelPerGm: null })).toBeNull();
    expect(rangeGm(0.6, null)).toBeNull();
  });

  it('whole minutes, at least one', () => {
    expect(minutesOf(4)).toEqual({ h: 0, min: 1 });
    expect(minutesOf(29 * 60 + 40)).toEqual({ h: 0, min: 30 });
    expect(minutesOf(3840)).toEqual({ h: 1, min: 4 });
  });
});
