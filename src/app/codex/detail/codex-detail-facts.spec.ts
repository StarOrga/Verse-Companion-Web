import type { Dimensions, ShipDeck } from '../codex.types';
import type { CodexDetail } from '../codex.service';
import { computeKpiSheet } from '../codex-loadout-stats';
import { formatNumber } from '../codex-format';
import type { LayoutSection, LayoutSlot } from '../codex-hardpoint-layout.component';
import { NOMAD_SHIP_STATS, nomadOccupants } from '../testing/nomad-power.fixture';
import {
  ammoRangeOf,
  attachTypeLabel,
  buildHeroChips,
  buildHeroFacts,
  buildShipFactGroups,
  buildStageCounts,
  fmtGm,
  humanizeDeckKey,
  isTractorBeamSlot,
  shipDeckNames,
  shipDecksDerived,
} from './codex-detail-facts';

/** A translate stand-in that shows what was asked for: `key|{params}`. */
const t = (key: string, params?: Record<string, unknown>) => (params ? `${key}|${JSON.stringify(params)}` : key);

function detail(kind: CodexDetail['kind'], row: Record<string, unknown>, payload: unknown = {}): CodexDetail {
  return { classNameSlug: 'X', kind, row, payload, ports: [], strings: [] };
}

function slots(n: number, children?: LayoutSlot['children']): LayoutSlot[] {
  return Array.from({ length: n }, (_, i) => ({ port: `P${i}`, children }) as unknown as LayoutSlot);
}

