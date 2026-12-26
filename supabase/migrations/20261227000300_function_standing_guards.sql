-- Hardening of existing functions and policies, found in an audit on 2026-12-26.
-- Additive: no table, column or row is dropped or changed. Every function keeps
-- its signature; only the conditions named below are new.

-- ------------------------------------------------------------
-- 1. Sharing a saved ship config by link failed for everyone: the unqualified
-- source_config_id was read as the column of hangar_ship_configs, never true.
-- ------------------------------------------------------------
drop policy if exists hangar_share_links_source_owned_insert on public.hangar_share_links;
create policy hangar_share_links_source_owned_insert on public.hangar_share_links
  as restrictive for insert to authenticated
  with check (source_config_id is null or exists (
    select 1 from public.hangar_ship_configs c
     where c.id = hangar_share_links.source_config_id and c.user_id = (select auth.uid())));

-- ------------------------------------------------------------
-- 2. A follower gets no later edits of an owner who blocked them (or whom they
-- blocked). The copy they already have stays, as with a suspended owner.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hangar_follow_snapshot(p_config_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := public.social_actor();
  v_follower public.hangar_ship_configs%rowtype;
  v_owner public.hangar_ship_configs%rowtype;
  v_owner_name text;
  v_owner_handle citext;
begin
  select * into v_follower from public.hangar_ship_configs
    where id = p_config_id and user_id = v_uid;
  if v_follower.id is null then
    raise exception 'config not found' using errcode = 'P0002';
  end if;
  if not v_follower.follows_owner or v_follower.source_config_id is null then
    return null; -- forked already, or never a follower — caller keeps its own loadout
  end if;

  select * into v_owner from public.hangar_ship_configs where id = v_follower.source_config_id;
  if v_owner.id is null then
    return null; -- owner deleted their config — caller stays on the last-known copy
  end if;
  if not public.social_peer_ok(v_owner.user_id) or public.is_blocked_between(v_uid, v_owner.user_id)
     or v_owner.deleted_at is not null then
    return null; -- owner suspended, blocked or config deleted: caller stays on the last-known copy
  end if;

  perform set_config('hangar.internal_write', 'on', true);
  update public.hangar_ship_configs
    set loadout = v_owner.loadout, name = v_owner.name, role = v_owner.role
    where id = v_follower.id and follows_owner = true;
  perform set_config('hangar.internal_write', 'off', true);

  select p.display_name, p.username into v_owner_name, v_owner_handle
    from public.profiles p where p.id = v_follower.owner_user_id;

  return jsonb_build_object(
    'loadout', v_owner.loadout,
    'name', v_owner.name,
    'role', v_owner.role,
    'ownerName', coalesce(v_owner_name, v_owner_handle::text),
    'ownerUserId', v_follower.owner_user_id,
    'ownerUpdatedAt', v_owner.updated_at,
    'channel', v_follower.shared_channel,
    'patchVersion', v_follower.shared_patch_version
  );
end
$function$;

-- ------------------------------------------------------------
-- 3. Any member could ask who is friends with, or blocks, whom, and read the
-- diff of bundles they may not see. Only definer functions need these.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hq_inventory_reservation_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_qty numeric;
  v_sum numeric;
  v_stack numeric;
begin
  if tg_op = 'UPDATE' then
    -- Identity of the reservation and its owner never move; amount, note, friend, quality, expiry do.
    new.user_id := old.user_id;
    new.id := old.id;
    new.created_at := old.created_at;
    new.location := old.location;
    new.name := old.name;
    -- Another friend or another amount is news for the friend again.
    -- Only the friend (via hq_reservations_mark_seen) may set the seen stamp; any other write keeps the old one.
    if new.friend_id is distinct from old.friend_id or new.amount <> old.amount then
      new.friend_seen_at := null;
    elsif auth.uid() is distinct from old.friend_id then
      new.friend_seen_at := old.friend_seen_at;
    end if;
  else
    new.friend_seen_at := null;
  end if;

  -- Only the owner picks a friend, and only a current friend (an RPC/service-role write has no auth.uid()).
  if new.friend_id is not null and auth.uid() is not null
     and (tg_op = 'INSERT' or new.friend_id is distinct from old.friend_id)
     -- Read directly: the trigger runs with the caller's rights and members may not call are_friends().
     and not exists (select 1 from public.friendships f
                      where f.user_low = least(new.user_id, new.friend_id)
                        and f.user_high = greatest(new.user_id, new.friend_id)) then
    raise exception 'friend_id is not a friend' using errcode = 'check_violation';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('hq_inventory_reservations:' || new.user_id::text, 0));

  if tg_op = 'INSERT' then
    if (select count(*) from public.hq_inventory_reservations where user_id = new.user_id) >= 500 then
      raise exception 'hq_inventory_reservations: at most 500 per user' using errcode = 'check_violation';
    end if;
    if (select count(*) from public.hq_inventory_reservations
         where user_id = new.user_id and location = new.location and name = new.name) >= 50 then
      raise exception 'hq_inventory_reservations: at most 50 per item' using errcode = 'check_violation';
    end if;
  end if;

  select qty into v_qty from public.hq_inventory_items
   where user_id = new.user_id and location = new.location and name = new.name;
  select coalesce(sum(amount), 0) into v_sum from public.hq_inventory_reservations
   where user_id = new.user_id and location = new.location and name = new.name
     and (expires_at is null or expires_at > now()) and id <> new.id;
  if v_qty is null or v_sum + new.amount > v_qty + 1e-9 then
    raise exception 'reservation exceeds the item quantity' using errcode = 'check_violation';
  end if;

  -- A reservation of one quality must fit that quality's stack (together with the other reservations of that quality).
  if new.quality is not null then
    select qty into v_stack from public.hq_inventory_stacks
     where user_id = new.user_id and location = new.location and name = new.name and quality = new.quality;
    select coalesce(sum(amount), 0) into v_sum from public.hq_inventory_reservations
     where user_id = new.user_id and location = new.location and name = new.name and quality = new.quality
       and (expires_at is null or expires_at > now()) and id <> new.id;
    if v_stack is null or v_sum + new.amount > v_stack + 1e-9 then
      raise exception 'reservation exceeds the quality stack' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$function$;
