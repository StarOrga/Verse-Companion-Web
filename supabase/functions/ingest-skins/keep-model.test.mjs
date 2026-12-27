// node --test supabase/functions/ingest-skins/keep-model.test.mjs
// The whole commit against a table and a bucket in memory: what it drops, and
// what it leaves alone when the uploader has no hull to send. Only under Node, which
// can swap the esm.sh imports; `deno check` covers index.ts on the other side.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

const HULL = `_hulls/${'a'.repeat(64)}.glb`;
let rows;
let bucket;
let handler;

/** The few query shapes ingest-skins uses, over `rows`. */
function shipSkins() {
  const tests = [];
  let run = () => ({ data: rows.filter((r) => tests.every((t) => t(r))), error: null });
  const q = {
    select: () => q,
    eq: (k, v) => (tests.push((r) => r[k] === v), q),
    not: (k, _op, list) => (tests.push((r) => !list.slice(1, -1).split(',').includes(r[k])), q),
    delete: () => ((run = () => ((rows = rows.filter((r) => !tests.every((t) => t(r)))), { error: null })), q),
    upsert: async (list) => {
      for (const row of list) {
        const at = rows.findIndex((r) => r.ship_id === row.ship_id && r.skin_id === row.skin_id);
        if (at < 0) rows.push(row);
        else rows[at] = { ...rows[at], ...row };
      }
      return { error: null };
    },
    then: (ok, fail) => Promise.resolve().then(run).then(ok, fail),
  };
  return q;
}

const client = {
  auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) },
  rpc: async () => ({ data: true }),
  from: (table) => {
    if (table === 'ship_skins') return shipSkins();
    const release = { select: () => release, eq: () => release, maybeSingle: async () => ({ data: { id: 1, token_revoked: false }, error: null }) };
    return release;
  },
  storage: {
    from: () => ({
      list: async () => ({ data: bucket.map((p) => ({ name: p.split('/')[1] })), error: null }),
      remove: async (paths) => ((bucket = bucket.filter((p) => !paths.includes(p))), { error: null }),
      createSignedUploadUrl: async (path) => ({ data: { path, token: 't', signedUrl: 'http://x/up' }, error: null }),
    }),
  },
};

const underNode = !('Deno' in globalThis);
if (underNode) await loadFunction();

async function loadFunction() {
  const { registerHooks } = await import('node:module');
  registerHooks({
    resolve: (specifier, context, next) =>
      specifier.startsWith('https://esm.sh/')
        ? { url: 'data:text/javascript,export const createClient = () => globalThis.fakeSupabase; export class AwsClient {}', shortCircuit: true }
        : next(specifier, context),
  });
  globalThis.fakeSupabase = client;
  const env = { SUPABASE_URL: 'http://db.test', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's' };
  globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => void (handler = h) };
  await import('./index.ts');
}

async function call(body) {
  const res = await handler(new Request('http://f.test', {
    method: 'POST',
    headers: { authorization: 'Bearer x', 'x-sc-release-token': 'r', 'x-sc-tool-version': '1.0.0' },
    body: JSON.stringify({ ship_id: 'S', ...body }),
  }));
  assert.equal(res.status, 200);
  return res.json();
}

const ICONS = [{ skin_id: 'red', name: 'Red 2', has_model: false, has_icon: true }];

describe('a commit of paint icons only', { skip: !underNode }, () => {
  beforeEach(() => {
    rows = [
      { ship_id: 'S', skin_id: 'standard', name: 'Standard', model_path: HULL, icon_path: null, model_bytes: 600 },
      { ship_id: 'S', skin_id: 'red', name: 'Red', model_path: 'S/red.glb', icon_path: 'S/red.webp', model_bytes: 7 },
      { ship_id: 'S', skin_id: 'gone', name: 'Gone', model_path: null, icon_path: 'S/gone.webp', model_bytes: null },
      { ship_id: 'OTHER', skin_id: 'standard', name: 'Standard', model_path: 'OTHER/standard.glb', icon_path: null, model_bytes: 1 },
    ];
    bucket = ['S/red.webp', 'S/red.glb', 'S/gone.webp'];
  });

  it('keeps every live model with keep_model, and still updates and prunes the paints', async () => {
    await call({ action: 'commit', skins: ICONS, keep_model: true });
    assert.deepEqual(
      rows.map((r) => [r.ship_id, r.skin_id, r.name, r.model_path, r.model_bytes]),
      [['S', 'standard', 'Standard', HULL, 600], ['S', 'red', 'Red 2', 'S/red.glb', 7], ['OTHER', 'standard', 'Standard', 'OTHER/standard.glb', 1]],
    );
    assert.deepEqual(bucket, ['S/red.webp', 'S/red.glb']);
  });

  it('replaces the ship without it, as older uploaders expect', async () => {
    await call({ action: 'commit', skins: ICONS });
    assert.deepEqual(rows.filter((r) => r.ship_id === 'S').map((r) => [r.skin_id, r.model_path]), [['red', null]]);
    assert.deepEqual(bucket, ['S/red.webp']);
  });

  it('is announced by sign, so an uploader can tell a function that would drop the model', async () => {
    const objects = [{ skin_id: 'red', ext: 'webp' }];
    assert.equal((await call({ action: 'sign', objects, keep_model: true })).keep_model, true);
    assert.equal('keep_model' in (await call({ action: 'sign', objects })), false);
  });
});
