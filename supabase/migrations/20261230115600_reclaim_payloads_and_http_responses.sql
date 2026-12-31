-- Storage reclaim for the two tables that never got one: codex_payloads (once) and
-- net._http_response (weekly) (feedback #556).
--
-- WHY: the database reached 508 of 500 MB on 2026-12-30. codex_payloads (166 MB, 5 864 dead rows) and
-- net._http_response (18 MB for 45 live rows) keep the space of every deleted row: only VACUUM FULL gives it back.
--
-- WHAT
--   1. codex-storage-reclaim-codex_payloads-once: `vacuum full public.codex_payloads` at the next 05:05 UTC after
--      this migration (applied from 05:00 on: the day after). That is behind the 03:30 GC and the last nightly
--      reclaim (04:59), in an odd minute, so not on top of codex-derived-refresh (*/2).
--      ONE run, not a nightly job: every codex read joins this table and waits for the ACCESS EXCLUSIVE lock
--      (~20 s). pg_cron has no one-shot and its schedule has no year, so
--   2. codex-storage-reclaim-codex_payloads-once-cleanup (daily 05:35 UTC) removes both jobs as soon as a day has
--      passed since the run. A day, because db_health() reports a failed job only while the job exists. The
--      condition is the date, not the outcome: a run that was missed or failed is dropped too, never repeated a
--      year later. A cleanup that is missed itself tries again the next day.
--   3. net-http-response-reclaim: `vacuum full net._http_response` on Sundays 05:25 UTC, clear of the pg_net jobs
--      (*/10 with up to 120 s, :07, :11, :13, :17, :37, :41).
--
-- WHY each vacuum is a job of its own: VACUUM runs in no transaction block or function, and pg_cron sends a
-- command of several statements as one transaction (see 20261023120000).
--
-- PERMISSION: supabase_admin owns net._http_response. The jobs run as postgres, which may vacuum it as the owner
-- of the database and through the MAINTAIN grant to PUBLIC (both checked on production, PG 17.6).
--
-- SAFETY: deletes no row. A pg_net response arriving meanwhile waits for the lock and is then written. The
-- 2 min statement_timeout also covers waiting for the lock: a blocked vacuum gives up and changes nothing.
-- While it runs, codex_payloads needs disk for a second copy (~120 MB).
--
-- Idempotent: cron.schedule replaces a job of the same name. Running this file again orders one more payload run.
--
-- ROLLBACK:
--   select cron.unschedule(jobname) from cron.job
--    where jobname like 'codex-storage-reclaim-codex\_payloads-once%' or jobname = 'net-http-response-reclaim';

do $$
declare
  now_utc timestamp := now() at time zone 'UTC';
  run_at  timestamp := date_trunc('day', now_utc) + interval '5 hours 5 minutes';
begin
  if now_utc >= run_at - interval '5 minutes' then
    run_at := run_at + interval '1 day';
  end if;

  perform cron.schedule(
    'codex-storage-reclaim-codex_payloads-once',
    format('5 5 %s %s *', extract(day from run_at)::int, extract(month from run_at)::int),
    'vacuum full public.codex_payloads'
  );
  perform cron.schedule(
    'codex-storage-reclaim-codex_payloads-once-cleanup',
    '35 5 * * *',
    format(
      $cmd$select cron.unschedule(jobname) from cron.job where jobname in ('codex-storage-reclaim-codex_payloads-once', 'codex-storage-reclaim-codex_payloads-once-cleanup') and now() >= timestamptz '%s+00'$cmd$,
      to_char(run_at + interval '1 day', 'YYYY-MM-DD HH24:MI:SS'))
  );
end $$;

select cron.schedule('net-http-response-reclaim', '25 5 * * 0', 'vacuum full net._http_response');
