# Appendix: the admin panel (UI reference)

> Read when: the admin asks about the board itself — the stream, the Fortschritt
> dashboard, topic numbers, search.
> **The routine never reads this file to do its work**; nothing here changes what
> it reads or writes. Core contract: [`../feedback-routine.md`](../feedback-routine.md).

## The admin side: the stream (concept 2026-09-04, direction E)

The routine's counterpart is the admins-only panel (`sc-feedback-fab` →
`sc-admin-feedback`, embedded in a FAB overlay reachable from every page, and
the same component on the full board page `/admin/feedback`). Since concept
2026-09-04 the three views (Übersicht / Abarbeiten / Fortschritt) are gone:
Übersicht and Abarbeiten were two views of one pile, and the panel now IS that
pile — **one scroll in three bands, ordered by whose turn it is**. Nothing the
routine reads or writes changed; this section only describes what the admin
sees.

| Band | What is in it | Order |
|------|---------------|-------|
| **Du bist dran** | every open Rückfrage (`needs_input` with the routine's message last), every pending sign-off (`shipped` / `issue_created` with `reviewed_at is null`), every user topic still held back (`triaged = false`) | longest wait first (`waitingSince`) |
| **Läuft** | the routine's pile — untouched `open`, answered Rückfragen, `in_progress`, post-ship continuations — and questions parked at a user (`needs_input_author`) | newest activity first |
| **Geliefert** | every outcome — shipped, handed to an issue, declined, legacy rejected — **by day, the last day on top**, signed off or not | newest day first, newest topic first inside a day |

The derivations live in `feedback.types.ts` and are the single source for the
bands, the filter sheet, the card glyph and the opened topic: `turnOf` (admin ·
routine · user · nobody), `adminAsk` (question · review · release — what the
admin is asked for), `flightPosition` (the place on the four-station path
Eingang → In Arbeit → Geliefert → Abgenommen, with a branch endcap for issue /
declined / rejected, a `loop` flag for a post-ship continuation and a `queued`
flag that tells the routine's queue from a topic it holds right now), and
`deliveredByDay`. Every one of the eleven states the old status pills spelled
out is still distinguishable through that quartet — as a place on a line plus
a few words instead of a pile of pills (`feedback.types.spec.ts` asserts it).

**The first card of "Du bist dran" opens with its action inline** — the
routine's question (labelled `AI`, no avatar) with an answer box, the sign-off
with ✓ Abnehmen (reopening happens by replying inside the topic), or the release
button on a user topic. Acting on it moves the topic out of the band and the next card rises.
Every other card, and the lead card too, **opens the topic as a full-panel
sheet**: the poster's first message, the newest message, and between them one
"…" that unfolds one more message per tap (from the newest backwards); the
review gate, the release button and — on a user topic — the author channel
follow; the composer is glued to the bottom edge (a tall field, the half-size
chips with the "+" and "capture this page" tiles of the attachment row
(admin feedback 312a4acc, `PageScreenshotService`), one red
send button, and no frame of its own — the sticky bar's top border is the
separation). Its placeholder names the topic the reply lands in ("Antwort zu
#211 — …"). Sent messages longer than three lines fold behind "Mehr
anzeigen". The rare acts — Issue erstellen / Zurücknehmen, Nicht umsetzen &
löschen (with the canned reasons), Löschen, Im App ansehen and the link to the
PR / issue — sit behind the one ⋯ in the sheet's head.

The sheet carries **no chrome above the first post** (admin feedback 187574ed):
the poster/kind/timestamp row and the flight-path/baton/chips row it used to
open with repeated what the stream card the admin just tapped already said, and
together they pushed the topic's first sentence below the fold. Both are gone —
what is left is first post, last post, input field. The one thing on them that
was not repeated elsewhere in the sheet, the ship/issue link, moved into the ⋯
menu rather than disappearing with them.

**Controls at rest are two**: the search field (unchanged fuzzy search, see
"Searching the board") and one Filter button that opens a full-height sheet —
*Wer?* (Alle / Meine Themen / Andere Admins / Nutzer-Feedback / one author),
*Wo steht es?* (every presentation bucket, with counts), *Bereich* (the area
tags). Each question is answered by a **wrapping row of chips**, not a column
of full-width rows: stacked rows spent the whole horizontal axis on one option
and pushed the later ones out of the sheet's scroll port — at ~490 px the
fourth *Wer?* option was cut in half (feedback 04013a4c). Chips are ≥ 48 px
tall, wrap instead of scrolling sideways, carry their count inline, and the
picked one is a filled accent pill with a ✓ so the state reads without colour
(it replaced the left accent bar). An author chip is dashed — the same
single-choice set, one tier down. A search flattens the bands into one relevance-ordered list. The
Fortschritt dashboard lives behind the 📊 glyph next to
the filter button — the glyph now carries the word *Fortschritt* beside it
(hidden below 420 px like the filter label) and a tooltip that says what the
page is rather than repeating the button's own label (feedback a33ba528). The new-topic composer is the bar pinned under the stream.

**A row sits on the panel, and the panel never scrolls sideways.** Stream rows
draw an outline and nothing else: no fill, no `--sc-card` glow. The glow blurs
16 px and the rows are 8 px apart, so the halos merged into one continuous
light haze that read as a shared background box wrapped around each band's
group of issues (feedback 96259f21). The list itself is `overflow-y: auto` /
`overflow-x: hidden` — `overflow-y` alone leaves x at `visible`, which computes
to `auto`, and then a few stray pixels put a horizontal scrollbar under the
whole overview. The band head's chevron was exactly that: an inline glyph
rotated 90° turns its line height into its width, so every expanded band
overhung its row by ~3 px. It is a fixed 16 × 16 box now.

**Roles and red.** Avatars are initials coloured by `profiles.role` — admin in
the elevated-access red (`--sc-accent-hot`), collaborator light blue, viewer /
unknown grey-blue; the topics select `author:profiles(display_name, username,
role)` (admins may read every profile, policy `profiles_admin_read_all`, so no
projection was needed). That colour is the whole answer to "order or user
feedback?" — the stream row used to spell it out as *Auftrag* / *Nutzer-
Feedback* next to it, which said the same thing twice and cost the meta line a
third of its width, so the words are gone (feedback 96259f21). A routine
message carries the plain text label *AI* and no circle. Red is used exactly twice: the admin avatar and
the one primary call to action of a card or sheet (send / ✓ Abnehmen / Für die
Routine freigeben). `--sc-danger` stays reserved for errors and destructive
acts.

**"Neu seit deinem letzten Blick".** The Geliefert band's head counts every
outcome that finished after the previous visit
(`sc.adminFeedback.lastSeenDelivered`, written behind the preferences consent
at each open, registered in `PREFERENCE_KEYS`), and each such row wears a
`neu` chip. Delivered rows carry `▸ Ansehen` — a real `<a [routerLink]>` to the
section root of the topic's area (`areaRoute`, the inverse of `areaForUrl`;
nothing on an untagged topic) — and the PR / issue link. A shipped topic that
still waits for its sign-off is in the feed on its ship day (with the ✓ in the
row) *and* in "Du bist dran". The ship-cheer banner is gone; the confetti
burst stays.

**What the retired run offered and the stream does not.** Überspringen with
the lap, the local "Erledigt" tick-off (`sc.adminFeedback.handled`), the swipe
gestures, the progress rail and the scope / kind lenses went with
`feedback-workflow.component.ts` — the band is the queue, its order is the
walk, and acting on a card is what advances it. The toolbar's expand/collapse-
all and the motivating stats line went with the chip rows. The localStorage
keys `sc.adminFeedback.view`, `.handled`, `.workflowScope`, `.workflowKind`
are no longer read.

### What the Fortschritt view shows (feedback ef15ea67, reworked a33ba528)

The dashboard is **read-only and always-on by design — no filters, pickers or
toggles**: the admin asked for a view that is informative the second it opens.
Everything is hand-rolled SVG/CSS on the existing tokens (no charting
dependency).

**The 2026-09-05 rework (feedback a33ba528)** re-cut the page around a single
question — *what does a returning admin learn that they did not know last
week?* The previous layout led with a "Diesen Monat / All-time" pair (a donut,
four bars and two pace figures per column). The all-time column could not move:
its shipped share shifts by a fraction of a percent per week and its Erledigt
bar only ever grows. The monthly column reset to nothing every 1st. And the
lifecycle map underneath was contract documentation, not a measurement. So the
page now reads:

1. **Diese Woche** (`weeklyPulse`) — **Erledigt**, **Neu eingegangen** and the
   **Median bis Ship**, each since Monday 00:00 and each with the same figure
   for the previous *complete* week beside it. Deltas live only here, because
   this is the only block whose numbers move weekly. Under it, one sentence
   states the thing the three numbers are actually asked about: whether the
   pile grew or shrank this week.
   - The comparison is the previous **calendar** week, not a rolling 7 days —
     "seit Montag" is the frame the board is read in, and a rolling window
     redefines itself every day.
   - The intake delta is deliberately tone-neutral (more feedback is a busier
     week, not a worse one); only Erledigt and the median are coloured.
2. **Jetzt auf dem Board** (`lifecycleSnapshot`) — the live queue, no window
   and no projection: **Wartet auf dich** (Rückfragen an den Admin + the
   sign-off gate + review holds whose PR waits on a human merge), **In Arbeit**
   (routine + Rückfragen an Nutzer), **Unangefasst**, and the age of the oldest
   still-open topic. A queue is worth knowing *now*, so it is a state, not a
   trend.
3. **Durchsatz** (`weeklySeries`) — 12 calendar weeks, and now **two** series:
   the faint full-width column is what came IN that week (`created_at`), the
   solid inner column is what SHIPPED (`shipped_at`). A ship count alone cannot
   answer "are we keeping up" — five ships in a twelve-topic week is a losing
   week. A continuation counts once, in the week of its latest ship
   (`shipped_at` is bumped at each re-ship). Under the chart sit the two slow
   quality figures over a **30-day** window: the **median time-to-ship** and
   the **Rückfrage rate** (share of topics raised in the window the routine had
   to ask about). They are windowed at 30 days, not 7, because on a weekly
   sample they swing between 0 % and 50 % on a single topic.
4. **Lebenszyklus** — this document's "Contract" diagram rendered live, now
   inside a `<details>` that is **collapsed by default**. It is reference
   material: correct, occasionally useful, and identical from week to week. The
   spine is the happy path (ToDo → In Arbeit → Geshipped); every branch is
   labelled with what triggers it: the routine's Rückfrage and the admin's
   answer back into ToDo, the reaper reopening a stale claim
   (`in_progress → open`), the review hold (`in_progress` **with** a `ship_ref`,
   waiting on a human merge), the post-ship continuation loop back into In
   Arbeit, and the terminal `issue_created` / legacy `rejected` stages. Each
   node carries its current occupancy plus the operational annotations —
   oldest active topic in days, how many ToDo items are answered Rückfragen /
   continuations / reaper-reopened, and how many `in_progress` rows are review
   holds rather than active work (the holds that this doc's "Surfacing open
   review-holds" section warns can rot unnoticed).

**Dropped in the rework**, because none of them could tell one week from the
next: the all-time window entirely (donut, four bars, pace pair), the monthly
window's donut and bars, and the `dashboard.thisMonth / allTime / shippedShare /
donutLabel / note / todo / done / issues / openHint` keys that went with them.

**Honesty rule.** A figure is printed only when the board's own stamps support
it. A week without ships renders the median as an em dash, never as a `0`; the
median's delta is direction-only (`▲`/`▼`/`±`) because a percentage change over
a handful of ships pretends to a precision the data has not got, and the sample
size is printed next to it. Durations are measured **only** on rows carrying a
real `shipped_at` — the `updated_at` fallback that `computeStats` uses for
*attribution* would invent durations for legacy rows that never got a stamp.

There is **no transition history** in the schema, so the map annotates occupancy,
never pass-through counts — `lifecycleSnapshot` derives everything from the rows
and threads the board already holds. The map is a plain `<ol>`/`<ul>`, so it
reads as text for assistive tech (dots, spine and meters are `aria-hidden`), and
it is a vertical spine rather than a horizontal flow chart precisely so it never
scrolls sideways in the docked panel. The chart itself carries a text
`aria-label` naming both series, their peak and the running week.

### Referring to a topic by number (feedback 21587480)

Every topic carries a **stable sequential number**, shown as a quiet `#42` ahead
of the title on every stream card and in the opened topic's head. It exists so a
topic can be *named* in a conversation — "das aus #42" — instead of being quoted
or identified by its uuid.

It is a DB column, `admin_feedback.seq`, fed by the sequence
`admin_feedback_seq_seq` (migration
`20260726230000_admin_feedback_seq.sql`), **not** a position in the rendered
list. That distinction is the whole feature: the stream is filtered by
who/where/area, re-ordered by relevance while searching, split into three bands
and topics get deleted, so a list index would mean something different in every
view and would silently move under a topic somebody already referred to. The
number is assigned once, at insert, and never changes.

- **The backfill numbered the existing board by `created_at` ascending**, so #1
  is the oldest topic and the numbering reads like the board's own history.
- **Gaps are normal and are not a bug.** Sequences are non-transactional: a
  rolled-back insert, an insert an RLS policy rejected, or a deleted topic burns
  its number. Closing a gap would mean renumbering topics — exactly what the
  column exists to prevent.
- **Admin-only.** The number is not projected into `public.my_feedback`, so the
  author of a user-submitted topic never sees it. The benefit is internal, and
  that view is security-critical (see "User-submitted feedback"). Exposing it
  later would be an additive change there — keeping its `author_id = auth.uid()
  and source = 'user'` filter and its `revoke all … / grant select` pair intact.
- **A non-admin cannot pick their own number.** `seq` is defaulted, and defaults
  are applied *before* the insert policy's `WITH CHECK` runs, so the policy could
  not pin it. The existing BEFORE-INSERT guard
  `admin_feedback_normalize_user_insert()` — which already forces `triaged` and
  pins the timestamps of API inserts — assigns `seq` server-side for
  `source = 'user'` rows instead.
- **The routine may use it**: `#N` is an unambiguous, human-readable handle for a
  topic in a thread reply, a PR body or a Rückfrage.

### Pointing at a part of the page (feedback #243)

**Admins point by clicking** (continuation of 2026-10-26): `<sc-feedback-capture>`
in the shell catches an admin's **Ctrl+Alt+click** (⌘+⌥+click on a Mac, where
Ctrl+click is the context menu) anywhere, links
included (admin feedback #540). Each modifier alone has a click action of its
own and was dropped for it: Ctrl opens a new tab (#482), Alt downloads a link as
an HTML file (#496), Shift opens a new window and extends the text selection
(#540). They all stay the browser's and the page's (Shift+click steps the
gallery view switch back), and Ctrl+Alt with Shift on top is ignored. A letter key
was no way out: every letter starts the type-to-search of the Codex pages and
the Verse hub, and types into the search field that holds the caret after a page
load or into the bubble's own text box. F2 did none of that, but the hand
resting on the keyboard had to leave it to reach the key. Ctrl and Alt lie under
that hand and type nothing, so the gesture also re-aims while the caret is in
the bubble. AltGr counts as Ctrl+Alt in a click on Windows, so AltGr+click
points too. „Zeigen“ in the dock does the same without a key.

`isFeedbackChord` (`src/app/core/feedback-press.util.ts`) reads the modifiers off
the click itself, so no key is tracked and none can get stuck. The capture
cancels the mousedown (no text selection, no drag) and the click (no tab, no
download), and the release of Alt that ends the gesture, so the focus does not
jump to the browser's menu button. Holding Ctrl+Alt for 150 ms dissolves the open
admin panel so the page behind can be hovered; AltGr does not. The
click's own action is cancelled, the element flashes, and
`<section label> › <role> „<name>“` becomes the first line of the draft — with
the panel open, minimized or shut (a shut admin panel opens with the line seeded
into its new-topic box). The admin composer shows the gesture as an "Admin-Tipp".
Code: `src/app/feedback/feedback-capture.{component,util}.ts`.

**Over a popup, a lightbox and in full screen** (admin feedback #496): a modal
(`[scDialog]` with `aria-modal`) makes the rest of the page inert, but the
feedback tool — `FEEDBACK_TOOL_UI` in `src/app/core/feedback-press.util.ts`: the
"Feedback am Ort" dock, the old admin panel, the capture flash — is skipped
(`ModalInertService`), so the admin can Ctrl+Alt+click into the open gallery image
and write about it; the dock layers sit above every popup. A modal the
feedback tool opened itself (a confirm from a topic card) still makes the tool
inert. In full screen (the Fullscreen API shows only the fullscreen element)
the dock and the capture flash move into the fullscreen element and back when
it ends (`src/app/core/fullscreen-follow.ts`), and the CDK overlay container
(tooltips, confirms) follows too (`FullscreenOverlayContainer`, `app.config.ts`).

While a **user's own** feedback panel is open, the page's main sections show a
small round **reference spot** in their top-right corner (admins no longer get
spots — the click capture replaces them). Clicking one puts a line naming that section as the first line of the
composer, e.g. `Klassische Ansicht: Loadout Bewaffnung` — the area chip already
says *Codex*, the line names the part of the page. A second click replaces the
line the spot inserted before (as long as it is still the untouched first line)
instead of stacking a second one; the writer's own text and caret stay put.

- **Marking a section:** `[scFeedbackSpot]="'<i18n key>'"`, optionally
  `[scFeedbackSpotSub]` (a second key, "Loadout" + "Bewaffnung") and
  `[scFeedbackSpotText]` (a quoted raw title). The directive adds no DOM;
  `<sc-feedback-spots>` in the shell draws every button fixed-position, outside
  the page's overflow and stacking contexts (layer 55: above page furniture,
  below modals).
- **Marked today:** the `<sc-page-header>` title block (every Codex/Hangar
  page), and on the Codex ship page the masthead, key figures, mission bar,
  loadout card and each loadout group, analysis column, energy dock; in the
  holotable view the top bar, Einordnung, table, inspector, ports list,
  perspectives and details drawer. On the ship page the line leads with the
  view (Holotisch / Klassisch).
- **Placement:** a spot never sits under the open panel or its launcher, is
  skipped for sections off screen or too narrow, pins below the top bar while a
  tall section is half scrolled away, and the first-registered of two
  overlapping spots wins. Phones (< 600px) get none — the panel is a full-bleed
  sheet there.
- **Target:** the composer the writer focused last, else the newest one; with
  none mounted (docked admin panel folded), the line is seeded into the
  new-topic box and the panel unfolds it.
- Admin panel → spots in `--sc-accent-hot` (they belong to the admin launcher);
  user panel → `--sc-accent`. Each is a real `<button>` with aria-label and
  `[scTooltip]` ("Bezug einfügen: …"), reachable by Tab.

### Searching the board (feedback 12476cec)

The stream's top bar carries the search field — always visible, docked,
maximized and full board alike. It is dependency-free and lives in
`searchFeedback` / `scoreFeedbackRow` in `feedback.types.ts`:

- **What is searched** — the topic body, its `processing_note`, the author names
  **and every `admin_feedback_messages` reply**. A topic whose only match sits
  three replies down is a hit and is marked "im Thread" in its row.
- **Its number is a lookup** — typing `42` or `#42` finds topic #42 (the `#` folds
  away in normalization). That one field is matched **exactly**: no prefix, no
  infix, no typo tolerance, because a reference number is a pointer, not a guess —
  `#4` is not `#42` and `#142` is not `#42`. Its field weight (`1.2`) sits above
  the body's, so #42 leads the list even when other topics mention the digits.
- **How it matches** — text is normalized (lowercase, diacritics stripped, `ß` →
  `ss`, markdown punctuation dropped), then each term is matched per word:
  exact › prefix › infix › Damerau-Levenshtein typo (1 edit from 4 characters,
  2 from 7) › subsequence. Every term has to match *somewhere* (AND), so adding a
  word always narrows.
- **How results are ranked** — mean term quality × field weight (body `1.0` ›
  note `0.55` › thread `0.5` › author `0.35`), a density bonus for repeated hits,
  a bonus when the query appears verbatim, and topic recency as the tiebreaker.
- **How it interacts with the rest** — a query flattens the three bands into
  one relevance-ordered "N Treffer" list (the filter sheet's Wer? / Wo steht
  es? / Bereich still apply); clearing it restores the bands.

One thing the routine should be aware of: **answering happens through the
normal thread insert** (`is_system=false`), i.e. exactly the resume condition
above — the lead card's inline box, the one-tap option buttons and the opened
topic's composer are just faster ways to produce those replies. Nothing the
panel does changes `status` except the two review-gate writes and the release.

### The board page and the dock panel (Feedback am Ort, R1/R3/R6)

With the beta area **Feedback am Ort** on, the FAB panel gives way to the dock
and the stream described above becomes the admin page **Feedback-Board**
(`/admin/feedback`, title `adminFeedback.title`): dashboard, lifecycle,
heartbeat tint on the title and the whole stream stay as they are, and the page
works with the switch on and off. The dock shows only the routine's heartbeat as
a dot (`sc-feedback-heartbeat-dot`, same `RoutineHeartbeatService` row, same
state words in its tooltip) and links to the board at the end of its tab row.

The panel docked on the bar is a card index ("Kartei", concept 20261215-2258): tabs Eingegangen / In Arbeit
/ Team ist dran / Live over the topics of every page (over a person's own topics the third tab is "Du bist dran").
What waits on an admin is the card stack of "Team ist dran" (`sc-topic-card` in
`src/app/feedback/am-ort/topic-card.component.ts`, state in `AdminTurnService`,
derivations in `src/app/admin/feedback/am-ort/admin-turn.logic.ts`):

- **Freigabe** (`--sc-accent-hot`): an untriaged plain-user topic with the
  routine's `summary` as assessment; Freigeben writes `triaged = true`, Ablehnen
  uses the board's decline reasons and writes `declined` + `decision_note` + the
  author message, exactly like "Nicht umsetzen". A non-admin's topic that needs no release (every
  collaborator topic, the database sets `triaged` on insert; a viewer's once released) is the routine's and
  stands in Eingegangen: its card says so instead of offering a release that would change nothing, and keeps
  "Ablehnen" next to "Kommentieren" (`startsUnasked`, #570).
- **Rückfrage-Entwurf** (`--sc-warning`): the routine's `feedback_author_question_drafts`
  row with its answer buttons; "An Nutzer senden" calls the RPC, "Verwerfen"
  dismisses the draft.
- **Rückfrage** (`--sc-warning`, `kind: 'answer'`): the routine waits for the admin, either on an
  unanswered `needs_input` question or on a review hold (`in_progress` **with** a `ship_ref`, newest
  message from the routine, `awaitsHoldAnswer`). The card shows its message, the one-tap `[[A|B]]`
  answers and "Antworten" for free text; both are plain thread messages, the status is the routine's.
  The classic board still lists a hold under its running band.
- **Abnahme**: `review_before_url` / `review_after_url` (signed like every
  attachment) as one before/after slider, "Passt" (`reviewed_at`), "Nachbessern"
  (a required note into the thread, then `status = 'open'` as on the board).
  "Später" brings the next card forward; a decided card leaves the stack and the
  next one takes its slot. Both decisions emit `feedback:review_accept` / `feedback:review_reopen`.

**Whose topics the stack shows (#539, #553).** A click on the open "Team ist dran" tab steps through a
fixed ring: everyone, the signed-in admin, each other admin by name, all collaborators, all viewers,
everyone again (`src/app/feedback/am-ort/turn-groups.ts`). A group nothing waits from is a step too and
says so. The admins come from `list_users_for_admin` (id and names only); one without a username and without
a waiting topic never finished its profile and is left out. If that read fails, the ring has the signed-in
admin and the admins known from the topics, and the next poll tries again. The tab names the group (username,
else display name; the colour is the role, the tooltip and label say it in words); the drops, the count
(looking the same as for everyone) and the stack hold only its topics. Automatic topics (guard, service, AI) show under everyone only; a
deleted account and an unknown role count as viewers. Settling a group's last topic keeps the group; leaving
the tab leads back to everyone. A step emits `feedback:panel_view_select` with `group` (the kind, never a name).

**What comes next, on the empty tab (#558).** When nothing waits (for everyone or the group on show),
`sc-next-up` says under the empty line what goes on without the admin ("Schon eingereicht, geht ohne dich weiter", #570): how many topics are in work, queued or waiting
for their sender's answer, and the next three, each opening its card. Admin side only. Below stands when to
look again, i.e. when the **first** of them is likely here (`src/app/feedback/am-ort/next-up.ts`):

- A topic's time runs from the last word of a person (filed, or the newest human reply before the ship) to
  `shipped_at`, over the topics shipped in the last 30 days. `created_at` would make every topic sent back
  later look days slow, `shipped_at` is overwritten on each re-ship (median 3 h instead of 6 h on 2026-12-30).
- Of the finished topics of its kind (complex or not; under 8 of them: all) that took longer than this one
  already has, the median is its likely total. One that outlasts them all gets half the usual time on top,
  so the answer never lies in the past. Under 8 finished topics in all there is no estimate.
- It is rounded up to a half hour, a night hour becomes 9:00; more than 6 hours ahead only the part of the
  day is said. With the heartbeat paused, late or unknown the line says that instead of a time.

The time goes into a calendar as a 15-minute event (`calendar-event.ts`): prefilled pages of Google and Outlook,
and an `.ics` file for Apple Calendar, Windows and Android. It carries a fixed text and a link to the board,
never a topic or a name. Emits `feedback:reminder_add` with the target.

**The way to a topic's place (#549, #554).** Every card by its title (`a[sc-title-link]`:
an arrow after the last word, no underline; the tooltip names the page, #562) and every row of a list links
to the page the topic is about: the routine's `target` when it set one (below), else the
page it was filed on, the stored `route` with its query, in the mode
its `view` names where the page reads one from the address (`topicLink`). Of the admin surface only the
hub's own pages are linked, with nothing but their tab; a topic without a route leads to
the page its latest ship reply names (`shipPage`, page only: no pin, no tile), one with neither shows no
link. A plain
click opens that page in the pins view, scrolled to the spot, with the topic's **bubble** open at its pin
(`sc-topic-bubble`: the same card, without picture and stack controls), so it is decided on the spot. A
click on any pin of the pins view opens the same bubble; its list icon leads back to the card in the
panel, a reason being written goes along. On a phone the bubble is a sheet on the dock and the spot is
scrolled above it. A finished topic has its pin while its bubble is asked for.

"Seiten" has one tile per page path ("HQ · Lager", "Social · Mollywator"), never one per area: until #554
the topics of `/hq/storage` stood under "HQ" and led to `/hq`. A tile goes the same way to the pin of the
newest topic that waits on this person, else the newest one; its bubble stays closed.

**When the author stood somewhere else (#561).** A topic about the feedback panel, written on the storage
page, is not about the storage page. The routine then sets `admin_feedback.target` (`docs/feedback-routine.md`,
"The place it is about"), and the panel follows it as a whole instead of `route` / `view` / `spot`: link, page
name, pin and tile.

- **Another page** (`{route, view?, selector?}`): the topic hangs as a pin on that page, at `selector` or at the
  page top, and counts in that page's tile. Nothing of it stays on the page the author stood on.
- **The panel itself** (`{route, panel: true}`): the place reads "Feedback-Panel", it hangs no pin anywhere and
  has the tile "Feedback-Panel" in "Seiten", which opens the topic in place. Its link is
  `<route>?feedback=<topic id>`: the panel unfolds on that topic's card and blinks once, also in a new tab and
  also when the reader is on that page already. The dock takes the parameter out of the address
  (`FeedbackDockService.takeLink`).
- An author sees their own topic at the place they reported from: `my_feedback` does not carry the target.

How the place is found (`src/app/feedback/am-ort/spot-jump.ts`, `spot-follow.ts`, one implementation for both panels):

1. The element (`spot.selector`), waited for up to 6 s after the page arrived, is scrolled into view and
   framed for a moment (`prefers-reduced-motion`: a still frame).
2. One taller than the view, above all "Ganze Seite" (`#sc-main`), is put at the author's scroll position
   (`rect.y`; in proportion on another width), and pulled after while the page is still filling in.
3. One that is gone reads "Stelle nicht mehr da"; the page goes to the nearest box around it that is still
   there, else to the recorded scroll position (`spot.scroll`, stored since #554).

Leaving the page ends the jump, back on it the bubble is there again; a page that does not open brings
the card back. A topic's link emits `feedback:spot_open`.

**The same way in the classic board** (#549; `sc-admin-feedback` in the corner panel with the `feedback` beta off,
and `/admin/feedback`). An opened topic's title is the link (same look, on one line) with "Hingehen" and the page name right under it; a row
of the list keeps its title inside the button that opens the topic, so its link stands below that button (in
"Geliefert" it takes the place of "Ansehen", which only knows the area). Place and address are the dock's
(`boardPlace`, `placeLink`), so `target` wins here too.

- A plain click opens the page, `SpotJumpService` follows it there, scrolls to the spot and blinks it. There are no
  pins and no bubble. A spot that is gone reads "Stelle nicht mehr da" beside the link.
- The corner panel minimizes at every width (the spot can lie under the docked window) and keeps the topic open, so
  the launcher brings it back. `/admin/feedback` is left; the topic is parked for the board that opens next
  (`FeedbackComposerSeedService.parkTopic`), the corner panel or the page itself.
- No link: a topic without a reachable page, and one about the feedback panel itself (`panel: true`), whose reader
  is in the panel already.

**Which picture a topic shows** (`topicPicture`, `fitPicture` in
`src/app/feedback/am-ort/panel-topics.ts`), in this order:

0. With a `target` the automatic `screenshot-*` never counts (it shows where the author stood), and a topic
   about the panel itself shows no review shot either: what is left is a picture the author added.
1. The review shot (`review_after_url`), when there is one.
2. With a spot on the page: the automatic `screenshot-*`, cut to the spot; without one, the
   picture the author added.
3. Without a spot, or with one that is (nearly) the whole page ("Ganze Seite"): the first picture
   the author added; the automatic screenshot only when they added none.

A picture the author added is already the relevant part: it is shown **whole**, above the text,
never filled from its top and never behind the text (one with the shape of the author's view is
still cut to a real spot). A page tile shows a picture of the page first, an author's own cut only
when nobody brought one.

Incident: #530, 2026-12-22 — a topic about one line of the feedback bubble ("Hängt an: …"), filed on
"Ganze Seite" with two pasted crops of the bubble and no review shots. The card enlarged a crop
until it covered the whole card and showed its top, so the line in question, at the crop's bottom,
lay behind the text; the admin asked why the wrong picture was shown ("devops learn"). When a new
picture source is added, decide first whether it shows the page (may be cut) or is somebody's cut
(stays whole).

A card opened from "Eingegangen" (a board topic the routine has not started yet) offers
"Kommentieren" (#515): the shared composer (text, files, dictation) writes one human message
into the topic's thread (`AdminTurnService.comment`, same insert as a board thread reply), the
status stays `open`, and the routine reads the comment when it takes the topic up. It emits
`feedback:comment_add`. A plain user's own received topic gets no comment box: the author
channel accepts their message only while a question waits on them (`feedback_awaits_author`).

A finished board topic opened from "Live" (shipped and signed off, issue created, declined)
offers "Wieder öffnen" (#525): the same composer as "Nachbessern", and the same two writes
(`AdminTurnService.reopenTopic`: the note into the thread first, then `status = 'open'`,
`reviewed_at` cleared) as the board's reply into an archived topic, so the routine picks it up
again. It emits `feedback:topic_reopen`.

The dock reads the same `admin_feedback_board_delta` RPC as the board (incl. its
top-level `question_drafts`) and holds a 60 s poll while it is on an admin's page.

**Live updates (#475).** The board page, its docked panel and the dock's admin
rows share one Realtime channel, `FeedbackLiveService`
(`src/app/admin/feedback/feedback-live.service.ts`), on `admin_feedback` and
`admin_feedback_messages` (both in `supabase_realtime` since migration
`20261216120000_admin_feedback_realtime.sql`). Any change — another tab, the
dock, the routine, a second admin — triggers one debounced (400 ms) delta read;
the payload is never used. The board defers that read while one of its own
actions runs (`busy`) and reads right after it. The idle-gated poll stays as
the fallback when the socket is down; a reconnect or a tab that becomes visible
again reads once to catch up.

A freshly `shipped` topic appearing between two polls triggers a short confetti
burst (`celebration.service.ts`, hand-rolled Web Animations API, no
dependency); the Geliefert band's "neu" marker is the durable version of that
news. The burst is suppressed under `prefers-reduced-motion: reduce`.
