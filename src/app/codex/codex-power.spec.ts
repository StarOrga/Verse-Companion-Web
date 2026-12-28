import { computeKpiSheet } from './codex-loadout-stats';
import {
  classifyPowerGroup,
  clickPowerPip,
  computePowerSheet,
  coolerUnitCount,
  coolingMargin,
  migrateLegacyCoolerDraft,
  occupantDraw,
  parseCoolerUnit,
  parsePowerGroups,
  parsePowerLevels,
  withPowerSignature,
  POWER_GROUP_ORDER,
  resetPowerState,
  stealthPowerState,
  togglePowerGroup,
  type PowerColumnKey,
} from './codex-power';
import type { SummaryOccupant } from './ship-summary-panels';
import type { ShipModuleSection } from './ship-module-sections';

// ── fixtures ────────────────────────────────────────────────────────────────
// A Nomad-shaped loadout built from the probe's real key shapes: reactor 14
// generated segments, cooler 34 coolant/s, shield 3 segments @ minFraction 0.5,
// weapons drawing STANDARD units (1.0 each, no whole segment on their own).

type Res = Record<string, number>;

interface OccOptions {
  section: ShipModuleSection;
  entityKind?: string;
  componentKind?: string;
  className?: string;
  attachType?: string;
  count?: number;
  resource?: Res;
  extraStats?: Record<string, Record<string, unknown>>;
}

function occ(o: OccOptions): SummaryOccupant {
  const stats: Record<string, Record<string, unknown>> = { ...(o.extraStats ?? {}) };
  if (o.resource) {
    stats['ItemResourceComponentParams'] = Object.fromEntries(
      Object.entries(o.resource).map(([k, v]) => [`online.${k}`, v]),
    );
  }
  return {
    section: o.section,
    kind: o.entityKind ?? 'component',
    count: o.count ?? 1,
    payload: {
      entityKind: o.entityKind ?? 'component',
      kind: o.componentKind,
      className: o.className ?? 'TEST_ITEM',
      attachType: o.attachType ?? null,
      size: 1,
      stats,
    },
  };
}

const reactor = occ({
  section: 'powerPlants',
  componentKind: 'PowerPlant',
  className: 'POWR_LPLT_S01_IonBurst',
  resource: { 'power.generateSegments': 14 },
});

const weapon = (n: number, em: number, ir: number) =>
  occ({
    section: 'weapons',
    entityKind: 'weapon',
    className: `KLWE_LaserRepeater_S3_${n}`,
    resource: { 'power.consumeUnits': 1.0, 'coolant.consume': 3, 'em.nominal': em, 'ir.nominal': ir },
  });

const shields = occ({
  section: 'shields',
  componentKind: 'Shield',
  className: 'SHLD_SECO_S01_WEB',
  resource: {
    'power.consumeSegments': 3,
    'power.minFraction': 0.5,
    'shield.generate': 410,
    'coolant.consume': 6,
    'em.nominal': 1500,
  },
});

const coolers = occ({
  section: 'coolers',
  componentKind: 'Cooler',
  className: 'COOL_JUST_S01_UltraFlow',
  resource: {
    'power.consumeSegments': 3,
    'power.minFraction': 0.6667,
    'coolant.generate': 34,
    'coolant.consume': 2,
    'em.nominal': 1490,
    'ir.nominal': 7130,
  },
});

const thrusters = occ({
  section: 'structure',
  componentKind: 'Thruster',
  className: 'MAIN_THRUSTER',
  resource: { 'power.consumeSegments': 1, 'coolant.consume': 4 },
});

const radar = occ({
  section: 'radar',
  className: 'RADAR_S01',
  // NB: the concept's own group table (C §4 B-C1) lists 3+3+1+3+4+1 and calls
  // it 14 — that adds up to 15. We keep the printed budget (14 / 14 -> 11 / 14)
  // and give the radar 3 segments, since the budget is the number the concept
  // asserts twice and the per-column split only once.
  resource: { 'power.consumeSegments': 3, 'coolant.consume': 8 },
});

const life = occ({
  section: 'lifeSupport',
  className: 'LIFE_S01',
  resource: { 'power.consumeSegments': 1, 'coolant.consume': 2 },
});

