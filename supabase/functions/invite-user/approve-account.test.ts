// The register form must never change the role an account already has (audit 2026-12-26).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { approveAccount } from './approve-account.ts';

type Row = Record<string, unknown>;

/** Just enough PostgREST: update / select with `eq` filters over one table. */
function fakeClient(rows: Row[], failure?: string) {
  const from = () => {
    const filters: [string, unknown][] = [];
    let patch: Row | null = null;
    const hits = () => rows.filter((r) => filters.every(([k, v]) => r[k] === v));
    const query = {
      update(p: Row) { patch = p; return query; },
      select() { return query; },
      eq(k: string, v: unknown) { filters.push([k, v]); return query; },
      maybeSingle: () => Promise.resolve({ data: hits()[0] ?? null, error: null }),
      then(done: (r: unknown) => unknown) {
        if (failure) return Promise.resolve({ error: { message: failure } }).then(done);
        hits().forEach((r) => Object.assign(r, patch));
        return Promise.resolve({ error: null }).then(done);
      },
    };
    return query;
  };
  return { from };
}

test('registering the address of an admin leaves the admin an admin', async () => {
  const rows = [{ id: 'a', role: 'admin', is_approved: true }];
  assert.deepEqual(await approveAccount(fakeClient(rows), 'a', 'collaborator'), { role: 'admin', error: null });
  assert.deepEqual(rows, [{ id: 'a', role: 'admin', is_approved: true }]);
});

test('and does not raise a viewer', async () => {
  const rows = [{ id: 'v', role: 'viewer', is_approved: true }];
  assert.equal((await approveAccount(fakeClient(rows), 'v', 'admin')).role, 'viewer');
});

test('an account waiting for its approval gets the chosen role with it', async () => {
  const rows = [{ id: 'n', role: 'admin', is_approved: false }, { id: 'x', role: 'viewer', is_approved: false }];
  assert.deepEqual(await approveAccount(fakeClient(rows), 'n', 'viewer'), { role: 'viewer', error: null });
  assert.deepEqual(rows, [{ id: 'n', role: 'viewer', is_approved: true }, { id: 'x', role: 'viewer', is_approved: false }]);
});

test('a refused write is reported', async () => {
  assert.deepEqual(await approveAccount(fakeClient([], 'protected_admin'), 'p', 'viewer'), { role: null, error: 'protected_admin' });
});
