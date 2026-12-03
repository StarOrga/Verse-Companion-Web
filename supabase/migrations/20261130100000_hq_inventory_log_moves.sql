-- HQ Storage (follow-up oq-move-log-line of the HQ redesign): a stock move becomes its own line in the Load log.
--
-- The Move action (src/app/hq/stock/hq-stock-move.service.ts) changes the place of an entry, but the log table
-- hq_inventory_removals could not say so: its kind check knew take / delete / reduce / handout / add / raise, and
-- a row has one place only. This migration lets the same owner-only log hold a move:
--
--   * kind gets a seventh value:  move = an amount of an entry went from one of the owner's places to another.
--   * from_location (new, nullable text) holds the place the amount LEFT. The existing `location` column holds
--     the place it went TO, so a move line is found under the place where the stock now is, like every other
--     line. Both carry the same place strings as the stock itself (catalogue string, free text, 'spot:<id>').
--   * constraint hq_inv_rem_move ties the two together: a move row has a from_location (1..200 characters,
--     different from location), every other kind has none. qty / unit / class_name keep their meaning (the
--     amount moved); quality stays null for a move.
--
-- Additive only: one nullable column, one widened and one new check. No policy, grant, trigger or index change.
-- RLS stays owner-only (select / insert / delete own rows; no update grant, a line is never edited), the
-- restrictive approved gate, the cap trigger (200 per user, oldest pruned) and the 90-day retention job cover the
-- new rows as they are. from_location is NOT checked against user_spots: it names where stock was, also when that
-- spot is deleted later, exactly like `location` of an old line.
--
-- Readers: "zuletzt aufgebraucht" (lastRemovals) filters to the four removal kinds and the additions to add /
-- raise, so a move never counts as used up or stored. A frontend build older than this migration never writes
-- the new kind and ignores such rows; when it moves a whole entry it copies that entry's log lines to the new
-- place WITHOUT from_location, so a copied move line is refused by hq_inv_rem_move and the lines stay at the old
-- place (that client logs it and the move itself succeeds). A frontend build NEWER than the database (this
-- migration not applied yet) gets its move line refused (unknown column / kind check) and skips it; the move
-- itself still succeeds.
--
-- Cost of applying: ADD COLUMN (nullable, no default) is a catalogue change without a table rewrite; each ADD
-- CONSTRAINT scans the table once under an ACCESS EXCLUSIVE lock held to the end of the transaction (the table is
-- capped at 200 rows per user). Safe to run twice (second run changes nothing).
--
-- ROLLBACK (the move lines are lost, every other line is kept):
--   delete from public.hq_inventory_removals where kind = 'move';
--   alter table public.hq_inventory_removals drop constraint if exists hq_inv_rem_move;
--   alter table public.hq_inventory_removals drop column if exists from_location;
--   alter table public.hq_inventory_removals drop constraint if exists hq_inv_rem_kind;
--   alter table public.hq_inventory_removals
--     add constraint hq_inv_rem_kind check (kind in ('take', 'delete', 'reduce', 'handout', 'add', 'raise'));
--   notify pgrst, 'reload schema';
--
-- Validated on 2026-11-30 against a throwaway copy, NOT applied to the cloud project: an embedded Postgres 17 and
-- 19 (PGlite, P:/Projects_scratch/hq-migration-check/check.mjs sections 6-9, 49 checks) whose log table is built
-- from section D3 of 20261109000100_hq_inventory_quality_reservations.sql (table, cap trigger, grants, RLS) and
-- 20261122160000_hq_inventory_log_additions.sql plus the approved gate, with lines of all six old kinds of two
-- users written under RLS before the apply. Covered: before the apply a move is refused (23514, and 42703 for the
-- unknown column: what a newer client meets); clean apply without a table rewrite, existing lines unchanged;
-- an own move line accepted (catalogue, free-text and spot places, also from a place whose spot is gone);
-- another user's line rejected by RLS in both directions, unapproved account and anon rejected; a move without
-- from_location, onto its own place, with an empty / over-long from_location or amount 0 refused; another kind
-- with a from_location refused; the six old kinds written as before; reads owner-only; no line can be edited
-- into a move; an own move line can be deleted; the cap prunes with a move as the 201st line; second run
-- (nothing changes), rollback (move lines gone, all others kept, 'move' refused again) and re-apply.
-- Not covered by a copy: the live data, the real grants (the copy's default privileges give `authenticated`
-- every table privilege, so there the missing UPDATE policy is what keeps a line from being edited; this
-- migration changes neither), PostgREST's schema cache (hence the notify below) and concurrent sessions.

alter table public.hq_inventory_removals
  add column if not exists from_location text;

comment on column public.hq_inventory_removals.from_location is
  'kind = ''move'' only: the place the amount left (location = the place it went to). Null for every other kind.';

alter table public.hq_inventory_removals drop constraint if exists hq_inv_rem_kind;
alter table public.hq_inventory_removals
  add constraint hq_inv_rem_kind check (kind in ('take', 'delete', 'reduce', 'handout', 'add', 'raise', 'move'));

alter table public.hq_inventory_removals drop constraint if exists hq_inv_rem_move;
alter table public.hq_inventory_removals
  add constraint hq_inv_rem_move check (
    (kind = 'move') = (from_location is not null)
    and (from_location is null or (char_length(from_location) between 1 and 200 and from_location <> location))
  );

comment on table public.hq_inventory_removals is
  'Manual changes of the Bestand: removals (take out, delete, reduction, handed-out reservation) feed "zuletzt aufgebraucht" '
  '= last ten removals; additions (add, raise) and moves (move: from_location -> location) feed the Ladeprotokoll only. '
  'Owner-only. Cap 200 per user (oldest pruned), 90 days retention.';

notify pgrst, 'reload schema';