const nomad: SummaryOccupant[] = [
  reactor,
  weapon(1, 278, 277),
  weapon(2, 278, 277),
  weapon(3, 278, 276),
  shields,
  coolers,
  thrusters,
  radar,
  life,
];

const shipStats = { SSCSignatureSystemParams: { 'crossSection.x': 9712, 'crossSection.y': 4100, 'crossSection.z': 2300 } };

describe('classifyPowerGroup', () => {
  it('maps weapons, component kinds, sections and port names', () => {
    expect(classifyPowerGroup(weapon(1, 0, 0))).toBe('weapons');
    expect(classifyPowerGroup(shields)).toBe('shields');
    expect(classifyPowerGroup(coolers)).toBe('coolers');
    expect(classifyPowerGroup(thrusters)).toBe('thrusters');
    expect(classifyPowerGroup(radar)).toBe('radar');
    expect(classifyPowerGroup(life)).toBe('life');
  });

  it('gives the reactor NO group — it funds the budget, it does not spend it', () => {
    expect(classifyPowerGroup(reactor)).toBeNull();
  });

  it('routes a tractor beam out of the weapons group', () => {
    const tractor = occ({ section: 'weapons', entityKind: 'weapon', className: 'TRACTOR_BEAM_S1' });
    expect(classifyPowerGroup(tractor)).toBe('tractor');
  });

  it('charges the flight controller to the thrusters group (#227)', () => {
    // LIVE 4.9: thrusters draw no power themselves; the ship's FlightController
    // item does, and its port is airframe furniture (section `structure`).
    const fc = occ({
      section: 'structure',
      entityKind: 'item',
      className: 'Controller_Flight_ARGO_RAFT',
      attachType: 'FlightController',
      resource: { 'power.consumeSegments': 6 },
    });
    expect(classifyPowerGroup(fc)).toBe('thrusters');
    expect(occupantDraw(fc).consumeSegments).toBe(6);
  });

  it('routes a radar COMPONENT (#842) by its kind, whatever its port is called', () => {
    const radar = occ({ section: 'structure', className: 'RADR_BLTR_S01_Hunter', componentKind: 'Radar' });
    expect(classifyPowerGroup(radar)).toBe('radar');
  });

  it('routes a powered radar / life-support ITEM by its attach type (#227)', () => {
    const radar = occ({ section: 'structure', entityKind: 'item', className: 'RADR_NAVE_S01_SNSR6', attachType: 'Radar' });
    const life = occ({ section: 'structure', entityKind: 'item', className: 'LFSP_TYDT_S02_ComfortAirPlus', attachType: 'LifeSupportGenerator' });
    expect(classifyPowerGroup(radar)).toBe('radar');
    expect(classifyPowerGroup(life)).toBe('life');
  });
});

describe('occupantDraw', () => {
  it('scales every figure by the hardpoint count', () => {
    const d = occupantDraw({ ...weapon(1, 100, 50), count: 3 });
    expect(d.consumeUnits).toBe(3);
    expect(d.emNominal).toBe(300);
    expect(d.irNominal).toBe(150);
  });

  it('flags an item without any resource group as missing, not as zero-draw', () => {
    expect(occupantDraw(occ({ section: 'radar' })).missing).toBe(true);
    expect(occupantDraw(coolers).missing).toBe(false);
  });
});

