import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHECK_EVERY_MS, MINEABLE, REST_MS, type PlacesTable, type Stored, createPlaces, mapPlaces, readTable } from './places.ts';

const layer = (min: number, max: number, steps: number[], extra = {}) => ({
  is_current: true, min_percentage: min, max_percentage: max, quality_quantized_values: steps, relative_probability: 0.18, group_probability: 0.15, ...extra,
});
const rock = (label: string, materials: unknown[], providers = ['HPP_Lagrange_B'], key = `Rock_${label}`) => ({ key, label, provider_names: providers, materials });
const place = (name: string, resources: unknown[], extra = {}) => ({
  uuid: '9320ba84-f110-4589-907f-e85d76e05c44', display_name: name, system: 'Stanton System', type: 'LagrangePoint', parent_name: 'Stanton', parent_type: 'Star', areas: null, resources, ...extra,
});

test('the same rocks at several places become one row, an orbit name reads like in the game', () => {
  const gold = () => [rock('Gold', [layer(28.3, 78.3, [264, 553]), layer(5.7, 11.7, [1000])])];
  const rows = mapPlaces('gold', [place('MIC L3', gold()), place('ARC L5', gold())]);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].names, ['ARC-L5', 'MIC-L3']);
  assert.deepEqual(rows[0].rocks[0], { share: 0.18, of: 'gold', main: true, layers: [{ min: 28.3, max: 78.3, steps: [264, 553] }, { min: 5.7, max: 11.7, steps: [1000] }] });
  assert.equal(rows[0].system, 'Stanton');
  assert.equal(rows[0].parent, '');
});

test('a surface keeps its own row, a trace in another rock is not the main ore, old layers are left out', () => {
  const trace = [rock('Iron', [layer(1, 2, [300]), layer(50, 60, [1000], { is_current: false })], ['Surface_A'])];
  const rows = mapPlaces('gold', [place('Daymar', trace, { parent_type: 'Planet', parent_name: 'Crusader' }), place('Yela', trace, { parent_type: 'Planet', parent_name: 'Crusader' })]);
  assert.deepEqual(rows.map((r) => [r.names, r.parent, r.setting]), [[['Daymar'], 'Crusader', 'surface'], [['Yela'], 'Crusader', 'surface']]);
  assert.deepEqual(rows[0].rocks, [{ share: 0.18, of: 'iron', main: false, layers: [{ min: 1, max: 2, steps: [300] }] }]);
});

test('the Aaron Halo is named once, not at every mining base', () => {
  const halo = [rock('Gold', [layer(1, 2, [300])], ['HPP_AaronHalo'])];
  const rows = mapPlaces('gold', [place('Stanton', halo, { type: 'Star' }), place('Base 7', halo)]);
  assert.deepEqual(rows.map((r) => r.names), [['Aaron Halo']]);
});

const answers = (path: string) => {
  if (path === 'game-versions/default') return { code: '5.0.0-LIVE.1' };
  if (path.startsWith('locations/')) return { resources: [{ resources: [{ label: 'Gold', signature: 3585, clustering: { min_size: 2, max_size: 4 } }] }] };
  return path === 'commodities/gold-ore' ? { resistance: 0.5, instability: 550, locations: [place('ARC L5', [rock('Gold', [layer(28, 78, [264])])])] } : { resistance: 0, instability: 0, locations: [] };
};

test('the table asks once per material and for as few places as show every signal', async () => {
  const asked: string[] = [];
  const table = await readTable((p) => (asked.push(p), Promise.resolve(answers(p))), '5.0.0-LIVE.1');
  assert.equal(asked.length, MINEABLE.length + 1);
  assert.equal(table.gameVersion, '5.0.0-LIVE.1');
  assert.deepEqual(table.signals, { gold: { signal: 3585, cluster: [2, 4] } });
  assert.equal(table.materials['gold'].resistance, 0.5);
});

test('an answer without any place is a failure, never an empty table', async () => {
  await assert.rejects(readTable(() => Promise.resolve({ locations: [] }), 'x'), /no places/);
});

function bench(stored: Stored | null, ask = (p: string): Promise<unknown> => Promise.resolve(answers(p))) {
  const state = { stored, writes: 0, asked: [] as string[], now: 1_000_000_000_000 };
  const get = createPlaces({
    ask: (p) => (state.asked.push(p), ask(p)),
    store: { read: () => Promise.resolve(state.stored), write: (v) => ((state.stored = v), state.writes++, Promise.resolve()) },
    now: () => state.now,
  });
  return { state, get };
}
const table = (gameVersion: string) => ({ gameVersion, materials: {}, signals: {} }) as PlacesTable;

test('a copy checked today costs no request, an older one costs one while the version stands', async () => {
  const { state, get } = bench({ table: table('5.0.0-LIVE.1'), checkedAt: 1_000_000_000_000 - 1000 });
  await get();
  assert.deepEqual(state.asked, []);
  state.now += CHECK_EVERY_MS;
  const r = await get();
  assert.deepEqual(state.asked, ['game-versions/default']);
  assert.equal(r.checkedAt, state.now);
  assert.equal(state.writes, 1);
});

test('a new game version reads the whole table, requests that arrive together share it', async () => {
  const { state, get } = bench({ table: table('4.10.3'), checkedAt: 0 });
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a, b);
  assert.equal(a.table.gameVersion, '5.0.0-LIVE.1');
  assert.equal(state.asked.filter((p) => p === 'game-versions/default').length, 1);
});

test('the wiki down: the old copy with its old date, and the wiki is left alone for a while', async () => {
  const { state, get } = bench({ table: table('4.10.3'), checkedAt: 5 }, () => Promise.reject(new Error('down')));
  assert.equal((await get()).checkedAt, 5);
  assert.equal((await get()).checkedAt, 5);
  assert.equal(state.asked.length, 1);
  state.now += REST_MS;
  await get();
  assert.equal(state.asked.length, 2);
});

test('the wiki down and no copy: an error, not an empty table', async () => {
  const { get } = bench(null, () => Promise.reject(new Error('down')));
  await assert.rejects(get(), /down/);
  await assert.rejects(get(), /resting/);
});
