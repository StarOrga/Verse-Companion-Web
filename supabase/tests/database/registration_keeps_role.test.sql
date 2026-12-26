-- Migration 20261227000600_registration_keeps_role.sql: no path of the
-- registration (allowlist, invite-user with the service key) changes the role of
-- an account that has one. set_user_role() stays the one deliberate way.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000f001', 'pgtap-reg-admin@example.test'),
  ('00000000-0000-4000-a000-00000000f002', 'pgtap-reg-viewer@example.test'),
  ('00000000-0000-4000-a000-00000000f003', 'pgtap-reg-new@example.test'),
  ('00000000-0000-4000-a000-00000000f004', 'pgtap-reg-actor@example.test');
update public.profiles set role = 'admin', is_approved = true
  where id in ('00000000-0000-4000-a000-00000000f001', '00000000-0000-4000-a000-00000000f004');
update public.profiles set role = 'viewer', is_approved = true where id = '00000000-0000-4000-a000-00000000f002';
update public.profiles set role = 'admin', is_approved = false where id = '00000000-0000-4000-a000-00000000f003';
create function pg_temp.role_of(p_n text) returns text language sql security definer as $$
  select role || case when is_approved then '' else ' (open)' end from public.profiles
  where id = ('00000000-0000-4000-a000-00000000f00' || p_n)::uuid;
$$;

-- What invite-user sends with the service key ---------------------------------------
set local role service_role;
select lives_ok($$ insert into public.allowed_emails (email, role) values ('pgtap-reg-admin@example.test', 'collaborator')
  on conflict (email) do update set role = excluded.role $$, 'the address goes on the allowlist');
select is(pg_temp.role_of('1'), 'admin', 'which leaves the account alone');
select throws_ok($$ update public.profiles set role = 'collaborator', is_approved = true
  where id = '00000000-0000-4000-a000-00000000f001' $$, '42501', null, 'an admin is not demoted');
select throws_ok($$ update public.profiles set role = 'admin', is_approved = true
  where id = '00000000-0000-4000-a000-00000000f002' $$, '42501', null, 'a viewer is not raised');
select throws_ok($$ insert into public.profiles (id, role) values ('00000000-0000-4000-a000-00000000f002', 'admin')
  on conflict (id) do update set role = excluded.role $$, '42501', null, 'not by an upsert either');
select lives_ok($$ update public.profiles set role = 'viewer', is_approved = true
  where id = '00000000-0000-4000-a000-00000000f002' $$, 'a repeated registration with the same role is fine');
select lives_ok($$ update public.profiles set role = 'viewer', is_approved = true
  where id = '00000000-0000-4000-a000-00000000f003' and not is_approved $$, 'an open account gets its role with the approval');
reset role;
select is(array[pg_temp.role_of('1'), pg_temp.role_of('2'), pg_temp.role_of('3')], array['admin', 'viewer', 'viewer'], 'the roles afterwards');

-- An admin's own session: the allowlist changes no account, only set_user_role() does ----
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-00000000f004","role":"authenticated"}', true);
update public.allowed_emails set role = 'viewer' where email = 'pgtap-reg-admin@example.test';
select is(pg_temp.role_of('1'), 'admin', 'an edited allowlist entry leaves the account alone');
select throws_ok($$ update public.profiles set role = 'viewer' where id = '00000000-0000-4000-a000-00000000f001' $$,
  '42501', null, 'nor does a direct write');
select lives_ok($$ select public.set_user_role('00000000-0000-4000-a000-00000000f001', 'viewer') $$, 'the role change of the people list still works');
reset role;
select is(pg_temp.role_of('1'), 'viewer', 'and takes effect');

select * from finish();
rollback;
