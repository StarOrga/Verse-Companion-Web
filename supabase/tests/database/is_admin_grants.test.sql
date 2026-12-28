-- is_admin(uuid) is not callable from a browser session (AUD-350, REQ-35).
--
-- 20260928211538_profile_insert_and_is_admin_grants.sql (plan D01) revoked
-- EXECUTE on is_admin(uuid) from public, anon and authenticated: with it, any
-- visitor could probe arbitrary account ids for admin rights. The no-argument
-- is_admin() — "am I an admin?", used by RLS policies — stays callable.
--
-- 20261227000100_is_admin_standing.sql: is_admin(uuid) follows the same rule as
-- is_admin() — approved and not suspended — because the public API asks it
-- whether a token's owner may still hold tokens.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select ok(not has_function_privilege('anon', 'public.is_admin(uuid)', 'execute'),
  'anon cannot call is_admin(uuid)');
select ok(not has_function_privilege('authenticated', 'public.is_admin(uuid)', 'execute'),
  'authenticated cannot call is_admin(uuid)');
select ok(has_function_privilege('service_role', 'public.is_admin(uuid)', 'execute'),
  'service_role keeps is_admin(uuid)');
select ok(has_function_privilege('authenticated', 'public.is_admin()', 'execute'),
  'authenticated keeps the argument-less is_admin()');

insert into auth.users (id, email)
select ('00000000-0000-4000-a000-0000000ad00' || i)::uuid, 'pgtap-isadmin-' || i || '@example.test'
from generate_series(1, 6) i;
insert into public.profiles (id)
select id from auth.users where email like 'pgtap-isadmin-%@example.test'
on conflict (id) do nothing;

-- 1 approved admin, 2 unapproved admin, 3 suspended without end, 4 suspended
-- until tomorrow, 5 suspension over, 6 approved viewer.
update public.profiles p set
  role = case when v.i = 6 then 'viewer' else 'admin' end,
  is_approved = v.i <> 2,
  suspended_at = case when v.i in (3, 4, 5) then now() - interval '2 days' end,
  suspended_until = case v.i when 4 then now() + interval '1 day' when 5 then now() - interval '1 day' end
from generate_series(1, 6) as v(i)
where p.id = ('00000000-0000-4000-a000-0000000ad00' || v.i)::uuid;

select is(public.is_admin('00000000-0000-4000-a000-0000000ad001'), true, 'an approved admin counts');
select is(public.is_admin('00000000-0000-4000-a000-0000000ad002'), false, 'an unapproved admin does not');
select is(public.is_admin('00000000-0000-4000-a000-0000000ad003'), false, 'a suspended admin does not');
select is(public.is_admin('00000000-0000-4000-a000-0000000ad004'), false, 'nor one suspended until tomorrow');
select is(public.is_admin('00000000-0000-4000-a000-0000000ad005'), true, 'a suspension that is over no longer blocks');
select is(public.is_admin('00000000-0000-4000-a000-0000000ad006'), false, 'a viewer does not');
select is(public.is_admin('00000000-0000-4000-a000-0000000ad0ff'), false, 'an unknown account does not');
select is(public.is_admin(null::uuid), false, 'null does not');

select * from finish();
rollback;
