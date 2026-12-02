import {
  FPS_RANGE_DEFS,
  activeRangeCount,
  fpsArmorValues,
  fpsWeaponValues,
  keepOfferedRanges,
  normalizeBound,
  parseBound,
  passesRanges,
  rangeDefsWithData,
  rangesFromQuery,
  rangeTextsFromQuery,
  rangesToQuery,
} from './fps-value-ranges';

describe('fps value ranges', () => {
  describe('passesRanges', () => {
    it('keeps both bounds inclusive', () => {
      const r = { dmg: { min: 10, max: 20 } };
      expect(passesRanges({ dmg: 10 }, r)).toBe(true);
      expect(passesRanges({ dmg: 20 }, r)).toBe(true);
      expect(passesRanges({ dmg: 9.99 }, r)).toBe(false);
      expect(passesRanges({ dmg: 20.01 }, r)).toBe(false);
    });

    it('applies a lone min ("at least") and a lone max ("at most")', () => {
      expect(passesRanges({ dmg: 50 }, { dmg: { min: 40, max: null } })).toBe(true);
      expect(passesRanges({ dmg: 30 }, { dmg: { min: 40, max: null } })).toBe(false);
      expect(passesRanges({ mass: 8 }, { mass: { min: null, max: 10 } })).toBe(true);
      expect(passesRanges({ mass: 12 }, { mass: { min: null, max: 10 } })).toBe(false);
    });

    it('never passes a row without the value through a set bound', () => {
      expect(passesRanges(undefined, { dmg: { min: 0, max: null } })).toBe(false);
      expect(passesRanges({ dps: 100 }, { dmg: { min: 0, max: null } })).toBe(false);
    });

    it('needs every set range at once', () => {
      const r = { mass: { min: null, max: 10 }, dr: { min: 30, max: null } };
      expect(passesRanges({ mass: 9, dr: 35 }, r)).toBe(true);
      expect(passesRanges({ mass: 9, dr: 20 }, r)).toBe(false);
      expect(passesRanges({ mass: 9 }, r)).toBe(false);
    });

    it('passes everything without a range and ignores an inverted pair', () => {
      expect(passesRanges(undefined, {})).toBe(true);
      expect(passesRanges(undefined, { dmg: { min: 30, max: 10 } })).toBe(true);
    });
  });

  describe('parsing a link or a field', () => {
    it('reads numbers, a decimal comma, and refuses text and negative amounts', () => {
      expect(parseBound('12')).toBe(12);
      expect(parseBound(' 2,5 ')).toBe(2.5);
      expect(parseBound('abc')).toBeNull();
      expect(parseBound('12abc')).toBeNull();
      expect(parseBound('')).toBeNull();
      expect(parseBound('-5')).toBeNull();
      expect(parseBound('-5', true)).toBe(-5);
      expect(parseBound('Infinity')).toBeNull();
    });

    it('drops an empty or inverted pair', () => {
      expect(normalizeBound({ min: null, max: null })).toBeNull();
      expect(normalizeBound({ min: 5, max: 1 })).toBeNull();
      expect(normalizeBound({ min: 1, max: 1 })).toEqual({ min: 1, max: 1 });
    });

    it('round-trips through the query string', () => {
      const ranges = { dmg: { min: 40, max: null }, rof: { min: 300, max: 900 } };
      const q = rangesToQuery(ranges);
      expect(q['dmgMin']).toBe('40');
      expect(q['dmgMax']).toBeNull();
      expect(q['rofMax']).toBe('900');
      // Every key of both categories is named (null = remove), so a category switch clears the other's.
      expect(q['massMax']).toBeNull();
      const back = rangesFromQuery((k) => q[k] ?? null, FPS_RANGE_DEFS.weapon);
      expect(back).toEqual(ranges);
    });

    it('ignores invalid link values without an error', () => {
      const q: Record<string, string> = { dmgMin: 'lots', dpsMin: '-3', rofMin: '900', rofMax: '300', massMax: '10' };
      // massMax belongs to armour: the weapon defs do not read it.
      expect(rangesFromQuery((k) => q[k] ?? null, FPS_RANGE_DEFS.weapon)).toEqual({});
    });

    it('restores an inverted pair of a link into the fields (the fields flag it, the list ignores it)', () => {
      const q: Record<string, string> = { dmgMin: 'lots', dpsMin: '-3', rofMin: '900', rofMax: '300' };
      expect(rangeTextsFromQuery((k) => q[k] ?? null, FPS_RANGE_DEFS.weapon)).toEqual({ 'rof.min': '900', 'rof.max': '300' });
      const t: Record<string, string> = { tminMin: '-20', tminMax: '-60' };
      expect(rangeTextsFromQuery((k) => t[k] ?? null, FPS_RANGE_DEFS.armor)).toEqual({ 'tmin.min': '-20', 'tmin.max': '-60' });
    });

    it('lets temperatures go below zero', () => {
      const q: Record<string, string> = { tminMax: '-60', massMax: '-1' };
      expect(rangesFromQuery((k) => q[k] ?? null, FPS_RANGE_DEFS.armor)).toEqual({ tmin: { min: null, max: -60 } });
    });
  });

  it('offers only the values the loaded data has', () => {
    const values = new Map([
      ['a', { mass: 5, dr: 30 }],
      ['b', { mass: 7 }],
    ]);
    expect(rangeDefsWithData(FPS_RANGE_DEFS.armor, values).map((d) => d.key)).toEqual(['mass', 'dr']);
    expect(rangeDefsWithData(FPS_RANGE_DEFS.armor, new Map())).toEqual([]);
    expect(keepOfferedRanges({ mass: { min: null, max: 9 }, carry: { min: 1, max: null } }, FPS_RANGE_DEFS.armor.slice(0, 1)))
      .toEqual({ mass: { min: null, max: 9 } });
  });

  it('counts each value with a bound once', () => {
    expect(activeRangeCount({ dmg: { min: 1, max: 2 }, rof: { min: null, max: null } })).toBe(1);
  });

  it('maps the weapon cohort metrics and the armour rating row, never inventing a value', () => {
    expect(fpsWeaponValues({ alpha: 24, fireRate: 600, dps: 240, projectileSpeed: 900 })).toEqual({ dmg: 24, rof: 600, dps: 240 });
    expect(fpsWeaponValues({})).toEqual({});
    expect(
      fpsArmorValues({
        damageReduction: 30, tempMin: -40, tempMax: 60, radCapacity: null, radRate: null, gForce: null, mass: 12, carryMicroScu: 25000,
      }),
    ).toEqual({ mass: 12, dr: 30, tmin: -40, tmax: 60, carry: 25 });
    expect(
      fpsArmorValues({
        damageReduction: null, tempMin: null, tempMax: null, radCapacity: null, radRate: null, gForce: null, mass: null, carryMicroScu: null,
      }),
    ).toEqual({});
  });
});
