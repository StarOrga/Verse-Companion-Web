-- Shared sessions with a join code (migration 20270102090000_crew_sessions.sql) and the salvage run log
-- (20270102090100_hq_salvage_runs.sql). Contract: docs/contracts/industry-session.md part B.
--
-- Asserts: no direct table access, the reading functions are stable (GET), every refusal is an answer and not an
-- exception, codes (case, dashes, wrong, old, closed, removed, the throttle), who may what, only the contract's fields
-- are stored, revisions and deletions, blocks, the 24 hour and 30 day end, account reset, and the run log's RLS.
begin;
create extension if not exists pgtap with schema extensions;
select plan(67);

insert into auth.users (id, email, created_at)
select ('00000000-0000-4000-a000-0000000e00' || lpad(to_hex(i), 2, '0'))::uuid, 'pgtap-crew-' || i || '@example.test', now() - interval '30 days'
from generate_series(1, 6) i;
insert into public.profiles (id, is_approved, display_name)
select u.id, u.email <> 'pgtap-crew-6@example.test', 'Crew ' || right(u.id::text, 1) from auth.users u where u.email like 'pgtap-crew-%@example.test'
on conflict (id) do update set is_approved = excluded.is_approved, display_name = excluded.display_name;
insert into public.hq_einsaetze (user_id, id, title) values
  ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e1001', 'Mining night'),
  ('00000000-0000-4000-a000-0000000e0002', '00000000-0000-4000-a000-0000000e1002', 'Somebody else');
-- u1 and u4 blocked each other's view; u1 and u3 are friends and share the operation.
insert into public.user_blocks (blocker_id, blocked_id) values ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e0004');
insert into public.friendships (user_low, user_high) values ('00000000-0000-4000-a000-0000000e0001', '00000000-0000-4000-a000-0000000e0003');
insert into public.friend_shares (owner_id, kind, einsatz_id, shared_with)
values ('00000000-0000-4000-a000-0000000e0001', 'einsatz', '00000000-0000-4000-a000-0000000e1001', '00000000-0000-4000-a000-0000000e0003');

