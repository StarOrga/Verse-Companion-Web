import { LandingCodexCategory, LandingValue } from './codex-landing-data.types';
import { MAX_CALLOUTS, compareValue, shipAnchorPorts, shipAnchorPositions, splitCallouts } from './codex-landing-values';
import { CLAIMS_PER_CATEGORY, ClaimCursor, buildClaims } from './codex-landing-claims';
import { HOLO_TIMING, HOLO_ZOOM_MAX, anchorPoint, holoZoomFor, leaderPath, scanPassAt } from './codex-landing-holotable.component';

const v = (key: string, value: number, extra: Partial<LandingValue> = {}): LandingValue => ({ key, value, unit: null, ...extra });

describe('splitCallouts', () => {
  it('ships: only values with a hull anchor become callouts, the rest goes to the bars pane', () => {
    const { callouts, rest } = splitCallouts('ship', [
      v('flight.scmSpeed', 210),
      v('flight.maxSpeed', 1240),
      v('hull.hp', 4300),
      v('crew.size', 1),
    ]);
    expect(callouts.map((c) => c.value.key).sort()).toEqual(['flight.maxSpeed', 'hull.hp']);
    expect(rest.map((r) => r.key)).toEqual(['flight.scmSpeed', 'crew.size']);
  });

  it('caps at three callouts, ordered top to bottom by anchor height', () => {
    const { callouts, rest } = splitCallouts('ship', [
      v('flight.maxSpeed', 1),
      v('hull.hp', 1),
      v('armorHp', 1),
      v('cargoScu', 1),
    ]);
    expect(callouts.length).toBe(MAX_CALLOUTS);
    const ys = callouts.map((c) => c.anchor.y);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    expect(rest.map((r) => r.key)).toEqual(['cargoScu']);
  });

  it('non-ship items anchor their first three values on the silhouette body', () => {
    const { callouts, rest } = splitCallouts('tool', [v('a', 1), v('b', 2), v('c', 3), v('d', 4)]);
    expect(callouts.length).toBe(3);
    expect(rest.map((r) => r.key)).toEqual(['d']);
  });
});

describe('compareValue', () => {
  it('signed delta vs the class mean; a worse value is flagged (warning token, never danger)', () => {
    expect(compareValue(v('hull.hp', 112, { classAvg: 100, classMax: 200, higherIsBetter: true }))).toEqual(
      expect.objectContaining({ kind: 'delta', delta: '+12', worse: false }),
    );
    expect(compareValue(v('flight.maxSpeed', 96, { classAvg: 100, classMax: 200, higherIsBetter: true }))).toEqual(
      expect.objectContaining({ kind: 'delta', delta: '−4', worse: true }),
    );
  });

  it('neutral values show the class mean, the best of a class says so, no class → null', () => {
    expect(compareValue(v('crew.size', 2, { classAvg: 3, classMax: 5, higherIsBetter: null }))?.kind).toBe('avg');
    expect(compareValue(v('hull.hp', 300, { classAvg: 200, classMax: 300, higherIsBetter: true }))?.kind).toBe('top');
    expect(compareValue(v('hull.hp', 300))).toBeNull();
  });
});

describe('hero claims', () => {
  const t = { instant: (key: string, p?: Record<string, unknown>) => (p ? `${key}:${JSON.stringify(p)}` : key) };
  const news: LandingCodexCategory = {
    category: 'ship',
    count: 14,
    entries: [
      { id: 'a', name: 'Golem OX', route: [], announced: false },
      { id: 'b', name: 'Gladius', route: [], announced: false },
      { id: 'c', name: 'Polaris', route: [], announced: true },
    ],
    announced: 1,
  };

  it('always seven lines, concrete patch news first, mixed with the static claims', () => {
    const lines = buildClaims(t, 'ship', { patch: '4.3', news });
    expect(lines.length).toBe(CLAIMS_PER_CATEGORY);
    expect(lines[0]).toContain('claims.ship.count');
    expect(lines[0]).toContain('"count":14');
    expect(lines.some((l) => l.includes('Golem OX'))).toBe(true);
    expect(lines.some((l) => l.includes('Polaris')), 'announced names are no "flight-ready" claim').toBe(false);
    expect(lines.some((l) => l.includes('claims.ship.announced'))).toBe(true);
    expect(lines).toContain('codex.landing.claims.ship.s1');
  });

  it('discovery picks and merely changed entries are never claimed as "neu in"', () => {
    const picks: LandingCodexCategory = { category: 'fpsWeapon', count: 0, announced: 0, discover: true, entries: [{ id: 'x', name: 'Canuto', route: [], announced: false }] };
    expect(buildClaims(t, 'fpsWeapon', { patch: '4.10.2', news: picks }).some((l) => l.includes('Canuto'))).toBe(false);
    const changed: LandingCodexCategory = {
      category: 'tool',
      count: 1,
      updated: 7,
      announced: 0,
      entries: [
        { id: 'e', name: 'Special', route: [], announced: false, edition: true },
        { id: 'n', name: 'Fresh', route: [], announced: false, isNew: true },
        { id: 'u', name: 'Tweaked', route: [], announced: false, updated: true },
      ],
    };
    const lines = buildClaims(t, 'tool', { patch: '4.10.2', news: changed });
    expect(lines.some((l) => l.includes('Fresh'))).toBe(true);
    expect(lines.some((l) => l.includes('Tweaked'))).toBe(false);
    expect(lines.some((l) => l.includes('Special'))).toBe(false);
    expect(lines.some((l) => l.includes('claims.tool.count')), 'one new entry is told by its name').toBe(false);
    expect(lines.find((l) => l.includes('claims.tool.changed'))).toContain('"count":7');
  });

  it('without data: the static claims fill all seven lines, never twice in a row', () => {
    const lines = buildClaims(t, 'tool', { patch: null, news: null });
    expect(lines.length).toBe(CLAIMS_PER_CATEGORY);
    lines.forEach((l, i) => i && expect(l).not.toBe(lines[i - 1]));
  });

  it('a category coming back continues with its next claim; step() advances inside one', () => {
    const c = new ClaimCursor();
    expect(c.enter('ship')).toBe(0);
    expect(c.enter('ship'), 'same category stays').toBe(0);
    expect(c.enter('tool')).toBe(0);
    expect(c.enter('ship')).toBe(1);
    expect(c.step()).toBe(2);
    expect(c.enter('tool')).toBe(1);
    expect(c.enter('ship')).toBe(3);
  });
});

