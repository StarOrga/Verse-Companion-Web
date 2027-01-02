import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CACHE_SECONDS, MAX_BATCH_IDS, PLACES_CACHE_SECONDS, PLACES_STALE_MAX_SECONDS, STALE_CACHE_SECONDS, STALE_MAX_SECONDS, TtlCache, UpstreamError,
  createResolver, normalizeCommodities, normalizePrices, planFor, upstreamFor, withPlaces,
} from './prices.ts';
import { indexTerminals } from './places.ts';

const BASE = 'https://api.uexcorp.uk/2.0';
const NOW = new Date('2026-11-07T12:00:00.000Z');

test('price rows carry source, fetch time and the real UEX date_modified as ISO', () => {
  const body = normalizePrices(
    [{ id_commodity: 5, id_terminal: 9, commodity_name: 'Agricium', terminal_name: 'TDD Area 18', price_buy: 0, price_sell: 2750.5, price_sell_avg: 2600, date_modified: 1762500000 }],
    NOW,
  );
  assert.equal(body.source, 'uex');
  assert.equal(body.fetchedAt, NOW.toISOString());
  assert.deepEqual(body.prices[0], {
    commodityId: 5, commodity: 'Agricium', terminalId: 9, terminal: 'TDD Area 18',
    buy: null, sell: 2750.5, buyAvg: null, sellAvg: 2600, updatedAt: new Date(1762500000 * 1000).toISOString(),
    system: null, place: null, scuBuy: null, scuSell: null, boxes: null,
  });
});

test('SCU and box sizes come from the UEX row; missing or zero values stay null, never guessed', () => {
  const [a, b] = normalizePrices(
    [
      { id_commodity: 5, id_terminal: 9, scu_buy: 1200, scu_sell: 0, container_sizes: '8,1,2,4,8' },
      { id_commodity: 5, id_terminal: 11, scu_buy: -3, container_sizes: '' },
    ],
    NOW,
  ).prices;
  assert.deepEqual([a.scuBuy, a.scuSell, a.boxes], [1200, null, [1, 2, 4, 8]]);
  assert.deepEqual([b.scuBuy, b.scuSell, b.boxes], [null, null, null]);
});

test('system and place come from the terminal list: the price rows of UEX name none (#1344)', () => {
  const body = normalizePrices([{ id_commodity: 5, id_terminal: 12 }, { id_commodity: 5, id_terminal: 99 }], NOW);
  assert.deepEqual(body.prices.map((p) => [p.system, p.place]), [[null, null], [null, null]]);
  const placed = withPlaces(body, indexTerminals([{ id: 12, star_system_name: 'Stanton', planet_name: 'ArcCorp', city_name: 'Area 18' }]));
  assert.deepEqual(placed.prices.map((p) => [p.system, p.place]), [['Stanton', 'Area 18'], [null, null]], 'an unknown terminal stays without a place');
});

test('missing timestamp stays null, malformed rows are dropped', () => {
  const body = normalizePrices([{ id_commodity: 1, id_terminal: 2 }, { id_terminal: 3 }, null], NOW);
  assert.equal(body.prices.length, 1);
  assert.equal(body.prices[0].updatedAt, null);
  assert.deepEqual(normalizePrices('x', NOW).prices, []);
});

test('commodity list is sorted and filtered', () => {
  assert.deepEqual(normalizeCommodities([{ id: 2, name: 'Zinc' }, { id: 1, name: 'Agricium' }, { id: 3 }]), [
    { id: 1, name: 'Agricium' }, { id: 2, name: 'Zinc' },
  ]);
});

test('only the supported query shapes reach upstream', () => {
  assert.equal(upstreamFor(BASE, new URLSearchParams('id_commodity=12'))?.toString(), ALL_URL);
  assert.equal(upstreamFor(BASE, new URLSearchParams('list=commodities'))?.toString(), `${BASE}/commodities/`);
  for (const q of ['', 'id_commodity=abc', 'id_commodity=1;2', 'resource=user', 'id_terminal=4', 'list=users']) {
    assert.equal(upstreamFor(BASE, new URLSearchParams(q)), null, q);
  }
});

