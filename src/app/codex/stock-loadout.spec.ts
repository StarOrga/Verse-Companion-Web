import { ItemPort, LoadoutEntry } from './codex.types';
import {
  CarriedEntity,
  carriedByPort,
  carriedSlots,
  isUnarmedMount,
  nestedCarriedClassNames,
  stockLoadoutClassNames,
} from './stock-loadout';

// The shape the uploader emits for a Nomad gun mount: the gimbal bolts to the
// hull, the repeater sits in the gimbal's own sub-port.
const GUN_MOUNT: LoadoutEntry = {
  itemPortName: 'hardpoint_weapon_top_left',
  entityClassName: 'Mount_Gimbal_S3',
  entries: [{ itemPortName: 'hardpoint_class_2', entityClassName: 'KLWE_LaserRepeater_S3' }],
};

const MISSILE_RACK: LoadoutEntry = {
  itemPortName: 'hardpoint_missiles_wing_left',
  entityClassName: 'MRCK_S04_CNOU_Quad_S02_Left',
  entries: [
    { itemPortName: 'missile_01_attach', entityClassName: 'MISL_S02_A' },
    { itemPortName: 'missile_02_attach', entityClassName: 'MISL_S02_B' },
  ],
};

describe('carriedByPort', () => {
  it('maps a mount sub-port to the item the stock loadout puts in it', () => {
    expect([...carriedByPort(GUN_MOUNT)]).toEqual([
      ['hardpoint_class_2', 'KLWE_LaserRepeater_S3'],
    ]);
  });

  it('keeps every station of a rack, in order', () => {
    expect([...carriedByPort(MISSILE_RACK).keys()]).toEqual([
      'missile_01_attach',
      'missile_02_attach',
    ]);
  });

  it('is empty for an extract with no nested fit — "unknown", not "empty"', () => {
    const old: LoadoutEntry = { itemPortName: 'hardpoint_weapon_top_left', entityClassName: 'Mount_Gimbal_S3' };
    expect(carriedByPort(old).size).toBe(0);
    expect(carriedByPort(null).size).toBe(0);
    expect(carriedByPort(undefined).size).toBe(0);
  });

  it('skips sub-entries with no port or no occupant', () => {
    const entry: LoadoutEntry = {
      itemPortName: 'p',
      entityClassName: 'M',
      entries: [
        { itemPortName: null, entityClassName: 'X' },
        { itemPortName: 'empty_slot', entityClassName: null },
        { itemPortName: '  ', entityClassName: 'Y' },
        { itemPortName: 'good', entityClassName: 'Z' },
      ],
    };
    expect([...carriedByPort(entry)]).toEqual([['good', 'Z']]);
  });

  it('does not reach past the direct children', () => {
    const nested: LoadoutEntry = {
      itemPortName: 'hardpoint_turret',
      entityClassName: 'Turret',
      entries: [
        {
          itemPortName: 'turret_weapon',
          entityClassName: 'Mount',
          entries: [{ itemPortName: 'gun_seat', entityClassName: 'Gun' }],
        },
      ],
    };
    expect([...carriedByPort(nested).keys()]).toEqual(['turret_weapon']);
  });
});

describe('stockLoadoutClassNames', () => {
  it('collects sub-items as well as top-level ones', () => {
    expect(stockLoadoutClassNames([GUN_MOUNT])).toEqual([
      'Mount_Gimbal_S3',
      'KLWE_LaserRepeater_S3',
    ]);
  });

  it('dedupes: three identical mounts resolve once', () => {
    expect(stockLoadoutClassNames([GUN_MOUNT, GUN_MOUNT, GUN_MOUNT])).toEqual([
      'Mount_Gimbal_S3',
      'KLWE_LaserRepeater_S3',
    ]);
  });

  it('drops stock-empty ports', () => {
    const entries: LoadoutEntry[] = [
      { itemPortName: 'hardpoint_cockpit_flair', entityClassName: null },
      { itemPortName: 'hardpoint_radar', entityClassName: 'RADR_S01' },
    ];
    expect(stockLoadoutClassNames(entries)).toEqual(['RADR_S01']);
  });

  it('survives a missing or malformed loadout', () => {
    expect(stockLoadoutClassNames(null)).toEqual([]);
    expect(stockLoadoutClassNames(undefined)).toEqual([]);
    expect(stockLoadoutClassNames([])).toEqual([]);
  });

  it('stops on a cyclic payload instead of hanging', () => {
    const cyclic = { itemPortName: 'p', entityClassName: 'A' } as LoadoutEntry;
    cyclic.entries = [cyclic];
    expect(stockLoadoutClassNames([cyclic])).toEqual(['A']);
  });
});

