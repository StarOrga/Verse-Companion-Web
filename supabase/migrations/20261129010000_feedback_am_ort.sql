-- ============================================================
-- 20261129010000_feedback_am_ort.sql
-- "Feedback am Ort" (beta area `feedback`): feedback is filed AT the element it
-- is about, pinned there, and the whole path back (question -> answer ->
-- acceptance) stays visible on the page.
--
-- Everything here is ADDITIVE and backwards compatible: the old panel and the
-- old admin board keep reading and writing exactly what they read and wrote
-- before (new columns are nullable / defaulted, `my_feedback` keeps every
-- column it had and only appends). The RLS model is unchanged in spirit:
--   * an author still has INSERT-only on admin_feedback and reads only through
--     the `public.my_feedback` projection;
--   * the admin <-> routine thread (admin_feedback_messages) stays admin-only;
--   * processing_note / ship_ref / raw status never reach `my_feedback`.
--
-- 1) admin_feedback context columns   (A6)  route, view, device, app_version, spot
-- 2) admin_feedback review images     (R3)  review_before_url, review_after_url
-- 3) feedback_drafts as pins          (A7)  route, spot on the existing per-account table
-- 4) routine-drafted author questions (R1)  feedback_author_question_drafts +
--                                           publish function + answer_options /
--                                           routine_drafted on feedback_author_messages
-- 5) answer goes back WITHOUT a second triage release (R1, deliberate change)
-- 6) collaborator release bypass      (R2)  triaged = true on insert for collaborators
-- 7) my_feedback: route, spot, user_status (R4)
-- 8) admin board delta carries the new columns
-- 9) redteam fixes: author-insert pins, answer routing, topic locks, image read gate
-- ============================================================

-- ------------------------------------------------------------
-- 1) Context columns (A6)
--
-- Own fields instead of the old "view marker" trailer in the body text. All
-- author-supplied, all bounded: a hostile client can fill them with junk but
-- not with megabytes.
-- ------------------------------------------------------------
alter table public.admin_feedback
  add column if not exists route       text,
  add column if not exists view        text,
  add column if not exists device      jsonb,
  add column if not exists app_version text,
  add column if not exists spot        jsonb;

alter table public.admin_feedback drop constraint if exists admin_feedback_context_check;
alter table public.admin_feedback add constraint admin_feedback_context_check check (
  (route is null or length(route) <= 2000)
  and (view is null or length(view) <= 120)
  and (app_version is null or length(app_version) <= 80)
  and (device is null or (jsonb_typeof(device) = 'object' and octet_length(device::text) <= 2048))
  and (spot is null or (jsonb_typeof(spot) = 'object' and octet_length(spot::text) <= 4096))
);

comment on column public.admin_feedback.route is
  'Where the author was when filing: path + query (e.g. /codex/ships?q=c8), as seen by the router.';
comment on column public.admin_feedback.view is
  'The in-page view/tab the route alone does not name (e.g. a loadout tab). Free text, client-owned.';
comment on column public.admin_feedback.device is
  'Client-reported {browser, viewport:{w,h}, isPhone}. Informational only, never trusted.';
comment on column public.admin_feedback.app_version is
  'Web build the author ran, "<version>+<commit>" when the commit is known (e.g. 0.302.4+7226987).';
comment on column public.admin_feedback.spot is
  'The element the topic is pinned to: {selector, label, rect:{x,y,w,h}, viewport:{w,h}}. '
  'NULL = a topic without a spot (old panel, desktop app without a DOM).';

-- ------------------------------------------------------------
-- 2) Review images (R3) - written by the routine / an admin only.
--
-- "Vorher" is captured when the routine claims the topic, "Nachher" after the
-- deploy is live. The insert policy below pins both to NULL for authors.
-- ------------------------------------------------------------
alter table public.admin_feedback
  add column if not exists review_before_url text,
  add column if not exists review_after_url  text;

alter table public.admin_feedback drop constraint if exists admin_feedback_review_urls_check;
alter table public.admin_feedback add constraint admin_feedback_review_urls_check check (
  (review_before_url is null or length(review_before_url) <= 2000)
  and (review_after_url is null or length(review_after_url) <= 2000)
);

