-- ============================================================
-- 20261129120000_verse_constellation_every_patch.sql
-- Every star map gets a guessable constellation, the announced next line too
-- (admin feedback #414).
--
-- WHY
--   A verse_constellations row was only ever written by ingest-catalog's
--   constellation op (verse_constellation_lock), i.e. when a build of exactly
--   that patch line was uploaded. A LIVE line whose build never came through
--   the uploader, and the announced next line (5.0 before a build of it is
--   extracted), had no row: verse_guess_state answered 'unavailable', the
--   guess track was hidden and the dome drew the fallback slot layout. The
--   announced line was also only listed as a map for a user who had already
--   tipped on it, so there was nothing to guess on.
--
-- WHAT
--   1. verse_constellation_fill(): for the lines the explorer shows (the last
--      12 of patch_stability_patches + the announced line of
--      verse_comet_target) that have no row yet, it stores the pick of the
--      EXISTING rule verse_constellation_pick(line, null) on the current
--      builds - oldest line first, so a newer line sees the older lines' ships
--      as used:
--        * a ship new in that line (codex_patch_first_seen), else
--        * a ship of the newest earlier line that introduced ships (5.0 without
--          an extracted ship -> one of the latest ships of 4.x),
--        * never a ship another line already uses while an unused one exists.
--      Locked like an upload pick (on conflict do nothing): a later upload of
--      the line never changes the shape under stars already earned. Runs at
--      the end of this migration and from the client before each explorer
--      load (VerseApiService.loadExplorer; a cheap no-op once every listed
--      line has a row - it only picks for lines WITHOUT one).
--   2. verse_explorer_state(): the announced, not yet LIVE line is always a map
--      of its own (it never breaks the streak: live_at null = open), so its
--      constellation can be guessed. Otherwise unchanged from 20261115050000.
--
-- Additive: one new function; verse_explorer_state replaced with the same
-- signature and payload shape.
-- ROLLBACK: drop function if exists public.verse_constellation_fill();
--           re-apply verse_explorer_state from 20261115050000. Filled rows stay
--           (delete from public.verse_constellations where patch_line = '...'
--           drops one; guesses on it keep their stored verdict).
-- ============================================================

-- ------------------------------------------------------------
-- 1 - fill the lines without a constellation
-- ------------------------------------------------------------
create or replace function public.verse_constellation_fill()
returns jsonb
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_target jsonb;
  v_up text;
  l record;
  p record;
  v_ins int;
  v_out jsonb := '[]'::jsonb;
begin
  -- No eligible ship in the current builds (catalog empty or mid-switch): pick nothing.
  if not exists (select 1 from public.verse_guess_pool(null)) then
    return jsonb_build_object('skipped', 'no_current_ships');
  end if;
  v_target := public.verse_comet_target();
  if v_target ->> 'kind' = 'line' then
    v_up := v_target ->> 'target';
  end if;
  for l in
    select x.patch_line
      from (
        (select sp.patch_line from public.patch_stability_patches sp order by sp.live_at desc limit 12)
        union
        select v_up where v_up is not null
      ) x
     where x.patch_line ~ '^\d+\.\d+$'
       and not exists (select 1 from public.verse_constellations vc where vc.patch_line = x.patch_line)
     order by public.verse_version_key(x.patch_line)
  loop
    select * into p from public.verse_constellation_pick(l.patch_line, null);
    if not found then
      continue;
    end if;
    insert into public.verse_constellations (patch_line, class_name, kind, points, source_build_id)
    values (l.patch_line, p.class_name, p.kind, p.points, p.source_build_id::text)
    on conflict (patch_line) do nothing;
    get diagnostics v_ins = row_count;
    if v_ins > 0 then
      v_out := v_out || jsonb_build_object('patch_line', l.patch_line, 'class_name', p.class_name, 'rule', p.rule);
    end if;
  end loop;
  return jsonb_build_object('filled', v_out);
end;
$$;

revoke execute on function public.verse_constellation_fill() from public, anon;
-- Clients may trigger it: it only writes the server rule's pick for lines the
-- explorer lists, never a value from the caller.
grant execute on function public.verse_constellation_fill() to authenticated, service_role;

-- ------------------------------------------------------------
-- 2 - the announced line is a map of its own
-- ------------------------------------------------------------
create or replace function public.verse_explorer_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_patches jsonb := '[]'::jsonb;
  r record;
  c record;
  v_guess jsonb;
  v_revealed boolean;
  v_streak int := 0;
  v_best int := 0;
  v_reserve boolean := false;
  v_next_reserve int := 5;
  v_reserves_used int := 0;
  v_full int := 0;
  v_suns jsonb := '[]'::jsonb;
  v_total int := 0;
  v_up_line text;
  v_upcoming jsonb := null;
  v_target jsonb;
begin
  if v_uid is null then
    return null;
  end if;

  -- The announced next line (see verse_comet_target), computed first: it is a map
  -- of its own now, so its constellation can be guessed before it goes LIVE (#414).
  v_target := public.verse_comet_target();
  if v_target ->> 'kind' = 'line' then
    v_up_line := v_target ->> 'target';
    if exists (
         select 1 from public.patch_stability_patches p where p.patch_line = v_up_line and p.live_at <= now()) then
      v_up_line := null;
    end if;
  end if;

  for r in
    with lines as (
      (select p.patch_line, p.live_at
         from public.patch_stability_patches p
        order by p.live_at desc
        limit 12)
      union
      select s.patch_line, p.live_at
        from (select sp.patch_line from public.verse_star_progress sp where sp.user_id = v_uid
              union
              select pp.patch_line from public.patch_prediction pp where pp.user_id = v_uid) s
        left join public.patch_stability_patches p using (patch_line)
      union
      -- The announced, not yet LIVE line: always listed (it used to be listed only
      -- for a user who had tipped or earned on it). live_at null = still open, so
      -- it never breaks the streak.
      select u.patch_line, p.live_at
        from (select v_up_line as patch_line where v_up_line is not null) u
        left join public.patch_stability_patches p using (patch_line)
    )
    select row_number() over (order by l.live_at asc nulls last, l.patch_line)::int as ord,
           count(*) over ()::int as n,
           -- Lines with a reached LIVE date sort first (asc, nulls last), so the
           -- newest LIVE line has ord = n_live; everything after it is not LIVE yet.
           (count(*) filter (where l.live_at <= now()) over ())::int as n_live,
           l.patch_line,
           l.live_at,
           coalesce((select array_agg(sp.star_key order by sp.earned_at)
                       from public.verse_star_progress sp
                      where sp.user_id = v_uid and sp.patch_line = l.patch_line), '{}') as stars,
           coalesce((select jsonb_object_agg(sp.star_key, sp.earned_at)
                       from public.verse_star_progress sp
                      where sp.user_id = v_uid and sp.patch_line = l.patch_line), '{}'::jsonb) as star_dates,
           coalesce((select l.live_at is not null
                            and abs(pp.predicted_live_date - (l.live_at at time zone 'UTC')::date) <= 1
                       from public.patch_prediction pp
                      where pp.user_id = v_uid and pp.patch_line = l.patch_line), false) as sun
      from lines l
     order by 1
  loop
    if cardinality(r.stars) > 0 or r.sun then
      v_streak := v_streak + 1;
      if v_streak >= v_next_reserve then
        v_reserve := true;
        v_next_reserve := v_streak + 5;
      end if;
    elsif r.live_at is null or r.live_at > now() or r.ord >= r.n_live then
      -- Still open: the newest LIVE patch and every line that is not LIVE yet
      -- (a comet tip on the PTU line must not turn the current LIVE patch into
      -- a missed one) never break the streak.
      null;
    elsif v_reserve then
      v_reserve := false;
      v_reserves_used := v_reserves_used + 1;
    else
      v_streak := 0;
      v_next_reserve := 5;
    end if;
    v_best := greatest(v_best, v_streak);
    v_total := v_total + cardinality(r.stars);
    if cardinality(r.stars) >= 7 then v_full := v_full + 1; end if;
    if r.sun then v_suns := v_suns || to_jsonb(r.patch_line); end if;

    v_guess := public.verse_guess_state(v_uid, r.patch_line);
    v_revealed := (v_guess ->> 'state') in ('correct', 'wrong') or cardinality(r.stars) >= 7;
    select vc.class_name, vc.kind, vc.points into c
      from public.verse_constellations vc where vc.patch_line = r.patch_line;

    -- Newest first in the payload.
    v_patches := jsonb_build_array(jsonb_build_object(
      'patch_line', r.patch_line,
      'live_at', r.live_at,
      'stars', to_jsonb(r.stars),
      'star_dates', r.star_dates,
      'star_count', cardinality(r.stars),
      'sun', r.sun,
      'offered', to_jsonb(public.verse_star_pool(r.patch_line)),
      'constellation', case when c.kind is null then null else jsonb_build_object(
        'class_name', case when v_revealed then coalesce(v_guess ->> 'answer_class', c.class_name) end,
        'name', v_guess -> 'answer_name',
        'kind', c.kind,
        'points', c.points) end,
      'comet', public.verse_comet_state(v_uid, r.patch_line, r.live_at),
      'guess', v_guess,
      'unlocks', jsonb_build_object(
        'log_entry', cardinality(r.stars) > 0 or r.sun,
        'community', cardinality(r.stars) >= 3,
        'wallpaper', cardinality(r.stars) >= 7))) || v_patches;
  end loop;

  -- Upcoming = the announced target, only when it is a NEW line (an x.y.z on the LIVE
  -- line is the version comet, verse_comet_version_state). No LIVE + 1 inference: with
  -- nothing announced upcoming stays null. See verse_comet_target.
  if v_up_line is not null then
    v_upcoming := jsonb_build_object(
      'patch_line', v_up_line,
      'comet', public.verse_comet_state(v_uid, v_up_line, null));
  end if;

  return jsonb_build_object(
    'patches', v_patches,
    'upcoming', v_upcoming,
    'total_stars', v_total,
    'sun_splinters', (select count(*)::int from public.verse_patch_version_tips t where t.user_id = v_uid and t.hit),
    'suns', v_suns,
    'streak', jsonb_build_object(
      'current', v_streak,
      'best', v_best,
      'reserve_available', v_reserve,
      'reserves_used', v_reserves_used),
    'kartograph', jsonb_build_object('unlocked', v_full >= 1, 'rank', v_full,
      'stars', public.verse_lit_star_count(v_uid)),
    'rewards', jsonb_build_object(
      'road', v_best >= 2,
      'nebula', v_best >= 3,
      'live', v_best >= 4,
      'reserve', v_best >= 5,
      'meteor', v_best >= 6,
      'supernova', v_best >= 7,
      'sun_collection', jsonb_array_length(v_suns) > 0)
  );
end;
$$;

revoke execute on function public.verse_explorer_state() from public, anon;
grant execute on function public.verse_explorer_state() to authenticated;

-- ------------------------------------------------------------
-- 3 - fill now (the lines that never had an upload, the announced line)
-- ------------------------------------------------------------
select public.verse_constellation_fill();

notify pgrst, 'reload schema';
