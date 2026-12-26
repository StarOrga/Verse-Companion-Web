-- Friend duel (#1414, migration 20261226200000_friend_duel.sql).
-- Pins: the worked example (11 : 9, mirrored 9 : 11), points independent of
-- `play`, hidden values absent from the response, `stats` as the way out,
-- `play` off by default, old setters leaving it alone, and no access for
-- strangers, suspended accounts and anon. begin ... rollback, real roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(46);

insert into auth.users (id, email, created_at)
select ('00000000-0000-4000-a000-0000000d000' || i)::uuid, 'pgtap-duel-' || i || '@example.test', now() - interval '90 days'
from generate_series(1, 5) i;
insert into public.profiles (id, is_approved)
select u.id, true from auth.users u where u.email like 'pgtap-duel-%@example.test'
on conflict (id) do update set is_approved = true;

-- u1 = "you", u2 = "Kira", u3 = stranger, u4 = friend without live sync, u5 = friend, later suspended.
insert into public.friendships (user_low, user_high) values
  ('00000000-0000-4000-a000-0000000d0001', '00000000-0000-4000-a000-0000000d0002'),
  ('00000000-0000-4000-a000-0000000d0001', '00000000-0000-4000-a000-0000000d0004'),
  ('00000000-0000-4000-a000-0000000d0001', '00000000-0000-4000-a000-0000000d0005');

create function pg_temp.ev(p_u int, p_type text, p_n int, p_data jsonb default '{}') returns void language sql as $$
  insert into public.hq_live_events (user_id, id, type, data, at)
  select ('00000000-0000-4000-a000-0000000d000' || p_u)::uuid, p_type || '-' || g || '-' || md5(p_data::text), p_type,
         case when p_type = 'qt.arrived' then jsonb_build_object('target', 'dest_' || g) else p_data end,
         -- spread over ten complete UTC days, never today
         (((now() at time zone 'utc')::date - 1 - (g % 10))::timestamp + interval '12 hours') at time zone 'utc'
    from generate_series(1, p_n) g;
$$;
-- You: 42 of 48 = 88 %, 0.5 downed and 0.3 lost a day over ten days.
select pg_temp.ev(1, 'contract.completed', 42), pg_temp.ev(1, 'contract.failed', 4), pg_temp.ev(1, 'contract.abandoned', 2);
select pg_temp.ev(1, 'shop.purchase', 1, '{"kind":"sell","price":1240000}'), pg_temp.ev(1, 'shop.purchase', 1, '{"kind":"buy","price":9000000}');
select pg_temp.ev(1, 'shop.purchase', 1, '{"kind":"sell","price":"-5"}'), pg_temp.ev(1, 'shop.purchase', 1, '{"kind":"sell","price":"abc"}');
select pg_temp.ev(1, 'refinery.complete', 1, '{"count":6}'), pg_temp.ev(1, 'incapacitated', 5), pg_temp.ev(1, 'vehicle.destroyed', 3), pg_temp.ev(1, 'qt.arrived', 17);
-- Kira: 31 of 33 = 94 %.
select pg_temp.ev(2, 'contract.completed', 31), pg_temp.ev(2, 'contract.failed', 2);
select pg_temp.ev(2, 'shop.purchase', 1, '{"kind":"sell","price":1215000}');
select pg_temp.ev(2, 'refinery.complete', 1, '{"count":9}'), pg_temp.ev(2, 'incapacitated', 8), pg_temp.ev(2, 'vehicle.destroyed', 3), pg_temp.ev(2, 'qt.arrived', 12), pg_temp.ev(2, 'blueprint.received', 5);
insert into public.hq_einsaetze (user_id, title, status)
select '00000000-0000-4000-a000-0000000d0001'::uuid, 'E' || g, 'done' from generate_series(1, 4) g
union all select '00000000-0000-4000-a000-0000000d0002'::uuid, 'E' || g, 'done' from generate_series(1, 2) g;
-- Kartograph rank 3 : 3.
insert into public.verse_star_progress (user_id, patch_line, star_key)
select u.id, 'pgtap-' || l, s from auth.users u, generate_series(1, 3) l,
       unnest(array['notes', 'archive', 'loadout', 'comet', 'cx-newship', 'cx-keybinds', 'cx-changed']) s
 where u.email in ('pgtap-duel-1@example.test', 'pgtap-duel-2@example.test');

create temp table t_ids as select
  '00000000-0000-4000-a000-0000000d0001'::uuid a, '00000000-0000-4000-a000-0000000d0002'::uuid b;
create function pg_temp.pick(p jsonb, p_metric text) returns jsonb language sql as $$
  select m from jsonb_array_elements(p -> 'categories') c, jsonb_array_elements(c -> 'metrics') m where m ->> 'key' = p_metric;
$$;
create function pg_temp.pts(p jsonb) returns text language sql as $$ select (p ->> 'me') || ':' || (p ->> 'friend'); $$;
create function pg_temp.act(p_u int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000d000' || p_u, 'role', 'authenticated')::text, true);
$$;

-- The worked example ----------------------------------------------------------
select is(pg_temp.pts(public.social_duel_score(a, b, true, true, true)), '11:9', 'the worked example gives 11 : 9') from t_ids;
select is(pg_temp.pts(public.social_duel_score(b, a, true, true, true)), '9:11', 'the friend sees 9 : 11') from t_ids;
select is(pg_temp.pts(public.social_duel_score(a, b, false, true, true)), '11:9', 'hiding every play value leaves the score unchanged') from t_ids;
select is((select string_agg((c ->> 'me') || ':' || (c ->> 'friend'), ' ' order by o)
             from t_ids, jsonb_array_elements(public.social_duel_score(a, b, true, true, true) -> 'categories') with ordinality x(c, o)),
  '2:2 1:3 3:1 3:1 2:2', 'the five categories add up as in the issue');
select is(pg_temp.pick(public.social_duel_score(a, b, true, true, true), 'success_rate') ->> 'me', '88', 'success rate is a whole percent') from t_ids;
select is((pg_temp.pick(public.social_duel_score(a, b, true, true, true), 'downed_rate') ->> 'friend')::numeric, 0.8, 'downed per play day, one decimal') from t_ids;
select is((pg_temp.pick(public.social_duel_score(a, b, true, true, true), 'sales') ->> 'me')::numeric, 1240000::numeric, 'purchases, negative and garbage amounts add nothing') from t_ids;

-- Grants ------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.friend_duel(uuid)', 'EXECUTE'), 'anon cannot call friend_duel');
select ok(not has_function_privilege('authenticated', 'public.social_duel_score(uuid,uuid,boolean,boolean,boolean)', 'EXECUTE'), 'the scorer is internal');
select ok(not has_function_privilege('authenticated', 'public.social_duel_values(uuid)', 'EXECUTE'), 'the raw values are internal');
select ok(not has_function_privilege('authenticated', 'public.social_visible(uuid,uuid,text)', 'EXECUTE'), 'social_visible stays internal');
select ok(not has_function_privilege('anon', 'public.set_my_play_visibility(boolean)', 'EXECUTE'), 'anon cannot set play visibility');

-- As the player -------------------------------------------------------------------
set local role authenticated;
select pg_temp.act(1);
select is(pg_temp.pts(public.friend_duel('00000000-0000-4000-a000-0000000d0002')), '10:8', 'without sales the same duel is 10 : 8');
select is((public.friend_duel('00000000-0000-4000-a000-0000000d0002') ->> 'scored')::int, 9, 'nine metrics are scored');
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'sales'), null, 'sales is absent while it is switched off');
select is(public.get_my_social_visibility() -> 'general' ->> 'play', 'false', 'play is off without a settings row');
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0002') ->> 'friend_shares_play', 'false', 'a friend without a settings row does not share play');
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') -> 'friend', 'null'::jsonb, 'a hidden value is absent from the response');
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') ->> 'friend_points', '2', 'its row still carries the points');
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'contracts_completed') ->> 'friend', '31', 'a stats value stays visible');
select ok(public.friend_duel('00000000-0000-4000-a000-0000000d0002')::text !~ 'day"|days"\s*:\s*10|dest_|play_days', 'no play-day count, place or event in the response');

