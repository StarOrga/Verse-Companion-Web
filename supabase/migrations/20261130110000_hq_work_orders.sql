-- HQ Crew-Auftraege (concept 20261129-0440, stage B): crew work orders for mining and salvage runs with a payout split.
--
-- WHAT
--   Four owner-private tables on the HQ sync pattern of hq_einsaetze (20261101010000) and one RPC-only table:
--     hq_work_orders          the order. LWW sync columns (updated_at = client edit time, synced_at = server
--                             watermark, deleted_at = tombstone), hq_sync_before_write() + hq_enforce_cap(200, 2200):
--                             200 LIVE orders; tombstones are purged after 30 days (see CAPS below).
--     hq_work_order_lines     the haul: material id from the app's reference list + amount. Child, (order_id, ord).
--     hq_work_order_crew      the crew: exactly one owner row, friends (member_user_id) and guests (a name only).
--                             Role, custom share units, the payout the owner's app calculated, the "paid" tick.
--     hq_work_order_expenses  costs somebody advanced (label, amount, the crew row that is reimbursed).
--     hq_work_order_shares    which friend may see which order (+ the friend's "received" mark). RPC-only.
--   Children carry no LWW columns: the client rewrites them together with the order through
--   hq_save_work_order() (one transaction), a tombstoned order drops them and takes no new ones, a purged
--   order cascades.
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
--   2. To SEE a shared order all of this must hold at every read: the order is live and owned by the sharer;
--      owner and friend are friends (public.friendships); no block between them in either direction; both
--      accounts approved and not suspended (social_peer_ok / is_approved); the friend is in the crew of that
--      order (a crew row with member_user_id = friend). Reason: the round's promise is "Crew-Mitglieder, die
--      Freunde mit Konto sind", not "any friend".
--      To SHARE, share_work_order() asks only two of them: friendship and crew membership (as
--      friend_share_insert does, 20261105120000). It does NOT ask the friend's standing: an owner who sees the
--      friendship and gets "not_a_friend" would learn that the friend is suspended or lost approval, which the
--      repo withholds everywhere else (20260904020000). A share row for such a friend shows nothing until the
--      standing is back, because the read asks everything.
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
--      "Received" confirms one amount in one state: the server clears the mark when that friend's payout
--      changes (through a save or a direct write, under the same or a new crew row id) and when the order
--      leaves sold / paid. The friend's list then shows the payout as open again. There is no second amount
--      column: the mark simply does not survive a change of what it confirmed.
--   6. Access ends by itself: the read re-checks rule 2 every time, and the share ROW is deleted when the
--      friend is in no crew row of the order any more (deferred trigger, judged at commit: the same friend
--      under a new crew row id keeps the share), the order is tombstoned or purged (trigger / cascade), the
--      friendship ends (trigger on friendships) or either account is deleted (cascade). A later re-friending
--      does not bring it back.
--      A BLOCK ends the share for good: block_user() deletes the friendship, and the unfriend trigger deletes
--      the share with it; lifting the block brings neither back. Only a SUSPENSION (or lost approval) hides
--      the order without deleting the share: when the standing is back, the order shows again. In both cases
--      the caller gets an empty list, never an error that would reveal the reason.
--   7. Guests (a name without an account) have no user id, so they can never be shared with. A friend's crew
--      row survives the deletion of the friend's account as a guest row (member_user_id set null, name kept).
--   8. The owner's crew rows may name any user id (the table is owner-private); only share_work_order() checks
--      the friendship. Reason: an id in a private row gives nobody access and reveals nothing.
--   9. Errors are one-word codes (order_not_found, not_a_friend, not_in_crew, not_sold, invalid_input).
--      not_a_friend means exactly "no friendship row" (or the caller's own id); it never depends on the
--      friend's standing (rule 2).
--
-- SAVING (hq_save_work_order, section 4)
--   The app loads on sign-in and saves whole orders, so a tab or a second device can be arbitrarily old while
--   its clock says "now": last-write-wins on updated_at alone lets it overwrite a sold, paid and confirmed
--   order with the version it still shows. Every edit therefore carries the updated_at it loaded
--   (p_order.base_updated_at) and is written only while the stored one still equals it; otherwise NULL comes
--   back, nothing changes and the app reloads ("changed elsewhere"). An edit never creates a row and no call
--   revives a tombstone. The function returns the STORED updated_at instead of true, because the clock clamp
--   of hq_sync_before_write() can replace the one the client sent and the client needs it as its next base.
--
-- WHAT A CLIENT ROLE MAY DO (section 6)
--   anon: nothing. authenticated, own rows only (RLS + the approved gate): SELECT, INSERT, DELETE on all four
--   order tables; UPDATE on hq_work_orders; UPDATE on hq_work_order_crew for the content columns only (ord,
--   is_owner, member_user_id, name, role, shares, payout, paid), never order_id / id / user_id; no UPDATE on
--   lines and expenses. So no child row can move into another order past the per-order caps. No TRUNCATE,
--   REFERENCES or TRIGGER (all privileges are revoked before the grants). The share table: nothing at all.
--
-- CAPS
--   Per user 200 live orders. Tombstones do not count against that; the shared helper hq_enforce_cap() needs a
--   total too, so it is 2200 (200 live + 2000 tombstones), and order tombstones are purged after 30 days
--   instead of 180. Why not the 200 / 600 of hq_einsaetze: a user who deletes to make room would be locked
--   out for up to 180 days after 400 deletions. Why 30 days is enough: no client pulls order tombstones (the
--   app reads the live list) and no save can revive one. Per order 30 lines, 20 crew rows, 30 expenses.
--
-- RULES THE DATABASE KEEPS ABOUT THE NUMBERS (not a sum check; the split stays the owner's app's statement)
--   status sold / paid requires sold_for; a negative payout exists only under shortfall_rule = 'split'.
--
-- Cost of applying: five CREATE TABLE on empty tables, triggers, functions and a re-created
-- hq_purge_tombstones() (same body plus one line). No existing row is read or changed.
-- Locks on EXISTING tables, held until the file's transaction commits (measured on the copy):
--   first run   SHARE ROW EXCLUSIVE on auth.users (three FKs to it), on public.hq_einsaetze (the FK of
--               einsatz_id) and on public.friendships (the new AFTER DELETE trigger). It blocks writes to these
--               tables (sign-ups, Einsatz sync, friend requests being accepted) for the run, reads continue.
--   second run  additionally ACCESS EXCLUSIVE on public.friendships (DROP TRIGGER before the re-create): it
--               blocks reads of friendships too; nothing on auth.users / hq_einsaetze.
-- The file sets lock_timeout = 5 s for its transaction: it fails fast instead of queueing behind a long
-- transaction (and stalling everybody queued behind it). On a timeout nothing is applied: run it again.
-- Safe to run twice (second run changes no row, policy or trigger).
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
--   drop function if exists public.hq_work_order_crew_check_payout();
--   drop function if exists public.hq_work_orders_after_unsell();
--   drop function if exists public.hq_work_orders_check_rule();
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
-- and 19 (PGlite, P:/Projects_scratch/hq-migration-check/check-work-orders.mjs, 220 checks, all passed on both)
-- whose copy runs 20261101000000_hq_supplies.sql, 20261101010000_hq_einsaetze.sql and
-- 20261108130100_hq_supply_packages.sql verbatim (pg_cron replaced by a stand-in) and takes friendships, user_blocks, are_friends, is_blocked_between,
-- is_suspended, is_approved, social_actor, social_peer_ok and the restrictive approved gate from the statements of
-- 20260903220000, 20260904020000, 20261105120000 and 20261101080000. Covered: owner create / read / update /
-- delete under RLS and through hq_save_work_order(); another user reads and changes nothing; anon and an
-- unapproved account get nothing; the order cap, the per-order caps of lines / crew / expenses; the sync contract
-- (stale write skipped, tombstone drops the parts, clock clamp); the Einsatz link (own only, purge keeps the
-- order); sharing with a friend in the crew; a non-friend and a friend outside the crew are refused; a blocked,
-- a suspended and an unapproved account see nothing; a friend reads only their own share; received mark;
-- unshare, crew removal, unfriending and deleting the order end the access; amounts of 3e9, 2^53-ish (9e15)
-- accepted and above refused; no client grant on the share table; second run, rollback, re-apply.
-- Added after the red-team review (docs/concepts/20261129-0440-beta-web-grossaenderungen/briefs/
-- implement-B-redteam.md): compare-and-swap save (a stale edit changes nothing, the returned updated_at is the
-- stored one also after a clock clamp, no revival of a deleted order with or without a base, an edit never
-- creates a row); child rows (UPDATE of order_id / id / user_id on crew and any UPDATE on lines / expenses
-- refused, no insert into a deleted order); the same friend under a new crew row id and the account moved
-- between two rows in either array order keep the share and the received mark; the mark is cleared by a
-- changed payout (save, new row id, direct write) and by an un-sell; share_work_order answers the same for a
-- suspended, an unapproved and a healthy friend; authenticated cannot TRUNCATE any of the four tables and holds
-- exactly the listed privileges; sold / paid needs a sale; a negative payout only under 'split'; 750 deleted
-- orders do not lock a user out; the 30-day purge. The reviewer's 13 proven cases
-- (redteam-work-orders.mjs) no longer reproduce on either version; the locks above come from redteam-locks.mjs.
-- Not covered by a copy: the live data, the real default privileges (the copy grants `authenticated` every
-- table privilege by default, like Supabase does; the explicit revokes below are what closes the tables),
-- PostgREST's schema cache (hence the notify at the end) and its embedded select, pg_cron running the purge,
-- concurrent sessions (the compare-and-swap is one UPDATE ... WHERE updated_at = base, so two racing edits
-- cannot both win, but that was not run in parallel), whether the migration runner wraps the file in ONE
-- transaction (SET LOCAL lock_timeout and the all-or-nothing apply depend on it), the cloud's Postgres version
-- (a base-less save over a foreign order id returns NULL on 17 and raises 42501 on 19; the app treats both alike).

-- Never queue behind a long transaction on auth.users / hq_einsaetze / friendships: give up after 5 s and re-run.
-- (SET LOCAL lasts for the transaction the file runs in; outside one it only warns and changes nothing.)
set local lock_timeout = '5s';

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
  refine_fee_typed     boolean  not null default false,
  refine_minutes_typed boolean  not null default false,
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
  -- The refinery step: a ship mining order always has one; a salvage order has one exactly when method_id is set
  -- (owner decision 2026-12-01, oq-salvage-refining); roc / fps never. With the step the order walks
  -- refining -> ready -> sold -> paid, without it collected -> sold -> paid.
  constraint hq_work_orders_status     check (
    case when kind = 'ship' or (kind = 'salvage' and method_id is not null)
         then status in ('refining', 'ready', 'sold', 'paid')
         else status in ('collected', 'sold', 'paid') end),
  -- "Typed" marks a value of a refinery step: an order without the step cannot carry one.
  constraint hq_work_orders_typed      check (
    (not refine_fee_typed and not refine_minutes_typed)
    or kind = 'ship' or (kind = 'salvage' and method_id is not null)),
  constraint hq_work_orders_ref_len    check (
    (refinery_id is null or char_length(refinery_id) between 1 and 80)
    and (method_id is null or char_length(method_id) between 1 and 80)),
  constraint hq_work_orders_minutes    check (refine_minutes between 0 and 100000),
  constraint hq_work_orders_share_mode check (share_mode in ('equal', 'role', 'custom')),
  constraint hq_work_orders_shortfall  check (shortfall_rule in ('reimburse', 'split')),
  constraint hq_work_orders_money      check (
    refine_fee between 0 and 9000000000000000
    and sale_estimate between 0 and 9000000000000000
    and (sold_for is null or sold_for between 0 and 9000000000000000)),
  -- A sold or paid-out order names its sale: the payouts a friend reads are based on it.
  constraint hq_work_orders_sold       check (status not in ('sold', 'paid') or sold_for is not null)
);

comment on table public.hq_work_orders is
  'HQ Crew-Auftraege: one mining or salvage run with crew and payout split. Private per user (owner-only RLS); '
  'friends read through list_shared_work_orders() only. Soft deletes via deleted_at; updated_at = client edit time (LWW), '
  'synced_at = server watermark. Money = bigint whole aUEC, at most 9e15.';
comment on column public.hq_work_orders.einsatz_id is
  'Optional hq_einsaetze.id of the same user. ON DELETE SET NULL: purging the Einsatz keeps the order.';
comment on column public.hq_work_orders.refine_fee is
  'Refinery fee as typed from the terminal (the app prefills its estimate). Paid by the owner, reimbursed first.';
comment on column public.hq_work_orders.refine_fee_typed is
  'true = the owner typed refine_fee (from the terminal); false = the field followed the app''s estimate. Only typed '
  'values of the owner''s own orders teach that estimate (per method, median per raw SCU). Never sent to a friend.';
comment on column public.hq_work_orders.refine_minutes_typed is
  'The same for refine_minutes.';
comment on column public.hq_work_orders.method_id is
  'Refining method id of the app''s reference list. For kind salvage it is the switch of the optional refinery step: '
  'set = refining / ready are valid statuses, null = the order sells raw (collected).';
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

-- Cap: 200 live orders per user. The shared helper also needs a total incl. tombstones: 2200, i.e. room for
-- 2000 tombstones, which section 5 purges after 30 days (not 180), so deleting to make room never locks a
-- user out; a tombstone is one narrow row (its parts are dropped), 2200 rows stay well under 1 MB per user.
drop trigger if exists hq_work_orders_b_cap on public.hq_work_orders;
create trigger hq_work_orders_b_cap
  before insert or update on public.hq_work_orders
  for each row execute function public.hq_enforce_cap(200, 2200);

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
-- BEFORE INSERT only is enough: no client role may UPDATE order_id or the key column of a child row (section 6),
-- so a row can never be moved into another order.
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
  -- A tombstoned order has no parts (hq_work_orders_d_drop_parts); nothing may be added to it again.
  if exists (select 1 from public.hq_work_orders o where o.id = new.order_id and o.deleted_at is not null) then
    raise exception '%: the order is deleted', tg_table_name using errcode = 'check_violation';
  end if;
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

-- A negative payout (a member pays in) exists only under the shortfall rule 'split'. Two halves: the crew row is
-- checked when written (hq_save_work_order writes the order first), the order when its rule changes, at COMMIT,
-- because a save that switches the rule back rewrites the payouts after the order row.
-- SECURITY INVOKER: both read the caller's own rows. No sum check: the split is the owner's app's statement.
create or replace function public.hq_work_order_crew_check_payout()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.hq_work_orders o where o.id = new.order_id and o.shortfall_rule = 'split') then
    raise exception 'hq_work_order_crew: a negative payout needs the shortfall rule split' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke all on function public.hq_work_order_crew_check_payout() from public, anon, authenticated;

