-- Shared session of a crew with a join code: one evening of one group, who is in it, which rocks are marked, which
-- refinery jobs and wrecks belong to it. Contract with the desktop app, version 1: docs/contracts/industry-session.md
-- part B (names of the functions, parameters, answers and error words are fixed there).
--
-- HOW
--   Four tables WITHOUT any client grant or policy (like sc_groups, 20261107120000): the crew_session_* functions are
--   the only way in. Every answer is {"ok": true, ...} or {"ok": false, "error": "<word>"}, never an exception, so a
--   failed join attempt stays counted.
--   Only what a player typed is stored: crew_session_clean() writes the fields of the contract and drops every other.
--   A session closes itself 24 hours after the last change: crew_session_live() reads it that way at once, the nightly
--   crew_sessions_purge() writes it down and deletes a closed session after 30 days with its members and entries.
--   `revision` counts every change of a session; an entry carries the revision of its last change, so a client asks
--   for what changed since its own.
--   Blocked, suspended and unapproved accounts: as in the groups. The session of such an owner does not exist for the
--   other side, such a member and their entries are left out of the lists.
--   crew_sessions_of_einsatz() is not part of the contract: it shows the people an Einsatz is shared with (its group
--   or friends) the open sessions of it, so they join without typing a code.
--
-- Cost of applying: four CREATE TABLE on empty tables, functions, one cron job. No existing row is read or changed.
-- The foreign keys take a short lock on auth.users and hq_einsaetze. Safe to run twice.
--
-- ROLLBACK (all sessions are lost): select cron.unschedule('crew-sessions-purge'); then drop the functions
--   public.crew_session* and public.crew_sessions_*, then the tables crew_session_entries, crew_session_members,
--   crew_session_tries, crew_sessions; notify pgrst, 'reload schema'.

set local lock_timeout = '5s';

create table if not exists public.crew_sessions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  kind        text not null check (kind in ('mining', 'salvage')),
  owner_id    uuid not null references auth.users (id) on delete cascade,
  einsatz_id  uuid references public.hq_einsaetze (id) on delete set null,
  state       text not null default 'open' check (state in ('open', 'closed')),
  share_mode  text not null default 'equal' check (share_mode in ('equal', 'role', 'custom')),
  revision    bigint not null default 1,
  created_at  timestamptz not null default now(),
  changed_at  timestamptz not null default now(),
  closed_at   timestamptz
);
create index if not exists crew_sessions_owner_idx on public.crew_sessions (owner_id);
create index if not exists crew_sessions_einsatz_idx on public.crew_sessions (einsatz_id) where einsatz_id is not null;

create table if not exists public.crew_session_members (
  session_id uuid not null references public.crew_sessions (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('pilot', 'miner', 'turret', 'scout', 'hauler', 'refiner', 'salvager')),
  shares     numeric(6, 2) not null default 1 check (shares between 0 and 9999.99),
  joined_at  timestamptz not null default now(),
  left_at    timestamptz,
  -- Taken out by the owner: no code lets this account in again.
  removed    boolean not null default false,
  primary key (session_id, user_id)
);
create index if not exists crew_session_members_user_idx on public.crew_session_members (user_id);

create table if not exists public.crew_session_entries (
  session_id uuid not null references public.crew_sessions (id) on delete cascade,
  id         uuid not null,
  type       text not null check (type in ('rock', 'job', 'wreck')),
  author_id  uuid not null references auth.users (id) on delete cascade,
  data       jsonb not null check (octet_length(data::text) <= 4096),
  done_at    timestamptz,
  deleted_at timestamptz,
  changed_at timestamptz not null default now(),
  revision   bigint not null,
  primary key (session_id, id)
);
create index if not exists crew_session_entries_revision_idx on public.crew_session_entries (session_id, revision);
create index if not exists crew_session_entries_author_idx on public.crew_session_entries (author_id);

-- Wrong codes, for the throttle only.
create table if not exists public.crew_session_tries (
  user_id uuid not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now()
);
create index if not exists crew_session_tries_user_idx on public.crew_session_tries (user_id, at);