test('cache serves within TTL and expires after', () => {
  const c = new TtlCache<string>(1000);
  c.set('k', 'v', 0);
  assert.equal(c.get('k', 999), 'v');
  assert.equal(c.get('k', 1001), undefined);
});

// --- the request logic (index.ts only adds HTTP around it) -------------------------------------------

const row = (id_commodity: number, id_terminal: number, price_sell: number) => ({
  id_commodity, id_terminal, commodity_name: `C${id_commodity}`, terminal_name: `T${id_terminal}`, price_sell, date_modified: 1762500000,
});
const ALL = [row(5, 1, 100), row(5, 2, 120), row(7, 1, 30), row(9, 3, 55)];
const ALL_URL = `${BASE}/commodities_prices_all/`;
const TERMINALS_URL = `${BASE}/terminals/`;
const TERMINALS = [
  { id: 1, id_star_system: 68, id_orbit: 4, star_system_name: 'Stanton', planet_name: 'ArcCorp', orbit_name: 'ArcCorp', city_name: 'Area 18', max_container_size: 32, is_auto_load: 1, is_available_live: 1 },
  { id: 2, id_star_system: 68, id_orbit: 190, star_system_name: 'Stanton', planet_name: 'MicroTech', orbit_name: 'MicroTech', space_station_name: 'Port Tressler', max_container_size: 0, is_available_live: 0 },
  { id: 3, id_star_system: 64, id_orbit: 242, star_system_name: 'Pyro', planet_name: 'Bloom', orbit_name: 'Bloom', outpost_name: 'Seer', is_available_live: 1 },
];
/** UEX as it answers today: every harness knows the terminals unless a test takes them away. */
const WITH_TERMINALS = { [TERMINALS_URL]: TERMINALS };
/** The price calls a harness made; the places have their own cache and their own tests. */
const priceCalls = (calls: readonly string[]) => calls.filter((c) => c !== TERMINALS_URL);

function harness(given: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = Object.assign(given, { ...WITH_TERMINALS, ...given });
  const calls: string[] = [];
  let nowMs = NOW.getTime();
  const resolve = createResolver({
    base: BASE,
    cache: new TtlCache<unknown>(CACHE_SECONDS * 1000),
    now: () => new Date(nowMs),
    fetchData: (url) => {
      calls.push(url);
      const hit = data[url];
      return hit instanceof Error ? Promise.reject(hit) : Promise.resolve(hit);
    },
  });
  return {
    calls,
    resolve: (q: string, mayCall?: () => boolean) => resolve(new URLSearchParams(q), mayCall),
    advance: (ms: number) => {
      nowMs += ms;
    },
  };
}
type Batch = { source: string; fetchedAt: string; ids: number[]; prices: { commodityId: number; terminal: string; sell: number }[] };

test('a list of ids is answered in one response from ONE upstream call, in the batch shape', async () => {
  const h = harness({ [ALL_URL]: ALL });
  const a = await h.resolve('ids=9,5,5');
  assert.equal(a.status, 200);
  assert.equal(a.cacheSeconds, CACHE_SECONDS);
  const body = a.body as Batch;
  assert.equal(body.source, 'uex');
  assert.equal(body.fetchedAt, NOW.toISOString());
  assert.deepEqual(body.ids, [5, 9]);
  assert.deepEqual(body.prices.map((p) => [p.commodityId, p.terminal, p.sell]), [[5, 'T1', 100], [5, 'T2', 120], [9, 'T3', 55]]);
  assert.deepEqual(priceCalls(h.calls), [ALL_URL]);
});

