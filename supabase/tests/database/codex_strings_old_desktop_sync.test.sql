-- Migration 20261228140600: released desktop apps end their codex sync, at no cost.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

create temp table t_plan (line text);
grant all on t_plan to authenticated;
insert into public.codex_builds (id, channel, patch_version, build_number, finalized_at)
values ('00000000-0000-4000-a000-0000000f0001', 'live', 'pgtap', '1', now());
insert into public.codex_payloads (sha, body)
values ('pgtap-strings', '{"name":{"en":"Pgtap Gun","de":"Pgtap Kanone"}}');
insert into public.codex_weapons_rows (build_id, channel, patch_version, build_number, class_name, payload_sha)
select b.id, b.channel, b.patch_version, b.build_number, 'pgtap_gun', 'pgtap-strings' from public.codex_builds b where b.id = '00000000-0000-4000-a000-0000000f0001';

select is((select count(*)::int from public.codex_entity_strings where entity_class_name = 'pgtap_gun'), 2, 'the owner sees the strings');
select is((select count(*)::int from public.codex_entity_strings_for('00000000-0000-4000-a000-0000000f0001', 'pgtap_gun')), 2, 'so does the function of the web');
set local role authenticated;
select is((select count(*)::int from (
  select entity_class_name, entity_kind, lang, field, value, loc_key, build_id from public.codex_entity_strings
   where build_id = '00000000-0000-4000-a000-0000000f0001' and lang in ('en', 'de') order by id limit 1000) q), 0, 'the request of the old app answers an empty list');
select is((select count(*)::int from public.codex_entity_strings_for('00000000-0000-4000-a000-0000000f0001', 'pgtap_gun')), 2, 'signed in, the web still reads per entity');
do $$ declare l text; begin
  for l in execute 'explain (analyze, costs off, timing off) select * from public.codex_entity_strings' loop insert into t_plan values (l); end loop;
end $$;
select ok(exists (select 1 from t_plan where line ~ 'One-Time Filter') and not exists (select 1 from t_plan where line ~ 'codex_payloads' and line !~ 'never executed'),
  'and never touches a payload');
set local role anon;
select throws_ok($$ select 1 from public.codex_entity_strings limit 1 $$, '42501', null, 'signed out keeps the error');
reset role;
select * from finish();
rollback;
