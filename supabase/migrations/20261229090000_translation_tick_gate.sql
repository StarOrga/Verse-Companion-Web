-- Gate the 10-minute translation tick (Supabase free plan: log ingestion, limits watch of 2026-12-28).
--
-- `translate-orchestrator-tick` posted {"op":"tick"} every 10 minutes around the clock. With no job and no
-- pass open, each of those 144 runs a day still made 8 PostgREST calls (claim_run, settings, two job lists,
-- passes, languages, lock_claim, lock_release) plus the function call itself: about 1 300 log rows or 5 MB a
-- day, 0.16 GB a billing cycle, 16 % of the 1 GB log quota, for nothing.
--
-- The tick is the heartbeat for everything that WAITS, so it cannot take the fast lane's gate
-- (translation_work_pending() is only true while a slice of work is due). The new gate:
--
--   public.translation_tick_due(p_now)   true when the tick has something to look at in the database:
--                                        a job in an open status that is not paused (the same rule as
--                                        `paused` in translate-orchestrator/_machine.ts tickAll - keep the two
--                                        in step), an ended job with work files to sweep, or an open pass;
--                                        and in the first 10 minutes of every hour regardless.
--
-- The hourly beat is there because the learning batches (Haiku, align, web, arbiter) keep their state in R2
-- (`resumeLearning`), which SQL cannot see. While a job or pass is open nothing changes: every 10 minutes as
-- before. Idle, learning results that end after their pass has closed are read within the hour instead of
-- within 10 minutes; 24 idle runs a day instead of 144.
--
-- Only the cron command changes (a WHERE on the same http_post) and one function is added. No table is
-- touched, nothing is dropped.
--
-- ROLLBACK:
--   re-run the translate-orchestrator-tick schedule block of 20261029180000_translation_pipeline.sql, then
--   drop function public.translation_tick_due(timestamptz);

create or replace function public.translation_tick_due(p_now timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    -- the hourly beat: learning batches live in R2 and are polled by the tick alone
    extract(minute from p_now) < 10
    or exists (
      select 1 from public.translation_jobs j
      where
        -- a job that waits for a batch or has a slice to run
        j.status in ('submitted', 'validating', 'post_editing', 'publishing')
        -- an estimate costs nothing; a full run is the admin's own order and is estimated even while paused
        or (j.status = 'estimating'
            and (j.mode = 'full'
                 or coalesce((select s.enabled from public.translation_settings s where s.id = 1), false)))
        or (j.status = 'queued'
            and coalesce((select s.enabled from public.translation_settings s where s.id = 1), false))
        -- an ended job whose work files are still to be deleted
        or j.stats ->> 'sweep' = 'true'
    )
    or exists (select 1 from public.translation_passes p where p.status = 'open');
$$;

comment on function public.translation_tick_due(timestamptz) is
  'True when the 10-minute translate-orchestrator tick has work or waits to look at, and once an hour regardless (gate of its cron).';

revoke all on function public.translation_tick_due(timestamptz) from public, anon, authenticated;
grant execute on function public.translation_tick_due(timestamptz) to service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'translate-orchestrator-tick') then
    perform cron.unschedule('translate-orchestrator-tick');
  end if;
end $$;

select cron.schedule(
  'translate-orchestrator-tick',
  '*/10 * * * *',
  $job$
  select net.http_post(
    url := 'https://hcnqhvzlavdycidqyaai.supabase.co/functions/v1/translate-orchestrator',
    headers := '{"Content-Type":"application/json","apikey":"sb_publishable_ZWbS9qWheOQB0s77mlWLvw_wEcmTVDQ"}'::jsonb,
    body := '{"op":"tick"}'::jsonb,
    timeout_milliseconds := 120000
  )
  where public.translation_tick_due();
  $job$
);