drop trigger if exists hq_work_order_crew_payout on public.hq_work_order_crew;
create trigger hq_work_order_crew_payout before insert or update of payout on public.hq_work_order_crew
  for each row when (new.payout < 0)
  execute function public.hq_work_order_crew_check_payout();

create or replace function public.hq_work_orders_check_rule()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.hq_work_orders o
              join public.hq_work_order_crew c on c.order_id = o.id
              where o.id = new.id and o.shortfall_rule <> 'split' and c.payout < 0) then
    raise exception 'hq_work_orders: a negative payout needs the shortfall rule split' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;
revoke all on function public.hq_work_orders_check_rule() from public, anon, authenticated;

drop trigger if exists hq_work_orders_f_rule on public.hq_work_orders;
create constraint trigger hq_work_orders_f_rule
  after update of shortfall_rule on public.hq_work_orders
  deferrable initially deferred
  for each row when (new.shortfall_rule <> 'split')
  execute function public.hq_work_orders_check_rule();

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

-- What a change of the crew does to a friend's share. Runs at COMMIT (deferred constraint trigger), so it
-- judges the crew as the transaction LEFT it, not a state in between: a save deletes rows before it inserts.
--   the account is in no crew row of the order any more  -> the share goes (access ends, header rule 6)
--   the account is still there, with another payout      -> the friend's "received" mark is cleared: it
--                                                           confirmed the old amount (header rule 5)
--   the account is still there with the same payout      -> nothing, whatever the crew row's id is now
-- SECURITY DEFINER: the owner has no grant on the share table. Only the share of the old row's own order and
-- account is touched.
create or replace function public.hq_work_order_crew_after_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  now_payout bigint;
begin
  if old.member_user_id is null then
    return null;
  end if;
  select c.payout into now_payout from public.hq_work_order_crew c
   where c.order_id = old.order_id and c.member_user_id = old.member_user_id;
  if not found then
    delete from public.hq_work_order_shares s
     where s.order_id = old.order_id and s.friend_id = old.member_user_id;
  elsif now_payout is distinct from old.payout then
    update public.hq_work_order_shares s set received_at = null
     where s.order_id = old.order_id and s.friend_id = old.member_user_id and s.received_at is not null;
  end if;
  return null;
