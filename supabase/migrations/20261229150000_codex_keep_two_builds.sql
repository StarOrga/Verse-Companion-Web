-- Codex storage: two builds instead of three, two more tables in the nightly reclaim, and db_health()
-- names an upload that is not finalized (feedback #550).
--
-- WHY: on 2026-12-29 the database stood at ~480 of 500 MB. Three kept builds plus the staging rows of a
-- running upload do not fit. codex_missions (26 MB) and codex_silhouette_skips (22 MB) were created after
-- 20261023120000 and never got a reclaim job, so they kept the bloat of every deleted build.
--
-- WHAT
--   1. prune_codex_builds: default 2 (was 3), body unchanged from 20261114120000. Per channel the two newest
--      finalized builds stay, plus the current one, plus the newest build of another patch: the patch
--      comparison keeps its baseline even after several rebuilds of one patch.
--   2. codex-build-retention (03:30 UTC) calls it with 2.
--   3. codex-storage-reclaim-codex_missions at 04:46 and -codex_silhouette_skips at 04:59 UTC, the two free
--      minutes around the existing jobs (04:45, 04:47-04:58). Each holds an ACCESS EXCLUSIVE lock on its
--      table while it runs.
--   4. db_health() also returns open_uploads.
--
-- SAFETY: this migration deletes nothing itself. The next 03:30 run deletes builds beyond the rule above.
--   Dry run: begin; select * from public.prune_codex_builds(2); rollback;
--
-- ROLLBACK: schedule codex-build-retention with prune_codex_builds(3) again;
--   select cron.unschedule('codex-storage-reclaim-codex_missions');
--   select cron.unschedule('codex-storage-reclaim-codex_silhouette_skips');
--   the extra db_health() key can stay.

create or replace function public.prune_codex_builds(p_keep integer default 2)
 returns table(build_id uuid, channel text, patch_version text)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  if p_keep is null or p_keep < 1 then
    raise exception 'prune_codex_builds: p_keep must be >= 1 (got %)', p_keep;
  end if;

  return query
  with eligible as (
    select b.id, b.channel, b.patch_version, b.is_current, b.created_at
    from public.codex_builds b
    where (b.finalized_at is not null or b.is_current) and b.superseded_at is null
  ),
  ranked as (
    select e.*, row_number() over (partition by e.channel order by e.created_at desc) as rn
    from eligible e
  ),
  -- The patch "new in" is measured for: the current build's, else the channel's newest.
  head as (
    select distinct on (r.channel) r.channel, r.patch_version
    from ranked r
    order by r.channel, r.is_current desc, r.created_at desc
  ),
  -- Its diff baseline: the newest eligible build of any other patch.
  baseline as (
    select distinct on (r.channel) r.id
    from ranked r
    join head h on h.channel = r.channel
    where r.patch_version is distinct from h.patch_version
    order by r.channel, r.created_at desc
  ),
  doomed as (
    select r.id from ranked r
    where r.rn > p_keep and not r.is_current
      and r.id not in (select id from baseline)
    union
    select b.id from public.codex_builds b
    where b.finalized_at is null and not b.is_current
      and b.created_at < now() - interval '7 days'
    union
    select b.id from public.codex_builds b
    where b.superseded_at is not null and not b.is_current
      and b.superseded_at < now() - interval '1 hour'
  )
  delete from public.codex_builds d
  using doomed x
  where d.id = x.id
  returning d.id, d.channel, d.patch_version;
end
$function$;

-- cron.schedule replaces a job of the same name.
select cron.schedule(
  'codex-build-retention',
  '30 3 * * *',
  $$ select count(*) from public.prune_codex_builds(2); select public.codex_gc_payloads(); $$);
select cron.schedule('codex-storage-reclaim-codex_missions', '46 4 * * *', 'vacuum full public.codex_missions');
select cron.schedule('codex-storage-reclaim-codex_silhouette_skips', '59 4 * * *', 'vacuum full public.codex_silhouette_skips');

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
        from public.codex_builds b where b.is_current and b.finalized_at is not null), '[]'::jsonb),
    'open_uploads', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'channel', b.channel, 'patch', b.patch_version, 'started_at', b.created_at)
                       order by b.created_at desc)
        from public.codex_builds b
       where b.finalized_at is null and b.superseded_at is null and not b.is_current), '[]'::jsonb)
  );
$$;
revoke all on function public.db_health() from public, anon, authenticated;
grant execute on function public.db_health() to service_role;
