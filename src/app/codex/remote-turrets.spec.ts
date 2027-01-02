import { remoteTurretGroupKey, remoteTurretNameKey, remoteTurretRole, sortRemoteTurrets } from './remote-turrets';

// Class names are verbatim from LIVE 5.0.0.

describe('remote turrets (#541)', () => {
  it('reads the role from the data', () => {
    expect(remoteTurretRole({ className: 'AEGS_Idris_SCItem_AI_Turret_Top_Left', slots: 1 })).toBe('turret');
    expect(remoteTurretRole({ className: 'Turret_PDC_BEHR_A', subType: 'PDCTurret', slots: 1 })).toBe('pointDefense');
    expect(remoteTurretRole({ className: 'AEGS_Idris_Remote_Camera_Turret_Upper', subType: 'GunTurret', slots: 0 })).toBe('camera');
    expect(remoteTurretRole({ className: 'RSI_Polaris_SCItem_Remote_Turret_HangarCam', slots: 0 })).toBe('camera');
  });

  it('never takes a turret for a camera on one sign alone', () => {
    expect(remoteTurretRole({ className: 'X_Remote_Camera_Turret', slots: 1 }), 'it carries something').toBe('turret');
    expect(remoteTurretRole({ className: 'ANVL_Terrapin_Remote_Turret_Scanner', slots: 0 }), 'no camera in its name').toBe('turret');
    expect(remoteTurretRole({ className: 'X_Camo_Turret', slots: 0 })).toBe('turret');
    expect(remoteTurretRole({ className: null, slots: 0 }), 'an empty port').toBe('turret');
  });

  it('names a camera and a turret without a catalog name, and keeps every real name', () => {
    const ai = 'AEGS_Idris_SCItem_AI_Turret_Top_Left';
    expect(remoteTurretNameKey('turret', ai, ai)).toBe('codex.detail.stageRemoteTurret');
    expect(remoteTurretNameKey('camera', 'AEGS_Idris_Remote_Camera_Turret_Upper', 'Remote Turret')).toBe('codex.detail.stageCameraTurret');
    expect(remoteTurretNameKey('pointDefense', 'Turret_PDC_BEHR_A', 'M2C "Swarm"')).toBeNull();
    expect(remoteTurretNameKey('turret', 'MRCK_S07_ANVL_Asgard_16_S03', 'MRCK_S07_ANVL_Asgard_16_S03'), 'a rack is no turret').toBeNull();
    expect(remoteTurretNameKey('turret', null, null)).toBeNull();
  });

  it('puts turrets of one kind and load in one group, whatever side their seats name', () => {
    const turret = { role: 'turret' as const, name: 'Remote Turret', size: 5, grade: 'A', load: 'gimbal:1', subPorts: ['hardpoint_weapon_a'], stats: '' };
    const key = remoteTurretGroupKey(turret);
    expect(remoteTurretGroupKey({ ...turret, subPorts: ['hardpoint_weapon_b'] })).toBe(key);
    for (const other of [{ role: 'camera' as const }, { name: 'M2C' }, { size: 4 }, { grade: 'B' }, { load: 'gimbal:2' }, { subPorts: ['turret_rack'] }, { stats: 'x' }]) {
      expect(remoteTurretGroupKey({ ...turret, ...other })).not.toBe(key);
    }
  });

  it('lists gun turrets first, then point defence, then cameras, each in ship order', () => {
    const rows = [
      { id: 'cam', turretRole: 'camera' as const },
      { id: 'pdc', turretRole: 'pointDefense' as const },
      { id: 'a', turretRole: 'turret' as const },
      { id: 'b' },
    ];
    expect(sortRemoteTurrets(rows).map((r) => r.id)).toEqual(['a', 'b', 'pdc', 'cam']);
  });
});
