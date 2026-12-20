-- reset_my_account(): the settings page's "Account zurücksetzen" (Gefahrenzone, above "Account löschen").
--
-- Wipes the caller's own game data and preferences but keeps the account itself: the login (auth.users and its
-- identities), the profile's identity (username, display name, RSI handle, role, approval, language/region),
-- friends, groups and blocks, API tokens and desktop links.
--
-- Removed for auth.uid():
--   Hangar   hangar_ships, hangar_ship_configs, hangar_role_loadouts, hangar_share_links, loadout_shares (owned),
--            user_ship_links, friend_shares (owned grants on configs/Einsätze that no longer exist)
--   HQ       hq_supplies, hq_supply_packages, hq_einsaetze, hq_live_events, hq_live_state, hq_inventory_snapshots,
--            hq_inventory_removals, hq_inventory_reservations (own), hq_ship_storage, hq_item_marks,
--            hq_work_orders (crew rows follow by cascade), hq_work_order_shares (owned), sc_group_einsatz_shares (owned)
--   Verse    verse_seen, verse_star_progress, verse_constellation_guesses, user_spots
--   Misc     search_wishlist, user_news_collected, user_event_state, feedback_drafts, desktop_settings_snapshots
--   Profile  ui_prefs -> '{}', flagship_ship_class -> null
--
-- Kept on purpose: P4K uploads and bundles (they feed the shared codex for everyone), community contributions
-- (votes, price reports, suggestions, reward ideas, feedback threads, RSVPs), friendships and groups.
--
-- Not a schema change: no table or column is dropped. SECURITY DEFINER so one call clears everything in one
-- transaction regardless of per-table delete policies; it only ever touches rows of auth.uid().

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
