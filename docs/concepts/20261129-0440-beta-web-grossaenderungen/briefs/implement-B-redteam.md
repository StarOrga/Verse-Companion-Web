# Fix brief — red-team findings on the crew work orders data layer (2026-11-30)

Reviewed: commit `3451092ba` (`supabase/migrations/20261130110000_hq_work_orders.sql`, `src/app/hq/mining/data/*.ts`).
Verdict: proceed with mitigations. No read or write path for a non-owner was found; R1 to R3 must be fixed before the
migration is ever applied, R4 and R5 break what the owner was promised about sharing. The migration is not applied
anywhere, so it is edited in place (same file, same version), not followed by a second migration.

Proof files of the review, to re-run after the fix (every proven case must flip): `P:/Projects_scratch/hq-migration-check/`
`redteam-work-orders.mjs` (13 cases, outputs `out-redteam-pg17.txt` / `-pg19.txt`), `redteam-locks.mjs`,
`redteam-payout.mjs`, `redteam-spec-coverage.mjs`. The builder's own `check-work-orders.mjs` (149 checks) must stay green.

Line numbers refer to commit `3451092ba`.

## Findings and the fix decided for each

**R1 — blocker, data loss: a stale tab or second device overwrites the whole order; the "stale" guard cannot fire.**
`work-orders.service.ts:261-266`, `:306-308` (`stamp()` = max(now, previous+1)); migration `:606-625`. The service loads
only on sign-in or `load()`, and every save carries "now", so the server's `new.updated_at < old.updated_at` skip never
triggers for a tab that is merely old. Proven: tab 1 adds a friend, shares, marks sold and paid, the friend confirms;
tab 2, still on the first version, renames the order → the save returns `true`, the order is back to `refining`,
`sold_for` null, crew 2, share rows 0. An edit from the stale tab after the order was deleted elsewhere revives it.
→ **Fix:** compare-and-swap. The client sends the `updated_at` it loaded (`base_updated_at`) inside `p_order`; the
upsert's `do update ... where` adds `and (base is null or w.updated_at = base)`; a tombstoned order is never revived by
an edit. The existing `false` → reload path (`:290-294`) then tells the page "changed elsewhere, reloaded" with a
translated message, and nothing is overwritten.

**R2 — major: per-order caps are bypassed; crew rows per user are unbounded.** Migration `:310-318` (the cap trigger is
`before insert` only) and `:693` (full UPDATE grant on the child tables). Proven: `update hq_work_order_crew set
order_id = <full order> where order_id = <feeder>` is accepted (134 crew rows in one order); a direct insert into a
tombstoned order is accepted. Reachable with a plain PostgREST PATCH by any approved account.
→ **Fix:** revoke UPDATE on lines and expenses (the RPC only deletes and inserts them); on crew grant a column-level
UPDATE on `ord, is_owner, member_user_id, name, role, shares, payout, paid` only (never `order_id`, `id`, `user_id`);
the cap trigger also refuses a parent with `deleted_at` set.

**R3 — major: `share_work_order` reveals that a current friend is suspended or lost approval.** Migration `:455-460`.
Proven: the same call succeeds, then returns `not_a_friend` once the friend is suspended; since a block deletes the
friendship, "friendship visible + not_a_friend" can only mean moderation state, which the repo withholds elsewhere
(`20260904020000_social_moderation_sharing.sql:411-418`).
→ **Fix:** at share time check only friendship and crew membership (as `friend_share_insert` does,
`20261105120000_social_area.sql:964-980`); every read keeps re-checking standing through `hq_work_order_share_ok`.

**R4 — major: a friend who stays in the crew silently loses the share and the received mark when their crew row gets a
new id.** Migration `:637-639` (delete runs before insert) and `:350-356`; `work-orders.service.ts:267-270` keeps the
share by user id; the editor mints a new id on every add, so remove and re-add does it. Related: moving the account
between two existing rows fails with 23505 or succeeds depending on array order (the partial unique index is checked
immediately).
→ **Fix, both sides:** make the crew→share cleanup a `constraint trigger ... deferrable initially deferred` (its
`not exists` then sees the re-added row), make the uniqueness check order-independent within one save, and have the
service reuse the stored row id for a `userId` it already knows in that order.

**R5 — major: "received" is not bound to an amount or a state.** Migration `:560-566`, read at `:533`. Proven: the
friend confirms 400 on a sold order; the owner un-sells it and saves a payout of 999999; both sides still see
"received".
→ **Fix:** the mark is cleared on the server when that member's payout changes or the order's status leaves sold / paid;
the friend's list shows it as open again. (No second amount column.)

