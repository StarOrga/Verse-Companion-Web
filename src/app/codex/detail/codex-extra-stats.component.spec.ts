import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';

import { CodexExtraStatsComponent } from './codex-extra-stats.component';
import {
  armorCapacityScu, armorResistances, fireModes, miningLaserValues, miningModuleValues, shieldResistances,
  signedPct, withoutExtraStatKeys, withoutMiningKeys,
} from './codex-extra-stats';

const ARMOR = {
  entityKind: 'item',
  stats: {
    SCItemSuitArmorParams: {
      DamageReduction: 0.3,
      'resistance.physical.multiplier': 0.7,
      'resistance.physical.threshold': 5,
      'resistance.energy.multiplier': 0.75,
      'resistance.stun.multiplier': 1.1,
      'resistance.plasma.multiplier': 0.9,
    },
    SCItemInventoryContainerComponentParams: { capacityScu: 0.025, capacityMicroScu: 25000 },
  },
};

const SHIELD = {
  entityKind: 'component',
  stats: {
    SCItemShieldGeneratorParams: {
      MaxShieldHealth: 4000,
      'resistance.physical.min': -0.1,
      'resistance.physical.max': 0.4,
      'absorption.physical.min': 0.25,
      'absorption.physical.max': 0.25,
      'resistance.energy.min': 0.2,
      'resistance.energy.max': 0.2,
    },
  },
};

const GUN = {
  entityKind: 'weapon',
  weaponParams: {
    fireRate: 600,
    fireModes: [
      { mode: 'single', name: 'Single', fireRate: 300, heatPerShot: 4 },
      { mode: 'burst', name: 'Burst', fireRate: 900, shotCount: 3, cooldownTime: 0.5 },
      { mode: 'rapid', name: 'Charge', wrapper: 'charged', fireRate: 120, charge: { chargeTime: 1 } },
    ],
  },
};

const LASER = {
  entityKind: 'weapon',
  attachType: 'WeaponMining',
  weaponParams: {
    fireRate: 0,
    'mining.laserInstability': 35,
    'mining.beamPower': 2340,
    'mining.optimalRangeM': 60,
    'mining.extractionPower': 1850,
    'mining.throttleMinimum': 0.2,
    'mining.inertMaterials': -30,
  },
};

const MODULE = {
  entityKind: 'item',
  attachType: 'MiningModifier',
  stats: {
    EntityComponentAttachableModifierParams: {
      'mining.resistance': -15,
      'mining.laserInstability': 10,
      charges: 5,
      'modifierLifetime.lifetime': 60,
      'weaponStats.damageMultiplier': 1.35,
    },
  },
};

describe('codex-extra-stats builders', () => {
  it('reads armour protection as (1 − multiplier) × 100, the threshold and the capacity', () => {
    const rows = armorResistances(ARMOR);
    expect(rows.map((r) => r.channel)).toEqual(['physical', 'energy', 'stun', 'plasma']);
    expect(rows[0].protectionPct).toBeCloseTo(30);
    expect(rows[0].threshold).toBe(5);
    expect(rows[1].threshold).toBeNull();
    expect(rows[2].protectionPct).toBeCloseTo(-10);
    expect(armorCapacityScu(ARMOR)).toBe(0.025);
    expect(armorCapacityScu({ stats: { SCItemInventoryContainerComponentParams: { capacityMicroScu: 50000 } } })).toBe(0.05);
  });

  it('groups shield resistance and absorption bands by channel', () => {
    const rows = shieldResistances(SHIELD);
    expect(rows.map((r) => r.channel)).toEqual(['physical', 'energy']);
    expect(rows[0].resistance).toEqual({ min: -0.1, max: 0.4 });
    expect(rows[1].absorption).toBeNull();
  });

  it('lists fire modes with their own numbers only', () => {
    const modes = fireModes(GUN);
    expect(modes.map((m) => m.labelKey)).toEqual([
      'codex.extraStats.fireMode.single', 'codex.extraStats.fireMode.burst', 'codex.extraStats.fireMode.rapid',
    ]);
    expect(modes[1].shotCount).toBe(3);
    expect(modes[0].shotCount).toBeNull();
    expect(modes[2].charged).toBe(true);
  });

  it('orders mining laser values power-first and signs the modifiers', () => {
    const rows = miningLaserValues(LASER);
    expect(rows.map((r) => r.key)).toEqual([
      'mining.beamPower', 'mining.optimalRangeM', 'mining.extractionPower', 'mining.throttleMinimum',
      'mining.laserInstability', 'mining.inertMaterials',
    ]);
    expect(rows.find((r) => r.key === 'mining.laserInstability')!.value).toBe('+35');
    const inert = rows.find((r) => r.key === 'mining.inertMaterials')!;
    expect([inert.labelKey, inert.value, inert.unit]).toEqual([null, '−30', '%']);
    expect(rows.find((r) => r.key === 'mining.throttleMinimum')!.value).toBe('20');
  });

  it('reads a mining module: modifiers, charges, lifetime, power factor', () => {
    const rows = miningModuleValues(MODULE);
    expect(rows.map((r) => r.key)).toEqual([
      'mining.laserInstability', 'mining.resistance', 'charges', 'modifierLifetime.lifetime', 'weaponStats.damageMultiplier',
    ]);
    expect(rows[1].value).toBe('−15');
    expect(rows[4].value).toBe('×1.35');
  });

  it('returns nothing for a pre-schema-9 payload', () => {
    const old = { entityKind: 'item', stats: { SCItemSuitArmorParams: { DamageReduction: 0.3 } }, weaponParams: { fireRate: 600 } };
    expect(armorResistances(old)).toEqual([]);
    expect(armorCapacityScu(old)).toBeNull();
    expect(shieldResistances(old)).toEqual([]);
    expect(fireModes(old)).toEqual([]);
    expect(miningLaserValues(old)).toEqual([]);
    expect(miningModuleValues(old)).toEqual([]);
    expect(signedPct(0)).toBe('0');
  });

  it('takes the block keys out of the generic grids and keeps the rest', () => {
    const stats = withoutExtraStatKeys(ARMOR.stats as unknown as Record<string, Record<string, unknown>>)!;
    expect(Object.keys(stats['SCItemSuitArmorParams'])).toEqual(['DamageReduction']);
    expect(stats['SCItemInventoryContainerComponentParams']).toEqual({});
    expect(Object.keys(withoutMiningKeys(LASER.weaponParams)!)).toEqual(['fireRate']);
  });
});

