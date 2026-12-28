-- Limits watch 2026-12-21: the nightly `codex-build-retention` job failed on 2026-12-20 and 2026-12-21 with
--   duplicate key value violates unique constraint "translation_ledger_ref_uniq"
--   Key (COALESCE(job_id::text, ''), ref)=(, main:0) already exists.
-- Pruning build 12913470 (4.10.2) cascades to its two translation_jobs; `on delete set null`
-- (20261121121000) then detaches both jobs' ledger rows, and both carry ref 'main:0'. Detached, they
-- collide in the unique index (coalesce(job_id, '') = ''), the whole prune rolls back, and the database
-- keeps a fourth codex build (sc-companion at 494 of 500 MB on 2026-12-21).
--
-- Fix: detach the ledger rows in a BEFORE DELETE trigger on translation_jobs and make the ref unique by
-- suffixing the deleted job's id. The row stays (financial history: month and usd unchanged, so the
-- monthly cap still counts it); its idempotency key only mattered while the job could retry a slice.
-- The FK's `set null` then finds nothing left to update.
--
-- ROLLBACK: drop trigger if exists translation_jobs_detach_ledger on public.translation_jobs;
--   drop function if exists public.translation_jobs_detach_ledger();
create or replace function public.translation_jobs_detach_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.translation_ledger
     set job_id = null,
         ref = case when ref is null then null else ref || '#job:' || old.id::text end
   where job_id = old.id;
  return old;
end;
$$;

revoke all on function public.translation_jobs_detach_ledger() from public, anon, authenticated;

drop trigger if exists translation_jobs_detach_ledger on public.translation_jobs;
create trigger translation_jobs_detach_ledger
  before delete on public.translation_jobs
  for each row execute function public.translation_jobs_detach_ledger();
