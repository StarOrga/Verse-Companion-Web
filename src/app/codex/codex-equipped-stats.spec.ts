import {
  alphaDamage,
  ammoClassNameFor,
  ammoClassNamesFor,
  explicitAmmoClassName,
  commonPortLabel,
  damageChannelsOf,
  damagePerSecond,
  equippedStats,
  equippedStatsNoteKey,
  equippedTypeLabel,
  formatEquippedStat,
  formatKpiStat,
  formatKpiStatNumber,
  groupIdenticalSlots,
  impactDamageChannels,
  isWeaponMountPort,
  MAX_STATS_PER_SLOT,
  countermeasureStats,
  missileRackLoad,
  penetrationDistance,
  projectileRange,
  sizeBadge,
  tractorBeamStats,
  weaponStatsUnavailable,
  type EquippedStat,
  statAddsUp,
  statsFingerprint,
} from './codex-equipped-stats';
import { hasTractorBeamParams, isTractorBeamWeapon } from './codex.types';

/**
 * GRIN_TractorBeam_S1 — the Nomad's "SureGrip S1 Tractor Beam", as the
 * schema-5 extractor writes it (values verified against the LIVE 4.10 P4K on
 * 2026-09-17). The flat `tractorBeam.*` block is the whole point of the
 * fixture; the resource group is the schema-3 shape every weapon carries.
 */
const SUREGRIP_S1 = {
  entityKind: 'weapon',
  className: 'GRIN_TractorBeam_S1',
  weaponClass: 'Ship',
  attachType: 'TractorBeam',
  subType: 'UNDEFINED',
  size: 1,
  grade: null,
  weaponParams: {
    fireOnAim: false,
    'tractorBeam.minForce': 1500,
    'tractorBeam.maxForce': 500000,
    'tractorBeam.minDistance': 0,
    'tractorBeam.maxDistance': 150,
    'tractorBeam.fullStrengthDistance': 75,
    'tractorBeam.maxAngle': 60,
    'tractorBeam.maxVolume': 300000,
    'tractorBeam.tetherBreakTime': 1.5,
    'tractorBeam.safeRangeValueFactor': 0.85,
    'tractorBeam.minSpeed': 5,
    'tractorBeam.maxSpeed': 10,
    'tractorBeam.minAcceleration': 0.1,
    'tractorBeam.maxAcceleration': 20,
  },
  itemPorts: [],
  stats: {
    ItemResourceComponentParams: {
      stateNames: 'Online',
      'online.power.consumeSegments': 1,
      'online.power.minFraction': 1,
      'online.em.nominal': 0,
      'online.ir.nominal': 0,
    },
  },
};

/** The same beam on the live schema-3 build: no `tractorBeam.*` keys at all. */
const SUREGRIP_S1_PRE_SCHEMA_5 = {
  ...SUREGRIP_S1,
  weaponParams: { fireOnAim: false },
};

// Fixtures below are trimmed copies of REAL 4.9.0 catalog payloads, so the
// expectations double as a regression guard on the extract's actual shape.

/** KLWE_LaserRepeater_S3 — the CF-337 Panther Repeater, as extracted. */
const PANTHER_WEAPON = {
  entityKind: 'weapon',
  className: 'KLWE_LaserRepeater_S3',
  subType: 'Gun',
  attachType: 'WeaponGun',
  size: 3,
  // Every ship weapon in 4.9.0 ships these as zero/null — the extractor does
  // not resolve fire actions yet.
  weaponParams: {
    fireRate: 0,
    projectilesPerShot: 0,
    ammoContainerRecord: null,
    heatPerShot: 0,
  },
};

/** KLWE_LaserRepeater_S3_AMMO — the matching projectile record. */
const PANTHER_AMMO = {
  className: 'KLWE_LaserRepeater_S3_AMMO',
  speed: 1480,
  lifetime: 1.3,
  size: 3,
  impactDamage: {
    energy: 43.65,
    physical: null,
    distortion: null,
    thermal: null,
    biochemical: null,
    stun: null,
  },
  // The extractor promotes speed/lifetime/damage but leaves everything else in
  // `raw` — armour penetration only exists down there.
  raw: {
    projectileParams: {
      penetrationParams: { farRadius: 0, nearRadius: 0, basePenetrationDistance: 0.085 },
    },
  },
};

/**
 * MRCK_S04_CNOU_Quad_S02_Left — the Nomad's wing rack. A size-4 rack whose own
 * `itemPorts` are the only place the "four size-2 missiles" fact lives; which
 * missiles are LOADED is not in the extract (admin request 1add86a4).
 */
const NOMAD_MISSILE_RACK = {
  entityKind: 'weapon',
  className: 'MRCK_S04_CNOU_Quad_S02_Left',
  subType: 'MissileRack',
  attachType: 'MissileLauncher',
  size: 4,
  itemPorts: [
    { types: ['Missile'], minSize: 2, maxSize: 2, portName: 'missile_01_attach' },
    { types: ['Missile'], minSize: 2, maxSize: 2, portName: 'missile_02_attach' },
    { types: ['Missile'], minSize: 2, maxSize: 2, portName: 'missile_03_attach' },
    { types: ['Missile'], minSize: 2, maxSize: 2, portName: 'missile_04_attach' },
  ],
  weaponParams: {},
};

/**
 * CNOU_Nomad_CML_Flare — the Nomad's decoy launcher as a build BELOW extractor
 * schema 6 carries it: every number zero or null, `ammoContainerRecord` null
 * (true for all 188 countermeasure launchers) and no explicit round.
 */
const NOMAD_CML_FLARE = {
  entityKind: 'weapon',
  className: 'CNOU_Nomad_CML_Flare',
  subType: 'CountermeasureLauncher',
  attachType: 'WeaponDefensive',
  size: 1,
  itemPorts: [],
  weaponParams: { fireRate: 0, heatPerShot: 0, ammoContainerRecord: null },
};

/**
 * The same launcher at extractor schema 6 (feedback #237): the extractor read
 * the launcher's own `SAmmoContainerComponentParams` — `ammoParamsRecord` →
 * `AmmoParams.BEHR_Flare`, `maxAmmoCount` 48 — verified against LIVE 4.10.
 */
const NOMAD_CML_FLARE_V6 = {
  ...NOMAD_CML_FLARE,
  weaponParams: {
    ...NOMAD_CML_FLARE.weaponParams,
    ammoClassName: 'BEHR_Flare',
    ammoGuid: '86b74da3-efe3-9621-f43b-f59403434aac',
    ammoCapacity: 48,
  },
};

/** BEHR_Flare — a decoy ROUND, where the signature values actually live. */
const BEHR_FLARE_AMMO = {
  className: 'BEHR_Flare',
  raw: {
    speed: 65,
    lifetime: 8,
    projectileParams: {
      _Type_: 'CounterMeasureProjectileParams',
      typeParams: {
        _Type_: 'CounterMeasureFlareParams',
        StartInfrared: 20000,
        EndInfrared: 20000,
        StartElectromagnetic: 20000,
        EndElectromagnetic: 20000,
        StartCrossSection: 6500,
        EndCrossSection: 6500,
        StartDecibel: 0,
        EndDecibel: 0,
      },
    },
  },
};

