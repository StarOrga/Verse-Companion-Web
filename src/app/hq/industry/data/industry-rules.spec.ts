import type { TerminalPrice } from '../../../codex/commodities/data/commodity-prices.util';
import { readOrbitMap, readTerminals } from '../../../codex/commodities/data/terminal-places';
import { MATERIALS, materialById } from '../../mining/data/work-order-reference';
import { BoardJob, BoardOrder, byStation, refineryBoard } from './board';
import { CrackModifier, MiningGadget, MiningLaser, MiningModule, Rig, crackRock } from './crack';
import { MaterialPlaces, MiningPlace, placeKey, placeOptions, rankPlaces, sharesAt } from './find';
import { applyFitting, fitNodes, headsOf, readGear } from './gear';
import { ORE_FACTS, materialIdByName } from './industry-tables';
import { MAX_RUN_MS, RunWreck, SalvageRun, canFracture, estimateRmc, radiusOf, rawMaterialOf, runSummary, wreckStats } from './salvage';
import { parseSignal, resolveSignal } from './scan';
import { findBuyers } from './sell';
import { needsOf, rankRefineries, worthOf } from './worth';

const NOW = Date.parse('2027-01-02T12:00:00Z');
const H = 3_600_000;

describe('industry tables', () => {
  it('names only materials the work orders know, each once', () => {
    expect(ORE_FACTS.filter((o) => !materialById(o.id)).map((o) => o.id)).toEqual([]);
    expect(new Set(ORE_FACTS.map((o) => o.id)).size).toBe(ORE_FACTS.length);
  });
  it('finds a material under every spelling the game and the lists use', () => {
    for (const name of ['Quantainium', 'quantanium', 'Quantainium (Raw)', 'QUANTAINIUM_RAW']) expect(materialIdByName(name)).toBe('quantanium');
    expect(materialIdByName('Raw Ice')).toBe('ice');
    expect(materialIdByName('Laser cannon')).toBeNull();
    expect(materialIdByName(null)).toBeNull();
  });
});

describe('scan signal', () => {
  it('reads the number with any grouping and nothing else', () => {
    for (const t of ['7170', '7.170', '7,170', '7 170', ' 7170 ']) expect(parseSignal(t)).toBe(7170);
    for (const t of ['', '0', 'abc', '12345678', null]) expect(parseSignal(t)).toBeNull();
  });
  it('names ore and count', () => {
    const [hit] = resolveSignal(7170).exact;
    expect([hit.id, hit.rocks, hit.usual, hit.here]).toEqual(['gold', 2, true, null]);
  });
  it('puts what stands at the place first, and says when it does not', () => {
    // 12000 = four vehicle or hand deposits... 4000 x 3 and 3000 x 4.
    const ids = (here: Record<string, number> | null) => resolveSignal(12000, null, here).exact.map((h) => h.id);
    expect(ids(null)).toContain('roc');
    expect(ids(null)).toContain('fps');
    expect(ids({ hadanite: 0.4 })[0]).toBe('fps');
    expect(ids({ beradom: 0.4 })[0]).toBe('roc');
    expect(resolveSignal(7170, null, { iron: 1 }).exact[0].here).toBe(0);
  });
  it('marks more rocks than the game puts together', () => {
    expect(resolveSignal(3585 * 5).exact.find((h) => h.id === 'gold')?.usual).toBe(false);
  });
  it('offers the nearest for a typing error, and nothing for nonsense', () => {
    const near = resolveSignal(7175);
    expect(near.exact).toEqual([]);
    expect(near.near[0]).toMatchObject({ id: 'gold', signalSum: 7170, off: 5 });
    expect(resolveSignal(50)).toEqual({ value: 50, exact: [], near: [] });
  });
  it('takes the signals of the current patch over the table', () => {
    expect(resolveSignal(8000, { gold: { signal: 4001, cluster: [2, 4] } }).exact.some((h) => h.id === 'gold')).toBe(false);
    expect(resolveSignal(8002, { gold: { signal: 4001, cluster: [2, 4] } }).exact[0].id).toBe('gold');
  });
});

