-- Standing checks in policies run once per statement (migration 20261227000800):
-- `(select public.is_approved())` instead of `is_approved()`, and nobody sees or
-- writes a row more or less for it. Proof: every table with such a policy is read,
-- emptied and written as six kinds of account, once with the policies as they are
-- and once with the calls bare again; both answers must be the same.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

create temp table bare on commit drop as
  select tablename, policyname, qual, with_check from pg_policies
   where schemaname = 'public'
     and coalesce(qual, '') || coalesce(with_check, '') ~ '(is_approved|is_admin|is_collaborator|current_user_role)\(\)';

select cmp_ok((select count(*) from bare), '>', 90::bigint, 'the checks stand in the policies');
-- A new policy with a bare call fails here: write (select public.is_admin()).
select is_empty(
  $$select tablename, policyname from bare
     where regexp_replace(coalesce(qual, '') || ' ' || coalesce(with_check, ''),
             '\( SELECT (public\.)?(is_approved|is_admin|is_collaborator|current_user_role)\(\) AS \w+\)', '', 'g')
           ~ '(is_approved|is_admin|is_collaborator|current_user_role)\(\)'$$,
  'no policy calls a standing check per row');

-- Accounts: 1 unapproved, 2 approved, 3 suspended, 4 collaborator, 5 admin; 0 has no profile.
insert into auth.users (id, email)
  select ('00000000-0000-4000-a000-00000000c80' || i)::uuid, 'pgtap-once' || i || '@example.test' from generate_series(1, 5) i;
update public.profiles p set
    is_approved = right(p.id::text, 1) <> '1',
    role = case right(p.id::text, 1) when '4' then 'collaborator' when '5' then 'admin' else 'viewer' end,
    suspended_at = case when right(p.id::text, 1) = '3' then now() end
 where p.id::text like '00000000-0000-4000-a000-00000000c80_';

-- Rows of everybody.
do $$
declare v uuid; n int; t text;
begin
  -- The write guards of these tables ask for a signed-in caller; the fixture has none.
  foreach t in array array['hangar_ships', 'hq_supplies', 'hq_live_events', 'friend_requests', 'admin_feedback', 'admin_feedback_messages', 'feedback_author_messages'] loop
    execute format('alter table public.%I disable trigger user', t);
  end loop;
  for n in 1..5 loop
    v := ('00000000-0000-4000-a000-00000000c80' || n)::uuid;
    insert into public.hangar_ships (user_id, ship_class_name) values (v, 'pgtap_ship');
    insert into public.hq_supplies (user_id, id, name) values (v, 'pgtap', 'Medpen');
    insert into public.hq_live_events (user_id, id, type, at) values (v, 'pgtap', 'kill', now());
    insert into public.verse_seen (user_id, item_key) values (v, 'pgtap');
    insert into public.friend_requests (requester_id, addressee_id) values (v, ('00000000-0000-4000-a000-00000000c80' || 1 + n % 5)::uuid);
    insert into public.moderation_actions (user_id, kind) values (v, 'warning');
    insert into public.admin_feedback (id, author_id, body, source)
      values (('00000000-0000-4000-b000-00000000c80' || n)::uuid, v, 'pgtap', case n when 5 then 'admin' else 'user' end);
    insert into public.admin_feedback_messages (feedback_id, author_id, body) values (('00000000-0000-4000-b000-00000000c80' || n)::uuid, v, 'pgtap');
    insert into public.feedback_author_messages (feedback_id, author_id, body) values (('00000000-0000-4000-b000-00000000c80' || n)::uuid, v, 'pgtap');
  end loop;
  insert into public.translation_ledger (month, usd) values ('2020-01-01', 1);
  insert into public.desktop_connections (user_id, product) values ('00000000-0000-4000-a000-00000000c802', 'starscape');
  foreach t in array array['hangar_ships', 'hq_supplies', 'hq_live_events', 'friend_requests', 'admin_feedback', 'admin_feedback_messages', 'feedback_author_messages'] loop
    execute format('alter table public.%I enable trigger user', t);
  end loop;