describe('computePowerSheet — the Nomad baseline', () => {
  const sheet = computePowerSheet({ occupants: nomad, shipStats });

  it('reads the reactor budget from generated segments', () => {
    expect(sheet.budgetTotal).toBe(14);
    expect(sheet.available).toBe(true);
    expect(sheet.gapKeys).toEqual([]);
  });

  it('allocates 14 of 14 segments across the six live groups', () => {
    expect(sheet.budgetUsed).toBe(14);
    const byGroup = Object.fromEntries(sheet.groups.map((g) => [g.group, g.allocated]));
    expect(byGroup['weapons']).toBe(3); // 3 × 1.0 standard units, ceil'd once
    expect(byGroup['shields']).toBe(3);
    expect(byGroup['thrusters']).toBe(1);
    expect(byGroup['coolers']).toBe(3);
    expect(byGroup['radar']).toBe(3);
    expect(byGroup['life']).toBe(1);
  });

  it('keeps the dock column order', () => {
    expect(sheet.groups.map((g) => g.group)).toEqual([...POWER_GROUP_ORDER]);
    // one cooler installed: its column is the unit, not the group
    expect(sheet.groups.map((g) => g.key)).toEqual([...POWER_GROUP_ORDER.slice(0, 7), 'cooler1']);
  });

  it('renders the eight groups in the order the admin fixed (590230e3), absent ones included', () => {
    // Waffen, Antriebe, Schilde, Quantum, Tractor, Radar, Lebenserhaltung, Kühlung
    expect(sheet.groups.map((g) => g.group)).toEqual([
      'weapons',
      'thrusters',
      'shields',
      'quantum',
      'tractor',
      'radar',
      'life',
      'coolers',
    ]);
    // the Nomad has no quantum drive and no tractor beam — the columns stay
    expect(sheet.groups.find((g) => g.group === 'tractor')!.state).toBe('absent');
    expect(sheet.groups.length).toBe(8);
  });

  it('prints the exact demand the stat sheet prints, and ceils it once for the pips', () => {
    // three 1.0-unit repeaters = 3 / (4/3) = 2.25 segments → 3 pips
    const weapons = sheet.groups.find((g) => g.group === 'weapons')!;
    expect(weapons.demand).toBe(2.25);
    expect(weapons.capacity).toBe(3);
    const shield = sheet.groups.find((g) => g.group === 'shields')!;
    expect(shield.demand).toBe(3);
  });

  it('marks the shield minimum as two gold pips (3 × 0.5, rounded up)', () => {
    const shield = sheet.groups.find((g) => g.group === 'shields')!;
    expect(shield.minimum).toBe(2);
    expect(shield.pips.map((p) => p.kind)).toEqual(['min', 'min', 'on']);
    expect(shield.pips[2].numeral).toBe(3);
  });

  it('gives the quantum drive no channel in SCM', () => {
    const q = sheet.groups.find((g) => g.group === 'quantum')!;
    expect(q.allocated).toBe(0);
    expect(q.state).toBe('absent');
  });

  it('reports coolant 31 / 34 and the cross-section from the hull', () => {
    expect(sheet.coolant).toEqual({ used: 31, total: 34, percent: 91 });
    expect(sheet.facts.find((f) => f.key === 'crossSection')!.value).toBe(9712);
  });

  it('is ready for combat when the reactor covers every minimum', () => {
    expect(sheet.ready).toBe(true);
    expect(sheet.readinessKey).toBe('codex.energy.readiness.ok');
  });
});

describe('computePowerSheet — cutting the weapons group', () => {
  const before = computePowerSheet({ occupants: nomad, shipStats });
  const after = computePowerSheet({
    occupants: nomad,
    shipStats,
    cutGroups: ['weapons'],
    previous: before,
  });

  it('drops the budget from 14 to 11 occupied segments', () => {
    expect(after.budgetUsed).toBe(11);
    expect(after.budgetTotal).toBe(14);
  });

  it('empties the weapon pip stack and marks the group off', () => {
    const g = after.groups.find((x) => x.group === 'weapons')!;
    expect(g.state).toBe('off');
    expect(g.stateLabelKey).toBe('codex.energy.state.off');
    expect(g.pips.every((p) => p.kind === 'empty')).toBe(true);
    expect(g.pips.length).toBe(3);
  });

  it('drops the cooling load from 31 to 22 with the denominator fixed', () => {
    expect(after.coolant.used).toBe(22);
    expect(after.coolant.total).toBe(34);
  });

  it('drops EM by 834 and IR by the guns plus the cooler share of the lower load (#1316)', () => {
    const em = after.facts.find((f) => f.key === 'em')!;
    const ir = after.facts.find((f) => f.key === 'ir')!;
    expect(em.delta).toBe(-834);
    // guns 830 + cooler 7130 × (31 − 22) / 34 = 1887
    expect(ir.delta).toBe(-2717);
    expect(em.lowerIsBetter).toBe(true);
  });

  it('never moves the cross-section', () => {
    const cs = after.facts.find((f) => f.key === 'crossSection')!;
    expect(cs.value).toBe(9712);
    expect(cs.delta).toBeNull();
  });

  it('reports the weapons cut so the KPI strip can zero the DPS', () => {
    expect(after.weaponsCut).toBe(true);
    expect(before.weaponsCut).toBe(false);
  });
});

