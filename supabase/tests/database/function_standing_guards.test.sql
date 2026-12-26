-- Migration 20261227000300_function_standing_guards.sql: share links with a source
-- config, blocked followers, standing of the caller on friend reads, bundle
-- uploader, search counter and username rule. begin ... rollback, real roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into auth.users (id, email, created_at)
select ('00000000-0000-4000-a000-0000000e000' || i)::uuid, 'pgtap-guard-' || i || '@example.test', now() - interval '9 days'
from generate_series(1, 3) i;
insert into public.profiles (id, is_approved)
select u.id, true from auth.users u where u.email like 'pgtap-guard-%@example.test'
on conflict (id) do update set is_approved = true;
update public.profiles set role = 'collaborator' where id = '00000000-0000-4000-a000-0000000e0003';
insert into public.friendships (user_low, user_high) values
  ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e0002');
insert into public.hangar_ships (id, user_id, ship_class_name) values
  ('00000000-0000-4000-a000-0000000e1001', '00000000-0000-4000-a000-0000000e0001', 'PGTAP_Ship'),
  ('00000000-0000-4000-a000-0000000e1002', '00000000-0000-4000-a000-0000000e0002', 'PGTAP_Ship');
insert into public.hangar_ship_configs (id, user_id, hangar_ship_id, name) values
  ('00000000-0000-4000-a000-0000000e2001', '00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e1001', 'Own'),
  ('00000000-0000-4000-a000-0000000e2003', '00000000-0000-4000-a000-0000000e0002', '00000000-0000-4000-a000-0000000e1002', 'Foreign');
select set_config('hangar.internal_write', 'on', true);
insert into public.hangar_ship_configs (id, user_id, hangar_ship_id, name, source_config_id, follows_owner, owner_user_id) values
  ('00000000-0000-4000-a000-0000000e2002', '00000000-0000-4000-a000-0000000e0002', '00000000-0000-4000-a000-0000000e1002', 'Copy',
   '00000000-0000-4000-a000-0000000e2001', true, '00000000-0000-4000-a000-0000000e0001');
select set_config('hangar.internal_write', 'off', true);

