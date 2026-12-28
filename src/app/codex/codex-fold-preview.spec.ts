import {
  buildFoldPreview,
  buildShieldPreview,
  isPassiveShield,
  FOLD_PEEK_LOCK_KEY,
} from './codex-fold-preview';
import type { SummaryOccupant } from './ship-summary-panels';

function shieldOcc(count: number, hp: number, segments: number): SummaryOccupant {
  return {
    section: 'shields',
    kind: 'component',
    count,
    payload: {
      entityKind: 'component',
      kind: 'Shield',
      className: 'SHLD_SECO_S01_WEB',
      size: 1,
      name: { de: 'WEB', en: 'WEB', key: 'x' },
      stats: {
        SCItemShieldGeneratorParams: { MaxShieldHealth: hp, MaxShieldRegen: 410 },
        ItemResourceComponentParams: {
          'online.power.consumeSegments': segments,
          'online.power.minFraction': 0.5,
        },
      },
    },
  };
}

describe('buildFoldPreview — item names', () => {
  // CIG's "TRANSLATION NOT FOUND FOR LOCID …" marker arrives as a localized
  // value for some items; it leaked into the folded previews verbatim.
  it('never names a chip with the untranslated-LOCID marker', () => {
    const occ: SummaryOccupant = {
      section: 'lifeSupport',
      kind: 'component',
      count: 1,
      payload: {
        entityKind: 'component',
        className: 'LIFE_TYOT_S01_ComfortAir',
        size: 1,
        name: {
          de: '! GERMAN_(GERMANY) TRANSLATION NOT FOUND FOR LOCID: item_NameLIFE_TYOT_S01_ComfortAir !',
          en: '! ENGLISH TRANSLATION NOT FOUND FOR LOCID: item_NameLIFE_TYOT_S01_ComfortAir !',
        },
      },
    };
    const chip = buildFoldPreview('lifeSupport', [occ]).chips[0];
    expect(chip.name).not.toMatch(/translation not found/i);
    expect(chip.name).toBe('LIFE TYOT S01 Comfort Air');
  });
});

describe('buildShieldPreview — the concept’s Nomad shield module', () => {
  const preview = buildShieldPreview([shieldOcc(2, 2160, 3), shieldOcc(1, 2160, 0)]);

  it('emits one chip per generator with count, size, name, role and figure', () => {
    expect(preview.chips.length).toBe(2);
    const [active, passive] = preview.chips;
    expect({ count: active.count, size: active.size, name: active.name, figure: active.figure }).toEqual({
      count: 2,
      size: 1,
      name: 'WEB',
      figure: 4320,
    });
    expect(active.roleKey).toBe('codex.module.badge.active');
    expect(active.unitKey).toBe('codex.equipped.shieldHp');
    expect({ count: passive.count, figure: passive.figure, roleKey: passive.roleKey }).toEqual({
      count: 1,
      figure: 2160,
      roleKey: 'codex.module.badge.passive',
    });
  });

  it('aggregates the pool', () => {
    expect(preview.aggregate).toEqual(
      expect.objectContaining({ labelKey: 'codex.module.badge.pool', figure: 6480 }),
    );
  });

  it('counts the census the summary prints', () => {
    expect(preview.census).toEqual({ slots: 3, active: 2, passive: 1 });
  });

  it('always carries the expand hint', () => {
    expect(preview.lockKey).toBe(FOLD_PEEK_LOCK_KEY);
  });
});

describe('isPassiveShield', () => {
  it('needs resource data before it dares call a generator passive', () => {
    const noData: SummaryOccupant = {
      section: 'shields',
      kind: 'component',
      count: 1,
      payload: { entityKind: 'component', kind: 'Shield', className: 'X', stats: {} },
    };
    expect(isPassiveShield(noData)).toBe(false);
    expect(isPassiveShield(shieldOcc(1, 100, 0))).toBe(true);
    expect(isPassiveShield(shieldOcc(1, 100, 2))).toBe(false);
  });

  it('trusts the hardpoint when its port is flagged hidden from the pilot (4263fed1)', () => {
    // `invisible` on the item port is the one port-level signal the game
    // files carry for a generator the pilot never sees; it beats a resource
    // block that says "draws power".
    expect(isPassiveShield({ ...shieldOcc(1, 100, 2), passive: true })).toBe(true);
    // …and an explicit `false` changes nothing: the resource rule decides.
    expect(isPassiveShield({ ...shieldOcc(1, 100, 0), passive: false })).toBe(true);
    expect(isPassiveShield({ ...shieldOcc(1, 100, 2), passive: false })).toBe(false);
  });
});