test('batches with other ids share the cached upstream answer; it is read again after the TTL', async () => {
  const h = harness({ [ALL_URL]: ALL });
  const [a, b] = await Promise.all([h.resolve('ids=5'), h.resolve('ids=7')]);
  assert.equal(priceCalls(h.calls).length, 1, 'concurrent misses share one call');
  assert.equal((a.body as Batch).prices.length, 2);
  assert.equal((b.body as Batch).prices.length, 1);
  await h.resolve('ids=9,7');
  assert.equal(priceCalls(h.calls).length, 1);
  // an id nothing is traded for is an empty answer, not an error
  const none = await h.resolve('ids=4242');
  assert.equal(none.status, 200);
  assert.deepEqual([(none.body as Batch).ids, (none.body as Batch).prices], [[4242], []]);
  h.advance(CACHE_SECONDS * 1000 + 1);
  await h.resolve('ids=5');
  assert.equal(priceCalls(h.calls).length, 2);
});

test('an oversized or malformed id list is refused before any upstream call', async () => {
  const h = harness({ [ALL_URL]: ALL });
  const max = Array.from({ length: MAX_BATCH_IDS }, (_, i) => i + 1).join(',');
  assert.equal((await h.resolve(`ids=${max}`)).status, 200);
  h.calls.length = 0;
  for (const q of [`ids=${max},${MAX_BATCH_IDS + 1}`, 'ids=', 'ids=1,,2', 'ids=1,abc', 'ids=1;2', 'ids=-1', 'ids=1234567', 'ids=all']) {
    const a = await h.resolve(q);
    assert.equal(a.status, 400, q);
    assert.equal(a.cacheSeconds, 0, q);
    assert.equal(typeof (a.body as { error: string }).error, 'string', q);
  }
  // a broken ids list is never rescued by a valid id_commodity next to it
  assert.equal((await h.resolve('ids=x&id_commodity=5')).status, 400);
  assert.deepEqual(h.calls, []);
  // duplicates do not count against the limit
  assert.equal(planFor(BASE, new URLSearchParams(`ids=${max},1,2,3`)).kind, 'batch');
});

test('an empty or failing full price list is an error, never a cached "nothing is traded"', async () => {
  const empty = harness({ [ALL_URL]: [] });
  assert.equal((await empty.resolve('ids=5')).status, 502);
  assert.equal((await empty.resolve('ids=5')).status, 502);
  assert.equal(priceCalls(empty.calls).length, 2, 'not cached');
  const down = harness({ [ALL_URL]: new UpstreamError('upstream timeout', 504) });
  assert.deepEqual(await down.resolve('ids=5'), { status: 504, body: { error: 'upstream timeout' }, cacheSeconds: 0 });
});

test('when UEX fails after the TTL, the last good prices are served marked stale and cached briefly', async () => {
  const data: Record<string, unknown> = { [ALL_URL]: ALL };
  const h = harness(data);
  assert.equal((await h.resolve('list=prices')).status, 200);
  h.advance(CACHE_SECONDS * 1000 + 1);
  data[ALL_URL] = new UpstreamError('upstream timeout', 504);
  for (const q of ['list=prices', 'ids=5']) {
    const a = await h.resolve(q);
    assert.equal(a.status, 200, q);
    assert.equal(a.cacheSeconds, STALE_CACHE_SECONDS, q);
    const body = a.body as Batch & { stale?: boolean };
    assert.equal(body.stale, true, q);
    assert.equal(body.fetchedAt, NOW.toISOString(), 'the old fetch time, never a fresh one');
  }
  assert.equal(((await h.resolve('ids=5')).body as Batch).prices.length, 2);
  // an empty upstream list falls back the same way
  data[ALL_URL] = [];
  assert.equal(((await h.resolve('ids=7')).body as { stale?: boolean }).stale, true);
  // once UEX answers again the fresh list replaces it, without the mark
  data[ALL_URL] = ALL.slice(0, 1);
  const fresh = await h.resolve('list=prices');
  assert.equal(fresh.cacheSeconds, CACHE_SECONDS);
  assert.equal((fresh.body as { stale?: boolean }).stale, undefined);
  assert.equal((fresh.body as Batch).prices.length, 1);
});