describe('nestedCarriedClassNames', () => {
  // The Cutlass Black's manned turret as the live 4.x extract nests it
  // (feedback #225): turret → two gimbals → one repeater each, plus screens.
  const MANNED_TURRET: LoadoutEntry = {
    itemPortName: 'hardpoint_turret',
    entityClassName: 'DRAK_Cutlass_SCItem_Turret_Black',
    entries: [
      {
        itemPortName: 'hardpoint_weapon_right',
        entityClassName: 'Mount_Gimbal_S3',
        entries: [{ itemPortName: 'hardpoint_class_2', entityClassName: 'KLWE_LaserRepeater_S3' }],
      },
      {
        itemPortName: 'hardpoint_weapon_left',
        entityClassName: 'Mount_Gimbal_S3',
        entries: [{ itemPortName: 'hardpoint_class_2', entityClassName: 'KLWE_LaserRepeater_S3' }],
      },
      { itemPortName: 'Screen_Radar', entityClassName: 'Radar_Display_Screen_Template' },
    ],
  };

  it('returns the guns inside the gimbals of a turret, one per installed gun', () => {
    expect(nestedCarriedClassNames(MANNED_TURRET)).toEqual([
      'KLWE_LaserRepeater_S3',
      'KLWE_LaserRepeater_S3',
    ]);
  });

  it('leaves the direct sub-slots to carriedByPort (no double count)', () => {
    expect([...carriedByPort(MANNED_TURRET).values()]).toEqual([
      'Mount_Gimbal_S3',
      'Mount_Gimbal_S3',
      'Radar_Display_Screen_Template',
    ]);
  });

  it('is empty for a plain gimbal, an empty port and a missing entry', () => {
    expect(nestedCarriedClassNames(GUN_MOUNT)).toEqual([]);
    expect(nestedCarriedClassNames({ itemPortName: 'p', entityClassName: null })).toEqual([]);
    expect(nestedCarriedClassNames(null)).toEqual([]);
  });

  it('stops on a cyclic payload instead of hanging', () => {
    const cyclic = { itemPortName: 'p', entityClassName: 'A' } as LoadoutEntry;
    cyclic.entries = [cyclic];
    expect(nestedCarriedClassNames(cyclic).length).toBeLessThan(20);
  });
});

