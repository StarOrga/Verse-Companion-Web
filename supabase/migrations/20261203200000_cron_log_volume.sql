-- Cut the log volume of pg_cron (Supabase free plan: log ingestion at 3.04 of 1 GB in the cycle to 2026-12-09).
--
-- The fast translation lane (20261117150000_translation_passes.sql) ran every 10 seconds around the clock, also when
-- nothing was pending: 8 640 "cron job 86 starting/completed" postgres log pairs a day, a third of the project's
-- whole log volume, plus 8 640 cron.job_run_details rows a day. Its speed is only needed while a job or pass has
-- slices to run, so a gate now switches it on and off:
--
--   cron translate-orchestrator-fast-gate   every minute: schedules the 10-second lane while
--                                            translation_work_pending(), unschedules it when nothing is pending
--   public.translation_fast_lane_sync()     what the gate runs; idempotent, also called once below
--   cron cron-run-details-retention         daily: run details of every job older than 3 days (was: only the
--                                            fast lane, so the other jobs grew the table to 21 MB / 35 000 rows)
--
-- Idle cost: one log pair a minute instead of six. Busy: the same 10-second lane as before, starting at most a
-- minute after work appears (the 10-minute translate-orchestrator-tick still runs as well).
--
-- ROLLBACK:
--   select cron.unschedule('translate-orchestrator-fast-gate');
--   select cron.unschedule('cron-run-details-retention');
--   drop function public.translation_fast_lane_sync();
--   then re-run the translate-orchestrator-fast schedule block of 20261117150000_translation_passes.sql

create or replace function public.translation_fast_lane_sync()
returns text
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  pending boolean := public.translation_work_pending();
  scheduled boolean := exists (select 1 from cron.job where jobname = 'translate-orchestrator-fast');
begin
  if pending and not scheduled then
    perform cron.schedule(
      'translate-orchestrator-fast',
      '10 seconds',
      $job$
      select net.http_post(
        url := 'https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/translate-orchestrator',
        headers := '{"Content-Type":"application/json","apikey":"sb_publishable_ZWbS9qWheOQB0s77mlWLvw_wEcmTVDQ"}'::jsonb,
        body := '{"op":"tick","fast":true}'::jsonb,
        timeout_milliseconds := 60000
      )
      where public.translation_work_pending();
      $job$
    );
    return 'on';
  elsif not pending and scheduled then
    perform cron.unschedule('translate-orchestrator-fast');
    return 'off';
  end if;
  return case when scheduled then 'on' else 'off' end;
end;
$fn$;

comment on function public.translation_fast_lane_sync() is
  'Switches the 10-second translate-orchestrator-fast cron on while translation work is pending, off otherwise.';

revoke all on function public.translation_fast_lane_sync() from public, anon, authenticated;
grant execute on function public.translation_fast_lane_sync() to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'translate-orchestrator-fast-gate') then
    perform cron.unschedule('translate-orchestrator-fast-gate');
  end if;
  if exists (select 1 from cron.job where jobname = 'cron-run-details-retention') then
    perform cron.unschedule('cron-run-details-retention');
  end if;
end $$;

select cron.schedule('translate-orchestrator-fast-gate', '* * * * *', $job$select public.translation_fast_lane_sync();$job$);

select cron.schedule(
  'cron-run-details-retention',
  '33 4 * * *',
  $job$delete from cron.job_run_details where end_time < now() - interval '3 days';$job$
);

-- Bring the lane to the right state now instead of within the next minute.
select public.translation_fast_lane_sync();

delete from cron.job_run_details where end_time < now() - interval '3 days';