-- One side sharing is not enough
select public.set_my_play_visibility(true);
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') -> 'friend', 'null'::jsonb, 'my yes alone reveals nothing');
-- An old client saves its four switches
select public.set_my_social_visibility(true, false, true, true);
select is(public.get_my_social_visibility() -> 'general' ->> 'play', 'true', 'the old general setter leaves play alone');

select pg_temp.act(2);
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0001'), 'refinery') -> 'friend', 'null'::jsonb, 'Kira sees nothing either before she shares');
select public.set_friend_play_visibility('00000000-0000-4000-a000-0000000d0001', true);
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0001'), 'refinery') ->> 'friend', '6', 'both share: the value appears');
select is(pg_temp.pts(public.friend_duel('00000000-0000-4000-a000-0000000d0001')), '8:10', 'mirrored and unchanged by the switch');
-- An old client clears its four overrides: the play override must survive
select public.set_friend_visibility('00000000-0000-4000-a000-0000000d0001', null, null, null, null);
select is(public.get_my_social_visibility() -> 'overrides' -> 0 ->> 'play', 'true', 'four NULLs keep an override that holds play');
select public.set_friend_play_visibility('00000000-0000-4000-a000-0000000d0001', null);
select is(jsonb_array_length(public.get_my_social_visibility() -> 'overrides'), 0, 'five NULLs remove the override');