describe('cracking a rock', () => {
  const none: CrackModifier = { resistance: 0, instability: 0 };
  const laser = (power: number, over: Partial<MiningLaser> = {}): MiningLaser => ({ className: 'L', name: 'L', size: 1, power, window: 0, moduleSlots: 1, onlyFor: null, ...none, ...over });
  const mod = (over: Partial<MiningModule>): MiningModule => ({ className: 'M', name: 'M', active: false, power: 1, window: 0, ...none, ...over });
  const gadget = (resistance: number, name = 'G'): MiningGadget => ({ className: name, name, window: 0, instability: 0, resistance });
  const rig = (...heads: Rig['heads']): Rig => ({ heads, gadget: null });
  const rock = { mass: 10_000, resistance: 50, instability: 200 };

  it('needs 0.2 x mass / (1 - resistance), with a band of 15 % that reads tight', () => {
    const verdict = (power: number) => crackRock(rock, rig({ laser: laser(power), modules: [] }))!;
    expect(verdict(4000).needed).toBe(4000);
    expect([verdict(4700).verdict, verdict(4000).verdict, verdict(3500).verdict, verdict(3400).verdict]).toEqual(['yes', 'tight', 'tight', 'no']);
  });
  it('gives no verdict before mass, resistance and a laser are there', () => {
    const r = rig({ laser: laser(4000), modules: [] });
    expect(crackRock({ ...rock, mass: null }, r)).toBeNull();
    expect(crackRock({ ...rock, resistance: null }, r)).toBeNull();
    expect(crackRock(rock, rig({ laser: null, modules: [] }))).toBeNull();
  });
  it('adds lasers, multiplies modifiers, and a module only helps its own laser', () => {
    const c = crackRock(rock, rig({ laser: laser(1000, { resistance: -20 }), modules: [mod({ power: 1.5 })] }, { laser: laser(1000), modules: [null] }))!;
    expect(c.power).toBe(2500);
    expect(c.resistancePct).toBeCloseTo(40);
  });
  it('does not make a negative resistance better', () => {
    expect(crackRock({ ...rock, resistance: -40 }, rig({ laser: laser(1000, { resistance: 50 }), modules: [] }))!.resistancePct).toBe(-40);
  });
  it('says what it is without the switched-on modules', () => {
    const c = crackRock(rock, rig({ laser: laser(3400), modules: [mod({ active: true, power: 1.5 })] }))!;
    expect([c.verdict, c.withoutActive]).toEqual(['yes', 'no']);
  });
  it('offers the gadget that turns it, and how many ships it would take', () => {
    const c = crackRock(rock, rig({ laser: laser(3000), modules: [] }), [gadget(20, 'bad'), gadget(-50, 'good'), gadget(-1, 'weak')])!;
    expect(c.verdict).toBe('no');
    expect(c.helps.map((h) => h.gadget.name)).toEqual(['good']);
    expect(c.rigsNeeded).toBe(2);
  });
  it('knows when nothing gets through', () => {
    const c = crackRock({ ...rock, resistance: 100 }, rig({ laser: laser(9000), modules: [] }))!;
    expect(c).toMatchObject({ verdict: 'no', needed: null, maxMass: 0, rigsNeeded: null, reason: 'resistance' });
  });
});

describe('places of an ore', () => {
  const place = (name: string, share: number, max: number, steps: number[], over: Partial<MiningPlace> = {}): MiningPlace => ({
    system: 'Stanton', parent: 'Hurston', names: [name], setting: 'surface', areas: [], density: 1, rocks: [{ share, of: 'gold', main: true, layers: [{ min: 10, max, steps }] }], ...over,
  });
  const gold: MaterialPlaces = { places: [place('Arial', 0.1, 30, [400]), place('Aberdeen', 0.2, 30, [400, 700]), place('Ruin', 0.1, 30, [400], { system: 'Pyro', density: 5 })] };

  it('ranks by share of the rocks times content, the denser one first when equal', () => {
    const r = rankPlaces(gold);
    expect(r.map((p) => p.names[0])).toEqual(['Aberdeen', 'Ruin', 'Arial']);
    expect(r.map((p) => p.rel)).toEqual([1, 0.5, 0.5]);
  });
  it('leaves out what never reaches the quality, and other systems', () => {
    expect(rankPlaces(gold, { minQuality: 600 }).map((p) => p.names[0])).toEqual(['Aberdeen']);
    expect(rankPlaces(gold, { system: 'Pyro' }).map((p) => p.names[0])).toEqual(['Ruin']);
    expect(rankPlaces(undefined)).toEqual([]);
  });
  it('turns the question round', () => {
    const table = { gold, iron: { places: [place('Arial', 0.6, 50, [300])] } };
    expect(placeOptions(table).map((o) => o.key)).toEqual(['Pyro|Ruin', 'Stanton|Aberdeen', 'Stanton|Arial']);
    expect(sharesAt(table, placeKey('Stanton', 'Arial'))).toEqual({ gold: 0.1, iron: 0.6 });
    expect(sharesAt(table, 'Stanton|Nowhere')).toBeNull();
    expect(sharesAt(table, null)).toBeNull();
  });
});