describe('computePowerSheet — modes, presets and gaps', () => {
  it('NAV powers the quantum channel and drops the shields', () => {
    const withDrive = [
      ...nomad,
      occ({
        section: 'quantum',
        componentKind: 'QuantumDrive',
        className: 'QDRV_S01',
        resource: { 'power.consumeSegments': 2 },
      }),
    ];
    const nav = computePowerSheet({ occupants: withDrive, mode: 'nav' });
    expect(nav.groups.find((g) => g.group === 'quantum')!.allocated).toBe(2);
    const shield = nav.groups.find((g) => g.group === 'shields')!;
    expect(shield.allocated).toBe(0);
    expect(shield.state).toBe('noChannel');
    expect(shield.stateLabelKey).toBe('codex.energy.state.noChannel');
  });

  it('the stealth preset runs every group at its gold minimum', () => {
    const stealth = computePowerSheet({ occupants: nomad, preset: 'stealth' });
    const shield = stealth.groups.find((g) => g.group === 'shields')!;
    expect(shield.allocated).toBe(shield.minimum);
    expect(stealth.budgetUsed).toBeLessThan(14);
  });

  it('reports gaps instead of zeros when the build carries no resource data', () => {
    const bare = computePowerSheet({
      occupants: [occ({ section: 'weapons', entityKind: 'weapon' })],
    });
    expect(bare.available).toBe(false);
    expect(bare.budgetTotal).toBeNull();
    expect(bare.gapKeys).toContain('codex.energy.gap.reExtractPending');
    expect(bare.coolant.percent).toBeNull();
    expect(bare.facts.find((f) => f.key === 'em')!.value).toBeNull();
  });
});

describe('dock state helpers', () => {
  it('toggles a group in and out of the cut set', () => {
    let cut: ReadonlySet<PowerColumnKey> = new Set();
    cut = togglePowerGroup(cut, 'weapons');
    expect(cut.has('weapons')).toBe(true);
    cut = togglePowerGroup(cut, 'weapons');
    expect(cut.has('weapons')).toBe(false);
  });

  it('resets to auto / SCM / nothing cut / no pins', () => {
    const s = resetPowerState();
    expect(s.mode).toBe('scm');
    expect(s.preset).toBe('auto');
    expect(s.cutGroups.size).toBe(0);
    expect(s.levels).toEqual({});
  });

  it('drops unknown group keys when parsing', () => {
    expect([...parsePowerGroups(['weapons', 'nope', 'radar'])]).toEqual(['weapons', 'radar']);
  });

  it('accepts cooler unit keys and the legacy group key when parsing (F1d)', () => {
    expect([...parsePowerGroups(['cooler1', 'cooler2', 'coolers', 'cooler0', 'cooler', 'coolerx'])]).toEqual([
      'cooler1',
      'cooler2',
      'coolers',
    ]);
    expect(parsePowerLevels({ cooler2: 3, coolers: '4', cooler0: 1, nope: 2 })).toEqual({ cooler2: 3, coolers: 4 });
    expect(parseCoolerUnit('cooler12')).toBe(12);
    expect(parseCoolerUnit('coolers')).toBeNull();
    expect(parseCoolerUnit('cooler01')).toBeNull();
  });
});