test('stale prices are served for STALE_MAX_SECONDS at most, then the failure shows', async () => {
  const data: Record<string, unknown> = { [ALL_URL]: ALL };
  const h = harness(data);
  await h.resolve('ids=5');
  data[ALL_URL] = new UpstreamError('upstream error', 502);
  h.advance(STALE_MAX_SECONDS * 1000 + 1);
  assert.deepEqual(await h.resolve('ids=5'), { status: 502, body: { error: 'upstream error' }, cacheSeconds: 0 });
});

test('the single-id form keeps its body (no ids) and shares the one upstream call, whatever id it names', async () => {
  const h = harness({ [ALL_URL]: ALL });
  const a = await h.resolve('id_commodity=5');
  assert.deepEqual(a, { status: 200, cacheSeconds: CACHE_SECONDS, body: withPlaces(normalizePrices(ALL.slice(0, 2), NOW), indexTerminals(TERMINALS)) });
  assert.equal('ids' in (a.body as object), false);
  assert.deepEqual(await h.resolve('id_commodity=005&x=1'), a);
  // no rows for one commodity stays a 200 with an empty list, as before
  for (let id = 100; id < 150; id++) {
    const empty = await h.resolve(`id_commodity=${id}`);
    assert.deepEqual([empty.status, (empty.body as Batch).prices], [200, []]);
  }
  await h.resolve('ids=7');
  assert.deepEqual(priceCalls(h.calls), [ALL_URL]);
});

test('list=prices answers every price in one response, marked scope all, sharing the batch upstream call', async () => {
  assert.equal(upstreamFor(BASE, new URLSearchParams('list=prices'))?.toString(), ALL_URL);
  const h = harness({ [ALL_URL]: ALL });
  const a = await h.resolve('list=prices');
  assert.equal(a.status, 200);
  assert.equal(a.cacheSeconds, CACHE_SECONDS);
  const body = a.body as Batch & { scope: string };
  assert.equal(body.scope, 'all');
  assert.equal('ids' in body, false);
  assert.equal(body.prices.length, ALL.length);
  await h.resolve('ids=5');
  await h.resolve('list=prices');
  assert.deepEqual(priceCalls(h.calls), [ALL_URL], 'one upstream call for both forms in a cache window');
  // empty or failing upstream: an error, not cached
  const empty = harness({ [ALL_URL]: [] });
  assert.equal((await empty.resolve('list=prices')).status, 502);
  assert.equal((await empty.resolve('list=prices')).status, 502);
  assert.equal(priceCalls(empty.calls).length, 2);
  const down = harness({ [ALL_URL]: new UpstreamError('upstream timeout', 504) });
  assert.deepEqual(await down.resolve('list=prices'), { status: 504, body: { error: 'upstream timeout' }, cacheSeconds: 0 });
});

test('list=commodities is unchanged and wins over the other parameters', async () => {
  const url = `${BASE}/commodities/`;
  const h = harness({ [url]: [{ id: 2, name: 'Zinc' }, { id: 1, name: 'Agricium' }] });
  const a = await h.resolve('list=commodities&ids=1,2');
  assert.deepEqual(a, {
    status: 200,
    cacheSeconds: CACHE_SECONDS,
    body: { source: 'uex', fetchedAt: NOW.toISOString(), cacheSeconds: CACHE_SECONDS, commodities: [{ id: 1, name: 'Agricium' }, { id: 2, name: 'Zinc' }] },
  });
  await h.resolve('list=commodities');
  assert.deepEqual(h.calls, [url]);
  assert.equal((await h.resolve('list=users')).status, 400);
});

test('the caller limit is asked only for an upstream call; refused = stale prices if any, else 429', async () => {
  const h = harness({ [ALL_URL]: ALL });
  let asked = 0;
  const no = () => { asked++; return false; };
  assert.deepEqual(await h.resolve('list=prices', no), { status: 429, body: { error: 'rate_limited' }, cacheSeconds: 0 });
  assert.deepEqual(priceCalls(h.calls), []);
  // Another caller fills the cache: from then on nobody is asked, whatever ids are named.
  assert.equal((await h.resolve('list=prices')).status, 200);
  assert.equal((await h.resolve('ids=5', no)).status, 200);
  assert.equal(asked, 1);
  h.advance(CACHE_SECONDS * 1000 + 1);
  const old = await h.resolve('ids=5', no);
  assert.deepEqual([old.status, (old.body as { stale?: boolean }).stale, priceCalls(h.calls).length], [200, true, 1]);
});

