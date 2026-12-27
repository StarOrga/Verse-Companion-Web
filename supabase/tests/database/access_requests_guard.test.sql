-- Migration 20261227000400_access_requests_caller_cap.sql: a cap per caller, and
-- no answer that tells whether an address has applied. begin ... rollback, real roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);
delete from public.access_requests; -- rolled back; the caps count the whole table

create function pg_temp.from_ip(p_headers json) returns void language sql as $$
  select set_config('request.headers', p_headers::text, true);
$$;
-- What PostgREST tells a caller who asks for it (Prefer: count=exact): rows inserted.
create function pg_temp.apply(p_email text) returns int language plpgsql as $$
declare n int;
begin
  insert into public.access_requests (email, handle, message, status, caller) values (p_email, 'H', 'M', 'accepted', 'forged');
  get diagnostics n = row_count;
  return n;
end $$;

set local role anon;
select pg_temp.from_ip('{"cf-connecting-ip": "203.0.113.1", "x-forwarded-for": "9.9.9.9, 203.0.113.1"}');

-- Probe ----------------------------------------------------------------------------
select is(pg_temp.apply('pgtap-a@example.test'), 1, 'a first application is taken');
select is(pg_temp.apply(' PGTAP-A@example.test'), 1, 'a second one for the address answers the same');
reset role;
select is((select count(*)::int from public.access_requests where status = 'pending'), 1, 'the queue holds one');
select results_eq($$ select status, handle, message from public.access_requests where status <> 'pending' $$,
  $$ values ('duplicate', null::text, null::text) $$, 'the second is only noted');
select isnt((select caller from public.access_requests limit 1), 'forged', 'the caller cannot name themselves');
select ok((select bool_and(caller is not null and caller not like '%203.0%') from public.access_requests), 'and no address is stored');

-- A cap per caller, reached the same way by new and by known addresses ---------------
set local role anon;
select is(pg_temp.apply('pgtap-a@example.test') + pg_temp.apply('pgtap-b@example.test') + pg_temp.apply('pgtap-c@example.test'), 3, 'five in an hour');
select throws_ok($$ select pg_temp.apply('pgtap-d@example.test') $$, '53400', null, 'not a sixth');
select throws_ok($$ select pg_temp.apply('pgtap-a@example.test') $$, '53400', null, 'nor for an address that has applied');
select pg_temp.from_ip('{"cf-connecting-ip": "203.0.113.1", "x-forwarded-for": "8.8.8.8"}');
select throws_ok($$ select pg_temp.apply('pgtap-d@example.test') $$, '53400', null, 'an invented x-forwarded-for does not help');
select pg_temp.from_ip('{"cf-connecting-ip": "203.0.113.2"}');
select is(pg_temp.apply('pgtap-d@example.test'), 1, 'somebody else still gets through');

-- IPv6: one /64 is one caller ----------------------------------------------------------
select pg_temp.from_ip(json_build_object('cf-connecting-ip', '2001:db8:1:1::' || i)), pg_temp.apply('pgtap-v6-' || i || '@example.test') from generate_series(1, 5) i;
select pg_temp.from_ip('{"cf-connecting-ip": "2001:db8:1:1::99"}');
select throws_ok($$ select pg_temp.apply('pgtap-v6@example.test') $$, '53400', null, 'a new address from the same /64 is the same caller');

-- Without or with a broken header: no shared cap ------------------------------------------
select pg_temp.from_ip('{"cf-connecting-ip": "nonsense"}');
select is((select sum(pg_temp.apply('pgtap-x-' || i || '@example.test'))::int from generate_series(1, 20) i), 20, 'unknown callers do not lock each other out');
select set_config('request.headers', '', true);
select is(pg_temp.apply('pgtap-y@example.test'), 1, 'nor does a request without headers fail');

-- What else held before ---------------------------------------------------------------------
select throws_ok($$ select pg_temp.apply('nobody') $$, '22023', null, 'an address that is none');
select throws_ok($$ select * from public.access_requests $$, '42501', null, 'anon reads nothing');
reset role;
insert into public.access_requests (email) select 'pgtap-f-' || i || '@example.test' from generate_series(1, 100 - (select count(*)::int from public.access_requests)) i;
set local role anon;
select pg_temp.from_ip('{"cf-connecting-ip": "203.0.113.3"}');
select throws_ok($$ select pg_temp.apply('pgtap-z@example.test') $$, '53400', null, 'a flood from many addresses still stops');

-- Retention: the hash is gone within two hours (privacy page, legal.privacy.account.p7) --------
-- The hourly job itself is run here, as scheduled.
reset role;
delete from public.access_requests;
set local role anon;
select pg_temp.from_ip('{"cf-connecting-ip": "203.0.113.4"}');
select pg_temp.apply('pgtap-r' || i || '@example.test') from generate_series(1, 5) i;
reset role;
update public.access_requests set created_at = now() - interval '61 minutes' where email <> 'pgtap-r5@example.test';
create function pg_temp.run_job() returns void language plpgsql as $$
begin
  execute (select command from cron.job where jobname = 'access-requests-forget-caller' and active);
end $$;
select is((select schedule from cron.job where jobname = 'access-requests-forget-caller'), '12 * * * *', 'the clean-up runs every hour');
select lives_ok($$ select pg_temp.run_job() $$, 'and works');
select is((select array_agg(email::text order by email) from public.access_requests where caller is not null),
  array['pgtap-r5@example.test'], 'a hash older than an hour is gone, a younger one still counts');
select is((select count(*)::int from public.access_requests where status = 'pending'), 5, 'the applications themselves stay');
set local role anon;
select is(pg_temp.apply('pgtap-r6@example.test'), 1, 'after the hour the caller may apply again');
reset role;

select * from finish();
rollback;