describe('clickPowerPip (590230e3)', () => {
  const none: ReadonlySet<PowerColumnKey> = new Set();
  const shields = { key: 'shields' as const, allocated: 3, capacity: 3, cut: false };

  it('clicking pip N pins the group at exactly N', () => {
    const r = clickPowerPip(none, {}, shields, 2);
    expect(r.levels).toEqual({ shields: 2 });
    expect(r.cutGroups.has('shields')).toBe(false);
  });

  it('clicking the topmost pip of a group at full capacity switches it off', () => {
    const r = clickPowerPip(none, { shields: 3 }, shields, 3);
    expect(r.cutGroups.has('shields')).toBe(true);
    expect(r.levels).toEqual({});
  });

  it('the top pip does NOT switch off a group that is below capacity — it raises it', () => {
    const r = clickPowerPip(none, {}, { ...shields, allocated: 1 }, 3);
    expect(r.cutGroups.has('shields')).toBe(false);
    expect(r.levels).toEqual({ shields: 3 });
  });

  it('any pip on a cut group switches it back on at that level', () => {
    const r = clickPowerPip(new Set<PowerColumnKey>(['shields']), {}, { ...shields, allocated: 0, cut: true }, 3);
    expect(r.cutGroups.has('shields')).toBe(false);
    expect(r.levels).toEqual({ shields: 3 });
  });

  it('clamps the level to the stack and keeps other pins', () => {
    const r = clickPowerPip(none, { cooler1: 2 }, { ...shields, allocated: 1 }, 9);
    expect(r.levels).toEqual({ cooler1: 2, shields: 3 });
  });

  it('a cooler unit pins and cuts under its own key, the sibling unit is untouched', () => {
    const unit2 = { key: 'cooler2' as const, allocated: 3, capacity: 3, cut: false };
    const pinned = clickPowerPip(none, { cooler1: 1 }, unit2, 2);
    expect(pinned.levels).toEqual({ cooler1: 1, cooler2: 2 });
    const cut = clickPowerPip(none, {}, unit2, 3);
    expect([...cut.cutGroups]).toEqual(['cooler2']);
  });
});

