-- "Account zurücksetzen" also empties the numbers the friend duel took today.
-- Without this a friend still saw e.g. the number of finished contracts until the end of
-- the day, after every event behind it was deleted (review of 2026-12-26).
-- Same function as 20261220000000 plus the block "Friend duel". No data is touched here.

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

  -- Hangar
  delete from public.hangar_ship_configs where user_id = v_uid;            get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hangar_role_loadouts where user_id = v_uid;           get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hangar_ships where user_id = v_uid;                   get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.user_ship_links where user_id = v_uid;                get diagnostics v_n = row_count; v_rows := v_rows + v_n;

  -- HQ
  delete from public.hq_supplies where user_id = v_uid;                    get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_supply_packages where user_id = v_uid;             get diagnostics v_n = row_count; v_rows := v_rows + v_n;
  delete from public.hq_work_orders where user_id = v_uid;                 get diagnostics v_n = row_count; v_rows := v_rows + v_n;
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

comment on function public.reset_my_account() is
  'Settings > Gefahrenzone > Account zurücksetzen: deletes the caller''s game data and preferences, keeps login, profile identity and social graph.';