describe('scan timing', () => {
  it('a callout draws when the rising scan passes its anchor height', () => {
    expect(scanPassAt(1, 100)).toBe(1);
    expect(scanPassAt(1, 0)).toBe(1 + HOLO_TIMING.build);
    expect(scanPassAt(0, 30)).toBeLessThan(scanPassAt(0, 10));
  });
});

describe('real hardpoint anchors (cx-anchors)', () => {
  const payload = {
    itemPorts: [
      { portName: 'hardpoint_weapon_left' },
      { portName: 'hardpoint_thruster_main_left' },
      { portName: 'hardpoint_thruster_main_right' },
      { portName: 'hardpoint_armor' },
    ],
    defaultLoadout: [{ itemPortName: 'hardpoint_cargogrid_main' }, { itemPortName: 'hardpoint_thruster_main_left' }],
    hardpointTransforms: { hardpoint_engine_main: { position: [0, 0, 0] } },
  };

  it('maps the callout values to the ports that carry them, in payload order', () => {
    const out = shipAnchorPorts(payload);
    expect(out['flight.maxSpeed']).toEqual([
      'hardpoint_thruster_main_left',
      'hardpoint_thruster_main_right',
      'hardpoint_engine_main',
    ]);
    expect(out['cargoScu']).toEqual(['hardpoint_cargogrid_main']);
    expect(out['armorHp']).toEqual(['hardpoint_armor']);
    expect(out['hull.hp'], 'the hull has no mount: zone fallback').toBeUndefined();
  });

  it('codex positions convert from CryEngine space to the glb (x, z, -y); implausible ones drop', () => {
    const pos = shipAnchorPositions(
      { hardpointTransforms: { hardpoint_engine_attach: { position: [0, -11.5, -0.5] }, hardpoint_armor: { position: [0, 0, 1e9] } }, itemPorts: [{ portName: 'hardpoint_cargogrid', position: [1, 2, 3] }] },
      { 'flight.maxSpeed': ['hardpoint_engine_attach'], armorHp: ['hardpoint_armor'], cargoScu: ['hardpoint_cargogrid'] },
    );
    expect(pos['hardpoint_engine_attach']).toEqual([0, -0.5, 11.5]);
    expect(pos['hardpoint_cargogrid']).toEqual([1, 3, -2]);
    expect(pos['hardpoint_armor']).toBeUndefined();
  });

  it('a payload without ports yields no candidates (the zones stay)', () => {
    expect(shipAnchorPorts(null)).toEqual({});
    expect(shipAnchorPorts({ itemPorts: 'x' })).toEqual({});
  });

  it('projects a laid-out anchor into air % and ignores one that is not laid out yet', () => {
    const air = { left: 100, top: 50, width: 1000, height: 500 };
    expect(anchorPoint(air, { left: 599, top: 299, width: 2, height: 2 })).toEqual({ x: 50, y: 50 });
    expect(anchorPoint(air, { left: 0, top: 0, width: 0, height: 0 })).toBeNull();
    expect(anchorPoint(air, { left: 5000, top: 299, width: 2, height: 2 })).toBeNull();
  });

  it('the leader line never bends back into the callout column', () => {
    expect(leaderPath(48, 50, 40)).toBe('M 20.8 48 H 23 L 50.00 40.00');
    expect(leaderPath(48, 10, 40)).toBe('M 20.8 48 H 23 L 24.00 40.00');
  });

  it('zooms the hull with the hologram box aspect, between 1 and the maximum (#392)', () => {
    expect(holoZoomFor(600, 300)).toBe(1.9);
    expect(holoZoomFor(300, 300)).toBe(1);
    expect(holoZoomFor(1200, 300)).toBe(HOLO_ZOOM_MAX);
    expect(holoZoomFor(0, 300)).toBe(1);
  });
});