comment on column public.admin_feedback.review_before_url is
  'Abnahme: screenshot of the spot BEFORE the change (storage ref). Routine/admin written; never exposed to authors.';
comment on column public.admin_feedback.review_after_url is
  'Abnahme: screenshot of the spot AFTER the deploy went live. Routine/admin written; never exposed to authors.';

-- Same policy as 20260726170000 + the two review columns pinned to NULL, and
-- `triaged` may be true for a collaborator: the BEFORE INSERT guard in 6)
-- decides the value, and WITH CHECK runs on the row AFTER that trigger, so the
-- old hard `triaged = false` would have rejected the bypass.
drop policy if exists admin_feedback_insert_author on public.admin_feedback;
create policy admin_feedback_insert_author on public.admin_feedback
  for insert to authenticated
  with check (
    not public.is_admin()
    and author_id = auth.uid()
    and source = 'user'
    and status = 'open'
    and (triaged = false or public.current_user_role() = 'collaborator')
    and ship_ref is null
    and processing_note is null
    and decision_note is null
    and status_before_author_question is null
    and shipped_at is null
    and processed_at is null
    and review_before_url is null
    and review_after_url is null
  );

-- ------------------------------------------------------------
-- 3) Drafts as pins (A7)
--
-- feedback_drafts is already per account (PK user_id + scope, own rows only),
-- so "several drafts at several spots, on every device of the account" needs
-- no new table: one row per pin, scope `user:pin:<uuid>` (client-minted uuid).
-- The two columns carry where the pin sits; text and attachment references
-- stay in body / images. The existing guard (100 drafts per account) and RLS
-- (own rows only, no admin read) apply unchanged.
-- ------------------------------------------------------------
alter table public.feedback_drafts
  add column if not exists route text,
  add column if not exists spot  jsonb;

alter table public.feedback_drafts drop constraint if exists feedback_drafts_pin_check;
alter table public.feedback_drafts add constraint feedback_drafts_pin_check check (
  (route is null or length(route) <= 2000)
  and (spot is null or (jsonb_typeof(spot) = 'object' and octet_length(spot::text) <= 4096))
);

create index if not exists feedback_drafts_pin_idx
  on public.feedback_drafts (user_id, updated_at desc)
  where route is not null;

comment on column public.feedback_drafts.route is
  'Pin drafts only (scope user:pin:<uuid>): the route (path + query) the draft pin hangs on. NULL on every composer draft.';
comment on column public.feedback_drafts.spot is
  'Pin drafts only: {selector, label, rect, viewport} of the element the draft is pinned to.';

-- ------------------------------------------------------------
-- 4) Routine-drafted author questions (R1)
--
-- The routine PROPOSES a question to the author (with answer buttons); an
-- admin reads it and sends it with one click. Nothing reaches the author
-- before that click, so the "admin approves" rule (r1-ask) is structural:
--   * the drafts live in their own table, admin + service role only (the
--     routine writes with the service key, which bypasses RLS);
--   * publishing is ONE function that copies the draft into the author-visible
--     channel and marks the draft sent, atomically.
-- ------------------------------------------------------------
alter table public.feedback_author_messages
  add column if not exists answer_options jsonb,
  add column if not exists routine_drafted boolean not null default false;

alter table public.feedback_author_messages drop constraint if exists feedback_author_messages_options_check;
alter table public.feedback_author_messages add constraint feedback_author_messages_options_check check (
  (answer_options is null or (
    is_question
    and jsonb_typeof(answer_options) = 'array'
    and jsonb_array_length(answer_options) between 1 and 6
    and octet_length(answer_options::text) <= 1024))
  and (not routine_drafted or is_question)
);

comment on column public.feedback_author_messages.answer_options is
  'Answer buttons offered with a question: JSON array of 1-6 short strings. The author answers by posting the chosen string (or free text) as an ordinary reply. NULL = free text only.';
comment on column public.feedback_author_messages.routine_drafted is
  'The question was drafted by the routine and published by an admin (publish_feedback_author_question). The author''s answer then goes back to the routine WITHOUT a second triage release - see feedback_author_channel_sync_status.';

