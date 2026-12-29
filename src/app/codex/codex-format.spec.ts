import {
  activeNumberLocale,
  ammoDamage,
  buildCompareTable,
  isLowerBetterStat,
  categorizePort,
  classifyStatPurpose,
  cleanLocaleValue,
  collectCompareAttributes,
  comparePatchVersion,
  computeStatDeltas,
  curateComponentStats,
  displayItemName,
  flattenSpec,
  formatCraftTime,
  formatNumber,
  formatQuality,
  formatQuantity,
  groupCompareRows,
  groupStatRows,
  hasQualityRequirement,
  humanizeBlueprintCategory,
  humanizeBlueprintName,
  humanizeClassName,
  humanizeIngredientRole,
  humanizeKey,
  ingredientRoleKey,
  ingredientRoleLabel,
  isCatalogStale,
  isMeaningfulValue,
  isNoiseKey,
  meaningfulRows,
  rowHasDifferences,
  setNumberLocale,
  summarizePorts,
  unescapeText,
  statRowFor,
  unitForField,
} from './codex-format';

describe('codex-format', () => {
  describe('unescapeText', () => {
    it('converts literal \\n escape sequences to real newlines', () => {
      expect(unescapeText('Manufacturer: MISC\\nFocus: Freight')).toBe(
        'Manufacturer: MISC\nFocus: Freight',
      );
    });
    it('handles \\r\\n and double blank lines', () => {
      expect(unescapeText('a\\r\\nb\\n\\nc')).toBe('a\nb\n\nc');
    });
    it('returns empty for nullish', () => {
      expect(unescapeText(null)).toBe('');
      expect(unescapeText(undefined)).toBe('');
    });
  });

  describe('cleanLocaleValue', () => {
    it('drops unresolved @-keys and placeholders', () => {
      expect(cleanLocaleValue('@item_Name_SHLD_ASAS')).toBe('');
      expect(cleanLocaleValue('@LOC_EMPTY')).toBe('');
      expect(cleanLocaleValue('')).toBe('');
      expect(cleanLocaleValue(null)).toBe('');
    });
    it('keeps real values and honours the fallback', () => {
      expect(cleanLocaleValue('Mirage Shield')).toBe('Mirage Shield');
      expect(cleanLocaleValue('@x', 'Fallback')).toBe('Fallback');
    });
  });

  describe('humanizeClassName', () => {
    it('un-snake-cases and spaces a raw class name', () => {
      expect(humanizeClassName('AMRS_LaserCannon_S3_AMMO')).toBe('AMRS Laser Cannon S3 AMMO');
    });
    it('strips engine suffixes', () => {
      expect(humanizeClassName('SHLD_ASAS_S01_Mirage_SCItem')).toBe('SHLD ASAS S01 Mirage');
    });
    it('returns empty for nullish', () => {
      expect(humanizeClassName(null)).toBe('');
      expect(humanizeClassName('')).toBe('');
    });
  });

  describe('humanizeBlueprintName', () => {
    it('drops the BP_CRAFT_ prefix every blueprint carries', () => {
      expect(humanizeBlueprintName('BP_CRAFT_APAR_MassDriver_S2')).toBe('APAR Mass Driver S2');
    });
    it('leaves a class name without the prefix alone', () => {
      expect(humanizeBlueprintName('AMRS_LaserCannon_S3')).toBe('AMRS Laser Cannon S3');
    });
    it('returns empty for nullish', () => {
      expect(humanizeBlueprintName(null)).toBe('');
      expect(humanizeBlueprintName('')).toBe('');
    });
  });

  describe('humanizeBlueprintCategory', () => {
    it('splits an acronym from the word that follows it', () => {
      expect(humanizeBlueprintCategory('FPSArmours')).toBe('FPS Armours');
      expect(humanizeBlueprintCategory('FPSWeapons')).toBe('FPS Weapons');
    });
    it('splits PascalCase and keeps size tokens attached to their word', () => {
      expect(humanizeBlueprintCategory('VehicleComponentS1')).toBe('Vehicle Component S1');
      expect(humanizeBlueprintCategory('VehicleWeaponsS6')).toBe('Vehicle Weapons S6');
      expect(humanizeBlueprintCategory('MissionItem')).toBe('Mission Item');
    });
    it('returns empty for nullish', () => {
      expect(humanizeBlueprintCategory(null)).toBe('');
      expect(humanizeBlueprintCategory('')).toBe('');
    });
  });

  describe('humanizeKey', () => {
    it('splits camelCase and PascalCase', () => {
      expect(humanizeKey('MaxShieldHealth')).toBe('Max Shield Health');
      expect(humanizeKey('jumpRange')).toBe('Jump Range');
    });
    it('reads a dotted payload key as one readable label', () => {
      expect(humanizeKey('regen.maxRegenPerSec')).toBe('Regen · Max Regen Per Sec');
    });
    it('strips struct wrappers', () => {
      expect(humanizeKey('SCItemShieldGeneratorParams')).toBe('Shield Generator');
    });
    it('keeps known acronyms upper-cased', () => {
      expect(humanizeKey('scmSpeed')).toBe('SCM Speed');
    });
    it('separates digits', () => {
      expect(humanizeKey('size3')).toBe('Size 3');
    });
    // A port or key that merely STARTS with the letter S is not a wrapper —
    // "Screen_Right_Top" rendered as "Creen Right Top" in the ports list.
    it('never strips the first letter of a word that begins with S', () => {
      expect(humanizeKey('Screen_Right_Top')).toBe('Screen Right Top');
      expect(humanizeKey('Size')).toBe('Size');
      expect(humanizeKey('SSCSignatureSystemParams')).toBe('Signature System');
    });
  });

  describe('displayItemName', () => {
    it('passes a real name through untouched', () => {
      expect(displayItemName('VariPuck S3 Gimbal Mount')).toBe('VariPuck S3 Gimbal Mount');
      expect(displayItemName('M2C "Swarm"')).toBe('M2C "Swarm"');
    });
    it('humanizes a raw class name that stands in for a missing one', () => {
      expect(displayItemName('Vehicle_Screen_MFD')).toBe('Vehicle Screen MFD');
      expect(displayItemName('Radar_Display_Screen_Template')).toBe('Radar Display Screen');
      expect(displayItemName('AEGS_Idris_SCItem_AI_Turret_Top_Left')).toBe('AEGS Idris AI Turret Top Left');
    });
    it('returns empty for nullish', () => {
      expect(displayItemName(null)).toBe('');
      expect(displayItemName('')).toBe('');
    });
  });

  describe('formatNumber', () => {
    it('groups thousands and rounds to 2 decimals', () => {
      expect(formatNumber(2244)).toBe('2,244');
      expect(formatNumber(5.829999)).toBe('5.83');
    });
    it('uses comma thousands + period decimal regardless of HOST locale', () => {
      // Regression: toLocaleString could emit German "1.196" for an explicit
      // 'en-US'. The separators are still asked of Intl for a NAMED locale,
      // never taken from the host default, so an English UI on a German
      // machine keeps the English presentation.
      expect(formatNumber(1196.31005859375)).toBe('1,196.31');
      expect(formatNumber(1113.800048828125)).toBe('1,113.8');
      expect(formatNumber(1650)).toBe('1,650');
      expect(formatNumber(1000000)).toBe('1,000,000');
    });
    it('follows the UI locale — German separators for a German UI (dbdb2ffe)', () => {
      // "wir sind Deutsche also Deutsches Format außer ich englische Sprache
      // eingestellt": same figure, two presentations, driven by the app's
      // resolved locale and NOT by a hardcoded separator table.
      expect(formatNumber(1636.88, 'de')).toBe('1.636,88');
      expect(formatNumber(1636.88, 'en')).toBe('1,636.88');
      expect(formatNumber(130.95, 'de')).toBe('130,95');
      expect(formatNumber(-1234.5, 'de')).toBe('-1.234,5');
      // Rounding, trimming and the sentinel are locale-independent.
      expect(formatNumber(5.0, 'de')).toBe('5');
      expect(formatNumber(3.4028e38, 'de')).toBe('∞');
    });
    it('renders in whatever locale was last pushed in, and defaults to English', () => {
      expect(activeNumberLocale()).toBe('en');
      try {
        setNumberLocale('de');
        expect(activeNumberLocale()).toBe('de');
        expect(formatNumber(1636.88)).toBe('1.636,88');
        // An empty/absent tag must never leave the app formatting for "".
        setNumberLocale('');
        expect(activeNumberLocale()).toBe('en');
        expect(formatNumber(1636.88)).toBe('1,636.88');
      } finally {
        setNumberLocale('en');
      }
    });
    it('trims trailing-zero decimals and handles negatives', () => {
      expect(formatNumber(5.5)).toBe('5.5');
      expect(formatNumber(5.0)).toBe('5');
      expect(formatNumber(-1234.5)).toBe('-1,234.5');
      expect(formatNumber(0)).toBe('0');
    });
    it('renders FLT_MAX sentinels as ∞', () => {
      expect(formatNumber(3.4028e38)).toBe('∞');
    });
    it('takes a finer precision on request, trimmed the same way', () => {
      expect(formatNumber(0.014999999664723873, 'en', 3)).toBe('0.015');
      expect(formatNumber(1234.0625, 'en', 3)).toBe('1,234.063');
      expect(formatNumber(0.20000000298023224, 'en', 3)).toBe('0.2');
      expect(formatNumber(5, 'en', 3)).toBe('5');
    });
  });

  describe('isMeaningfulValue', () => {
    it('rejects noise (null, empty, @keys, paths, guids, booleans)', () => {
      expect(isMeaningfulValue(null)).toBe(false);
      expect(isMeaningfulValue('')).toBe(false);
      expect(isMeaningfulValue('@LOC_EMPTY')).toBe(false);
      expect(isMeaningfulValue('materials/effects/x.mtl')).toBe(false);
      expect(isMeaningfulValue('83004a4e-419e-12b3-11fc-69442d4cc99d')).toBe(false);
      expect(isMeaningfulValue(true)).toBe(false);
      expect(isMeaningfulValue('None')).toBe(false);
      expect(isMeaningfulValue('_PointsTo_:ptr:1')).toBe(false);
    });
    it('accepts real numbers and strings', () => {
      expect(isMeaningfulValue(494)).toBe(true);
      expect(isMeaningfulValue('Medium')).toBe(true);
    });
  });

  describe('unitForField', () => {
    it('maps unambiguous fields to units, leaves the rest undefined', () => {
      expect(unitForField('MaxShieldHealth')).toBe('HP');
      expect(unitForField('scmSpeed')).toBe('m/s');
      expect(unitForField('fireRate')).toBe('rpm');
      expect(unitForField('DecayRatio')).toBeUndefined();
    });

    it('reads a dotted payload field by its leaf (quantum drive params.* / splineJumpParams.*)', () => {
      expect(unitForField('params.spoolUpTime')).toBe('s');
      expect(unitForField('params.cooldownTime')).toBe('s');
      expect(unitForField('splineJumpParams.engageSpeed')).toBe('m/s');
      expect(unitForField('disconnectRange')).toBe('m');
      expect(unitForField('params.calibrationRate')).toBeUndefined();
      expect(unitForField('TemperatureResistance.MaxResistance')).toBe('°C');
    });
  });

  describe('statRowFor', () => {
    it('shows a quantum drive speed in km/s, not as 259,054,496 unitless metres', () => {
      expect(statRowFor('params.driveSpeed', 259054500)).toEqual({
        key: 'Params · Drive Speed',
        value: '259,054.5',
        unit: 'km/s',
        raw: 259054.5,
      });
      expect(statRowFor('splineJumpParams.driveSpeed', 500000).value).toBe('500');
    });

    it('keeps the significant places of a tiny fuel rate instead of rounding it to 0.01', () => {
      expect(statRowFor('quantumFuelRequirement', 0.007546).value).toBe('0.0075');
      expect(statRowFor('x', 12.3456).value).toBe('12.35');
    });
  });

  describe('ship-popup path stays as it was (no opts)', () => {
    const stats = {
      SCItemQuantumDriveParams: { 'params.driveSpeed': 259054500, 'params.spoolUpTime': 4.2, quantumFuelRequirement: 0.007546 },
      ItemResourceComponentParams: { 'online.power.generateSegments': 16 },
    };

    it('curateComponentStats without opts: raw metres, no new units, 2 decimals, no resource rows', () => {
      expect(curateComponentStats(stats)).toEqual([
        { key: 'Params.drive Speed', value: '259,054,500', unit: undefined, raw: 259054500 },
        { key: 'Params.spool Up Time', value: '4.2', unit: undefined, raw: 4.2 },
        { key: 'Quantum Fuel Requirement', value: '0.01', unit: undefined, raw: 0.007546 },
      ]);
    });

    it('meaningfulRows without opts keeps the original unit table', () => {
      expect(meaningfulRows({ 'params.driveSpeed': 1500, fireRate: 600 })).toEqual([
        { key: 'Params.drive Speed', value: '1,500', unit: undefined, raw: 1500 },
        { key: 'Fire Rate', value: '600', unit: 'rpm', raw: 600 },
      ]);
    });

    it('opting in switches to km/s, units and fine decimals', () => {
      const rows = curateComponentStats(stats, { improved: true });
      expect(rows[0]).toEqual({ key: 'Params · Drive Speed', value: '259,054.5', unit: 'km/s', raw: 259054.5 });
      expect(rows[1].unit).toBe('s');
      expect(rows[2].value).toBe('0.0075');
    });
  });

  describe('curateComponentStats resource rows', () => {
    it('surfaces a power plant output, a cooler rate and the signatures (flat-dotted keys)', () => {
      const plant = curateComponentStats({
        ItemResourceComponentParams: {
          'online.power.generateSegments': 16,
          'online.em.nominal': 6550,
          'online.ir.nominal': 0,
          'online.coolant.consume': 0,
        },
      }, { resource: true });
      expect(plant).toEqual([
        { key: 'Power Output', value: '16', raw: 16 },
        { key: 'EM Signature On', value: '6,550', raw: 6550 },
        { key: 'IR Signature On', value: '0', raw: 0 },
      ]);
      const cooler = curateComponentStats({
        ItemResourceComponentParams: { 'online.coolant.generate': 34, 'online.power.consumeSegments': 2 },
      }, { resource: true });
      expect(cooler.map((r) => r.key)).toEqual(['Power Draw', 'Cooling Rate']);
    });

    it('reads nested objects too', () => {
      const rows = curateComponentStats({ ItemResourceComponentParams: { online: { power: { generateSegments: 9 } } } }, { resource: true });
      expect(rows).toEqual([{ key: 'Power Output', value: '9', raw: 9 }]);
    });
  });

  describe('curateComponentStats', () => {
    it('attaches units to known fields', () => {
      const rows = curateComponentStats({
        SCItemShieldGeneratorParams: { MaxShieldHealth: 2244 },
      });
      expect(rows.find((r) => r.key === 'Max Shield Health')?.unit).toBe('HP');
    });
    it('keeps SCItem*Params + Health, drops engine noise', () => {
      const stats = {
        SCItemShieldGeneratorParams: { MaxShieldHealth: 2244, MaxShieldRegen: 494 },
        SARDataComponentParams: { title1: '@LOC_EMPTY', description: '@LOC_EMPTY' },
        SHealthComponentParams: { Health: 170, SerializedDamageMapPath: '' },
        InteriorMapEntityVisiblityEntityComponentParams: { show: true },
      };
      const rows = curateComponentStats(stats);
      const labels = rows.map((r) => r.key);
      expect(labels).toContain('Max Shield Health');
      expect(labels).toContain('Health');
      expect(labels).not.toContain('Title1');
      expect(rows.find((r) => r.key === 'Max Shield Health')?.value).toBe('2,244');
    });
  });

  describe('isNoiseKey', () => {
    it('flags engine/presentation field names', () => {
      expect(isNoiseKey('geometryTags')).toBe(true);
      expect(isNoiseKey('displayThumbnail')).toBe(true);
      expect(isNoiseKey('UIIconType')).toBe(true);
      expect(isNoiseKey('audioParams')).toBe(true);
    });
    it('keeps real stat names', () => {
      expect(isNoiseKey('muzzleVelocity')).toBe(false);
      expect(isNoiseKey('MaxShieldHealth')).toBe(false);
      expect(isNoiseKey('fireRate')).toBe(false);
    });
  });

  describe('meaningfulRows', () => {
    it('filters config + engine-metadata noise from a flat record', () => {
      const rows = meaningfulRows({
        fireOnAim: false, // boolean → dropped
        geometryTags: 'White01', // noise key → dropped
        muzzleVelocity: 1450, // real stat → kept
      });
      const labels = rows.map((r) => r.key);
      expect(labels).toContain('Muzzle Velocity');
      expect(labels).not.toContain('Geometry Tags');
      expect(labels).not.toContain('Fire On Aim');
    });
  });

  describe('ammoDamage', () => {
    it('falls back to raw.projectileParams.damage when impactDamage is null', () => {
      const payload = {
        impactDamage: null,
        raw: { projectileParams: { damage: { DamageEnergy: 273.13, DamagePhysical: 0 } } },
      };
      const dmg = ammoDamage(payload);
      expect(dmg.length).toBe(1);
      expect(dmg[0]).toEqual({ channel: 'energy', value: 273.13 });
    });
    it('prefers promoted impactDamage', () => {
      const dmg = ammoDamage({ impactDamage: { physical: 50, energy: null } });
      expect(dmg).toEqual([{ channel: 'physical', value: 50 }]);
    });
  });

  describe('summarizePorts', () => {
    it('counts role-defining categories, omits systems/other noise', () => {
      const ports = [
        { types: ['WeaponGun'], portName: 'hp_w1' },
        { types: ['WeaponGun'], portName: 'hp_w2' },
        { types: ['Missile'], portName: 'hp_m1' },
        { types: ['Shield'], portName: 'hp_s1' },
        { types: ['Seat'], portName: 'hp_seat' },
        { types: [], portName: 'hardpoint_door' },
      ];
      const sum = summarizePorts(ports);
      expect(sum).toEqual([
        { category: 'weapons', count: 2 },
        { category: 'missiles', count: 1 },
        { category: 'defense', count: 1 },
      ]);
    });
    it('returns empty for a ship with only structural ports', () => {
      expect(summarizePorts([{ types: ['Seat'], portName: 'x' }])).toEqual([]);
    });
  });

  describe('collectCompareAttributes', () => {
    it('collects common + kind-specific attrs for a ship', () => {
      const attrs = collectCompareAttributes({
        kind: 'ship',
        payload: { manufacturer: { name: { en: 'Aegis Dynamics' } }, dimensions: { length: 20, width: 18, height: 5 } },
        row: { crew_size: 1, manufacturer_code: 'AEGS' },
        ports: [{ types: ['WeaponGun'], portName: 'w1' }, { types: ['Shield'], portName: 's1' }],
      });
      const byId = Object.fromEntries(attrs.map((a) => [a.id, a.value]));
      expect(byId['manufacturer']).toBe('Aegis Dynamics');
      expect(byId['crew']).toBe('1');
      expect(byId['hp_weapons']).toBe('1');
      expect(byId['hp_defense']).toBe('1');
    });
    it('uses manufacturer code when payload name is absent', () => {
      const attrs = collectCompareAttributes({ kind: 'weapon', payload: {}, row: { manufacturer_code: 'BEHR' }, ports: [] });
      expect(attrs.find((a) => a.id === 'manufacturer')?.value).toBe('BEHR');
    });
  });

  describe('buildCompareTable', () => {
    it('unions attribute ids across columns, fills gaps with null', () => {
      const cols = [
        { key: 'a', name: 'A', kind: 'weapon', className: 'A' },
        { key: 'b', name: 'B', kind: 'weapon', className: 'B' },
      ];
      const rows = buildCompareTable(cols, [
        [{ id: 'size', labelKey: 'k.size', value: 'S3' }, { id: 'grade', labelKey: 'k.grade', value: 'A' }],
        [{ id: 'size', labelKey: 'k.size', value: 'S5' }],
      ]);
      const size = rows.find((r) => r.id === 'size');
      const grade = rows.find((r) => r.id === 'grade');
      expect(size?.values).toEqual(['S3', 'S5']);
      expect(grade?.values).toEqual(['A', null]); // B has no grade
      expect(rows.map((r) => r.id)).toEqual(['size', 'grade']); // first-seen order
    });
  });

  describe('compare direction', () => {
    const cols = [
      { key: 'a', name: 'A', kind: 'weapon', className: 'A' },
      { key: 'b', name: 'B', kind: 'weapon', className: 'B' },
    ];
    it('ranks the lowest value best on a lower-is-better row', () => {
      const [row] = buildCompareTable(cols, [
        [{ id: 'wp_recoil_kick', label: 'recoil_kick', value: '2.5' }],
        [{ id: 'wp_recoil_kick', label: 'recoil_kick', value: '1.0' }],
      ]);
      expect(row.lowerBetter).toBe(true);
      expect(row.highlight).toEqual(['worst', 'best']);
    });
    it('keeps higher = better for ordinary stats', () => {
      const [row] = buildCompareTable(cols, [
        [{ id: 'dps', label: 'dps', value: '90' }],
        [{ id: 'dps', label: 'dps', value: '60' }],
      ]);
      expect(row.lowerBetter).toBe(false);
      expect(row.highlight).toEqual(['best', 'worst']);
    });
    it('knows the inverted stat names', () => {
      for (const id of ['cs_spool_time', 'cs_em_signature', 'wp_reload_time', 'mass']) expect(isLowerBetterStat(id)).toBe(true);
      for (const id of ['wp_dps', 'cs_health', 'size']) expect(isLowerBetterStat(id)).toBe(false);
    });
  });

  describe.each(['en', 'de'])('compare ranking reads numbers, not their text (%s)', (locale) => {
    const cols = ['a', 'b', 'c'].map((key) => ({ key, name: key, kind: 'component', className: key }));
    const rank = (key: string, ...values: number[]) =>
      buildCompareTable(cols, values.map((v) =>
        collectCompareAttributes({ kind: 'component', payload: { stats: { SCItemTestParams: { [key]: v } } }, row: {}, ports: [] }),
      ))[0];
    beforeEach(() => setNumberLocale(locale));
    afterEach(() => setNumberLocale('en'));

    it('ranks grouped thousands and decimals by value', () => {
      expect(rank('MaxShieldHealth', 950, 1500).highlight).toEqual(['worst', 'best']);
      expect(rank('MaxShieldHealth', 950, 1500).barPct).toEqual([63, 100]);
      expect(rank('damage', 43.65, 410).highlight).toEqual(['worst', 'best']);
    });
    it('keeps the sign', () => {
      expect(rank('bonus', -0.15, 0.05).highlight).toEqual(['worst', 'best']);
    });
    it('names no winner between two numbers that print the same', () => {
      expect(rank('damage', 1.5001, 1.5002).highlight).toEqual([null, null]);
      expect(rank('damage', 1.5001, 1.5002, 3).highlight).toEqual(['worst', 'worst', 'best']);
    });
    it('knows which way fuel, heat and cooling point', () => {
      expect(rank('params.quantumFuelRequirement', 0.0075, 0.012).highlight).toEqual(['best', 'worst']);
      expect(rank('heat.overheatTemperature', 100, 1500).highlight).toEqual(['worst', 'best']);
      expect(rank('heat.coolingPerSecond', 10, 1500).highlight).toEqual(['worst', 'best']);
      expect(rank('heatPerShot', 10, 1500).highlight).toEqual(['best', 'worst']);
      expect(rank('heat.timeTillCoolingStarts', 0.5, 2).highlight).toEqual(['best', 'worst']);
      expect(rank('tractorBeam.maxVolume', 5, 1500).highlight).toEqual(['worst', 'best']);
    });
    it('falls back to the text of the UI language for a row without a number', () => {
      const text = (v: number, unit: string) => [{ id: 'x', label: 'X', value: `${formatNumber(v)} ${unit}` }];
      expect(buildCompareTable(cols, [text(950, 'HP'), text(1500, 'HP')])[0].highlight).toEqual(['worst', 'best']);
      expect(buildCompareTable(cols, [text(-0.15, 's'), text(0.05, 's')])[0].highlight).toEqual(['worst', 'best']);
    });
    it('computes swap deltas from the numbers', () => {
      const rows = (v: number) => [{ key: 'HP', value: formatNumber(v), raw: v }];
      expect(computeStatDeltas(rows(950), rows(1900))[0].pct).toBe(100);
    });
  });

  describe('formatCraftTime', () => {
    it('returns null for nullish / negative input', () => {
      expect(formatCraftTime(null)).toBeNull();
      expect(formatCraftTime(undefined)).toBeNull();
      expect(formatCraftTime(-1)).toBeNull();
    });
    it('formats zero seconds', () => {
      expect(formatCraftTime(0)).toBe('0 s');
    });
    it('formats seconds only', () => {
      expect(formatCraftTime(45)).toBe('45 s');
    });
    it('formats minutes + seconds', () => {
      expect(formatCraftTime(90)).toBe('1 min 30 s');
    });
    it('formats whole minutes (no seconds part)', () => {
      expect(formatCraftTime(120)).toBe('2 min');
    });
    it('formats hours only', () => {
      expect(formatCraftTime(3600)).toBe('1 h');
    });
    it('formats hours + minutes + seconds', () => {
      expect(formatCraftTime(3661)).toBe('1 h 1 min 1 s');
    });
    it('rounds fractional seconds', () => {
      expect(formatCraftTime(45.6)).toBe('46 s');
    });
  });

  // Quality floors as codex_blueprint_ingredients.min_quality holds them: CIG's
  // 0–1000 scale (current build: 0, 1, 500, 700, 800, 900).
  describe('formatQuality', () => {
    it('reads the 0–1000 scale and says so, instead of treating it as a fraction', () => {
      expect(formatQuality(900)).toBe('900 / 1,000');
      expect(formatQuality(500)).toBe('500 / 1,000');
      expect(formatQuality(900)).not.toContain('%');
    });
    it('groups in the UI locale like every other codex figure', () => {
      expect(formatQuality(800, 'de')).toBe('800 / 1.000');
    });
    it('returns n/a for nullish', () => {
      expect(formatQuality(null)).toBe('n/a');
      expect(formatQuality(undefined)).toBe('n/a');
    });
  });

  describe('hasQualityRequirement', () => {
    it('is false for a slot that takes any material: 0 (FPS gear), 1 (ship parts), none', () => {
      expect(hasQualityRequirement(0)).toBe(false);
      expect(hasQualityRequirement(1)).toBe(false);
      expect(hasQualityRequirement(null)).toBe(false);
      expect(hasQualityRequirement(undefined)).toBe(false);
      expect(hasQualityRequirement(Number.NaN)).toBe(false);
    });
    it('is true for a real floor', () => {
      expect(hasQualityRequirement(500)).toBe(true);
      expect(hasQualityRequirement(900)).toBe(true);
    });
  });

  // Slot names as codex_blueprint_ingredients.role holds them.
  describe('ingredient slot roles', () => {
    it('humanizes CIG slot names: case, stray colon, spacing', () => {
      expect(humanizeIngredientRole('SUBSTRATE')).toBe('Substrate');
      expect(humanizeIngredientRole('PROTECTIVE SHEATHING')).toBe('Protective Sheathing');
      expect(humanizeIngredientRole('BARREL:')).toBe('Barrel');
      expect(humanizeIngredientRole('  INSULATIVE  LINER ')).toBe('Insulative Liner');
      expect(humanizeIngredientRole(null)).toBe('');
    });
    it('keys a slot by its words, so "BARREL:" and "BARREL" share one translation', () => {
      expect(ingredientRoleKey('BARREL:')).toBe('barrel');
      expect(ingredientRoleKey('BARREL')).toBe('barrel');
      expect(ingredientRoleKey('PROTECTIVE SHEATHING')).toBe('protectiveSheathing');
      expect(ingredientRoleKey('secondary')).toBe('secondary');
    });
    it('has no key for the "primary" stand-in or an empty role', () => {
      expect(ingredientRoleKey('primary')).toBe('');
      expect(ingredientRoleKey('')).toBe('');
      expect(ingredientRoleKey(null)).toBe('');
    });
    it('labels a slot by its translation, else its humanized name — never the raw key', () => {
      const translations: Record<string, string> = { 'blueprint.role.secondary': 'Sekundär' };
      const instant = (key: string) => translations[key] ?? key; // TranslateService.instant echoes a miss
      expect(ingredientRoleLabel('secondary', instant)).toBe('Sekundär');
      expect(ingredientRoleLabel('SUBSTRATE', instant)).toBe('Substrate');
      expect(ingredientRoleLabel('primary', instant)).toBe('');
      expect(ingredientRoleLabel(null, instant)).toBe('');
    });
  });

  describe('formatQuantity', () => {
    // Values as they sit in codex_blueprint_ingredients.quantity: SCU amounts
    // the extractor carried over as 32-bit floats.
    it('drops the float32 noise of a stored SCU amount', () => {
      expect(formatQuantity(0.20000000298023224)).toBe('0.2');
      expect(formatQuantity(0.009999999776482582)).toBe('0.01');
      expect(formatQuantity(4.28000020980835)).toBe('4.28');
      expect(formatQuantity(6.739999771118164)).toBe('6.74');
    });
    it('keeps the finest real recipe step, 0.015 SCU, that the 2-decimal default rounds away', () => {
      expect(formatQuantity(0.014999999664723873)).toBe('0.015');
      expect(formatNumber(0.014999999664723873)).toBe('0.01');
    });
    it('keeps whole amounts whole', () => {
      expect(formatQuantity(1)).toBe('1');
      expect(formatQuantity(15)).toBe('15');
      expect(formatQuantity(12.5)).toBe('12.5');
    });
    it('follows the UI locale like every other codex figure', () => {
      expect(formatQuantity(0.20000000298023224, 'de')).toBe('0,2');
      expect(formatQuantity(0.014999999664723873, 'de')).toBe('0,015');
      try {
        setNumberLocale('de');
        expect(formatQuantity(10.5)).toBe('10,5');
      } finally {
        setNumberLocale('en');
      }
    });
  });

  describe('categorizePort', () => {
    it('classifies by accepted type', () => {
      expect(categorizePort(['WeaponGun'], null)).toBe('weapons');
      expect(categorizePort(['QuantumDrive'], null)).toBe('propulsion');
      expect(categorizePort(['Shield'], null)).toBe('defense');
    });
    it('falls back to port-name keywords', () => {
      expect(categorizePort([], 'hardpoint_thruster_main_left')).toBe('propulsion');
      expect(categorizePort([], 'hardpoint_shield_generator_left')).toBe('defense');
    });
    it('defaults to other', () => {
      expect(categorizePort([], 'hardpoint_mystery')).toBe('other');
    });

    // A ship must not look armed with things that cannot shoot: the fire-group
    // controller module and the interior rack holding the crew's personal FPS
    // weapons both have "weapon" in the port name but are not armament.
    it('keeps controllers and FPS weapon racks out of the weapons cluster', () => {
      expect(categorizePort([], 'hardpoint_controller_weapon')).toBe('avionics');
      expect(categorizePort(['WeaponController'], 'hardpoint_controller_weapon')).toBe('avionics');
      expect(categorizePort([], 'hardpoint_weapon_rack_01')).toBe('systems');
    });

    it('clusters every controller module under avionics, whatever it controls', () => {
      expect(categorizePort(['ShieldController'], 'hardpoint_controller_shield')).toBe('avionics');
      expect(categorizePort(['EnergyController'], 'hardpoint_controller_energy')).toBe('avionics');
    });

    it('still classifies real gun mounts as weapons', () => {
      expect(categorizePort([], 'hardpoint_weapon_top_left')).toBe('weapons');
      expect(categorizePort([], 'hardpoint_turret')).toBe('weapons');
    });
  });

  describe('classifyStatPurpose', () => {
    it('classifies by label keywords in priority order', () => {
      expect(classifyStatPurpose('Max Shield Health')).toBe('defense');
      expect(classifyStatPurpose('Muzzle Velocity')).toBe('offense'); // muzzle wins over m/s
      expect(classifyStatPurpose('Damage Energy')).toBe('offense'); // damage wins over powerThermal
      expect(classifyStatPurpose('SCM Speed')).toBe('mobility');
      expect(classifyStatPurpose('Power Draw')).toBe('powerThermal');
      expect(classifyStatPurpose('Cargo Capacity')).toBe('capacity');
      expect(classifyStatPurpose('Spread Min')).toBe('handling');
    });
    it('lets the rpm unit override keywords, falls back to unit then general', () => {
      expect(classifyStatPurpose('Rounds Per Minute', 'rpm')).toBe('offense'); // rpm beats 'rounds'
      expect(classifyStatPurpose('Max Rounds')).toBe('capacity'); // ammo count without rpm
      expect(classifyStatPurpose('Grade')).toBe('general');
    });
  });

  describe('groupStatRows', () => {
    it('buckets rows by purpose in display order, omitting empty buckets', () => {
      const groups = groupStatRows([
        { key: 'Cargo Capacity', value: '96' },
        { key: 'Max Shield Health', value: '2,244', unit: 'HP' },
        { key: 'Damage Energy', value: '273' },
      ]);
      expect(groups.map((g) => g.purpose)).toEqual(['offense', 'defense', 'capacity']);
      expect(groups[1].rows[0].key).toBe('Max Shield Health');
    });
    it('returns a single general bucket for unclassifiable rows', () => {
      const groups = groupStatRows([{ key: 'Grade', value: 'A' }]);
      expect(groups).toEqual([{ purpose: 'general', rows: [{ key: 'Grade', value: 'A' }] }]);
    });
  });

  describe('buildCompareTable groups + delta bars', () => {
    const cols = [
      { key: 'a', name: 'A', kind: 'component', className: 'A' },
      { key: 'b', name: 'B', kind: 'component', className: 'B' },
    ];
    it('carries the first-seen group onto the row', () => {
      const rows = buildCompareTable(cols, [
        [{ id: 'cs_Max Shield Health', label: 'Max Shield Health', value: '2,244 HP', group: 'defense' }],
        [{ id: 'cs_Max Shield Health', label: 'Max Shield Health', value: '1,800 HP', group: 'defense' }],
      ]);
      expect(rows[0].group).toBe('defense');
    });
    it('emits barPct as % of the row max for ranked rows', () => {
      const rows = buildCompareTable(cols, [
        [{ id: 'x', label: 'X', value: '100' }],
        [{ id: 'x', label: 'X', value: '50' }],
      ]);
      expect(rows[0].barPct).toEqual([100, 50]);
      expect(rows[0].highlight).toEqual(['best', 'worst']);
    });
    it('leaves unrankable rows without bars', () => {
      const rows = buildCompareTable(cols, [
        [{ id: 'g', label: 'Grade', value: 'A' }],
        [{ id: 'g', label: 'Grade', value: 'B' }],
      ]);
      expect(rows[0].barPct).toEqual([null, null]);
    });
  });

  describe('groupCompareRows', () => {
    const row = (id: string, group: string | undefined, values: (string | null)[]) => ({
      id, label: id, group, values,
      highlight: values.map(() => null),
      barPct: values.map(() => null),
    });
    it('orders identity first, then purpose buckets; unknown → general', () => {
      const grouped = groupCompareRows([
        row('dmg', 'offense', ['1', '2']),
        row('mfr', 'identity', ['AEGS', 'BEHR']),
        row('misc', undefined, ['x', 'y']),
      ]);
      expect(grouped.map((g) => g.group)).toEqual(['identity', 'offense', 'general']);
    });
  });

  describe('rowHasDifferences', () => {
    const mk = (values: (string | null)[]) => ({
      id: 'x', label: 'X', values,
      highlight: values.map(() => null), barPct: values.map(() => null),
    });
    it('detects differing and missing values', () => {
      expect(rowHasDifferences(mk(['1', '2']))).toBe(true);
      expect(rowHasDifferences(mk(['1', null]))).toBe(true);
      expect(rowHasDifferences(mk(['1', '1']))).toBe(false);
    });
  });

  describe('computeStatDeltas', () => {
    it('joins by label, computes % change, sorts by impact', () => {
      const deltas = computeStatDeltas(
        [
          { key: 'Max Shield Health', value: '2,000', unit: 'HP' },
          { key: 'Max Shield Regen', value: '400', unit: 'HP/s' },
          { key: 'Grade', value: 'B' },
        ],
        [
          { key: 'Max Shield Health', value: '2,400', unit: 'HP' },
          { key: 'Max Shield Regen', value: '380', unit: 'HP/s' },
          { key: 'Grade', value: 'A' },
        ],
      );
      expect(deltas[0]).toEqual(
        expect.objectContaining({ key: 'Max Shield Health', pct: 20 }),
      );
      expect(deltas[1]).toEqual(
        expect.objectContaining({ key: 'Max Shield Regen', pct: -5 }),
      );
      // Non-numeric change is kept (pct null) but sorted last.
      expect(deltas[2]).toEqual(
        expect.objectContaining({ key: 'Grade', from: 'B', to: 'A', pct: null }),
      );
    });
    it('skips identical values and stats only one side has', () => {
      const deltas = computeStatDeltas(
        [{ key: 'Health', value: '170' }, { key: 'Only Installed', value: '5' }],
        [{ key: 'Health', value: '170' }, { key: 'Only Candidate', value: '9' }],
      );
      expect(deltas).toEqual([]);
    });
    it('caps the list at the limit', () => {
      const installed = Array.from({ length: 10 }, (_, i) => ({ key: `S${i}`, value: '10' }));
      const candidate = Array.from({ length: 10 }, (_, i) => ({ key: `S${i}`, value: String(20 + i) }));
      expect(computeStatDeltas(installed, candidate, 4).length).toBe(4);
    });
  });

  describe('flattenSpec', () => {
    it('sections top-level scalars and nested structs, skipping rendered keys', () => {
      const sections = flattenSpec({
        className: 'AEGS_Gladius', // skipped (rendered elsewhere)
        name: { de: 'x', en: 'x', key: 'k' }, // skipped
        role: 'Fighter',
        crew: { size: 1 },
        stats: { SCItemShieldGeneratorParams: { MaxShieldHealth: 2244 } },
      });
      const titles = sections.map((s) => s.title);
      expect(titles[0]).toBe(''); // top-level scalars first
      expect(sections[0].rows).toContainEqual(expect.objectContaining({ key: 'Role', value: 'Fighter' }));
      expect(titles).toContain('Crew');
      expect(titles).toContain('Stats');
      const stats = sections.find((s) => s.title === 'Stats')!;
      expect(stats.rows).toContainEqual(expect.objectContaining({ key: 'Max Shield Health', value: '2,244', unit: 'HP' }));
    });
    it('returns empty for non-object payloads', () => {
      expect(flattenSpec(null)).toEqual([]);
      expect(flattenSpec('x')).toEqual([]);
      expect(flattenSpec([1, 2])).toEqual([]);
    });
  });

  describe('comparePatchVersion', () => {
    it('orders numeric patch versions correctly (not lexically)', () => {
      expect(comparePatchVersion('4.8.0', '4.10.0')).toBe(-1); // 8 < 10 (lexical would be wrong)
      expect(comparePatchVersion('4.10.0', '4.8.0')).toBe(1);
      expect(comparePatchVersion('4.8.0', '4.8.0')).toBe(0);
    });
    it('treats missing trailing groups as zero', () => {
      expect(comparePatchVersion('4', '4.0.0')).toBe(0);
      expect(comparePatchVersion('4.8', '4.8.1')).toBe(-1);
    });
    it('sorts a fuzzy "4.x" seed below a real 4.8.0', () => {
      expect(comparePatchVersion('4.x', '4.8.0')).toBe(-1);
      expect(comparePatchVersion('4.8.0', '4.x')).toBe(1);
    });
    it('ignores non-numeric decoration and nullish input', () => {
      expect(comparePatchVersion('4.8.0-LIVE.9876543', '4.8.0')).toBe(1); // trailing build number counts
      expect(comparePatchVersion(null, undefined)).toBe(0);
      expect(comparePatchVersion('', '4.8.0')).toBe(-1);
    });
  });

  describe('isCatalogStale', () => {
    it('is stale when a newer patch is live than the build', () => {
      expect(isCatalogStale('4.8.0', '4.x')).toBe(true);
      expect(isCatalogStale('4.10.0', '4.8.0')).toBe(true);
    });
    it('is not stale when equal or older, or when either side is unknown', () => {
      expect(isCatalogStale('4.8.0', '4.8.0')).toBe(false);
      expect(isCatalogStale('4.7.0', '4.8.0')).toBe(false);
      expect(isCatalogStale(null, '4.8.0')).toBe(false);
      expect(isCatalogStale('4.8.0', null)).toBe(false);
    });
  });
});
