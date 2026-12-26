import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALLOWED_RESOURCES, uexId, upstreamUrl } from './allow.ts';

const BASE = 'https://api.uexcorp.uk/2.0';

const url = (query: string): string | null => {
  const params = new URLSearchParams(query);
  const up = upstreamUrl(BASE, params.get('resource') ?? '', params);
  return up.ok ? up.url.toString() : null;
};

test('every request the web app makes goes through unchanged', () => {
  for (const [query, upstream] of [
    ['resource=items&id_category=3', 'items/?id_category=3'],
    ['resource=items_prices&id_item=42', 'items_prices/?id_item=42'],
    ['resource=items_prices&id_terminal=9', 'items_prices/?id_terminal=9'],
    ['resource=vehicles_purchases_prices&id_vehicle=12', 'vehicles_purchases_prices/?id_vehicle=12'],
    ['resource=vehicles_purchases_prices&id_terminal=9', 'vehicles_purchases_prices/?id_terminal=9'],
    ['resource=vehicles_purchases_prices', 'vehicles_purchases_prices/'],
    ...['categories', 'vehicles', 'terminals', 'cities', 'space_stations', 'outposts', 'planets', 'star_systems'].map((r) => [`resource=${r}`, `${r}/`]),
  ]) assert.equal(url(query), `${BASE}/${upstream}`, query);
});

test('user / write / rental resources are refused', () => {
  for (const r of ['user', 'data_submit', 'user_trades', 'vehicles_rentals_prices', 'commodities_prices', '../items', 'constructor', '__proto__', '']) {
    assert.equal(upstreamUrl(BASE, r, new URLSearchParams()).ok, false, r);
    assert.equal(ALLOWED_RESOURCES.has(r), false, r);
  }
});

test('made-up filters never make a new upstream URL', () => {
  const plain = url('resource=terminals');
  for (const q of ['x=1', 'id_star_system=1', 'cb=8231', 'ID=1&evil=<script>']) assert.equal(url(`resource=terminals&${q}`), plain, q);
  assert.equal(url('resource=items_prices&id_item=42&x=1&id_category=2'), `${BASE}/items_prices/?id_item=42`);
});

test('the same question in another spelling is the same upstream URL', () => {
  const plain = url('resource=items_prices&id_item=42&id_terminal=9');
  for (const q of ['id_terminal=9&id_item=42', 'id_item=042&id_terminal=9', 'id_item=42&id_terminal=9&id_item=43', 'id_item=%2042&id_terminal=9']) {
    assert.equal(url(`resource=items_prices&${q}`), plain, q);
  }
});

test('a value that is no id, or a missing filter UEX insists on, costs no upstream call', () => {
  assert.equal(uexId('007'), '7');
  for (const v of ['', 'a', '-1', '1.5', '1,2', '1e3', '12345678', null]) assert.equal(uexId(v), null, String(v));
  assert.equal(url('resource=items_prices&id_item=a%26b'), null);
  assert.equal(url('resource=items_prices'), null);
  assert.equal(url('resource=items&x=1'), null);
});
