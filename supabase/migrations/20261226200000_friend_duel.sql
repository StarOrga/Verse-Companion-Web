-- Friend duel (#1414, phase 1): a scored comparison of two friends over the last
-- 30 complete UTC days, plus the `play` visibility facet.
--
-- ADDITIVE: two columns and one small table, no row or column is dropped. Clients of the previous
-- build keep working: the four-argument setters keep their signatures and never
-- touch `play`, which has its own setters below.
--
-- PRIVACY (owner decision, 2026-12-17):
--   * Play values ALWAYS count for the points. `play` only decides whether a
--     friend sees the raw number. It is OFF by default, also for an account
--     without a settings row, and a raw value is returned only when both share.
--   * `stats` is the way out: off on either side = no duel, nothing calculated.
--   * A hidden value never leaves this function, and its row says at most
--     "not_comparable", never why. What the points still reveal (who is ahead,
--     at 1 : 1 a range of 5 %) is named in the visibility dialog.
--     Numbers are taken once per UTC day (social_duel_daily), so nobody can
--     find a hidden value by changing an own number and asking again.
--   * Only aggregates are returned: no event, time, place or play-day count.
--
-- Players can write their own hq_live_events rows, so a score can be faked. That
-- is acceptable between friends and the reason there are no public rankings.

alter table public.social_visibility
  add column if not exists play boolean not null default false;
alter table public.social_visibility_overrides
  add column if not exists play boolean;

comment on column public.social_visibility.play is
  'Friends see my raw play values in the duel. Off by default; the values count for the points either way.';
comment on table public.social_visibility is
  'General setting: what my friends see automatically (reading R4). No row means everything on except play, which is off.';
comment on table public.social_visibility_overrides is
  'Per-friend override of social_visibility. NULL in a facet = inherit the general setting; a row with five NULLs is deleted.';

-- Same decision as before for the old facets. `play` is the one facet that
-- falls back to OFF.
create or replace function public.social_visible(p_owner uuid, p_viewer uuid, p_facet text)
returns boolean language sql security definer set search_path = public stable as $$
  select coalesce(
    (select case p_facet
              when 'hangar' then o.hangar when 'flagship' then o.flagship
              when 'presence' then o.presence when 'stats' then o.stats
              when 'play' then o.play end
       from public.social_visibility_overrides o
      where o.user_id = p_owner and o.friend_id = p_viewer),
    (select case p_facet
              when 'hangar' then g.hangar when 'flagship' then g.flagship
              when 'presence' then g.presence when 'stats' then g.stats
              when 'play' then g.play end
       from public.social_visibility g
      where g.user_id = p_owner),
    p_facet <> 'play'
  );
$$;

create or replace function public.get_my_social_visibility()
returns jsonb language plpgsql security definer set search_path = public stable as $$
declare caller uuid := public.social_actor();
begin
  return jsonb_build_object(
    'general', coalesce((
      select jsonb_build_object('hangar', g.hangar, 'flagship', g.flagship, 'presence', g.presence,
                                'stats', g.stats, 'play', g.play)
      from public.social_visibility g where g.user_id = caller
    ), jsonb_build_object('hangar', true, 'flagship', true, 'presence', true, 'stats', true, 'play', false)),
    'overrides', coalesce((
      select jsonb_agg(jsonb_build_object(
        'user_id', o.friend_id, 'display_name', p.display_name, 'username', p.username,
        'hangar', o.hangar, 'flagship', o.flagship, 'presence', o.presence, 'stats', o.stats, 'play', o.play
      ) order by coalesce(p.username::text, p.display_name))
      from public.social_visibility_overrides o
      join public.profiles p on p.id = o.friend_id
      where o.user_id = caller and public.are_friends(caller, o.friend_id)
    ), '[]'::jsonb)
  );
end;
$$;

-- As before, but an override that still holds `play` survives four NULLs.
create or replace function public.set_friend_visibility(
  p_friend uuid, p_hangar boolean, p_flagship boolean, p_presence boolean, p_stats boolean
)
returns void language plpgsql security definer set search_path = public as $$
declare caller uuid := public.social_actor();
begin
  if p_friend is null or p_friend = caller then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  if not public.are_friends(caller, p_friend) then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  insert into public.social_visibility_overrides as o (user_id, friend_id, hangar, flagship, presence, stats)
  values (caller, p_friend, p_hangar, p_flagship, p_presence, p_stats)
  on conflict (user_id, friend_id) do update
    set hangar = excluded.hangar, flagship = excluded.flagship,
        presence = excluded.presence, stats = excluded.stats, updated_at = now();
  delete from public.social_visibility_overrides o
   where o.user_id = caller and o.friend_id = p_friend
     and num_nonnulls(o.hangar, o.flagship, o.presence, o.stats, o.play) = 0;
end;
$$;

create or replace function public.set_my_play_visibility(p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare caller uuid := public.social_actor();
begin
  if p_on is null then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  insert into public.social_visibility as g (user_id, play) values (caller, p_on)
  on conflict (user_id) do update set play = excluded.play, updated_at = now();
end;
$$;

-- NULL = inherit the general setting.
create or replace function public.set_friend_play_visibility(p_friend uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare caller uuid := public.social_actor();
begin
  if p_friend is null or p_friend = caller then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  if not public.are_friends(caller, p_friend) then
    raise exception 'not_friends' using errcode = '42501';
  end if;
  insert into public.social_visibility_overrides as o (user_id, friend_id, play)
  values (caller, p_friend, p_on)
  on conflict (user_id, friend_id) do update set play = excluded.play, updated_at = now();
  delete from public.social_visibility_overrides o
   where o.user_id = caller and o.friend_id = p_friend
     and num_nonnulls(o.hangar, o.flagship, o.presence, o.stats, o.play) = 0;
end;
$$;

-- ============================================================
-- The numbers of one player (internal, never granted)
-- ============================================================

-- One row: every raw metric over the 30 UTC days before today. `live` = any
-- event in the window; without it the Game.log metrics are unknown, not zero.
create or replace function public.social_duel_values_now(p_user uuid)
returns table (
  live boolean, recent boolean, play_days integer,
  completed integer, finished integer, sales numeric, refinery integer,
  downed integer, ships_lost integer, destinations integer, blueprints integer,
  kartograph_rank integer, einsaetze_done integer
)
language sql security definer set search_path = '' stable as $$
  with win as (
    select ((now() at time zone 'utc')::date - 30)::timestamp at time zone 'utc' as lo,
           ((now() at time zone 'utc')::date)::timestamp at time zone 'utc' as hi
  ),
  ev as materialized (
    select e.type, e.data, (e.at at time zone 'utc')::date as day
      from public.hq_live_events e, win
     where e.user_id = p_user and e.at >= win.lo and e.at < win.hi
  )
  select
    count(*) > 0,
    -- First event ever lies inside the window: the sync is younger than it.
    count(*) > 0 and not exists (
      select 1 from public.hq_live_events e, win where e.user_id = p_user and e.at < win.lo),
    count(distinct ev.day)::integer,
    (count(*) filter (where ev.type = 'contract.completed'))::integer,
    (count(*) filter (where ev.type in ('contract.completed', 'contract.failed', 'contract.abandoned')))::integer,
    -- Same numeric guards as hq_stats(); a negative or garbage amount adds nothing.
    coalesce(sum(case when ev.data ->> 'price' ~ '^[0-9]{1,15}(\.[0-9]+)?$' then (ev.data ->> 'price')::numeric else 0 end)
      filter (where ev.type = 'shop.purchase' and ev.data ->> 'kind' = 'sell'), 0),
    -- Capped: a player's own absurd counts must not overflow and break the friend's page.
    least(coalesce(sum(case when ev.data ->> 'count' ~ '^[0-9]{1,6}$' then (ev.data ->> 'count')::integer else 1 end)
      filter (where ev.type = 'refinery.complete'), 0), 2147483647)::integer,
    (count(*) filter (where ev.type = 'incapacitated'))::integer,
    (count(*) filter (where ev.type = 'vehicle.destroyed'))::integer,
    (count(distinct nullif(btrim(ev.data ->> 'target'), '')) filter (where ev.type = 'qt.arrived'))::integer,
    (count(*) filter (where ev.type = 'blueprint.received'))::integer,
    (select count(*)::integer from (
       select sp.patch_line from public.verse_star_progress sp
        where sp.user_id = p_user group by sp.patch_line having count(*) >= 7) full_lines),
    (select count(*)::integer from public.hq_einsaetze e
      where e.user_id = p_user and e.deleted_at is null and e.status = 'done')
  from ev;
$$;

-- What a duel is scored with: each player's numbers, taken once per UTC day.
-- Without this a player could change an own event, ask again and narrow down a
-- friend's hidden number exactly from the points (audit 2026-12-26: 20 calls).
-- A day taken before the player had any live event is taken again, so a new sync
-- shows at once; hidden metrics are never scored without live events.
create table if not exists public.social_duel_daily (
  user_id uuid primary key references auth.users (id) on delete cascade,
  day date not null,
  v jsonb not null
);
alter table public.social_duel_daily enable row level security;
revoke all on public.social_duel_daily from public, anon, authenticated;
comment on table public.social_duel_daily is
  'Friend duel: the numbers of one player as of today, one row per player. Internal, no policy on purpose.';

create or replace function public.social_duel_values(p_user uuid)
returns table (
  live boolean, recent boolean, play_days integer,
  completed integer, finished integer, sales numeric, refinery integer,
  downed integer, ships_lost integer, destinations integer, blueprints integer,
  kartograph_rank integer, einsaetze_done integer
)
language sql security definer set search_path = '' volatile as $$
  insert into public.social_duel_daily as d (user_id, day, v)
  select p_user, (now() at time zone 'utc')::date, to_jsonb(n)
    from public.social_duel_values_now(p_user) n
   where not exists (
     select 1 from public.social_duel_daily x
      where x.user_id = p_user and x.day = (now() at time zone 'utc')::date and (x.v ->> 'live')::boolean)
  on conflict (user_id) do update set day = excluded.day, v = excluded.v
    where d.day < excluded.day or not (d.v ->> 'live')::boolean;
  select r.* from public.social_duel_daily d,
    lateral jsonb_to_record(d.v) as r (
      live boolean, recent boolean, play_days integer,
      completed integer, finished integer, sales numeric, refinery integer,
      downed integer, ships_lost integer, destinations integer, blueprints integer,
      kartograph_rank integer, einsaetze_done integer)
   where d.user_id = p_user;
$$;

-- Scores a against b. Points follow the DISPLAYED (rounded) numbers, so every
-- point can be checked by eye: 2 : 0, or 1 : 1 within 5 % of the larger value.
-- p_sales: see friend_duel(). p_reveal: may a see b's play values.
-- p_presence: may a see b's presence. If not, "b has no live sync" is not spelled
-- out either, as social_stats_for() hides desktop_connected.
create or replace function public.social_duel_score(
  p_a uuid, p_b uuid, p_reveal boolean, p_presence boolean, p_sales boolean
)
returns jsonb language sql security definer set search_path = '' volatile as $$
  with a as (select * from public.social_duel_values(p_a)),
       b as (select * from public.social_duel_values(p_b)),
  raw (ord, category, metric, better, facet, va, vb, state_a, state_b, need_positive) as (
    select m.* from a, b, lateral (values
      (1, 'contracts', 'contracts_completed', 'more', 'stats',
         a.completed::numeric, b.completed::numeric,
         case when a.live then 'ok' else 'no_data' end, case when b.live then 'ok' else 'no_data' end, true),
      (2, 'contracts', 'success_rate', 'more', 'play',
         round(100.0 * a.completed / nullif(a.finished, 0)), round(100.0 * b.completed / nullif(b.finished, 0)),
         case when not a.live then 'no_data' when a.finished < 5 then 'below_minimum' else 'ok' end,
         case when not b.live then 'no_data' when b.finished < 5 then 'below_minimum' else 'ok' end, false),
      (3, 'trade', 'sales', 'more', 'play',
         round(a.sales), round(b.sales),
         case when a.live then 'ok' else 'no_data' end, case when b.live then 'ok' else 'no_data' end, true),
      (4, 'trade', 'refinery', 'more', 'play',
         a.refinery::numeric, b.refinery::numeric,
         case when a.live then 'ok' else 'no_data' end, case when b.live then 'ok' else 'no_data' end, true),
      (5, 'survival', 'downed_rate', 'fewer', 'play',
         round(a.downed::numeric / nullif(a.play_days, 0), 1), round(b.downed::numeric / nullif(b.play_days, 0), 1),
         case when not a.live then 'no_data' when a.play_days < 3 then 'below_minimum' else 'ok' end,
         case when not b.live then 'no_data' when b.play_days < 3 then 'below_minimum' else 'ok' end, false),
      (6, 'survival', 'ships_lost_rate', 'fewer', 'play',
         round(a.ships_lost::numeric / nullif(a.play_days, 0), 1), round(b.ships_lost::numeric / nullif(b.play_days, 0), 1),
         case when not a.live then 'no_data' when a.play_days < 3 then 'below_minimum' else 'ok' end,
         case when not b.live then 'no_data' when b.play_days < 3 then 'below_minimum' else 'ok' end, false),
      (7, 'exploration', 'destinations', 'more', 'play',
         a.destinations::numeric, b.destinations::numeric,
         case when a.live then 'ok' else 'no_data' end, case when b.live then 'ok' else 'no_data' end, true),
      (8, 'exploration', 'kartograph_rank', 'more', 'stats',
         a.kartograph_rank::numeric, b.kartograph_rank::numeric, 'ok', 'ok', true),
      (9, 'crew', 'einsaetze_done', 'more', 'stats',
         a.einsaetze_done::numeric, b.einsaetze_done::numeric, 'ok', 'ok', true),
      (10, 'crew', 'blueprints', 'more', 'play',
         a.blueprints::numeric, b.blueprints::numeric,
         case when a.live then 'ok' else 'no_data' end, case when b.live then 'ok' else 'no_data' end, true)
    ) as m (ord, category, metric, better, facet, va, vb, state_a, state_b, need_positive)
    where m.metric <> 'sales' or p_sales
  ),
  judged as (
    select r.*,
           r.facet = 'play' and not p_reveal as hidden,
           case when r.state_a = 'no_data' or r.state_b = 'no_data' then 'no_data'
                when r.state_a <> 'ok' or r.state_b <> 'ok' then 'below_minimum'
                when r.need_positive and greatest(r.va, r.vb) <= 0 then 'below_minimum'
                else 'scored' end as status
      from raw r
  ),
  pointed as (
    select j.*,
           case when j.status <> 'scored' then 0
                when abs(j.va - j.vb) <= 0.05 * greatest(j.va, j.vb) then 1
                when (j.va > j.vb) = (j.better = 'more') then 2 else 0 end as pa,
           case when j.status <> 'scored' then 0
                when abs(j.va - j.vb) <= 0.05 * greatest(j.va, j.vb) then 1
                when (j.va > j.vb) = (j.better = 'more') then 0 else 2 end as pb
      from judged j
  ),
  cats as (
    select p.category, min(p.ord) as ord,
           sum(p.pa) as pa, sum(p.pb) as pb, count(*) filter (where p.status = 'scored') as scored,
           jsonb_agg(jsonb_build_object(
             'key', p.metric, 'better', p.better,
             'me', case when p.state_a = 'ok' then p.va end,
             'friend', case when p.state_b = 'ok' and not p.hidden then p.vb end,
             'friend_hidden', p.hidden,
             'status', case when p.status = 'scored' then p.status
                            when p.hidden then 'not_comparable'
                            when p.state_b = 'no_data' and p.state_a <> 'no_data' and not p_presence then 'not_comparable'
                            else p.status end,
             'me_points', p.pa, 'friend_points', p.pb) order by p.ord) as metrics
      from pointed p group by p.category
  )
  select jsonb_build_object(
    'scored', sum(c.scored),
    'me', case when sum(c.scored) >= 3 then sum(c.pa) end,
    'friend', case when sum(c.scored) >= 3 then sum(c.pb) end,
    'categories', jsonb_agg(jsonb_build_object(
      'key', c.category, 'me', c.pa, 'friend', c.pb, 'scored', c.scored, 'metrics', c.metrics) order by c.ord))
  from cats c;
$$;

-- ============================================================
-- The one way in
-- ============================================================

-- NULL for a non-friend, a suspended and a missing account alike, as in
-- friend_overview(). `stats` is checked before anything is calculated.
create or replace function public.friend_duel(p_friend uuid)
returns jsonb language plpgsql security definer set search_path = public volatile as $$
declare
  caller uuid := public.social_actor();
  -- Off until real sell events were checked for a plausible price (#900: no
  -- account had one). Turning it on makes the maximum 20 instead of 18.
  c_sales constant boolean := false;
  v_me_play boolean;
  v_friend_play boolean;
  v_live boolean;
  v_recent boolean;
begin
  if p_friend is null or p_friend = caller
     or not public.are_friends(caller, p_friend) or not public.social_peer_ok(p_friend) then
    return null;
  end if;
  if not public.social_visible(caller, p_friend, 'stats') then
    return jsonb_build_object('status', 'off', 'off_by_me', true);
  end if;
  if not public.social_visible(p_friend, caller, 'stats') then
    return jsonb_build_object('status', 'off', 'off_by_me', false);
  end if;

  v_me_play := public.social_visible(caller, p_friend, 'play');
  v_friend_play := public.social_visible(p_friend, caller, 'play');
  -- Both rows are taken in one fixed order: two friends opening each other's duel at the
  -- same moment would otherwise lock them crosswise and one would get a deadlock error.
  perform public.social_duel_values(least(caller, p_friend));
  perform public.social_duel_values(greatest(caller, p_friend));
  select d.live, d.recent into v_live, v_recent from public.social_duel_values(caller) d;

  return jsonb_build_object(
           'status', 'ok', 'window_days', 30,
           'me_shares_play', v_me_play, 'friend_shares_play', v_friend_play,
           'me_live', v_live, 'me_recent', v_recent)
      || public.social_duel_score(caller, p_friend, v_me_play and v_friend_play,
                                     public.social_visible(p_friend, caller, 'presence'), c_sales);
end;
$$;

revoke all on function public.social_visible(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.social_duel_values_now(uuid) from public, anon, authenticated;
revoke all on function public.social_duel_values(uuid) from public, anon, authenticated;
revoke all on function public.social_duel_score(uuid, uuid, boolean, boolean, boolean) from public, anon, authenticated;
revoke all on function public.get_my_social_visibility() from public, anon;
revoke all on function public.set_friend_visibility(uuid, boolean, boolean, boolean, boolean) from public, anon;
revoke all on function public.set_my_play_visibility(boolean) from public, anon;
revoke all on function public.set_friend_play_visibility(uuid, boolean) from public, anon;
revoke all on function public.friend_duel(uuid) from public, anon;
grant execute on function public.get_my_social_visibility() to authenticated;
grant execute on function public.set_friend_visibility(uuid, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.set_my_play_visibility(boolean) to authenticated;
grant execute on function public.set_friend_play_visibility(uuid, boolean) to authenticated;
grant execute on function public.friend_duel(uuid) to authenticated;

comment on function public.friend_duel(uuid) is
  'Friend duel (#1414): points per metric over the last 30 complete UTC days. NULL for anyone who is not a current, unsuspended friend. Hidden play values count but are never returned; stats off on either side = status off.';
