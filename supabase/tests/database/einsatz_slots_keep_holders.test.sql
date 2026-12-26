-- Crew slots keep their holder (migration 20261226220000_einsatz_slots_keep_holders.sql).
--
-- Asserts: removing, renaming and reordering through save_einsatz_slots() never moves a
-- holder to another slot; the old set_einsatz_slots() matches by label before position; a
-- removed slot leaves the answer; foreign and repeated ids become new slots; only the owner
-- may write; the internal helper is closed. begin ... rollback, real roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

insert into auth.users (id, email, created_at)
select ('00000000-0000-4000-a000-0000000f00' || lpad(to_hex(i), 2, '0'))::uuid,
       'pgtap-slots-' || i || '@example.test', now() - interval '30 days'
from generate_series(1, 4) i;
insert into public.profiles (id, is_approved)
select u.id, true from auth.users u where u.email like 'pgtap-slots-%@example.test'
on conflict (id) do update set is_approved = true;
update public.profiles p set username = 'slot_u' || substr(u.email, 13, 1)
  from auth.users u where u.id = p.id and u.email like 'pgtap-slots-%@example.test';

-- u1 owns e1 and e2, both shared with the friends u2, u3, u4.
insert into public.hq_einsaetze (user_id, id, title) values
  ('00000000-0000-4000-a000-0000000f0001', '00000000-0000-4000-a000-0000000f1001', 'Slots run'),
  ('00000000-0000-4000-a000-0000000f0001', '00000000-0000-4000-a000-0000000f1002', 'Other run');
insert into public.friendships (user_low, user_high)
select '00000000-0000-4000-a000-0000000f0001', ('00000000-0000-4000-a000-0000000f000' || i)::uuid from generate_series(2, 4) i;
insert into public.friend_shares (owner_id, kind, einsatz_id, shared_with)
select '00000000-0000-4000-a000-0000000f0001', 'einsatz', '00000000-0000-4000-a000-0000000f1001',
       ('00000000-0000-4000-a000-0000000f000' || i)::uuid from generate_series(2, 4) i;

create function pg_temp.act_as(i integer) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '00000000-0000-4000-a000-0000000f000' || i, 'role', 'authenticated')::text, true)
$$;
-- "label:holder" of every slot in order, "-" for a free one, as the owner reads it.
create function pg_temp.crew() returns text language sql as $$
  select string_agg(concat(s ->> 'label', ':', coalesce(s -> 'taker' ->> 'username', '-')), ' ' order by (s ->> 'ord')::int)
  from jsonb_array_elements(public.get_einsatz_crew('00000000-0000-4000-a000-0000000f1001') -> 'slots') s
$$;
create function pg_temp.slot(p_label text) returns uuid language sql as $$
  select (s ->> 'id')::uuid
  from jsonb_array_elements(public.get_einsatz_crew('00000000-0000-4000-a000-0000000f1001') -> 'slots') s
  where s ->> 'label' = p_label order by (s ->> 'ord')::int limit 1
$$;

set local role authenticated;
select pg_temp.act_as(1);
select lives_ok($$ select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1001',
  '[{"id":null,"label":" Pilot "},{"label":"Gunner"},{"id":null,"label":"Medic"}]') $$, 'new slots need no id');
select is(pg_temp.crew(), 'Pilot:- Gunner:- Medic:-', 'labels are trimmed and keep their order');

select pg_temp.act_as(2);
select public.respond_einsatz('00000000-0000-4000-a000-0000000f1001', 'yes', pg_temp.slot('Pilot'));
select pg_temp.act_as(3);
select public.respond_einsatz('00000000-0000-4000-a000-0000000f1001', 'yes', pg_temp.slot('Gunner'));
select pg_temp.act_as(4);
select public.respond_einsatz('00000000-0000-4000-a000-0000000f1001', 'maybe', pg_temp.slot('Medic'));
select pg_temp.act_as(1);
select is(pg_temp.crew(), 'Pilot:slot_u2 Gunner:slot_u3 Medic:slot_u4', 'everybody holds a slot');

