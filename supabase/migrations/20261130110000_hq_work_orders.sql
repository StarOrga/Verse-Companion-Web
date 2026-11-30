-- HQ Crew-Auftraege (concept 20261129-0440, stage B): crew work orders for mining and salvage runs with a payout split.
--
-- WHAT
--   Four owner-private tables on the HQ sync pattern of hq_einsaetze (20261101010000) and one RPC-only table:
--     hq_work_orders          the order. LWW sync columns (updated_at = client edit time, synced_at = server
--                             watermark, deleted_at = tombstone), hq_sync_before_write() + hq_enforce_cap(200, 600).
--     hq_work_order_lines     the haul: material id from the app's reference list + amount. Child, (order_id, ord).
--     hq_work_order_crew      the crew: exactly one owner row, friends (member_user_id) and guests (a name only).
--                             Role, custom share units, the payout the owner's app calculated, the "paid" tick.
--     hq_work_order_expenses  costs somebody advanced (label, amount, the crew row that is reimbursed).
--     hq_work_order_shares    which friend may see which order (+ the friend's "received" mark). RPC-only.
--   Children carry no LWW columns: the client rewrites them together with the order through
--   hq_save_work_order() (one transaction), a tombstoned order drops them, a purged order cascades.
--   Money (refine_fee, sale_estimate, sold_for, amount, payout) is bigint, whole aUEC, limited by a check to
--   9 000 000 000 000 000 (9e15): below 2^53, so every amount PostgREST returns is an exact JSON / JS number.
--   einsatz_id is an optional link to an Einsatz of the same user: a real FK with ON DELETE SET NULL (purging
--   the Einsatz keeps the order), plus a trigger that refuses another user's Einsatz (an FK check ignores RLS).
--   A soft-deleted Einsatz keeps the link; the app treats a link to an Einsatz it cannot find as "none".
--
-- WHY
--   The prototype kept orders in localStorage. The owner chose "Private Auftraege und geteilte Crews bauen":
--   "Ein Freund sieht den Auftrag und seinen eigenen Anteil; braucht eigene Zugriffsregeln auf dem Server."
--
-- SHARING: every choice, with its reason
--   1. Sharing is its own table without any client grant or policy (like sc_groups, 20261107120000). The four
--      order tables stay owner-only under RLS: a friend never reads them directly, only through
--      list_shared_work_orders(). Reason: owner-only RLS stays simple and a mistake in a policy cannot leak.
--   2. A share needs ALL of this at the moment of sharing AND at every read: the order is live and owned by the
--      sharer; owner and friend are friends (public.friendships); no block between them in either direction;
--      both accounts approved and not suspended (social_peer_ok / is_approved); the friend is in the crew of
--      that order (a crew row with member_user_id = friend). Reason: the round's promise is "Crew-Mitglieder,
--      die Freunde mit Konto sind", not "any friend".
--   3. What a friend gets about the order: kind, name, status, the haul lines, refinery station / method /
--      start / run time (for the countdown), split mode, shortfall rule, sale estimate, sale total, refinery fee,
--      the SUM of the expenses, the crew SIZE, the owner's display name and handle. About themselves: role,
--      share units, payout, whether the owner ticked "paid", their own "received" mark.
--      NOT returned: other members' rows (names, roles, payouts, paid ticks), guest names, the single expense
--      lines (their labels are free text and name who advanced what). No reason was found to show them: the
--      friend can check their own number from the totals and the split mode.
--   4. The payout a friend sees is the number the OWNER's app calculated and saved in the crew row. The server
--      does not recalculate it. Reason: one implementation of the split (the tested app module with the fixed
--      role weights); it is the owner's statement of what they pay, and the owner can type any sale anyway.
--   5. A friend may do exactly one write: set or clear "received" on their OWN share row
--      (set_work_order_payout_received), only while the share is valid and the order is sold or paid out.
--      It touches no order table, so it cannot disturb the owner's sync. Everything else is read-only.
--   6. Access ends by itself: the read re-checks rule 2 every time, and the share ROW is deleted when the crew
--      row goes (trigger), the order is tombstoned or purged (trigger / cascade), the friendship ends (trigger
--      on friendships) or either account is deleted (cascade). A later re-friending does not bring it back.
--      A block or suspension hides the order without deleting the share (lifting it shows the order again);
--      the caller gets an empty list, never an error that would reveal the block.
--   7. Guests (a name without an account) have no user id, so they can never be shared with. A friend's crew
--      row survives the deletion of the friend's account as a guest row (member_user_id set null, name kept).
--   8. The owner's crew rows may name any user id (the table is owner-private); only share_work_order() checks
--      the friendship. Reason: an id in a private row gives nobody access and reveals nothing.
--   9. Errors are one-word codes (order_not_found, not_a_friend, not_in_crew, not_sold, invalid_input).
--      not_a_friend covers "no friendship", "blocked" and "account not in good standing" alike.
--
-- Cost of applying: five CREATE TABLE on empty tables, triggers, functions, one AFTER DELETE trigger on
-- public.friendships (takes a short SHARE ROW EXCLUSIVE lock there) and a re-created hq_purge_tombstones()
-- (same body plus one line). No existing row is read or changed. Safe to run twice (second run changes nothing).
--
-- ROLLBACK (all orders are lost):
--   drop function if exists public.share_work_order(uuid, uuid[]);
--   drop function if exists public.list_work_order_shares();
--   drop function if exists public.list_shared_work_orders();
--   drop function if exists public.set_work_order_payout_received(uuid, boolean);
--   drop function if exists public.hq_save_work_order(jsonb, jsonb, jsonb, jsonb);
--   drop trigger if exists hq_work_order_shares_unfriend on public.friendships;
--   drop table if exists public.hq_work_order_shares, public.hq_work_order_expenses, public.hq_work_order_crew,
--     public.hq_work_order_lines, public.hq_work_orders cascade;
--   drop function if exists public.hq_work_order_shares_after_unfriend();
--   drop function if exists public.hq_work_order_crew_after_change();
--   drop function if exists public.hq_work_orders_drop_parts();
--   drop function if exists public.hq_work_orders_check_einsatz();
--   drop function if exists public.hq_work_order_part_cap();
--   drop function if exists public.hq_work_order_share_ok(uuid, uuid, uuid);
--   create or replace function public.hq_purge_tombstones() returns void language sql security definer
--     set search_path = '' as $fn$
--     delete from public.hq_supplies         where deleted_at is not null and deleted_at < now() - interval '180 days';
--     delete from public.hq_einsaetze        where deleted_at is not null and deleted_at < now() - interval '180 days';
--     delete from public.hq_supply_packages  where deleted_at is not null and deleted_at < now() - interval '180 days';
--   $fn$;
--   notify pgrst, 'reload schema';
--
-- Validated on 2026-11-30 against a throwaway copy, NOT applied to the cloud project: an embedded Postgres 17
-- and 19 (PGlite, P:/Projects_scratch/hq-migration-check/check-work-orders.mjs, 149 checks, all passed on both)
-- whose copy runs 20261101000000_hq_supplies.sql, 20261101010000_hq_einsaetze.sql and
-- 20261108130100_hq_supply_packages.sql verbatim (pg_cron replaced by a stand-in) and takes friendships, user_blocks, are_friends, is_blocked_between,
-- is_suspended, is_approved, social_actor, social_peer_ok and the restrictive approved gate from the statements of
-- 20260903220000, 20260904020000, 20261105120000 and 20261101080000. Covered: owner create / read / update /
-- delete under RLS and through hq_save_work_order(); another user reads and changes nothing; anon and an
-- unapproved account get nothing; the order cap, the per-order caps of lines / crew / expenses; the sync contract
-- (stale write skipped, tombstone drops the parts, clock clamp); the Einsatz link (own only, purge keeps the
-- order); sharing with a friend in the crew; a non-friend, a friend outside the crew, a blocked, a suspended and
-- an unapproved account get nothing; a friend reads only their own share; received mark; unshare, crew removal,
-- unfriending and deleting the order end the access; amounts of 3e9, 2^53-ish (9e15) accepted and above refused;
-- no client grant on the share table; second run, rollback, re-apply.
-- Not covered by a copy: the live data, the real default privileges (the copy grants `authenticated` every
-- table privilege by default, like Supabase does; the explicit revokes below are what closes the share table),
-- PostgREST's schema cache (hence the notify at the end), pg_cron running the purge, concurrent sessions.

-- ---------------------------------------------------------------------------
-- 1. the order
-- ---------------------------------------------------------------------------
create table if not exists public.hq_work_orders (
  user_id           uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id                uuid        not null default gen_random_uuid(),
  einsatz_id        uuid        references public.hq_einsaetze (id) on delete set null,
  kind              text        not null,
  name              text        not null,
  status            text        not null,
  refinery_id       text,
  method_id         text,
  refine_started_at timestamptz,
  refine_minutes    integer     not null default 0,
  refine_fee        bigint      not null default 0,
  share_mode        text        not null default 'equal',
  shortfall_rule    text        not null default 'reimburse',
  sale_estimate     bigint      not null default 0,
  sold_for          bigint,
  sold_at           timestamptz,
  paid_at           timestamptz,
  deleted_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  synced_at         timestamptz not null default now(),
  primary key (id),
  -- Target of the composite FKs of the children: a child can never point at another user's order.
  unique (user_id, id),

  constraint hq_work_orders_kind       check (kind in ('ship', 'roc', 'fps', 'salvage')),
  constraint hq_work_orders_name_len   check (char_length(btrim(name)) between 1 and 80),
  constraint hq_work_orders_status     check (
    (kind = 'ship' and status in ('refining', 'ready', 'sold', 'paid'))
    or (kind <> 'ship' and status in ('collected', 'sold', 'paid'))),
  constraint hq_work_orders_ref_len    check (
    (refinery_id is null or char_length(refinery_id) between 1 and 80)
    and (method_id is null or char_length(method_id) between 1 and 80)),
  constraint hq_work_orders_minutes    check (refine_minutes between 0 and 100000),
  constraint hq_work_orders_share_mode check (share_mode in ('equal', 'role', 'custom')),
  constraint hq_work_orders_shortfall  check (shortfall_rule in ('reimburse', 'split')),
  constraint hq_work_orders_money      check (
    refine_fee between 0 and 9000000000000000
    and sale_estimate between 0 and 9000000000000000
    and (sold_for is null or sold_for between 0 and 9000000000000000))
);

comment on table public.hq_work_orders is
  'HQ Crew-Auftraege: one mining or salvage run with crew and payout split. Private per user (owner-only RLS); '
  'friends read through list_shared_work_orders() only. Soft deletes via deleted_at; updated_at = client edit time (LWW), '
  'synced_at = server watermark. Money = bigint whole aUEC, at most 9e15.';
comment on column public.hq_work_orders.einsatz_id is
  'Optional hq_einsaetze.id of the same user. ON DELETE SET NULL: purging the Einsatz keeps the order.';
comment on column public.hq_work_orders.refine_fee is
  'Refinery fee as typed from the terminal (the app prefills its estimate). Paid by the owner, reimbursed first.';
comment on column public.hq_work_orders.shortfall_rule is
  'When the sale does not cover the costs: reimburse = pro-rata reimbursement, no profit share; '
  'split = full reimbursement, the loss is split by the same weights (a payout may be negative).';
comment on column public.hq_work_orders.sale_estimate is
  'Estimated sale total the app calculated at the last save; the payouts are based on sold_for once set.';

create index if not exists hq_work_orders_user_synced_idx on public.hq_work_orders (user_id, synced_at);
create index if not exists hq_work_orders_user_status_idx on public.hq_work_orders (user_id, status);
create index if not exists hq_work_orders_einsatz_idx on public.hq_work_orders (einsatz_id) where einsatz_id is not null;

-- Trigger order is alphabetical: a_sync (LWW, may skip the write) before b_cap before c_einsatz.
drop trigger if exists hq_work_orders_a_sync on public.hq_work_orders;
create trigger hq_work_orders_a_sync
  before insert or update on public.hq_work_orders
  for each row execute function public.hq_sync_before_write();

-- Cap: 200 live orders, 600 incl. tombstones per user (same as hq_einsaetze).
drop trigger if exists hq_work_orders_b_cap on public.hq_work_orders;
create trigger hq_work_orders_b_cap
  before insert or update on public.hq_work_orders
  for each row execute function public.hq_enforce_cap(200, 600);

-- SECURITY INVOKER: the caller's own RLS on hq_einsaetze already hides other users' rows; the explicit
-- user_id comparison keeps the rule when the function runs without RLS (service role).
create or replace function public.hq_work_orders_check_einsatz()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.einsatz_id is not null and (tg_op = 'INSERT' or new.einsatz_id is distinct from old.einsatz_id) then
    if not exists (select 1 from public.hq_einsaetze e where e.id = new.einsatz_id and e.user_id = new.user_id) then
      raise exception 'hq_work_orders: einsatz_id is not an Einsatz of this user' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.hq_work_orders_check_einsatz() from public, anon, authenticated;

drop trigger if exists hq_work_orders_c_einsatz on public.hq_work_orders;
create trigger hq_work_orders_c_einsatz
  before insert or update on public.hq_work_orders
  for each row execute function public.hq_work_orders_check_einsatz();

-- ---------------------------------------------------------------------------
-- 2. the children
-- ---------------------------------------------------------------------------
create table if not exists public.hq_work_order_lines (
  order_id    uuid          not null,
  user_id     uuid          not null default auth.uid(),
  ord         integer       not null,
  material_id text          not null,
  qty         numeric(10,2) not null,
  primary key (order_id, ord),
  foreign key (user_id, order_id) references public.hq_work_orders (user_id, id) on delete cascade,

  constraint hq_work_order_lines_ord      check (ord between 0 and 99),
  constraint hq_work_order_lines_material check (char_length(material_id) between 1 and 80),
  constraint hq_work_order_lines_qty      check (qty > 0)
);
comment on table public.hq_work_order_lines is
  'Haul of a work order: material id of the app''s reference list and the amount as entered (SCU for ship and '
  'salvage, cSCU for ROC and on-foot gems). Max 30 per order.';

create table if not exists public.hq_work_order_crew (
  order_id       uuid         not null,
  user_id        uuid         not null default auth.uid(),
  id             uuid         not null default gen_random_uuid(),
  ord            integer      not null default 0,
  is_owner       boolean      not null default false,
  member_user_id uuid         references auth.users (id) on delete set null,
  name           text,
  role           text         not null,
  shares         numeric(6,2) not null default 1,
  payout         bigint       not null default 0,
  paid           boolean      not null default false,
  primary key (order_id, id),
  foreign key (user_id, order_id) references public.hq_work_orders (user_id, id) on delete cascade,

  constraint hq_work_order_crew_ord    check (ord between 0 and 99),
  constraint hq_work_order_crew_role   check (role in ('pilot', 'miner', 'turret', 'scout', 'hauler', 'refiner', 'salvager')),
  constraint hq_work_order_crew_shares check (shares between 0 and 9999.99),
  constraint hq_work_order_crew_payout check (payout between -9000000000000000 and 9000000000000000),
  -- The owner row names nobody; a friend or a guest carries a display name (a friend's is a copy taken when added).
  constraint hq_work_order_crew_who    check (
    (is_owner and member_user_id is null)
    or (not is_owner and name is not null and char_length(btrim(name)) between 1 and 60)),
  constraint hq_work_order_crew_name   check (name is null or char_length(name) <= 60),
  constraint hq_work_order_crew_self   check (member_user_id is null or member_user_id <> user_id)
);
comment on table public.hq_work_order_crew is
  'Crew of a work order. is_owner = the order''s owner; member_user_id set = a friend with an account; neither = a '
  'guest by name. payout = whole aUEC the owner''s app calculated at the last save (negative = pays in under the '
  'split shortfall rule). Max 20 per order.';

create unique index if not exists hq_work_order_crew_one_owner
  on public.hq_work_order_crew (order_id) where is_owner;
create unique index if not exists hq_work_order_crew_member_once
  on public.hq_work_order_crew (order_id, member_user_id) where member_user_id is not null;
create index if not exists hq_work_order_crew_member_idx
  on public.hq_work_order_crew (member_user_id) where member_user_id is not null;

create table if not exists public.hq_work_order_expenses (
  order_id    uuid    not null,
  user_id     uuid    not null default auth.uid(),
  ord         integer not null,
  label       text    not null,
  amount      bigint  not null,
  claimant_id uuid,
  primary key (order_id, ord),
  foreign key (user_id, order_id) references public.hq_work_orders (user_id, id) on delete cascade,

  constraint hq_work_order_expenses_ord    check (ord between 0 and 99),
  constraint hq_work_order_expenses_label  check (char_length(btrim(label)) between 1 and 80),
  constraint hq_work_order_expenses_amount check (amount between 0 and 9000000000000000)
);
comment on table public.hq_work_order_expenses is
  'Costs of a work order that somebody advanced. claimant_id = hq_work_order_crew.id of the same order (soft '
  'reference; null or unknown = the owner). Max 30 per order.';

create index if not exists hq_work_order_lines_user_idx    on public.hq_work_order_lines (user_id);
create index if not exists hq_work_order_crew_user_idx     on public.hq_work_order_crew (user_id);
create index if not exists hq_work_order_expenses_user_idx on public.hq_work_order_expenses (user_id);

-- Per-order cap of a child table. TG_ARGV[0] = max rows per order, TG_ARGV[1] = the key column next to order_id.
-- `insert ... on conflict do update` fires BEFORE INSERT for an existing row too: that is an UPDATE, no new row.
create or replace function public.hq_work_order_part_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cap        integer := tg_argv[0]::integer;
  row_exists boolean;
  n          integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || ':' || new.order_id::text, 0));
  execute format('select exists (select 1 from %I.%I where order_id = $1 and %I::text = ($2 ->> %L))',
                 tg_table_schema, tg_table_name, tg_argv[1], tg_argv[1])
    into row_exists using new.order_id, to_jsonb(new);
  if row_exists then
    return new;
  end if;
  execute format('select count(*) from %I.%I where order_id = $1', tg_table_schema, tg_table_name)
    into n using new.order_id;
  if n >= cap then
    raise exception '%: at most % rows per order', tg_table_name, cap using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.hq_work_order_part_cap() from public, anon, authenticated;