-- The author's insert policy: same as 20260726170000, plus the two new
-- columns pinned so an author cannot forge a routine-drafted marker.
drop policy if exists feedback_author_messages_insert_author on public.feedback_author_messages;
create policy feedback_author_messages_insert_author on public.feedback_author_messages
  for insert to authenticated
  with check (
    not public.is_admin()
    and from_admin = false
    and is_question = false
    and author_id = auth.uid()
    and answer_options is null
    and routine_drafted = false
    and public.feedback_awaits_author(feedback_id)
  );

create table if not exists public.feedback_author_question_drafts (
  id           uuid primary key default gen_random_uuid(),
  feedback_id  uuid not null references public.admin_feedback (id) on delete cascade,
  body         text not null check (length(btrim(body)) between 1 and 2000),
  options      jsonb not null default '[]'::jsonb,
  -- draft = waiting for an admin; sent = published; dismissed = admin said no.
  state        text not null default 'draft' check (state in ('draft', 'sent', 'dismissed')),
  message_id   uuid references public.feedback_author_messages (id) on delete set null,
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid references public.profiles (id) on delete set null,
  constraint feedback_author_question_drafts_options_check check (
    jsonb_typeof(options) = 'array'
    and jsonb_array_length(options) <= 6
    and octet_length(options::text) <= 1024
  )
);

-- One open proposal per topic: the routine replaces its own draft (delete +
-- insert, or UPSERT on this index), so the admin never sees two competing questions.
create unique index if not exists feedback_author_question_drafts_open_idx
  on public.feedback_author_question_drafts (feedback_id)
  where state = 'draft';

comment on table public.feedback_author_question_drafts is
  'Questions the routine proposes to a topic''s author, with answer options. ADMIN + SERVICE ROLE ONLY (no author policy exists on purpose): nothing here is author-visible until an admin calls publish_feedback_author_question().';

alter table public.feedback_author_question_drafts enable row level security;

drop policy if exists feedback_author_question_drafts_admin on public.feedback_author_question_drafts;
create policy feedback_author_question_drafts_admin on public.feedback_author_question_drafts
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.feedback_author_question_drafts from public, anon, authenticated;
grant select, insert, update, delete on public.feedback_author_question_drafts to authenticated;
grant all on public.feedback_author_question_drafts to service_role;

