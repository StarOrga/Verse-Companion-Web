-- hq_replace_inventory: one transaction per scan, no cap trip, no overwrite by an older scan
-- (migration 20261225190000).
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-0000000f0001', 'pgtap-inv-a@example.test'),
  ('00000000-0000-4000-a000-0000000f0002', 'pgtap-inv-b@example.test'),
  ('00000000-0000-4000-a000-0000000f0003', 'pgtap-inv-c@example.test');
insert into public.profiles (id, is_approved) values
  ('00000000-0000-4000-a000-0000000f0001', true),
  ('00000000-0000-4000-a000-0000000f0002', true),
  ('00000000-0000-4000-a000-0000000f0003', false)
on conflict (id) do update set is_approved = excluded.is_approved;

create function pg_temp.items(p_from int, p_to int) returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('name', 'Item ' || n, 'qty', n, 'unit', 'pcs')) from generate_series(p_from, p_to) n;
$$;

select ok(not has_function_privilege('anon', 'public.hq_replace_inventory(text,text,text,timestamptz,jsonb,jsonb)', 'execute'),
  'anon may not execute');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000f0001","role":"authenticated"}', true);

select is(public.hq_replace_inventory('Area18', 'Stanton', 'ocr', now() - interval '1 hour', pg_temp.items(1, 250),
  jsonb_build_object('id', 'e1', 'type', 'inventory.snapshot', 'data', '{"location":"Area18"}'::jsonb, 'at', now() - interval '1 hour')),
  '{"applied": true}'::jsonb, 'a first scan is stored');
select is((select applied -> 'previous' from public.hq_live_events where id = 'e1'), 'null'::jsonb, 'nothing to undo to on the first scan');
insert into public.hq_inventory_stacks (location, name, quality, qty) values ('Area18', 'Item 250', 500, 200);

-- 250 old + 200 new names > 400: the single requests tripped the cap here.
select is(public.hq_replace_inventory('Area18', 'Stanton', 'ocr', now() - interval '30 minutes', pg_temp.items(201, 450),
  jsonb_build_object('id', 'e2', 'type', 'inventory.snapshot', 'at', now() - interval '30 minutes')),
  '{"applied": true}'::jsonb, 'old plus new above 400 is no problem');
select is((select count(*)::int from public.hq_inventory_items where location = 'Area18'), 250, 'exactly the new items remain');
select is((select item_count from public.hq_inventory_snapshots where location = 'Area18'), 250, 'the count matches');
select is((select jsonb_array_length(applied -> 'previous' -> 'items') from public.hq_live_events where id = 'e2'), 250, 'undo holds the old items');
select is((select qty from public.hq_inventory_stacks where name = 'Item 250'), 200::numeric, 'an item scanned without quality keeps its stacks');

select is(public.hq_replace_inventory('Area18', 'Stanton', 'ocr', now() - interval '45 minutes', pg_temp.items(1, 3)),
  '{"applied": false, "reason": "stale"}'::jsonb, 'an older scan is refused');
select is((select count(*)::int from public.hq_inventory_items where location = 'Area18'), 250, 'and changes nothing');

select is(public.hq_replace_inventory('Area18', 'Stanton', 'ocr', now(),
  '[{"name":"Gold","qty":10,"unit":"scu","stacks":[{"quality":700,"qty":4},{"quality":800,"qty":6}]}]'::jsonb),
  '{"applied": true}'::jsonb, 'stacks are written');
select is(public.hq_replace_inventory('Area18', 'Stanton', 'ocr', now(),
  '[{"name":"Gold","qty":9,"unit":"scu","stacks":[{"quality":800,"qty":3},{"quality":900,"qty":6}]}]'::jsonb),
  '{"applied": true}'::jsonb, 'a repeat with moved qualities passes the sum guard');
select is((select string_agg(quality || ':' || qty, ',' order by quality) from public.hq_inventory_stacks where name = 'Gold'),
  '800:3,900:6', 'only the new qualities remain');

select throws_ok($$ select public.hq_replace_inventory('Area18', null, 'ocr', now(), '[]'::jsonb) $$, '22023', null, 'an empty scan is refused');
select throws_ok($$ select public.hq_replace_inventory('Area18', null, 'ocr', now(), '[{"name":"X","qty":1},{"name":"Y","qty":0}]'::jsonb) $$,
  '23514', null, 'one bad item fails the whole scan');
select is((select count(*)::int from public.hq_inventory_items where location = 'Area18'), 1, 'and leaves the stored content as it was');

-- 400 long names: the previous content no longer fits the event.
create function pg_temp.long_items() returns jsonb language sql as $$
  select jsonb_agg(jsonb_build_object('name', 'Item ' || n || repeat('x', 140), 'class_name', repeat('c', 60), 'qty', n, 'unit', 'pcs')) from generate_series(1, 400) n;
$$;
select is(public.hq_replace_inventory('Big', null, 'ocr', now(), pg_temp.long_items()), '{"applied": true}'::jsonb, 'a full place is stored');
select is(public.hq_replace_inventory('Big', null, 'ocr', now() + interval '30 days', pg_temp.long_items(),
  jsonb_build_object('id', 'big', 'type', 'inventory.snapshot', 'at', now())), '{"applied": true}'::jsonb, 'and scanned again, event included');
select is((select applied from public.hq_live_events where id = 'big'), '{"kind": "snapshot", "replaced": true, "previous": null, "previous_omitted": true}'::jsonb,
  'without the undo that does not fit');
select ok((select taken_at <= now() from public.hq_inventory_snapshots where location = 'Big'), 'a clock ahead of the server cannot block later scans');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000f0002","role":"authenticated"}', true);
select is((select count(*)::int from public.hq_inventory_items), 0, 'another user sees nothing');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-a000-0000000f0003","role":"authenticated"}', true);
select throws_ok($$ select public.hq_replace_inventory('Area18', null, 'ocr', now(), '[{"name":"X","qty":1}]'::jsonb) $$,
  '42501', null, 'an unapproved account is refused');
reset role;

select * from finish();
rollback;