drop trigger if exists hq_work_order_lines_cap on public.hq_work_order_lines;
create trigger hq_work_order_lines_cap before insert on public.hq_work_order_lines
  for each row execute function public.hq_work_order_part_cap(30, 'ord');
drop trigger if exists hq_work_order_crew_cap on public.hq_work_order_crew;
create trigger hq_work_order_crew_cap before insert on public.hq_work_order_crew
  for each row execute function public.hq_work_order_part_cap(20, 'id');
drop trigger if exists hq_work_order_expenses_cap on public.hq_work_order_expenses;
create trigger hq_work_order_expenses_cap before insert on public.hq_work_order_expenses
  for each row execute function public.hq_work_order_part_cap(30, 'ord');

-- ---------------------------------------------------------------------------
-- 3. sharing (RPC-only: RLS on, no policy, no client grant)
-- ---------------------------------------------------------------------------
create table if not exists public.hq_work_order_shares (
  order_id    uuid        not null references public.hq_work_orders (id) on delete cascade,
  owner_id    uuid        not null references auth.users (id) on delete cascade,
  friend_id   uuid        not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  received_at timestamptz,
  primary key (order_id, friend_id),
  constraint hq_work_order_shares_not_self check (owner_id <> friend_id)
);
comment on table public.hq_work_order_shares is
  'A work order shared with a friend who is in its crew; received_at = the friend confirmed the payout. '
  'RPC-only: no policy, no client grant.';
