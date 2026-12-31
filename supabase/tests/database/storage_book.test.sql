-- The file storage's books (20261231140000_storage_book.sql).
--
-- Pins: service role only; a purpose cannot spend past its share and a refused call is not booked; the daily
-- listing removes, corrects and adds, but leaves rows alone that are younger than the listing.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

delete from public.storage_objects;
delete from public.storage_days;
delete from public.storage_state;

select ok(not has_function_privilege('anon', 'public.storage_spend(text, text, integer, integer)', 'EXECUTE'), 'anon cannot spend');
select ok(not has_function_privilege('authenticated', 'public.storage_record(jsonb)', 'EXECUTE'), 'a signed-in user cannot write the books');
select ok(not has_table_privilege('anon', 'public.storage_objects', 'SELECT'), 'anon cannot read the books');
select ok(not has_table_privilege('authenticated', 'public.storage_days', 'SELECT'), 'a signed-in user cannot read the days');
select ok(has_function_privilege('service_role', 'public.storage_reconcile(jsonb, bigint, integer, timestamptz)', 'EXECUTE'), 'the service role can');

-- Shares
select ok(public.storage_spend('t', 'b', 2, 3), 'two of three fit');
select ok(not public.storage_spend('t', 'b', 2, 3), 'two more do not');
select is((select n from public.storage_days where who = 't' and kind = 'b'), 2, 'the refused call is not booked');
select ok(public.storage_spend('t', 'b', 1, 3), 'the last one fits');
select ok(public.storage_spend('t', 'c', 1, 1), 'the other class has its own count');
select ok(not public.storage_spend('u', 'b', 1, 0), 'a share of zero refuses the first call');

-- Books
select public.storage_record('{"ship-skins/a": 1, "ship-skins/b": 2, "ship-skins/a_c": 3}'::jsonb);
select is(public.storage_sizes(array['ship-skins/a', 'ship-skins/none']), '{"ship-skins/a": 1}'::jsonb, 'sizes of what is there');
select is(public.storage_under('ship-skins/a'), '{"ship-skins/a": 1, "ship-skins/a_c": 3}'::jsonb, 'a prefix is taken literally');

-- Listing: `a` has another size, `b` is gone, `d` is new; `young` came after the listing began.
update public.storage_objects set seen_at = now() - interval '1 day';
insert into public.storage_objects (key, bytes, seen_at) values ('ship-skins/young', 9, now() + interval '1 minute');
select is(
  public.storage_reconcile('{"ship-skins/a": 5, "ship-skins/a_c": 3, "ship-skins/d": 4}'::jsonb, 100, 7, now()),
  '{"gone": 1, "added_or_fixed": 2}'::jsonb, 'one gone, one fixed, one added');
select is(public.storage_under('ship-skins/'),
  '{"ship-skins/a": 5, "ship-skins/a_c": 3, "ship-skins/d": 4, "ship-skins/young": 9}'::jsonb, 'the books match the listing');
select is((select bytes from public.storage_state), 100::bigint, 'the size of the bucket is kept');
select public.storage_forget(array['ship-skins/d']);
select is(public.storage_sizes(array['ship-skins/d']), '{}'::jsonb, 'forgotten');

select * from finish();
rollback;
