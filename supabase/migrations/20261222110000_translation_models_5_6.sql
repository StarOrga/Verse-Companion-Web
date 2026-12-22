-- Translation pipeline on Opus 5.6 / Sonnet 5.6. The settings row stores the model ids, so the new
-- code defaults alone would not reach it. An id an admin chose by hand stays.
-- Rollback: same statements with the 5-5 ids.
alter table public.translation_settings
  alter column lore_model set default 'claude-opus-5-6',
  alter column rest_model set default 'claude-sonnet-5-6';

update public.translation_settings set lore_model = 'claude-opus-5-6', updated_at = now() where lore_model = 'claude-opus-5-5';
update public.translation_settings set rest_model = 'claude-sonnet-5-6', updated_at = now() where rest_model = 'claude-sonnet-5-5';
