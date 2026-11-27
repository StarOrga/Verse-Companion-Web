// The redteam cases for the energy model (R1/R2/R3/R5/R6/R8), all driven by the
// exported Nomad fixture so the numbers are the ones the LIVE P4K carries.
import {
  computePowerSheet,
  distributePower,
  isPassiveShield,
  occupantDraw,
  POWER_REQUIRED_SCHEMA,
  resolveResourceState,
  resourceStateNames,
} from './codex-power';
import {
  fixtureOccupant,
  NOMAD_BUDGET_SEGMENTS,
  NOMAD_COOLER,
  NOMAD_POWER_FIXTURE,
  NOMAD_REPEATERS,
  NOMAD_SHIELD_ACTIVE,
  NOMAD_SHIELD_PASSIVE,
  NOMAD_SHIP_STATS,
  nomadOccupants,
} from './testing/nomad-power.fixture';

type SheetInput = Parameters<typeof computePowerSheet>[0];

const sheet = (over: Partial<SheetInput> = {}): ReturnType<typeof computePowerSheet> =>
  computePowerSheet({ occupants: nomadOccupants(), shipStats: NOMAD_SHIP_STATS, ...over });

/** the column under `key` — a group key, or `cooler<n>` for one cooler unit (F1d). */
const row = (s: ReturnType<typeof computePowerSheet>, key: string) =>
  s.groups.find((r) => r.key === key)!;
/** the two Nomad cooler units summed — what the pre-F1d single column read. */
const coolersTotal = (s: ReturnType<typeof computePowerSheet>): number =>
  s.groups.filter((r) => r.group === 'coolers').reduce((n, r) => n + r.allocated, 0);