/** TALN_Chaff — a noise ROUND: same signature block plus a cloud. */
const TALN_CHAFF_AMMO = {
  className: 'TALN_Chaff',
  raw: {
    speed: 180,
    lifetime: 0.8,
    projectileParams: {
      typeParams: {
        _Type_: 'CounterMeasureChaffParams',
        StartInfrared: 30000,
        StartElectromagnetic: 30000,
        StartCrossSection: 20000,
        StartDecibel: 0,
        volumeLifetime: 8,
        radiusRange: { minimum: 400, maximum: 400 },
      },
    },
  },
};

const SHIELD = {
  entityKind: 'component',
  kind: 'Shield',
  stats: {
    SCItemShieldGeneratorParams: {
      MaxShieldHealth: 194400,
      MaxShieldRegen: 14256,
      DamagedRegenDelay: 5.55,
      DownedRegenDelay: 11.1,
    },
    SHealthComponentParams: { Health: 8000 },
  },
};

/** A cooler as a PRE-schema-3 build carries it: no resource-network keys at all. */
const COOLER = {
  entityKind: 'component',
  kind: 'Cooler',
  stats: { SHealthComponentParams: { Health: 3200 } },
};

// ── schema-3 resource-network fixtures ───────────────────────────────────────
// Key shapes copied from the extractor's own contract test
// (`data-uploader/python/tests/test_resource_stats_contract.py`): `stateNames`
// plus `<state>.`-prefixed numbers, and no bare-key fallback anywhere.

/** A cooler on a schema-3 build: draws 3 segments, puts out 34 SRU/s coolant. */
const COOLER_S3 = {
  entityKind: 'component',
  kind: 'Cooler',
  stats: {
    SHealthComponentParams: { Health: 3200 },
    ItemResourceComponentParams: {
      stateNames: 'Online',
      defaultPriority: 50,
      'online.power.consumeSegments': 3,
      'online.power.minFraction': 0.6667,
      'online.coolant.generate': 34.0,
      'online.em.nominal': 1490.0,
      'online.ir.nominal': 7130.0,
    },
  },
};

/** A ship radar since #842 (uploader 0.70.0): RADR_BLTR_S01_Hunter, LIVE 4.10.2. */
const RADAR_S1 = {
  entityKind: 'component',
  kind: 'Radar',
  stats: {
    SCItemRadarComponentParams: {
      aimAssistRangeM: 1028.5,
      aimAssistMinRangeM: 780,
      pingCooldownS: 2.5,
      sensitivityIR: 0.8,
      sensitivityEM: 0.8,
      sensitivityCS: 0.8,
      sensitivityRS: 1,
    },
    ItemResourceComponentParams: { stateNames: 'Online', 'online.power.consumeSegments': 2 },
  },
};

/** A power plant: 14 segments of budget — the number the whole dock spends. */
const REACTOR_S3 = {
  entityKind: 'component',
  kind: 'PowerPlant',
  stats: {
    SHealthComponentParams: { Health: 9000 },
    ItemResourceComponentParams: {
      stateNames: 'Online',
      'online.power.generateSegments': 14,
      'online.em.nominal': 5250.0,
    },
  },
};

/** A shield on schema 3 — already at the six-row cap before energy arrives. */
const SHIELD_S3 = {
  ...SHIELD,
  stats: {
    ...SHIELD.stats,
    SDistortionParams: { Maximum: 4000 },
    ItemResourceComponentParams: {
      stateNames: 'Online',
      'online.power.consumeSegments': 2,
      'online.coolant.consume': 12.5,
    },
  },
};

/** A gun pays in standard resource units, not whole segments. */
const WEAPON_S3 = {
  ...PANTHER_WEAPON,
  stats: {
    ...(PANTHER_WEAPON as { stats?: Record<string, unknown> }).stats,
    ItemResourceComponentParams: {
      stateNames: 'Online',
      'online.power.consumeUnits': 1.0,
      'online.em.nominal': 0.0,
    },
  },
};

