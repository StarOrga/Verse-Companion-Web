-- Functions a signed-out caller must not reach, and the service-only health report
-- (migrations 20261225191000, 20261225192000, 20261229150000).
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into public.codex_builds (id, channel, patch_version, build_number, is_current, finalized_at, superseded_at) values
  ('00000000-0000-4000-d000-00000000e001', 'PGTAP', '4.0.0', '1', false, null,  null),
  ('00000000-0000-4000-d000-00000000e002', 'PGTAP', '4.0.0', '2', false, now(), null),
  ('00000000-0000-4000-d000-00000000e003', 'PGTAP', '4.0.0', '3', false, null,  now());


select ok(not has_function_privilege('anon', 'public.are_friends(uuid,uuid)', 'execute'), 'anon: are_friends');
select ok(not has_function_privilege('anon', 'public.is_blocked_between(uuid,uuid)', 'execute'), 'anon: is_blocked_between');
select ok(not has_function_privilege('anon', 'public.diff_bundle(uuid,uuid)', 'execute'), 'anon: diff_bundle');
select ok(not has_function_privilege('authenticated', 'public.are_friends(uuid,uuid)', 'execute'), 'members: are_friends');
select ok(not has_function_privilege('authenticated', 'public.is_blocked_between(uuid,uuid)', 'execute'), 'members: is_blocked_between');
select ok(not has_function_privilege('authenticated', 'public.diff_bundle(uuid,uuid)', 'execute'), 'members: diff_bundle');

select ok(not has_function_privilege('authenticated', 'public.db_health()', 'execute')
  and not has_function_privilege('anon', 'public.db_health()', 'execute'), 'db_health is not for clients');
set local role service_role;
select ok((public.db_health() ->> 'db_bytes')::bigint > 0, 'db_health reports the size');
select is(jsonb_typeof(public.db_health() -> 'failed_jobs'), 'array', 'and a list of failed jobs');
select is(jsonb_typeof(public.db_health() -> 'live_builds'), 'array', 'and the live builds');
select is(
  (select array_agg(u ->> 'id') from jsonb_array_elements(public.db_health() -> 'open_uploads') u where u ->> 'channel' = 'PGTAP'),
  array['00000000-0000-4000-d000-00000000e001'],
  'open_uploads lists only a build that is neither finalized nor superseded');
reset role;

select is(
  (select command like '%prune_codex_builds(2)%' from cron.job where jobname = 'codex-build-retention'),
  true, 'the nightly retention keeps two builds');
select is(
  (select count(*)::int from cron.job
    where jobname in ('codex-storage-reclaim-codex_missions', 'codex-storage-reclaim-codex_silhouette_skips')),
  2, 'missions and silhouette skips have a nightly reclaim');

select * from finish();
rollback;