describe('ships and gear of the Codex', () => {
  const laserRow = { class_name: 'Mining_Laser_A', name_localized: 'Arbor Mining Laser', size: 1, wp: { 'mining.beamPower': 1890, 'mining.resistance': 25 }, ports: [{ types: ['MiningModifier'] }, { types: ['Other'] }], tags: ['$Prospector'] };
  const loadout = [{ itemPortName: 'arm', entityClassName: 'Arm', entries: [{ itemPortName: 'laser', entityClassName: 'Mining_Laser_A', entries: [{ itemPortName: 'mod1', entityClassName: 'Mining_Modules_P' }] }] }, { itemPortName: 'sal', entityClassName: 'Controller_Salvage_V' }];
  const gear = readGear({
    lasers: [laserRow, { ...laserRow, class_name: 'Mining_Laser_Hand', wp: { 'mining.beamPower': 0.8 } }],
    modules: [{ class_name: 'Mining_Modules_P', name_localized: 'Rieger Module', mod: { 'weaponStats.damageMultiplier': 1.15 } }, { class_name: 'Mining_Modules_F', name_localized: 'Filter', mod: {} }],
    gadgets: [{ class_name: 'Mining_Gadget_S', name_localized: 'Sabir', text: 'Text\\nLaser Resistance: -50%\\nInstability: +15%' }],
    ships: [{ class_name: 'S_Long_Variant', name_localized: 'Ship', crew_size: 1, loadout }, { class_name: 'S', name_localized: 'Ship', crew_size: 1, loadout }],
    controllers: [{ class_name: 'Controller_Salvage_V', radius: 22.3456 }],
    hulls: [{ class_name: 'H', name_localized: 'Hull', dim: { length: 3, width: 4, height: 12 }, mass: 100.4 }, { class_name: 'N', name_localized: 'No size' }],
  });

  it('reads lasers, modules and the numbers in a gadget text', () => {
    expect(gear.lasers).toEqual([{ className: 'Mining_Laser_A', name: 'Arbor', size: 1, power: 1890, resistance: 25, instability: 0, window: 0, moduleSlots: 1, onlyFor: 'Prospector' }]);
    expect(gear.modules.map((m) => [m.name, m.power])).toEqual([['Rieger', 1.15]]);
    expect(gear.gadgets[0]).toMatchObject({ resistance: -50, instability: 15 });
  });
  it('lists a hull once under its shortest class, with the limit of its salvage head', () => {
    expect(gear.miners.map((m) => m.className)).toEqual(['S']);
    expect(gear.salvagers).toEqual([{ className: 'S', name: 'Ship', crew: 1, maxRadiusM: 22.35 }]);
    expect(gear.wrecks).toEqual([{ className: 'H', name: 'Hull', radiusM: 6.5, massKg: 100 }, { className: 'N', name: 'No size', radiusM: null, massKg: null }]);
  });
  it('puts a saved fitting over the stock parts', () => {
    const nodes = fitNodes(loadout);
    expect(headsOf(nodes, gear)[0].modules.map((m) => m?.name)).toEqual(['Rieger']);
    expect(headsOf(applyFitting(nodes, [{ portName: 'ARM.laser.mod1', className: null }]), gear)[0].modules).toEqual([null]);
    expect(headsOf(applyFitting(nodes, [{ portName: 'arm', className: 'Other' }]), gear)).toEqual([]);
    expect(applyFitting(nodes, [{ portName: 'nowhere.x', className: 'Mining_Laser_A' }])).toEqual(nodes);
  });
});

