-- ============================================================
-- Game Telemetry recording backup: private storage bucket
--
-- With the player's explicit wish (gameConnection.backup.enabled) AND the release switch
-- (gameConnection.share.enabled) the VC app uploads finished recordings to
--   game-telemetry-recordings/<auth.uid()>/<recordingId>.vcrec   with the signed-in user's JWT.
--
-- The content is encrypted on the PC (AES-256-GCM over gzip, the key never leaves it): the server
-- stores opaque bytes. No admin read path, on purpose. Template and client: VC-App
-- docs/features/game-telemetry-web-migration.sql, modules/core/.../recording-backup-client.js.
--
-- Additive: one bucket, four owner policies and the approval gate the other private buckets have
-- (20260805120000_email_allowlist.sql). No existing table or row is touched.
--
-- Retention: the player deletes recordings in the app; delete-user removes the folder with the
-- account. The files share the free plan's 1 GB with feedback-images
-- (.claude/deep-knowledge/storage.md).
--
-- ROLLBACK (only while the bucket is empty): drop the five policies below, then remove the bucket
--   'game-telemetry-recordings' in the dashboard.
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'game-telemetry-recordings', 'game-telemetry-recordings', false, 52428800,  -- 50 MB per object
  array['application/octet-stream']
)
on conflict (id) do nothing;

-- Owner folder: the first path segment is the caller's own uid.
drop policy if exists "game_telemetry_recordings_owner_insert" on storage.objects;
create policy "game_telemetry_recordings_owner_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'game-telemetry-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "game_telemetry_recordings_owner_select" on storage.objects;
create policy "game_telemetry_recordings_owner_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'game-telemetry-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

-- Needed by `x-upsert: true` (the same recording id overwrites).
drop policy if exists "game_telemetry_recordings_owner_update" on storage.objects;
create policy "game_telemetry_recordings_owner_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'game-telemetry-recordings' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'game-telemetry-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "game_telemetry_recordings_owner_delete" on storage.objects;
create policy "game_telemetry_recordings_owner_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'game-telemetry-recordings' and (storage.foldername(name))[1] = auth.uid()::text);

-- An account that is not approved stores nothing, also not through the API directly.
drop policy if exists "game_telemetry_recordings_approved_insert_gate" on storage.objects;
create policy "game_telemetry_recordings_approved_insert_gate" on storage.objects
  as restrictive for insert to authenticated
  with check (bucket_id <> 'game-telemetry-recordings' or public.is_approved());