create function pg_temp.act(p_u int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000e000' || p_u, 'role', 'authenticated')::text, true);
$$;

-- Share links --------------------------------------------------------------------
set local role authenticated;
select pg_temp.act(1);
select lives_ok($$ insert into public.hangar_share_links (created_by, ship_class_name, channel, patch_version, source_config_id)
  values ('00000000-0000-4000-a000-0000000e0001', 'PGTAP_Ship', 'live', '9.9', '00000000-0000-4000-a000-0000000e2001') $$, 'a link for an own saved config');
select throws_ok($$ insert into public.hangar_share_links (created_by, ship_class_name, channel, patch_version, source_config_id)
  values ('00000000-0000-4000-a000-0000000e0001', 'PGTAP_Ship', 'live', '9.9', '00000000-0000-4000-a000-0000000e2003') $$, '42501', null, 'not for a config of somebody else');
select lives_ok($$ insert into public.hangar_share_links (created_by, ship_class_name, channel, patch_version)
  values ('00000000-0000-4000-a000-0000000e0001', 'PGTAP_Ship', 'live', '9.9') $$, 'a link without a source config');

-- Friend reads while everything is fine --------------------------------------------
insert into public.hq_inventory_snapshots (location) values ('Area18');
insert into public.hq_inventory_items (location, name, qty) values ('Area18', 'Quantanium', 5);
select lives_ok($$ insert into public.hq_inventory_reservations (location, name, amount, friend_id)
  values ('Area18', 'Quantanium', 1, '00000000-0000-4000-a000-0000000e0002') $$, 'reserving for a friend still works');
select throws_ok($$ insert into public.hq_inventory_reservations (location, name, amount, friend_id)
  values ('Area18', 'Quantanium', 1, '00000000-0000-4000-a000-0000000e0003') $$, '23514', null, 'not for a stranger');
select throws_ok($$ select public.are_friends('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e0002') $$, '42501', null, 'no questions about friendships');
select throws_ok($$ select public.is_blocked_between('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e0002') $$, '42501', null, 'no questions about blocks');
select pg_temp.act(2);
select is((select count(*)::int from public.hq_reservations_for_me()), 1, 'the friend sees the reservation');
select is((select count(*)::int from public.list_my_friend_edges()), 1, 'and the friend');
select is(public.hangar_follow_snapshot('00000000-0000-4000-a000-0000000e2002') ->> 'name', 'Own', 'a follower gets the current config');

-- The caller is suspended ------------------------------------------------------------
reset role;
update public.profiles set suspended_at = now() where id = '00000000-0000-4000-a000-0000000e0002';
set local role authenticated;
select is((select count(*)::int from public.hq_reservations_for_me()), 0, 'suspended: no reservations');
select is(public.hq_reservations_mark_seen(array(select '00000000-0000-4000-a000-0000000e0002'::uuid)), 0, 'suspended: nothing marked');
select is((select count(*)::int from public.list_my_friend_edges()), 0, 'suspended: no friend list');
reset role;
update public.profiles set suspended_at = null, is_approved = false where id = '00000000-0000-4000-a000-0000000e0002';
set local role authenticated;
select is((select count(*)::int from public.list_my_friend_edges()), 0, 'not approved: no friend list');
select is((select count(*)::int from public.hq_reservations_for_me()), 0, 'not approved: no reservations');
reset role;
update public.profiles set is_approved = true where id = '00000000-0000-4000-a000-0000000e0002';

-- Blocked follower --------------------------------------------------------------------
update public.hangar_ship_configs set name = 'Private later' where id = '00000000-0000-4000-a000-0000000e2001';
insert into public.user_blocks (blocker_id, blocked_id) values ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e0002');
set local role authenticated;
select is(public.hangar_follow_snapshot('00000000-0000-4000-a000-0000000e2002'), null, 'a blocked follower gets no later edit');
select is((select name from public.hangar_ship_configs where id = '00000000-0000-4000-a000-0000000e2002'), 'Own', 'and keeps the last copy');

-- Username -----------------------------------------------------------------------------
select throws_ok($$ update public.profiles set username = 'Admin  <Team>' where id = '00000000-0000-4000-a000-0000000e0002' $$, '22023', 'username_invalid', 'a direct update follows the username rule');
select lives_ok($$ select public.set_username('pgtap_guard') $$, 'set_username still works');
select lives_ok($$ update public.profiles set display_name = 'Any Name' where id = '00000000-0000-4000-a000-0000000e0002' $$, 'other profile edits are not checked');

-- Bundles --------------------------------------------------------------------------------
select pg_temp.act(3);
select throws_like($$ select * from public.ingest_bundle_atomic('00000000-0000-4000-a000-0000000e0001', 'live', 'pgtap', '1', 1, 1, '{}', '{}', '1.0.0') $$, 'forbidden%', 'a bundle only under the own name');
select lives_ok($$ select * from public.ingest_bundle_atomic('00000000-0000-4000-a000-0000000e0003', 'live', 'pgtap', '1', 1, 1, '{}', '{}', '1.0.0') $$, 'the own name works');

-- Search counter ---------------------------------------------------------------------------
reset role;
delete from public.search_opens;
insert into public.search_opens (entity_kind, class_name) select 'junk', 'j' || g from generate_series(1, 20000) g;
set local role anon;
select public.search_log_open('ship', 'PGTAP_Real');
reset role;
select is((select count(*)::int from public.search_opens where class_name = 'PGTAP_Real'), 1, 'a full counter still counts a new entry');
select is((select count(*)::int from public.search_opens), 20000, 'and stays at its limit');

select * from finish();
rollback;
