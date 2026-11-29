import { EmModelItem, emModel, emModelAssigned, minimumSegments, modelHintKey, scaledSignature } from './codex-em-model';

// Small fixtures shaped like the LIVE 4.10.2 extract (Gladius-like, #967).
const radar: EmModelItem = { role: 'consumer', segments: 5, minFraction: 0.4000000059604645, generateSegments: 0, em: 1800, ir: 0 };
const cooler: EmModelItem = { role: 'cooler', segments: 3, minFraction: 0.3, generateSegments: 0, em: 1490, ir: 7260 };
const shield: EmModelItem = { role: 'shield', segments: 3, minFraction: 0.3, generateSegments: 0, em: 1240, ir: 0 };
const quantum: EmModelItem = { role: 'quantum', segments: 2.25, minFraction: 1, generateSegments: 0, em: 18800, ir: 0 };
const thruster: EmModelItem = { role: 'thruster', segments: 0, minFraction: 0, generateSegments: 0, em: 1200, ir: 0 };
const plant: EmModelItem = { role: 'powerPlant', segments: 0, minFraction: 0, generateSegments: 20, em: 9900, ir: 0 };

describe('codex EM model (#967)', () => {
  it('reads the minimum as ⌈S × minFraction⌉ without float noise', () => {
    expect(minimumSegments(5, 0.4000000059604645)).toBe(2);
    expect(minimumSegments(3, 0)).toBe(0);
    expect(minimumSegments(2.25, 1)).toBe(2.25);
  });

  it('scales a component linearly from its nominal at full allocation (Ecouter 720–1,800)', () => {
    expect(scaledSignature(1800, 5, 2)).toBe(720);
    expect(scaledSignature(1800, 5, 5)).toBe(1800);
    expect(scaledSignature(18800, 2.25, 2.25, 1)).toBe(18800);
    expect(scaledSignature(18800, 2.25, 0, 1)).toBe(0);
  });

  it('idle: consumers at their minimum, shield and quantum off, reactor at that load', () => {
    const r = emModel([radar, cooler, shield, quantum, plant], 'idle');
    // radar 2 seg = 720, cooler 1 seg = 496.67, reactor 3 of 20 seg = 1485
    expect(r.load).toBe(3);
    expect(r.em).toBe(Math.round(720 + 1490 / 3 + 9900 * (3 / 20)));
    expect(r.ir).toBe(Math.round(7260 / 3));
  });

  it('max: everything full with the shield on; quantum: shield off, drive on', () => {
    const items = [radar, cooler, shield, quantum, plant];
    const max = emModel(items, 'max');
    expect(max.load).toBe(11);
    expect(max.em).toBe(Math.round(1800 + 1490 + 1240 + 9900 * (11 / 20)));
    const qt = emModel(items, 'quantum');
    expect(qt.load).toBe(10.25);
    expect(qt.em).toBe(Math.round(1800 + 1490 + 18800 + 9900 * (10.25 / 20)));
  });

  it('caps the reactor at its capacity and leaves thrusters out', () => {
    const small = { ...plant, generateSegments: 4, em: 1980 };
    const r = emModel([radar, cooler, thruster, small], 'max');
    expect(r.em).toBe(1800 + 1490 + 1980);
  });

  it('current: the same per-item rule and reactor cap at an explicit allocation', () => {
    const r = emModelAssigned([
      { item: radar, assigned: 4 },
      { item: cooler, assigned: 3 },
      { item: shield, assigned: null },
      { item: thruster, assigned: 0 },
      { item: { ...plant, generateSegments: 5, em: 2475 }, assigned: null },
    ]);
    expect(r.load).toBe(7);
    expect(r.em).toBe(Math.round(1800 * (4 / 5) + 1490 + 2475));
    // the scenario entry points are the same core
    expect(emModel([radar, plant], 'max')).toEqual(emModelAssigned([{ item: radar, assigned: 5 }, { item: plant, assigned: null }]));
  });

  it('names the model tooltip for model KPIs only', () => {
    expect(modelHintKey('emIdle')).toBe('codex.kpi.modelHint');
    expect(modelHintKey('codex.kpi.ir')).toBe('codex.kpi.modelHint');
    expect(modelHintKey('codex.kpi.crossSection')).toBeNull();
  });

  it('applies the hull armor factor to EM and IR', () => {
    const r = emModel([cooler], 'max', { em: 1.13, ir: 0.5 });
    expect(r.em).toBe(Math.round(1490 * 1.13));
    expect(r.ir).toBe(3630);
  });
});