-- "An Nutzer senden": one click. SECURITY DEFINER only to do both writes
-- atomically; the admin check is inside, and only a still-open draft on a USER
-- topic can be sent (an admin-authored topic has no author to ask).
create or replace function public.publish_feedback_author_question(p_draft_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  d       public.feedback_author_question_drafts%rowtype;
  mid     uuid;
  tstatus text;
begin
  if not public.is_admin() then
    raise exception 'admin only' using errcode = '42501';
  end if;

  select * into d
    from public.feedback_author_question_drafts
   where id = p_draft_id and state = 'draft'
   for update;
  if not found then
    raise exception 'question draft not found or already decided' using errcode = 'P0002';
  end if;

  -- Lock the topic row: a concurrent decline/ship cannot slip between this
  -- check and the question insert, and a terminal topic is never parked on
  -- needs_input_author (the trigger skips terminal ones, so the author would
  -- see an open question on a closed topic).
  select f.status into tstatus
    from public.admin_feedback f
   where f.id = d.feedback_id and f.source = 'user'
   for update;
  if not found then
    raise exception 'topic has no author to ask' using errcode = '22023';
  end if;
  if tstatus in ('shipped', 'issue_created', 'rejected', 'declined') then
    raise exception 'topic is already closed (%)', tstatus using errcode = '22023';
  end if;
  -- Only a topic the routine parked may carry its drafted question: a topic it
  -- already resumed (in_progress, open) would be claimed twice once the answer
  -- moves it back to open.
  if tstatus <> 'needs_input' then
    raise exception 'topic is not parked for a question (%)', tstatus using errcode = '22023';
  end if;

  insert into public.feedback_author_messages
    (feedback_id, author_id, from_admin, is_question, body, answer_options, routine_drafted)
  values
    (d.feedback_id, auth.uid(), true, true, d.body,
     case when jsonb_array_length(d.options) = 0 then null else d.options end, true)
  returning id into mid;

  update public.feedback_author_question_drafts
     set state = 'sent', message_id = mid, decided_at = now(), decided_by = auth.uid()
   where id = d.id;

  return mid;
end;
$$;

comment on function public.publish_feedback_author_question(uuid) is
  'Admin one-click "An Nutzer senden": copies a routine-drafted question (+ options) into feedback_author_messages as an admin question with routine_drafted = true, parks the topic on needs_input_author via the existing trigger and marks the draft sent. Returns the new message id.';

revoke all on function public.publish_feedback_author_question(uuid) from public, anon;
grant execute on function public.publish_feedback_author_question(uuid) to authenticated;

-- ------------------------------------------------------------
-- 5) The author's answer returns to the routine without a second release (R1)
--
-- DELIBERATE CHANGE of 20260726170000's rule "an answer sets triaged = false".
-- That rule exists because an answer is fresh outside text arriving at an
-- agent that implements on its own. For a question the routine itself proposed
-- and an admin explicitly sent, the admin has already seen the exact question
-- and the offered options, so a button press needs no second release. But ONLY
-- the button press: the release is kept when the answer text EQUALS one of the
-- offered answer_options of that question. Free text (or an image link) is new
-- outside text and re-arms the gate like any other answer.
--   * "routine-drafted" is derived from feedback_author_question_drafts
--     (message_id = the question, state = 'sent'), never from a flag an author
--     could read or forge;
--   * the answer to such a question puts the topic back on `open` (NOT onto the
--     memorised status: the routine parked it as needs_input, and a needs_input
--     topic is only picked up when the latest admin_feedback_messages row is
--     human) and writes a human marker row into admin_feedback_messages, so
--     the routine's existing queues (a)/(b) find the answer without having to
--     read the author channel first;
--   * answer to any other (admin-written) question -> memo restored,
--     triaged = false, as before;
--   * author is staff (collaborator) -> triaged left as it was (they bypass the
--     release gate altogether, see 6).
-- ------------------------------------------------------------
create or replace function public.feedback_author_channel_sync_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  q            record;
  was_drafted  boolean;
  exact_option boolean;
  keep_release boolean;
  touched      integer;
begin
  if new.from_admin and new.is_question then
    update public.admin_feedback
       set status_before_author_question =
             case
               -- Don't overwrite the memo on a follow-up question.
               when status = 'needs_input_author' then status_before_author_question
               else status
             end,
           status = 'needs_input_author'
     where id = new.feedback_id
       and source = 'user'
       and status not in ('shipped', 'issue_created', 'rejected', 'declined');
  elsif not new.from_admin then
    select m.id, m.answer_options into q
      from public.feedback_author_messages m
     where m.feedback_id = new.feedback_id
       and m.from_admin and m.is_question
       and m.id <> new.id
     order by m.created_at desc
     limit 1;

    was_drafted := q.id is not null and exists (
      select 1 from public.feedback_author_question_drafts d
       where d.message_id = q.id and d.state = 'sent');

    exact_option := was_drafted
      and q.answer_options is not null
      and jsonb_typeof(q.answer_options) = 'array'
      and exists (
        select 1 from jsonb_array_elements_text(q.answer_options) o(v) where o.v = new.body);

    keep_release := exact_option or exists (
      select 1 from public.admin_feedback f
        join public.profiles p on p.id = f.author_id
       where f.id = new.feedback_id and p.role in ('collaborator', 'admin'));

    update public.admin_feedback
       set status = case when was_drafted then 'open' else coalesce(status_before_author_question, 'open') end,
           status_before_author_question = null,
           triaged = case when keep_release then triaged else false end
     where id = new.feedback_id
       and status = 'needs_input_author';
    get diagnostics touched = row_count;

    if touched > 0 and was_drafted then
      insert into public.admin_feedback_messages (feedback_id, author_id, is_system, body)
      values (new.feedback_id, new.author_id, false,
              'Antwort des Nutzers: ' || left(new.body, 1500)
              || case when exact_option then ''
                      else E'\n(Freitext - braucht die Freigabe, bevor die Routine es aufgreift)' end);
    end if;
  end if;
  return null;