-- Old signature: labels only.
select public.set_einsatz_slots('00000000-0000-4000-a000-0000000f1001', array['Pilot', 'Medic']);
select is(pg_temp.crew(), 'Pilot:slot_u2 Medic:slot_u4', 'old client: removing the middle slot leaves the others in place');
select is(public.get_einsatz_crew('00000000-0000-4000-a000-0000000f1001') -> 'counts' ->> 'yes', '2',
  'the answer of a removed slot stays');
select public.set_einsatz_slots('00000000-0000-4000-a000-0000000f1001', array['Pilot', 'Doctor']);
select is(pg_temp.crew(), 'Pilot:slot_u2 Doctor:slot_u4', 'old client: a new label renames the slot at its position');
select public.set_einsatz_slots('00000000-0000-4000-a000-0000000f1001', array['Scout', 'Pilot', 'Doctor']);
select is(pg_temp.crew(), 'Scout:- Pilot:slot_u2 Doctor:slot_u4', 'old client: a slot put in front moves nobody');
select public.set_einsatz_slots('00000000-0000-4000-a000-0000000f1001', array['Pilot', 'Pilot', 'Doctor']);
select is(pg_temp.crew(), 'Pilot:- Pilot:slot_u2 Doctor:slot_u4', 'old client: equal labels keep their position');

-- New RPC: rename, reorder and remove in one save.
select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1001', jsonb_build_array(
  jsonb_build_object('id', pg_temp.slot('Doctor'), 'label', 'Pilot'),
  jsonb_build_object('id', null, 'label', 'Engineer'),
  jsonb_build_object('id', (select (s ->> 'id') from jsonb_array_elements(
     public.get_einsatz_crew('00000000-0000-4000-a000-0000000f1001') -> 'slots') s where s ->> 'ord' = '1'), 'label', 'Gunner')));
select is(pg_temp.crew(), 'Pilot:slot_u4 Engineer:- Gunner:slot_u2', 'ids keep the holder through rename, reorder and removal');

select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1001', jsonb_build_array(
  jsonb_build_object('id', pg_temp.slot('Gunner'), 'label', 'Gunner'),
  jsonb_build_object('id', pg_temp.slot('Gunner'), 'label', 'Copy'),
  jsonb_build_object('id', 'not-a-uuid', 'label', 'Odd')));
select is(pg_temp.crew(), 'Gunner:slot_u2 Copy:- Odd:-', 'a repeated or unknown id is a new slot');

-- A slot id of another Einsatz never moves over.
select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1002', jsonb_build_array(
  jsonb_build_object('id', pg_temp.slot('Gunner'), 'label', 'Stolen')));
select is(pg_temp.crew(), 'Gunner:slot_u2 Copy:- Odd:-', 'a slot of another Einsatz stays where it is');

select throws_ok($$ select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1001', '[{"label":"  "}]') $$,
  '22023', 'invalid_slot_label', 'an empty label is refused');
select throws_ok($$ select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1001',
  (select jsonb_agg(jsonb_build_object('label', 'S' || i)) from generate_series(1, 13) i)) $$,
  '54000', 'too_many_slots', 'thirteen slots are refused');
select is(pg_temp.crew(), 'Gunner:slot_u2 Copy:- Odd:-', 'a refused save changes nothing');
select public.set_einsatz_slots('00000000-0000-4000-a000-0000000f1001', array[]::text[]);
select is(pg_temp.crew(), null, 'an empty list removes every slot');

select pg_temp.act_as(2);
select throws_ok($$ select public.save_einsatz_slots('00000000-0000-4000-a000-0000000f1001', '[]') $$,
  'P0002', 'einsatz_not_found', 'an invitee cannot write the slots');

reset role;
select ok(not has_function_privilege('authenticated', 'public.einsatz_slots_write(uuid, uuid[], text[])', 'execute'),
  'the write helper is internal');
select ok(not has_function_privilege('anon', 'public.save_einsatz_slots(uuid, jsonb)', 'execute')
      and has_function_privilege('authenticated', 'public.save_einsatz_slots(uuid, jsonb)', 'execute'),
  'the RPC is for signed-in callers only');

select * from finish();
rollback;
