-- 20261227000200 · AI translation of our own apps (admin feedback #522).
--
-- The KI-Übersetzung admin area gets a product switch: Ingame (the game-string pipeline, unchanged)
-- and our own string tables — Verse Companion Web (public/i18n), the Verse Companion App packs
-- (public/i18n/scc-app), the Data Uploader (data-uploader/src/i18n), the browser extension
-- (browser-extension/_locales) and Starscape (no string table yet). Own products have no community
-- or CIG sources: their English table is the source, an admin starts an AI run per language, and the
-- results wait here until they are exported into the repo's file (download on the admin page).
--
-- ONE spend cap for every product: an app run books a job-less ledger row (kind 'app', lang, product),
-- so monthCommitted (which sums every row of the month) and the page's spend bar include it. No
-- second limit.
--
-- Additive: one new admin-only table, one nullable ledger column (null = ingame, every existing row),
-- one more allowed ledger kind. Nothing is dropped, no row changes.
-- ROLLBACK: drop table public.app_translations;
--           delete from public.translation_ledger where kind = 'app';
--           alter table public.translation_ledger drop constraint translation_ledger_product_check,
--             drop column product;
--           alter table public.translation_ledger drop constraint translation_ledger_kind_check;
--           alter table public.translation_ledger add constraint translation_ledger_kind_check
--             check (kind in ('job', 'learn', 'arbiter', 'align', 'haiku', 'web', 'back'));

-- ------------------------------------------------------------ ledger
alter table public.translation_ledger add column if not exists product text;
alter table public.translation_ledger drop constraint if exists translation_ledger_product_check;
alter table public.translation_ledger add constraint translation_ledger_product_check
  check (product is null or product in ('web', 'app', 'uploader', 'extension', 'starscape'));

alter table public.translation_ledger drop constraint if exists translation_ledger_kind_check;
alter table public.translation_ledger add constraint translation_ledger_kind_check
  check (kind in ('job', 'learn', 'arbiter', 'align', 'haiku', 'web', 'back', 'app'));

-- ------------------------------------------------------------ app translations
-- One row per (product, language, key): the AI (or admin) text and the English it was made from.
-- source_en differs from today's English -> the row is stale and counts as missing again.
create table if not exists public.app_translations (
  product    text not null check (product in ('web', 'app', 'uploader', 'extension', 'starscape')),
  lang       text not null check (lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$'),
  key        text not null check (char_length(key) between 1 and 300),
  source_en  text not null check (char_length(source_en) <= 4000),
  text       text not null check (char_length(text) <= 8000),
  origin     text not null default 'ai' check (origin in ('ai', 'admin')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key (product, lang, key)
);

-- Admin-only like every translation table; the edge function writes with the service role.
alter table public.app_translations enable row level security;
drop policy if exists app_translations_admin_all on public.app_translations;
create policy app_translations_admin_all on public.app_translations
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.app_translations from anon;