create index if not exists hq_work_order_shares_friend_idx on public.hq_work_order_shares (friend_id);
create index if not exists hq_work_order_shares_owner_idx  on public.hq_work_order_shares (owner_id);

alter table public.hq_work_order_shares enable row level security;
revoke all on table public.hq_work_order_shares from public, anon, authenticated;

-- A crew row that goes (or changes its account) takes that friend's share with it. SECURITY DEFINER: the
-- owner has no grant on the share table. Only the share of the old row's own order and member is touched.
create or replace function public.hq_work_order_crew_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.member_user_id is not null
     and (tg_op = 'DELETE' or new.member_user_id is distinct from old.member_user_id) then
    delete from public.hq_work_order_shares s
     where s.order_id = old.order_id and s.friend_id = old.member_user_id
       and not exists (select 1 from public.hq_work_order_crew c
                        where c.order_id = old.order_id and c.member_user_id = old.member_user_id);
  end if;
  return null;
end;
$$;
revoke all on function public.hq_work_order_crew_after_change() from public, anon, authenticated;

drop trigger if exists hq_work_order_crew_shares on public.hq_work_order_crew;
create trigger hq_work_order_crew_shares
  after delete or update of member_user_id on public.hq_work_order_crew
  for each row execute function public.hq_work_order_crew_after_change();

