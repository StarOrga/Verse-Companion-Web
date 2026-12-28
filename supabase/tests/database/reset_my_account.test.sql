-- reset_my_account() contract (migration 20261220000000).
--
-- Pins: the caller's own rows go, another user's rows stay, the profile keeps its identity while ui_prefs and the
-- flagship reset, anon cannot call it. Runs in begin ... rollback as the real roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, email, created_at) values
  ('00000000-0000-4000-a000-0000000a0001', 'pgtap-reset-a@example.test', now() - interval '30 days'),
  ('00000000-0000-4000-a000-0000000a0002', 'pgtap-reset-b@example.test', now() - interval '30 days');
insert into public.profiles (id, is_approved, username, ui_prefs, flagship_ship_class)
select u.id, true, replace(split_part(u.email, '@', 1), '-', '_'), '{"x":1}'::jsonb, 'AEGS_Gladius'
  from auth.users u where u.email like 'pgtap-reset-%@example.test'
on conflict (id) do update
  set is_approved = true, username = excluded.username, ui_prefs = excluded.ui_prefs,
      flagship_ship_class = excluded.flagship_ship_class;

insert into public.hq_item_marks (user_id, class_name, note) values
  ('00000000-0000-4000-a000-0000000a0001', 'PGTAP_Item', 'mine'),
  ('00000000-0000-4000-a000-0000000a0002', 'PGTAP_Item', 'theirs');

-- anon --------------------------------------------------------------------------
set local role anon;
select throws_ok($$ select public.reset_my_account() $$, '42501', null, 'anon cannot reset');
reset role;

-- User A resets -----------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-0000000a0001","role":"authenticated"}', true);
select lives_ok($$ select public.reset_my_account() $$, 'A resets the account');
reset role;

select is((select count(*)::int from public.hq_item_marks where user_id = '00000000-0000-4000-a000-0000000a0001'),
  0, 'A''s own rows are gone');
select is((select count(*)::int from public.hq_item_marks where user_id = '00000000-0000-4000-a000-0000000a0002'),
  1, 'B''s rows stay');
select is((select username from public.profiles where id = '00000000-0000-4000-a000-0000000a0001'),
  'pgtap_reset_a', 'A keeps the username');
select is((select ui_prefs from public.profiles where id = '00000000-0000-4000-a000-0000000a0001'),
  '{}'::jsonb, 'A''s ui_prefs are reset');
select ok((select flagship_ship_class is null from public.profiles where id = '00000000-0000-4000-a000-0000000a0001'),
  'A''s flagship is cleared');

select * from finish();
rollback;
