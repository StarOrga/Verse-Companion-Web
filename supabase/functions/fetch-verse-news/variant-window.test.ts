// Tests for variant-window.ts. Runs under both `deno test` (Edge parity) and
// Node 24's built-in runner + type stripping:
//   node --test variant-window.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VARIANT_LIGHT_COLUMNS, loadVariantThumbs, loadVariantWindow, type VariantRow } from './variant-window.ts';

interface Row {
  image_id: string;
  source_url: string;
  preview_url: string;
  thumb: string | null;
  width: number | null;
  height: number | null;
  variant_group: string | null;
  variant_role: string;
}

/** A fake of the supabase-js builder over an in-memory table; records every select. */
function fakeClient(table: Row[], fail: Partial<Record<'window' | 'unsigned' | 'thumbs', string>> = {}) {
  const selects: string[] = [];
  const client = {
    from(_t: 'verse_wallpapers') {
      let cols = '';
      let rows = [...table];
      let limit = Infinity;
      const q = {
        select(c: string) {
          cols = c;
          selects.push(c);
          return q;
        },
        order() {
          return q;
        },
        limit(n: number) {
          limit = n;
          return q;
        },
        in(col: keyof Row, values: string[]) {
          rows = rows.filter((r) => values.includes(r[col] as string));
          return q;
        },
        is(col: keyof Row, v: null) {
          rows = rows.filter((r) => r[col] === v);
          return q;
        },
        then(resolve: (v: unknown) => unknown) {
          const which = cols === VARIANT_LIGHT_COLUMNS ? 'window' : cols === 'image_id' ? 'unsigned' : 'thumbs';
          if (fail[which]) return Promise.resolve({ data: null, error: { message: fail[which] } }).then(resolve);
          const names = cols.split(',').map((s) => s.trim());
          const data = rows.slice(0, limit).map((r) => Object.fromEntries(names.map((n) => [n, r[n as keyof Row]])));
          return Promise.resolve({ data, error: null }).then(resolve);
        },
      };
      return q;
    },
  };
  return { client, selects };
}

function row(id: string, thumb: string | null): Row {
  return {
    image_id: id,
    source_url: `https://cdn/${id}.jpg`,
    preview_url: `https://cdn/${id}-p.jpg`,
    thumb,
    width: 3840,
    height: 2160,
    variant_group: null,
    variant_role: 'single',
  };
}

test('the window read never asks for the thumbnails', async () => {
  const { client, selects } = fakeClient([row('a', 'v1:big'), row('b', null), row('c', 'v1:big')]);
  const got = await loadVariantWindow(client, 120);
  assert.ok('rows' in got);
  assert.ok(selects.every((s) => !/\bthumb\b/.test(s)), `selected: ${selects.join(' | ')}`);
  assert.deepEqual(
    got.rows.map((r) => [r.image_id, r.signed, r.thumb]),
    [['a', true, null], ['b', false, null], ['c', true, null]],
  );
});

test('the window honours the limit', async () => {
  const { client } = fakeClient([row('a', 'x'), row('b', 'x'), row('c', 'x')]);
  const got = await loadVariantWindow(client, 2);
  assert.ok('rows' in got);
  assert.equal(got.rows.length, 2);
});

test('an empty gallery needs one read only', async () => {
  const { client, selects } = fakeClient([]);
  assert.deepEqual(await loadVariantWindow(client, 120), { rows: [] });
  assert.equal(selects.length, 1);
});

test('a failed read is reported, not turned into "nothing signed"', async () => {
  for (const which of ['window', 'unsigned'] as const) {
    const { client } = fakeClient([row('a', 'x')], { [which]: 'boom' });
    assert.deepEqual(await loadVariantWindow(client, 120), { error: 'boom' });
  }
});

test('thumbnails are fetched only for signed rows that lack them', async () => {
  const { client, selects } = fakeClient([row('a', 'A'), row('b', null), row('c', 'C')]);
  const got = await loadVariantWindow(client, 120);
  assert.ok('rows' in got);
  const rows: VariantRow[] = got.rows;
  rows[1].thumb = 'B-fresh'; // set by the backfill
  rows[1].signed = true;
  assert.equal(await loadVariantThumbs(client, rows), true);
  assert.deepEqual(rows.map((r) => r.thumb), ['A', 'B-fresh', 'C']);
  assert.equal(selects.at(-1), 'image_id, thumb');
});

test('no thumbnail read when every signed row already holds one', async () => {
  const { client, selects } = fakeClient([row('a', 'A')]);
  const rows: VariantRow[] = [{ ...row('a', 'A'), signed: true }];
  assert.equal(await loadVariantThumbs(client, rows), true);
  assert.equal(selects.length, 0);
});

test('a half-loaded set refuses the regroup', async () => {
  // 'b' left the table between the two reads.
  const { client } = fakeClient([row('a', 'A')]);
  const rows: VariantRow[] = [
    { ...row('a', null), signed: true },
    { ...row('b', null), signed: true },
  ];
  assert.equal(await loadVariantThumbs(client, rows), false);
  const failing = fakeClient([row('a', 'A')], { thumbs: 'boom' });
  assert.equal(await loadVariantThumbs(failing.client, [{ ...row('a', null), signed: true }]), false);
});
