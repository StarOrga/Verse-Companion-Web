-- Translation ledger: allow kind 'back' (back-translation spend).
--
-- The learning batch books back-translation spend as a job-less ledger row with kind 'back'
-- (LearnKind in supabase/functions/translate-orchestrator/_learn_batch.ts), but the check from
-- 20261108180000_translation_ledger_kind.sql only knows job | learn | arbiter | align | haiku | web,
-- so every such insert failed ("translate learning resume failed: violates check constraint
-- translation_ledger_kind_check", every cron tick; admin feedback #456).
--
-- Additive: every existing value stays allowed, no row changes, nothing is dropped.
-- ROLLBACK (only once no row has kind 'back'):
--   alter table public.translation_ledger drop constraint translation_ledger_kind_check;
--   alter table public.translation_ledger add constraint translation_ledger_kind_check
--     check (kind in ('job', 'learn', 'arbiter', 'align', 'haiku', 'web'));

alter table public.translation_ledger drop constraint if exists translation_ledger_kind_check;
alter table public.translation_ledger add constraint translation_ledger_kind_check
  check (kind in ('job', 'learn', 'arbiter', 'align', 'haiku', 'web', 'back'));
