-- Gate of the 10-minute translation tick (20261229090000_translation_tick_gate.sql).
--
-- Pins: idle, the tick runs only in the hourly beat; a waiting or working job, a sweep or an open pass
-- brings back every 10 minutes; a paused job does not; only the service role may ask; the cron uses the gate.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- Start from an idle pipeline, whatever the replay left behind.
delete from public.translation_passes;
delete from public.translation_jobs;
update public.translation_settings set enabled = false where id = 1;

insert into public.codex_builds (id, channel, patch_version, build_number, is_current, created_at, finalized_at) values
  ('00000000-0000-4000-e000-00000000f001', 'PGTAP_TG', '4.0.0', '1', true, now() - interval '1 day', now() - interval '1 day');

-- Grants and schedule ----------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.translation_tick_due(timestamptz)', 'EXECUTE'), 'anon cannot ask the gate');
select ok(not has_function_privilege('authenticated', 'public.translation_tick_due(timestamptz)', 'EXECUTE'),
  'a signed-in user cannot ask the gate');
select ok(has_function_privilege('service_role', 'public.translation_tick_due(timestamptz)', 'EXECUTE'), 'the service role can');
select ok(
  (select command like '%where public.translation_tick_due()%' and schedule = '*/10 * * * *'
     from cron.job where jobname = 'translate-orchestrator-tick'),
  'the 10-minute cron posts only when the gate says so'
);

-- Idle ---------------------------------------------------------------------------
select ok(not public.translation_tick_due('2026-12-29 14:20:00+00'), 'idle: no tick at 14:20');
select ok(not public.translation_tick_due('2026-12-29 14:10:00+00'), 'idle: no tick at 14:10');
select ok(public.translation_tick_due('2026-12-29 14:00:03+00'), 'idle: the hourly beat still ticks');

-- Paused jobs do not wake it -------------------------------------------------------
insert into public.translation_jobs (id, build_id, lang, mode, status) values
  ('00000000-0000-4000-e000-0000000000f1', '00000000-0000-4000-e000-00000000f001', 'de', 'delta', 'queued'),
  ('00000000-0000-4000-e000-0000000000f2', '00000000-0000-4000-e000-00000000f001', 'it', 'delta', 'estimating'),
  ('00000000-0000-4000-e000-0000000000f3', '00000000-0000-4000-e000-00000000f001', 'fr', 'delta', 'awaiting_approval');
select ok(not public.translation_tick_due('2026-12-29 14:20:00+00'),
  'pipeline off: queued, estimating (delta) and awaiting_approval jobs do not tick');

update public.translation_settings set enabled = true where id = 1;
select ok(public.translation_tick_due('2026-12-29 14:20:00+00'), 'pipeline on: the queued job ticks');
update public.translation_settings set enabled = false where id = 1;

-- A job that waits for a batch -------------------------------------------------------
update public.translation_jobs set status = 'submitted', stats = '{"phase":"probe"}'::jsonb
 where id = '00000000-0000-4000-e000-0000000000f1';
select ok(public.translation_tick_due('2026-12-29 14:20:00+00'),
  'a job waiting for its batch ticks every 10 minutes (the fast lane does not ask batches)');
select ok(not public.translation_work_pending(), 'and that wait is not work for the fast lane');

-- Sweep and pass -----------------------------------------------------------------------
update public.translation_jobs set status = 'published', stats = '{"sweep":true}'::jsonb
 where id = '00000000-0000-4000-e000-0000000000f1';
select ok(public.translation_tick_due('2026-12-29 14:20:00+00'), 'an ended job with work files ticks');

delete from public.translation_jobs;
insert into public.translation_passes (kind, lang) values ('learn', 'de');
select ok(public.translation_tick_due('2026-12-29 14:20:00+00'), 'an open pass ticks');

select * from finish();
rollback;