describe('carriedSlots', () => {
  const port = (portName: string, types: string[], size: number | null = null): ItemPort => ({
    portName,
    minSize: size,
    maxSize: size,
    types,
    flags: [],
  });

  const CATALOG: Record<string, CarriedEntity> = {
    KLWE_LaserRepeater_S3: { kind: 'weapon', size: 3, displayName: 'CF-337 Panther Repeater' },
    MISL_S02_A: { kind: 'weapon', size: 2, displayName: 'Strike Force' },
    MISL_S02_B: { kind: 'weapon', size: 2, displayName: 'Arrester' },
  };
  const resolve = (cn: string): CarriedEntity | undefined => CATALOG[cn];
  const humanize = (p: string | null): string => p ?? '—';

  it('names the gun that sits inside a gun mount', () => {
    const slots = carriedSlots(
      [port('hardpoint_class_2', ['WeaponGun'], 3)],
      new Map([['hardpoint_class_2', 'KLWE_LaserRepeater_S3']]),
      resolve,
      humanize,
    );
    expect(slots.length).toBe(1);
    expect(slots[0].className).toBe('KLWE_LaserRepeater_S3');
    expect(slots[0].name).toBe('CF-337 Panther Repeater');
    expect(slots[0].kind).toBe('weapon');
    expect(slots[0].count).toBe(1);
  });

  it('keeps the sized placeholder when the extract knows no occupant', () => {
    const slots = carriedSlots([port('hardpoint_class_2', ['WeaponGun'], 3)], new Map(), resolve, humanize);
    expect(slots.length).toBe(1);
    expect(slots[0].className).toBeNull();
    expect(slots[0].name).toBeNull();
    expect(slots[0].size).toBe(3);
  });

  it('collapses four identical missiles into one 4x row', () => {
    const ports = [1, 2, 3, 4].map((i) => port(`missile_0${i}_attach`, ['Missile'], 2));
    const carried = new Map(ports.map((p) => [p.portName!, 'MISL_S02_A']));
    const slots = carriedSlots(ports, carried, resolve, humanize);
    expect(slots.length).toBe(1);
    expect(slots[0].count).toBe(4);
  });

  it('keeps every raw member port of a grouped row (R5) so one of several can still be addressed', () => {
    const ports = [1, 2, 3].map((i) => port(`gun_seat_0${i}`, ['WeaponGun'], 3));
    const carried = new Map(ports.map((p) => [p.portName!, 'KLWE_LaserRepeater_S3']));
    const slots = carriedSlots(ports, carried, resolve, humanize);
    expect(slots.length).toBe(1);
    expect(slots[0].rawPorts).toEqual(['gun_seat_01', 'gun_seat_02', 'gun_seat_03']);
    expect(slots[0].rawTypes).toEqual(['WeaponGun']);
  });

  it('records the single raw port of an ungrouped row', () => {
    const slots = carriedSlots(
      [port('hardpoint_class_2', ['WeaponGun'], 3)],
      new Map([['hardpoint_class_2', 'KLWE_LaserRepeater_S3']]),
      resolve,
      humanize,
    );
    expect(slots[0].rawPorts).toEqual(['hardpoint_class_2']);
  });

  it('does NOT collapse a mixed load into one row', () => {
    const ports = [1, 2].map((i) => port(`missile_0${i}_attach`, ['Missile'], 2));
    const carried = new Map([
      ['missile_01_attach', 'MISL_S02_A'],
      ['missile_02_attach', 'MISL_S02_B'],
    ]);
    const slots = carriedSlots(ports, carried, resolve, humanize);
    expect(slots.map((s) => s.className)).toEqual(['MISL_S02_A', 'MISL_S02_B']);
  });

  it('matches the sub-port name case-insensitively', () => {
    const slots = carriedSlots(
      [port('Hardpoint_Class_2', ['WeaponGun'], 3)],
      new Map([['hardpoint_class_2', 'KLWE_LaserRepeater_S3']]),
      resolve,
      humanize,
    );
    expect(slots[0].className).toBe('KLWE_LaserRepeater_S3');
  });

  it('skips an untyped sub-port only while nothing is installed in it', () => {
    const ports = [port('untyped_empty', []), port('untyped_filled', [])];
    const bare = carriedSlots(ports, new Map(), resolve, humanize);
    expect(bare).toEqual([]);
    const filled = carriedSlots(
      ports,
      new Map([['untyped_filled', 'MISL_S02_A']]),
      resolve,
      humanize,
    );
    expect(filled.map((s) => s.className)).toEqual(['MISL_S02_A']);
    expect(filled[0].typeLabel).toBeNull();
  });

  it('still lists an item installed in a sub-port the occupant never declares', () => {
    const slots = carriedSlots(
      [port('declared', ['WeaponGun'], 3)],
      new Map([['undeclared', 'KLWE_LaserRepeater_S3']]),
      resolve,
      humanize,
    );
    expect(slots.map((s) => s.className)).toEqual([null, 'KLWE_LaserRepeater_S3']);
  });

  it('falls back to the class name when the catalog has no display name', () => {
    const slots = carriedSlots(
      [port('p', ['WeaponGun'], 3)],
      new Map([['p', 'UNKNOWN_CLASS']]),
      resolve,
      humanize,
    );
    expect(slots[0].name).toBe('UNKNOWN_CLASS');
    expect(slots[0].kind).toBeNull();
  });

  it('takes the occupant size when the sub-port accepts a range', () => {
    const ranged: ItemPort = { portName: 'p', minSize: 1, maxSize: 3, types: ['Missile'], flags: [] };
    const slots = carriedSlots([ranged], new Map([['p', 'MISL_S02_A']]), resolve, humanize);
    expect(slots[0].size).toBe(2);
  });

  it('drops an empty invisible port, keeps a visible empty one and an invisible one with an item', () => {
    const hidden = { ...port('BatteryPort', ['Battery'], null), flags: ['$Invisible'] };
    const visible = { ...port('hardpoint_class_2', ['WeaponGun'], 3), flags: ['editable'] };
    expect(carriedSlots([hidden], new Map(), resolve, humanize)).toEqual([]);
    expect(carriedSlots([hidden, visible], new Map(), resolve, humanize).map((s) => s.rawPorts[0])).toEqual([
      'hardpoint_class_2',
    ]);
    const filled = carriedSlots([hidden], new Map([['batteryport', 'KLWE_LaserRepeater_S3']]), resolve, humanize);
    expect(filled.length).toBe(1);
    expect(filled[0].className).toBe('KLWE_LaserRepeater_S3');
  });

  it('yields nothing for an item with no ports and no stock fit', () => {
    expect(carriedSlots(undefined, new Map(), resolve, humanize)).toEqual([]);
    expect(carriedSlots([], new Map(), resolve, humanize)).toEqual([]);
  });
});