describe('buildFoldPreview dispatch', () => {
  it('sums weapon SUSTAINED DPS, not alpha (concept: "837 Dauer-DPS")', () => {
    const gun: SummaryOccupant = {
      section: 'weapons',
      kind: 'weapon',
      count: 2,
      payload: {
        entityKind: 'weapon',
        className: 'KLWE_LaserRepeater_S3',
        size: 3,
        weaponParams: { fireRate: 750 },
      },
      ammoPayload: { impactDamage: { energy: 43.65 } },
    };
    const preview = buildFoldPreview('weapons', [gun]);
    // 43.65 alpha * 750 rpm / 60 = 545.625 DPS per gun, ×2 guns.
    expect(preview.chips[0].figure).toBe(1091.25);
    // No regen/heat cycle in the payload → the peek says burst, not Dauer (#343).
    expect(preview.aggregate?.labelKey).toBe('codex.module.peek.burstDpsTotal');
    expect(preview.aggregate?.figure).toBe(1091.25);
  });

  it('shows a gap, not a Σ-alpha fallback, when the extract carries no fire rate', () => {
    const gun: SummaryOccupant = {
      section: 'weapons',
      kind: 'weapon',
      count: 2,
      payload: { entityKind: 'weapon', className: 'KLWE_LaserRepeater_S3', size: 3 },
      ammoPayload: { impactDamage: { energy: 43.65 } },
    };
    const preview = buildFoldPreview('weapons', [gun]);
    expect(preview.chips[0].figure).toBeNull();
    expect(preview.aggregate).toBeNull();
  });

  it('sums missile salvo damage (not a rate — concept: "Salve gesamt")', () => {
    const rack: SummaryOccupant = {
      section: 'missiles',
      kind: 'weapon',
      count: 4,
      payload: { entityKind: 'weapon', className: 'THCN_ArresterIII', size: 2 },
      ammoPayload: { impactDamage: { energy: 1600 } },
    };
    const preview = buildFoldPreview('missiles', [rack]);
    expect(preview.chips[0].figure).toBe(6400);
    expect(preview.aggregate?.labelKey).toBe('codex.module.peek.missileTotal');
    expect(preview.aggregate?.figure).toBe(6400);
  });

  it('reads a missile\'s warhead, which carries no impact damage of its own', () => {
    const missile: SummaryOccupant = {
      section: 'missiles',
      kind: 'component',
      count: 4,
      payload: {
        entityKind: 'component',
        className: 'MISL_S02_IR_NOVP_Rattler',
        size: 2,
        stats: { SCItemMissileParams: { 'explosionParams.damage.DamagePhysical': 1370, 'explosionParams.damage.DamageEnergy': 0 } },
      },
      ammoPayload: null,
    };
    const preview = buildFoldPreview('missiles', [missile]);
    expect(preview.chips[0].figure).toBe(5480);
    expect(preview.chips[0].unitKey).toBe('codex.missile.stat.damage');
    expect(preview.aggregate?.figure).toBe(5480);
  });

  it('reports the reactor budget for power plants', () => {
    const reactor: SummaryOccupant = {
      section: 'powerPlants',
      kind: 'component',
      count: 1,
      payload: {
        entityKind: 'component',
        kind: 'PowerPlant',
        className: 'POWR_LPLT_S01_IonBurst',
        stats: { ItemResourceComponentParams: { 'online.power.generateSegments': 14 } },
      },
    };
    const preview = buildFoldPreview('powerPlants', [reactor]);
    expect(preview.chips[0].figure).toBe(14);
    expect(preview.aggregate).toEqual(
      expect.objectContaining({ labelKey: 'codex.module.peek.budget', figure: 14 }),
    );
  });

  it('falls back to a bare census chip rather than inventing a figure', () => {
    const radar: SummaryOccupant = {
      section: 'radar',
      kind: 'component',
      count: 1,
      payload: { entityKind: 'component', className: 'RADAR_S01' },
    };
    const preview = buildFoldPreview('radar', [radar]);
    expect(preview.chips[0].figure).toBeNull();
    expect(preview.aggregate).toBeNull();
    expect(preview.census.slots).toBe(1);
  });
});

describe('buildQuantumPreview', () => {
  const drive = (extra: Record<string, unknown>): SummaryOccupant => ({
    section: 'quantum',
    kind: 'component',
    count: 1,
    payload: {
      entityKind: 'component',
      kind: 'QuantumDrive',
      className: 'QDRV_TEST',
      stats: { quantum: { jumpRange: 3.4028e38, ...extra } },
    },
  });

  it('derives the range from the ship tank, never from the FLT_MAX jumpRange', () => {
    const preview = buildFoldPreview('quantum', [drive({ 'params.quantumFuelRequirement': 0.0098 })], 0.6);
    // 0.6 / 0.0098 = 61.2 Gm, in the sheet's unit (the formatter divides by 1e6).
    expect(preview.chips[0].figure).toBeCloseTo((0.6 / 0.0098) * 1_000_000, 0);
  });

  it('has no figure without a tank, and never the sentinel', () => {
    const occ = drive({ 'params.quantumFuelRequirement': 0.0098 });
    expect(buildFoldPreview('quantum', [occ]).chips[0].figure).toBeNull();
    expect(buildFoldPreview('quantum', [occ], null).chips[0].figure).toBeNull();
    expect(buildFoldPreview('quantum', [drive({})], 0.6).chips[0].figure).toBeNull();
  });
});
