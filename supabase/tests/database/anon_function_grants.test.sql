-- Functions a signed-out caller must not reach, and the service-only health report
-- (migrations 20261225191000, 20261225192000).
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

select ok(not has_function_privilege('anon', 'public.are_friends(uuid,uuid)', 'execute'), 'anon: are_friends');
select ok(not has_function_privilege('anon', 'public.is_blocked_between(uuid,uuid)', 'execute'), 'anon: is_blocked_between');
select ok(not has_function_privilege('anon', 'public.diff_bundle(uuid,uuid)', 'execute'), 'anon: diff_bundle');
select ok(has_function_privilege('authenticated', 'public.are_friends(uuid,uuid)', 'execute'), 'members keep are_friends');
select ok(has_function_privilege('authenticated', 'public.is_blocked_between(uuid,uuid)', 'execute'), 'members keep is_blocked_between');
select ok(has_function_privilege('authenticated', 'public.diff_bundle(uuid,uuid)', 'execute'), 'members keep diff_bundle');

select ok(not has_function_privilege('authenticated', 'public.db_health()', 'execute')
  and not has_function_privilege('anon', 'public.db_health()', 'execute'), 'db_health is not for clients');
set local role service_role;
select ok((public.db_health() ->> 'db_bytes')::bigint > 0, 'db_health reports the size');
select is(jsonb_typeof(public.db_health() -> 'failed_jobs'), 'array', 'and a list of failed jobs');
select is(jsonb_typeof(public.db_health() -> 'live_builds'), 'array', 'and the live builds');
reset role;

select * from finish();
rollback;
