# Contracts — Feedback am Ort (Wave 1)

Wave 2 reads this file plus [implement.md](implement.md). Everything below exists on branch `claude/project-thread-cvpxqy`. The migration `supabase/migrations/20261129010000_feedback_am_ort.sql` is written but NOT applied to the cloud project; until the orchestrator applies it, queries for the new columns fail against production (mock them in UI work).

## 1. Beta switch (B1, B2)

- `BetaArea` (`src/app/core/analytics/events.ts`) is now `'verse' | 'codex' | 'shell' | 'feedback'`; `BETA_AREAS` in `src/app/core/beta.service.ts` includes `'feedback'`, default `false`.
- Read: `inject(BetaService).state().feedback` (signal) or `isEnabled('feedback')`.
- The beta panel (`beta-panel.component.ts`) lists it as `beta.area.feedback` ("Feedback am Ort" / "Feedback on the spot"); staff (admin + collaborator) only see the panel for app-wide areas, collab accent is the panel's own, `beta.staffOnly` stays `sc-sr-only`.
- **Gate in Wave 2:** a PostHog flag `beta-feedback` could turn the area on for a viewer. The new dock must be shown only when `beta.state().feedback && roles.isCollaborator()` (admin or collaborator). Off = old FAB panel and old admin board, untouched.

## 2. Database (migration `20261129010000_feedback_am_ort.sql`)

### admin_feedback — new columns (all nullable, author-writable on insert unless noted)

| column | type | meaning |
| --- | --- | --- |
| `route` | text <= 2000 | path + query, e.g. `/codex/ships?q=c8` |
| `view` | text <= 120 | in-page view/tab the route does not name |
| `device` | jsonb object | `{browser, viewport:{w,h}, isPhone}` |
| `app_version` | text <= 80 | `0.302.4+7226987` / `0.302.4` / `dev` |
| `spot` | jsonb object | `{selector, label, rect:{x,y,w,h}, viewport:{w,h}}` |
| `review_before_url` | text | Abnahme "Vorher" image ref. Routine/admin written only (insert policy pins NULL for authors), admin side only |
| `review_after_url` | text | Abnahme "Nachher" image ref, same rules |

Insert: send the five context columns together with the topic (use `contextColumns(ctx)` below). The old trailer (`withViewMarker`) is not needed for new topics; the old panel keeps using it.

### feedback_drafts — pins (A7)

New columns `route text`, `spot jsonb` (null on composer drafts). One row per pin, scope `user:pin:<uuid>` (`draftScopes.userPin(id)`, uuid minted by the client). Text in `body`, attachment refs in `images`, `feedback_id` stays null. RLS unchanged: own rows only, cap 100 per account. A pin draft = row with `route is not null`.
The existing `FeedbackDraftService` select (`feedback-draft.service.ts:151`) does NOT yet read `route, spot`: Wave 2 adds them to the select and the upsert payload (types already accept them).

### Routine-drafted author questions (R1)

- Table `feedback_author_question_drafts` (admin + service role only): `id, feedback_id, body (<=2000), options jsonb (0-6 strings), state 'draft'|'sent'|'dismissed', message_id, created_at, decided_at, decided_by`. One open (`state='draft'`) row per topic (unique partial index).
- Routine writes with the service key (insert; to replace its proposal, delete the open draft first). Admin may update `state='dismissed'` or edit `body/options` through RLS.
- RPC `public.publish_feedback_author_question(p_draft_id uuid) returns uuid` (admin only): copies the draft into `feedback_author_messages` as `from_admin = true, is_question = true, routine_drafted = true, answer_options = options` (null if no options), marks the draft `sent`, and the existing trigger parks the topic on `needs_input_author`. Returns the new message id.
- `feedback_author_messages` gets `answer_options jsonb` (1-6 strings, only on questions) and `routine_drafted boolean default false`. The author answers by inserting an ordinary reply (`from_admin=false`, body = the chosen option or free text); authors cannot set either new column.
- **Return path without second release:** the answer to a `routine_drafted` question (or any answer by a collaborator/admin author) leaves `triaged` as it was; the answer to a normal admin question still sets `triaged = false`. Rationale is in the migration comment, section 5.
- `admin_feedback_board_delta` now also returns per topic `route, view, device, app_version, spot, review_before_url, review_after_url`, per author message `answer_options, routine_drafted`, and a top-level `question_drafts` array (open drafts only: `id, feedback_id, body, options, state, created_at`).

### Collaborator release bypass (R2)

The BEFORE INSERT guard sets `triaged = true` for a topic whose author's `profiles.role = 'collaborator'`, `false` for everyone else (viewer). The client cannot influence it. The insert policy accepts `triaged = true` only for a collaborator. Show "needs release" UI from the existing `triaged` flag (`awaitsTriage(row)`); collaborator topics never appear in the triage queue.

