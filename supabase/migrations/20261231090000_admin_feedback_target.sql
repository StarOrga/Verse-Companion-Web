-- ============================================================
-- 20261231090000_admin_feedback_target.sql
-- `admin_feedback.target`: the place a topic is ABOUT, when that is not the
-- place its author stood (#561).
--
-- WHY: `route` / `view` / `spot` record where the author stood when they wrote.
-- A topic about the feedback panel itself, written on /hq/storage, led to the
-- storage page and carried before/after pictures of it (#553). The one reader
-- who knows what a topic is about is the routine, so it may name the place.
--
-- SHAPE: {"route": "/path?query", "view"?: text, "selector"?: text, "panel"?: bool}
--   route     where the link leads; one leading "/", in-app only
--   view      the modes of that page, same notation as admin_feedback.view
--   selector  CSS selector of the element there, instead of the author's spot
--   panel     true = the topic is about the feedback panel itself: the link
--             opens the panel on the topic's card, on `route`
-- NULL = the stored place is the right one.
--
-- WHO WRITES IT: the admin-feedback routine (service role), like `summary`
-- (20260906140000). An author insert is pinned to NULL below. Not in
-- `my_feedback`: an author keeps the place they reported from. No policy change.
--
-- IDEMPOTENT and ADDITIVE. No drops, no backfill.
-- ============================================================

alter table public.admin_feedback
  add column if not exists target jsonb;

-- CASE keeps the key check off a scalar, where `-` raises instead of answering.
alter table public.admin_feedback drop constraint if exists admin_feedback_target_shape;
alter table public.admin_feedback
  add constraint admin_feedback_target_shape check (
    target is null
    or case when jsonb_typeof(target) = 'object' then
      target - array['route', 'view', 'selector', 'panel']::text[] = '{}'::jsonb
      and coalesce(jsonb_typeof(target -> 'route') = 'string', false)
      and length(target ->> 'route') <= 2000
      and target ->> 'route' ~ '^/([^/\\]|$)'
      and target ->> 'route' !~ '[[:cntrl:]\\]'
      and coalesce(jsonb_typeof(target -> 'view'), 'string') = 'string'
      and coalesce(length(target ->> 'view'), 0) <= 200
      and coalesce(jsonb_typeof(target -> 'selector'), 'string') = 'string'
      and coalesce(length(target ->> 'selector'), 0) <= 300
      and coalesce(jsonb_typeof(target -> 'panel'), 'boolean') = 'boolean'
    else false end
  );

comment on column public.admin_feedback.target is
  'The place the topic is about when it is not where the author stood (route/view/spot): '
  '{"route", "view"?, "selector"?, "panel"?}. panel = true: the feedback panel itself. Written by the '
  'admin-feedback routine only; NULL = the stored place is right. Never exposed to authors.';

-- The user-insert guard of 20261129010000 section 6, verbatim, plus `target`.
create or replace function public.admin_feedback_normalize_user_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Only normalise requests that came through the API (PostgREST sets the JWT
  -- claims GUC). A migration or backfill running as postgres keeps full control.
  via_api boolean := nullif(current_setting('request.jwt.claims', true), '') is not null;
  recent  integer;
begin
  if new.source <> 'user' then
    return new;
  end if;
  new.triaged := coalesce((
    select p.role = 'collaborator' from public.profiles p where p.id = new.author_id
  ), false);
  -- Fields only the routine or an admin may set. An author insert through the
  -- API gets them pinned neutral (a forged summary would show up as the
  -- routine's own assessment on the admin's Freigabe row, a forged target would
  -- choose where the card's link leads; reviewed_at / live_at / external_ref /
  -- origin / review_reply_pending steer the routine's queues and the
  -- machine-item rules). Service-role and migration inserts keep control.
  if via_api and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'authenticated' then
    new.summary := null;
    new.target := null;
    new.reviewed_at := null;
    new.live_at := null;
    new.external_ref := null;
    new.origin := 'human';
    new.review_reply_pending := false;
  end if;
  -- How much thinking a topic gets is the admin board's call, never the
  -- submitter's (feedback 423e5130).
  new.complex := false;
  if via_api then
    new.seq := nextval('public.admin_feedback_seq_seq');
    new.created_at := now();
    new.updated_at := now();
    select count(*) into recent
      from public.admin_feedback f
     where f.source = 'user'
       and f.author_id = new.author_id
       and f.created_at > now() - interval '1 hour';
    if recent >= 10 then
      raise exception 'feedback rate limit reached: at most 10 topics per hour'
        using errcode = '54000';
    end if;
  elsif new.seq is null then
    new.seq := nextval('public.admin_feedback_seq_seq');
  end if;
  return new;
end;
$$;

comment on function public.admin_feedback_normalize_user_insert() is
  'BEFORE INSERT guard for user-submitted feedback: author API inserts get summary/target/reviewed_at/live_at/external_ref/origin/review_reply_pending pinned neutral; triaged = true only for a collaborator author (release bypass), false for everyone else; complex = false, assigns the topic number (seq) server-side, pins the timestamps of API inserts to now() and rate-limits an author to 10 topics per hour. Admin/routine inserts pass through.';

-- The board read of 20261219140000, plus `target`. SECURITY INVOKER: admins only, through the RLS of the table.
create or replace function public.admin_feedback_board_delta(p_since timestamptz default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'now', now(),
    'full', p_since is null,
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'seq', f.seq, 'author_id', f.author_id, 'origin', f.origin, 'body', f.body, 'status', f.status,
        'ship_ref', f.ship_ref, 'processing_note', f.processing_note,
        'created_at', f.created_at, 'updated_at', f.updated_at, 'shipped_at', f.shipped_at, 'live_at', f.live_at,
        'processed_at', f.processed_at, 'reviewed_at', f.reviewed_at, 'review_reply_pending', f.review_reply_pending,
        'source', f.source,
        'triaged', f.triaged, 'decision_note', f.decision_note, 'area', f.area,
        'summary', f.summary, 'complex', f.complex,
        'route', f.route, 'view', f.view, 'device', f.device, 'app_version', f.app_version, 'spot', f.spot, 'target', f.target,
        'review_before_url', f.review_before_url, 'review_after_url', f.review_after_url,
        'author', case when p.id is null then null else
          jsonb_build_object('display_name', p.display_name, 'username', p.username, 'role', p.role) end
      ) order by f.created_at)
      from public.admin_feedback f
      left join public.profiles p on p.id = f.author_id
      where p_since is null or f.updated_at > p_since or f.created_at > p_since
    ), '[]'::jsonb),
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'feedback_id', m.feedback_id, 'author_id', m.author_id,
        'is_system', m.is_system, 'body', m.body, 'created_at', m.created_at,
        'author', case when p.id is null then null else
          jsonb_build_object('display_name', p.display_name, 'username', p.username, 'role', p.role) end
      ) order by m.created_at)
      from public.admin_feedback_messages m
      left join public.profiles p on p.id = m.author_id
      where p_since is null or m.created_at > p_since
    ), '[]'::jsonb),
    'author_messages', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', a.id, 'feedback_id', a.feedback_id, 'author_id', a.author_id,
        'from_admin', a.from_admin, 'is_question', a.is_question,
        'answer_options', a.answer_options,
        'routine_drafted', exists (
          select 1 from public.feedback_author_question_drafts d
           where d.message_id = a.id and d.state = 'sent'),
        'body', a.body, 'created_at', a.created_at
      ) order by a.created_at)
      from public.feedback_author_messages a
      where p_since is null or a.created_at > p_since
    ), '[]'::jsonb),
    'question_drafts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', q.id, 'feedback_id', q.feedback_id, 'body', q.body, 'options', q.options,
        'state', q.state, 'created_at', q.created_at
      ) order by q.created_at)
      from public.feedback_author_question_drafts q
      where q.state = 'draft'
    ), '[]'::jsonb),
    'topic_ids', coalesce((select jsonb_agg(f.id) from public.admin_feedback f), '[]'::jsonb),
    'message_count', (select count(*) from public.admin_feedback_messages),
    'author_message_count', (select count(*) from public.feedback_author_messages)
  );
$$;

revoke all on function public.admin_feedback_board_delta(timestamptz) from public, anon;
grant execute on function public.admin_feedback_board_delta(timestamptz) to authenticated;