create temp table t_ctx (k text primary key, v text);
grant all on t_ctx to authenticated;
create function pg_temp.act(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-a000-0000000e000' || n, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.sid() returns uuid language sql as $$ select v::uuid from t_ctx where k = 'sid' $$;
create function pg_temp.entry(p_type text, p_data jsonb, p_n integer default 1, p_deleted boolean default false) returns jsonb language sql as $$
  select jsonb_build_object('id', '00000000-0000-4000-b000-0000000000' || lpad(p_n::text, 2, '0'), 'type', p_type, 'data', p_data, 'deleted', p_deleted);
$$;

-- Grants -----------------------------------------------------------------------
select ok(not exists (
  select 1 from unnest(array['crew_sessions', 'crew_session_members', 'crew_session_entries', 'crew_session_tries']) t
  where has_table_privilege('authenticated', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('anon', 'public.' || t, 'SELECT,INSERT,UPDATE,DELETE')
), 'no client role reaches a session table');
select ok(not exists (
  select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'crew\_session%' and has_function_privilege('anon', p.oid, 'execute')
), 'anon may call none of the functions');
select is((select array_agg(p.proname::text order by p.proname) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname like 'crew\_session%' and has_function_privilege('authenticated', p.oid, 'execute')),
  array['crew_session_close', 'crew_session_create', 'crew_session_done', 'crew_session_join', 'crew_session_leave', 'crew_session_mine', 'crew_session_new_code',
        'crew_session_put', 'crew_session_remove', 'crew_session_role', 'crew_session_shares', 'crew_session_state', 'crew_sessions_of_einsatz'],
  'members may call the contract and nothing of the inside');
select ok((select bool_and(p.provolatile = 's') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('crew_session_mine', 'crew_session_state')),
  'reading is stable, so a GET works');

set local role authenticated;
-- Create -----------------------------------------------------------------------
select pg_temp.act(6);
select is(public.crew_session_mine() ->> 'error', 'not-allowed', 'an account that is not approved gets an answer, no exception');
select pg_temp.act(1);
select is(public.crew_session_mine(), '{"ok": true, "version": 1, "sessions": []}'::jsonb, 'nothing yet, contract version 1');
select is(public.crew_session_create('  ', 'mining', null) ->> 'error', 'invalid', 'a name is needed');
select is(public.crew_session_create('Night', 'trading', null) ->> 'error', 'invalid', 'mining or salvage');
select is(public.crew_session_create('Night', 'mining', '00000000-0000-4000-a000-0000000e1002') ->> 'error', 'invalid', 'not with somebody else''s operation');
insert into t_ctx select 'made', public.crew_session_create(' Night   run ', 'mining', '00000000-0000-4000-a000-0000000e1001')::text;
insert into t_ctx select 'sid', (v::jsonb -> 'session') ->> 'id' from t_ctx where k = 'made';
insert into t_ctx select 'code', (v::jsonb -> 'session') ->> 'code' from t_ctx where k = 'made';
select ok((select v ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$' from t_ctx where k = 'code'), 'eight characters nobody mixes up');
select is((select (v::jsonb -> 'session') - 'id' - 'code' - 'createdAt' - 'changedAt' from t_ctx where k = 'made'),
  '{"name": "Night run", "kind": "mining", "ownerId": "00000000-0000-4000-a000-0000000e0001", "einsatzId": "00000000-0000-4000-a000-0000000e1001", "state": "open", "shareMode": "equal", "revision": 1}'::jsonb,
  'the session of the contract');
select is(jsonb_array_length(public.crew_session_mine() -> 'sessions'), 1, 'it is listed');

-- Join -------------------------------------------------------------------------
select pg_temp.act(2);
select is(public.crew_session_state(pg_temp.sid(), 0) ->> 'error', 'not-found', 'without the code it does not exist');
select is(public.crew_session_join('ZZZZ2222', null) ->> 'error', 'not-found', 'a wrong code');
select is(public.crew_session_join((select lower(left(v, 4)) || '- ' || right(v, 4) from t_ctx where k = 'code'), 'pilot') #>> '{session,id}',
  (select v from t_ctx where k = 'sid'), 'case, spaces and dashes do not matter');
select is(public.crew_session_join((select v from t_ctx where k = 'code'), 'scout') ->> 'ok', 'true', 'joining again is the same answer');
select is((select m ->> 'role' from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'members') m where m ->> 'userId' like '%e0002'), 'pilot', 'and changes nothing');
select is((select m ->> 'name' from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'members') m where m ->> 'userId' like '%e0001'), 'Crew 1', 'members carry their name');
select pg_temp.act(4);
select is(public.crew_session_join((select v from t_ctx where k = 'code'), null) ->> 'error', 'not-found', 'blocked by the owner: the same answer as a wrong code');

-- The operation's people -------------------------------------------------------
select pg_temp.act(3);
select is(public.crew_sessions_of_einsatz('00000000-0000-4000-a000-0000000e1001') #>> '{sessions,0,code}', (select v from t_ctx where k = 'code'), 'who shares the operation sees its session and the code');
select is(public.crew_sessions_of_einsatz('00000000-0000-4000-a000-0000000e1001') #> '{sessions,0,joined}', 'false'::jsonb, 'and that they are not in it');
select pg_temp.act(2);
select is(public.crew_sessions_of_einsatz('00000000-0000-4000-a000-0000000e1001') ->> 'error', 'not-found', 'a member of the session who does not share the operation sees nothing of it');
select pg_temp.act(3);
select is(public.crew_session_join((select v from t_ctx where k = 'code'), null) ->> 'ok', 'true', 'the friend joins');

-- Entries ----------------------------------------------------------------------
select pg_temp.act(2);
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('rock', '{"signal": 7170, "mass": 12000.555, "resistance": 250, "place": "secret", "materialId": "gold", "note": " two\n rocks "}')) ->> 'ok', 'true', 'a rock');
select is((select e -> 'data' from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'entries') e),
  '{"signal": 7170, "mass": 12000.56, "resistance": null, "instability": null, "materialId": "gold", "rocks": null, "note": "two rocks"}'::jsonb,
  'only the fields of the contract, each inside its range');
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('rock', '{"place": "secret"}', 2)) ->> 'error', 'invalid', 'nothing useful left');
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('wreck', '{"label": "x"}')) ->> 'error', 'invalid', 'an entry keeps its type');
select is(public.crew_session_put(pg_temp.sid(), '{"id": "nope", "type": "rock", "data": {"signal": 1}}') ->> 'error', 'invalid', 'an id is a uuid');
select is(public.crew_session_put(pg_temp.sid(), null) ->> 'error', 'invalid', 'no entry at all');
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('job', '{"startedAt": "2027-13-45T10:00:00Z"}', 3)) ->> 'error', 'invalid', 'a time that does not exist');
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('job', '{"startedAt": "2027-01-01T11:00:00+01:00", "refineryId": "arc-l1", "minutes": 84, "fee": 1200, "lines": [{"materialId": "gold", "scu": 4.5}, {"materialId": "gold", "scu": 0}, 7]}', 3)) ->> 'ok', 'true', 'a job');
select is((select e -> 'data' from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'entries') e where e ->> 'type' = 'job'),
  '{"refineryId": "arc-l1", "methodId": null, "startedAt": "2027-01-01T10:00:00.000Z", "minutes": 84, "fee": 1200, "lines": [{"materialId": "gold", "scu": 4.5, "quality": null}]}'::jsonb, 'in UTC, without the empty lines');
