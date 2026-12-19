import type { CodexListRow } from '../codex/codex.service';
import { isEditionRecord, isPatchShip, patchNewShips, shipDisplayName } from './patch-new-ships';

const row = (classNameSlug: string, nameLocalized: string | null): CodexListRow =>
  ({ classNameSlug, nameLocalized }) as CodexListRow;

/** The thirteen ship class names `codex_patch_news('ship')` recorded for 5.0.0 (prod, 2026-12-19). */
const FIVE_POINT_OH = [
  row('AEGS_Tiburon_Collector_Military', 'Aegis Tiburon Wikelo War Special'),
  row('ANVL_Auxilia', 'Anvil HM6 Auxilia'),
  row('DRAK_Command_Module_Collector_Industrial', 'Drake Command Module'),
  row('DRAK_Ironclad_Assault_Collector_Military', 'Drake Ironclad Assault Wikelo War Special'),
  row('DRAK_Ironclad_Collector_Industrial', 'Drake Ironclad Wikelo Work Special'),
  row('DRAK_Pitbull_Collector_Stealth', 'Drake Pitbull Wikelo Sneak Special'),
  row('GRIN_MFC', 'Greycat MFC'),
  row('MISC_Raptor', 'MISC RAPTOR'),
  row('MISC_Raptor_Cargo', 'MISC PELICAN'),
  row('MISC_Starlite_Collector_Industrial', 'MISC Starlite Wikelo Work Special'),
  row('ORIG_m60', 'Origin M60'),
  row('ORIG_m80_Collector_Stealth', 'Origin M80 Wikelo Sneak Special'),
  row('RSI_Ursa_Rover_Survey', 'RSI Ursa'),
];

describe('patchNewShips (#510)', () => {
  it('finds the five new ships and vehicles of 5.0 and counts the editions apart', () => {
    // `RSI Ursa` is also the name of RSI_Ursa_Rover, which 4.10.3 already had.
    const out = patchNewShips('5.0.0', FIVE_POINT_OH, new Set(['rsi ursa']));
    expect(out.patch).toBe('5.0.0');
    expect(out.ships.map((s) => s.className)).toEqual(['ANVL_Auxilia', 'GRIN_MFC', 'MISC_Raptor', 'MISC_Raptor_Cargo', 'ORIG_m60']);
    expect(out.editions).toBe(7);
  });

  it('lists one chip per name when a new vehicle comes under two class names', () => {
    const out = patchNewShips('5.1.0', [row('X_A', 'Maker Thing'), row('X_A_Alt', 'Maker Thing')], new Set());
    expect(out.ships).toEqual([{ className: 'X_A', name: 'Maker Thing' }]);
  });

  it('names an unnamed record by its class name, never the raw key', () => {
    expect(shipDisplayName(row('MISC_Raptor', '@vehicle_NameMISC_Raptor'))).not.toContain('@');
    expect(shipDisplayName(row('MISC_Raptor', null))).not.toBe('');
  });
});

describe('isEditionRecord', () => {
  it('knows collector classes and edition/special names, not real models', () => {
    expect(isEditionRecord(row('DRAK_Command_Module_Collector_Industrial', 'Drake Command Module'))).toBe(true);
    expect(isEditionRecord(row('AEGS_Hammerhead_BIS', 'Aegis Hammerhead 2949 Best In Show Edition'))).toBe(true);
    expect(isEditionRecord(row('RSI_Constellation_Phoenix', 'RSI Constellation Phoenix'))).toBe(false);
    expect(isEditionRecord(row('ANVL_Carrack_Expedition', 'Anvil Carrack Expedition'))).toBe(false);
  });
});

describe('isPatchShip', () => {
  const ships = [{ className: 'ORIG_m60', name: 'Origin M60' }, { className: 'MISC_Raptor', name: 'MISC RAPTOR' }];

  it('matches the bare matrix model name against the manufacturer-prefixed game name', () => {
    expect(isPatchShip('M60', ships)).toBe(true);
    expect(isPatchShip('RAPTOR', ships)).toBe(true);
    expect(isPatchShip('Arrastra', ships)).toBe(false);
    expect(isPatchShip('M6', ships)).toBe(false);
    expect(isPatchShip('60', ships)).toBe(false);
    expect(isPatchShip('Origin M60', ships)).toBe(true);
  });
});
