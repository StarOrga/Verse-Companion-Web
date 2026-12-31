-- "Feedback am Ort" (20261129010000_feedback_am_ort.sql): the redteam findings, pinned.
--   R3/R4  a forged author insert is stored neutral
--   R2     collaborator topics enter released, a viewer's do not
--   R7     publish_feedback_author_question: admin only, never on a closed topic
--   R8     the drafts table and the routine_drafted column are invisible to authors
--   R1/R2  an answer equal to an offered option keeps the release and returns the topic
--          to `open` with a human marker row; free text re-arms the gate
--   R10    a second answer to the same question is refused
--   #561   target: known shape only, carried by the board read, never set by an author
--          my_feedback never carries review urls, triage state, summary, target or raw status
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- Accounts (profiles come from the on_auth_user_created trigger) -------------
insert into auth.users (id, email) values
  ('00000000-0000-4000-a000-00000000f101', 'am-ort-viewer@example.test'),
  ('00000000-0000-4000-a000-00000000f102', 'am-ort-collab@example.test'),
  ('00000000-0000-4000-a000-00000000f103', 'am-ort-admin@example.test');
update public.profiles set role = 'viewer',       is_approved = true where id = '00000000-0000-4000-a000-00000000f101';
update public.profiles set role = 'collaborator', is_approved = true where id = '00000000-0000-4000-a000-00000000f102';
update public.profiles set role = 'admin',        is_approved = true where id = '00000000-0000-4000-a000-00000000f103';

-- R3 / R4 / R2: author inserts through the API -----------------------------------
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000f101","role":"authenticated"}', true);

select lives_ok($$
  insert into public.admin_feedback (id, author_id, body, source, status, triaged, summary, reviewed_at, live_at,
                                     external_ref, origin, review_reply_pending, target)
  values ('00000000-0000-4000-a000-0000000a0001', '00000000-0000-4000-a000-00000000f101', 'forged', 'user', 'open',
          true, 'Routine says: ship it', now(), now(), 'ext-1', 'posthog', true, '{"route":"/settings"}')
$$, 'a viewer can file a topic with forged routine-owned fields');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000f102","role":"authenticated"}', true);
select lives_ok($$
  insert into public.admin_feedback (id, author_id, body, source, status, triaged)
  values ('00000000-0000-4000-a000-0000000a0002', '00000000-0000-4000-a000-00000000f102', 'collab topic', 'user', 'open', true)
$$, 'a collaborator can file a topic that asks for triaged = true');

reset role;

select is((select (summary is null and reviewed_at is null and live_at is null and external_ref is null
                   and origin = 'human' and review_reply_pending = false and target is null)
             from public.admin_feedback where id = '00000000-0000-4000-a000-0000000a0001'),
  true, 'forged summary / reviewed_at / live_at / external_ref / origin / review_reply_pending / target are stored neutral');
select is((select triaged from public.admin_feedback where id = '00000000-0000-4000-a000-0000000a0001'),
  false, 'a viewer cannot release their own topic');
select is((select triaged from public.admin_feedback where id = '00000000-0000-4000-a000-0000000a0002'),
  true, 'a collaborator topic enters released');

-- R7: the publish RPC -------------------------------------------------------------
-- Topic B1: open, answer by option. B2: free-text answer. B3: closed.
insert into public.admin_feedback (id, author_id, body, source, status, triaged) values
  ('00000000-0000-4000-a000-0000000b0001', '00000000-0000-4000-a000-00000000f101', 'b1', 'user', 'needs_input', true),
  ('00000000-0000-4000-a000-0000000b0002', '00000000-0000-4000-a000-00000000f101', 'b2', 'user', 'needs_input', true),
  ('00000000-0000-4000-a000-0000000b0003', '00000000-0000-4000-a000-00000000f101', 'b3', 'user', 'shipped', true);
-- The insert guard forces triaged=false on author rows; release them as the admin would (R14).
update public.admin_feedback set triaged = true
 where id in ('00000000-0000-4000-a000-0000000b0001', '00000000-0000-4000-a000-0000000b0002');
insert into public.feedback_author_question_drafts (id, feedback_id, body, options) values
  ('00000000-0000-4000-a000-0000000c0001', '00000000-0000-4000-a000-0000000b0001', 'Which one?', '["C8 Pisces","C8X Pisces"]'),
  ('00000000-0000-4000-a000-0000000c0002', '00000000-0000-4000-a000-0000000b0002', 'Which one?', '["C8 Pisces","C8X Pisces"]'),
  ('00000000-0000-4000-a000-0000000c0003', '00000000-0000-4000-a000-0000000b0003', 'Which one?', '["A"]');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000f101","role":"authenticated"}', true);

select throws_ok($$ select public.publish_feedback_author_question('00000000-0000-4000-a000-0000000c0001') $$,
  '42501', null, 'a viewer cannot publish a question draft');