-- A tombstoned order hides its parts by the join; drop them (and every share) for good.
-- SECURITY DEFINER for the share table; it only ever touches rows of the order being written.
create or replace function public.hq_work_orders_drop_parts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.hq_work_order_shares   where order_id = new.id;
  delete from public.hq_work_order_lines    where order_id = new.id;
  delete from public.hq_work_order_crew     where order_id = new.id;
  delete from public.hq_work_order_expenses where order_id = new.id;
  return null;
end;
$$;
revoke all on function public.hq_work_orders_drop_parts() from public, anon, authenticated;

drop trigger if exists hq_work_orders_d_drop_parts on public.hq_work_orders;
create trigger hq_work_orders_d_drop_parts
  after insert or update of deleted_at on public.hq_work_orders
  for each row when (new.deleted_at is not null)
  execute function public.hq_work_orders_drop_parts();

-- The end of a friendship ends every share between the two, in both directions. Its own trigger, so the
-- re-created friendships_after_delete() of the social migrations stays untouched.
create or replace function public.hq_work_order_shares_after_unfriend()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.hq_work_order_shares s
   where (s.owner_id = old.user_low and s.friend_id = old.user_high)
      or (s.owner_id = old.user_high and s.friend_id = old.user_low);
  return null;
end;
$$;
revoke all on function public.hq_work_order_shares_after_unfriend() from public, anon, authenticated;