// --- places: terminals, distances, jump points ------------------------------------------------------

test('every form names system and place, list=prices also the terminals with their largest box', async () => {
  const h = harness({ [ALL_URL]: ALL });
  const all = (await h.resolve('list=prices')).body as { prices: { terminalId: number; system: string; place: string }[]; terminals: unknown[] };
  assert.deepEqual(all.prices.map((p) => [p.terminalId, p.system, p.place]), [
    [1, 'Stanton', 'Area 18'], [2, 'Stanton', 'Port Tressler'], [1, 'Stanton', 'Area 18'], [3, 'Pyro', 'Seer'],
  ]);
  assert.deepEqual(all.terminals, [
    { id: 1, system: 'Stanton', place: 'Area 18', planet: 'ArcCorp', moon: null, orbitId: 4, orbit: 'ArcCorp', maxBox: 32, autoLoad: true, available: true },
    { id: 2, system: 'Stanton', place: 'Port Tressler', planet: 'MicroTech', moon: null, orbitId: 190, orbit: 'MicroTech', maxBox: null, autoLoad: false, available: false },
    { id: 3, system: 'Pyro', place: 'Seer', planet: 'Bloom', moon: null, orbitId: 242, orbit: 'Bloom', maxBox: null, autoLoad: false, available: true },
  ]);
  const one = (await h.resolve('id_commodity=9')).body as { prices: { place: string }[] };
  assert.equal(one.prices[0].place, 'Seer');
  assert.equal('terminals' in one, false);
});

test('the terminal list is kept for hours and asked once for many price windows', async () => {
  const h = harness({ [ALL_URL]: ALL });
  for (let i = 0; i < 5; i++) {
    await h.resolve('list=prices');
    h.advance(CACHE_SECONDS * 1000 + 1);
  }
  assert.equal(h.calls.filter((c) => c === TERMINALS_URL).length, 1);
  assert.equal(priceCalls(h.calls).length, 5);
  h.advance(PLACES_CACHE_SECONDS * 1000);
  await h.resolve('list=prices');
  assert.equal(h.calls.filter((c) => c === TERMINALS_URL).length, 2);
});

test('without the terminal list the prices still answer, kept briefly; the failure is not asked again by every request', async () => {
  const data: Record<string, unknown> = { [ALL_URL]: ALL, [TERMINALS_URL]: new UpstreamError('upstream timeout', 504) };
  const h = harness(data);
  const a = await h.resolve('list=prices');
  assert.equal(a.status, 200);
  assert.equal(a.cacheSeconds, STALE_CACHE_SECONDS);
  assert.deepEqual((a.body as { terminals: unknown[] }).terminals, []);
  assert.equal((a.body as { prices: { system: string | null }[] }).prices[0].system, null);
  await h.resolve('ids=5');
  assert.equal(h.calls.filter((c) => c === TERMINALS_URL).length, 1, 'left alone for a minute');
  data[TERMINALS_URL] = TERMINALS;
  h.advance(STALE_CACHE_SECONDS * 1000 + 1);
  const b = await h.resolve('list=prices');
  assert.equal(b.cacheSeconds, CACHE_SECONDS);
  assert.equal((b.body as { prices: { system: string | null }[] }).prices[0].system, 'Stanton');
});