end $$;

-- What one account may do: rows read and rows deletable per table, plus some inserts (row count or SQLSTATE).
create function pg_temp.probe(p_who int) returns jsonb language plpgsql as $$
declare
  uid text := '00000000-0000-4000-a000-00000000c80' || p_who;
  t text; n bigint; stmt text; res jsonb := '{}';
  tables text[] := array(select distinct tablename::text from bare order by 1);
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  foreach t in array tables loop
    foreach stmt in array array['select 1 from public.%I', 'delete from public.%I where true'] loop
      begin
        execute format(stmt, t);
        get diagnostics n = row_count;
        raise exception 'undo' using errcode = 'PT999', detail = n::text;
      exception when others then
        get stacked diagnostics uid = pg_exception_detail;
        res := res || jsonb_build_object(left(stmt, 6) || ' ' || t, case when sqlstate = 'PT999' then uid else sqlstate end);
      end;
    end loop;
  end loop;
  uid := '00000000-0000-4000-a000-00000000c80' || p_who;
  foreach stmt in array array[
    format('insert into public.hangar_ships (user_id, ship_class_name) values (%L, ''pgtap_new'')', uid),
    format('insert into public.hq_supplies (user_id, id, name) values (%L, ''new'', ''Medpen'')', uid),
    format('insert into public.verse_seen (user_id, item_key) values (%L, ''new'')', uid),
    format('insert into public.admin_feedback (author_id, body, source) values (%L, ''new'', ''user'')', uid),
    format('insert into public.admin_feedback (author_id, body, source) values (%L, ''new'', ''admin'')', uid),
    'insert into public.translation_ledger (month, usd) values (''2020-02-01'', 1)',
    'update public.profiles set display_name = ''x'' where id::text like ''00000000-0000-4000-a000-00000000c80_''',
    'update public.admin_feedback set body = ''x'' where body = ''pgtap'''
  ] loop
    begin
      execute stmt;
      get diagnostics n = row_count;
      raise exception 'undo' using errcode = 'PT999', detail = n::text;
    exception when others then
      get stacked diagnostics t = pg_exception_detail;
      res := res || jsonb_build_object(left(stmt, 90), case when sqlstate = 'PT999' then t else sqlstate end);
    end;
  end loop;
  perform set_config('role', 'none', true);
  return res;
end $$;

create temp table seen on commit drop as select i as who, null::jsonb as once, null::jsonb as per_row from generate_series(0, 5) i;
update seen set once = pg_temp.probe(who);

do $$
declare
  r record;
  c_re constant text := '\( SELECT (?:public\.)?(is_approved|is_admin|is_collaborator|current_user_role)\(\) AS \w+\)';
begin
  for r in select * from bare loop
    execute format('alter policy %I on public.%I', r.policyname, r.tablename)
         || coalesce(' using (' || regexp_replace(r.qual, c_re, 'public.\1()', 'g') || ')', '')
         || coalesce(' with check (' || regexp_replace(r.with_check, c_re, 'public.\1()', 'g') || ')', '');
  end loop;
end $$;
update seen set per_row = pg_temp.probe(who);

select is(once, per_row, 'same rows and same refusals, account ' || who) from seen order by who;

-- And the answers are the right ones.
select is((select once ->> 'select hangar_ships' from seen where who = 1), '0', 'an unapproved account reads none of its rows');
select is((select once ->> 'select hangar_ships' from seen where who = 2), '1', 'an approved one reads its own');
select is((select once ->> 'select hangar_ships' from seen where who = 3), '0', 'a suspended one reads none');
select cmp_ok((select (once ->> 'select admin_feedback')::int from seen where who = 5), '>=', 5, 'an admin reads the whole board');

select * from finish();
rollback;