insert into t_ctx select 'rev', public.crew_session_state(pg_temp.sid(), 0) #>> '{session,revision}';
select pg_temp.act(3);
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('rock', '{"signal": 1}')) ->> 'error', 'not-allowed', 'a member does not change the entry of another');
select is(public.crew_session_done(pg_temp.sid(), '00000000-0000-4000-b000-000000000001', true) ->> 'ok', 'true', 'but marks it as done');
select is((select jsonb_agg(e ->> 'type') from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), (select v::bigint from t_ctx where k = 'rev')) -> 'entries') e), '["rock"]'::jsonb, 'only what changed since travels');
select pg_temp.act(1);
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('rock', '{"signal": 3585}')) ->> 'ok', 'true', 'the owner may change it');
select is((select (e ->> 'authorId') || ' ' || (e ->> 'doneAt' is not null)::text from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'entries') e where e ->> 'type' = 'rock'),
  '00000000-0000-4000-a000-0000000e0002 true', 'author and done mark stay');
insert into t_ctx select 'rev2', public.crew_session_state(pg_temp.sid(), 0) #>> '{session,revision}';
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('rock', '{}', 1, true)) ->> 'ok', 'true', 'deleting');
select is((select e ->> 'deletedAt' is not null and e -> 'data' = '{}'::jsonb from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), (select v::bigint from t_ctx where k = 'rev2')) -> 'entries') e), true, 'is told to who knew it, without the content');
select is(jsonb_array_length(public.crew_session_state(pg_temp.sid(), 0) -> 'entries'), 1, 'and to nobody who starts new');
select is(public.crew_session_done(pg_temp.sid(), '00000000-0000-4000-b000-000000000001', false) ->> 'error', 'not-found', 'a deleted entry has no done mark');

