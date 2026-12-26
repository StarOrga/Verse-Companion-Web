// Tests for the scope catalogue (_scopes.ts) and its mirror in the admin UI.
//   node --test scopes.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_EXPIRY_DAYS,
  EXPIRY_DAYS,
  ISSUABLE_SCOPES,
  READ_SCOPES,
  isExpired,
  resolveExpiry,
} from './_scopes.ts';

const UI_FILE = fileURLToPath(
  new URL('../../../src/app/admin/api-tokens/api-token-scopes.ts', import.meta.url),
);
const INDEX_FILE = fileURLToPath(new URL('./index.ts', import.meta.url));

/** The Deno parity run has no --allow-read; the file-reading checks run under Node only. */
const readState = (globalThis as { Deno?: { permissions?: { querySync?: (d: { name: string }) => { state: string } } } })
  .Deno?.permissions?.querySync?.({ name: 'read' }).state;
const cannotRead = readState !== undefined && readState !== 'granted';
const SKIP = { skip: cannotRead && 'Deno run without --allow-read' };

/** The string literals of `export const <name> = [ ... ]` in a source file. */
function literalList(src: string, name: string): string[] {
  const m = src.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\]`));
  assert.ok(m, `${name} not found`);
  return [...m[1].matchAll(/'([^']+)'|(\d+)/g)].map((x) => x[1] ?? x[2]);
}

test('the admin UI offers exactly the scopes the API issues, in the same order', SKIP, () => {
  const ui = readFileSync(UI_FILE, 'utf8');
  assert.deepEqual(literalList(ui, 'API_TOKEN_SCOPES'), [...READ_SCOPES]);
  assert.deepEqual(literalList(ui, 'API_TOKEN_EXPIRY_DAYS'), EXPIRY_DAYS.map(String));
  assert.match(ui, new RegExp(`API_TOKEN_DEFAULT_EXPIRY_DAYS: ApiTokenExpiry = ${DEFAULT_EXPIRY_DAYS};`));
});

test('every issuable scope guards a route, and every scoped route uses an issuable scope', SKIP, () => {
  const index = readFileSync(INDEX_FILE, 'utf8');
  const routeScopes = [...index.matchAll(/scope: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...routeScopes].sort(), [...READ_SCOPES].sort());
});

test('the wildcard and the unused admin scope are no longer issued', () => {
  assert.equal(ISSUABLE_SCOPES.has('*:read'), false);
  assert.equal(ISSUABLE_SCOPES.has('admin:tokens'), false);
});

test('resolveExpiry: default, explicit days, explicit null, rejects the rest', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  assert.deepEqual(resolveExpiry({}, now), { ok: true, expiresAt: '2027-03-19T00:00:00.000Z' });
  assert.deepEqual(resolveExpiry({ expires_in_days: 7 }, now), { ok: true, expiresAt: '2026-12-26T00:00:00.000Z' });
  assert.deepEqual(resolveExpiry({ expires_in_days: null }, now), { ok: true, expiresAt: null });
  for (const bad of [0, 5, -7, 9999, '30', true, 30.5]) {
    assert.deepEqual(resolveExpiry({ expires_in_days: bad }, now), { ok: false }, String(bad));
  }
});

test('isExpired: none never expires, past expires, unreadable fails closed', () => {
  const now = Date.parse('2026-12-19T00:00:00Z');
  assert.equal(isExpired(null, now), false);
  assert.equal(isExpired(undefined, now), false);
  assert.equal(isExpired('2026-12-18T23:59:59Z', now), true);
  assert.equal(isExpired('2026-12-19T00:00:00Z', now), true);
  assert.equal(isExpired('2027-01-01T00:00:00Z', now), false);
  assert.equal(isExpired('not a date', now), true);
});