describe('codex-equipped-stats', () => {
  describe('ammoClassNameFor', () => {
    it('applies the <weaponClass>_AMMO convention', () => {
      expect(ammoClassNameFor('KLWE_LaserRepeater_S3')).toBe('KLWE_LaserRepeater_S3_AMMO');
    });
    it('returns null for missing or blank names', () => {
      expect(ammoClassNameFor(null)).toBeNull();
      expect(ammoClassNameFor('   ')).toBeNull();
    });
    it('de-duplicates a batch', () => {
      expect(ammoClassNamesFor(['A', 'A', null, 'B'])).toEqual(['A_AMMO', 'B_AMMO']);
    });

    // ── schema 6 (feedback #237): the extractor names the round ────────────
    it('prefers the explicit link the schema-6 payload carries', () => {
      // The Nomad's decoy launcher fires BEHR_Flare — a name the convention
      // (`CNOU_Nomad_CML_Flare_AMMO`) can never produce.
      expect(ammoClassNameFor('CNOU_Nomad_CML_Flare', NOMAD_CML_FLARE_V6)).toBe('BEHR_Flare');
      expect(explicitAmmoClassName(NOMAD_CML_FLARE_V6)).toBe('BEHR_Flare');
    });
    it('falls back to the convention when the payload carries no link', () => {
      expect(ammoClassNameFor('CNOU_Nomad_CML_Flare', NOMAD_CML_FLARE)).toBe(
        'CNOU_Nomad_CML_Flare_AMMO',
      );
      expect(explicitAmmoClassName(NOMAD_CML_FLARE)).toBeNull();
      expect(explicitAmmoClassName(undefined)).toBeNull();
      expect(explicitAmmoClassName({ weaponParams: { ammoClassName: '  ' } })).toBeNull();
      expect(explicitAmmoClassName({ weaponParams: { ammoClassName: 42 } })).toBeNull();
    });
    it('batches the explicit names through the payload lookup, de-duplicated', () => {
      const payloads = new Map<string, unknown>([
        ['CNOU_Nomad_CML_Flare', NOMAD_CML_FLARE_V6],
        ['AEGS_CML_Decoy_Small', NOMAD_CML_FLARE_V6], // same round, listed once
        ['KLWE_LaserRepeater_S3', PANTHER_WEAPON], // no link → convention
      ]);
      expect(
        ammoClassNamesFor(
          ['CNOU_Nomad_CML_Flare', 'AEGS_CML_Decoy_Small', 'KLWE_LaserRepeater_S3', null],
          (cn) => payloads.get(cn),
        ),
      ).toEqual(['BEHR_Flare', 'KLWE_LaserRepeater_S3_AMMO']);
    });
  });

  describe('impactDamageChannels', () => {
    it('reads the promoted impactDamage set, skipping empty channels', () => {
      expect(impactDamageChannels(PANTHER_AMMO)).toEqual([{ channel: 'energy', value: 43.65 }]);
    });

    it('falls back to raw projectileParams damage', () => {
      const rows = impactDamageChannels({
        raw: { projectileParams: { damage: { DamagePhysical: 52, DamageEnergy: 0 } } },
      });
      expect(rows).toEqual([{ channel: 'physical', value: 52 }]);
    });

    it('sums nothing when every channel is zero or null', () => {
      expect(impactDamageChannels({ impactDamage: { energy: 0, physical: null } })).toEqual([]);
      expect(alphaDamage({ impactDamage: { energy: 0 } })).toBeNull();
    });
  });

  describe('alphaDamage', () => {
    it('totals every damaging channel', () => {
      expect(alphaDamage({ impactDamage: { energy: 100, physical: 100 } })).toBe(200);
    });
  });

  describe('projectileRange', () => {
    it('derives range as speed x lifetime', () => {
      expect(projectileRange(1480, 1.3)).toBeCloseTo(1924, 6);
    });
    it('returns null when either input is missing or zero', () => {
      expect(projectileRange(1480, null)).toBeNull();
      expect(projectileRange(null, 1.3)).toBeNull();
      expect(projectileRange(1480, 0)).toBeNull();
    });
  });

  describe('damagePerSecond', () => {
    it('multiplies alpha damage by shots per second', () => {
      expect(damagePerSecond(43.65, 720)).toBeCloseTo(523.8, 6);
    });
    it('is null while the extract has no fire rate (the state today)', () => {
      expect(damagePerSecond(43.65, 0)).toBeNull();
      expect(damagePerSecond(43.65, null)).toBeNull();
    });
  });

  describe('penetrationDistance', () => {
    it('digs armour penetration out of the untouched raw projectile params', () => {
      expect(penetrationDistance(PANTHER_AMMO)).toBeCloseTo(0.085, 6);
    });
    it('is null when there is no ammo or no penetration block', () => {
      expect(penetrationDistance(undefined)).toBeNull();
      expect(penetrationDistance({ raw: { projectileParams: {} } })).toBeNull();
      expect(
        penetrationDistance({
          raw: { projectileParams: { penetrationParams: { basePenetrationDistance: 0 } } },
        }),
      ).toBeNull();
    });
  });

  describe('damageChannelsOf', () => {
    it('names the projectile damage type, strongest channel first', () => {
      expect(damageChannelsOf(PANTHER_WEAPON, PANTHER_AMMO)).toEqual(['energy']);
      expect(
        damageChannelsOf(null, { impactDamage: { energy: 10, distortion: 90 } }),
      ).toEqual(['distortion', 'energy']);
    });

    it('falls back to a weapon that carries its own impact damage', () => {
      expect(damageChannelsOf({ impactDamage: { physical: 12 } }, undefined)).toEqual(['physical']);
    });

    it('stays empty for mounts and unresolved occupants', () => {
      expect(damageChannelsOf({ entityKind: 'weapon', subType: 'GunTurret' }, undefined)).toEqual([]);
      expect(damageChannelsOf(null, null)).toEqual([]);
    });
  });

  describe('equippedTypeLabel', () => {
    it('says what a weapon is, readably', () => {
      expect(equippedTypeLabel({ kind: 'weapon', payload: PANTHER_WEAPON })).toBe('Gun');
      expect(
        equippedTypeLabel({
          kind: 'weapon',
          payload: { entityKind: 'weapon', subType: 'CountermeasureLauncher' },
        }),
      ).toBe('Countermeasure Launcher');
    });

    it('prefers a component kind over its subType', () => {
      expect(
        equippedTypeLabel({
          kind: 'component',
          payload: { entityKind: 'component', kind: 'QuantumDrive', subType: 'UNDEFINED' },
        }),
      ).toBe('Quantum Drive');
    });

    it('falls back to attachType when the subType is the UNDEFINED placeholder', () => {
      expect(
        equippedTypeLabel({
          kind: 'item',
          payload: { entityKind: 'item', subType: 'UNDEFINED', attachType: 'Radar' },
        }),
      ).toBe('Radar');
      expect(
        equippedTypeLabel({
          kind: 'item',
          payload: { entityKind: 'item', subType: 'MidRangeRadar' },
        }),
      ).toBe('Mid Range Radar');
    });

    it('returns null rather than a placeholder when nothing identifies the item', () => {
      expect(
        equippedTypeLabel({ kind: 'item', payload: { entityKind: 'item', subType: 'UNDEFINED' } }),
      ).toBeNull();
      expect(equippedTypeLabel({ kind: null, payload: null })).toBeNull();
    });
  });

  describe('equippedStats — weapons', () => {
    it('shows the projectile stats we really have and omits the ones we do not', () => {
      const rows = equippedStats({
        kind: 'weapon',
        payload: PANTHER_WEAPON,
        ammoPayload: PANTHER_AMMO,
      });
      const byKey = new Map(rows.map((r) => [r.labelKey, r]));
      expect(byKey.get('codex.equipped.alphaDamage')?.value).toBeCloseTo(43.65, 6);
      expect(byKey.get('codex.equipped.projectileSpeed')?.value).toBe(1480);
      expect(byKey.get('codex.equipped.range')?.value).toBeCloseTo(1924, 6);
      expect(byKey.get('codex.equipped.penetration')?.value).toBeCloseTo(0.085, 6);
      // fireRate is 0 in the extract → neither a fire-rate nor a DPS row.
      expect(byKey.has('codex.equipped.fireRate')).toBe(false);
      expect(byKey.has('codex.equipped.dps')).toBe(false);
    });

    it('marks derived rows so the UI can flag them', () => {
      const rows = equippedStats({
        kind: 'weapon',
        payload: PANTHER_WEAPON,
        ammoPayload: PANTHER_AMMO,
      });
      expect(rows.find((r) => r.labelKey === 'codex.equipped.range')?.derived).toBe(true);
      expect(rows.find((r) => r.labelKey === 'codex.equipped.alphaDamage')?.derived).toBeUndefined();
    });

    it('computes DPS as soon as a real fire rate arrives', () => {
      const rows = equippedStats({
        kind: 'weapon',
        payload: { ...PANTHER_WEAPON, weaponParams: { fireRate: 720 } },
        ammoPayload: PANTHER_AMMO,
      });
      const dps = rows.find((r) => r.labelKey === 'codex.equipped.dps');
      expect(dps?.value).toBeCloseTo(523.8, 6);
    });

    it('never emits a shield row for a weapon', () => {
      const rows = equippedStats({ kind: 'weapon', payload: PANTHER_WEAPON, ammoPayload: PANTHER_AMMO });
      expect(rows.some((r) => r.labelKey.includes('shield'))).toBe(false);
    });

    it('reports a gun with no resolvable stats instead of rendering a bare row', () => {
      const item = { kind: 'weapon', payload: PANTHER_WEAPON, ammoPayload: undefined };
      expect(equippedStats(item)).toEqual([]);
      expect(weaponStatsUnavailable(item)).toBe(true);
    });

    it('does not flag mounts (turrets/racks) as missing stats', () => {
      const turret = {
        kind: 'weapon',
        payload: { entityKind: 'weapon', subType: 'GunTurret', weaponParams: {} },
      };
      expect(weaponStatsUnavailable(turret)).toBe(false);
    });
  });

  // Admin feedback #233: "Info in Traktor Beam. Welche Reichweite und welche
  // Masse kann das tragen." — the SureGrip row showed only its power draw.
  describe('equippedStats — tractor beams (schema 5)', () => {
    it('leads the card with reach and pull, then the power rows', () => {
      const rows = equippedStats({ kind: 'weapon', payload: SUREGRIP_S1 });
      expect(rows.map((r) => r.labelKey)).toEqual([
        'codex.equipped.tractorRange',
        'codex.equipped.tractorFullStrengthRange',
        'codex.equipped.tractorForce',
        'codex.equipped.tractorAngle',
        'codex.equipped.tractorTetherBreak',
        'codex.equipped.powerDraw',
      ]);
      expect(rows.length).toBe(MAX_STATS_PER_SLOT);
    });

    it('reads every number verbatim from the flat tractorBeam.* block', () => {
      const rows = tractorBeamStats(SUREGRIP_S1);
      const byKey = new Map(rows.map((r) => [r.labelKey, r]));
      expect(byKey.get('codex.equipped.tractorRange')?.value).toBe(150);
      expect(byKey.get('codex.equipped.tractorFullStrengthRange')?.value).toBe(75);
      expect(byKey.get('codex.equipped.tractorForce')?.value).toBe(500000);
      expect(byKey.get('codex.equipped.tractorAngle')?.value).toBe(60);
      expect(byKey.get('codex.equipped.tractorTetherBreak')?.value).toBe(1.5);
      expect(byKey.get('codex.equipped.tractorSpeed')?.value).toBe(10);
      // nothing here is computed — no derived marker anywhere
      expect(rows.some((r) => r.derived)).toBe(false);
    });

    it('renders the reach in metres and the pull in kilonewtons', () => {
      const rows = tractorBeamStats(SUREGRIP_S1);
      const text = Object.fromEntries(rows.map((r) => [r.labelKey, formatEquippedStat(r)]));
      expect(text['codex.equipped.tractorRange']).toBe('150 m');
      expect(text['codex.equipped.tractorFullStrengthRange']).toBe('75 m');
      expect(text['codex.equipped.tractorForce']).toBe('500 kN');
      expect(text['codex.equipped.tractorAngle']).toBe('60°');
      expect(text['codex.equipped.tractorSpeed']).toBe('10 m/s');
    });

    it('never invents a mass — the pull carries the force-not-mass hint instead', () => {
      const rows = tractorBeamStats(SUREGRIP_S1);
      expect(rows.some((r) => /mass/i.test(r.labelKey))).toBe(false);
      expect(rows.find((r) => r.labelKey === 'codex.equipped.tractorForce')?.hintKey).toBe(
        'codex.equipped.tractorForceHint',
      );
      expect(rows.filter((r) => r.hintKey).length).toBe(1);
    });

    it('shows no gun rows for a beam even when an ammo payload is handed in', () => {
      const rows = equippedStats(
        { kind: 'weapon', payload: SUREGRIP_S1, ammoPayload: PANTHER_AMMO },
        Infinity,
      );
      const keys = rows.map((r) => r.labelKey);
      expect(keys).not.toContain('codex.equipped.alphaDamage');
      expect(keys).not.toContain('codex.equipped.range');
      expect(keys).not.toContain('codex.equipped.projectileSpeed');
      expect(keys).toContain('codex.equipped.tractorSpeed');
      expect(keys).toContain('codex.equipped.minPower');
    });

    it('on a pre-schema-5 build keeps the power rows and asks for a re-extract', () => {
      const item = { kind: 'weapon', payload: SUREGRIP_S1_PRE_SCHEMA_5 };
      expect(equippedStats(item).map((r) => r.labelKey)).toEqual([
        'codex.equipped.powerDraw',
        'codex.equipped.minPower',
      ]);
      expect(equippedStatsNoteKey(item)).toBe('codex.equipped.tractorNoStats');
      // …and the row is NOT bare, so the gun-style noStats note must not fire too
      expect(weaponStatsUnavailable(item)).toBe(false);
    });

    it('drops the note the moment the numbers arrive', () => {
      expect(equippedStatsNoteKey({ kind: 'weapon', payload: SUREGRIP_S1 })).toBeNull();
    });

    it('identifies beams by attach type, and S3 heads by name — never a mount', () => {
      const beam = (attachType: string, className: string) => ({
        entityKind: 'weapon',
        attachType,
        className,
      });
      expect(isTractorBeamWeapon(SUREGRIP_S1)).toBe(true);
      expect(isTractorBeamWeapon(beam('TowingBeam', 'ARGO_TowingBeam_S3'))).toBe(true);
      expect(isTractorBeamWeapon(beam('SalvageHead', 'GRIN_TractorBeam_S3'))).toBe(true);
      // the remote turret CARRYING a beam is a mount, not the beam
      expect(
        isTractorBeamWeapon(beam('Turret', 'DRAK_Ironclad_Remote_Turret_Tractor_Beam')),
      ).toBe(false);
      expect(isTractorBeamWeapon(beam('SalvageHead', 'SALV_Head_S3'))).toBe(false);
      expect(isTractorBeamWeapon(PANTHER_WEAPON)).toBe(false);
      expect(isTractorBeamWeapon(null)).toBe(false);
      // a gun never gets the beam note, whatever its params say
      expect(equippedStatsNoteKey({ kind: 'weapon', payload: PANTHER_WEAPON })).toBeNull();
    });

    it('only counts numeric tractorBeam.* keys as "has params"', () => {
      expect(hasTractorBeamParams(SUREGRIP_S1)).toBe(true);
      expect(hasTractorBeamParams(SUREGRIP_S1_PRE_SCHEMA_5)).toBe(false);
      expect(hasTractorBeamParams({ weaponParams: { 'tractorBeam.maxForce': null } })).toBe(false);
      expect(hasTractorBeamParams({ weaponParams: { 'tractorBeam.maxForce': 'n/a' } })).toBe(false);
      expect(hasTractorBeamParams({})).toBe(false);
    });

    it('omits any single number the extract does not carry, never a zero', () => {
      const partial = {
        ...SUREGRIP_S1,
        weaponParams: { 'tractorBeam.maxDistance': 150, 'tractorBeam.maxForce': 0 },
      };
      const keys = tractorBeamStats(partial).map((r) => r.labelKey);
      expect(keys).toEqual(['codex.equipped.tractorRange']);
    });
  });

  describe('equippedStats — components', () => {
    it('gives a shield HP, regen and its delays — and no DPS', () => {
      const rows = equippedStats({ kind: 'component', payload: SHIELD });
      const keys = rows.map((r) => r.labelKey);
      expect(keys).toContain('codex.equipped.shieldHp');
      expect(keys).toContain('codex.equipped.shieldRegen');
      expect(keys).toContain('codex.equipped.regenDelay');
      expect(keys).not.toContain('codex.equipped.dps');
      expect(keys).not.toContain('codex.equipped.alphaDamage');
    });

    it('falls back to durability alone for kinds the extract has no params for', () => {
      expect(equippedStats({ kind: 'component', payload: COOLER })).toEqual([
        { labelKey: 'codex.equipped.health', value: 3200, format: 'int' },
      ]);
    });

    it('drops the FLT_MAX sentinel instead of printing an infinite jump range', () => {
      const rows = equippedStats({
        kind: 'component',
        payload: {
          entityKind: 'component',
          kind: 'QuantumDrive',
          stats: {
            SCItemQuantumDriveParams: {
              jumpRange: 3.4028230607370965e38,
              'params.driveSpeed': 196000000,
            },
          },
        },
      });
      const keys = rows.map((r) => r.labelKey);
      expect(keys).not.toContain('codex.equipped.jumpRange');
      expect(keys).toContain('codex.equipped.driveSpeed');
    });

    it('emits nothing for plain items such as controllers', () => {
      expect(equippedStats({ kind: 'item', payload: { entityKind: 'item', size: 1 } })).toEqual([]);
      expect(equippedStats({ kind: null, payload: null })).toEqual([]);
    });

    it('caps the rows so a hardpoint row stays readable', () => {
      expect(equippedStats({ kind: 'component', payload: SHIELD }).length).toBeLessThanOrEqual(
        MAX_STATS_PER_SLOT,
      );
      expect(
        equippedStats({ kind: 'weapon', payload: PANTHER_WEAPON, ammoPayload: PANTHER_AMMO }).length,
      ).toBeLessThanOrEqual(MAX_STATS_PER_SLOT);
    });
  });

  describe('formatKpiStat (KPI band, #460)', () => {
    const kpi = (format: EquippedStat['format'], value: number) =>
      formatKpiStat({ labelKey: 'x', value, format });

    it('drops the decimals of a large value and rounds it DOWN', () => {
      expect(kpi('dec', 150000.09)).toBe('150,000');
      expect(kpi('dec', 106.99)).toBe('106');
      expect(kpi('perSec', 14256.7)).toBe('14,256/s');
      expect(kpi('kn', 1_234_900)).toBe('1,234 kN');
      // The shared formatter still rounds half up — spec sheets keep it.
      expect(formatEquippedStat({ labelKey: 'x', value: 14256.7, format: 'perSec' })).toBe('14,257/s');
      expect(formatEquippedStat({ labelKey: 'x', value: 150000.09, format: 'dec' })).toBe('150,000.09');
    });

    it('keeps the shared rendering below 100, where decimals still carry meaning', () => {
      expect(kpi('dec', 43.65)).toBe('43.65');
      expect(kpi('seconds', 2.5)).toBe('2.5 s');
      expect(kpi('int', 99.6)).toBe('100');
      expect(formatKpiStatNumber({ labelKey: 'x', value: 0.4, format: 'int' })).toBe('0');
    });

    it('rounds negatives toward zero and keeps the offline dash', () => {
      expect(formatKpiStatNumber({ labelKey: 'x', value: -225.8, format: 'dec' })).toBe('-225');
      expect(formatKpiStat({ labelKey: 'x', value: 5, format: 'dec', offline: true })).toBe('—');
    });
  });

  describe('formatEquippedStat', () => {
    const fmt = (format: EquippedStat['format'], value: number) =>
      formatEquippedStat({ labelKey: 'x', value, format });

    it('renders each format with its physical unit', () => {
      expect(fmt('int', 194400)).toBe('194,400');
      expect(fmt('dec', 43.65)).toBe('43.65');
      expect(fmt('perSec', 14256)).toBe('14,256/s');
      expect(fmt('seconds', 5.55)).toBe('5.55 s');
      expect(fmt('metres', 1924)).toBe('1,924 m');
      expect(fmt('metresDec', 0.085)).toBe('0.09 m'); // would round to "0 m" as 'metres'
      expect(fmt('mps', 1480)).toBe('1,480 m/s');
      expect(fmt('scu', 1.6)).toBe('1.6 SCU');
      expect(fmt('percent', 0.25)).toBe('25 %');
      expect(fmt('degrees', 60)).toBe('60°');
    });

    it('scales large engine units into readable ones', () => {
      expect(fmt('gm', 340_000_000)).toBe('340 Gm'); // metres → Gm
      expect(fmt('kms', 196_000_000)).toBe('196,000 km/s'); // m/s → km/s
      expect(fmt('kn', 1_587_318)).toBe('1,587 kN'); // newtons → kN
    });
  });

  describe('groupIdenticalSlots', () => {
    const slot = (className: string | null, size: number | null, grade = 'A') => ({
      className,
      size,
      grade,
    });

    it('collapses identical occupants and preserves first-seen order', () => {
      const groups = groupIdenticalSlots([
        slot('THRUSTER', 1),
        slot('THRUSTER', 1),
        slot('THRUSTER', 1),
        slot('GUN', 3),
      ]);
      expect(groups.map((g) => [g.slot.className, g.count])).toEqual([
        ['THRUSTER', 3],
        ['GUN', 1],
      ]);
      expect(groups[0].ports.length).toBe(3);
    });

    it('keeps items apart when size or grade differ', () => {
      const groups = groupIdenticalSlots([slot('GUN', 3, 'A'), slot('GUN', 3, 'B'), slot('GUN', 2)]);
      expect(groups.length).toBe(3);
    });

    it('never groups an empty port with a filled one', () => {
      const groups = groupIdenticalSlots([slot(null, null), slot('GUN', 3), slot(null, null)]);
      expect(groups.map((g) => g.count)).toEqual([2, 1]);
      expect(groups[0].slot.className).toBeNull();
    });

    it('keeps a noCollapse hardpoint on its own row', () => {
      // The Nomad's shield bank: two bays hold the SAME generator and one ships
      // empty — collapsing would show two rows for three independent choices
      // (admin request 1add86a4).
      const bay = (className: string | null) => ({ ...slot(className, 1), noCollapse: true });
      const groups = groupIdenticalSlots([bay(null), bay('SHLD_SECO_S01'), bay('SHLD_SECO_S01')]);
      expect(groups.length).toBe(3);
      expect(groups.every((g) => g.count === 1)).toBe(true);
      expect(groups.map((g) => g.slot.className)).toEqual([
        null,
        'SHLD_SECO_S01',
        'SHLD_SECO_S01',
      ]);
    });

    it('still collapses the neighbours of a noCollapse hardpoint', () => {
      const groups = groupIdenticalSlots([
        { ...slot('SHIELD', 1), noCollapse: true },
        slot('THRUSTER', 1),
        slot('THRUSTER', 1),
      ]);
      expect(groups.map((g) => [g.slot.className, g.count])).toEqual([
        ['SHIELD', 1],
        ['THRUSTER', 2],
      ]);
    });
  });

  describe('sizeBadge', () => {
    it('reads "3x S3" for three identical size-3 mounts', () => {
      expect(sizeBadge(3, 3)).toBe('3× S3');
    });
    it('drops the multiplier for a single mount', () => {
      expect(sizeBadge(1, 3)).toBe('S3');
    });
    it('never guesses a size the extract does not have', () => {
      expect(sizeBadge(1, null)).toBeNull();
      expect(sizeBadge(3, null)).toBe('3×');
    });
  });

  describe('commonPortLabel', () => {
    it('never claims N copies of one specific mount, and keeps the positions', () => {
      expect(
        commonPortLabel([
          'Hardpoint Weapon Top Left',
          'Hardpoint Weapon Top Right',
          'Hardpoint Weapon Bottom',
        ]),
      ).toBe('Hardpoint Weapon (Top Left / Top Right / Bottom)');
      expect(
        commonPortLabel(['Hardpoint Weapon Left Wing', 'Hardpoint Weapon Right Wing']),
      ).toBe('Hardpoint Weapon (Left Wing / Right Wing)');
    });

    it('drops the position list once it stops being readable', () => {
      const mav = [
        'Thruster Mav Left Front Top',
        'Thruster Mav Left Front Bot',
        'Thruster Mav Right Rear Top',
        'Thruster Mav Right Rear Bot',
      ];
      expect(commonPortLabel(mav)).toBe('Thruster Mav');
    });

    it('keeps the full label when every port really is named the same', () => {
      expect(commonPortLabel(['Hardpoint Shield Generator', 'Hardpoint Shield Generator'])).toBe(
        'Hardpoint Shield Generator',
      );
    });

    it('passes a single label through unchanged', () => {
      expect(commonPortLabel(['Hardpoint Turret'])).toBe('Hardpoint Turret');
      expect(commonPortLabel([])).toBe('');
    });

    it('falls back to the first label when nothing is shared', () => {
      expect(commonPortLabel(['Alpha Port', 'Beta Port'])).toBe('Alpha Port');
    });
  });

  describe('isWeaponMountPort', () => {
    it('accepts real gun and turret mounts', () => {
      expect(isWeaponMountPort('hardpoint_weapon_top_left')).toBe(true);
      expect(isWeaponMountPort('hardpoint_turret')).toBe(true);
    });
    it('rejects the fire-group controller and the interior FPS weapon rack', () => {
      expect(isWeaponMountPort('hardpoint_controller_weapon')).toBe(false);
      expect(isWeaponMountPort('hardpoint_weapon_rack_01')).toBe(false);
    });
    it('rejects the relay and the capacitor pool that feed a mount (#541)', () => {
      expect(isWeaponMountPort('hardpoint_relay_turrets')).toBe(false);
      expect(isWeaponMountPort('hardpoint_weapon_regen_pool')).toBe(false);
      expect(isWeaponMountPort('hardpoint_weapon_regen_pool_turrets')).toBe(false);
    });
    it('rejects non-weapon ports and blanks', () => {
      expect(isWeaponMountPort('hardpoint_shield_generator_02')).toBe(false);
      expect(isWeaponMountPort(null)).toBe(false);
    });
  });

  // ── ordnance racks (admin request 1add86a4) ────────────────────────────────
  describe('missileRackLoad', () => {
    it('reads capacity off the rack\'s own missile ports', () => {
      expect(missileRackLoad(NOMAD_MISSILE_RACK)).toEqual({ count: 4, size: 2 });
    });

    it('reports no size when the rack\'s ports disagree or accept a range', () => {
      const mixed = {
        itemPorts: [
          { types: ['Missile'], minSize: 1, maxSize: 1 },
          { types: ['Missile'], minSize: 3, maxSize: 3 },
        ],
      };
      expect(missileRackLoad(mixed)).toEqual({ count: 2, size: null });
      const open = { itemPorts: [{ types: ['Missile'], minSize: 1, maxSize: 4 }] };
      expect(missileRackLoad(open)).toEqual({ count: 1, size: null });
    });

    it('ignores everything that is not a missile port', () => {
      expect(missileRackLoad({ itemPorts: [{ types: ['WeaponGun'], minSize: 3, maxSize: 3 }] }))
        .toBeNull();
      expect(missileRackLoad({ itemPorts: [] })).toBeNull();
      expect(missileRackLoad(null)).toBeNull();
    });

    it('surfaces the rack load as stats on the equipped row', () => {
      const stats = equippedStats({ kind: 'weapon', payload: NOMAD_MISSILE_RACK });
      const byKey = new Map(stats.map((s) => [s.labelKey, s]));
      expect(byKey.get('codex.equipped.missileCount')?.value).toBe(4);
      expect(formatEquippedStat(byKey.get('codex.equipped.missileSize')!)).toBe('S2');
    });

    // feedback #331: the missile ON the rack shows its warhead first, like a gun its alpha
    it('gives a carried missile damage, range, speed and lock time, damage first', () => {
      const missile = {
        entityKind: 'item',
        attachType: 'Missile',
        subType: 'Missile',
        stats: {
          SCItemMissileParams: {
            'GCSParams.linearSpeed': 1029,
            'targetingParams.lockRangeMax': 5000,
            'targetingParams.lockTime': 2.5,
            'explosionParams.damage.DamagePhysical': 1370,
          },
        },
      };
      const stats = equippedStats({ kind: 'item', payload: missile });
      expect(stats.map((s) => s.labelKey)).toEqual([
        'codex.missile.stat.damage',
        'codex.missile.stat.range',
        'codex.missile.stat.speed',
        'codex.missile.stat.lockTime',
      ]);
      expect(stats.map(formatEquippedStat)).toEqual(['1,370', '5,000 m', '1,029 m/s', '2.5 s']);
    });

    it('leaves a missile from a build without flight numbers bare', () => {
      const old = { entityKind: 'item', attachType: 'Missile', subType: 'Missile' };
      expect(equippedStats({ kind: 'item', payload: old })).toEqual([]);
    });
  });

  // ── countermeasure rounds (admin request 1add86a4) ─────────────────────────
  describe('countermeasureStats', () => {
    it('reads the signature values off a decoy round', () => {
      const rows = new Map(
        countermeasureStats(BEHR_FLARE_AMMO).map((s) => [s.labelKey, formatEquippedStat(s)]),
      );
      expect(rows.get('codex.equipped.cmInfrared')).toBe('20,000');
      expect(rows.get('codex.equipped.cmElectromagnetic')).toBe('20,000');
      expect(rows.get('codex.equipped.cmCrossSection')).toBe('6,500');
      expect(rows.get('codex.equipped.cmLifetime')).toBe('8 s');
      // A flare is a single burning round — it has no chaff cloud.
      expect(rows.has('codex.equipped.cmRadius')).toBe(false);
    });

    it('adds the cloud geometry for a noise round', () => {
      const rows = new Map(
        countermeasureStats(TALN_CHAFF_AMMO).map((s) => [s.labelKey, formatEquippedStat(s)]),
      );
      expect(rows.get('codex.equipped.cmRadius')).toBe('400 m');
      expect(rows.get('codex.equipped.cmCloudLifetime')).toBe('8 s');
    });

    it('emits nothing rather than zeros when the round is unknown', () => {
      // A build below extractor schema 6: `ammoContainerRecord` is null on all
      // 188 countermeasure launchers, no explicit link, no `<launcher>_AMMO`
      // record — the row stays silent instead of printing invented numbers.
      expect(countermeasureStats(undefined)).toEqual([]);
      expect(equippedStats({ kind: 'weapon', payload: NOMAD_CML_FLARE })).toEqual([]);
    });

    it('leads with the rounds carried once the schema-6 launcher names them', () => {
      // The other half of "wie viele brauche ich": 48 flares in the Nomad's
      // launcher, then the per-round signature values.
      const rows = equippedStats({
        kind: 'weapon',
        payload: NOMAD_CML_FLARE_V6,
        ammoPayload: BEHR_FLARE_AMMO,
      });
      expect(rows.map((s) => [s.labelKey, formatEquippedStat(s)])).toEqual([
        ['codex.equipped.cmCapacity', '48'],
        ['codex.equipped.cmInfrared', '20,000'],
        ['codex.equipped.cmElectromagnetic', '20,000'],
        ['codex.equipped.cmCrossSection', '6,500'],
        ['codex.equipped.cmLifetime', '8 s'],
      ]);
      // A launcher that names its round but has no round payload yet (the
      // ammo fetch failed) still reports what it carries — and nothing else.
      expect(
        countermeasureStats(undefined, NOMAD_CML_FLARE_V6).map((s) => s.labelKey),
      ).toEqual(['codex.equipped.cmCapacity']);
    });

    it('never borrows another manufacturer\'s round for a launcher', () => {
      const stats = equippedStats({ kind: 'weapon', payload: NOMAD_CML_FLARE });
      expect(stats.length).toBe(0);
      // …but fills in the moment the extractor resolves the link.
      const linked = equippedStats({
        kind: 'weapon',
        payload: NOMAD_CML_FLARE,
        ammoPayload: BEHR_FLARE_AMMO,
      });
      expect(linked.some((s) => s.labelKey === 'codex.equipped.cmInfrared')).toBe(true);
    });
  });

  describe('jump drive (#543)', () => {
    // JDRV_WETK_S04_Idris_SCItem, LIVE 5.0.0
    const drive = {
      entityKind: 'item',
      attachType: 'JumpDrive',
      subType: null,
      stats: {
        SCItemJumpDriveParams: {
          idleState: '_PointsTo_:ptr:1',
          tuningRate: 0.25999999046325684,
          alignmentRate: 0.20000000298023224,
          tuningDecayRate: 0.5,
          alignmentDecayRate: 0.10000000149011612,
          fuelUsageEfficiencyMultiplier: 8,
        },
        SHealthComponentParams: { Health: 41000 },
        SDistortionParams: { Maximum: 1728 },
      },
    };

    it('reads the values the game files carry although it is a plain item', () => {
      const stats = equippedStats({ kind: 'item', payload: drive }, Infinity);
      expect(stats.map((s) => s.labelKey)).toEqual([
        'codex.equipped.jumpAlignment',
        'codex.equipped.jumpAlignmentDecay',
        'codex.equipped.jumpTuning',
        'codex.equipped.jumpTuningDecay',
        'codex.equipped.jumpFuelFactor',
        'codex.equipped.health',
        'codex.equipped.distortion',
      ]);
      expect(stats[2].value).toBeCloseTo(0.26);
      expect(stats[4].value).toBe(8);
      expect(statAddsUp(stats[4])).toBe(false);
      expect(equippedStatsNoteKey({ kind: 'item', payload: drive })).toBeNull();
      expect(equippedTypeLabel({ kind: 'item', payload: drive })).toBe('Jump Drive');
    });

    it('says so when the extract lacks its parameters', () => {
      const bare = { ...drive, stats: { SHealthComponentParams: { Health: 41000 } } };
      expect(equippedStats({ kind: 'item', payload: bare }).map((s) => s.labelKey)).toEqual(['codex.equipped.health']);
      expect(equippedStatsNoteKey({ kind: 'item', payload: bare })).toBe('codex.equipped.jumpDriveNoStats');
    });
  });

  // ── schema 6 side effect: a salvage head's placeholder round ───────────────
  describe('equippedStats — salvage head', () => {
    it('ignores the rifle round the DataCore links to a salvage head', () => {
      // LIVE 4.10: `Salvage_Head_standard` → `klwe_rifle_energy_01_ammo_laser`
      // (21 energy) — an engine placeholder, not something the head shoots.
      const head = {
        entityKind: 'weapon',
        className: 'Salvage_Head_standard',
        attachType: 'SalvageHead',
        subType: 'UNDEFINED',
        weaponParams: { ammoClassName: 'klwe_rifle_energy_01_ammo_laser' },
      };
      const rifleRound = { className: 'klwe_rifle_energy_01_ammo_laser', speed: 1200, lifetime: 1, impactDamage: { energy: 21 } };
      const keys = equippedStats({ kind: 'weapon', payload: head, ammoPayload: rifleRound }, Infinity).map(
        (s) => s.labelKey,
      );
      expect(keys).not.toContain('codex.equipped.alphaDamage');
      expect(keys).not.toContain('codex.equipped.projectileSpeed');
      expect(keys).not.toContain('codex.equipped.range');
    });
  });

  // ── feedback 590230e3: "keine Energie Punkte für die jeweiligen Module" ────
  describe('equippedStats — energy (schema 3 resource network)', () => {
    const keysOf = (payload: unknown, kind = 'component'): string[] =>
      equippedStats({ kind, payload }, Infinity).map((r) => r.labelKey);

    const valueOf = (payload: unknown, key: string, kind = 'component'): number | undefined =>
      equippedStats({ kind, payload }, Infinity).find((r) => r.labelKey === key)?.value;

    it('gives a power plant its segment output as the headline stat', () => {
      const rows = equippedStats({ kind: 'component', payload: REACTOR_S3 }, Infinity);
      // stats[0] drives the module row's right-hand figure and its delta chip —
      // for a reactor that has to be the budget it funds, not its durability.
      expect(rows[0].labelKey).toBe('codex.equipped.powerOutput');
      expect(rows[0].value).toBe(14);
      expect(rows.map((r) => r.labelKey)).toContain('codex.equipped.health');
    });

    it('gives a cooler its cooling output AND what it costs to run', () => {
      const keys = keysOf(COOLER_S3);
      expect(keys).toContain('codex.equipped.coolingRate');
      expect(keys).toContain('codex.equipped.powerDraw');
      expect(valueOf(COOLER_S3, 'codex.equipped.coolingRate')).toBe(34);
      // 4263fed1: the game shows cooling as a plain "34", never as a rate —
      // so the row renders no "/s" either.
      const cooling = equippedStats({ kind: 'component', payload: COOLER_S3 }, Infinity).find(
        (r) => r.labelKey === 'codex.equipped.coolingRate',
      )!;
      expect(formatEquippedStat(cooling)).toBe('34');
      expect(valueOf(COOLER_S3, 'codex.equipped.powerDraw')).toBe(3);
      expect(valueOf(COOLER_S3, 'codex.equipped.minPower')).toBe(0.6667);
      expect(valueOf(COOLER_S3, 'codex.equipped.emSignature')).toBe(1490);
      expect(valueOf(COOLER_S3, 'codex.equipped.irSignature')).toBe(7130);
    });

    it('gives a radar its range, sensitivity and ping cooldown and keeps its draw (#842)', () => {
      expect(valueOf(RADAR_S1, 'codex.equipped.aimAssistRange')).toBe(1028.5);
      expect(valueOf(RADAR_S1, 'codex.equipped.radarSensitivity')).toBe(0.8);
      expect(valueOf(RADAR_S1, 'codex.equipped.pingCooldown')).toBe(2.5);
      expect(valueOf(RADAR_S1, 'codex.equipped.powerDraw')).toBe(2);
    });

    it('converts a gun\'s standard units into comparable segments, marked derived', () => {
      const row = equippedStats({ kind: 'weapon', payload: WEAPON_S3 }, Infinity).find(
        (r) => r.labelKey === 'codex.equipped.powerDraw',
      );
      // 1.0 standard unit ÷ (4/3 units per segment) = 0.75 segments.
      expect(row?.value).toBe(0.75);
      expect(row?.derived).toBe(true);
    });

    it('keeps the power draw on the compact card even for a saturated type', () => {
      // A shield already fills MAX_STATS_PER_SLOT without energy. "What does
      // this cost me" has to survive the cap — otherwise the admin's complaint
      // stands on exactly the module he was looking at.
      const card = equippedStats({ kind: 'component', payload: SHIELD_S3 });
      expect(card.length).toBe(MAX_STATS_PER_SLOT);
      expect(card.map((r) => r.labelKey)).toContain('codex.equipped.powerDraw');
      // …and the full sheet loses nothing.
      const sheet = keysOf(SHIELD_S3);
      expect(sheet).toContain('codex.equipped.distortion');
      expect(sheet).toContain('codex.equipped.coolantDraw');
    });

    it('never reorders the headline stat of a type that already had one', () => {
      // `headlineStatDeltaPct` compares stats[0] on both sides — a shield must
      // still lead with its HP, or every swap delta silently changes meaning.
      expect(equippedStats({ kind: 'component', payload: SHIELD_S3 })[0].labelKey).toBe(
        'codex.equipped.shieldHp',
      );
      expect(
        equippedStats({ kind: 'weapon', payload: WEAPON_S3, ammoPayload: PANTHER_AMMO })[0].labelKey,
      ).toBe('codex.equipped.alphaDamage');
    });

    it('emits NOTHING on a pre-schema-3 build instead of inventing a zero', () => {
      // The live 4.10.0 catalog is schema 2: the group is present but carries
      // only its housekeeping scalars, so every state-prefixed read is absent.
      const preSchema3 = {
        entityKind: 'component',
        kind: 'Cooler',
        stats: {
          SHealthComponentParams: { Health: 3200 },
          ItemResourceComponentParams: { isRelay: false, defaultPriority: 50 },
        },
      };
      expect(keysOf(preSchema3)).toEqual(['codex.equipped.health']);
      expect(keysOf(COOLER)).toEqual(['codex.equipped.health']);
    });

    it('reads the first listed state when a record has no Online state', () => {
      const nav = {
        entityKind: 'component',
        kind: 'Thruster',
        stats: {
          ItemResourceComponentParams: {
            stateNames: 'Nav|Standby',
            'nav.power.consumeSegments': 5,
            'standby.power.consumeSegments': 1,
          },
        },
      };
      expect(valueOf(nav, 'codex.equipped.powerDraw')).toBe(5);
    });
  });

  // Feedback #351: a stacked "3×" row repeats only what pools across units.
  describe('statAddsUp', () => {
    it('keeps the reminder on amounts — damage, DPS, shield HP, power output', () => {
      expect(statAddsUp({ labelKey: 'codex.equipped.alphaDamage', format: 'dec' })).toBe(true);
      expect(statAddsUp({ labelKey: 'codex.equipped.dps', format: 'dec' })).toBe(true);
      expect(statAddsUp({ labelKey: 'codex.equipped.shieldHp', format: 'int' })).toBe(true);
      expect(statAddsUp({ labelKey: 'codex.missile.stat.damage', format: 'int' })).toBe(true);
    });

    it('drops it on values every unit shares — range, speed, fire rate, timings', () => {
      expect(statAddsUp({ labelKey: 'codex.equipped.range', format: 'metres' })).toBe(false);
      expect(statAddsUp({ labelKey: 'codex.equipped.projectileSpeed', format: 'mps' })).toBe(false);
      expect(statAddsUp({ labelKey: 'codex.equipped.fireRate', format: 'int' })).toBe(false);
      expect(statAddsUp({ labelKey: 'codex.equipped.spoolTime', format: 'seconds' })).toBe(false);
      expect(statAddsUp({ labelKey: 'codex.equipped.jumpRange', format: 'gm' })).toBe(false);
      expect(statAddsUp({ labelKey: 'codex.equipped.cmInfrared', format: 'int' })).toBe(false);
    });
  });

  describe('statsFingerprint', () => {
    it('differs as soon as one value differs, so such units never stack', () => {
      const a = [{ labelKey: 'codex.equipped.range', value: 1000, format: 'metres' as const }];
      const b = [{ labelKey: 'codex.equipped.range', value: 1200, format: 'metres' as const }];
      expect(statsFingerprint(a)).not.toBe(statsFingerprint(b));
      expect(statsFingerprint(a)).toBe(statsFingerprint([{ ...a[0] }]));
      expect(statsFingerprint(undefined)).toBe('');
    });
  });
});