end;
$$;

comment on function public.feedback_author_channel_sync_status() is
  'Keeps admin_feedback.status in sync with the author channel: an admin question '
  'parks a USER topic as needs_input_author (author-visible, out of the routine''s '
  'open queue) after memorising its previous status. The author''s answer restores '
  'that status and resets triaged = false (admin re-reads outside text) EXCEPT '
  '(a) a collaborator/admin author, or (b) an answer that exactly equals an offered '
  'option of a routine-drafted, admin-sent question (feedback_author_question_drafts '
  'state sent): then triaged is kept, the topic goes to open and a human marker row '
  'lands in admin_feedback_messages so the routine''s queues pick the answer up. '
  'Security definer because the answering author has no UPDATE right on admin_feedback.';

-- R10: parallel answers. Without a lock, N concurrent author inserts all pass
-- the policy (feedback_awaits_author reads a snapshot taken before the first
-- one committed) and each fires the sync trigger. Lock the topic row first and
-- re-check, so exactly one answer per open question gets in.
create or replace function public.feedback_author_messages_lock_topic()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  tstatus text;
begin
  if new.from_admin
     or nullif(current_setting('request.jwt.claims', true), '') is null then
    return new;
  end if;
  select f.status into tstatus
    from public.admin_feedback f
   where f.id = new.feedback_id and f.source = 'user' and f.author_id = new.author_id
   for update;
  if tstatus is distinct from 'needs_input_author' then
    raise exception 'no open question to answer' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.feedback_author_messages_lock_topic() from public, anon, authenticated;

drop trigger if exists feedback_author_messages_lock_topic on public.feedback_author_messages;
create trigger feedback_author_messages_lock_topic
  before insert on public.feedback_author_messages
  for each row execute function public.feedback_author_messages_lock_topic();

-- R8: an author must not be able to tell a routine proposal from an admin's own
-- question. `routine_drafted` stays on the table (the trigger/RLS use it) but is
-- unreadable for authenticated sessions (column grant); the board delta derives
-- the fact from feedback_author_question_drafts instead.
revoke select on public.feedback_author_messages from authenticated;
grant select (id, feedback_id, author_id, from_admin, is_question, body, created_at, answer_options)
  on public.feedback_author_messages to authenticated;

-- ------------------------------------------------------------
-- 6) Collaborator release bypass (R2)
--
-- The user-insert guard of 20260907220000, verbatim, except that a topic whose
-- author is a collaborator enters with triaged = true. Plain users (viewer)
-- stay triaged = false and still need the admin's release. Decided
-- server-side from profiles.role - the client cannot ask for it (the policy
-- in 2) only lets `triaged = true` through for a collaborator, and this
-- trigger is the only thing that sets it).
-- ------------------------------------------------------------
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
  -- routine's own assessment on the admin's Freigabe row; reviewed_at / live_at
  -- / external_ref / origin / review_reply_pending steer the routine's queues
  -- and the machine-item rules). Service-role and migration inserts keep control.
  if via_api and coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'authenticated' then
    new.summary := null;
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
  'BEFORE INSERT guard for user-submitted feedback: author API inserts get summary/reviewed_at/live_at/external_ref/origin/review_reply_pending pinned neutral; triaged = true only for a collaborator author (release bypass), false for everyone else; complex = false, assigns the topic number (seq) server-side, pins the timestamps of API inserts to now() and rate-limits an author to 10 topics per hour. Admin/routine inserts pass through.';

drop trigger if exists admin_feedback_normalize_user_insert on public.admin_feedback;
create trigger admin_feedback_normalize_user_insert
  before insert on public.admin_feedback
  for each row execute function public.admin_feedback_normalize_user_insert();

