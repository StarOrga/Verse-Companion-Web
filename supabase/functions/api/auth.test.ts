// Tests for the Bearer middleware (_auth.ts): what makes a token stop working
// although nobody revoked it (#506). The Supabase client is a type-only import,
// so this runs under Node:
//   node --test auth.test.ts
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { authMiddleware } from './_auth.ts';
import type { ApiTokenRow, Context } from './_router.ts';

const ROW: ApiTokenRow = {
  id: 't1',
  owner_user_id: 'owner-1',
  name: 'bot',
  prefix: 'scc_live_abcdefgh',
  token_hash: 'x',
  scopes: ['news:read'],
  created_at: '2026-01-01T00:00:00Z',
  last_used_at: null,
  expires_at: null,
  revoked_at: null,
};

interface OwnerAnswer {
  data: boolean | null;
  error: { message: string } | null;
}
const ADMIN: OwnerAnswer = { data: true, error: null };

/** The three calls the middleware makes: token lookup, owner check, last_used_at touch. */
function harness(row: ApiTokenRow | null, owner: OwnerAnswer = ADMIN, requiredScope: string | null = 'news:read') {
  const rpc: unknown[][] = [];
  let touched = 0;
  const supabase = {
    from: () => ({
      select: () => ({
        eq: () => ({ is: () => ({ maybeSingle: () => Promise.resolve({ data: row, error: null }) }) }),
      }),
      update: () => {
        touched++;
        return { eq: () => Promise.resolve({ error: null }) };
      },
    }),
    rpc: (...args: unknown[]) => {
      rpc.push(args);
      return Promise.resolve(owner);
    },
  };
  const url = new URL('https://example.test/v1/news');
  const ctx = {
    req: new Request(url, { headers: { authorization: 'Bearer scc_live_secret' } }),
    url,
    params: {},
    supabase,
    responseHeaders: new Headers(),
    endpoint: 'GET /v1/news',
    requiredScope,
  } as unknown as Context;
  let passed = false;
  const run = async () => {
    const res = await authMiddleware(ctx, () => {
      passed = true;
      return Promise.resolve(new Response('ok'));
    });
    const code = passed ? null : ((await res.json()) as { error: { code: string } }).error.code;
    return { status: res.status, code, passed, touched, rpc };
  };
  return { ctx, run };
}

test('a valid token of an active admin passes and is asked for by owner id', async () => {
  const h = harness({ ...ROW, expires_at: '2999-01-01T00:00:00Z' });
  const r = await h.run();
  assert.equal(r.passed, true);
  assert.equal(r.touched, 1);
  assert.deepEqual(r.rpc, [['is_admin', { uid: 'owner-1' }]]);
  assert.equal(h.ctx.token?.id, 't1');
});

test('a row read before the expiry migration (no expires_at) still passes', async () => {
  const old: Partial<ApiTokenRow> = { ...ROW };
  delete old.expires_at;
  assert.equal((await harness(old as ApiTokenRow).run()).passed, true);
});

test('an expired token is refused with its own code, before the owner is looked up', async () => {
  const h = harness({ ...ROW, expires_at: '2026-01-02T00:00:00Z' });
  const r = await h.run();
  assert.deepEqual([r.status, r.code, r.passed, r.touched, r.rpc.length], [401, 'token_expired', false, 0, 0]);
  assert.equal(h.ctx.token, undefined);
});

// Demoted, suspended and unapproved owners all read as `false` from is_admin(uuid);
// which account state gives false is pinned in supabase/tests/database/is_admin_grants.test.sql.
for (const [who, data] of [['demoted or suspended', false], ['unknown', null]] as const) {
  test(`a token whose owner is ${who} is refused`, async () => {
    const h = harness(ROW, { data, error: null });
    const r = await h.run();
    assert.deepEqual([r.status, r.code, r.passed, r.touched], [401, 'unauthorized', false, 0]);
    assert.equal(h.ctx.token, undefined);
  });
}

test('a failing owner check refuses (500) and leaks no database text', async () => {
  const log = mock.method(console, 'error', () => undefined);
  try {
    const h = harness(ROW, { data: null, error: { message: 'relation profiles is on fire' } });
    const r = await h.run();
    assert.deepEqual([r.status, r.code, r.passed, r.touched], [500, 'internal_error', false, 0]);
    assert.equal(h.ctx.token, undefined);
    assert.deepEqual(log.mock.calls[0].arguments, ['auth_owner_check_failed', { err: 'relation profiles is on fire' }]);
  } finally {
    log.mock.restore();
  }
});

test('an unknown or revoked token and a missing scope are refused', async () => {
  assert.equal((await harness(null).run()).code, 'unauthorized');
  const r = await harness(ROW, ADMIN, 'ships:read').run();
  assert.deepEqual([r.status, r.code], [403, 'forbidden_scope']);
});