describe('power distribution (R1)', () => {
  it('never allocates more than the reactor funds', () => {
    const s = sheet();
    expect(s.budgetTotal).toBe(NOMAD_BUDGET_SEGMENTS);
    const sum = s.groups.reduce((n, g) => n + g.allocated, 0);
    expect(sum).toBe(s.budgetUsed);
    expect(s.budgetUsed).toBeLessThanOrEqual(NOMAD_BUDGET_SEGMENTS);
  });

  it('seeds every group with its minimum, then spends the surplus weapons-first', () => {
    const s = sheet();
    // capacity: weapons 3 (three 1.0-unit repeaters), shields 4 (2 active × 2,
    // the passive one draws nothing), 3 per cooler UNIT (F1d: two columns,
    // never summed), 1 each for the rest.
    expect(row(s, 'weapons').capacity).toBe(3);
    expect(row(s, 'shields').capacity).toBe(4);
    expect(row(s, 'cooler1').capacity).toBe(3);
    expect(row(s, 'cooler2').capacity).toBe(3);
    // minimums: 0 / 2 / 2 + 2 / 1 / 1 / 1 → 9 of the 14 segments are spoken for.
    expect(s.budgetMinimum).toBe(9);
    // the remaining 5 go weapons (3) then shields (2).
    expect(row(s, 'weapons').allocated).toBe(3);
    expect(row(s, 'shields').allocated).toBe(4);
    expect(row(s, 'cooler1').allocated).toBe(2);
    expect(row(s, 'cooler2').allocated).toBe(2);
    expect(coolersTotal(s)).toBe(4);
    expect(s.budgetUsed).toBe(14);
    expect(s.overBudget).toBe(false);
    expect(s.ready).toBe(true);
  });

  it('cutting weapons frees EXACTLY the weapons allocation', () => {
    const before = sheet();
    const after = sheet({ occupants: nomadOccupants(), cutGroups: ['weapons'] });
    expect(row(after, 'weapons').allocated).toBe(0);
    expect(before.budgetUsed - after.budgetUsed).toBe(row(before, 'weapons').allocated);
    expect(after.budgetUsed).toBe(11);
  });

  it('stealth runs every group at its minimum', () => {
    const s = sheet({ occupants: nomadOccupants(), preset: 'stealth' });
    // The minimum clamp yields -0; Jasmine's toBe treated it as 0, Vitest's Object.is does not.
    expect(row(s, 'weapons').allocated + 0).toBe(0);
    expect(row(s, 'shields').allocated).toBe(2);
    expect(coolersTotal(s)).toBe(4);
    expect(s.budgetUsed).toBe(9);
  });

  it('reports a deficit honestly when the minimums exceed the budget', () => {
    // a 3-segment plant cannot hold this ship's 9 segments of floor
    const weak = NOMAD_POWER_FIXTURE.map((f) =>
      f.generateSegments ? { ...f, generateSegments: 3 } : f,
    );
    const s = computePowerSheet({ occupants: nomadOccupants(weak) });
    expect(s.budgetTotal).toBe(3);
    expect(s.overBudget).toBe(true);
    expect(s.ready).toBe(false);
    expect(s.readinessKey).toBe('codex.energy.readiness.no');
    // allocations stay AT the minimum — the dock prints 9 / 3, it does not lie
    expect(coolersTotal(s)).toBe(4);
    expect(s.budgetUsed).toBe(s.budgetMinimum);
  });

  it('pips are capacity slots: min, then on, then empty', () => {
    const s = sheet();
    // each cooler unit is its own 3-pip stack: two gold, one empty (F1d)
    for (const key of ['cooler1', 'cooler2']) {
      const cooler = row(s, key);
      expect(cooler.pips.length).toBe(3);
      expect(cooler.pips.map((p) => p.kind)).toEqual(['min', 'min', 'empty']);
    }
    const shields = row(s, 'shields');
    expect(shields.pips.map((p) => p.kind)).toEqual(['min', 'min', 'on', 'on']);
  });

  it('a pin sets its own group to exactly the clicked level and re-deals nothing (F1c)', () => {
    const auto = sheet();
    // the coolers auto-deal to 2 of 3 each; pinning shields down to 2 frees exactly 2
    const down = sheet({ occupants: nomadOccupants(), levels: { shields: 2 } });
    expect(row(down, 'shields').allocated).toBe(2);
    expect(row(down, 'shields').pinned).toBe(true);
    expect(row(down, 'cooler1').allocated).toBe(row(auto, 'cooler1').allocated);
    expect(row(down, 'cooler2').allocated).toBe(row(auto, 'cooler2').allocated);
    expect(down.budgetUsed).toBe(auto.budgetUsed - 2);
    expect(down.overBudget).toBe(false);
  });

  it('a pin claims only what is free — never more than the reactor supplies (#351)', () => {
    const s = sheet({ occupants: nomadOccupants(), levels: { cooler1: 3, cooler2: 3 } });
    // the auto deal already spends all 14: the raised pins stay where they were
    expect(row(s, 'cooler1').allocated).toBe(2);
    expect(row(s, 'cooler2').allocated).toBe(2);
    expect(s.budgetUsed).toBe(14);
    expect(s.budgetTotal).toBe(14);
    expect(s.overBudget).toBe(false);
    // nobody else lost anything
    expect(row(s, 'weapons').allocated).toBe(3);
    expect(row(s, 'shields').allocated).toBe(4);
  });

  it('segments a cut or a lowered pin frees are free for a raised pin, in dock order', () => {
    const cut = sheet({ occupants: nomadOccupants(), cutGroups: ['weapons'], levels: { cooler1: 3, cooler2: 3 } });
    expect(row(cut, 'cooler1').allocated).toBe(3);
    expect(row(cut, 'cooler2').allocated).toBe(3);
    expect(cut.budgetUsed).toBe(13);
    // switching the weapons back on trims the raised pins, never the budget
    const back = sheet({ occupants: nomadOccupants(), levels: { cooler1: 3, cooler2: 3 } });
    expect(back.budgetUsed).toBeLessThanOrEqual(14);
    const lowered = sheet({ occupants: nomadOccupants(), levels: { shields: 2, cooler1: 3, cooler2: 3 } });
    expect(row(lowered, 'shields').allocated).toBe(2);
    expect(row(lowered, 'cooler1').allocated).toBe(3);
    expect(row(lowered, 'cooler2').allocated).toBe(3);
    expect(lowered.budgetUsed).toBe(14);
    expect(lowered.overBudget).toBe(false);
  });

  it('a pin below the gold floor is honoured and flagged', () => {
    const s = sheet({ occupants: nomadOccupants(), levels: { cooler1: 1 } });
    expect(row(s, 'cooler1').allocated).toBe(1);
    expect(row(s, 'cooler1').minimum).toBe(2);
    expect(row(s, 'cooler1').belowMinimum).toBe(true);
    expect(row(s, 'cooler1').pips.map((p) => p.kind)).toEqual(['min', 'empty', 'empty']);
    // the sibling unit is not the pinned one
    expect(row(s, 'cooler2').allocated).toBe(2);
    expect(row(s, 'cooler2').belowMinimum).toBe(false);
  });

  it('a pin is clamped to the stack and dormant on a cut or channel-less group', () => {
    const s = sheet({ occupants: nomadOccupants(), levels: { weapons: 9, shields: 1, quantum: 1 }, cutGroups: ['shields'] });
    expect(row(s, 'weapons').allocated).toBe(3);
    expect(row(s, 'shields').allocated).toBe(0);
    expect(row(s, 'shields').pinned).toBe(false);
    expect(row(s, 'quantum').pinned).toBe(false);
  });

  it('distributePower keeps min ≤ alloc ≤ capacity', () => {
    const out = distributePower(
      [
        { group: 'weapons', key: 'weapons', capacity: 3, minimum: 0, items: 3, present: true },
        { group: 'shields', key: 'shields', capacity: 4, minimum: 2, items: 2, present: true },
      ],
      4,
      'auto',
    );
    expect(out.get('weapons')).toBe(2);
    expect(out.get('shields')).toBe(2);
  });
});

