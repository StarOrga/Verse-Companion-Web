-- ============================================================
-- admin_feedback_board_delta: carry review_reply_pending (#494)
--
-- WHY: the beta feedback panel (Feedback am Ort / Kartei) reads the board
-- through this RPC, but the RPC never returned `review_reply_pending`
-- (migration 20260913131500). The client treats an absent field as "not
-- pending" (awaitsReview / awaitsReviewReply in
-- src/app/admin/feedback/feedback.types.ts), so a topic that was merged and
-- still being delivered (deploy running, no ✅/⏳ reply yet) was offered for
-- sign-off ("Passt") in the beta panel, while the classic board - which
-- selects the column directly - correctly showed it as the routine's turn.
--
-- WHAT: the same function as 20261129010000 section 8, plus
-- `review_reply_pending` and `origin` (also selected by the classic board,
-- also missing here) in each topic. No table or data change.
-- scripts/board-delta-columns.test.mjs guards that every column the classic
-- board selects is carried here too.
-- ============================================================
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
        'route', f.route, 'view', f.view, 'device', f.device, 'app_version', f.app_version, 'spot', f.spot,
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
