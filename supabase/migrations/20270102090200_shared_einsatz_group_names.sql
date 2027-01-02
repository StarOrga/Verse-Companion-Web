-- `list_einsaetze_shared_with_me()` also names the groups of the reader an operation reaches him through
-- (`group_names`), wish 1 of the desktop app's crew view (docs/contracts/crew-view.md). Only groups the reader is a
-- member of himself are named, so nobody learns of a group he is not in. Everything else is the function of
-- 20261107120000 unchanged. A new column needs drop and create; readers that do not know it ignore it.
drop function if exists public.list_einsaetze_shared_with_me();

create function public.list_einsaetze_shared_with_me()
returns table (
  einsatz_id     uuid,
  title          text,
  activity       text,
  status         text,
  planned_at     timestamptz,
  start_location text,
  updated_at     timestamptz,
  owner_id       uuid,
  owner_name     text,
  owner_handle   citext,
  shared_at      timestamptz,
  steps          jsonb,
  crew           jsonb,
  group_names    text[]
)
language sql security definer set search_path = public stable as $$
  with me as (
    select auth.uid() as id where public.is_approved()
  ), reach as (
    select x.einsatz_id, min(x.created_at) as shared_at
    from (
      select s.einsatz_id, s.created_at
      from public.friend_shares s
      cross join me
      where s.kind = 'einsatz'
        and (s.shared_with = me.id
             or s.group_id in (select m.group_id from public.friend_group_members m where m.member_id = me.id))
        and public.are_friends(me.id, s.owner_id)
        and public.social_peer_ok(s.owner_id)
      union all
      select g.einsatz_id, g.created_at
      from public.sc_group_einsatz_shares g
      cross join me
      where g.owner_id <> me.id
        and public.einsatz_group_access(g.einsatz_id, me.id)
        and public.sc_group_member(g.group_id, me.id)
    ) x
    group by x.einsatz_id
  )
  select e.id, e.title, e.activity, e.status, e.planned_at, e.start_location, e.updated_at,
         e.user_id, p.display_name, p.username, r.shared_at,
         coalesce((
           select jsonb_agg(jsonb_build_object(
             'ord', st.ord, 'kind', st.kind, 'label', st.label, 'location', st.location,
             'system', st.system, 'class_name', st.class_name, 'qty', st.qty,
             'mission_ref', st.mission_ref, 'state', st.state
           ) order by st.ord)
           from public.hq_einsatz_steps st where st.einsatz_id = e.id
         ), '[]'::jsonb),
         public.einsatz_crew_json(e.id, e.user_id, auth.uid()),
         coalesce((
           select array_agg(gr.name order by gr.name)
           from public.sc_group_einsatz_shares gs
           join public.sc_groups gr on gr.id = gs.group_id
           where gs.einsatz_id = e.id and public.sc_group_member(gs.group_id, auth.uid())
         ), '{}'::text[])
  from reach r
  join public.hq_einsaetze e on e.id = r.einsatz_id
  join public.profiles p on p.id = e.user_id
  where e.deleted_at is null and e.status <> 'archived'
  order by e.planned_at nulls last, r.shared_at desc
$$;

revoke all on function public.list_einsaetze_shared_with_me() from public, anon;
grant execute on function public.list_einsaetze_shared_with_me() to authenticated;

notify pgrst, 'reload schema';
