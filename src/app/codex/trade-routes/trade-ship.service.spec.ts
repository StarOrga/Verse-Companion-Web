import { TestBed } from '@angular/core/testing';
import { SupabaseClientProvider } from '../../core/supabase.client';
import { CodexService } from '../codex.service';
import { TradeShipService, readDrive, readShipFit } from './trade-ship.service';

const DRIVE_ROW = {
  class_name: 'QDRV_RSI_S01_Atlas', name_localized: 'Atlas', size: 1,
  q: { 'params.driveSpeed': 2e8, 'params.spoolUpTime': 4.6, 'params.cooldownTime': 10, 'params.stageOneAccelRate': 4e6, 'params.stageTwoAccelRate': 2e7, 'params.engageSpeed': 1e6, quantumFuelRequirement: 0.01 },
};
const SHIP_ROW = {
  class_name: 'DRAK_Cutlass_Black', cargo_scu: 46, quantum_fuel: 1.2, located: 46,
  grids: [{ dims: [5, 6.25, 2.5] }, { dims: [1.25, 3.75, 2.5] }],
  loadout: [{ itemPortName: 'hardpoint_quantum', entityClassName: 'QDRV_RSI_S01_Atlas', entries: [] }],
};

describe('trade ship service', () => {
  it('reads a drive, and refuses one without the figures the time needs', () => {
    expect(readDrive(DRIVE_ROW)).toEqual({
      className: 'QDRV_RSI_S01_Atlas', name: 'Atlas', size: 1, speed: 2e8, spoolSec: 4.6, cooldownSec: 10, stageOneAccel: 4e6, stageTwoAccel: 2e7, engageSpeed: 1e6, fuelPerGm: 0.01,
    });
    expect(readDrive({ ...DRIVE_ROW, q: { ...DRIVE_ROW.q, 'params.driveSpeed': null } })).toBeNull();
    expect(readDrive({ ...DRIVE_ROW, name_localized: null })).toBeNull();
  });

  it('reads the stock drive, the tank and the box sizes the grids take', () => {
    expect(readShipFit(SHIP_ROW, new Set(['QDRV_RSI_S01_Atlas']))).toEqual({
      driveClass: 'QDRV_RSI_S01_Atlas', quantumFuel: 1.2, boxSizes: [1, 2, 4, 8, 16], hasGrids: true,
    });
  });

  it('rules no box size out while the build does not place every grid', () => {
    expect(readShipFit({ ...SHIP_ROW, located: 40 }, new Set()).boxSizes).toBeNull();
    expect(readShipFit({ ...SHIP_ROW, grids: null }, new Set())).toMatchObject({ boxSizes: null, hasGrids: false, driveClass: null });
  });

  describe('reading', () => {
    let rows: Record<string, unknown>;
    let asked: string[];
    const service = () => {
      const client = {
        from: (table: string) => {
          asked.push(table);
          const q: Record<string, unknown> = {};
          for (const m of ['select', 'eq', 'gt']) q[m] = () => q;
          q['maybeSingle'] = () => Promise.resolve(rows['one']);
          q['then'] = (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(rows[table]).then(ok, no);
          return q;
        },
      };
      TestBed.configureTestingModule({
        providers: [
          { provide: SupabaseClientProvider, useValue: { client } },
          { provide: CodexService, useValue: { loadCurrentBuild: () => Promise.resolve({ id: 'b1' }) } },
        ],
      });
      return TestBed.inject(TradeShipService);
    };
    beforeEach(() => (asked = []));

    it('lists one entry per ship name, the plain hull before its variants, by name', async () => {
      rows = {
        codex_ships: {
          data: [
            { class_name: 'MISC_Freelancer_MAX_Exec', name_localized: 'Freelancer MAX', cargo_scu: 120 },
            { class_name: 'MISC_Freelancer_MAX', name_localized: 'Freelancer MAX', cargo_scu: 120 },
            { class_name: 'CRUS_C2', name_localized: null, name: { en: 'C2 Hercules' }, cargo_scu: 696 },
            { class_name: 'TEST', name_localized: null, name: null, cargo_scu: 5 },
          ],
        },
      };
      expect(await service().cargoShips()).toEqual([
        { className: 'CRUS_C2', name: 'C2 Hercules', scu: 696 },
        { className: 'MISC_Freelancer_MAX', name: 'Freelancer MAX', scu: 120 },
      ]);
    });

    it('asks once per build, and again after a failure', async () => {
      rows = { codex_components: { data: null, error: new Error('down') } };
      const s = service();
      expect(await s.drives()).toEqual([]);
      rows = { codex_components: { data: [DRIVE_ROW] } };
      expect((await s.drives()).map((d) => d.name)).toEqual(['Atlas']);
      await s.drives();
      expect(asked).toEqual(['codex_components', 'codex_components']);
    });
  });
});