// Feedback #450 — the shape AEGS_Idris_M's manned turrets have on LIVE 4.10.3:
// two gimbals next to the gunner's two MFDs and the radar screen. The turret
// ITEM's own port definitions are not in the catalog, so its sub-ports arrive
// undeclared; only the occupant's attachType (MFD → `Display`) or, for the
// radar screen the catalog does not know, its names say what it is.
describe('carriedSlots — a manned turret with screens (#450)', () => {
  const TURRET: LoadoutEntry = {
    itemPortName: 'hardpoint_left_turret',
    entityClassName: 'AEGS_Idris_SCItem_Turret_Upper_Front_Left',
    entries: [
      { itemPortName: 'hardpoint_weapon_left', entityClassName: 'Mount_Gimbal_S5', entries: [{ itemPortName: 'hardpoint_class_2', entityClassName: 'KLWE_LaserRepeater_S5' }] },
      { itemPortName: 'hardpoint_weapon_right', entityClassName: 'Mount_Gimbal_S5', entries: [{ itemPortName: 'hardpoint_class_2', entityClassName: 'KLWE_LaserRepeater_S5' }] },
      { itemPortName: 'Screen_Right_Top', entityClassName: 'Vehicle_Screen_MFD' },
      { itemPortName: 'Screen_Left_Top', entityClassName: 'Vehicle_Screen_MFD' },
      { itemPortName: 'Screen_Radar', entityClassName: 'Radar_Display_Screen_Template' },
    ],
  };
  const CATALOG: Record<string, CarriedEntity> = {
    Mount_Gimbal_S5: { kind: 'weapon', size: 5, displayName: 'Gimbal Mount', attachType: 'Turret' },
    Vehicle_Screen_MFD: { kind: 'item', size: 1, displayName: 'Vehicle Screen MFD', attachType: 'Display' },
  };
  const resolve = (cn: string): CarriedEntity | undefined => CATALOG[cn];
  const humanize = (p: string | null): string => p ?? '—';

  it('lists the gimbals and drops the MFDs and the radar screen', () => {
    const slots = carriedSlots(null, carriedByPort(TURRET), resolve, humanize);
    expect(slots.map((s) => s.className)).toEqual(['Mount_Gimbal_S5']);
    expect(slots[0].count).toBe(2);
    expect(slots[0].swappable).toBe(true);
  });

  it('drops a declared Display sub-port too, and keeps the weapon port beside it', () => {
    const ports: ItemPort[] = [
      { portName: 'hardpoint_weapon_left', minSize: 5, maxSize: 5, types: ['Turret'], flags: [] },
      { portName: 'Screen_Right_Top', minSize: 1, maxSize: 1, types: ['Display'], flags: ['uneditable'] },
    ];
    const slots = carriedSlots(ports, carriedByPort(TURRET), resolve, humanize);
    expect(slots.some((s) => s.className === 'Vehicle_Screen_MFD')).toBe(false);
    expect(slots.some((s) => s.className === 'Radar_Display_Screen_Template')).toBe(false);
    expect(slots.filter((s) => s.className === 'Mount_Gimbal_S5').reduce((n, s) => n + s.count, 0)).toBe(2);
  });

  it('keeps a gun on a locked port but marks it not swappable (Idris PDC)', () => {
    const slots = carriedSlots(
      [{ portName: 'hardpoint_class_2', minSize: 1, maxSize: 1, types: ['WeaponGun'], flags: ['uneditable'] }],
      new Map([['hardpoint_class_2', 'BEHR_LaserRepeater_PDC_S1']]),
      () => ({ kind: 'weapon', size: 1, displayName: 'PDC', attachType: 'WeaponGun' }),
      humanize,
    );
    expect(slots.length).toBe(1);
    expect(slots[0].swappable).toBe(false);
  });

  it('reads `$uneditable` as no lock — turret guns a pilot does change carry it', () => {
    const slots = carriedSlots(
      [{ portName: 'turret_left', minSize: 4, maxSize: 4, types: ['WeaponGun', 'Turret'], flags: ['$uneditable'] }],
      new Map([['turret_left', 'Mount_Gimbal_S5']]),
      resolve,
      humanize,
    );
    expect(slots[0].swappable).toBe(true);
  });
});

