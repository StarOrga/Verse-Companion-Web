// Key classification of translate-orchestrator. Runs under `node --test` (npm run test:functions).
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyToken, publicTickClaim } from './_auth.ts';
import { claimRun } from '../_shared/claim-run.ts';
import { safeEqual } from '../_shared/safe-equal.ts';

const SERVICE = 'service-key-value';
const ANON = 'anon-key-value';

test('service key may do every op', () => {
  for (const op of ['tick', 'sync_sources', 'approve', 'start_full']) assert.equal(classifyToken(SERVICE, op, SERVICE, ANON), 'service');
});

test('public keys only reach tick and sync_sources', () => {
  assert.equal(classifyToken(ANON, 'tick', SERVICE, ANON), 'public');
  assert.equal(classifyToken('sb_publishable_abc', 'sync_sources', SERVICE, ANON), 'public');
  assert.equal(classifyToken(ANON, 'approve', SERVICE, ANON), null);
  assert.equal(classifyToken('sb_publishable_abc', 'import_seed', SERVICE, ANON), null);
});

test('empty token, empty server keys and unknown tokens are not callers', () => {
  assert.equal(classifyToken('', 'tick', SERVICE, ANON), null);
  assert.equal(classifyToken('', 'tick', '', ''), null);
  assert.equal(classifyToken('some.user.jwt', 'tick', SERVICE, ANON), null);
});

// The claim_run SQL in small: one row per name, a claim younger than the interval loses.
function fakeClaimDb() {
  const last = new Map();
  let now = 0;
  return {
    advance(ms) { now += ms; },
    async rpc(_fn, args) {
      const ms = Number.parseInt(args.p_min_interval, 10) * 1000;
      const prev = last.get(args.p_name);
      if (prev !== undefined && prev > now - ms) return { data: false, error: null };
      last.set(args.p_name, now);
      return { data: true, error: null };
    },
  };
}

test('a public fast tick is throttled too, but the 10-second cron lane always gets through', async () => {
  const db = fakeClaimDb();
  const fast = publicTickClaim(true);
  // A flood of fast ticks with the public key: one runs, the rest are throttled.
  const flood = await Promise.all(Array.from({ length: 20 }, () => claimRun(db, fast.name, fast.minMs)));
  assert.equal(flood.filter(Boolean).length, 1);
  // The cron lane every 10 s: each call wins its claim.
  for (let i = 0; i < 6; i++) {
    db.advance(10_000);
    assert.equal(await claimRun(db, fast.name, fast.minMs), true);
  }
});

test('fast and full ticks claim separately, so a fast lane never blocks the 10-minute full tick', async () => {
  const db = fakeClaimDb();
  const fast = publicTickClaim(true);
  const full = publicTickClaim(false);
  assert.notEqual(fast.name, full.name);
  assert.ok(fast.minMs < 10_000 && full.minMs <= 600_000);
  assert.equal(await claimRun(db, fast.name, fast.minMs), true);
  assert.equal(await claimRun(db, full.name, full.minMs), true);
  db.advance(10_000);
  assert.equal(await claimRun(db, full.name, full.minMs), false);
});

test('safeEqual compares whole strings', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
  assert.equal(safeEqual('', ''), true);
});

test('a forged service_role JWT is not the service key', () => {
  const forged = 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.sig';
  assert.equal(safeEqual(forged, SERVICE), false);
  assert.equal(classifyToken(forged, 'tick', SERVICE, ANON), null);
});
