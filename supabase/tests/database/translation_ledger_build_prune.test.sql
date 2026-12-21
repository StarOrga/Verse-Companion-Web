-- Pruning a codex build whose translation jobs booked ledger rows with the same ref
-- (20261221140000_translation_ledger_detach_unique_ref.sql).
--
-- Before the fix both rows were detached to job_id = null with ref 'main:0' and collided in
-- translation_ledger_ref_uniq, so prune_codex_builds rolled back (production, 2026-12-20/21).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into public.codex_builds (id, channel, patch_version, build_number, is_current, created_at, finalized_at) values
  ('00000000-0000-4000-e000-00000000e001', 'PGTAP_TL', '4.0.0', '1', false, now() - interval '3 days', now() - interval '3 days'),
  ('00000000-0000-4000-e000-00000000e002', 'PGTAP_TL', '4.0.0', '2', true,  now() - interval '1 day',  now() - interval '1 day');

insert into public.translation_jobs (id, build_id, lang) values
  ('00000000-0000-4000-e000-0000000000a1', '00000000-0000-4000-e000-00000000e001', 'de'),
  ('00000000-0000-4000-e000-0000000000a2', '00000000-0000-4000-e000-00000000e001', 'it');

insert into public.translation_ledger (job_id, month, usd, kind, ref) values
  ('00000000-0000-4000-e000-0000000000a1', date_trunc('month', now())::date, 7.25, 'job', 'pgtap:0'),
  ('00000000-0000-4000-e000-0000000000a2', date_trunc('month', now())::date, 2.15, 'job', 'pgtap:0'),
  (null, date_trunc('month', now())::date, 0.10, 'learn', 'pgtap:0');

select lives_ok(
  $$ select * from public.prune_codex_builds(1) $$,
  'prune succeeds although two pruned jobs booked the same ledger ref'
);

select ok(
  not exists (select 1 from public.codex_builds where id = '00000000-0000-4000-e000-00000000e001'),
  'the old build is pruned'
);

select is(
  (select count(*)::int from public.translation_ledger where ref like 'pgtap:0#job:%' and job_id is null),
  2,
  'both ledger rows survive, detached from their jobs'
);

select is(
  (select sum(usd) from public.translation_ledger where ref like 'pgtap:0%'),
  9.50::numeric,
  'the booked spend is unchanged'
);

select set_eq(
  $$ select ref from public.translation_ledger where ref like 'pgtap:0%' $$,
  array['pgtap:0#job:00000000-0000-4000-e000-0000000000a1', 'pgtap:0#job:00000000-0000-4000-e000-0000000000a2', 'pgtap:0'],
  'detached refs carry the job id; a job-less row keeps its ref'
);

select * from finish();
rollback;