**R6 — minor: `authenticated` keeps TRUNCATE, REFERENCES and TRIGGER on the four order tables.** Migration `:692-693`.
→ **Fix:** `revoke all ... from anon, authenticated` before the grants (as `20261008124411_user_spots_tighten_grants.sql`).

**R7 — minor: an Einsatz link the server does not know refuses the whole save as "invalid".** Migration `:186-190`;
mapping at `work-orders.service.ts:66-67`. Einsätze are local-first, so an order can name one the server has not seen.
→ **Fix:** the service sends `einsatz_id: null` for an Einsatz that is not yet synced and retries once with null when
the server refuses the link; the order keeps saving, the link is simply empty until the Einsatz exists. Tell the page
through the saved order (the field comes back empty), not through an error.

**R8 — minor: the server stores whatever the owner's client sends** (status `sold` with `sold_for` null; payouts of
±9e15 under rule `reimburse`).
→ **Fix:** two checks: status sold / paid requires `sold_for`; a negative payout only when `shortfall_rule = 'split'`.
No sum check in the database.

**R9 — minor: the migration header is wrong in three places.** Locks: the first run also takes SHARE ROW EXCLUSIVE on
`auth.users` and `hq_einsaetze`, a second run ACCESS EXCLUSIVE on `friendships`; there is no `lock_timeout`. Block:
"a block hides without deleting the share" is false: `block_user` deletes the friendship, so the unfriend trigger
deletes the share for good; only a suspension hides. Caps: 200 live / 600 with tombstones locks a frequent user out
for weeks once they delete to make room.
→ **Fix:** correct the header, add `set local lock_timeout = '5s'`, and make the cap count live orders only (tombstones
of orders are purged by retention anyway; if the repo's shared cap helper cannot do that, shorten the tombstone life of
orders or raise the total, and say which and why).

**R10 — minor: client and test gaps.**
- `work-order-payout.spec.ts:192-196`: the random generator multiplies past 2^53, so only 5 of 900 cases have expenses
  and 1 has a shortfall with a non-owner claim. → Use `Math.imul` or BigInt so most cases carry expenses, non-owner
  claimants and shortfalls.
- `work-orders.service.ts:191, 229-230, 250, 266`: writes do not re-check the user after `await`; a save resolving after
  sign-out or a user switch puts the old user's order back into the root signal. → Re-check, drop the result.
- Writes are not serialized per order. → One write per order at a time (queue or reject with the busy state).
- `work-order-prices.service.ts:101-128`: a 200 response without `commodities` ends as `ready` with no live price for
  ten minutes. → Treat it as a failed load (error state, retry), not as "no prices".
- `work-order-payout.ts:134, 176`: duplicate crew ids give 101 for a sale of 100; a NaN `soldFor` becomes a sale of 0.
  → Guard both (duplicates rejected by `validate`, a non-finite sale is "not sold").

## Tests the fix must add

- CAS save: an edit based on an older `updated_at` returns false and changes nothing; an edit after a tombstone does
  not revive.
- Child rows: UPDATE of `order_id` / `ord` / `id` is refused; insert into a tombstoned order is refused.
- The same friend under a new crew row id keeps the share and the received mark; the account moved between two rows in
  either array order.
- `share_work_order` answers the same for a suspended and a healthy friend.
- The received mark after a payout change and after an un-sell.
- `authenticated` cannot TRUNCATE any of the four tables.
- Payout property test with expenses and non-owner claimants in most cases.
- Service: a write resolving after a user switch leaves the orders signal empty; the stale-save path reloads and
  reports it.

## Checked and found sound (do not redo)

Non-owner access (RLS, the restrictive gate, the closed share table, definer functions with `search_path = ''` and no
caller-supplied user id, anon revoked); `hq_save_work_order` cannot touch a foreign order or re-parent across users;
the sharing lifecycle (unfriend, re-friend, block, suspension, crew removal, tombstone, purge, account deletion) ends
access with nothing dangling; the Einsatz delete keeps the order; the payout math (300,000 fuzz cases, sum = sale);
9e15 below 2^53; no raw server text reaches a signal.

## Could not be checked on a copy

The cloud project's real default privileges and Postgres version (a save over a foreign order id returns `false` on
PG 17 and raises 42501 on PG 19: the service must treat both as "not yours"), the live PostgREST schema cache and the
embedded select, pg_cron, whether `supabase db push` wraps the file in one transaction, true concurrency.