describe('cooler units (590230e3, F1d)', () => {
  const twoCoolers = nomad.map((o) => (o === coolers ? { ...o, count: 2 } : o));
  const noCoolers = nomad.filter((o) => o !== coolers);
  const cooler2 = occ({
    section: 'coolers',
    componentKind: 'Cooler',
    className: 'COOL_JUST_S01_UltraFlow_B',
    resource: { 'power.consumeSegments': 2, 'power.minFraction': 0.5, 'coolant.generate': 20, 'ir.nominal': 500 },
  });
  const col = (s: ReturnType<typeof computePowerSheet>, key: string) => s.groups.find((g) => g.key === key)!;

  // The 4.10 extract: coolers state what they generate, consumers state an
  // explicit 0 coolant draw. The load is derived like StarCitizenWiki does
  // (#1316): coolant users' segments plus every segment the reactor delivers.
  it('derives the cooling load from allocated power segments when no consumer states a draw', () => {
    const generateOnly = computePowerSheet({ occupants: [cooler2] });
    expect(generateOnly.coolant.total).toBe(20);
    expect(generateOnly.coolant.used).toBe(0);
    expect(generateOnly.coolant.percent).toBe(0);
    // a radar on 4 segments next to the 20-unit cooler: radar 4 + reactor
    // load (radar 4 + cooler 2) = 10 / 20 = 50 %
    const radar = occ({ section: 'radar', componentKind: 'Radar', resource: { 'power.consumeSegments': 4 } });
    const s = computePowerSheet({ occupants: [reactor, cooler2, radar] });
    expect(s.coolant.used).toBe(10);
    expect(s.coolant.percent).toBe(50);
    expect(s.facts.find((f) => f.key === 'coolant')!.value).toBe(50);
  });

  it('overheats, instead of reading ready, once every cooler is off', () => {
    const s = computePowerSheet({ occupants: twoCoolers, cutGroups: ['cooler1', 'cooler2'] });
    expect(s.coolant.stalled).toBe(true);
    expect(s.coolant.used).toBeGreaterThan(0);
    expect(s.coolant.total).toBe(0);
    expect(s.coolant.percent).toBeNull();
    expect(s.ready).toBe(false);
    // no running cooler → the model has no heat signature, and says why
    const ir = s.facts.find((f) => f.key === 'ir')!;
    expect(ir.value).toBeNull();
    expect(ir.gapKey).toBe('codex.energy.gap.coolersOff');
    // a ship without cooler data keeps the plain gap
    expect(computePowerSheet({ occupants: noCoolers }).coolant.stalled).toBeUndefined();
  });

  it('renders one column per installed cooler, in hardpoint order, after the seven groups', () => {
    const s = computePowerSheet({ occupants: twoCoolers });
    const cols = s.groups.filter((g) => g.group === 'coolers');
    expect(cols.map((g) => g.key)).toEqual(['cooler1', 'cooler2']);
    expect(cols.map((g) => g.unit)).toEqual([1, 2]);
    expect(s.groups.map((g) => g.key).slice(0, 7)).toEqual([...POWER_GROUP_ORDER.slice(0, 7)]);
    expect(s.groups.length).toBe(9);
    expect(coolerUnitCount(twoCoolers)).toBe(2);
    expect(coolerUnitCount(noCoolers)).toBe(0);
  });

  it('does NOT sum the units: each carries its own demand, capacity, minimum and pips', () => {
    const s = computePowerSheet({ occupants: twoCoolers });
    for (const key of ['cooler1', 'cooler2']) {
      const c = col(s, key);
      expect(c.demand).toBe(3);
      expect(c.capacity).toBe(3);
      expect(c.minimum).toBe(2); // 3 x 0.6667 -> 2 (R6), per unit
      expect(c.items).toBe(1);
      expect(c.pips.length).toBe(3);
    }
  });

  it('splits a mixed pair into two columns with their own figures', () => {
    const s = computePowerSheet({ occupants: [...nomad, cooler2] });
    const [a, b] = s.groups.filter((g) => g.group === 'coolers');
    expect(a.capacity).toBe(3);
    expect(b.capacity).toBe(2);
    expect(b.minimum).toBe(1);
  });

  it('labels the units by their hardpoint index and keeps the group tooltip', () => {
    const s = computePowerSheet({ occupants: twoCoolers });
    const c = col(s, 'cooler2');
    expect(c.labelKey).toBe('codex.energy.group.coolerUnit');
    expect(c.labelParams).toEqual({ n: 2 });
    expect(c.tooltipTitleKey).toBe('codex.energy.group.coolerUnit');
    expect(c.tooltipBodyKey).toBe('codex.energy.tooltip.coolers');
    expect(col(s, 'weapons').labelParams).toBeUndefined();
  });

  it('pins, cuts and the powered set work per unit', () => {
    const auto = computePowerSheet({ occupants: twoCoolers });
    const pinned = computePowerSheet({ occupants: twoCoolers, levels: { cooler2: 1 } });
    expect(col(pinned, 'cooler2').allocated).toBe(1);
    expect(col(pinned, 'cooler2').pinned).toBe(true);
    expect(col(pinned, 'cooler2').belowMinimum).toBe(true);
    expect(col(pinned, 'cooler1').pinned).toBe(false);
    expect(col(pinned, 'cooler1').allocated).toBe(col(auto, 'cooler1').allocated);

    const cut = computePowerSheet({ occupants: twoCoolers, cutGroups: ['cooler1'], previous: auto });
    expect(col(cut, 'cooler1').state).toBe('off');
    expect(col(cut, 'cooler2').state).toBe('active');
    // only the cut unit's signature leaves the IR sum — at the share of its
    // segments the auto allocation gave it (#967), at most one UltraFlow = 7130
    const irDelta = cut.facts.find((f) => f.key === 'ir')!.delta!;
    expect(irDelta).toBeLessThan(0);
    expect(irDelta).toBeGreaterThanOrEqual(-7130);
    // F4 (#352): each unit puts out the share of its coolant its segments
    // fund — the auto deal leaves both UltraFlows at 2 of 3 segments
    expect(col(auto, 'cooler1').allocated).toBe(2);
    expect(col(auto, 'cooler2').allocated).toBe(2);
    expect(auto.coolant.total).toBeCloseTo((68 * 2) / 3, 1);
    // a cut unit cools nothing
    expect(cut.coolant.total).toBeCloseTo((34 * 2) / 3, 1);
  });

  it('a ship without coolers keeps ONE empty cooling column so the row never shifts', () => {
    const s = computePowerSheet({ occupants: noCoolers });
    const cols = s.groups.filter((g) => g.group === 'coolers');
    expect(cols.length).toBe(1);
    expect(cols[0].key).toBe('coolers');
    expect(cols[0].unit).toBeNull();
    expect(cols[0].state).toBe('absent');
    expect(cols[0].labelKey).toBe('codex.energy.group.coolers');
    expect(s.groups.length).toBe(8);
  });

  it('a legacy single `coolers` cut/pin is mapped onto every unit on load', () => {
    const cut = migrateLegacyCoolerDraft(new Set<PowerColumnKey>(['coolers', 'weapons']), {}, 2);
    expect([...cut.cutGroups].sort()).toEqual(['cooler1', 'cooler2', 'weapons']);
    // a pin of 5 on the summed group -> ceil(5 / 2) = 3 per unit, the total stays
    const pin = migrateLegacyCoolerDraft(new Set<PowerColumnKey>(), { coolers: 5, shields: 2 }, 2);
    expect(pin.levels).toEqual({ cooler1: 3, cooler2: 3, shields: 2 });
    // a unit that already has its own pin keeps it
    const mixed = migrateLegacyCoolerDraft(new Set<PowerColumnKey>(), { coolers: 4, cooler1: 1 }, 2);
    expect(mixed.levels).toEqual({ cooler1: 1, cooler2: 2 });
    // nothing to map onto: no coolers, or no legacy entry
    const none = migrateLegacyCoolerDraft(new Set<PowerColumnKey>(['coolers']), { coolers: 4 }, 0);
    expect([...none.cutGroups]).toEqual(['coolers']);
    const untouched = migrateLegacyCoolerDraft(new Set<PowerColumnKey>(['weapons']), { cooler1: 1 }, 2);
    expect(untouched.levels).toEqual({ cooler1: 1 });
    // and the migrated draft actually drives the sheet per unit
    const s = computePowerSheet({ occupants: twoCoolers, cutGroups: cut.cutGroups, levels: pin.levels });
    expect(s.groups.filter((g) => g.group === 'coolers').every((g) => g.state === 'off')).toBe(true);
  });
});