-- stats is the way out, from either side
select public.set_friend_visibility('00000000-0000-4000-a000-0000000d0001', null, null, null, false);
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0001'), '{"status":"off","off_by_me":true}'::jsonb, 'stats off on my side: no score, no metric');
select pg_temp.act(1);
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), '{"status":"off","off_by_me":false}'::jsonb, 'stats off on the friend''s side: no score, no metric');

-- A friend without live sync: unknown, not zero
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0004'), 'contracts_completed') ->> 'status', 'no_data', 'no live sync is no data');
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0004'), 'refinery') ->> 'status', 'not_comparable', 'a hidden value does not say why');
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0004') -> 'me', 'null'::jsonb, 'fewer than three scored metrics give no score');

reset role;
insert into public.social_visibility_overrides (user_id, friend_id, presence)
values ('00000000-0000-4000-a000-0000000d0004', '00000000-0000-4000-a000-0000000d0001', false);
set local role authenticated;
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0004'), 'contracts_completed') ->> 'status', 'not_comparable', 'hidden presence: the missing sync is not named');

-- Today's play does not count
insert into public.hq_live_events (id, type, data, at) select 'today-' || g, 'contract.completed', '{}', now() from generate_series(1, 20) g;
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0004'), 'contracts_completed') ->> 'me', '42', 'events of today are not counted');

-- No probing: an own number changed on the same day changes nothing, tomorrow it counts
reset role;
delete from public.social_visibility_overrides;
set local role authenticated;
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') ->> 'friend_points', '2', 'before the probe the friend leads');
insert into public.hq_live_events (id, type, data, at)
select 'probe-' || g, 'refinery.complete', '{"count":999999}', ((now() at time zone 'utc')::date - 1)::timestamp at time zone 'utc' from generate_series(1, 2200) g;
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') ->> 'friend_points', '2', 'changing an own number does not change today''s points');
select throws_ok($$ select * from public.social_duel_daily $$, '42501', null, 'the daily numbers are internal');
reset role;
update public.social_duel_daily set day = day - 1;
set local role authenticated;
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') ->> 'me', '2147483647', 'the next day counts it, capped instead of failing');
select is(pg_temp.pick(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), 'refinery') ->> 'me_points', '2', 'and scores it');

-- Nobody else
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0003'), null, 'a stranger gives null');
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0099'), null, 'a missing account gives null');
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0001'), null, 'oneself gives null');
select throws_ok($$ select public.set_friend_play_visibility('00000000-0000-4000-a000-0000000d0003', true) $$, '42501', null, 'no play override for a stranger');
reset role;
update public.profiles set suspended_at = now() where id = '00000000-0000-4000-a000-0000000d0005';
delete from public.friendships where user_high = '00000000-0000-4000-a000-0000000d0002';
set local role authenticated;
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0005'), null, 'a suspended friend gives null');
select is(public.friend_duel('00000000-0000-4000-a000-0000000d0002'), null, 'an ended friendship gives null on the next read');

select * from finish();
rollback;