end;
$$;
revoke all on function public.hq_work_order_crew_after_change() from public, anon, authenticated;

drop trigger if exists hq_work_order_crew_share_sync on public.hq_work_order_crew;
create constraint trigger hq_work_order_crew_share_sync
  after delete or update of member_user_id, payout on public.hq_work_order_crew
  deferrable initially deferred
  for each row execute function public.hq_work_order_crew_after_change();

-- An order that leaves sold / paid (the owner takes the sale back) has no payout to confirm: every
-- "received" mark of it is cleared. SECURITY DEFINER for the share table; only rows of the order being written.
create or replace function public.hq_work_orders_after_unsell()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.hq_work_order_shares s set received_at = null
   where s.order_id = new.id and s.received_at is not null;
  return null;
end;
$$;
revoke all on function public.hq_work_orders_after_unsell() from public, anon, authenticated;

drop trigger if exists hq_work_orders_e_unsell on public.hq_work_orders;
create trigger hq_work_orders_e_unsell
  after update of status on public.hq_work_orders
  for each row when (old.status in ('sold', 'paid') and new.status not in ('sold', 'paid'))
  execute function public.hq_work_orders_after_unsell();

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
-- Returns the friend ids it is shared with afterwards. A share row alone shows nothing: list_shared_work_orders()
-- and set_work_order_payout_received() ask hq_work_order_share_ok() every time.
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
    -- Friendship and crew only (like friend_share_insert, 20261105120000). The friend's standing (suspended,
    -- approval lost) is NOT asked here: the answer would tell the owner about it. Every read asks it.
    if f = caller or not public.are_friends(caller, f) then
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
--    p_order    = {id, base_updated_at?, einsatz_id?, kind, name, status, refinery_id?, method_id?, refine_started_at?,
--                  refine_minutes?, refine_fee?, refine_fee_typed?, refine_minutes_typed?, share_mode?, shortfall_rule?, sale_estimate?, sold_for?, sold_at?,
--                  paid_at?, deleted_at?, updated_at?}
--    p_lines    = [{material_id, qty}]                                   ord = array index, max 30
--    p_crew     = [{id, is_owner?, member_user_id?, name?, role, shares?, payout?, paid?}]   max 20
--    p_expenses = [{label, amount, claimant_id?}]                        ord = array index, max 30
--
--    base_updated_at = the updated_at the caller LOADED (compare-and-swap). With it the call is an edit of that
--    exact version: it changes the order only while the stored updated_at still equals it, never creates a row and
--    never touches a tombstone. A tab or device that is merely old therefore changes nothing (its own clock says
--    "now", so last-write-wins alone would let it overwrite everything). Without it the call creates the order or,
--    for an id that exists, is the plain LWW upsert of the HQ sync contract; a tombstone is not revived either way.
--
--    Returns the stored updated_at (the base of the caller's next save; it can differ from the one sent when the
--    clock clamp of hq_sync_before_write() stepped in), or NULL when nothing was written: the version moved on,
--    the order is deleted or not the caller's, or the LWW trigger skipped a stale write.
-- ---------------------------------------------------------------------------
drop function if exists public.hq_save_work_order(jsonb, jsonb, jsonb, jsonb);
create function public.hq_save_work_order(p_order jsonb, p_lines jsonb, p_crew jsonb, p_expenses jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid  uuid := (select auth.uid());
  o    public.hq_work_orders;
  base timestamptz;
  v_at timestamptz;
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
  base := (p_order ->> 'base_updated_at')::timestamptz;

  if base is not null then
    update public.hq_work_orders w set
      einsatz_id = o.einsatz_id, kind = o.kind, name = o.name, status = o.status,
      refinery_id = o.refinery_id, method_id = o.method_id, refine_started_at = o.refine_started_at,
      refine_minutes = coalesce(o.refine_minutes, 0), refine_fee = coalesce(o.refine_fee, 0),
      refine_fee_typed = coalesce(o.refine_fee_typed, false), refine_minutes_typed = coalesce(o.refine_minutes_typed, false),
      share_mode = coalesce(o.share_mode, 'equal'), shortfall_rule = coalesce(o.shortfall_rule, 'reimburse'),
      sale_estimate = coalesce(o.sale_estimate, 0), sold_for = o.sold_for, sold_at = o.sold_at, paid_at = o.paid_at,
      deleted_at = o.deleted_at, updated_at = coalesce(o.updated_at, now())
     where w.id = o.id and w.user_id = uid and w.deleted_at is null and w.updated_at = base
    returning w.updated_at into v_at;
  else
    insert into public.hq_work_orders as w
      (user_id, id, einsatz_id, kind, name, status, refinery_id, method_id, refine_started_at, refine_minutes,
       refine_fee, refine_fee_typed, refine_minutes_typed, share_mode, shortfall_rule, sale_estimate, sold_for, sold_at,
       paid_at, deleted_at, updated_at)
    values
      (uid, o.id, o.einsatz_id, o.kind, o.name, o.status, o.refinery_id, o.method_id, o.refine_started_at,
       coalesce(o.refine_minutes, 0), coalesce(o.refine_fee, 0), coalesce(o.refine_fee_typed, false),
       coalesce(o.refine_minutes_typed, false), coalesce(o.share_mode, 'equal'),
       coalesce(o.shortfall_rule, 'reimburse'), coalesce(o.sale_estimate, 0), o.sold_for, o.sold_at, o.paid_at,
       o.deleted_at, coalesce(o.updated_at, now()))
    on conflict (id) do update set
      einsatz_id = excluded.einsatz_id, kind = excluded.kind, name = excluded.name, status = excluded.status,
      refinery_id = excluded.refinery_id, method_id = excluded.method_id,
      refine_started_at = excluded.refine_started_at, refine_minutes = excluded.refine_minutes,
      refine_fee = excluded.refine_fee, refine_fee_typed = excluded.refine_fee_typed,
      refine_minutes_typed = excluded.refine_minutes_typed, share_mode = excluded.share_mode, shortfall_rule = excluded.shortfall_rule,
      sale_estimate = excluded.sale_estimate, sold_for = excluded.sold_for, sold_at = excluded.sold_at,
      paid_at = excluded.paid_at, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at
      where w.user_id = uid and w.deleted_at is null
    returning w.updated_at into v_at;
  end if;
  if v_at is null then
    return null;
  end if;
  if o.deleted_at is not null then
    return v_at;  -- hq_work_orders_d_drop_parts removed the parts
  end if;

  delete from public.hq_work_order_lines where order_id = o.id;
  insert into public.hq_work_order_lines (order_id, user_id, ord, material_id, qty)
  select o.id, uid, (t.ord - 1)::integer, l.material_id, l.qty
    from jsonb_array_elements(p_lines) with ordinality as t(el, ord)
    cross join lateral jsonb_to_record(t.el) as l(material_id text, qty numeric);

  -- Crew rows keep their id. A friend who stays in the crew keeps the share and, with an unchanged payout, the
  -- received mark, also under a NEW row id: hq_work_order_crew_share_sync judges the crew at commit.
  delete from public.hq_work_order_crew c
   where c.order_id = o.id
     and not exists (select 1 from jsonb_array_elements(p_crew) el where (el ->> 'id')::uuid = c.id);
  -- An account that moves to another row of this save is taken off its old row first, so the upsert below
  -- never meets hq_work_order_crew_member_once half-way, whatever the order of the array is.
  update public.hq_work_order_crew c set member_user_id = null
   where c.order_id = o.id and c.member_user_id is not null
     and not exists (select 1 from jsonb_array_elements(p_crew) el
                      where (el ->> 'id')::uuid = c.id and (el ->> 'member_user_id')::uuid = c.member_user_id);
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
  return v_at;
end;
$$;

comment on function public.hq_save_work_order(jsonb, jsonb, jsonb, jsonb) is
  'Atomically writes one of the caller''s work orders with its lines, crew and expenses. With p_order.base_updated_at '
  'it is a compare-and-swap edit of that version; without it a create / LWW upsert. Returns the stored updated_at, '
  'or NULL when nothing was written (version moved on, deleted, not the caller''s, stale).';

-- ---------------------------------------------------------------------------
-- 5. tombstone purge: the same job now also covers work orders; the children cascade.
--    Re-created from 20261108130100_hq_supply_packages.sql with ONE added line. Orders go after 30 days, not
--    180: no client pulls them by synced_at (the app loads the live list), an edit can never revive one
--    (section 4), so the tombstone only has to outlive a tab that is still open.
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
  delete from public.hq_work_orders      where deleted_at is not null and deleted_at < now() - interval '30 days';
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
    -- Everything off first (the default privileges hand a new table TRUNCATE, REFERENCES and TRIGGER too),
    -- then exactly what the app uses. Lines and expenses are never updated (the save deletes and inserts
    -- them); a crew row may change its content, never order_id / id / user_id, so no row moves between orders.
    execute format('revoke all on table public.%I from anon, authenticated', t);
    execute format('grant select, insert, delete on table public.%I to authenticated', t);
    if t = 'hq_work_orders' then
      execute format('grant update on table public.%I to authenticated', t);
    elsif t = 'hq_work_order_crew' then
      execute format('grant update (ord, is_owner, member_user_id, name, role, shares, payout, paid) on table public.%I to authenticated', t);
    end if;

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