// #1316 — the cooling model, checked against StarCitizenWiki's vehicle API
// (LIVE 4.10.3, Gladius: cooling.generation_segments 68, used 36.1 in the
// shields scenario = radar 5 + shield 6 + life support 1 + reactor 24.1,
// usage 53 %, ir_shields 8711).
describe('cooling model (#1316)', () => {
  const bands = [
    { start: 1, modifier: 0.7 },
    { start: 2, modifier: 0.85 },
    { start: 3, modifier: 1 },
  ];
  const bracer: EmModelItem = { role: 'cooler', segments: 3, minFraction: 0.3333333, generateSegments: 0, em: 1490, ir: 7260, coolantGenerate: 34, bands };
  const radarU: EmModelItem = { ...radar, coolantUser: true };
  const shieldU: EmModelItem = { ...shield, segments: 6, count: 2, coolantUser: true };
  const life: EmModelItem = { role: 'consumer', segments: 1, minFraction: 1, generateSegments: 0, em: 354, ir: 0, coolantUser: true };
  const guns: EmModelItem = { role: 'consumer', segments: 2.1, minFraction: 0, generateSegments: 0, em: 41, ir: 0 };
  const flight: EmModelItem = { role: 'consumer', segments: 4, minFraction: 0, generateSegments: 0, em: 0, ir: 0 };
  const gladiusPlant: EmModelItem = { ...plant, generateSegments: 16, em: 13480 };
  const coolers: EmModelItem = { ...bracer, segments: 6, count: 2, coolantGenerate: 68, ir: 14520, em: 2980 };
  const gladius = [gladiusPlant, coolers, radarU, shieldU, life, guns, flight];

  it('matches the wiki Gladius: 36.1 of 68 coolant, IR within 1 %', () => {
    const r = emModel(gladius, 'max', { em: 1.13, ir: 1.13 });
    expect(r.coolantMade).toBeCloseTo(68, 6);
    expect(r.coolantUsed).toBeCloseTo(36.1, 6);
    // 14 520 × 36.1 / 68 × 1.13 = 8 710
    expect(Math.abs(r.ir - 8711) / 8711).toBeLessThan(0.01);
  });

  it('applies the cooler state the assigned segments reach: 0.70 / 0.85 / 1.0', () => {
    const at = (s: number) => emModelAssigned([{ item: bracer, assigned: s }]).coolantMade!;
    expect(at(1)).toBeCloseTo(34 * 0.7, 6);
    expect(at(2)).toBeCloseTo(34 * 0.85, 6);
    expect(at(3)).toBeCloseTo(34, 6);
  });

  it('a cooler below its minimum makes nothing and emits no IR', () => {
    const tight: EmModelItem = { ...bracer, minFraction: 0.6667 };
    const r = emModelAssigned([{ item: tight, assigned: 1 }, { item: radarU, assigned: 5 }]);
    expect(r.coolantMade).toBe(0);
    expect(r.ir).toBe(0);
  });

  it('lets IR pass the nominal when the load passes 100 %', () => {
    // one Bracer at 1 segment makes 23.8; radar 5 + shield 6 + reactor load 16 = 27
    const r = emModelAssigned([
      { item: gladiusPlant, assigned: null },
      { item: bracer, assigned: 1 },
      { item: radarU, assigned: 5 },
      { item: shieldU, assigned: 6 },
      { item: flight, assigned: 4 },
    ]);
    expect(r.coolantUsed! / r.coolantMade!).toBeGreaterThan(1);
    expect(r.ir).toBeGreaterThan(7260);
    expect(r.ir).toBe(Math.round(7260 * (r.coolantUsed! / r.coolantMade!)));
  });

  it('keeps the segment-scaled IR when no cooler states its output', () => {
    const r = emModelAssigned([{ item: cooler, assigned: 3 }]);
    expect(r.coolantMade).toBeNull();
    expect(r.ir).toBe(7260);
  });
});
