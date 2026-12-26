-- Two holes in the guard of the public apply form (20260816120000), found in an
-- audit on 2026-12-26. Additive: one new column, one more allowed status, no row
-- is changed or deleted. The form keeps working unchanged: a fresh application
-- and a repeated one are both a plain success, 53400 still means "too many".
--
-- 1. Lockout: the only cap was 20 applications per hour for everybody together,
--    so one caller who filed 20 closed the form for the whole world. Now a
--    caller has a cap of their own, and the cap for the table is only the brake
--    against a flood from many addresses.
-- 2. Probe: a second application for an address answered 23505 and so told any
--    stranger who has applied. It is now stored like every other one, with
--    status 'duplicate', and never reaches the queue (pending only). Skipping
--    the row instead would still tell: PostgREST reports the number of inserted
--    rows on request. It also counts for the caps like any other application,
--    otherwise the caps would tell the two apart.

alter table public.access_requests
  add column if not exists caller text;
comment on column public.access_requests.caller is
  'Hash of the applicant''s network address (or account), only for the cap per '
  'caller. Written by access_requests_guard(), emptied by a cron job after an hour.';

alter table public.access_requests drop constraint if exists access_requests_status_check;
alter table public.access_requests add constraint access_requests_status_check
  check (status in ('pending', 'accepted', 'declined', 'duplicate'));

create index if not exists access_requests_caller_idx
  on public.access_requests (caller, created_at) where caller is not null;

create or replace function public.access_requests_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_headers json;
  v_ip inet;
begin
  -- Pin everything that is a decision, not an application.
  new.status     := 'pending';
  new.decided_at := null;
  new.decided_by := null;
  new.created_at := now();
  new.caller     := null;

  new.email := lower(trim(new.email::text))::citext;
  if length(new.email::text) > 320 or new.email::text !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'invalid email' using errcode = '22023';
  end if;

  new.handle  := nullif(left(trim(coalesce(new.handle, '')), 64), '');
  new.message := nullif(left(trim(coalesce(new.message, '')), 2000), '');

  -- Who asks. cf-connecting-ip is written by the proxy in front of the API; the
  -- first x-forwarded-for entry is only a fallback, a caller can invent it. An
  -- IPv6 caller owns a whole /64. Unknown stays null: no shared cap for
  -- strangers who have nothing in common but a missing header.
  if auth.uid() is not null then
    new.caller := md5('access-request:user:' || auth.uid()::text);
  else
    begin
      v_headers := nullif(current_setting('request.headers', true), '')::json;
      v_ip := coalesce(
        nullif(trim(v_headers ->> 'cf-connecting-ip'), ''),
        nullif(trim(split_part(v_headers ->> 'x-forwarded-for', ',', 1)), ''))::inet;
      if family(v_ip) = 6 then
        v_ip := network(set_masklen(v_ip, 64))::inet;
      end if;
      new.caller := md5('access-request:ip:' || v_ip::text);
    exception when others then
      new.caller := null;
    end;
  end if;

  -- One application at a time: two at once must neither slip past a cap nor
  -- reach the unique index, whose error would be the probe again.
  perform pg_advisory_xact_lock(hashtext('access_requests_guard'));

  -- Both caps before the look at the address: what they answer may depend on
  -- how much was asked, never on what.
  if (new.caller is not null and (
        select count(*) from public.access_requests r
        where r.caller = new.caller and r.created_at > now() - interval '1 hour') >= 5)
     or (select count(*) from public.access_requests r
         where r.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too many access requests, try again later'
      using errcode = '53400';
  end if;

  -- One open application per address: the first one stays, this one is only noted.
  if exists (
    select 1 from public.access_requests r
    where r.email = new.email and r.status = 'pending'
  ) then
    new.status  := 'duplicate';
    new.handle  := null;
    new.message := null;
  end if;

  return new;
end;
$$;
revoke all on function public.access_requests_guard() from public, anon, authenticated;

-- Guarded so a bare Postgres without pg_cron still applies the file.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.schedule('access-requests-forget-caller', '12 * * * *',
      $job$ update public.access_requests set caller = null where caller is not null and created_at < now() - interval '1 hour' $job$);
  end if;
end $$;