-- Roles, shares, members ---------------------------------------------------------
select pg_temp.act(2);
select is(public.crew_session_role(pg_temp.sid(), 'captain') ->> 'error', 'invalid', 'a role of the work orders');
select is(public.crew_session_role(pg_temp.sid(), 'refiner') ->> 'ok', 'true', 'the own role');
select is(public.crew_session_shares(pg_temp.sid(), 'custom', null) ->> 'error', 'not-allowed', 'shares are the owner''s');
select is(public.crew_session_leave(pg_temp.sid()) ->> 'ok', 'true', 'a member leaves');
select is(public.crew_session_state(pg_temp.sid(), 0) ->> 'error', 'not-a-member', 'and sees no more');
select is(public.crew_session_join((select v from t_ctx where k = 'code'), null) ->> 'ok', 'true', 'and comes back with the code');
select is((select m ->> 'role' from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'members') m where m ->> 'userId' like '%e0002'), 'refiner', 'with the role they had');
select pg_temp.act(1);
select is(public.crew_session_shares(pg_temp.sid(), 'custom', '{"00000000-0000-4000-a000-0000000e0002": 2.505, "00000000-0000-4000-a000-0000000e0003": -1}') ->> 'error', 'invalid', 'no negative units');
select is(public.crew_session_shares(pg_temp.sid(), 'custom', '{"00000000-0000-4000-a000-0000000e0002": 2.5}') ->> 'ok', 'true', 'units per member');
select is((select (m -> 'shares')::text from jsonb_array_elements(public.crew_session_state(pg_temp.sid(), 0) -> 'members') m where m ->> 'userId' like '%e0002')::numeric, 2.5, 'are stored');
select is(public.crew_session_leave(pg_temp.sid()) ->> 'error', 'not-allowed', 'the owner closes instead of leaving');
select is(public.crew_session_remove(pg_temp.sid(), '00000000-0000-4000-a000-0000000e0002') ->> 'ok', 'true', 'the owner takes a member out');
insert into t_ctx select 'new', public.crew_session_new_code(pg_temp.sid()) ->> 'code';
select pg_temp.act(3);
select is(public.crew_session_new_code(pg_temp.sid()) ->> 'error', 'not-allowed', 'a new code is the owner''s');
select is(public.crew_session_state(pg_temp.sid(), 0) #>> '{session,code}', (select v from t_ctx where k = 'new'), 'every member can bring the next one');
select pg_temp.act(2);
select is(public.crew_session_join((select v from t_ctx where k = 'new'), null) ->> 'error', 'not-found', 'a removed one does not come back, also not with the new code');
select is(public.crew_session_join((select v from t_ctx where k = 'code'), null) ->> 'error', 'not-found', 'the old code is dead');
-- Guessing: this account has three wrong ones by now.
do $$ begin for i in 1..7 loop perform public.crew_session_join('ZZZZ2222', null); end loop; end $$;
select is(public.crew_session_join('ZZZZ2222', null) ->> 'error', 'too-many-tries', 'the eleventh wrong code of an hour');

-- The end ------------------------------------------------------------------------
reset role;
update public.crew_sessions set changed_at = now() - interval '25 hours' where id = pg_temp.sid();
set local role authenticated;
select pg_temp.act(3);
select is(public.crew_session_state(pg_temp.sid(), 0) #>> '{session,state}', 'closed', 'a day after the last change it is closed, and stays readable');
select is(public.crew_session_put(pg_temp.sid(), pg_temp.entry('rock', '{"signal": 1}', 9)) ->> 'error', 'closed', 'and takes nothing more');
select is(public.crew_session_mine() -> 'sessions', '[]'::jsonb, 'and is no open session of anybody');
reset role;
update public.crew_sessions set changed_at = now() - interval '32 days' where id = pg_temp.sid();
select public.crew_sessions_purge();
select is((select count(*)::integer from public.crew_session_entries where session_id = pg_temp.sid()), 0, '30 days later it is gone with its entries');

-- Run log and reset ----------------------------------------------------------------
set local role authenticated;
select pg_temp.act(1);
insert into public.hq_salvage_runs (id, started_at, wrecks) values ('00000000-0000-4000-c000-000000000001', now(), '[{"label": "x"}]');
select is((select count(*)::integer from public.hq_salvage_runs), 1, 'the own run');
select throws_ok($$insert into public.hq_salvage_runs (id, user_id, started_at) values ('00000000-0000-4000-c000-000000000002', '00000000-0000-4000-a000-0000000e0002', now())$$, '42501', null, 'not in somebody else''s name');
select pg_temp.act(2);
select is((select count(*)::integer from public.hq_salvage_runs), 0, 'nobody else sees it');
select pg_temp.act(1);
select is(public.crew_session_create('Reset me', 'salvage', null) ->> 'ok', 'true', 'a session before the reset');
select public.reset_my_account();
reset role;
select is((select count(*)::integer from public.hq_salvage_runs where user_id = '00000000-0000-4000-a000-0000000e0001')
  + (select count(*)::integer from public.crew_sessions where owner_id = '00000000-0000-4000-a000-0000000e0001'), 0, 'an account reset takes runs and sessions along');

select * from finish();
rollback;