select is((select count(*)::int from public.feedback_author_question_drafts), 0,
  'the drafts table is invisible to a non-admin');

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000f103","role":"authenticated"}', true);
select throws_ok($$ select public.publish_feedback_author_question('00000000-0000-4000-a000-0000000c0003') $$,
  '22023', null, 'publishing on a closed topic is refused');
select isnt_empty($$ select public.publish_feedback_author_question('00000000-0000-4000-a000-0000000c0001') $$,
  'an admin publishes the first draft');
select isnt_empty($$ select public.publish_feedback_author_question('00000000-0000-4000-a000-0000000c0002') $$,
  'an admin publishes the second draft');
select is((select count(*)::int from public.feedback_author_question_drafts where state = 'draft'), 1,
  'the refused draft on the closed topic stays a draft');

-- R8: the author cannot read routine_drafted or the drafts -----------------------------
select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-4000-a000-00000000f101","role":"authenticated"}', true);
select throws_ok($$ select routine_drafted from public.feedback_author_messages $$,
  '42501', null, 'the routine_drafted column is not readable for an author');
select lives_ok($$ select id, feedback_id, author_id, from_admin, is_question, body, created_at, answer_options
                     from public.feedback_author_messages $$,
  'every column the panel needs stays readable');
select is((select count(*)::int from public.feedback_author_messages where feedback_id = '00000000-0000-4000-a000-0000000b0001'),
  1, 'the author sees the published question');

-- R1 / R2 / R10: answers ----------------------------------------------------------------
select lives_ok($$
  insert into public.feedback_author_messages (feedback_id, author_id, body)
  values ('00000000-0000-4000-a000-0000000b0001', '00000000-0000-4000-a000-00000000f101', 'C8X Pisces')
$$, 'the author answers with an offered option');
select lives_ok($$
  insert into public.feedback_author_messages (feedback_id, author_id, body)
  values ('00000000-0000-4000-a000-0000000b0002', '00000000-0000-4000-a000-00000000f101', 'something else entirely')
$$, 'the author answers with free text');
select throws_ok($$
  insert into public.feedback_author_messages (feedback_id, author_id, body)
  values ('00000000-0000-4000-a000-0000000b0001', '00000000-0000-4000-a000-00000000f101', 'C8 Pisces')
$$, '42501', null, 'a second answer to the same question is refused');

reset role;

select is((select (status = 'open' and triaged and status_before_author_question is null)
             from public.admin_feedback where id = '00000000-0000-4000-a000-0000000b0001'),
  true, 'option-exact answer: topic back on open, release kept');
select is((select count(*)::int from public.admin_feedback_messages
            where feedback_id = '00000000-0000-4000-a000-0000000b0001' and not is_system
              and body like 'Antwort des Nutzers: C8X Pisces%'),
  1, 'option-exact answer leaves a human marker row for the routine queues');
select is((select (status = 'open' and not triaged)
             from public.admin_feedback where id = '00000000-0000-4000-a000-0000000b0002'),
  true, 'free-text answer: back on open but NOT released');

-- Image read gate (R9): an author's own message cannot vouch for an object ------------------
select is(pg_get_functiondef('public.can_read_feedback_image(text)'::regprocedure) like '%m.from_admin%',
  true, 'can_read_feedback_image only trusts admin messages');

-- my_feedback projection --------------------------------------------------------------------
select is((select count(*)::int from information_schema.columns
            where table_schema = 'public' and table_name = 'my_feedback'
              and column_name in ('review_before_url', 'review_after_url', 'triaged', 'summary', 'status',
                                  'processing_note', 'ship_ref', 'target')),
  0, 'my_feedback exposes no review urls, triage state, summary, target or raw status');

-- target (#561): the routine names the place a topic is about; only an in-app place of the known shape ------
select lives_ok($$ update public.admin_feedback set target = '{"route":"/","panel":true}'
                    where id = '00000000-0000-4000-a000-0000000a0001' $$, 'a panel target is stored');
select lives_ok($$ update public.admin_feedback
                      set target = '{"route":"/codex?kind=ship","view":"holo","selector":"#sc-main sc-codex-list"}'
                    where id = '00000000-0000-4000-a000-0000000a0002' $$, 'a page target with view and selector is stored');
select is((select t -> 'target' from jsonb_array_elements(public.admin_feedback_board_delta() -> 'topics') t
            where t ->> 'id' = '00000000-0000-4000-a000-0000000a0001'),
  '{"route":"/","panel":true}'::jsonb, 'the board read carries the target');
select throws_ok($$ update public.admin_feedback set target = '{"route":"//evil.example"}'
                     where id = '00000000-0000-4000-a000-0000000a0001' $$, '23514', null, 'a protocol-relative route is refused');
select throws_ok($$ update public.admin_feedback set target = '{"panel":true}'
                     where id = '00000000-0000-4000-a000-0000000a0001' $$, '23514', null, 'a target without a route is refused');
select throws_ok($$ update public.admin_feedback set target = '{"route":"/","selektor":"#x"}'
                     where id = '00000000-0000-4000-a000-0000000a0001' $$, '23514', null, 'an unknown key is refused');

select * from finish();
rollback;
