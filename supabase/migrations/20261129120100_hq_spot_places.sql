-- HQ (beta, prototype iteration 4) - shared place model: a saved spot is also a storage place.
--
-- Today stock is keyed by a free `location` text (hq_inventory_snapshots.location, PK (user_id, location);
-- items, stacks, reservations, removals and gather stops carry the same string) and spots live in
-- user_spots(user_id, id). They were two unrelated lists. This migration joins them WITHOUT a new table and
-- WITHOUT touching the desktop app (it keeps writing its catalogue strings):
--
--   * A spot becomes a place by naming it: location = 'spot:' || user_spots.id.
--     The id is stable, so renaming a spot relabels its stock and nothing is rewritten.
--   * hq_inventory_snapshots.spot_id (generated, stored) exposes the spot behind a location, null for every
--     other place. Lets SQL and clients join/filter stock by spot (index below).
--   * A BEFORE trigger on INSERT and on UPDATE OF location, user_id (security invoker, so user_spots RLS
--     applies) rejects a 'spot:' location whose spot is not one of the row owner's LIVE spots. The 'spot:' prefix
--     is thereby reserved for spot places. The trigger fires on writes only: a row that already exists is not
--     checked when this migration is applied, and stays writable in every column but location/user_id. Existing
--     owner-only RLS on the snapshot table is unchanged; this adds a write guard, no new access path.
--   * hq_spot_stock(): the caller's stock per spot (container count and last snapshot), one call for "what do I
--     keep at my spots". Security invoker, owner-only through the same RLS. It lists the stock of a spot that
--     was deleted afterwards too (see below); join user_spots for live spots only.
--
-- A spot that is soft-deleted later keeps its stock rows; clients show the stock under the spot id until the
-- player moves or removes it (same as a catalogue place that disappears). Such a place takes no NEW snapshot
-- (an upsert names the location and is rejected); its counts can still be patched, it can be moved or deleted.
-- No data is dropped or changed. Purely additive.
--
-- Cost of applying: ADD COLUMN ... STORED rewrites hq_inventory_snapshots under an ACCESS EXCLUSIVE lock held
-- to the end of the transaction (the table is capped at 300 rows per user, so this is short), then the index
-- build and CREATE TRIGGER. Safe to run twice (second run changes nothing and does not rewrite again).
--
-- Rollback (keeps every row, 'spot:' locations included):
--   drop function if exists public.hq_spot_stock();
--   drop trigger if exists hq_inventory_snapshots_spot on public.hq_inventory_snapshots;
--   drop function if exists public.hq_inventory_snapshots_check_spot();
--   drop index if exists public.hq_inv_snap_user_spot_idx;
--   alter table public.hq_inventory_snapshots drop column if exists spot_id;
--
-- Validated on 2026-11-29 against a throwaway copy, NOT applied to the cloud project: an embedded Postgres 17
-- (PGlite) built from 20261008124350_user_spots.sql, 20261008124411_user_spots_tighten_grants.sql and
-- 20261101030000_hq_inventory.sql plus the approved gate, 100k existing rows, two users under RLS. Covered:
-- clean apply on existing rows, the guard (own live spot passes; foreign, deleted and malformed spot rejected;
-- catalogue strings and upserts unaffected), hq_spot_stock() per user, second run, rollback and re-apply.
-- That run found and fixed one gap: the trigger was UPDATE OF location only, so a user_id-only update (service
-- role; RLS blocks it for a user) could hand a spot row to a user who does not own the spot. Not covered by a
-- copy: the live data (check for existing 'spot:%' rows before applying) and concurrent sessions.

alter table public.hq_inventory_snapshots
  add column if not exists spot_id text
  generated always as (
    case when location like 'spot:%' and char_length(location) > 5 then substr(location, 6) end
  ) stored;

comment on column public.hq_inventory_snapshots.spot_id is
  'The user_spots.id behind a spot place (location = ''spot:<id>''); null for catalogue and free-text places. Generated, never written.';

create index if not exists hq_inv_snap_user_spot_idx
  on public.hq_inventory_snapshots (user_id, spot_id)
  where spot_id is not null;

create or replace function public.hq_inventory_snapshots_check_spot()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.location like 'spot:%' and not exists (
    select 1 from public.user_spots s
     where s.user_id = new.user_id
       and s.id = substr(new.location, 6)
       and s.deleted_at is null
  ) then
    raise exception 'hq_inventory_snapshots: location % is not one of your saved spots', new.location
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.hq_inventory_snapshots_check_spot() from public, anon, authenticated;

drop trigger if exists hq_inventory_snapshots_spot on public.hq_inventory_snapshots;
create trigger hq_inventory_snapshots_spot
  before insert or update of location, user_id on public.hq_inventory_snapshots
  for each row execute function public.hq_inventory_snapshots_check_spot();

create or replace function public.hq_spot_stock()
returns table (spot_id text, containers integer, taken_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  select s.spot_id, s.item_count, s.taken_at
    from public.hq_inventory_snapshots s
   where s.user_id = (select auth.uid()) and s.spot_id is not null;
$$;
revoke all on function public.hq_spot_stock() from public, anon;
grant execute on function public.hq_spot_stock() to authenticated;

comment on function public.hq_spot_stock() is
  'The caller''s stock places that are saved spots: spot_id, item_count (containers) and snapshot time. Owner-only through RLS (security invoker).';