describe('CodexExtraStatsComponent', () => {
  async function render(kind: string, payload: unknown) {
    await TestBed.configureTestingModule({
      imports: [CodexExtraStatsComponent],
      providers: [provideTranslateService({})],
    }).compileComponents();
    const fixture: ComponentFixture<CodexExtraStatsComponent> = TestBed.createComponent(CodexExtraStatsComponent);
    fixture.componentRef.setInput('kind', kind);
    fixture.componentRef.setInput('payload', payload);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => TestBed.resetTestingModule());

  it('renders the armour table and the carry capacity', async () => {
    const el = await render('item', ARMOR);
    const block = el.querySelector('[data-block="armor"]')!;
    expect(block).not.toBeNull();
    expect(block.querySelectorAll('tbody tr').length).toBe(4);
    const stun = block.querySelector('tr[data-ch="stun"] td.num')!;
    expect(stun.classList.contains('worse')).toBe(true);
    expect(stun.textContent).toContain('−10');
    expect(block.querySelector('tr[data-ch="physical"]')!.textContent).toContain('30');
    expect(block.querySelector('[data-row="capacity"]')!.textContent).toContain('SCU');
  });

  it('renders the shield table with a negative resistance in the warning tone', async () => {
    const el = await render('component', SHIELD);
    const row = el.querySelector('[data-block="shield"] tr[data-ch="physical"]')!;
    const [res, abs] = Array.from(row.querySelectorAll('td'));
    expect(res.classList.contains('worse')).toBe(true);
    expect(res.textContent).toContain('−10 – 40');
    expect(abs.textContent).toContain('25');
    expect(el.querySelector('[data-block="shield"] tr[data-ch="energy"] td.worse')).toBeNull();
  });

  it('renders one line per fire mode', async () => {
    const el = await render('weapon', GUN);
    const items = el.querySelectorAll('[data-block="fireModes"] li');
    expect(items.length).toBe(3);
    expect(items[0].textContent).toContain('300');
    expect(items[1].textContent).toContain('codex.extraStats.fireModes.shots');
    expect(items[0].textContent).not.toContain('codex.extraStats.fireModes.shots');
  });

  it('renders the mining laser and the mining module blocks', async () => {
    expect((await render('weapon', LASER)).querySelectorAll('[data-block="miningLaser"] .xs-stat').length).toBe(6);
    TestBed.resetTestingModule();
    const mod = await render('item', MODULE);
    expect(mod.querySelectorAll('[data-block="miningModule"] .xs-stat').length).toBe(5);
    expect(mod.querySelector('[data-block="armor"]')).toBeNull();
  });

  it('renders nothing when the schema-9 keys are absent', async () => {
    const el = await render('item', { entityKind: 'item', stats: { SCItemSuitArmorParams: { DamageReduction: 0.3 } } });
    expect(el.querySelector('section')).toBeNull();
    TestBed.resetTestingModule();
    const gun = await render('weapon', { entityKind: 'weapon', weaponParams: { fireRate: 600 } });
    expect(gun.querySelector('section')).toBeNull();
    TestBed.resetTestingModule();
    const shield = await render('component', { entityKind: 'component', stats: { SCItemShieldGeneratorParams: { MaxShieldHealth: 4000 } } });
    expect(shield.querySelector('section')).toBeNull();
  });
});
