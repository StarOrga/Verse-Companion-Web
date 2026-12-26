import { mountShotDamage, pelletsPerShot, shotDamage, weaponBallisticRows } from './codex-weapon-ballistics';
import { equippedStats } from './codex-equipped-stats';
import { buildOffensivePanel, computeKpiSheet } from './codex-loadout-stats';
import type { SummaryOccupant } from './ship-summary-panels';

// BR-2 shotgun (build 4.10.3): the ammo holds ONE 11-damage pellet, the weapon fires 8 per shot at 90 rpm.
const BR2_PARAMS = { fireRate: 90, projectilesPerShot: 8 };
const BR2_AMMO = { speed: 225, lifetime: 2, impactDamage: { physical: 11, energy: null } };

describe('weaponBallisticRows', () => {
  it('multiplies a pellet weapon by its pellets per shot', () => {
    expect(shotDamage(BR2_PARAMS, BR2_AMMO)).toBe(88);
    const rows = weaponBallisticRows(BR2_PARAMS, BR2_AMMO);
    expect(rows.find((r) => r.key === 'Alpha Damage')?.value).toBe('88');
    expect(rows.find((r) => r.key === 'Burst DPS')?.value).toBe('132');
  });

  it('derives speed and range (speed x lifetime) with units', () => {
    const rows = weaponBallisticRows({ fireRate: 810, projectilesPerShot: 1 }, { speed: 550, lifetime: 2, impactDamage: { physical: 12 } });
    expect(rows.find((r) => r.key === 'Burst DPS')?.value).toBe('162');
    expect(rows.find((r) => r.key === 'Projectile Speed')).toEqual({ key: 'Projectile Speed', value: '550', unit: 'm/s' });
    expect(rows.find((r) => r.key === 'Range')).toEqual({ key: 'Range', value: '1,100', unit: 'm' });
  });

  it('yields nothing without a round, and no DPS without a fire rate', () => {
    expect(weaponBallisticRows(BR2_PARAMS, undefined)).toEqual([]);
    expect(weaponBallisticRows({}, BR2_AMMO).some((r) => r.key === 'Burst DPS')).toBe(false);
  });
});

describe('ship page shot damage', () => {
  const mount: SummaryOccupant = {
    section: 'weapons',
    kind: 'weapon',
    payload: { entityKind: 'weapon', className: 'BR2_SCATTER', weaponParams: BR2_PARAMS },
    ammoPayload: BR2_AMMO,
    count: 1,
  };

  it('counts all 8 pellets of 11 damage per shot, ammo first, own payload as fallback', () => {
    expect(mountShotDamage(mount.payload, mount.ammoPayload)).toBe(88);
    expect(mountShotDamage({ weaponParams: BR2_PARAMS, impactDamage: { physical: 11 } }, undefined)).toBe(88);
    expect(mountShotDamage({ weaponParams: { fireRate: 90 } }, BR2_AMMO)).toBe(11);
  });

  it('feeds the KPI band and rank card the pellet-aware alpha and DPS', () => {
    const sheet = computeKpiSheet([mount, { ...mount, count: 2 }], null);
    expect(sheet.alpha).toBe(3 * 88);
    expect(sheet.burstDps).toBe(3 * 132);
  });

  it('prints the weapon page\'s alpha and DPS on the loadout card', () => {
    const card = equippedStats({ kind: 'weapon', payload: mount.payload, ammoPayload: BR2_AMMO });
    const page = weaponBallisticRows(BR2_PARAMS, BR2_AMMO);
    const onCard = (key: string) => card.find((r) => r.labelKey === key)?.value;
    expect(onCard('codex.equipped.alphaDamage')).toBe(88);
    expect(String(onCard('codex.equipped.alphaDamage'))).toBe(page.find((r) => r.key === 'Alpha Damage')?.value);
    expect(String(onCard('codex.equipped.dps'))).toBe(page.find((r) => r.key === 'Burst DPS')?.value);
  });

  it('damage-type bars add up to the alpha total, every pellet counted', () => {
    const panel = buildOffensivePanel([mount, { ...mount, count: 2 }]);
    expect(panel.damageChannelTotals).toEqual([{ channel: 'physical', value: 264 }]);
    expect(panel.damageChannelTotals[0].value).toBe(panel.footerAlpha);
  });
});


describe('pelletsPerShot', () => {
  it('reads projectilesPerShot, else the older pelletCount, else one pellet', () => {
    expect(pelletsPerShot({ projectilesPerShot: 8, pelletCount: 6 })).toBe(8);
    expect(pelletsPerShot({ pelletCount: 6 })).toBe(6);
    expect(pelletsPerShot({ pelletCount: '6' })).toBe(6);
    expect(pelletsPerShot({ projectilesPerShot: 0 })).toBe(1);
    expect(pelletsPerShot(null)).toBe(1);
  });

  it('a weapon that only names pelletCount counts every pellet on the ship side too', () => {
    expect(shotDamage({ pelletCount: 8 }, BR2_AMMO)).toBe(88);
  });
});