describe('salvage', () => {
  it('measures a wreck by half its diagonal, 5 % around the limit are tight', () => {
    expect(radiusOf({ length: 3, width: 4, height: 12 })).toBe(6.5);
    expect(radiusOf({ length: 3, width: 0, height: 12 })).toBeNull();
    expect([canFracture(90, 100), canFracture(97, 100), canFracture(106, 100), canFracture(null, 100)]).toEqual(['yes', 'tight', 'no', null]);
  });
  it('estimates hull material only between measured hulls', () => {
    expect(estimateRmc({ className: 'AEGS_Gladius', massKg: null })).toMatchObject({ min: 1.5, max: 1.5, basis: 'measured' });
    const between = estimateRmc({ className: 'X', massKg: 120_000 })!;
    expect(between.basis).toBe('between');
    expect(between.min).toBeGreaterThan(1.5);
    expect(between.max).toBeLessThan(6.5);
    expect(estimateRmc({ className: 'X', massKg: 10_000 })).toBeNull();
    expect(estimateRmc({ className: 'X', massKg: 9_000_000 })).toBeNull();
    expect(estimateRmc({ className: 'X', massKg: null })).toBeNull();
  });
  it('knows the raw material of a salvage ship and its variants', () => {
    expect([rawMaterialOf('DRAK_Vulture'), rawMaterialOf('AEGS_Reclaimer_Best'), rawMaterialOf('AEGS_Gladius'), rawMaterialOf(null)]).toEqual(['cm-rubble', 'cm-salvage', null, null]);
  });

  const wreck = (over: Partial<RunWreck>): RunWreck => ({ id: 'w', shipClass: 'A', label: 'Alpha', rmcScu: null, cmScu: null, partsAuec: null, ...over });
  const run = (over: Partial<SalvageRun>): SalvageRun => ({ id: 'r', startedAt: new Date(NOW - 2 * H).toISOString(), endedAt: new Date(NOW).toISOString(), shipClass: null, wrecks: [], auec: null, ...over });
  it('sums a run up per hour, and never days for one nobody stopped', () => {
    expect(runSummary(run({ wrecks: [wreck({ rmcScu: 6 }), wreck({ cmScu: 4, partsAuec: 50 })], auec: 100_000 }))).toMatchObject({ ms: 2 * H, scu: 10, parts: 50, scuPerHour: 5, auecPerHour: 50_000 });
    expect(runSummary(run({ startedAt: new Date(NOW - 99 * H).toISOString(), endedAt: null }), NOW).ms).toBe(MAX_RUN_MS);
    expect(runSummary(run({ startedAt: new Date(NOW - 60_000).toISOString(), wrecks: [wreck({ rmcScu: 1 })] })).scuPerHour).toBeNull();
  });
  it('averages per wreck type, a nameless wreck says nothing about one', () => {
    const stats = wreckStats([run({ wrecks: [wreck({ rmcScu: 6 }), wreck({ rmcScu: 8 })] }), run({ wrecks: [wreck({ shipClass: 'B', label: 'Beta', cmScu: 3 }), wreck({ shipClass: null, rmcScu: 99 })] })]);
    expect(stats.map((s) => [s.shipClass, s.count, s.rmc, s.cm])).toEqual([['A', 2, 7, 0], ['B', 1, 0, 3]]);
  });
});

describe('selling', () => {
  const tp = (terminalId: number, sell: number, over: Partial<TerminalPrice> = {}): TerminalPrice => ({
    commodityId: 1, commodity: 'Gold', terminalId, terminal: `T${terminalId}`, system: 'Stanton', place: null, buy: null, sell, updatedAt: new Date(NOW - H).toISOString(), scuBuy: null, scuSell: null, ...over,
  } as TerminalPrice);
  const terminals = readTerminals([
    { id: 1, system: 'Stanton', place: 'Area 18', orbitId: 11 },
    { id: 2, system: 'Stanton', place: 'Lorville', orbitId: 12 },
    { id: 4, system: 'Pyro', place: 'Ruin Station', orbitId: 21 },
  ]);
  const map = readOrbitMap({ versions: ['5.0'], legs: [[11, 12, 40, 0, 0], [11, 19, 20, 0, 0], [12, 19, 30, 0, 0], [21, 29, 10, 0, 0]], jumps: [{ from: 'Stanton', to: 'Pyro', exit: 19, entry: 29 }, { from: 'Pyro', to: 'Stanton', exit: 29, entry: 19 }] });
  const prices = [tp(2, 6000), tp(4, 7000, { system: 'Pyro' }), { ...tp(1, 9999), commodity: 'Iron' } as TerminalPrice];
  const ask = (start: number | null, target: number | null, scu = 10) => findBuyers(prices, 'gold', { start: start ? terminals.get(start)! : null, target: target ? terminals.get(target)! : null, scu }, terminals, map);

  it('finds the best price, and without a start says nothing about the way', () => {
    const a = ask(null, null);
    expect(a.list.map((b) => b.pays)).toEqual([7000, 6000]);
    expect([a.top?.pays, a.onWay]).toEqual([7000, null]);
  });
  it('prefers the buyer without a jump and names what that costs', () => {
    const a = ask(1, null);
    expect([a.onWay?.pays, a.costOfWay]).toEqual([6000, 10_000]);
  });
  it('takes the far one when it is where the reader is going', () => {
    expect(ask(1, 4).onWay?.pays).toBe(7000);
  });
});

