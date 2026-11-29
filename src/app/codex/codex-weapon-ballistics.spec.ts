import { shotDamage, weaponBallisticRows } from './codex-weapon-ballistics';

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
