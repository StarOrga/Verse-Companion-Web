-- codex_item_ports: one row per hardpoint, so an upload slice can be sent twice (migration 20261228140200).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into public.codex_builds (id, channel, patch_version, build_number)
values ('00000000-0000-4000-8000-0000000000e1', 'LIVE', 'pgtap-ports', '1');

prepare slice as
  insert into public.codex_item_ports (build_id, channel, patch_version, build_number, parent_class_name, parent_kind, port_name, port_index)
  values ('00000000-0000-4000-8000-0000000000e1', 'LIVE', 'pgtap-ports', '1', 'pgtap_ship', 'ship', 'hp_0', 0),
         ('00000000-0000-4000-8000-0000000000e1', 'LIVE', 'pgtap-ports', '1', 'pgtap_ship', 'ship', 'hp_1', 1),
         ('00000000-0000-4000-8000-0000000000e1', 'LIVE', 'pgtap-ports', '1', 'pgtap_ship', 'weapon', 'hp_0', 0)
  on conflict (build_id, parent_class_name, parent_kind, port_index) do update set port_name = excluded.port_name;

select lives_ok('execute slice', 'a slice is written');
select lives_ok('execute slice', 'the same slice again is no error');
select is(
  (select count(*) from public.codex_item_ports where build_id = '00000000-0000-4000-8000-0000000000e1'), 3::bigint,
  'and every hardpoint is there once');
select throws_ok(
  $$insert into public.codex_item_ports (build_id, channel, patch_version, build_number, parent_class_name, parent_kind, port_index)
    values ('00000000-0000-4000-8000-0000000000e1', 'LIVE', 'pgtap-ports', '1', 'pgtap_ship', 'ship', 1)$$,
  '23505', null, 'a second row for the same hardpoint is refused');
select hasnt_index('public', 'codex_item_ports', 'codex_item_ports_parent_idx', 'the old index is replaced, not kept beside it');

select * from finish();
rollback;