drop trigger if exists hq_work_order_shares_unfriend on public.friendships;
create trigger hq_work_order_shares_unfriend
  after delete on public.friendships
  for each row execute function public.hq_work_order_shares_after_unfriend();

-- The one access decision (header, sharing rule 2). Internal: no client grant, so it is no oracle.
create or replace function public.hq_work_order_share_ok(p_order uuid, p_owner uuid, p_friend uuid)
returns boolean
language sql
security definer
set search_path = ''
stable
as $$
  select p_owner is not null and p_friend is not null and p_owner <> p_friend
    and public.are_friends(p_owner, p_friend)
    and not public.is_blocked_between(p_owner, p_friend)
    and public.social_peer_ok(p_owner)
    and public.social_peer_ok(p_friend)
    and exists (select 1 from public.hq_work_orders o
                 where o.id = p_order and o.user_id = p_owner and o.deleted_at is null)
    and exists (select 1 from public.hq_work_order_crew c
                 where c.order_id = p_order and c.member_user_id = p_friend);
$$;
revoke all on function public.hq_work_order_share_ok(uuid, uuid, uuid) from public, anon, authenticated;

-- Owner: set the friends an order is shared with (the whole set; an empty array unshares it).
-- Returns the friend ids it is shared with afterwards.
create or replace function public.share_work_order(p_order uuid, p_friend_ids uuid[])
returns uuid[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller uuid := public.social_actor();
  ids    uuid[] := array(select distinct x from unnest(coalesce(p_friend_ids, '{}'::uuid[])) x where x is not null);
  f      uuid;
begin
  if coalesce(array_length(ids, 1), 0) > 20 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  perform 1 from public.hq_work_orders o
    where o.id = p_order and o.user_id = caller and o.deleted_at is null for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  foreach f in array ids loop
    if f = caller
       or not public.are_friends(caller, f)
       or public.is_blocked_between(caller, f)
       or not public.social_peer_ok(f) then
      raise exception 'not_a_friend' using errcode = '22023';
    end if;
    if not exists (select 1 from public.hq_work_order_crew c where c.order_id = p_order and c.member_user_id = f) then
      raise exception 'not_in_crew' using errcode = '22023';
    end if;
  end loop;
  delete from public.hq_work_order_shares s where s.order_id = p_order and not (s.friend_id = any (ids));
  insert into public.hq_work_order_shares (order_id, owner_id, friend_id)
  select p_order, caller, x from unnest(ids) x
  on conflict do nothing;
  return array(select s.friend_id from public.hq_work_order_shares s where s.order_id = p_order order by s.created_at, s.friend_id);
end;
$$;

-- Owner: every share of the caller's orders, with the friend's "received" mark.
create or replace function public.list_work_order_shares()
returns table (order_id uuid, friend_id uuid, shared_at timestamptz, received_at timestamptz)
language sql
security definer
set search_path = ''
stable
as $$
  select s.order_id, s.friend_id, s.created_at, s.received_at
    from public.hq_work_order_shares s
   where s.owner_id = (select auth.uid()) and public.is_approved()
   order by s.created_at, s.friend_id
$$;

-- Friend: the orders shared with the caller and the caller's OWN share (header, sharing rule 3).
create or replace function public.list_shared_work_orders()
returns table (
  order_id          uuid,
  kind              text,
  name              text,
  status            text,
  refinery_id       text,
  method_id         text,
  refine_started_at timestamptz,
  refine_minutes    integer,
  share_mode        text,
  shortfall_rule    text,
  sale_estimate     bigint,
  sold_for          bigint,
  refine_fee        bigint,
  expenses_total    bigint,
  crew_count        integer,
  lines             jsonb,
  created_at        timestamptz,
  updated_at        timestamptz,
  owner_id          uuid,
  owner_name        text,
  owner_handle      text,
  shared_at         timestamptz,
  my_role           text,
  my_shares         numeric,
  my_payout         bigint,
  my_paid           boolean,
  my_received_at    timestamptz
)
language sql
security definer
set search_path = ''
stable
as $$
  with me as (
    select auth.uid() as id where public.is_approved()
  )
  select o.id, o.kind, o.name, o.status, o.refinery_id, o.method_id, o.refine_started_at, o.refine_minutes,
         o.share_mode, o.shortfall_rule, o.sale_estimate, o.sold_for, o.refine_fee,
         coalesce((select sum(e.amount) from public.hq_work_order_expenses e where e.order_id = o.id), 0)::bigint,
         (select count(*)::integer from public.hq_work_order_crew c where c.order_id = o.id),
         coalesce((select jsonb_agg(jsonb_build_object('material_id', l.material_id, 'qty', l.qty) order by l.ord)
                     from public.hq_work_order_lines l where l.order_id = o.id), '[]'::jsonb),
         o.created_at, o.updated_at, o.user_id, p.display_name, p.username::text, s.created_at,
         mine.role, mine.shares, mine.payout, mine.paid, s.received_at
    from me
    join public.hq_work_order_shares s on s.friend_id = me.id
    join public.hq_work_orders o on o.id = s.order_id and o.user_id = s.owner_id and o.deleted_at is null
    join public.profiles p on p.id = o.user_id
    join public.hq_work_order_crew mine on mine.order_id = o.id and mine.member_user_id = me.id
   where public.hq_work_order_share_ok(o.id, s.owner_id, me.id)
   order by o.created_at desc, o.id
$$;

-- Friend: confirm (or take back) "I received my payout". Own share row only; the order must be sold or paid out.
create or replace function public.set_work_order_payout_received(p_order uuid, p_received boolean)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller  uuid := public.social_actor();
  v_owner uuid;
  v_at    timestamptz;
begin
  select s.owner_id into v_owner from public.hq_work_order_shares s
   where s.order_id = p_order and s.friend_id = caller for update;
  if v_owner is null or not public.hq_work_order_share_ok(p_order, v_owner, caller) then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if not exists (select 1 from public.hq_work_orders o where o.id = p_order and o.status in ('sold', 'paid')) then
    raise exception 'not_sold' using errcode = '22023';
  end if;
  update public.hq_work_order_shares s
     set received_at = case when coalesce(p_received, true) then coalesce(s.received_at, now()) end
   where s.order_id = p_order and s.friend_id = caller
   returning s.received_at into v_at;
  return v_at;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. atomic save (owner). SECURITY INVOKER: RLS and the approved gate limit it to the caller's own rows.
--    p_order    = {id, einsatz_id?, kind, name, status, refinery_id?, method_id?, refine_started_at?, refine_minutes?,
--                  refine_fee?, share_mode?, shortfall_rule?, sale_estimate?, sold_for?, sold_at?, paid_at?,
--                  deleted_at?, updated_at?}
--    p_lines    = [{material_id, qty}]                                   ord = array index, max 30
--    p_crew     = [{id, is_owner?, member_user_id?, name?, role, shares?, payout?, paid?}]   max 20
--    p_expenses = [{label, amount, claimant_id?}]                        ord = array index, max 30
--    Returns false when the LWW trigger skipped a stale write (nothing was changed), else true.
-- ---------------------------------------------------------------------------
create or replace function public.hq_save_work_order(p_order jsonb, p_lines jsonb, p_crew jsonb, p_expenses jsonb)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  o   public.hq_work_orders;
  n   integer;
begin
  if uid is null then
    raise exception 'not authenticated' using errcode = '28000';
  end if;
  if jsonb_typeof(p_order) is distinct from 'object'
     or jsonb_typeof(p_lines) is distinct from 'array'
     or jsonb_typeof(p_crew) is distinct from 'array'
     or jsonb_typeof(p_expenses) is distinct from 'array' then
    raise exception 'p_order must be an object, p_lines / p_crew / p_expenses arrays' using errcode = 'invalid_parameter_value';
  end if;
  o := jsonb_populate_record(null::public.hq_work_orders, p_order);
  if o.id is null then
    raise exception 'p_order.id is required' using errcode = 'invalid_parameter_value';
  end if;

  insert into public.hq_work_orders as w
    (user_id, id, einsatz_id, kind, name, status, refinery_id, method_id, refine_started_at, refine_minutes,
     refine_fee, share_mode, shortfall_rule, sale_estimate, sold_for, sold_at, paid_at, deleted_at, updated_at)
  values
    (uid, o.id, o.einsatz_id, o.kind, o.name, o.status, o.refinery_id, o.method_id, o.refine_started_at,
     coalesce(o.refine_minutes, 0), coalesce(o.refine_fee, 0), coalesce(o.share_mode, 'equal'),
     coalesce(o.shortfall_rule, 'reimburse'), coalesce(o.sale_estimate, 0), o.sold_for, o.sold_at, o.paid_at,
     o.deleted_at, coalesce(o.updated_at, now()))
  on conflict (id) do update set
    einsatz_id = excluded.einsatz_id, kind = excluded.kind, name = excluded.name, status = excluded.status,
    refinery_id = excluded.refinery_id, method_id = excluded.method_id,
    refine_started_at = excluded.refine_started_at, refine_minutes = excluded.refine_minutes,
    refine_fee = excluded.refine_fee, share_mode = excluded.share_mode, shortfall_rule = excluded.shortfall_rule,
    sale_estimate = excluded.sale_estimate, sold_for = excluded.sold_for, sold_at = excluded.sold_at,
    paid_at = excluded.paid_at, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
    where w.user_id = uid;
  get diagnostics n = row_count;
  if n = 0 then
    return false;
  end if;
  if o.deleted_at is not null then
    return true;  -- hq_work_orders_d_drop_parts removed the parts
  end if;

  delete from public.hq_work_order_lines where order_id = o.id;
  insert into public.hq_work_order_lines (order_id, user_id, ord, material_id, qty)
  select o.id, uid, (t.ord - 1)::integer, l.material_id, l.qty
    from jsonb_array_elements(p_lines) with ordinality as t(el, ord)
    cross join lateral jsonb_to_record(t.el) as l(material_id text, qty numeric);

  -- Crew rows keep their id: a member who stays keeps the share (and its received mark).
  delete from public.hq_work_order_crew c
   where c.order_id = o.id
     and not exists (select 1 from jsonb_array_elements(p_crew) el where (el ->> 'id')::uuid = c.id);
  insert into public.hq_work_order_crew as c
    (order_id, user_id, id, ord, is_owner, member_user_id, name, role, shares, payout, paid)
  select o.id, uid, m.id, (t.ord - 1)::integer, coalesce(m.is_owner, false), m.member_user_id, m.name, m.role,
         coalesce(m.shares, 1), coalesce(m.payout, 0), coalesce(m.paid, false)
    from jsonb_array_elements(p_crew) with ordinality as t(el, ord)
    cross join lateral jsonb_to_record(t.el) as m(
      id uuid, is_owner boolean, member_user_id uuid, name text, role text, shares numeric, payout bigint, paid boolean)
  on conflict (order_id, id) do update set
    ord = excluded.ord, is_owner = excluded.is_owner, member_user_id = excluded.member_user_id,
    name = excluded.name, role = excluded.role, shares = excluded.shares, payout = excluded.payout,
    paid = excluded.paid;

  delete from public.hq_work_order_expenses where order_id = o.id;
  insert into public.hq_work_order_expenses (order_id, user_id, ord, label, amount, claimant_id)
  select o.id, uid, (t.ord - 1)::integer, x.label, x.amount, x.claimant_id
    from jsonb_array_elements(p_expenses) with ordinality as t(el, ord)
    cross join lateral jsonb_to_record(t.el) as x(label text, amount bigint, claimant_id uuid);
  return true;
end;
$$;

comment on function public.hq_save_work_order(jsonb, jsonb, jsonb, jsonb) is
  'Atomically writes one of the caller''s work orders with its lines, crew and expenses (LWW on the order''s '
  'updated_at). Returns false when the write was stale and nothing changed.';

-- ---------------------------------------------------------------------------
-- 5. tombstone purge (180 days): the same job now also covers work orders; the children cascade.
--    Re-created from 20261108130100_hq_supply_packages.sql with ONE added line.
-- ---------------------------------------------------------------------------
create or replace function public.hq_purge_tombstones()
returns void
language sql
security definer
set search_path = ''
as $fn$
  delete from public.hq_supplies         where deleted_at is not null and deleted_at < now() - interval '180 days';
  delete from public.hq_einsaetze        where deleted_at is not null and deleted_at < now() - interval '180 days';
  delete from public.hq_supply_packages  where deleted_at is not null and deleted_at < now() - interval '180 days';
  delete from public.hq_work_orders      where deleted_at is not null and deleted_at < now() - interval '180 days';
$fn$;
revoke all on function public.hq_purge_tombstones() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. RLS (owner only + the restrictive approved gate) and grants
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['hq_work_orders', 'hq_work_order_lines', 'hq_work_order_crew', 'hq_work_order_expenses']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);

    execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select auth.uid()) = user_id)',
      t || '_select_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',
      t || '_insert_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
    execute format('create policy %I on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',
      t || '_update_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
    execute format('create policy %I on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',
      t || '_delete_own', t);

    execute format('drop policy if exists %I on public.%I', t || '_approved_gate', t);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (public.is_approved()) with check (public.is_approved())',
      t || '_approved_gate', t);
  end loop;
end $$;

revoke all on function public.share_work_order(uuid, uuid[]) from public, anon;
revoke all on function public.list_work_order_shares() from public, anon;
revoke all on function public.list_shared_work_orders() from public, anon;
revoke all on function public.set_work_order_payout_received(uuid, boolean) from public, anon;
revoke all on function public.hq_save_work_order(jsonb, jsonb, jsonb, jsonb) from public, anon;

grant execute on function public.share_work_order(uuid, uuid[]) to authenticated;
grant execute on function public.list_work_order_shares() to authenticated;
grant execute on function public.list_shared_work_orders() to authenticated;
grant execute on function public.set_work_order_payout_received(uuid, boolean) to authenticated;
grant execute on function public.hq_save_work_order(jsonb, jsonb, jsonb, jsonb) to authenticated;

notify pgrst, 'reload schema';