comment on table public.crew_sessions is 'Shared evening of a crew with a join code (contract: docs/contracts/industry-session.md). RPC-only: no policy, no client grant.';
comment on table public.crew_session_members is 'Members of a shared session with role and share units. RPC-only.';
comment on table public.crew_session_entries is 'Rocks, refinery jobs and wrecks somebody typed into a shared session. RPC-only.';

alter table public.crew_sessions enable row level security;
alter table public.crew_session_members enable row level security;
alter table public.crew_session_entries enable row level security;
alter table public.crew_session_tries enable row level security;
revoke all on table public.crew_sessions, public.crew_session_members, public.crew_session_entries, public.crew_session_tries
  from anon, authenticated;

-- ============================================================
-- 1. Helpers (no grant to any client role)
-- ============================================================

create or replace function public.crew_session_no(p_error text)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', p_error);
$$;

-- Open, and changed within the last 24 hours.
create or replace function public.crew_session_live(p_state text, p_changed timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select p_state = 'open' and p_changed > now() - interval '24 hours';
$$;

-- Whether p_viewer may know of p_other at all (the rule of the groups).
create or replace function public.crew_session_sees(p_viewer uuid, p_other uuid)
returns boolean language sql security definer stable set search_path = '' as $$
  select p_viewer = p_other or (public.social_peer_ok(p_other) and not public.is_blocked_between(p_viewer, p_other));
$$;

create or replace function public.crew_session_name(p_user uuid)
returns text language sql security definer stable set search_path = '' as $$
  select coalesce(nullif(btrim(p.display_name), ''), p.username::text, '') from public.profiles p where p.id = p_user;
$$;

-- The session as a member gets it.
create or replace function public.crew_session_json(s public.crew_sessions)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id,
    'code', case when public.crew_session_live(s.state, s.changed_at) then s.code end,
    'name', s.name, 'kind', s.kind, 'ownerId', s.owner_id, 'einsatzId', s.einsatz_id,
    'state', case when public.crew_session_live(s.state, s.changed_at) then 'open' else 'closed' end,
    'shareMode', s.share_mode, 'revision', s.revision, 'createdAt', s.created_at, 'changedAt', s.changed_at);
$$;

create or replace function public.crew_session_new_code_value()
returns text language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  c text;
  b bytea;
begin
  loop
    -- Random bytes of two uuids; a byte past the last full round of the alphabet is skipped, so no sign is likelier.
    b := decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex');
    select string_agg(substr(alphabet, 1 + v % 31, 1), '') into c
      from (select get_byte(b, i) v from generate_series(0, 31) i where i % 16 not in (6, 8) and get_byte(b, i) < 248 limit 8) x;
    exit when char_length(c) = 8 and not exists (select 1 from public.crew_sessions s where s.code = c);
  end loop;
  return c;
end;
$$;

create or replace function public.crew_session_touch(p_id uuid)
returns bigint language sql security definer set search_path = '' as $$
  update public.crew_sessions set revision = revision + 1, changed_at = now() where id = p_id returning revision;
$$;

