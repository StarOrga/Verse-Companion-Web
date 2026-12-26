// node --test supabase/functions/ingest-catalog/_port-row.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PORT_CONFLICT, isMissingTransformColumn, portRows, sanitizePortRow, writePorts } from './_port-row.ts';

const port = (index, extra = {}) => ({
  build_id: 'b', parent_class_name: 'AEGS_Gladius', parent_kind: 'ship', port_name: `hp_${index}`, port_index: index, ...extra,
});
const KEY = PORT_CONFLICT.split(',');

/** A codex_item_ports stand-in; `unique` = the 20261226230000 index exists. */
function fakeTable({ unique = true, transform = true } = {}) {
  const stored = [];
  const refuse = (rows) => (!transform && rows.some((r) => 'position' in r)
    ? { code: 'PGRST204', message: "Could not find the 'position' column of 'codex_item_ports'" } : null);
  const table = () => ({
    async upsert(rows, { onConflict }) {
      if (!unique) return { error: { code: '42P10', message: 'no unique or exclusion constraint' } };
      assert.equal(onConflict, PORT_CONFLICT);
      const error = refuse(rows);
      if (error) return { error };
      for (const row of rows) {
        const at = stored.findIndex((s) => KEY.every((k) => s[k] === row[k]));
        if (at < 0) stored.push(row); else stored[at] = row;
      }
      return { error: null };
    },
    async insert(rows) {
      const error = refuse(rows);
      if (!error) stored.push(...rows);
      return { error };
    },
  });
  return { table, stored };
}

describe('writePorts', () => {
  it('a slice sent twice leaves every hardpoint once', async () => {
    const db = fakeTable();
    const slice = [port(0), port(1), port(0, { parent_kind: 'component' })];
    assert.deepEqual(await writePorts(db.table, slice), { inserted: 3 });
    assert.deepEqual(await writePorts(db.table, slice), { inserted: 3 });
    assert.equal(db.stored.length, 3);
  });
  it('still writes where the unique index is not applied yet', async () => {
    const db = fakeTable({ unique: false });
    assert.deepEqual(await writePorts(db.table, [port(0)]), { inserted: 1 });
    assert.equal(db.stored.length, 1);
  });
  it('drops the coordinates where their columns are missing, with and without the index', async () => {
    for (const unique of [true, false]) {
      const db = fakeTable({ unique, transform: false });
      const res = await writePorts(db.table, [port(0, { position: [1, 2, 3] })]);
      assert.deepEqual(res, { inserted: 1, degraded: 'no_transform_columns' });
      assert.equal('position' in db.stored[0], false);
    }
  });
  it('throws any other database error', async () => {
    const error = { code: '57014', message: 'canceling statement due to statement timeout' };
    await assert.rejects(writePorts(() => ({ upsert: async () => ({ error }), insert: async () => ({ error: null }) }), [port(0)]),
      (e) => e === error);
  });
});

describe('portRows', () => {
  it('keeps one row per key, the last one, and never merges different parents', () => {
    const out = portRows([port(0), port(0, { port_name: 'new' }), port(0, { parent_class_name: 'Other' }), port(0, { parent_kind: 'weapon' })]);
    assert.equal(out.length, 3);
    assert.equal(out[0].port_name, 'new');
  });
  it('a row without port_index gets the column default', () => {
    assert.equal(portRows([port(undefined)])[0].port_index, 0);
  });
  it('drops unknown fields', () => {
    assert.equal('junk' in sanitizePortRow({ ...port(0), junk: 1 }), false);
  });
});

it('isMissingTransformColumn only answers to the coordinate columns', () => {
  assert.equal(isMissingTransformColumn({ code: '42703', message: 'column "rotation" does not exist' }), true);
  assert.equal(isMissingTransformColumn({ code: '42703', message: 'column "flags" does not exist' }), false);
});
