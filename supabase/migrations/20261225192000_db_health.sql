-- db_health(): what the hourly service-health function needs to notice a full database and a
-- failing nightly job (audit 2026-12-25). On 2026-12-20 and 12-21 codex-build-retention failed twice,
-- the database reached 494 of 500 MB, and only a manual look found it.
--
-- failed_jobs: pg_cron jobs whose LAST finished run failed within 26 h (a job that recovered by itself
-- is not listed). SECURITY DEFINER because cron.* is not readable for service_role; service_role only.
-- ROLLBACK: drop function public.db_health();
create or replace function public.db_health()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'failed_jobs', coalesce((
      select jsonb_agg(jsonb_build_object('job', l.jobname, 'at', l.end_time, 'message', l.message) order by l.jobname)
        from (
          select distinct on (j.jobid) j.jobname, d.status, d.end_time, left(d.return_message, 200) as message
            from cron.job j
            join cron.job_run_details d on d.jobid = j.jobid
           where d.end_time > now() - interval '26 hours' and d.status in ('succeeded', 'failed')
           order by j.jobid, d.end_time desc
        ) l
       where l.status = 'failed'), '[]'::jsonb),
    'live_builds', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'channel', b.channel, 'patch', b.patch_version, 'finalized_at', b.finalized_at))
        from public.codex_builds b where b.is_current and b.finalized_at is not null), '[]'::jsonb)
  );
$$;
revoke all on function public.db_health() from public, anon, authenticated;
grant execute on function public.db_health() to service_role;
