-- The file storage's own books (move from Cloudflare R2 to Backblaze B2, storage.md § Backblaze B2).
--
-- B2 without a payment method allows 2 500 reads (GET, HEAD) and 2 500 list calls a day. ingest-skins asked the
-- bucket about every single object ("is it there, how large?") with one list call each: 23 868 of them on
-- 2026-12-20. These tables answer that instead:
--
--   storage_objects   what lies under `ship-skins/` (key, size). Written at commit, corrected once a day from one
--                     full listing (service-health -> storage_reconcile).
--   storage_state     size of the whole bucket at that listing: the quota gate reads it instead of listing.
--   storage_days      calls the edge functions spent per day, purpose and class. storage_spend() refuses past the
--                     purpose's share, so an upload can never take the reads the website needs.
--
-- Nothing reads these tables until the B2_* function secrets are set; with R2 the functions work as before.
-- Service role only: RLS is on without a policy, and the functions are granted to nobody else.
--
-- ROLLBACK:
--   drop function public.storage_sizes(text[]), public.storage_under(text), public.storage_record(jsonb),
--     public.storage_forget(text[]), public.storage_spend(text, text, integer, integer),
--     public.storage_reconcile(jsonb, bigint, integer, timestamptz);
--   drop table public.storage_objects, public.storage_state, public.storage_days;

create table if not exists public.storage_objects (
  key     text collate "C" primary key,
  bytes   bigint not null check (bytes >= 0),
  seen_at timestamptz not null default now()
);
comment on table public.storage_objects is
  'Objects under ship-skins/ in the asset bucket: written by ingest-skins, corrected daily by storage_reconcile().';

create table if not exists public.storage_state (
  id         smallint primary key default 1 check (id = 1),
  bytes      bigint not null,
  objects    integer not null,
  checked_at timestamptz not null
);
comment on table public.storage_state is 'Size of the whole asset bucket at the last full listing (one row).';

create table if not exists public.storage_days (
  day  date not null,
  who  text not null,
  kind text not null check (kind in ('b', 'c')),
  n    integer not null default 0,
  primary key (day, who, kind)
);
comment on table public.storage_days is
  'Bucket calls of the edge functions per UTC day: kind b = GET/HEAD, c = list. Kept 60 days.';

alter table public.storage_objects enable row level security;
alter table public.storage_state   enable row level security;
alter table public.storage_days    enable row level security;
revoke all on public.storage_objects, public.storage_state, public.storage_days from public, anon, authenticated;
grant select, insert, update, delete on public.storage_objects, public.storage_state, public.storage_days to service_role;

-- Sizes of the given keys, as {key: bytes}; a key that is not stored is missing.
create or replace function public.storage_sizes(p_keys text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(o.key, o.bytes), '{}'::jsonb)
  from public.storage_objects o where o.key = any (p_keys);
$$;

-- Everything under a prefix, as {key: bytes}.
create or replace function public.storage_under(p_prefix text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(o.key, o.bytes), '{}'::jsonb)
  from public.storage_objects o where starts_with(o.key, p_prefix);
$$;

-- p_objects = {key: bytes}
create or replace function public.storage_record(p_objects jsonb)
returns void language sql volatile security definer set search_path = '' as $$
  insert into public.storage_objects (key, bytes)
  select e.key, e.value::bigint from jsonb_each_text(p_objects) e
  on conflict (key) do update set bytes = excluded.bytes, seen_at = now();
$$;

create or replace function public.storage_forget(p_keys text[])
returns void language sql volatile security definer set search_path = '' as $$
  delete from public.storage_objects where key = any (p_keys);
$$;

-- Books p_n calls and says whether they fit into p_limit; refused calls are not booked. One statement, so requests
-- that arrive together cannot both take the last ones.
create or replace function public.storage_spend(p_who text, p_kind text, p_n integer, p_limit integer)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'utc')::date;
begin
  if p_n is null or p_n < 1 or p_limit is null or p_n > p_limit then
    return false;
  end if;
  insert into public.storage_days as d (day, who, kind, n)
  values (v_day, p_who, p_kind, p_n)
  on conflict (day, who, kind) do update set n = d.n + excluded.n where d.n + excluded.n <= p_limit;
  return found;
end;
$$;

-- Makes storage_objects equal to a full listing that began at p_started. Rows written after that are left alone:
-- their object may be younger than the listing. Returns how much was wrong.
create or replace function public.storage_reconcile(p_objects jsonb, p_bytes bigint, p_count integer, p_started timestamptz)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  v_gone integer;
  v_fixed integer;
begin
  delete from public.storage_objects o where o.seen_at < p_started and not (p_objects ? o.key);
  get diagnostics v_gone = row_count;
  insert into public.storage_objects as o (key, bytes, seen_at)
  select e.key, e.value::bigint, p_started from jsonb_each_text(p_objects) e
  on conflict (key) do update set bytes = excluded.bytes
    where o.bytes <> excluded.bytes and o.seen_at < p_started;
  get diagnostics v_fixed = row_count;
  insert into public.storage_state (id, bytes, objects, checked_at) values (1, p_bytes, p_count, p_started)
  on conflict (id) do update set bytes = excluded.bytes, objects = excluded.objects, checked_at = excluded.checked_at;
  delete from public.storage_days where day < (now() at time zone 'utc')::date - 60;
  return jsonb_build_object('gone', v_gone, 'added_or_fixed', v_fixed);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.storage_sizes(text[])', 'public.storage_under(text)', 'public.storage_record(jsonb)',
    'public.storage_forget(text[])', 'public.storage_spend(text, text, integer, integer)',
    'public.storage_reconcile(jsonb, bigint, integer, timestamptz)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
