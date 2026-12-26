// A Nomad with three live WEB generators and a manned turret, as whole part
// payloads and a stock loadout: what the page, the ranking cohort and the patch
// comparison each read. Figures of the WEB, its bands and the IonBurst are LIVE
// 4.10.3 (codex-power-effects.spec.ts); radar and turret are SYNTHETIC.
import type { CodexKind } from '../codex.service';
import { LoadoutEntry, RESOURCE_STATS_GROUP, ShipPayload } from '../codex.types';

const bands = {
  'online.powerRanges.low.start': 0,
  'online.powerRanges.low.modifier': 0.7,
  'online.powerRanges.medium.start': 1,
  'online.powerRanges.medium.modifier': 0.85,
  'online.powerRanges.high.start': 2,
  'online.powerRanges.high.modifier': 1,
};

interface Part { kind: CodexKind; payload: Record<string, unknown> }

const component = (className: string, kind: string, resource: Record<string, unknown>, stats: Record<string, unknown> = {}): Part => ({
  kind: 'component',
  payload: { className, entityKind: 'component', kind, stats: { [RESOURCE_STATS_GROUP]: { stateNames: 'Online', ...resource }, ...stats } },
});

export const WEB_PARTS: Readonly<Record<string, Part>> = {
  REACTOR: component('REACTOR', 'PowerPlant', { 'online.power.generateSegments': 14, 'online.em.nominal': 5250 }),
  WEB: component(
    'WEB',
    'Shield',
    { 'online.power.consumeSegments': 2, 'online.power.minFraction': 0.5, 'online.em.nominal': 750, ...bands },
    { SCItemShieldGeneratorParams: { MaxShieldHealth: 2160, MaxShieldRegen: 410 } },
  ),
  RADAR: component(
    'RADAR',
    'Radar',
    { 'online.power.consumeSegments': 5, 'online.power.minFraction': 0.4, 'online.em.nominal': 1800 },
    { SCItemRadarComponentParams: { aimAssistMinRangeM: 845, aimAssistRangeM: 1105 } },
  ),
  TURRET: { kind: 'item', payload: { className: 'TURRET', entityKind: 'item', attachType: 'TurretBase', stats: {} } },
  GIMBAL: { kind: 'item', payload: { className: 'GIMBAL', entityKind: 'item', attachType: 'Turret', stats: {} } },
  GUN: {
    kind: 'weapon',
    payload: {
      className: 'GUN',
      entityKind: 'weapon',
      attachType: 'WeaponGun',
      stats: { [RESOURCE_STATS_GROUP]: { stateNames: 'Online', 'online.power.consumeUnits': 1 } },
      weaponParams: { fireRate: 600, 'regen.maxAmmoLoad': 75, 'regen.maxRegenPerSec': 15, 'regen.regenerationCooldown': 0.74 },
    },
  },
};

export const WEB_AMMO: Readonly<Record<string, unknown>> = { GUN_AMMO: { impactDamage: { energy: 20 }, speed: 700, lifetime: 2 } };

const gimbal = (n: number): LoadoutEntry => ({
  itemPortName: `turret_${n}`,
  entityClassName: 'GIMBAL',
  entries: [{ itemPortName: 'hardpoint_class_2', entityClassName: 'GUN' }],
});

/** Three generators, one gun in a gimbal, two more guns two levels down in a turret. */
export const WEB_LOADOUT: LoadoutEntry[] = [
  { itemPortName: 'hardpoint_powerplant', entityClassName: 'REACTOR' },
  { itemPortName: 'hardpoint_shield_generator_01', entityClassName: 'WEB' },
  { itemPortName: 'hardpoint_shield_generator_02', entityClassName: 'WEB' },
  { itemPortName: 'hardpoint_shield_generator_03', entityClassName: 'WEB' },
  { itemPortName: 'hardpoint_radar', entityClassName: 'RADAR' },
  { ...gimbal(0), itemPortName: 'hardpoint_weapon_top' },
  { itemPortName: 'hardpoint_turret', entityClassName: 'TURRET', entries: [gimbal(1), gimbal(2)] },
];

export const WEB_SHIP = {
  entityKind: 'ship',
  className: 'CNOU_Nomad',
  role: null,
  flight: { scmSpeed: 205, maxSpeed: 1180, boostSpeed: 340, pitch: 55, yaw: 55, roll: 90 },
  itemPorts: [],
  defaultLoadout: WEB_LOADOUT,
  hull: { hp: 21500, mass: 78000 },
  armorHp: 3000,
  cargoScu: 24,
  stats: {},
} as unknown as ShipPayload;

export const webPayloads = (names: readonly string[] = Object.keys(WEB_PARTS)): Map<string, { kind: CodexKind; payload: unknown }> =>
  new Map(names.filter((n) => n in WEB_PARTS).map((n) => [n, WEB_PARTS[n]]));

export const webAmmo = (names: readonly string[] = Object.keys(WEB_AMMO)): Map<string, unknown> =>
  new Map(names.filter((n) => n in WEB_AMMO).map((n) => [n, WEB_AMMO[n]]));
