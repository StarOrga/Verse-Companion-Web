-- "Account zurücksetzen" empties the duel numbers taken earlier the same day
-- (20261228140800), and does not open the day for a second look (probing).
begin;
create extension if not exists pgtap with schema extensions;
select plan(5);

insert into auth.users (id, email, created_at)
select ('00000000-0000-4000-a000-0000000de00' || i)::uuid, 'pgtap-duelreset-' || i || '@example.test', now() - interval '90 days'
from generate_series(1, 2) i;
insert into public.profiles (id, is_approved)
select u.id, true from auth.users u where u.email like 'pgtap-duelreset-%@example.test'
on conflict (id) do update set is_approved = true;
insert into public.friendships (user_low, user_high)
values ('00000000-0000-4000-a000-0000000de001', '00000000-0000-4000-a000-0000000de002');
insert into public.hq_live_events (user_id, id, type, data, at)
select ('00000000-0000-4000-a000-0000000de00' || u)::uuid, 'c-' || u || '-' || g, 'contract.completed', '{}',
       (((now() at time zone 'utc')::date - 1)::timestamp + interval '12 hours') at time zone 'utc'
  from generate_series(1, 2) u, generate_series(1, 7) g;

create function pg_temp.friend_contracts() returns text language sql as $$
  select m ->> 'friend' from jsonb_array_elements(public.friend_duel('00000000-0000-4000-a000-0000000de002') -> 'categories') c,
         jsonb_array_elements(c -> 'metrics') m where m ->> 'key' = 'contracts_completed';
$$;
create function pg_temp.act(p_u int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000de00' || p_u, 'role', 'authenticated')::text, true);
$$;

set local role authenticated;
select pg_temp.act(1);
select is(pg_temp.friend_contracts(), '7', 'the friend''s contracts are seen before the reset');
select pg_temp.act(2);
select is((public.reset_my_account() ->> 'ok'), 'true', 'the friend resets the account');
insert into public.hq_live_events (id, type, data, at)
select 'again-' || g, 'contract.completed', '{}', (((now() at time zone 'utc')::date - 1)::timestamp + interval '12 hours') at time zone 'utc' from generate_series(1, 3) g;
select pg_temp.act(1);
select is(pg_temp.friend_contracts(), '0', 'after the reset the old number is gone, and new events do not reopen the day');
reset role;
select is((select v ->> 'completed' from public.social_duel_daily where user_id = '00000000-0000-4000-a000-0000000de002'), '0', 'nothing of it stays stored');
select is((select v ->> 'completed' from public.social_duel_daily where user_id = '00000000-0000-4000-a000-0000000de001'), '7', 'the other player keeps the numbers of today');

select * from finish();
rollback;
