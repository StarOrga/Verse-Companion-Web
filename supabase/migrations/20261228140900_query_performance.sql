-- Query performance: standing checks once per statement, indexes that only repeat another one gone.
-- Additive and repeatable: no row, column, policy or access right changes.
--
-- MEASURED (EXPLAIN ANALYZE as authenticated, 1 GB of synthetic data: 4 000 accounts,
-- 400 000 live events, 6 000 topics with 48 000 messages; before -> after):
--   admin board, full load                12 207 ms -> 1 118 ms   (347 575 -> 3 676 buffers)
--   admin board, delta (the poll)          5 107 ms ->    20 ms   (165 568 -> 3 596)
--   admin count over translation_cards     4 371 ms ->     7 ms   (120 259 ->   266)
--   HQ statistics, 90 days                   963 ms ->    80 ms   (134 642 -> 34 547)
--   admin page of 1 000 profiles             364 ms ->     3 ms   ( 12 109 ->   112)
--   HQ logbook, 30 days                      232 ms ->    21 ms   ( 35 545 -> 1 898)
--   HQ stock, a page of 1 000                151 ms ->    16 ms   ( 37 885 -> 1 889)
--   28 indexes dropped, 1 added: -9 MB of 546 MB index, 28 fewer to write; no read got slower.
--
-- LOCKS: ALTER POLICY and DROP INDEX take ACCESS EXCLUSIVE, catalog work only (0.15 s for the
-- whole file). If a lock is not free within 5 s the migration fails; run it again.
--
-- ROLLBACK: the bare calls answer the same, so part 1 needs none; an index comes back with the
-- `create index` of the migration that made it.
set lock_timeout = '5s';

-- ------------------------------------------------------------
-- 1. is_approved() / is_admin() / is_collaborator() / current_user_role() once per
-- statement. A bare call in a policy runs for every row the policy looks at, and
-- each run reads public.profiles. All four are STABLE and take no argument from the
-- row, so `(select ...)` gives the same answer for every row; the texts are taken
-- from the catalog, so roles, command, mode and every other condition stay as they are.
-- ------------------------------------------------------------
do $$
declare
  c_fn constant text := '(is_approved|is_admin|is_collaborator|current_user_role)';
  r record;
  q text;
  w text;
begin
  for r in
    select tablename, policyname, qual, with_check from pg_policies
     where schemaname = 'public' order by tablename, policyname
  loop
    -- Unwrap what is wrapped already, then wrap every call: a second run finds nothing to change.
    q := regexp_replace(r.qual, '\(\s*select\s+(public\.)?' || c_fn || '\(\)(\s+as\s+\w+)?\s*\)', '\2()', 'gi');
    w := regexp_replace(r.with_check, '\(\s*select\s+(public\.)?' || c_fn || '\(\)(\s+as\s+\w+)?\s*\)', '\2()', 'gi');
    -- Nothing bare left out: same number of calls before and after unwrapping means all were wrapped.
    continue when coalesce(r.qual, '') || coalesce(r.with_check, '') !~* ('\m' || c_fn || '\(\)')
               or (select count(*) from regexp_matches(coalesce(r.qual, '') || coalesce(r.with_check, ''), c_fn || '\(\)', 'gi'))
                = (select count(*) from regexp_matches(coalesce(r.qual, '') || coalesce(r.with_check, ''),
                     '\(\s*select\s+(public\.)?' || c_fn || '\(\)(\s+as\s+\w+)?\s*\)', 'gi'));
    q := regexp_replace(q, '(public\.)?\m' || c_fn || '\(\)', '(select public.\2())', 'gi');
    w := regexp_replace(w, '(public\.)?\m' || c_fn || '\(\)', '(select public.\2())', 'gi');
    execute format('alter policy %I on public.%I', r.policyname, r.tablename)
         || coalesce(' using (' || q || ')', '') || coalesce(' with check (' || w || ')', '');
  end loop;
end $$;

-- ------------------------------------------------------------
-- 2. Indexes whose columns lead another index of the same table: every lookup,
-- cascade and range they serve works on the other one. Dropped only where that
-- other index stands and is valid. No unique index is among them.
-- ------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      -- (build_id) beside (build_id, class_name, ...)
      ('codex_items_build_idx',                  'codex_items_build_natkey'),
      ('codex_components_build_idx',             'codex_components_build_natkey'),
      ('codex_weapons_build_idx',                'codex_weapons_build_natkey'),
      ('codex_ships_build_idx',                  'codex_ships_build_natkey'),
      ('codex_blueprints_build_idx',             'codex_blueprints_build_natkey'),
      ('codex_manufacturers_build_idx',          'codex_manufacturers_build_natkey'),
      ('codex_ammunition_build_idx',             'codex_ammunition_build_natkey'),
      ('codex_silhouettes_build_idx',            'codex_silhouettes_build_natkey'),
      ('codex_bp_ingredients_forward_idx',       'codex_bp_ingredients_natural_idx'),
      -- (user_id) beside (user_id, ...)
      ('hangar_ship_configs_user_idx',           'hangar_ship_configs_sync_idx'),
      ('hangar_role_loadouts_user_fav_idx',      'hangar_role_loadouts_sync_idx'),
      ('hq_einsatz_steps_user_idx',              'hq_einsatz_steps_user_id_einsatz_id_fk_idx'),
      ('hq_work_order_lines_user_idx',           'hq_work_order_lines_user_id_order_id_fk_idx'),
      ('hq_work_order_crew_user_idx',            'hq_work_order_crew_user_id_order_id_fk_idx'),
      ('hq_work_order_expenses_user_idx',        'hq_work_order_expenses_user_id_order_id_fk_idx'),
      ('friend_requests_requester_pending_idx',  'friend_requests_pair_unique'),
      -- the same column twice, once for all rows and once for a part of them
      ('hangar_ship_configs_source_idx',         'hangar_ship_configs_source_config_id_fk_idx'),
      ('hangar_ship_configs_owner_user_idx',     'hangar_ship_configs_owner_user_id_fk_idx'),
      ('hangar_role_loadouts_source_idx',        'hangar_role_loadouts_source_loadout_id_fk_idx'),
      ('hangar_role_loadouts_source_owner_idx',  'hangar_role_loadouts_source_owner_id_fk_idx'),
      ('hangar_share_links_source_idx',          'hangar_share_links_source_config_id_fk_idx'),
      ('hq_inv_res_friend_idx',                  'hq_inventory_reservations_friend_id_fk_idx'),
      ('hq_work_order_crew_member_idx',          'hq_work_order_crew_member_user_id_fk_idx'),
      ('hq_work_orders_einsatz_idx',             'hq_work_orders_einsatz_id_fk_idx'),
      ('p4k_bundles_disabled_by_idx',            'p4k_bundles_disabled_by_fk_idx'),
      ('api_tokens_token_hash_active_idx',       'api_tokens_token_hash_key'),
      ('translation_ledger_month_idx',           'translation_ledger_month_kind_idx'),
      ('patch_stability_samples_line_day_idx',   'patch_stability_samples_pkey')
    ) v(extra, kept)
  loop
    if exists (select 1 from pg_index i
                join pg_class c on c.oid = i.indexrelid
                join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relname = r.kept and i.indisvalid) then
      execute format('drop index if exists public.%I', r.extra);
    end if;
  end loop;
end $$;

-- ------------------------------------------------------------
-- 3. The one foreign key without an index: deleting an account read all of app_translations.
-- ------------------------------------------------------------
create index if not exists app_translations_updated_by_fk_idx
  on public.app_translations (updated_by) where updated_by is not null;

reset lock_timeout;