test('a terminal list that stops answering stays good for a week, then the places go', async () => {
  const data: Record<string, unknown> = { [ALL_URL]: ALL };
  const h = harness(data);
  await h.resolve('list=prices');
  data[TERMINALS_URL] = [];
  const systemNow = async () => ((await h.resolve('list=prices')).body as { prices: { system: string | null }[] }).prices[0].system;
  h.advance(PLACES_CACHE_SECONDS * 1000 + 1);
  assert.equal(await systemNow(), 'Stanton');
  h.advance(PLACES_STALE_MAX_SECONDS * 1000);
  assert.equal(await systemNow(), null);
});

const dist = (from: number, to: number, distance: string, over: Record<string, unknown> = {}) => ({
  id_star_system_origin: 68, id_star_system_destination: 68, id_orbit_origin: from, id_orbit_destination: to, distance, game_version: '5.0.0', date_modified: 1798303312, ...over,
});
const D68 = `${BASE}/orbits_distances/?id_star_system=68`;
const D64 = `${BASE}/orbits_distances/?id_star_system=64`;
const JUMPS = `${BASE}/jump_points/`;
const PLACES = {
  [D68]: [dist(4, 190, '59'), dist(190, 4, '59'), dist(4, 360, '17'), dist(4, 777, '3'), dist(4, 242, '77', { id_star_system_destination: 64 })],
  [D64]: [dist(398, 242, '60', { id_star_system_origin: 64, id_star_system_destination: 64, game_version: '4.7.1', date_modified: null })],
  [JUMPS]: [{ id_orbit_origin: 360, id_orbit_destination: 398, star_system_origin_name: 'Stanton', star_system_destination_name: 'Pyro' }],
};

test('list=distances answers each pair of trading orbits once, with the gateways and the patch of the figure', async () => {
  const live = TERMINALS.map((t) => ({ ...t, is_available_live: 1 }));
  const h = harness({ [ALL_URL]: ALL, [TERMINALS_URL]: live, ...PLACES });
  const a = await h.resolve('list=distances');
  assert.equal(a.status, 200);
  assert.equal(a.cacheSeconds, PLACES_CACHE_SECONDS);
  assert.deepEqual(a.body, {
    source: 'uex',
    fetchedAt: NOW.toISOString(),
    cacheSeconds: PLACES_CACHE_SECONDS,
    orbits: [{ id: 4, name: 'ArcCorp', system: 'Stanton' }, { id: 190, name: 'MicroTech', system: 'Stanton' }, { id: 242, name: 'Bloom', system: 'Pyro' }],
    versions: ['4.7.1', '5.0.0'],
    legs: [[242, 398, 60, 0, 0], [4, 190, 59, 1, 1798303312], [4, 360, 17, 1, 1798303312]],
    jumps: [{ from: 'Stanton', to: 'Pyro', exit: 360, entry: 398 }],
  });
  const before = h.calls.length;
  await h.resolve('list=distances');
  await h.resolve('list=prices');
  assert.equal(h.calls.length, before, 'prices and places come from the caches');
});

test('list=distances: an orbit whose only terminal is gone is no stop any more', async () => {
  const h = harness({ [ALL_URL]: ALL, ...PLACES });
  const body = (await h.resolve('list=distances')).body as { orbits: { id: number }[]; legs: number[][] };
  assert.deepEqual(body.orbits.map((o) => o.id), [4, 242]);
  assert.equal(body.legs.some((l) => l.includes(190)), false);
});

test('list=distances: a missing star system shortens the cache, no distance at all is a failure', async () => {
  const part = harness({ [ALL_URL]: ALL, [D68]: PLACES[D68], [JUMPS]: PLACES[JUMPS], [D64]: new UpstreamError('upstream timeout', 504) });
  const a = await part.resolve('list=distances');
  assert.deepEqual([a.status, a.cacheSeconds], [200, CACHE_SECONDS]);
  const none = harness({ [ALL_URL]: ALL });
  assert.deepEqual(await none.resolve('list=distances'), { status: 502, body: { error: 'upstream returned no distances' }, cacheSeconds: 0 });
  const lost = harness({ [ALL_URL]: ALL, [TERMINALS_URL]: [] });
  assert.equal((await lost.resolve('list=distances')).status, 502);
});