describe('worth of a haul', () => {
  const ctx = { refineryId: null, methodId: null, fee: 1000, priceOf: (id: string) => (id === 'gold' ? 6000 : null), needs: null, usesOf: () => null, ownedBlueprints: null };
  it('prices what comes out of the refinery minus the fee, and leaves the unpriced out', () => {
    const a = worthOf([{ materialId: 'gold', scu: 100, quality: null }, { materialId: 'iron', scu: 10, quality: null }, { materialId: 'gold', scu: 0, quality: null }], ctx);
    expect(a.rows.map((r) => [r.productId, r.scu, r.advice])).toEqual([['gold', 85, 'sell'], ['iron', a.rows[1].scu, 'unknown']]);
    expect([a.gross, a.net, a.unpriced]).toEqual([510_000, 509_000, 1]);
  });
  it('keeps what the build list lacks, the best quality first', () => {
    const needs = needsOf([{ name: 'Gold', amount: 50, done: false }, { name: 'Gold', amount: 99, done: true }], [{ name: 'Gold (Raw)', qty: 10, unit: 'scu' }, { name: 'Gold', qty: 5, unit: 'pcs' }]);
    expect(needs).toEqual({ wanted: { gold: 50 }, stored: { gold: 10 } });
    const a = worthOf([{ materialId: 'gold', scu: 100, quality: 400 }, { materialId: 'gold', scu: 20, quality: 800 }], { ...ctx, needs });
    expect(a.rows.map((r) => [r.missing, r.advice, r.crafting])).toEqual([[23, 'split', -1], [40, 'keep', 1]]);
  });
  it('tells own blueprints from "not known"', () => {
    const uses = [{ id: 'BP_A', minQuality: 600 }, { id: 'BP_B', minQuality: 1 }];
    const line = [{ materialId: 'gold', scu: 1, quality: 500 }];
    expect(worthOf(line, { ...ctx, usesOf: () => uses }).rows[0].blueprints).toEqual({ total: 2, mine: null, tooLow: 0 });
    expect(worthOf(line, { ...ctx, usesOf: () => uses, ownedBlueprints: new Set(['bp_a']) }).rows[0].blueprints).toEqual({ total: 2, mine: 1, tooLow: 1 });
  });
  it('ranks stations only for what can be refined', () => {
    const gem = MATERIALS.find((m) => m.group === 'gem')!.id;
    expect(rankRefineries([{ materialId: gem, scu: 5, quality: null }], ['arc-l1'], null, () => 1)).toEqual([]);
    const ranked = rankRefineries([{ materialId: 'gold', scu: 100, quality: null }], ['arc-l1', 'hur-l1'], null, () => 10);
    expect(ranked[0].value!).toBeGreaterThanOrEqual(ranked[1].value!);
  });
});

describe('refinery board', () => {
  const at = (h: number) => new Date(NOW + h * H).toISOString();
  const order = (over: Partial<BoardOrder>): BoardOrder => ({ id: 'o', name: 'Order', kind: 'ship', status: 'refining', refineryId: 'arc-l1', methodId: null, refineStartedAt: at(-1), refineMinutes: 120, lines: [], ...over });
  const job = (over: Partial<BoardJob>): BoardJob => ({ id: 'j', sessionId: 's', by: 'Kira', refineryId: 'hur-l1', methodId: null, startedAt: at(-1), minutes: 90, lines: [{ materialId: 'gold', scu: 4 }], done: false, ...over });

  it('sorts ready, running, without time, collected', () => {
    const rows = refineryBoard([order({ id: 'run' }), order({ id: 'open', refineMinutes: 0, refineStartedAt: at(-3) }), order({ id: 'ready', refineStartedAt: at(-5) }), order({ id: 'paid', status: 'paid', refineStartedAt: at(-9) }), order({ id: 'gem', status: 'collected', refineStartedAt: null })], [], [], NOW);
    expect(rows.map((r) => [r.ref, r.state])).toEqual([['ready', 'ready'], ['run', 'running'], ['open', 'open'], ['paid', 'collected']]);
    expect([rows[1].leftMs, rows[1].progress]).toEqual([H, 0.5]);
  });
  it('shows a job once when it is an order and in a session', () => {
    const rows = refineryBoard([order({})], [order({ id: 'shared', refineStartedAt: at(-7) })], [job({ refineryId: 'arc-l1', startedAt: new Date(NOW - H + 10 * 60_000).toISOString() }), job({ id: 'other' })], NOW);
    expect(rows.map((r) => r.origin).sort()).toEqual(['own', 'session', 'shared']);
    expect(byStation(rows).map((g) => g.refineryId)).toEqual(['arc-l1', 'hur-l1']);
  });
});
