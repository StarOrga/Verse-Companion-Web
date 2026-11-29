import { isFixtureSubSlot, isLockedPortFlags } from './loadout-swappable';

describe('isFixtureSubSlot (#450)', () => {
  it('reads the occupant attachType first: a Display is furniture, a gimbal is not', () => {
    expect(isFixtureSubSlot({ portName: 'Screen_Right_Top', className: 'Vehicle_Screen_MFD', attachType: 'Display' })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'hardpoint_weapon_left', className: 'Mount_Gimbal_S5', attachType: 'Turret' })).toBe(false);
    expect(isFixtureSubSlot({ portName: 'hardpoint_seat', attachType: 'Seat' })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'hardpoint_lights', className: 'RSI_Polaris_Turret_Lighting_OC', attachType: 'Room' })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'hardpoint_ring', className: 'GAMA_Railen_Turret_Ring', attachType: 'AttachedPart' })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'hardpoint_tractor', className: 'GRIN_TractorBeam_S1', attachType: 'TractorBeam' })).toBe(false);
  });

  it('treats a port that only accepts furniture types as furniture', () => {
    expect(isFixtureSubSlot({ portName: 'p1', portTypes: ['Display'] })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'p1', portTypes: ['Seat', 'SeatAccess'] })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'p1', portTypes: ['Display', 'WeaponGun'] })).toBe(false);
  });

  it('falls back on the names only when the data says nothing', () => {
    expect(isFixtureSubSlot({ portName: 'Screen_Radar', className: 'Radar_Display_Screen_Template' })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'x', className: 'Vehicle_Screen_MFD' })).toBe(true);
    expect(isFixtureSubSlot({ portName: 'hardpoint_class_2', className: 'KLWE_LaserRepeater_S5' })).toBe(false);
    // A real type on the port beats a furniture word in its name.
    expect(isFixtureSubSlot({ portName: 'screen_gun', portTypes: ['WeaponGun'] })).toBe(false);
    expect(isFixtureSubSlot({ portName: 'radar_screen_mount', attachType: 'Radar' })).toBe(false);
  });

  it('never calls a radar, a missile or a gun port furniture', () => {
    expect(isFixtureSubSlot({ portName: 'hardpoint_radar', attachType: 'Radar' })).toBe(false);
    expect(isFixtureSubSlot({ portName: 'missile_01_attach', portTypes: ['Missile'] })).toBe(false);
    expect(isFixtureSubSlot({})).toBe(false);
  });
});

describe('isLockedPortFlags (#450)', () => {
  it('locks on the bare uneditable token only', () => {
    expect(isLockedPortFlags(['uneditable'])).toBe(true);
    expect(isLockedPortFlags([' Uneditable '])).toBe(true);
    expect(isLockedPortFlags(['$uneditable'])).toBe(false);
    expect(isLockedPortFlags(['editable', '$editable'])).toBe(false);
    expect(isLockedPortFlags(null)).toBe(false);
    expect(isLockedPortFlags([])).toBe(false);
  });
});