-- ------------------------------------------------------------
-- 7) Author-facing projection (R4, pins)
--
-- Every existing column keeps its name, type and meaning (author_status is the
-- old four-value status the current panel renders). Appended:
--   route, spot - the author's OWN statement about where the topic hangs
--                 (needed to draw their pins)
--   user_status - the five-step path of the new panel:
--       received    Eingegangen      status open (also: not yet released)
--       in_progress In Arbeit        claimed / being worked / issue created / merged but not online
--       waiting     Wartet auf dich  an admin question is open
--       live        Live             shipped AND online (live_at set)
--       declined    Nicht umgesetzt  declined / rejected (+ decision_note)
-- Still no processing_note, ship_ref, raw status, review images or triage state.
-- ------------------------------------------------------------
drop view if exists public.my_feedback;
create view public.my_feedback
with (security_invoker = false, security_barrier = true) as
select
  f.id,
  f.body,
  f.created_at,
  f.updated_at,
  f.area,
  case when f.status in ('declined', 'rejected') then f.decision_note end as decision_note,
  case
    when f.status in ('declined', 'rejected') then 'declined'
    when f.status = 'shipped' and f.live_at is not null then 'done'
    when f.status = 'needs_input_author'      then 'question'
    else 'in_progress'
  end as author_status,
  public.feedback_withdrawable(f.id) as can_delete,
  f.route,
  f.spot,
  case
    when f.status in ('declined', 'rejected') then 'declined'
    when f.status = 'shipped' and f.live_at is not null then 'live'
    when f.status = 'needs_input_author'      then 'waiting'
    when f.status = 'open'                    then 'received'
    else 'in_progress'
  end as user_status
from public.admin_feedback f
where f.source = 'user'
  and f.author_id = auth.uid();

comment on view public.my_feedback is
  'Author-facing projection of public.admin_feedback: a user sees only their own '
  'submitted topics, and of those only body/timestamps, their own area/route/spot, the '
  'coarse author_status (old panel), user_status (new panel: received/in_progress/waiting/live/declined), '
  'the admin decision note and whether they may still withdraw it. '
  'Deliberately security_invoker = false - running as the view owner is what makes '
  'the column projection enforceable; the row filter (author_id = auth.uid()) is '
  'baked into the view body and cannot be bypassed. Raw status, processing_note, '
  'ship_ref, processed_at and review images never leave the admin side. '
  'READ-ONLY BY GRANT: the view is auto-updatable and runs with owner rights, so '
  'INSERT/UPDATE/DELETE must stay revoked from anon AND authenticated.';

revoke all on public.my_feedback from public, anon, authenticated;
grant select on public.my_feedback to authenticated;

-- ------------------------------------------------------------
-- 8) Admin board delta: the new columns and the author-question drafts
-- ------------------------------------------------------------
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
        'id', f.id, 'seq', f.seq, 'author_id', f.author_id, 'body', f.body, 'status', f.status,
        'ship_ref', f.ship_ref, 'processing_note', f.processing_note,
        'created_at', f.created_at, 'updated_at', f.updated_at, 'shipped_at', f.shipped_at, 'live_at', f.live_at,
        'processed_at', f.processed_at, 'reviewed_at', f.reviewed_at, 'source', f.source,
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

-- ------------------------------------------------------------
-- 9) Image read gate (R9)
--
-- 20260928211217 let the author of a user topic read any object whose name
-- appears in ANY author-channel message body - including their own answer, so
-- an author could quote a guessed routine/ review path and read it. Only an
-- ADMIN message can vouch for an object now. (Review images additionally carry
-- a random suffix, see scripts/routine-review-capture.mjs.)
-- ------------------------------------------------------------
create or replace function public.can_read_feedback_image(p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (storage.foldername(p_name))[1] = auth.uid()::text
      or public.is_admin()
      or exists (
           select 1
           from public.feedback_author_messages m
           join public.admin_feedback f on f.id = m.feedback_id
           where f.source = 'user'
             and f.author_id = auth.uid()
             and m.from_admin
             and strpos(m.body, p_name) > 0
         );
$$;

revoke all on function public.can_read_feedback_image(text) from public, anon, authenticated;
grant execute on function public.can_read_feedback_image(text) to authenticated;