-- What every change of a session asks first. Null = go on, with the session row locked; else the word of the contract.
create or replace function public.crew_session_gate(p_id uuid, p_owner_only boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  s public.crew_sessions;
  m public.crew_session_members;
begin
  if uid is null then return 'login-required'; end if;
  if not public.is_approved() then return 'not-allowed'; end if;
  select * into s from public.crew_sessions x where x.id = p_id for update;
  if not found or not public.crew_session_sees(uid, s.owner_id) then return 'not-found'; end if;
  select * into m from public.crew_session_members x where x.session_id = p_id and x.user_id = uid;
  if not found then return 'not-found'; end if;
  if m.left_at is not null then return 'not-a-member'; end if;
  if p_owner_only and s.owner_id <> uid then return 'not-allowed'; end if;
  if not public.crew_session_live(s.state, s.changed_at) then return 'closed'; end if;
  return null;
end;
$$;

-- One typed number inside its range, rounded; JSON null for everything else.
create or replace function public.crew_session_num(v jsonb, lo numeric, hi numeric, digits integer default 2)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(case when jsonb_typeof(v) = 'number' and (v #>> '{}')::numeric between lo and hi
    then to_jsonb(trim_scale(round((v #>> '{}')::numeric, digits))) end, 'null'::jsonb);
$$;
create or replace function public.crew_session_id(v jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[A-Za-z0-9_-]{1,80}$' then v else 'null'::jsonb end;
$$;
create or replace function public.crew_session_text(v jsonb, p_max integer)
returns jsonb language sql immutable set search_path = '' as $$
  select to_jsonb(case when jsonb_typeof(v) = 'string' then left(btrim(regexp_replace(v #>> '{}', '[[:space:][:cntrl:]]+', ' ', 'g')), p_max) else '' end);
$$;

-- The fields of the contract and nothing else, each inside its range; null when nothing useful is left.
create or replace function public.crew_session_clean(p_type text, d jsonb)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  r jsonb;
  started timestamptz;
begin
  if jsonb_typeof(d) is distinct from 'object' then return null; end if;
  if p_type = 'rock' then
    r := jsonb_build_object(
      'signal', public.crew_session_num(d -> 'signal', 1, 1000000, 0), 'mass', public.crew_session_num(d -> 'mass', 0, 10000000),
      'resistance', public.crew_session_num(d -> 'resistance', -100, 100), 'instability', public.crew_session_num(d -> 'instability', 0, 100000),
      'materialId', public.crew_session_id(d -> 'materialId'), 'rocks', public.crew_session_num(d -> 'rocks', 1, 99, 0),
      'note', public.crew_session_text(d -> 'note', 200));
    return case when exists (select 1 from jsonb_each(r) e where e.value not in ('null'::jsonb, '""'::jsonb)) then r end;
  elsif p_type = 'job' then
    if coalesce(d ->> 'startedAt', '') !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$' then return null; end if;
    begin
      started := (d ->> 'startedAt')::timestamptz;
    exception when others then
      return null;
    end;
    return jsonb_build_object(
      'refineryId', public.crew_session_id(d -> 'refineryId'), 'methodId', public.crew_session_id(d -> 'methodId'),
      'startedAt', to_char(started at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'minutes', public.crew_session_num(d -> 'minutes', 1, 20160, 0), 'fee', public.crew_session_num(d -> 'fee', 0, 9000000000000000, 0),
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object('materialId', x.l -> 'materialId', 'scu', public.crew_session_num(x.l -> 'scu', 0.01, 1000000),
                                            'quality', public.crew_session_num(x.l -> 'quality', 0, 1000, 0)) order by x.ord)
          from jsonb_array_elements(case when jsonb_typeof(d -> 'lines') = 'array' then d -> 'lines' else '[]'::jsonb end) with ordinality x(l, ord)
         where x.ord <= 20 and jsonb_typeof(x.l) = 'object'
           and public.crew_session_id(x.l -> 'materialId') <> 'null'::jsonb
           and public.crew_session_num(x.l -> 'scu', 0.01, 1000000) <> 'null'::jsonb), '[]'::jsonb));
  elsif p_type = 'wreck' then
    r := jsonb_build_object(
      'shipClass', public.crew_session_id(d -> 'shipClass'), 'label', public.crew_session_text(d -> 'label', 80),
      'rmcScu', public.crew_session_num(d -> 'rmcScu', 0, 1000000), 'cmScu', public.crew_session_num(d -> 'cmScu', 0, 1000000),
      'partsAuec', public.crew_session_num(d -> 'partsAuec', 0, 9000000000000000, 0));
    return case when r -> 'shipClass' <> 'null'::jsonb or r ->> 'label' <> '' then r end;
  end if;
  return null;
end;
$$;

-- Open sessions this account is in (the cap of 10 counts them).
create or replace function public.crew_session_open_count(p_user uuid)
returns integer language sql security definer stable set search_path = '' as $$
  select count(*)::integer from public.crew_session_members m join public.crew_sessions s on s.id = m.session_id
   where m.user_id = p_user and m.left_at is null and public.crew_session_live(s.state, s.changed_at);
$$;

-- ============================================================
-- 2. Reading (stable: the app calls them by GET)
-- ============================================================

create or replace function public.crew_session_mine()
returns jsonb language sql security definer stable set search_path = '' as $$
  select case
    when auth.uid() is null then public.crew_session_no('login-required')
    when not public.is_approved() then public.crew_session_no('not-allowed')
    else jsonb_build_object('ok', true, 'version', 1, 'sessions', coalesce((
      select jsonb_agg(public.crew_session_json(s) order by s.changed_at desc, s.id)
        from public.crew_session_members m
        join public.crew_sessions s on s.id = m.session_id
       where m.user_id = auth.uid() and m.left_at is null
         and public.crew_session_live(s.state, s.changed_at)
         and public.crew_session_sees(auth.uid(), s.owner_id)), '[]'::jsonb))
  end;
$$;

create or replace function public.crew_session_state(p_id uuid, p_since bigint default 0)
returns jsonb language plpgsql security definer stable set search_path = '' as $$
declare
  uid uuid := auth.uid();
  s public.crew_sessions;
  m public.crew_session_members;
begin
  if uid is null then return public.crew_session_no('login-required'); end if;
  if not public.is_approved() then return public.crew_session_no('not-allowed'); end if;
  select * into s from public.crew_sessions x where x.id = p_id;
  if not found or not public.crew_session_sees(uid, s.owner_id) then return public.crew_session_no('not-found'); end if;
  select * into m from public.crew_session_members x where x.session_id = p_id and x.user_id = uid;
  if not found then return public.crew_session_no('not-found'); end if;
  if m.left_at is not null then return public.crew_session_no('not-a-member'); end if;
  return jsonb_build_object(
    'ok', true,
    'session', public.crew_session_json(s),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('userId', x.user_id, 'name', public.crew_session_name(x.user_id), 'role', x.role,
                                          'shares', x.shares, 'joinedAt', x.joined_at, 'leftAt', x.left_at) order by x.joined_at, x.user_id)
        from public.crew_session_members x
       where x.session_id = p_id and public.crew_session_sees(uid, x.user_id)), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'type', e.type, 'authorId', e.author_id, 'data', e.data, 'doneAt', e.done_at,
                                          'deletedAt', e.deleted_at, 'changedAt', e.changed_at, 'revision', e.revision) order by e.revision, e.id)
        from public.crew_session_entries e
       where e.session_id = p_id and e.revision > coalesce(p_since, 0)
         -- Somebody who starts from nothing has nothing to delete.
         and (e.deleted_at is null or coalesce(p_since, 0) > 0)
         and public.crew_session_sees(uid, e.author_id)), '[]'::jsonb));
end;
$$;

-- The open sessions of an Einsatz for everybody it is shared with. Not part of the app contract.
create or replace function public.crew_sessions_of_einsatz(p_einsatz uuid)
returns jsonb language sql security definer stable set search_path = '' as $$
  select case
    when auth.uid() is null then public.crew_session_no('login-required')
    when not public.is_approved() then public.crew_session_no('not-allowed')
    when not exists (select 1 from public.hq_einsaetze e where e.id = p_einsatz and e.deleted_at is null
                      and (e.user_id = auth.uid() or public.einsatz_access(e.id, auth.uid()))) then public.crew_session_no('not-found')
    else jsonb_build_object('ok', true, 'sessions', coalesce((
      select jsonb_agg(public.crew_session_json(s) || jsonb_build_object(
               'members', (select count(*) from public.crew_session_members m where m.session_id = s.id and m.left_at is null and public.crew_session_sees(auth.uid(), m.user_id)),
               'joined', exists (select 1 from public.crew_session_members m where m.session_id = s.id and m.user_id = auth.uid() and m.left_at is null))
               order by s.changed_at desc, s.id)
        from public.crew_sessions s
       where s.einsatz_id = p_einsatz and public.crew_session_live(s.state, s.changed_at)
         and public.crew_session_sees(auth.uid(), s.owner_id)
         and not exists (select 1 from public.crew_session_members m where m.session_id = s.id and m.user_id = auth.uid() and m.removed)), '[]'::jsonb))
  end;
$$;

-- ============================================================
-- 3. Changing
-- ============================================================

create or replace function public.crew_session_create(p_name text, p_kind text, p_einsatz uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  v_name text := public.crew_session_text(to_jsonb(p_name), 80) #>> '{}';
  s public.crew_sessions;
begin
  if uid is null then return public.crew_session_no('login-required'); end if;
  if not public.is_approved() then return public.crew_session_no('not-allowed'); end if;
  if v_name = '' or p_kind is null or p_kind not in ('mining', 'salvage') then return public.crew_session_no('invalid'); end if;
  -- Only an own Einsatz: closing the session offers work orders of the owner for it.
  if p_einsatz is not null and not exists (
    select 1 from public.hq_einsaetze e where e.id = p_einsatz and e.user_id = uid and e.deleted_at is null
  ) then return public.crew_session_no('invalid'); end if;
  perform pg_advisory_xact_lock(hashtextextended('crew_sessions:' || uid::text, 0));
  if public.crew_session_open_count(uid) >= 10 then return public.crew_session_no('full'); end if;
  insert into public.crew_sessions (code, name, kind, owner_id, einsatz_id)
  values (public.crew_session_new_code_value(), v_name, p_kind, uid, p_einsatz) returning * into s;
  insert into public.crew_session_members (session_id, user_id, role)
  values (s.id, uid, case p_kind when 'salvage' then 'salvager' else 'miner' end);
  return jsonb_build_object('ok', true, 'session', public.crew_session_json(s));
end;
$$;

create or replace function public.crew_session_join(p_code text, p_role text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g'));
  s public.crew_sessions;
  m public.crew_session_members;
  found_session boolean;
begin
  if uid is null then return public.crew_session_no('login-required'); end if;
  if not public.is_approved() then return public.crew_session_no('not-allowed'); end if;
  if p_role is not null and p_role not in ('pilot', 'miner', 'turret', 'scout', 'hauler', 'refiner', 'salvager') then return public.crew_session_no('invalid'); end if;
  perform pg_advisory_xact_lock(hashtextextended('crew_sessions:' || uid::text, 0));
  if (select count(*) from public.crew_session_tries t where t.user_id = uid and t.at > now() - interval '1 hour') >= 10 then
    return public.crew_session_no('too-many-tries');
  end if;
  select * into s from public.crew_sessions x where x.code = v_code for update;
  found_session := found and public.crew_session_live(s.state, s.changed_at) and public.crew_session_sees(uid, s.owner_id);
  if found_session then
    select * into m from public.crew_session_members x where x.session_id = s.id and x.user_id = uid;
    if found and m.removed then found_session := false; end if;
  end if;
  -- A wrong, old and closed code, and one that is closed to this account, give the same answer.
  if not found_session then
    delete from public.crew_session_tries t where t.user_id = uid and t.at < now() - interval '1 hour';
    insert into public.crew_session_tries (user_id) values (uid);
    return public.crew_session_no('not-found');
  end if;
  if m.user_id is not null and m.left_at is null then
    return jsonb_build_object('ok', true, 'session', public.crew_session_json(s));
  end if;
  if public.crew_session_open_count(uid) >= 10
     or (select count(*) from public.crew_session_members x where x.session_id = s.id and x.left_at is null) >= 50 then
    return public.crew_session_no('full');
  end if;
  insert into public.crew_session_members (session_id, user_id, role)
  values (s.id, uid, coalesce(p_role, case s.kind when 'salvage' then 'salvager' else 'miner' end))
  on conflict (session_id, user_id) do update set left_at = null, role = coalesce(p_role, public.crew_session_members.role);
  perform public.crew_session_touch(s.id);
  select * into s from public.crew_sessions x where x.id = s.id;
  return jsonb_build_object('ok', true, 'session', public.crew_session_json(s));
end;
$$;

create or replace function public.crew_session_put(p_id uuid, p_entry jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  no text := public.crew_session_gate(p_id, false);
  v_id uuid;
  v_type text := p_entry ->> 'type';
  v_gone boolean := coalesce(p_entry -> 'deleted' = 'true'::jsonb, false);
  v_data jsonb;
  e public.crew_session_entries;
  rev bigint;
begin
  if no is not null then return public.crew_session_no(no); end if;
  if coalesce(p_entry ->> 'id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_type is null or v_type not in ('rock', 'job', 'wreck') then return public.crew_session_no('invalid'); end if;
  v_id := (p_entry ->> 'id')::uuid;
  select * into e from public.crew_session_entries x where x.session_id = p_id and x.id = v_id;
  if e.id is not null and e.author_id <> uid
     and not exists (select 1 from public.crew_sessions s where s.id = p_id and s.owner_id = uid) then
    return public.crew_session_no('not-allowed');
  end if;
  if e.id is not null and e.type <> v_type then return public.crew_session_no('invalid'); end if;
  if v_gone then
    if e.id is null or e.deleted_at is not null then return public.crew_session_no('not-found'); end if;
    rev := public.crew_session_touch(p_id);
    update public.crew_session_entries set data = '{}'::jsonb, deleted_at = now(), changed_at = now(), revision = rev
     where session_id = p_id and id = v_id;
    return jsonb_build_object('ok', true, 'revision', rev);
  end if;
  v_data := public.crew_session_clean(v_type, p_entry -> 'data');
  if v_data is null or octet_length(v_data::text) > 4096 then return public.crew_session_no('invalid'); end if;
  if (e.id is null or e.deleted_at is not null)
     and ((select count(*) from public.crew_session_entries x where x.session_id = p_id and x.deleted_at is null) >= 500
          or (e.id is null and (select count(*) from public.crew_session_entries x where x.session_id = p_id) >= 2000)) then
    return public.crew_session_no('full');
  end if;
  rev := public.crew_session_touch(p_id);
  insert into public.crew_session_entries (session_id, id, type, author_id, data, revision)
  values (p_id, v_id, v_type, uid, v_data, rev)
  on conflict (session_id, id) do update set data = excluded.data, deleted_at = null, changed_at = now(), revision = excluded.revision;
  return jsonb_build_object('ok', true, 'revision', rev);
end;
$$;

create or replace function public.crew_session_done(p_id uuid, p_entry_id uuid, p_done boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  no text := public.crew_session_gate(p_id, false);
  rev bigint;
begin
  if no is not null then return public.crew_session_no(no); end if;
  if p_done is null then return public.crew_session_no('invalid'); end if;
  if not exists (select 1 from public.crew_session_entries x where x.session_id = p_id and x.id = p_entry_id and x.deleted_at is null) then
    return public.crew_session_no('not-found');
  end if;
  rev := public.crew_session_touch(p_id);
  update public.crew_session_entries set done_at = case when p_done then coalesce(done_at, now()) end, changed_at = now(), revision = rev
   where session_id = p_id and id = p_entry_id;
  return jsonb_build_object('ok', true, 'revision', rev);
end;
$$;

create or replace function public.crew_session_role(p_id uuid, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare no text := public.crew_session_gate(p_id, false);
begin
  if no is not null then return public.crew_session_no(no); end if;
  if p_role is null or p_role not in ('pilot', 'miner', 'turret', 'scout', 'hauler', 'refiner', 'salvager') then return public.crew_session_no('invalid'); end if;
  update public.crew_session_members set role = p_role where session_id = p_id and user_id = auth.uid();
  return jsonb_build_object('ok', true, 'revision', public.crew_session_touch(p_id));
end;
$$;

create or replace function public.crew_session_shares(p_id uuid, p_mode text, p_shares jsonb default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare no text := public.crew_session_gate(p_id, true);
begin
  if no is not null then return public.crew_session_no(no); end if;
  if p_mode is null or p_mode not in ('equal', 'role', 'custom')
     or (p_shares is not null and jsonb_typeof(p_shares) not in ('object', 'null')) then return public.crew_session_no('invalid'); end if;
  if jsonb_typeof(p_shares) = 'object' then
    if exists (select 1 from jsonb_each(p_shares) x where public.crew_session_num(x.value, 0, 9999.99) = 'null'::jsonb) then
      return public.crew_session_no('invalid');
    end if;
    update public.crew_session_members m set shares = (public.crew_session_num(p_shares -> m.user_id::text, 0, 9999.99) #>> '{}')::numeric
     where m.session_id = p_id and p_shares ? m.user_id::text;
  end if;
  update public.crew_sessions set share_mode = p_mode where id = p_id;
  return jsonb_build_object('ok', true, 'revision', public.crew_session_touch(p_id));
end;
$$;

create or replace function public.crew_session_leave(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare no text := public.crew_session_gate(p_id, false);
begin
  if no is not null then return public.crew_session_no(no); end if;
  if exists (select 1 from public.crew_sessions s where s.id = p_id and s.owner_id = auth.uid()) then return public.crew_session_no('not-allowed'); end if;
  update public.crew_session_members set left_at = now() where session_id = p_id and user_id = auth.uid();
  perform public.crew_session_touch(p_id);
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.crew_session_close(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare no text := public.crew_session_gate(p_id, true);
begin
  if no is not null then return public.crew_session_no(no); end if;
  perform public.crew_session_touch(p_id);
  update public.crew_sessions set state = 'closed', closed_at = now() where id = p_id;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.crew_session_new_code(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  no text := public.crew_session_gate(p_id, true);
  v_code text;
begin
  if no is not null then return public.crew_session_no(no); end if;
  v_code := public.crew_session_new_code_value();
  update public.crew_sessions set code = v_code where id = p_id;
  perform public.crew_session_touch(p_id);
  return jsonb_build_object('ok', true, 'code', v_code);
end;
$$;

create or replace function public.crew_session_remove(p_id uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare no text := public.crew_session_gate(p_id, true);
begin
  if no is not null then return public.crew_session_no(no); end if;
  if p_user = auth.uid() then return public.crew_session_no('not-allowed'); end if;
  update public.crew_session_members set left_at = coalesce(left_at, now()), removed = true where session_id = p_id and user_id = p_user;
  if not found then return public.crew_session_no('not-found'); end if;
  return jsonb_build_object('ok', true, 'revision', public.crew_session_touch(p_id));
end;
$$;

-- ============================================================
-- 4. The end of a session
-- ============================================================

create or replace function public.crew_sessions_purge()
returns void language sql security definer set search_path = '' as $$
  update public.crew_sessions set state = 'closed', closed_at = changed_at + interval '24 hours'
   where state = 'open' and changed_at <= now() - interval '24 hours';
  delete from public.crew_sessions where state = 'closed' and closed_at < now() - interval '30 days';
  delete from public.crew_session_tries where at < now() - interval '1 day';
$$;
select cron.schedule('crew-sessions-purge', '41 4 * * *', 'select public.crew_sessions_purge()');

-- ============================================================
-- 5. Grants
-- ============================================================

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and (p.proname like 'crew\_session\_%' or p.proname like 'crew\_sessions\_%')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('crew_session_mine', 'crew_session_create', 'crew_session_join', 'crew_session_state', 'crew_session_put',
                     'crew_session_done', 'crew_session_role', 'crew_session_shares', 'crew_session_leave', 'crew_session_close',
                     'crew_session_new_code', 'crew_session_remove', 'crew_sessions_of_einsatz') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