### my_feedback (R4, pins)

Old columns unchanged (`id, body, created_at, updated_at, area, decision_note, author_status, can_delete`). New: `route`, `spot`, `user_status` = `'received' | 'in_progress' | 'waiting' | 'live' | 'declined'`:

| user_status | label | source status |
| --- | --- | --- |
| received | Eingegangen | `open` (also when not yet released) |
| in_progress | In Arbeit | claimed, in progress, routine `needs_input`, issue created, shipped but `live_at` null |
| waiting | Wartet auf dich | `needs_input_author` |
| live | Live | `shipped` and `live_at` set |
| declined | Nicht umgesetzt | `declined`/`rejected` (+ `decision_note`) |

Review images, `processing_note`, `ship_ref`, raw status and `triaged` are never projected. Wording for the wait hint ("Wird meist innerhalb eines Tages bearbeitet") is a UI string for Wave 2 (i18n keys are theirs).

## 3. TypeScript contracts

`src/app/feedback/feedback-context.ts` (pure, tested in `feedback-context.spec.ts`):
- types `FeedbackSpot`, `FeedbackRect`, `FeedbackDevice`, `FeedbackContext`, `FeedbackContextColumns`, `FeedbackContextInput`; `FEEDBACK_CONTEXT_LIMITS`.
- `captureFeedbackContext(url, {view?, spot?}, win?)` reads the live browser (viewport, UA, phone breakpoint `PHONE_QUERY`, metas `app-version` + `app-commit`) -> `FeedbackContext`. Pass the router URL (`router.url`), not `location.href`.
- `buildFeedbackContext(input)` the pure core, `contextColumns(ctx)` -> `{route, view, device, app_version, spot}` for the insert, `routeOf`, `browserOf`, `appVersionOf`, `normalizeSpot`.
- Build stamping: `src/index.html` has `<meta name="app-commit" content="">`; `scripts/stamp-index-version.mjs` fills it with the 7-char `VERCEL_GIT_COMMIT_SHA` on Vercel builds (empty/`dev` locally, then `appVersion` is just the version).

`src/app/admin/feedback/feedback.types.ts`: `FeedbackRow` gained optional `route, view, device, app_version, spot, review_before_url, review_after_url`; new `AuthorQuestionDraft`.

`src/app/feedback/user-feedback.types.ts`: `AuthorFeedbackMessage.answer_options?`, `.routine_drafted?`; `AuthorFeedbackRow.route?`, `.spot?`, `.user_status?`; `UserFeedbackStatus`, `USER_FEEDBACK_STATUSES`, `userFeedbackStatus(status, liveAt)` (twin of the SQL CASE), `rowUserStatus(row)` (uses `user_status`, falls back to `author_status`).

`src/app/feedback/feedback-draft.types.ts`: `FeedbackDraft.route?/spot?`, `FeedbackDraftRow.route?/spot?`, `draftScopes.userPin(pinId)`, `isPinScope(scope)`. `feedbackIdFromScope` returns `null` for a pin scope (the uuid is the pin id, never a topic id) - do not bypass it.

## 4. Analytics events (`src/app/core/analytics/events.ts`)

| event | properties |
| --- | --- |
| `feedback:pin_open` | `{ state: FeedbackPinState }` = `'draft' \| 'received' \| 'in_progress' \| 'waiting' \| 'review' \| 'live' \| 'declined'` |
| `feedback:draft_restore` | `{ count: number }` |
| `feedback:overview_open` | `{ scope: 'page' \| 'all' }` |
| `feedback:question_answer` | `{ via: 'option' \| 'text' }` |
| `feedback:review_accept` | none |
| `feedback:review_reopen` | none |
| `feedback:item_submit` | existing props + optional `surface?: 'panel' \| 'dock'` (old panel call sites unchanged; the dock must pass `'dock'`) |

Three verbs joined `EVENT_VERBS` (`restore`, `answer`, `reopen`; documented in `docs/analytics/event-naming.md`). The PostHog tile "Feedback-Fluss" (E1) is not created yet.

## 5. Not in Wave 1 (for the orchestrator / later waves)

- Applying the migration (`npm run db:push`) and verifying RLS against the cloud project.
- Routine side: writing `feedback_author_question_drafts`, capturing `review_before_url/review_after_url`, docs/feedback-routine + routine prompt (R7).
- All UI (dock, bubble, pins, overview, board page, review UI) and the desktop app (C1/C2).
- `FeedbackDraftService` select/upsert of `route, spot`; `UserFeedbackService` select of `route, spot, user_status` and sending `contextColumns(...)`.