describe('withPowerSignature — the ranking sheet takes the signature of the strip', () => {
  const baseSheet = computeKpiSheet(nomad, null);
  it('fills ir and emLoad from the same power model the strip prints, never anything else', () => {
    const fact = (key: string) => computePowerSheet({ occupants: nomad, shipStats }).facts.find((f) => f.key === key)?.value ?? null;
    const out = withPowerSignature({ ...baseSheet, ir: null, emLoad: null, emIdle: null }, nomad, shipStats, null);
    expect(out.ir).toBe(fact('ir'));
    expect(out.emLoad).toBe(fact('em'));
    // #967: idle / max / quantum now come from the EM model
    expect(out.emIdle).toBeGreaterThan(0);
    expect(out.emMax!).toBeGreaterThanOrEqual(out.emIdle!);
    expect(out.emQuantum).not.toBeNull();
  });
  it('leaves a value the sheet already has and a ship without emitters at null', () => {
    expect(withPowerSignature({ ...baseSheet, ir: 5, emLoad: 6 }, nomad, shipStats, null).ir).toBe(5);
    const none = withPowerSignature({ ...baseSheet, ir: null, emLoad: null }, [], null, null);
    expect(none.ir).toBeNull();
    expect(none.emLoad).toBeNull();
  });
});