describe('codex-detail facts', () => {
  describe('shipDeckNames (#796)', () => {
    const deck = (key: string, order: number, en: string | null, de: string | null = null): ShipDeck => ({
      key,
      order,
      name: en === null && de === null ? null : { en, de },
    });

    it('orders the decks bottom-up by `order`, not by array position', () => {
      const decks = [deck('Polaris_Upper_Deck', 2, 'Upper Deck'), deck('Polaris_Lower_Deck', 0, 'Lower Deck'), deck('Polaris_Main_Deck', 1, 'Main Deck')];
      expect(shipDeckNames({ decks }, 'en')).toEqual(['Lower Deck', 'Main Deck', 'Upper Deck']);
    });

    it("leaves out the uploader's fallback deck (#797)", () => {
      const decks = [deck('Vulture_Deck_1', 0, 'Lower Deck'), { ...deck('unassigned', 1, 'All rooms'), fallback: true }];
      expect(shipDeckNames({ decks }, 'en')).toEqual(['Lower Deck']);
    });

    it('uses the German name when there is one and falls back to English (de is mostly null)', () => {
      const decks = [
        deck('X_Lower_Deck', 0, 'Lower Deck', 'Unteres Deck'),
        deck('X_Upper_Deck', 1, 'Upper Deck', null),
        deck('X_Main', 2, 'Main Deck', '@vehicle_deck_main'),
      ];
      expect(shipDeckNames({ decks }, 'de')).toEqual(['Unteres Deck', 'Upper Deck', 'Main Deck']);
    });

    it('humanises the section key when no name resolved', () => {
      const decks = [deck('Carrack_Deck_1', 0, null), deck('Redeemer_Upper_Deck', 1, '@LOC_EMPTY'), deck('Solo', 2, null)];
      expect(shipDeckNames({ decks }, 'en')).toEqual(['Deck 1', 'Upper Deck', 'Solo']);
      expect(humanizeDeckKey('RSI_Zeus_Deck')).toBe('Zeus Deck');
    });

    const hullRows = (decks?: string[]) =>
      buildShipFactGroups(
        { detail: detail('ship', {}, { crew: { size: 2 } }), dimensions: null, techStats: null, kpiSheet: computeKpiSheet([], null), occupants: [], decks },
        t,
      ).find((g) => g.titleKey === 'codex.analysis.ship.hull')!.rows;

    it('is empty when the ship has no decks, and the hull group then has no Decks row (no gap dash either)', () => {
      expect(shipDeckNames({}, 'en')).toEqual([]);
      expect(shipDeckNames({ decks: [] }, 'de')).toEqual([]);
      expect(shipDeckNames(null, 'en')).toEqual([]);
      expect(hullRows([]).map((r) => r.labelKey)).not.toContain('codex.hull.decks');
      expect(hullRows(undefined).map((r) => r.labelKey)).not.toContain('codex.hull.decks');
    });

    it('puts the decks into the hull group after the crew, joined with a middle dot', () => {
      expect(hullRows(['Lower Deck', 'Main Deck', 'Upper Deck']).map((r) => [r.labelKey, r.value])).toEqual([
        ['codex.hull.dimensions', null],
        ['codex.hull.crew', '2'],
        ['codex.hull.decks', 'Lower Deck · Main Deck · Upper Deck'],
        ['codex.hull.hullHp', null],
        ['codex.hull.hullMass', null],
        ['codex.hull.armorHp', null],
      ]);
    });

    it('marks decks the uploader derived from floor height (LIVE 4.10.2 Idris)', () => {
      const decks: ShipDeck[] = [
        { ...deck('level_1', 0, 'Level 1', 'Ebene 1'), derived: true },
        { ...deck('level_2', 1, 'Level 2', 'Ebene 2'), derived: true },
        { ...deck('unassigned', 2, 'Other rooms'), fallback: true },
      ];
      expect(shipDecksDerived({ decks })).toBe(true);
      expect(shipDecksDerived({ decks: [deck('Polaris_Main_Deck', 0, 'Main Deck')] })).toBe(false);
      expect(shipDecksDerived(null)).toBe(false);
      const rows = buildShipFactGroups(
        {
          detail: detail('ship', {}, { crew: { size: 2 } }), dimensions: null, techStats: null,
          kpiSheet: computeKpiSheet([], null), occupants: [], decks: shipDeckNames({ decks }, 'de'), decksDerived: true,
        },
        t,
      ).find((g) => g.titleKey === 'codex.analysis.ship.hull')!.rows;
      expect(rows.find((r) => r.labelKey === 'codex.hull.decks')!.value)
        .toBe(`Ebene 1 · Ebene 2 (${t('codex.hull.decksDerived')})`);
    });

    it('shows the extract hull HP, hull mass and armour instead of a gap (LIVE 4.10.2 Starlancer MAX)', () => {
      const rows = buildShipFactGroups(
        {
          detail: detail('ship', {}, { crew: { size: 4 }, hull: { hp: 84200, mass: 498070.5 }, armorHp: 12100 }),
          dimensions: null, techStats: null, kpiSheet: computeKpiSheet([], null), occupants: [],
        },
        t,
      ).find((g) => g.titleKey === 'codex.analysis.ship.hull')!.rows;
      const byKey = Object.fromEntries(rows.map((r) => [r.labelKey, r.value]));
      expect(byKey['codex.hull.hullHp']).toBe(formatNumber(84200));
      expect(byKey['codex.hull.hullMass']).toBe(`${formatNumber(498070.5)} kg`);
      expect(byKey['codex.hull.armorHp']).toBe(formatNumber(12100));
    });

    it('adds a reverse-speed row for a wheeled vehicle only', () => {
      const flightRows = (flight: Record<string, number | null>) =>
        buildShipFactGroups(
          { detail: detail('ship', {}, { flight }), dimensions: null, techStats: null, kpiSheet: computeKpiSheet([], null), occupants: [] },
          t,
        ).find((g) => g.titleKey === 'codex.analysis.ship.flightPerformance')!.rows.map((r) => r.labelKey);
      expect(flightRows({ maxSpeed: 32, reverseSpeed: 19 })).toContain('codex.hull.reverseSpeed');
      expect(flightRows({ scmSpeed: 160, maxSpeed: 990 })).not.toContain('codex.hull.reverseSpeed');
    });
  });

  describe('buildHeroFacts', () => {
    it('leaves 0, empty and missing values out', () => {
      const facts = buildHeroFacts(
        {
          detail: detail('weapon', { weapon_class: 'rifle', sub_type: '', size: 3, grade: 0, attach_type: null }),
          dimensions: null,
          techStats: null,
          ammoRange: null,
        },
        t,
      );
      expect(facts.map((f) => [f.label, f.value])).toEqual([
        ['codex.detail.weaponClass', 'codex.weaponClass.rifle'],
        ['codex.detail.size', 'S3'],
      ]);
    });

    it('puts dimensions and the quantum range (in Gm, accented) on a ship', () => {
      const facts = buildHeroFacts(
        {
          detail: detail('ship', {}),
          dimensions: { length: 20, width: 10, height: 5 } as Dimensions,
          techStats: {
            quantum: { jumpRangeMm: 12_000_000_000, driveSpeedMs: null } as never,
            quantumDriveClassName: null,
            hydrogenCapacity: null,
            quantumFuelCapacity: null,
          },
          ammoRange: null,
        },
        t,
      );
      expect(facts.map((f) => f.label)).toEqual(['codex.detail.dimensions', 'codex.detail.quantumRange']);
      expect(facts[1].value).toBe(fmtGm(12_000_000_000));
      expect(facts[1].accent).toBe(true);
    });

    it('words the on-foot weapon type and attach type instead of raw game tokens (audit L25)', () => {
      const known = (key: string) => (key === 'codex.attachType.WeaponPersonal' ? 'Handwaffe' : key);
      const facts = buildHeroFacts(
        {
          detail: detail('weapon', { sub_type: 'Medium', attach_type: 'WeaponPersonal', size: 1 }),
          dimensions: null,
          techStats: null,
          ammoRange: null,
        },
        known,
      );
      expect(facts.find((f) => f.label === 'codex.detail.subType')?.value).toBe('fps.weaponType.primary');
      expect(facts.find((f) => f.label === 'codex.detail.attachType')?.value).toBe('Handwaffe');
    });

    it('keeps an untranslated attach type and a ship weapon sub type as they are', () => {
      const facts = buildHeroFacts(
        {
          detail: detail('weapon', { sub_type: 'Gun', attach_type: 'WeaponOdd' }),
          dimensions: null,
          techStats: null,
          ammoRange: null,
        },
        t,
      );
      expect(facts.find((f) => f.label === 'codex.detail.subType')?.value).toBe('Gun');
      expect(facts.find((f) => f.label === 'codex.detail.attachType')?.value).toBe('WeaponOdd');
    });

    it('words an armour piece weight class', () => {
      const facts = buildHeroFacts(
        { detail: detail('item', { sub_type: 'Heavy', attach_type: 'Char_Armor_Torso' }), dimensions: null, techStats: null, ammoRange: null },
        t,
      );
      expect(facts.find((f) => f.label === 'codex.detail.subType')?.value).toBe('fps.weight.heavy');
      expect(attachTypeLabel('Char_Armor_Torso', t)).toBe('Char_Armor_Torso');
      expect(attachTypeLabel(null, t)).toBeNull();
    });

    it('returns nothing without a detail', () => {
      expect(buildHeroFacts({ detail: null, dimensions: null, techStats: null, ammoRange: null }, t)).toEqual([]);
    });
  });

  describe('ammoRangeOf', () => {
    it('is speed × lifetime, or null when one is missing', () => {
      expect(ammoRangeOf(detail('ammunition', {}, { speed: 1000, lifetime: 2 }))).toBe(2000);
      expect(ammoRangeOf(detail('ammunition', {}, { speed: 1000 }))).toBeNull();
    });
  });

  describe('buildHeroChips', () => {
    const ship = (payload: Record<string, unknown>, row: Record<string, unknown> = {}) =>
      detail('ship', row, payload);

    it('resolves role through the locale map and prints crew via the translate key', () => {
      const chips = buildHeroChips(
        {
          detail: ship({ cargoScu: 32 }, { role: '@role_x', crew_size: 2 }),
          localeMap: new Map([['@role_x', 'Starter']]),
          hasCargo: () => false,
        },
        t,
      );
      expect(chips.map((c) => c.key)).toEqual(['role', 'crew', 'cargo']);
      expect(chips[0].text).toBe('Starter');
      expect(chips[1].text).toBe('codex.detail.chipCrew|{"n":2}');
      expect(chips[2].accent).toBe(true);
    });

    it('prints the size class between role and crew, and skips a missing or bogus one (#407)', () => {
      const sized = buildHeroChips(
        { detail: ship({ sizeClass: 3, cargoScu: 46 }, { role: '@r', crew_size: 3 }), localeMap: new Map([['@r', 'Fracht']]), hasCargo: () => true },
        t,
      );
      expect(sized.map((c) => c.key)).toEqual(['role', 'size', 'crew', 'cargo']);
      expect(sized[1].text).toBe('codex.detail.chipSize|{"size":3}');
      for (const sizeClass of [null, 0, 9]) {
        const chips = buildHeroChips({ detail: ship({ sizeClass }), localeMap: new Map(), hasCargo: () => false }, t);
        expect(chips.some((c) => c.key === 'size')).toBe(false);
      }
    });

    it('asks the capability only when the payload has no cargo status or says none', () => {
      const hasCargo = vi.fn().mockName('hasCargo').mockReturnValue(true);
      const measured = buildHeroChips({ detail: ship({ cargoStatus: 'unmeasured' }), localeMap: new Map(), hasCargo }, t);
      expect(hasCargo).not.toHaveBeenCalled();
      expect(measured.find((c) => c.key === 'cargo')?.gap).toBe(true);

      const legacy = buildHeroChips({ detail: ship({}), localeMap: new Map(), hasCargo }, t);
      expect(hasCargo).toHaveBeenCalledTimes(1);
      expect(legacy.find((c) => c.key === 'cargo')?.gap).toBe(true);
    });

    it('never claims "no cargo hold" on a `none` hull that names a cargo part (#407: the Nomad bed)', () => {
      const nomad = buildHeroChips({ detail: ship({ cargoStatus: 'none' }), localeMap: new Map(), hasCargo: () => true }, t);
      expect(nomad.find((c) => c.key === 'cargo')?.gap).toBe(true);
      const gladius = buildHeroChips({ detail: ship({ cargoStatus: 'none' }), localeMap: new Map(), hasCargo: () => false }, t);
      expect(gladius.find((c) => c.key === 'cargo')?.ghost).toBe(true);
    });

    it('has no chips off a ship', () => {
      expect(buildHeroChips({ detail: detail('weapon', {}), localeMap: new Map(), hasCargo: () => true }, t)).toEqual([]);
    });
  });

  describe('buildShipFactGroups', () => {
    it('builds the five groups and notes missing flight data once', () => {
      const occupants = nomadOccupants();
      const groups = buildShipFactGroups(
        {
          detail: detail('ship', {}, { stats: NOMAD_SHIP_STATS, crew: { size: 1 } }),
          dimensions: null,
          techStats: null,
          kpiSheet: computeKpiSheet(occupants, null),
          occupants,
        },
        t,
      );
      expect(groups.map((g) => g.titleKey)).toEqual([
        'codex.analysis.ship.flightPerformance',
        'codex.analysis.ship.mass',
        'codex.analysis.ship.systems',
        'codex.analysis.ship.signature',
        'codex.analysis.ship.hull',
      ]);
      expect(groups[0].note).toBe('codex.hull.flightMissing');
      const hull = groups[4].rows;
      expect(hull.find((r) => r.labelKey === 'codex.hull.crew')?.value).toBe('1');
      expect(hull.find((r) => r.labelKey === 'codex.hull.dimensions')?.value).toBeNull();
    });

    it('is empty off a ship', () => {
      expect(
        buildShipFactGroups(
          { detail: detail('weapon', {}), dimensions: null, techStats: null, kpiSheet: computeKpiSheet([], null), occupants: [] },
          t,
        ),
      ).toEqual([]);
    });
  });

  describe('buildStageCounts', () => {
    const sections: LayoutSection[] = [
      { section: 'weapons', slots: slots(3) },
      {
        section: 'missiles',
        slots: slots(2, [{ className: 'MISSILE_A', count: 4 }] as unknown as LayoutSlot['children']),
      },
      { section: 'structure', slots: slots(5) },
    ];

    it('counts one chip per block, missiles by what the racks carry, the airframe off the stage', () => {
      const chips = buildStageCounts('ship', sections);
      expect(chips.find((c) => c.group === 'structure')).toBeUndefined();
      expect(chips.find((c) => c.group === 'weapons')?.count).toBe(3);
      const missiles = chips.find((c) => c.group === 'missiles');
      expect(missiles?.count).toBe(8);
      expect(missiles?.detailKey).toBe('codex.detail.stageLaunchers');
      expect(missiles?.detailCount).toBe(2);
    });

    it('falls back to counting the racks when no missile is named', () => {
      const chips = buildStageCounts('ship', [{ section: 'missiles', slots: slots(2) }]);
      expect(chips).toEqual([
        { group: 'missiles', count: 2, labelKey: 'codex.detail.stageMissileRacks', detailKey: null, detailCount: 0 },
      ]);
    });

    it('names a remote turret that carries a tractor beam a tractor beam (feedback #239)', () => {
      const tractor = {
        port: 'Remote Turret',
        className: 'CNOU_Nomad_Remote_Turret',
        children: [{ className: 'GRIN_TractorBeam_S1', count: 1, rawTypes: ['WeaponGun'] }],
      } as unknown as LayoutSlot;
      expect(buildStageCounts('ship', [{ section: 'remoteTurrets', slots: [tractor] }])).toEqual([
        { group: 'remoteTurrets', count: 1, labelKey: 'codex.detail.stageTractorBeam', detailKey: null, detailCount: 0 },
      ]);
    });

    it('keeps gun turrets as turrets beside tractor beams, singular for one', () => {
      const gun = {
        port: 'Turret',
        className: 'X_Turret',
        children: [{ className: 'KLWE_LaserRepeater_S2', count: 2, rawTypes: ['WeaponGun'] }],
      } as unknown as LayoutSlot;
      const tractor = {
        port: 'Turret',
        className: 'X_Turret',
        children: [{ className: null, count: 1, rawTypes: ['TractorBeam'] }],
      } as unknown as LayoutSlot;
      const chips = buildStageCounts('ship', [{ section: 'remoteTurrets', slots: [gun, tractor, tractor] }]);
      expect(chips.map((c) => [c.count, c.labelKey])).toEqual([
        [1, 'codex.detail.stageRemoteTurret'],
        [2, 'codex.detail.stageTractorBeams'],
      ]);
      expect(isTractorBeamSlot(gun)).toBe(false);
      expect(isTractorBeamSlot(tractor)).toBe(true);
    });

    it('counts point defence and cameras beside the remote turrets, not as such (#541)', () => {
      const of = (turretRole: string, n: number) =>
        Array.from({ length: n }, () => ({ port: 'T', className: 'X_Turret', turretRole }) as unknown as LayoutSlot);
      const count = (cameras: number) =>
        buildStageCounts('ship', [
          { section: 'remoteTurrets', slots: [...of('turret', 4), ...of('pointDefense', 11), ...of('camera', cameras)] },
        ]).map((c) => [c.count, c.labelKey]);
      expect(count(2), 'the Idris-M').toEqual([
        [4, 'codex.moduleSection.remoteTurrets'],
        [11, 'codex.detail.stagePointDefense'],
        [2, 'codex.detail.stageCameraTurrets'],
      ]);
      expect(count(1).at(-1)).toEqual([1, 'codex.detail.stageCameraTurret']);
    });

    it('is empty off a ship', () => {
      expect(buildStageCounts('weapon', sections)).toEqual([]);
    });
  });
});
