-- Run log of salvage ("Fahrtenbuch", /hq/mining/runs): one row per run with its wrecks, typed by the player. The page
-- works out yield per hour and per wreck type from it.
--   Owner-private (RLS: own rows, approved accounts only). `wrecks` is a small JSON list, because a wreck is never read
--   without its run. At most 300 runs per account; the page deletes, nothing expires by itself.
-- Also: "Account zurücksetzen" deletes the runs and what the account put into shared sessions (20270102090000).
-- Cost: one CREATE TABLE on an empty table. Safe to run twice.
-- ROLLBACK: restore reset_my_account() from 20261228140800, drop table public.hq_salvage_runs,
--   drop function public.hq_salvage_runs_cap(); notify pgrst, 'reload schema'.

create table if not exists public.hq_salvage_runs (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  started_at timestamptz not null,
  ended_at   timestamptz,
  ship_class text check (char_length(ship_class) between 1 and 80),
  wrecks     jsonb not null default '[]'::jsonb,
  -- What the run brought in sales, whole aUEC (below 2^53, like the work orders).
  auec       bigint check (auec between 0 and 9000000000000000),
  updated_at timestamptz not null default now(),
  constraint hq_salvage_runs_order check (ended_at is null or ended_at >= started_at),
  constraint hq_salvage_runs_wrecks check (jsonb_typeof(wrecks) = 'array' and jsonb_array_length(wrecks) <= 60 and octet_length(wrecks::text) <= 16384)
);
create index if not exists hq_salvage_runs_user_idx on public.hq_salvage_runs (user_id, started_at desc);
comment on table public.hq_salvage_runs is 'Salvage runs a player logged (ship, wrecks, yield, sales). Owner-private.';

alter table public.hq_salvage_runs enable row level security;
revoke all on table public.hq_salvage_runs from anon, authenticated;
grant select, insert, update, delete on table public.hq_salvage_runs to authenticated;

drop policy if exists hq_salvage_runs_own on public.hq_salvage_runs;
create policy hq_salvage_runs_own on public.hq_salvage_runs for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists hq_salvage_runs_approved_gate on public.hq_salvage_runs;
create policy hq_salvage_runs_approved_gate on public.hq_salvage_runs as restrictive for all to authenticated
  using ((select public.is_approved())) with check ((select public.is_approved()));

create or replace function public.hq_salvage_runs_cap()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('hq_salvage_runs:' || new.user_id::text, 0));
  if not exists (select 1 from public.hq_salvage_runs r where r.id = new.id)
     and (select count(*) from public.hq_salvage_runs r where r.user_id = new.user_id) >= 300 then
    raise exception 'hq_salvage_runs: row limit reached' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.hq_salvage_runs_cap() from public, anon, authenticated;
drop trigger if exists hq_salvage_runs_cap on public.hq_salvage_runs;
create trigger hq_salvage_runs_cap before insert on public.hq_salvage_runs
  for each row execute function public.hq_salvage_runs_cap();

-- Same function as 20261228140800 plus the shared sessions and the salvage runs.
create or replace function public.reset_my_account()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_rows bigint := 0;
  v_n bigint;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Shares first: they point at configs/Einsätze/work orders removed below.
  delete from public.friend_shares where owner_id = v_uid;                 get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.loadout_shares where owner_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hangar_share_links where created_by = v_uid;          get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_work_order_shares where owner_id = v_uid;          get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.sc_group_einsatz_shares where owner_id = v_uid;       get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- Shared sessions: the own ones go as a whole, from others what this account put in and its place in them.
  delete from public.crew_sessions where owner_id = v_uid;                 get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.crew_session_entries where author_id = v_uid;         get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.crew_session_members where user_id = v_uid;           get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- Hangar
  delete from public.hangar_ship_configs where user_id = v_uid;            get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hangar_role_loadouts where user_id = v_uid;           get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hangar_ships where user_id = v_uid;                   get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.user_ship_links where user_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- HQ
  delete from public.hq_supplies where user_id = v_uid;                    get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_supply_packages where user_id = v_uid;             get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_work_orders where user_id = v_uid;                 get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_salvage_runs where user_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_einsaetze where user_id = v_uid;                   get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_live_events where user_id = v_uid;                 get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_live_state where user_id = v_uid;                  get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_inventory_snapshots where user_id = v_uid;         get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_inventory_removals where user_id = v_uid;          get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_inventory_reservations where user_id = v_uid;      get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_ship_storage where user_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_item_marks where user_id = v_uid;                  get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- Verse
  delete from public.verse_seen where user_id = v_uid;                     get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.verse_star_progress where user_id = v_uid;            get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.verse_constellation_guesses where user_id = v_uid;    get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.user_spots where user_id = v_uid;                     get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- Friend duel: today's numbers were taken before the reset. Emptied, not deleted: a
  -- missing row would be taken again today, and with it a reset could be used to probe a
  -- friend's hidden numbers (see social_duel_daily). Runs after the events are gone.
  update public.social_duel_daily d
     set v = to_jsonb(n) || '{"live": true}'::jsonb
    from public.social_duel_values_now(v_uid) n
   where d.user_id = v_uid;

  -- Misc personal state
  delete from public.search_wishlist where user_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.user_news_collected where user_id = v_uid;            get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.user_event_state where user_id = v_uid;               get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.feedback_drafts where user_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.desktop_settings_snapshots where user_id = v_uid;     get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- Preferences on the profile; the identity columns stay.
  update public.profiles
     set ui_prefs = '{}'::jsonb,
         flagship_ship_class = null,
         updated_at = now()
   where id = v_uid;

  return jsonb_build_object('ok', true, 'rows', v_rows);
end;
$$;

revoke all on function public.reset_my_account() from public, anon;
grant execute on function public.reset_my_account() to authenticated;

notify pgrst, 'reload schema';
