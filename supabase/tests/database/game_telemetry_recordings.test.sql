-- game-telemetry-recordings (20261222120000): private, own folder only, approved accounts only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into auth.users (id, email, created_at) values
  ('00000000-0000-4000-a000-0000000e0001', 'pgtap-rec-a@example.test', now()),
  ('00000000-0000-4000-a000-0000000e0002', 'pgtap-rec-b@example.test', now()),
  ('00000000-0000-4000-a000-0000000e0003', 'pgtap-rec-c@example.test', now());
insert into public.profiles (id, is_approved) values
  ('00000000-0000-4000-a000-0000000e0001', true),
  ('00000000-0000-4000-a000-0000000e0002', true),
  ('00000000-0000-4000-a000-0000000e0003', false)
on conflict (id) do update set is_approved = excluded.is_approved;

select is((select public from storage.buckets where id = 'game-telemetry-recordings'), false, 'the bucket is private');
select is((select file_size_limit from storage.buckets where id = 'game-telemetry-recordings'), 52428800::bigint, '50 MB per recording');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000e0001","role":"authenticated"}', true);
select lives_ok(
  $$ insert into storage.objects (bucket_id, name) values ('game-telemetry-recordings', '00000000-0000-4000-a000-0000000e0001/r1.vcrec') $$,
  'A stores in the own folder');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('game-telemetry-recordings', '00000000-0000-4000-a000-0000000e0002/r1.vcrec') $$,
  '42501', null, 'A cannot store in the folder of B');
select lives_ok(
  $$ update storage.objects set metadata = '{"size":1}' where bucket_id = 'game-telemetry-recordings' $$,
  'A overwrites the own recording');
select is((select count(*)::int from storage.objects where bucket_id = 'game-telemetry-recordings'), 1, 'A lists the own recording');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000e0002","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'game-telemetry-recordings'), 0, 'B sees nothing of A');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000e0003","role":"authenticated"}', true);
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('game-telemetry-recordings', '00000000-0000-4000-a000-0000000e0003/r1.vcrec') $$,
  '42501', null, 'an account that is not approved stores nothing');

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'game-telemetry-recordings'), 0, 'anon sees nothing');

reset role;
select * from finish();
rollback;
