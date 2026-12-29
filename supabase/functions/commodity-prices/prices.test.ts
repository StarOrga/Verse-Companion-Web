import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CACHE_SECONDS, MAX_BATCH_IDS, STALE_CACHE_SECONDS, STALE_MAX_SECONDS,TtlCache, UpstreamError, createResolver, normalizeCommodities, normalizePrices, planFor, upstreamFor } from './prices.ts';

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
    system: null, place: null, scuBuy: null, scuSell: null,
  });
});

test('system, place and SCU come from the UEX row; missing or zero values stay null, never guessed', () => {
  const [a, b, c] = normalizePrices(
    [
      { id_commodity: 5, id_terminal: 9, star_system_name: ' Stanton ', planet_name: 'Hurston', space_station_name: 'Everus Harbor', scu_buy: 1200, scu_sell: 0 },
      { id_commodity: 5, id_terminal: 10, star_system_name: 'Pyro', moon_name: 'Ignis', outpost_name: '', planet_name: 'Pyro I' },
      { id_commodity: 5, id_terminal: 11, star_system_name: '', scu_buy: -3 },
    ],
    NOW,
  ).prices;
  assert.deepEqual([a.system, a.place, a.scuBuy, a.scuSell], ['Stanton', 'Everus Harbor', 1200, null]);
  assert.deepEqual([b.system, b.place], ['Pyro', 'Ignis']);
  assert.deepEqual([c.system, c.place, c.scuBuy, c.scuSell], [null, null, null, null]);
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

function harness(data: Record<string, unknown> = {}) {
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
  assert.deepEqual(h.calls, [ALL_URL]);
});

test('batches with other ids share the cached upstream answer; it is read again after the TTL', async () => {
  const h = harness({ [ALL_URL]: ALL });
  const [a, b] = await Promise.all([h.resolve('ids=5'), h.resolve('ids=7')]);
  assert.equal(h.calls.length, 1, 'concurrent misses share one call');
  assert.equal((a.body as Batch).prices.length, 2);
  assert.equal((b.body as Batch).prices.length, 1);
  await h.resolve('ids=9,7');
  assert.equal(h.calls.length, 1);
  // an id nothing is traded for is an empty answer, not an error
  const none = await h.resolve('ids=4242');
  assert.equal(none.status, 200);
  assert.deepEqual([(none.body as Batch).ids, (none.body as Batch).prices], [[4242], []]);
  h.advance(CACHE_SECONDS * 1000 + 1);
  await h.resolve('ids=5');
  assert.equal(h.calls.length, 2);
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
  assert.equal(empty.calls.length, 2, 'not cached');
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
  assert.deepEqual(a, { status: 200, cacheSeconds: CACHE_SECONDS, body: normalizePrices(ALL.slice(0, 2), NOW) });
  assert.equal('ids' in (a.body as object), false);
  assert.deepEqual(await h.resolve('id_commodity=005&x=1'), a);
  // no rows for one commodity stays a 200 with an empty list, as before
  for (let id = 100; id < 150; id++) {
    const empty = await h.resolve(`id_commodity=${id}`);
    assert.deepEqual([empty.status, (empty.body as Batch).prices], [200, []]);
  }
  await h.resolve('ids=7');
  assert.deepEqual(h.calls, [ALL_URL]);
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
  assert.deepEqual(h.calls, [ALL_URL], 'one upstream call for both forms in a cache window');
  // empty or failing upstream: an error, not cached
  const empty = harness({ [ALL_URL]: [] });
  assert.equal((await empty.resolve('list=prices')).status, 502);
  assert.equal((await empty.resolve('list=prices')).status, 502);
  assert.equal(empty.calls.length, 2);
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
  assert.equal(h.calls.length, 0);
  // Another caller fills the cache: from then on nobody is asked, whatever ids are named.
  assert.equal((await h.resolve('list=prices')).status, 200);
  assert.equal((await h.resolve('ids=5', no)).status, 200);
  assert.equal(asked, 1);
  h.advance(CACHE_SECONDS * 1000 + 1);
  const old = await h.resolve('ids=5', no);
  assert.deepEqual([old.status, (old.body as { stale?: boolean }).stale, h.calls.length], [200, true, 1]);
});