describe('cooling usage like in game (#352)', () => {
  it('reads 100 % as exactly the cooling the switched-on coolers deliver', () => {
    const s = computePowerSheet({ occupants: nomad });
    // all columns funded in full: Σ consume 31 / Σ generate 34
    expect(s.coolant).toEqual({ used: 31, total: 34, percent: 91 });
    expect(coolingMargin(s.coolant.percent)).toEqual({ over: false, pct: 9 });
  });

  it('scales cooler output and consumer draw with the segments they get', () => {
    // cooler pinned to its minimum 2 of 3 → 34 × 2/3 (no ranges: linear);
    // radar at 1 of 3 → 8 / 3 draw
    const s = computePowerSheet({ occupants: nomad, levels: { cooler1: 2, radar: 1 } });
    expect(s.coolant.total).toBeCloseTo((34 * 2) / 3, 1);
    expect(s.coolant.used).toBeCloseTo(9 + 6 + (2 * 2) / 3 + 4 + 8 / 3 + 2, 1);
    expect(s.coolant.percent).toBeGreaterThan(100);
  });

  it('a cooler below its minimum is off and cools nothing (#1316)', () => {
    const s = computePowerSheet({ occupants: nomad, levels: { cooler1: 1 } });
    expect(s.coolant.total).toBe(0);
    expect(s.coolant.stalled).toBe(true);
    expect(s.ready).toBe(false);
    expect(s.coolant.percent).toBeNull();
  });

  it('turns usage into headroom or shortfall', () => {
    expect(coolingMargin(30)).toEqual({ over: false, pct: 70 });
    expect(coolingMargin(130)).toEqual({ over: true, pct: 30 });
    expect(coolingMargin(100)).toEqual({ over: false, pct: 0 });
    expect(coolingMargin(null)).toBeNull();
  });
});

describe('stealthPowerState (#352)', () => {
  const col = (s: ReturnType<typeof computePowerSheet>, key: PowerColumnKey) => s.groups.find((g) => g.key === key)!;
  const apply = (occupants: SummaryOccupant[]) => {
    const st = stealthPowerState({ occupants });
    return { st, sheet: computePowerSheet({ occupants, preset: 'stealth', cutGroups: st.cutGroups, levels: st.levels }) };
  };

  it('cuts weapons, shields, quantum, tractor, radar and life support', () => {
    const { st, sheet } = apply(nomad);
    for (const g of ['weapons', 'shields', 'quantum', 'tractor', 'radar', 'life'] as const) {
      expect(st.cutGroups.has(g)).toBe(true);
    }
    expect(col(sheet, 'weapons').state).toBe('off');
    expect(col(sheet, 'shields').allocated).toBe(0);
    expect(sheet.weaponsCut).toBe(true);
  });

  it('keeps the drive usable at one segment when the data gives it no minimum', () => {
    const { sheet } = apply(nomad);
    expect(col(sheet, 'thrusters').allocated).toBe(1);
    expect(col(sheet, 'thrusters').state).toBe('active');
  });

  it('runs the cooler at its minimum when that already cools below 100 %', () => {
    const { sheet } = apply(nomad);
    expect(col(sheet, 'cooler1').allocated).toBe(2);
    // thrusters 4 + cooler 2 × 2/3 against 34 × 2/3
    expect(sheet.coolant.percent).toBe(24);
    expect(sheet.budgetUsed).toBe(3);
  });

  it('lowers EM against the old minimum-only deal', () => {
    const minimumsOnly = computePowerSheet({ occupants: nomad, preset: 'stealth' });
    const { sheet } = apply(nomad);
    const em = (s: typeof sheet) => s.facts.find((f) => f.key === 'em')!.value!;
    expect(em(sheet)).toBeLessThan(em(minimumsOnly));
  });

  it('raises the coolers only as far as usage needs to drop to 100 % or below', () => {
    const hotDrive = nomad.map((o) =>
      o === thrusters
        ? occ({ section: 'structure', componentKind: 'Thruster', className: 'MAIN_THRUSTER', resource: { 'power.consumeSegments': 1, 'coolant.consume': 30 } })
        : o,
    );
    const { sheet } = apply(hotDrive);
    // at 2 of 3 segments: 31.3 / 22.7 = 138 % → the third segment: 32 / 34 = 94 %
    expect(col(sheet, 'cooler1').allocated).toBe(3);
    expect(sheet.coolant.percent).toBe(94);
  });

  it('switches a second cooler off when the first alone keeps usage ≤ 100 %', () => {
    const twoCoolers = nomad.map((o) => (o === coolers ? { ...o, count: 2 } : o));
    const { st, sheet } = apply(twoCoolers);
    expect(st.cutGroups.has('cooler2')).toBe(true);
    expect(st.cutGroups.has('cooler1')).toBe(false);
    expect(col(sheet, 'cooler1').allocated).toBe(2);
    expect(sheet.coolant.percent).toBeLessThanOrEqual(100);
  });
});