// Feedback #538: every Idris has two camera turrets (upper, lower). By type they
// are gun turrets with two S3 gun ports each, but neither the ship's nor the
// item's stock fit puts anything in them, and both ports are `$uneditable` —
// the loadout showed "4× S3 — Weapon Gun, pick" as if a gun were missing.
describe('carriedSlots — a turret the game keeps unarmed (#538)', () => {
  const gun = (portName: string, flags: string[], types = ['WeaponGun']): ItemPort =>
    ({ portName, minSize: 3, maxSize: 3, types, flags });
  const CAMERA_PORTS = [gun('turret_left', ['$uneditable']), gun('turret_right', ['$uneditable'])];
  const resolve = (): CarriedEntity => ({ kind: 'weapon', size: 3, displayName: 'Gun', attachType: 'WeaponGun' });
  const humanize = (p: string | null): string => p ?? '—';

  it('offers no gun seat on a camera turret and calls it unarmed', () => {
    const entry: LoadoutEntry = {
      itemPortName: 'hardpoint_camera_turret_upper',
      entityClassName: 'AEGS_Idris_Remote_Camera_Turret_Upper',
    };
    const slots = carriedSlots(CAMERA_PORTS, carriedByPort(entry), resolve, humanize);
    expect(slots).toEqual([]);
    expect(isUnarmedMount(CAMERA_PORTS, slots)).toBe(true);
  });

  it('keeps the guns of a real turret whose ports carry the same flag', () => {
    const slots = carriedSlots(
      CAMERA_PORTS,
      new Map([['turret_left', 'GUN_A'], ['turret_right', 'GUN_A']]),
      resolve,
      humanize,
    );
    expect(slots.map((s) => [s.className, s.count])).toEqual([['GUN_A', 2]]);
    expect(isUnarmedMount(CAMERA_PORTS, slots)).toBe(false);
  });

  it('drops the locked empty gun seat of the A2 bomb turret but keeps its racks', () => {
    const ports = [
      gun('hardpoint_primary_weapon', ['uneditable']),
      gun('hardpoint_missile_rack1', ['$uneditable'], ['MissileLauncher']),
    ];
    const slots = carriedSlots(ports, new Map(), resolve, humanize);
    expect(slots.map((s) => s.rawPorts)).toEqual([['hardpoint_missile_rack1']]);
    expect(isUnarmedMount(ports, slots)).toBe(false);
  });

  it('keeps an empty gun seat a pilot can fill', () => {
    const ports = [gun('hardpoint_class_2', [])];
    const slots = carriedSlots(ports, new Map(), resolve, humanize);
    expect(slots.length).toBe(1);
    expect(isUnarmedMount(ports, slots)).toBe(false);
  });
});

// Feedback #541: the Idris-M nose railgun sits straight on the hull, so its own
// sub-ports became the row "4× S1 — Weapon Attachment", read as four S1 guns.
describe('carriedSlots — the innards of a gun are no slots (#541)', () => {
  const part = (portName: string, size = 1, flags = ['uneditable']): ItemPort =>
    ({ portName, minSize: size, maxSize: size, types: ['WeaponAttachment'], flags });
  const resolve = (): CarriedEntity => ({ kind: 'weapon', size: 1, displayName: 'Gun', attachType: 'WeaponGun' });
  const humanize = (p: string | null): string => p ?? '—';

  it('lists nothing below a railgun with barrel, mechanism, power and ventilation ports', () => {
    const ports = [part('BAR1'), part('MEC'), part('POW'), part('VEN')];
    expect(carriedSlots(ports, new Map(), resolve, humanize)).toEqual([]);
    expect(isUnarmedMount(ports, [])).toBe(false);
  });

  it('holds for a magazine port, other sizes and a port without the lock flag (Ion S7 cannon)', () => {
    const ports = [part('magazine_attach', 7), part('MEC', 7), part('POW', 7), part('VEN', 7, [])];
    expect(carriedSlots(ports, new Map(), resolve, humanize)).toEqual([]);
  });

  it('keeps four real S1 guns on a big weapon', () => {
    const seats = ['gun_1', 'gun_2', 'gun_3', 'gun_4'];
    const ports: ItemPort[] = [
      ...seats.map((portName) => ({ portName, minSize: 1, maxSize: 1, types: ['WeaponGun'], flags: [] })),
      part('BAR1'),
    ];
    const filled = carriedSlots(ports, new Map(seats.map((s) => [s, 'GUN_S1'])), resolve, humanize);
    expect(filled.map((s) => [s.className, s.size, s.count])).toEqual([['GUN_S1', 1, 4]]);
    const empty = carriedSlots(ports, new Map(), resolve, humanize);
    expect(empty.map((s) => [s.rawTypes, s.count])).toEqual([[['WeaponGun'], 4]]);
  });
});