describe('passive shield generator (R2)', () => {
  it('draws nothing and does not inflate the shield capacity', () => {
    expect(isPassiveShield(fixtureOccupant(NOMAD_SHIELD_PASSIVE))).toBe(true);
    expect(isPassiveShield(fixtureOccupant(NOMAD_SHIELD_ACTIVE))).toBe(false);
    const s = computePowerSheet({
      occupants: nomadOccupants([NOMAD_SHIELD_ACTIVE, NOMAD_SHIELD_PASSIVE]),
    });
    expect(row(s, 'shields').capacity).toBe(4);
    expect(row(s, 'shields').items).toBe(3);
  });
});

describe('weaponsCut (R3)', () => {
  it('is the pilot cut, not "allocated 0"', () => {
    // a weapons group the extract carries no resource block for allocates 0…
    const bare = { ...NOMAD_REPEATERS, consumeUnits: undefined, minFraction: undefined };
    const s = computePowerSheet({ occupants: nomadOccupants([...NOMAD_POWER_FIXTURE.slice(0, 4), bare]) });
    expect(row(s, 'weapons').allocated).toBe(0);
    expect(s.weaponsCut).toBe(false); // …and must NOT zero the DPS
    const cut = sheet({ occupants: nomadOccupants(), cutGroups: ['weapons'] });
    expect(cut.weaponsCut).toBe(true);
  });
});

describe('minFraction rounding (R6)', () => {
  it('an UltraFlow cooler floors at 2 segments, not 3 — 4 over both units, not 5', () => {
    const s = computePowerSheet({ occupants: nomadOccupants([NOMAD_COOLER]) });
    // per unit: 3 × 0.6667 = 2.0001 → 2 (F1d splits the pair into two columns)
    expect(row(s, 'cooler1').minimum).toBe(2);
    expect(row(s, 'cooler2').minimum).toBe(2);
    expect(s.budgetMinimum).toBe(4);
  });

  it('a genuine fraction above the floor still rounds up', () => {
    const s = computePowerSheet({
      occupants: nomadOccupants([{ ...NOMAD_COOLER, count: 1, minFraction: 0.7 }]),
    });
    expect(row(s, 'cooler1').minimum).toBe(3); // 3 × 0.7 = 2.1 → 3
  });
});

describe('resource state prefix (R8)', () => {
  it('prefers online and falls back to the first listed state', () => {
    expect(resolveResourceState(fixtureOccupant(NOMAD_COOLER).payload)).toBe('online');
    const navOnly = fixtureOccupant({
      ...NOMAD_COOLER,
      state: 'nav',
      stateNames: 'Nav|Standby',
    });
    expect(resourceStateNames(navOnly.payload)).toEqual(['Nav', 'Standby']);
    expect(resolveResourceState(navOnly.payload)).toBe('nav');
    expect(occupantDraw(navOnly).consumeSegments).toBe(6);
    expect(occupantDraw(navOnly).missing).toBe(false);
  });

  it('an absent group is missing, not zero', () => {
    const bare = {
      section: 'radar',
      count: 1,
      kind: 'component',
      payload: { className: 'X', stats: {} },
    } as unknown as Parameters<typeof occupantDraw>[0];
    expect(resolveResourceState({ className: 'X', stats: {} })).toBeNull();
    const draw = occupantDraw(bare);
    expect(draw.missing).toBe(true);
    expect(draw.state).toBeNull();
  });
});

describe('schema gate (R5)', () => {
  it('reports reExtractPending and no sheet below schema 3', () => {
    const s = sheet({ occupants: nomadOccupants(), schemaVersion: POWER_REQUIRED_SCHEMA - 1 });
    expect(s.available).toBe(false);
    expect(s.gapKeys).toContain('codex.energy.gap.reExtractPending');
    expect(s.budgetTotal).toBeNull();
  });
});

describe('cut honesty (R9)', () => {
  it('facts without a change carry delta null', () => {
    const before = sheet();
    const after = sheet({
      occupants: nomadOccupants(),
      shipStats: NOMAD_SHIP_STATS,
      cutGroups: ['weapons'],
      previous: before,
    });
    // the repeaters have EM 0 / IR 0 — the reactor's EM moves, because it
    // follows the consumed load (#967 EM model), and so does the cooling load,
    // which charges one coolant unit per powered segment (F4b).
    expect(after.facts.find((f) => f.key === 'em')!.delta).toBeLessThan(0);
    const coolantDelta = after.facts.find((f) => f.key === 'coolant')!.delta;
    if (coolantDelta !== null) expect(coolantDelta).toBeLessThan(0);
    for (const key of ['ir', 'crossSection'] as const) {
      expect(after.facts.find((f) => f.key === key)!.delta, key).toBeNull();
    }
  });
});