revoke execute on function public.are_friends(uuid, uuid), public.is_blocked_between(uuid, uuid),
  public.diff_bundle(uuid, uuid) from public, anon, authenticated;

-- ------------------------------------------------------------
-- 4. A suspended account kept reading what friends share.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hq_reservations_for_me()
 RETURNS TABLE(id uuid, owner_id uuid, owner_name text, location text, item_name text, quality smallint, amount numeric, note text, expires_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, seen boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r.id, r.user_id, coalesce(nullif(p.display_name, ''), p.username), r.location, r.name,
         r.quality, r.amount, r.note, r.expires_at, r.created_at, r.updated_at,
         r.friend_seen_at is not null
    from public.hq_inventory_reservations r
    left join public.profiles p on p.id = r.user_id
   where r.friend_id = (select auth.uid())
     and (r.expires_at is null or r.expires_at > now())
     and public.are_friends(r.user_id, r.friend_id)
     -- Standing of both sides: definer rights skip the policies that check it.
     and public.is_approved() and public.social_peer_ok(r.user_id)
   order by r.updated_at desc
   limit 200;
$function$;

CREATE OR REPLACE FUNCTION public.hq_reservations_mark_seen(p_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
  update public.hq_inventory_reservations r
     set friend_seen_at = now()
   where r.friend_id = (select auth.uid()) and r.id = any (p_ids) and r.friend_seen_at is null
     and public.are_friends(r.user_id, r.friend_id) and public.is_approved();
  get diagnostics n = row_count;
  return n;
end;
$function$;

CREATE OR REPLACE FUNCTION public.list_my_friend_edges()
 RETURNS TABLE(kind text, request_id uuid, user_id uuid, display_name text, username citext, since timestamp with time zone, expires_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- The WHERE on the CTE is the caller gate. This function is SECURITY
  -- DEFINER, so it bypasses RLS by construction, and being `language sql` it
  -- cannot raise the way social_actor() does — so a suspended account would
  -- otherwise keep reading its whole friend graph (names and handles
  -- included) straight off PostgREST with the JWT it still holds. An empty
  -- `me` makes every branch below join against nothing.
  with me as (select auth.uid() as id where public.is_approved())
  select 'friend'::text, null::uuid, p.id, p.display_name, p.username, f.created_at, null::timestamptz
  from public.friendships f
  join me on me.id in (f.user_low, f.user_high)
  join public.profiles p
    on p.id = case when f.user_low = me.id then f.user_high else f.user_low end
  union all
  select 'incoming'::text, r.id, p.id, p.display_name, p.username, r.created_at,
         r.created_at + public.friend_request_ttl()
  from public.friend_requests r
  join me on me.id = r.addressee_id
  join public.profiles p on p.id = r.requester_id
  where r.status = 'pending'
    and r.created_at > now() - public.friend_request_ttl()
  union all
  select 'outgoing'::text, r.id, p.id, p.display_name, p.username, r.created_at,
         r.created_at + public.friend_request_ttl()
  from public.friend_requests r
  join me on me.id = r.requester_id
  join public.profiles p on p.id = r.addressee_id
  where r.status = 'pending'
    and r.created_at > now() - public.friend_request_ttl()
  union all
  select 'blocked'::text, null::uuid, p.id, p.display_name, p.username, b.created_at, null::timestamptz
  from public.user_blocks b
  join me on me.id = b.blocker_id
  join public.profiles p on p.id = b.blocked_id
  order by 1, 6 desc
$function$;

CREATE OR REPLACE FUNCTION public.list_loadouts_shared_with_me()
 RETURNS TABLE(share_id uuid, loadout_id uuid, name text, role text, items jsonb, owner_id uuid, owner_name text, owner_handle citext, shared_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select
    s.id, l.id, l.name, l.role, l.items,
    s.owner_id, p.display_name, p.username, s.created_at, l.updated_at
  from public.loadout_shares s
  join public.hangar_role_loadouts l on l.id = s.loadout_id
  join public.profiles p on p.id = s.owner_id
  where s.shared_with = auth.uid()
    and s.revoked_at is null
    -- Both ends are checked. The owner's suspension takes their loadout off
    -- every surface at once; the CALLER's is checked here because this is the
    -- one read path in the feature that does not go through social_actor()
    -- (it is `language sql`, so it cannot raise) — without it a suspended
    -- account could still pull friends' loadouts straight off PostgREST.
    -- is_approved() covers a suspended and a de-approved caller.
    and public.is_approved()
    and l.deleted_at is null
    and public.are_friends(auth.uid(), s.owner_id)
    and not public.is_suspended(s.owner_id)
    and p.is_approved
  order by s.created_at desc
$function$;

CREATE OR REPLACE FUNCTION public.get_shared_loadout(share_token text)
 RETURNS TABLE(loadout_id uuid, name text, role text, items jsonb, owner_name text, owner_handle citext, shared_at timestamp with time zone, updated_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select l.id, l.name, l.role, l.items, p.display_name, p.username, s.created_at, l.updated_at
  from public.loadout_shares s
  join public.hangar_role_loadouts l on l.id = s.loadout_id
  join public.profiles p on p.id = s.owner_id
  where s.token is not null
    and s.token = share_token
    and s.revoked_at is null
    and l.deleted_at is null
    and not public.is_suspended(s.owner_id)
    -- Also the approval flag, not just the suspension: an account an admin
    -- de-invited (is_approved = false) can no longer read its own loadout
    -- through RLS, so it must not keep serving that loadout to the whole
    -- internet through a link it minted while it still could. NULL fails the
    -- predicate, which is the fail-closed direction.
    and p.is_approved
  limit 1
$function$;

-- ------------------------------------------------------------
-- 5. Removing a group member also changes the invite code.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.remove_group_member(p_group uuid, p_member uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  caller uuid := public.social_actor();
  v_mine text;
  v_theirs text;
  v_ids uuid[];
begin
  if not public.sc_group_lock(p_group) then
    raise exception 'group_not_found' using errcode = 'P0002';
  end if;
  v_mine := public.sc_group_role(p_group, caller);
  v_theirs := public.sc_group_role(p_group, p_member);
  if v_mine is null or v_theirs is null then
    raise exception 'group_not_found' using errcode = 'P0002';
  end if;
  if p_member = caller then
    raise exception 'invalid_target' using errcode = '22023';
  end if;
  if not (v_mine = 'owner' or (v_mine = 'admin' and v_theirs = 'member')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_ids := array(select s.einsatz_id from public.sc_group_einsatz_shares s where s.group_id = p_group);
  -- The caller is an owner (an admin cannot remove an owner) and stays, so an
  -- owner remains; the after-delete trigger is a no-op here.
  delete from public.sc_group_members where group_id = p_group and user_id = p_member;
  delete from public.sc_group_einsatz_shares where group_id = p_group and owner_id = p_member;
  -- The removed member knows the old invite code; without a new one the removal
  -- lasts only until they join again.
  update public.sc_groups set invite_code = public.sc_group_new_code() where id = p_group;
  perform public.sc_group_prune_answers(v_ids);
end;
$function$;

-- ------------------------------------------------------------
-- 6. A collaborator records a bundle only under their own name.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ingest_bundle_atomic(p_uploader uuid, p_channel p4k_channel, p_patch_version text, p_build_number text, p_schema_version integer, p_quality_score numeric, p_entity_counts jsonb, p_manifest jsonb, p_tool_version text)
 RETURNS TABLE(bundle_id uuid, prev_bundle_id uuid, superseded_id uuid, diff_summary jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_lock_key bigint;
  v_new_id uuid;
  v_prev_id uuid;
  v_diff jsonb;
  v_existing_id uuid;
  v_existing_tv text;
  v_superseded_id uuid;
begin
  if coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') <> 'service_role'
     and (not public.is_collaborator() or p_uploader is distinct from auth.uid()) then
    raise exception 'forbidden: collaborator role required';
  end if;

  v_lock_key := hashtextextended(p_channel::text || '|' || p_patch_version, 0);
  perform pg_advisory_xact_lock(v_lock_key);

  select id, tool_version into v_existing_id, v_existing_tv
  from public.p4k_bundles
  where channel = p_channel
    and patch_version = p_patch_version
    and build_number = p_build_number
    and disabled = false
  limit 1;

  if v_existing_id is not null then
    if public.tool_version_newer(p_tool_version, v_existing_tv) then
      update public.p4k_bundles
      set disabled = true,
          disabled_reason = 'superseded by tool ' || coalesce(nullif(p_tool_version, ''), '?'),
          disabled_by = p_uploader,
          disabled_at = now(),
          superseded_at = now()
      where id = v_existing_id;
      v_superseded_id := v_existing_id;
    else
      raise exception 'duplicate: a bundle with an equal or newer uploader version already exists'
        using errcode = '23505';
    end if;
  end if;

  select id into v_prev_id
  from public.p4k_bundles
  where channel = p_channel
    and patch_version = p_patch_version
    and build_number <> p_build_number
    and disabled = false
  order by created_at desc
  limit 1;

  insert into public.p4k_bundles (
    uploaded_by, channel, patch_version, build_number, schema_version,
    quality_score, entity_counts, manifest, tool_version
  ) values (
    p_uploader, p_channel, p_patch_version, p_build_number, p_schema_version,
    p_quality_score, p_entity_counts, p_manifest, p_tool_version
  )
  returning id into v_new_id;

  if v_prev_id is not null then
    v_diff := public.diff_bundle(v_prev_id, v_new_id);
    update public.p4k_bundles set diff_summary = v_diff where id = v_new_id;
  end if;

  delete from public.p4k_bundles
  where id in (
    select id from public.p4k_bundles
    where channel = p_channel
      and patch_version = p_patch_version
      and build_number = p_build_number
    order by created_at desc, id
    offset 3
  );

  delete from public.p4k_bundles
  where id in (
    select id from public.p4k_bundles
    order by disabled asc, created_at desc, id
    offset 20
  );

  return query select v_new_id, v_prev_id, v_superseded_id, v_diff;
end
$function$;

-- ------------------------------------------------------------
-- 7. A full search counter makes room instead of stopping for good.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_log_open(p_kind text, p_class text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k text := left(btrim(coalesce(p_kind, '')), 40);
  c text := left(btrim(coalesce(p_class, '')), 200);
begin
  if k = '' or c = '' then return; end if;
  if not exists (select 1 from public.search_opens where entity_kind = k and class_name = c)
     and (select count(*) from public.search_opens) >= 20000 then
    -- Full: make room instead of stopping, or a flood of junk ends the counter for good.
    delete from public.search_opens where ctid = (
      select o.ctid from public.search_opens o order by o.hits, o.last_at limit 1);
  end if;
  insert into public.search_opens as o (entity_kind, class_name) values (k, c)
  on conflict (entity_kind, class_name) do update set hits = o.hits + 1, last_at = now();
end;
$function$;

-- ------------------------------------------------------------
-- 8. A direct UPDATE of profiles.username follows the rule of set_username().
-- A trigger, not a CHECK: an existing odd name must not block other edits.
-- ------------------------------------------------------------
create or replace function public.profiles_username_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.username is not null and new.username::text !~* '^[a-z0-9_]{3,20}$' then
    raise exception 'username_invalid' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function public.profiles_username_guard() from public, anon, authenticated;
drop trigger if exists profiles_username_guard on public.profiles;
create trigger profiles_username_guard before update of username on public.profiles
  for each row when (new.username is distinct from old.username)
  execute function public.profiles_username_guard();
