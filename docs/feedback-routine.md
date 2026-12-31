# Admin-Feedback Routine (local watcher + headless runs)

Autonomous routine that turns the admins-only feedback board
(`public.admin_feedback`) into shipped changes. A Windows Task Scheduler job runs
`scripts/routine-watcher.mjs` every 3 minutes **without a model**; only when the
board holds work does it start one headless `claude -p` run, and it settles
whatever that run leaves behind: [`watcher.md`](feedback-routine/watcher.md). It
runs only while the dev PC is on and the user is logged in, **not** as a
PC-independent cloud agent. The prompt of a run is
`docs/routine/tasks/scc-feedback-headless/SKILL.md` and overrides this file on
scheduling, locks and background work.

This file is the contract of ONE run, top to bottom. Everything situational
lives in `docs/feedback-routine/` — the map says which file answers which
situation.

## Appendix map — which situation, which file

| Situation | File |
|---|---|
| Heartbeat + panel states, drain loop, usage brake, run lock | [`feedback-routine/gate.md`](feedback-routine/gate.md) |
| How a run starts and ends, retries, parking, any failure or recovery | [`feedback-routine/watcher.md`](feedback-routine/watcher.md) |
| The gate reported `reaped` / `skippedLive` / a bare `in_progress`; resuming interrupted work | [`feedback-routine/reaper.md`](feedback-routine/reaper.md) |
| Queue read **(c)** returned open review-holds, or **(e)** an answered hold | [`feedback-routine/holds.md`](feedback-routine/holds.md) |
| An item just shipped, **(f)** owes a review reply, or **(d)**/**(e)** handed you a continuation | [`feedback-routine/continuation.md`](feedback-routine/continuation.md) |
| Before the merge / after the live check: Abnahme images Vorher/Nachher (`scripts/routine-review-capture.mjs`) | [`feedback-routine/continuation.md`](feedback-routine/continuation.md) § Abnahme images |
| Parking a **user** topic because the author must clarify: write a question draft with answer options | [`feedback-routine/user-feedback.md`](feedback-routine/user-feedback.md) § The routine drafts the question |
| An item has to be parked, or **(b)** returned an answered `needs_input` topic | [`feedback-routine/needs-input.md`](feedback-routine/needs-input.md) |
| Any topic with `source = 'user'` — untriaged, author questions, attachments, declining | [`feedback-routine/user-feedback.md`](feedback-routine/user-feedback.md) |
| Reading an attachment (screenshot or file) of ANY topic | [`feedback-routine/user-feedback.md`](feedback-routine/user-feedback.md) |
| End of a working run: loose ends no query sees | [`feedback-routine/sweep.md`](feedback-routine/sweep.md) |
| The admin asks about the board UI (stream, Fortschritt, `#42`, search) | [`feedback-routine/admin-panel.md`](feedback-routine/admin-panel.md) |
| The admin asks for a concept page / a concept iteration, or answers one (`/concept/<id>`) | [`feedback-routine/concepts.md`](feedback-routine/concepts.md) |
| "Why is this rule here?" — the incident behind a rule | [`feedback-routine/history.md`](feedback-routine/history.md) |

## STEP 0 — the gate: one script call before anything else

**The first action of every watcher tick**, from the repo root of the PRIMARY checkout:

```bash
node scripts/routine-gate.mjs check
```

Without a model it checks the run lock, the reaper (with a
worktree liveness check) and the counts (a)–(f), stamps the heartbeat, and
prints one JSON line. Heartbeat semantics and what the admin sees:
[`gate.md`](feedback-routine/gate.md).

| verdict | what the watcher does |
|---|---|
| `running` | another tick still works — heartbeat stamped, stop |
| `idle` | nothing actionable — stop, no model involved |
| `work` | take the run lock, start the headless run, which reads this file and continues with STEP 1 |
| `error` | retry next tick; toast after 10 errors; the note `gate-error` tells the admin why the panel may lag |

The supervisor owns the lock: a run never calls `start-run` or `end-run`. Pass the Supabase CLI PAT via the
environment, never on a command line that ends up in a transcript.

**If the Supabase MCP is not authorised in the run's session**, every SQL of
STEPS 1–6 goes through the same script instead:
`node scripts/routine-gate.mjs sql --file <statement.sql>` (write the statement
to a temp file first; `--query` only for one-liners). It uses the gate's PAT and
prints the rows as JSON — same service-role power as the MCP, so the privacy
rule and the "never `rejected`" rule apply unchanged. Do not park an item or
skip a wave because the MCP is missing.

## Contract

Source of work: rows in `public.admin_feedback` with `status = 'open'`,
oldest `created_at` first.

> **The review gate (`reviewed_at`) is invisible to the routine — deliberately.**
> Shipping does not archive a topic; an admin signs it off, and a reply into a
> *finished* topic is itself the reopen (write order: reply, then reopen). A
> topic still in the loop (`open` / `in_progress` / `needs_input`) gets the reply
> only — a plain answer never resets a running claim. Four rounds of board
> redesign have not changed a line of this contract; the story is in
> [`history.md`](feedback-routine/history.md).

Status lifecycle the routine drives:

```
open ──pick up──▶ in_progress ──green build+tests──▶ shipped
  ▲                             └──red / needs review──▶ (stays in_progress, PR opened)
  │                  └──not shippable yet (noise OR needs a decision)──▶ needs_input
  │                        (routine posts a SYSTEM reply explaining why)
  │                                    │
  └──reaper: orphaned claim (no PR) ───┤
                                       ▼
        admin answers in the thread ──▶ picked up again next run

  in_progress + ship_ref (review-hold)
          ──admin replies in the thread (query (e))──▶ claimed back (ship_ref cleared),
                                                       steer implemented on the SAME PR branch

  shipped ──admin replies in the thread (query (d))──▶ reopened as a continuation
     ▲                                                          │
     │                                                          ▼
     └── re-ship + fresh review reply ◀── in_progress (new -<msg> branch, STEP 3–4)

  issue_created / declined / rejected ──admin replies in the thread──▶ open
     ▲                                    (DB trigger reopens directly to `open`,
     │                                     clearing ship_ref + decision_note)
     └── (terminal at rest until an admin replies)

  rejected      ← legacy; the ADMIN alone discards a topic, by deleting it.
  issue_created ← set ONLY by the ROUTINE, on an open **[ISSUE]** order in the
                  thread (ship_ref = issue url); goes through the sign-off gate.
  declined      ← the ADMIN declines a USER topic ("nicht umsetzen & löschen",
                  decision_note = the explanation the author reads).
  needs_input_author
                ← the ADMIN asked the topic's AUTHOR something; parked out of the
                  queue until the author answers (DB trigger flips it to `open`).
  All four: the routine NEVER sets them, and an admin reply reopens them.
```

All four terminal statuses reopen on a **human** admin reply (`is_system=false`;
the routine's own replies never reopen anything): `shipped` stays `shipped` on
the wire and query (d) claims it as a continuation (`shipped_at` must survive
for re-ship detection — `feedback-routine/continuation.md`); `issue_created` /
`declined` / legacy `rejected` are flipped straight to `open` by the DB trigger
(migration `20260726180000`), clearing `ship_ref` + `decision_note`, and query
(a) picks them up like any first-timer. The routine works the active half
(`open` / `in_progress` / `needs_input`) plus those continuations;
`needs_input_author` is active but belongs to the admin and the author.

### "Issue erstellen" — an order in the thread, not a status

An admin can decide a topic should become a **GitHub issue instead of a
change**. That decision is an *instruction to this routine*, so it rides in the
topic's thread: the board's "Issue erstellen" button posts an ordinary
(`is_system = false`) reply whose body starts with the literal, never-translated
token

```
**[ISSUE]**
```

and leaves the row exactly as it was — normally `status = 'open'`, in its place
in the oldest-first queue. Nothing is archived and no `ship_ref` is written, so
the admin can take the order back by deleting that message while it is still
undelivered (admin feedback 18e96ad3: "solange das issue noch nicht erstellt
wurde sondern nur in todo ist").

**When STEP 1 picks up a topic whose thread carries an open `**[ISSUE]**`
message, do not implement it.** File the GitHub issue instead, then close the
hand-off the same way a ship closes: `status = 'issue_created'`, `ship_ref` =
the issue url. From there the ordinary outcome path applies — the row goes into
the sign-off gate (`awaitsReview`) and reaches the Archive only when the admin
accepts it. The order is "open" exactly while `status <> 'issue_created'` and
`ship_ref is null`; once either is set the request has been carried out and the
undo disappears from the board.

**The queue is additionally gated on `triaged`.** A topic filed by a non-admin
through the user feedback FAB (`source = 'user'`) enters `triaged = false` and
is **not** work for the routine until an admin releases it — see "User-submitted
feedback" below. The routine's work-queue read is therefore:

```sql
select * from public.admin_feedback
where status = 'open' and triaged
order by created_at;
```

**The routine never rejects — the admin alone decides what to discard.** Every
item the routine cannot ship right now goes to `needs_input` with a system
reply explaining why (whether it's a product/auth/RLS/privacy decision, a
choice between options, a clarification, or even apparent noise it is unsure
about). The admin then either steers it in the thread — and the routine resumes
— or **deletes the topic** if he wants it gone. There is no routine-side
`rejected`: a hard reject once ended the conversation and left the admin no way
to steer the routine (the gap behind the per-topic chat,
`admin_feedback_messages`), and it took the reject/keep call away from the admin
who owns the board. `rejected` survives only as a legacy status on old rows;
the routine leaves those untouched.

## Scope: the whole project, not just the web app

Feedback can target **any** part of the project and the routine ships all of it —
not only the Angular web app. The binaries for the desktop apps live in other
repos, but the source and the feedback live here, so they are **in scope**. Each
area has its own verify + release path; use the one(s) the change touches:

| Area | Verify (the gate) | Release / deploy |
|------|-------------------|------------------|
| **Web app** (`src/`, `public/`) | `npm run typecheck` locally, then the `web-ci` checks on the PR (typecheck, lint, unit tests, build, about 3 min) via `scripts/routine-ci-wait.mjs`; no local build or unit-test run, three workers on one PC starve each other | PR → squash-merge; Vercel auto-deploys on main-push — **5–10 min, and not guaranteed**: verify the Production deployment for the merge SHA before telling the admin it is live (step 5b) |
| **Data-uploader** (`data-uploader/`, Electron) | `cd data-uploader && npm ci && npm run typecheck && npm run build && npm test` (nested project — needs its own `npm ci`) | after merge, tag `data-uploader-v<ver>` → `data-uploader-build.yml` builds the binary and registers the `desktop_releases` row itself (`.claude/deep-knowledge/data-uploader-release.md`) |
| **Wallpaper-app / Starscape** (`wallpaper-app/`, Rust) | **no cargo in the routine env** — do NOT try `cargo build` locally; the gate is a **green CI build** | after merge: bump `wallpaper-app/Cargo.toml` + `Cargo.lock`, push the `wallpaper-app-v<ver>` tag → `wallpaper-app-build.yml` builds, publishes to the mirror and registers the `desktop_releases` row (`product='starscape'`) itself. Full flow: `.claude/deep-knowledge/starscape-release.md` |
| **Supabase migrations** (`supabase/migrations/`) | additive change → apply headless `npm run db:push`; a **destructive** migration (drop/rename/data-loss) is a review-hold, never an auto-apply | `db push` to the cloud project IS the deploy — run it after/with the merge |
| **Supabase edge functions** (`supabase/functions/`) | `npm run test:functions` (every function test under `node --test`), then the deploy is the test: `npm run functions:deploy` (or `supabase functions deploy <name>`; CLI creds are stored) | the deploy after merge |

Three rules behind that table: **native builds go through CI**, never the
routine's machine (no Rust toolchain here — a Rust/Starscape change is merged
and the `*-build.yml` run is the gate, never a "no cargo" review-hold);
**out-of-band deploys don't ride the merge** — a migration or edge function is
live only after `db push` / `functions deploy`, so finish the deploy, then mark
`shipped`; and **the web deploy only *starts* at the merge** — the Vercel build
takes 5–10 min, can be queued, skipped or fail, and must be waited for and
verified before the admin is told anything (step 5b).

**Migration prefixes collide silently.** Before merging any PR with a migration,
check the prefix against `origin/main` (`ls supabase/migrations | grep <prefix>`)
and rename on collision (file name, header comment, docs). After each `db push`
read which files it names — silence about an expected file is the symptom; an
out-of-order version is refused loudly (`--include-all`).

## Bias to action — don't park what you can sensibly default

`needs_input` is expensive: it bounces the topic back to the admin and stalls it
for a cadence cycle or days. The admin's answer is very often just "ja, genau,
mach" — meaning defaulting-and-shipping would have been right. So the routine's
bias is to **decide and ship**, and to park only when it genuinely must:

- **Just do it** (implement + ship on a sensible default, note the choice in the
  PR): obvious UX/polish, a clearly-worded feature, a small A/B where one option
  is the reasonable default, wording/i18n/layout — anything a normal follow-up
  PR could reverse. If you'd only be asking to hear "yes", don't ask: ship it and
  say what you chose.
- **Park as `needs_input`** (a real question): a genuinely irreversible or risky
  call — auth / RLS / secrets / payment, a **destructive** DB migration, deleting
  user data; a real fork where the wrong pick is expensive to undo and no sensible
  default exists; or a missing external resource the routine can't supply (e.g. a
  readme.io API key).
- **Suspected noise**: park `needs_input` with "looks like a duplicate/spam —
  delete it if you agree"; the admin owns the discard.
- **Blocked on data, not on code**: a topic whose fix is already merged and
  whose thread says "still nothing visible" is not a re-implementation — check
  the active `codex_builds` row first (`schema_version`, `tool_version`,
  `extracted_at`). When the merged change reads a field the active extract does
  not carry yet, the only missing step is an upload with the newer Data
  Uploader: park `needs_input` with the exact version to run, one sentence on
  which value arrives with which schema, and a `[[Upload erledigt — bitte
  prüfen|Weiter warten]]` line. Re-implementing it changes nothing on the site
  and burns a wave (2026-09-17: #225 and #233 both waited on Uploader 0.30.0
  while the active build was still 0.28.0 / schema 3).

When torn between asking and defaulting, prefer the default and keep the change
easy to revert. A reversible wrong guess costs one follow-up PR; an unnecessary
question costs a day.

**A ship answers the ask — it never asks a new one.** A topic is `shipped` only
when the change the admin asked for is done. No message of a ship (the PR
summary posted to the thread, a follow-up note, the review reply) ends in an
open question or an offer of an alternative ("Soll … auch …? Antworte hier."):
the board offers **✓ Abgenommen** on every shipped topic, so a question there
asks the admin to sign off work that reads as unfinished. A fork that remains
is handled before the close, one of two ways:

- **Decide it on the sensible default** and state the choice as a fact ("Nicht
  freigegebene Sprachen bekommen bewusst keinen Button."). The admin can still
  disagree — any reply reopens the topic as a continuation.
- **No sensible default** (the park list above) → don't ship-close: park
  `needs_input` with the question. The board shows it as a question, not as a
  sign-off.

The standing invite of the review reply ("Passt etwas nicht …? Antworte einfach
hier") is not such a question. (#394, 2026-11-21: the ship note ended in "Soll
eine Erstübersetzung schon vor der Freigabe möglich sein, antworte hier." while
the board offered Abgenommen; the admin had to send the topic round again.)

## STEP 1 — the six queue reads (a)–(f)

Run all six every working run. **(f) comes first, before anything new is
claimed.** Each letter routes to its appendix; the SQL is the contract. Run
them through the Supabase MCP, or — when it is not authorised — through
`node scripts/routine-gate.mjs sql --file <statement.sql>` (STEP 0).

```sql
-- (a) the work queue: oldest first, and untriaged user topics are not work for the routine
select * from public.admin_feedback where status = 'open' and triaged order by created_at;

-- (b) answered Rueckfrage: needs_input topics whose newest message is human  -> needs-input.md
select f.id from public.admin_feedback f
join lateral (select is_system from public.admin_feedback_messages m
  where m.feedback_id = f.id order by m.created_at desc limit 1) last on true
where f.status = 'needs_input' and last.is_system = false;

-- (c) open review-holds: sensitive/red items parked for the admin (in_progress WITH a PR) -> holds.md
select id, ship_ref, processing_note, processed_at from public.admin_feedback
where status = 'in_progress' and ship_ref is not null order by processed_at asc;

-- (d) continue-after-ship: shipped topics the admin replied to after the ship -> continuation.md
select f.id, f.body, f.shipped_at, f.ship_ref from public.admin_feedback f
join lateral (select is_system, created_at from public.admin_feedback_messages m
  where m.feedback_id = f.id order by m.created_at desc limit 1) last on true
where f.status = 'shipped' and last.is_system = false
  and last.created_at > coalesce(f.shipped_at, f.processed_at, f.created_at)
order by f.created_at asc;

-- (e) answered review-hold: in_progress topics whose newest message is human -> holds.md
select f.id, f.ship_ref, f.body, m.created_at as answered_at from public.admin_feedback f
join lateral (select is_system, created_at from public.admin_feedback_messages m
  where m.feedback_id = f.id order by m.created_at desc limit 1) m on true
where f.status = 'in_progress' and m.is_system = false order by m.created_at asc;

-- (f) review reply still owed, e.g. by a run that died during the deploy wait -> continuation.md
select id, ship_ref, shipped_at from public.admin_feedback
where status = 'shipped' and review_reply_pending order by shipped_at asc;
```

An otherwise-empty `open` queue is not "nothing to do" while (c)–(f) have hits.
An (e) hit ranks by the **reply's** age, not the row's. The claim SQL for each
letter is in STEP 2.

## STEP 2 — Concurrency: isolated worktrees + up to 3 parallel disjoint-area threads

Runs can overlap (a run can outlast its tick; the gate's run lock makes a second
run stand down — `feedback-routine/gate.md`). The atomic claim stops two runs
taking the *same* item, but not two threads corrupting a **shared git
checkout** — so **every unit of work runs in its own isolated worktree**, never
the primary checkout, which stays the clean base (history: PR #204→#206).

**Up to three items may run in parallel, only if their implementation areas are
pairwise disjoint.** Area = the set of files/dirs an item will touch, judged at
two levels: *coarse* (the Scope table: `web` `src/`+`public/` · `data-uploader/`
· `wallpaper-app/` · `supabase/migrations/` · `supabase/functions/` — different
coarse areas are disjoint by construction) and *fine* (two same-coarse items are
disjoint only if their expected file sets do not overlap, e.g.
`admin/feedback-panel` vs `mobile-nav`). **Seam files** (`public/i18n/{de,en}.json`
additive keys, `package.json`/`CHANGELOG.md` version bump, global tokens) do not
make areas overlap but force the serial, rebased merge phase. Items that share an area are serialised, never parallelised. **When in doubt,
serialise**: a wrong "disjoint" guess costs a merge conflict, a wrong
"same-area" guess costs one wave — run the oldest now, leave the rest `open`.

**Selecting the wave:** order all actionable items ((a)+(b)+(d)+(e)) oldest-first;
greedily admit while the wave is `< 3` and the candidate's area is disjoint from
every admitted item; skip the rest (untouched, next wave); claim each admitted
item atomically before fanning out and drop any the claim did not win. A single
admitted item is a wave of one.

The claim is one guarded UPDATE per letter:

```sql
-- (a)/(b) first-time or answered pickup
update public.admin_feedback set status='in_progress', processed_at=now()
where id='<id>' and status in ('open','needs_input') returning id;

-- (d) continuation - clearing ship_ref is load-bearing (a bare in_progress is reaper-healable)
update public.admin_feedback set status='in_progress', ship_ref=null, processed_at=now()
where id='<id>' and status='shipped' returning id;

-- (e) answered review-hold - same shape, claimed back from the hold
update public.admin_feedback set status='in_progress', ship_ref=null, processed_at=now()
where id='<id>' and status='in_progress' and ship_ref is not null returning id;
```

**Never trust a status-guarded UPDATE to have happened — always `returning`,
always check exactly one row came back.** On zero rows, re-read the row and
reconcile against *reality*, not against the status you assumed: a merged PR
always wins.

## STEP 3 — the per-item procedure

What the claim itself writes before any code is touched:

**The topic's title (`summary`).** The routine is the one reader with the whole
topic in front of it, so it writes the title with the claim —
`update public.admin_feedback set summary='<one line>' where id='<id>';` — saying
what the topic **asks for**, not what it is about; one line, no markdown, no
trailing period, ≤ ~90 chars (column cap 120); the topic's own language and the
poster's own words, a restatement, never a verdict. Write it once, on the claim
(also on a reaped redo that has none); leave an existing summary alone unless a
continuation changed what the topic is about. `summary` is nullable (readers fall
back to the body-derived `displayTitle`) and admin-only — not in `my_feedback`.

**The place it is about (`target`).** `route` / `view` / `spot` say where the author
**stood**, not what the topic is about: "das Feedback-Panel …" written on
`/hq/storage` is about the panel, not the storage page. For every topic you take,
decide from text, pictures and thread what it is ABOUT and compare with the stored
place. Same place ⇒ leave `target` null. The author merely stood there ⇒ set it with
the title:

```sql
-- about the feedback panel itself: the card's link opens the panel on this topic, no Abnahme images
update public.admin_feedback set target='{"route":"/","panel":true}'::jsonb where id='<id>';
-- about another page; `view` (notation of admin_feedback.view) and `selector` (one element there) are optional
update public.admin_feedback set target='{"route":"/codex?kind=ship","selector":"#sc-main sc-codex-list"}'::jsonb where id='<id>';
```

Look again before the merge: when the change landed somewhere else than planned, set or
correct `target` then, and `--route` of `verify:ship-live` names that same place (a panel
target on `/`: no `--route`). Images already taken of the wrong page go with it:
`…, review_before_url=null, review_after_url=null`. **Never overwrite `route`, `view` or
`spot`**: they are the author's record. A check constraint refuses unknown keys and any
route that is not in-app. (#561, 2026-12-31: #553, about the panel's own tab, led to
"HQ · Lager" and showed before/after pictures of the storage page.)

**Complex topics (`complex = true`) are worked one effort step above the
default.** The watcher pins the run to `--model opus --effort medium`
(`scripts/routine-watcher.mjs`, `RUN_MODEL`/`RUN_EFFORT`), so a complex item's
worker gets `effort: "high"` on its Agent call — for the worker AND every
sub-agent it fans out to (never `xhigh`), decided before the worker is spawned.
Every implementing worker is `devops:builder` with `model: "opus"`; it may fan
out to further devops agents (`devops:qax`, `devops:redteam`). The prompt's
STEP 3 "WORKER SHAPE" is the binding form; prose alone never reached the workers
(runs before 2026-11-07 set no `effort` at all).
It is not a licence to widen the item: scope, gates and ship rules are
unchanged, one PR. With no adjustable level, read wider first and prefer a design
pass over a first-guess patch. The flag is admin-only input (pinned to `false`
for `source = 'user'` inserts by `admin_feedback_normalize_user_insert`); the
routine never writes it.

### Per-item procedure

This runs **once per admitted batch item** — for a batch of one, inline; for a
parallel batch (2–3 disjoint-area items), fanned out to one sub-worker per item,
each in its own isolated worktree (see "Concurrency"). Steps 1–4 (claim →
understand → implement → verify) plus *pushing the branch and opening the PR* run
**inside the worker**; the **merge in step 5 is hoisted out to the orchestrator's
serial, oldest-first merge phase** so two feedback PRs never merge at once. For a
batch of one the two phases collapse and it's a plain implement-then-merge.

For each admitted `open` row (process independently, most-recent context wins):

1. **Claim it (atomically).** `update admin_feedback set status='in_progress',
   processed_at=now() where id=<id> and status='open'`. If **zero** rows were
   updated, a concurrent run already claimed it — skip the item and move on.
   This atomic claim is the single-flight lock that makes overlapping runs
   safe; never process an item you did not successfully claim.
2. **Understand.** Read `body` (markdown) **and the topic's thread** (all
   `admin_feedback_messages` for this id, oldest first — the admin may have
   already answered a prior question). **Then read where it was written**, before
   you look for any code: `route`, `view`, `device` (its `beta` switches and
   `isPhone`) and `spot`. One route can show very different screens: `view =
   'hq=chart · storage=deck'` on `/hq/storage` means the star chart view of the
   HQ with the overview, not the classic page or the table, and `device.beta` /
   `spot.beta` say whether the old or the new version of the area was on. Change
   the component that THIS mode and THESE switches render, open the page in the
   same state to look at it, and name the mode in the reply. An empty `view` on
   a topic filed before #552 means "not recorded", not "no mode": look at the
   attached screenshot. **Check `complex`** while you are there:
   a `true` means this item is worked one effort step above the default (see
   "Complex topics" above), and that has to be decided
   *before* the implementing agent is spawned, not after. Having read it, **write the topic's title**
   if it has none — `update admin_feedback set summary='<one line>' where
   id=<id>` (see "The topic's title" above; that is the only moment anybody has
   the whole topic in front of them) — and `target` when it is not about the place
   it was written on ("The place it is about" above). Then classify:
   - **Not shippable right now** — either apparent noise (spam, duplicate,
     empty/garbled) *or* it needs a human decision / clarification (product
     call, auth/RLS/privacy, a choice between options, or the body literally
     asks "create an issue / discuss") → **never reject.** Post a SYSTEM reply
     explaining why (the question, the options, or — for suspected noise — "this
     looks like a duplicate/spam; delete it if you agree"), set
     `status='needs_input'`, `processed_at=now()`; continue. Discarding is the
     admin's call, made by deleting the topic — not the routine's.
   - **Actionable now** → implement (step 3).
3. **Implement.** *First, decide the branch — continuation or first-time.* The
   item is a **continuation** iff `shipped_at IS NOT NULL` **and** a human message
   is newer than `shipped_at` (true for a query-(d) pickup, and still true for a
   reaped continuation that came back as `open`). A continuation's branch is
   `feat/feedback-<id-short>-<trigger-msg-short>` (first 8 chars of the triggering
   message's id); a first-time item's branch is the base `feat/feedback-<id-short>`.
   *Then an idempotency check on that branch* — a reaped item may already carry a
   branch/PR from the interrupted run (see the abort-window note above). The branch
   name is deterministic, so `gh pr list --state all --head <branch>` (+ `git
   ls-remote --heads origin <branch>`) first, and reconcile: **merged PR** → mark
   `shipped` from its `mergedAt`/url + post the review reply, no rebuild; **open
   PR** → resume + verify on that branch, no second PR; **stale branch, no PR** →
   delete it, rebuild; **nothing** → fresh branch off `main`. For a continuation,
   the already-merged **base** PR is *not* a match (the branch differs), so it never
   short-circuits the follow-up. Then implement, following repo conventions
   (CLAUDE.md): standalone components, signals, OnPush, ngx-translate for all
   strings, no keys in the bundle.
4. **Verify (the safety net).** Run the verify path(s) for the **area(s) the
   change touches** (see the Scope table) — not just root npm. A web change is
   `npm run typecheck` plus green `web-ci` on the PR; a data-uploader change also
   runs `cd data-uploader && npm ci && npm run typecheck && npm run build &&
   npm test`; a Rust/Starscape change is verified by a **green CI build** (no
   local cargo); a migration/function is verified by its headless apply/deploy.
   All gates relevant to the change must pass.
5. **Ship decision** (the worker pushes its branch + opens the PR; the
   orchestrator performs the merge in its serial, oldest-first phase — for a
   batch of one these collapse into a single inline step):
   - **All green** → the worker opens a PR (never force-push). The orchestrator,
     merging serially, first brings the branch up to current `origin/main`
     (rebase / update-branch) — on a clean rebase it squash-merges, then runs any
     **out-of-band deploy** the change needs — `npm run db:push` for a migration,
     `npm run functions:deploy` for an edge function, push the `*-v<ver>` tag so
     CI builds the desktop binary and registers `desktop_releases`. Only once the deploy is done:
     `update admin_feedback set status='shipped', shipped_at=now(),
     ship_ref='<PR url>', processed_at=now(), processing_note=null,
     review_reply_pending=true where id=<id>` — the flag is what lets the NEXT
     run post the reply if this one dies during the deploy wait (query (f)).
     **Then wait for the deploy before saying a word.** The merge does not make a
     web change live — it only starts a Vercel production build that takes 5–10
     minutes when it runs at all. Poll the **Production deployment for the merge
     SHA** until it reports `success`, bounded at 15 minutes (full rules and the
     `gh api` poll: "The review reply must not be posted before the change is
     reachable").
     **Then, step 5b — post the review reply** (see "Post-ship review & continue", `feedback-routine/continuation.md`):
     a `is_system=true` reply with the PR link, one line on what changed, the
     **live URL** for the area stated as a *verified fact* ("live seit HH:MM", never
     an estimate), the PWA hard-reload hint on any `src/`/`public/` change, and the
     invite to reply in-thread to continue. If the deployment is not ready inside
     the timeout or it failed, post the **not-yet-live** variant instead — never
     point the admin at a page that does not carry the change yet. The item is
     `shipped` either way. This runs on every ship, including a continuation
     re-ship and a mark-already-merged.
     If the rebase hits a real conflict (areas overlapped after all), don't force
     it — leave the item `open` for the next run (or hold it as a review-PR), and
     merge the remaining batch branches.
   - **Red, or a genuinely risky/irreversible call** (auth/RLS/secrets/payment, a
     destructive migration, data deletion) → don't auto-ship; the worker opens a
     PR for manual review and the item is left `status='in_progress'` with
     `ship_ref='<PR url>'` + a `processing_note`. `in_progress` is only ever valid
     **with** a `ship_ref` (a real review-hold) — never leave a bare `in_progress`
     (it jams the reaper + the oldest-first queue; see the reaper section).
6. Never touch rows in a terminal status directly. The only way a terminal topic
   returns to the routine is by being **reopened first**, always by an admin
   reply: `issue_created` / `declined` / `rejected` are flipped straight to `open`
   by the reopen trigger (then query (a) sees a plain `open` item), and `shipped`
   reopens as a continuation (query (d) / step 5b's invite). Never re-implement a
   still-terminal topic — a `shipped` topic with no fresh human reply, or an
   archived topic nobody replied to.

### Non-verifiable / decision-needed items → `needs_input`, never a bare `in_progress`

`in_progress` is a **transient** state, legitimate only while a run is actively
implementing an item *or* while it holds a real review-hold PR (`ship_ref` set).
The parking rules, the system-reply shape, the one-tap answer options and the
resume query are in [`needs-input.md`](feedback-routine/needs-input.md).

## STEP 4 — Merge phase is serial, even when implementation was parallel

Parallel *implementation* is safe in isolated worktrees; parallel *merge* is not.
Each fanned-out worker implements + verifies + pushes its branch + opens its PR,
but does **not** merge. The orchestrator then merges them **one at a time,
oldest-first**, bringing each branch up to the current `origin/main`
(rebase / update-branch) immediately before its squash-merge. This absorbs the
shared seam-file collisions (i18n keys, version bump) deterministically:

- A branch that rebases clean and stays green → squash-merge, run its out-of-band
  deploys, mark `shipped`.
- A branch that hits a genuine conflict on rebase (the areas turned out to overlap
  after all) → don't force it: leave that item `open`, or hold it as a review-PR
  with a `ship_ref` if a human should look, and let the next cadence run redo it
  against the now-merged main. **Never merge two feedback PRs simultaneously.**
- The merge itself goes through the `ship_release` MCP **without `tag`**, after a
  version bump on the PR branch: `ship_release` tags `alpha/v<version>` from
  `package.json` itself, the alpha ring tag a later `ship_promote` re-tags
  (the prompt's STEP 4, 1c and 2).
  **Verify the tag after every `ship_release`, whatever it returned**:
  `git ls-remote --tags origin alpha/v<version>` — the call can merge and
  then die before tagging (2026-09-17, #613: `spawnSync cmd.exe ETIMEDOUT`
  with `checksTimeoutSec: 120`, PR merged, no tag; `success:false` was a
  half-truth). Missing → tag the merge SHA by hand as an annotated tag whose
  message is the ring JSON the tool writes, `{"channel":"alpha","version":"<version>"}`
  (`git tag -a alpha/v<version> <merge-sha> -m '<json>' && git push origin
  alpha/v<version>`); `ship_promote` reads that message. An error result is
  *state unknown* — `gh pr view` first, then the tag, never a blind retry.

**The thread is never silent between merge and reply** (2026-11-23, #391/#393,
history in [`history.md`](feedback-routine/history.md)):

- **Say "merged" at once.** In the same breath as the `shipped` UPDATE, post a
  short system message: `🔀 Gemerged in <PR> — <Deploy|Release> läuft, die
  Bestätigung folgt hier.` The ✅/⏳ review reply follows when the check is done.
  The board reads `review_reply_pending = true` as the routine's turn
  ("Wird ausgeliefert · Bestätigung folgt"), never as "Du bist dran" — the
  admin is asked for a sign-off only once there is a reply to sign off.
- **Abnahme images (Feedback am Ort).** For a topic with a `route` or a `target`, run
  `node scripts/routine-review-capture.mjs before --id <id>` right BEFORE the merge
  (production still shows the old state) and `… after --id <id>` once the live check
  printed ✅, before the review reply. Both exit 0 whatever happens; they never hold a
  merge. Details: `feedback-routine/continuation.md` § Abnahme images.
- **Only web changes wait for the web.** `verify:ship-live` returns at once for
  a merge that touches no web file (nothing under `src/`, `public/`, the Angular
  / Vercel config): a Data Uploader fix, a workflow, an edge function or a
  migration is confirmed by its own check — release build green and release row
  written, `functions:deploy` done, `db push` done — and its reply goes out right
  after that check, not after a 15-minute site poll it can never affect.
- **No item waits behind another.** A wave's web verifies run in the background,
  each started right after its own merge; each reply is posted as soon as that
  item's verify exits. A newer version on the site counts as live, so a later
  merge's deploy confirms every earlier merge of the wave too.

Two hazards: **spawning sub-workers can reset a shared worktree to
`origin/main` mid-flight**, so the orchestrator never edits code while workers
run, every worker gets its own `git worktree add <sibling> feat/feedback-<id>`,
and every worker **commits and pushes before returning**. And **the session
never sits in the primary checkout**: the main-branch guard reads the shell's
folder, so a session on `main` has every git write refused, also a worker's
`cd <worktree> && git commit`. The watcher starts it in the detached runner
checkout `.claude/worktrees/scc-runner`.

## STEP 5 — drain the queue, wave by wave

A run is not one wave and done. After the serial merge, re-read the queue
(`node scripts/routine-gate.mjs check --in-run`) and, if anything actionable is
left, build the next wave of up to 3 disjoint-area items off the now-merged
`origin/main`. Keep going until the queue is empty or a brake trips. Brakes are
checked between waves only, never mid-item: under 20 % left in the 5-hour usage
window, end the run (the watcher pauses on a real limit); an
unreadable meter fails open. Each wave's worktrees are removed after its merge
— **two checks before every `git worktree remove`, per worktree, never as a
batch afterthought**:

1. `cmd //c "dir /AL <worktree>"` — a `node_modules` **junction** (any target:
   the primary checkout *or* a sibling worktree; a worker may have created it
   without being told) is unlinked first with `cmd //c "rmdir
   <worktree>
ode_modules"`. `git worktree remove --force` and `rm -rf`
   follow the junction and gut the target's real dependencies — 2026-09-17
   22:39 it emptied `mollywator-hat-redesign-3be393/node_modules` (167 entries,
   `@angular` gone) and hung for 2 min doing it; recovery was an `npm ci` in
   the victim. The symptom to recognise instantly: the remove **hangs**.
2. `wmic process where "name='node.exe' or name='esbuild.exe'" get
   ProcessId,CommandLine | grep <worktree>` — a worker's `ng build` that never
   exited (the no-exit hang) keeps the directory as its cwd; the remove then
   leaves an empty directory that `rm -rf` refuses with "Device or resource
   busy" until the PID is killed (`taskkill //F //PID <pid>`). Workers are told
   to kill the hung build by PID before returning; the orchestrator verifies.

Details: [`gate.md`](feedback-routine/gate.md).

## STEP 6 — close the run

Report the open review-holds ([`holds.md`](feedback-routine/holds.md)) and run
the loose-ends sweep ([`sweep.md`](feedback-routine/sweep.md)) — every cycle,
queue empty or not. Re-read the queue right before writing the report, because a
parallel run may have shipped or parked items you thought you owned. No bare
`in_progress` may be left. The supervisor then releases the lock, sweeps branches
and worktrees, and retries what is unresolved
([`watcher.md`](feedback-routine/watcher.md)).

## Guardrails

- **PR + auto-merge only** — the merge is gated on green build+tests. No direct
  pushes to `main`, no force-push.
- **The routine never sets `rejected`.** Discarding a topic is the admin's call
  alone, exercised by deleting it from the board. Anything the routine cannot
  ship goes to `needs_input` with a system reply; the admin keeps steering or
  deletes.
- One branch + PR per feedback item, so each ships/reverts independently.
- If an item would touch auth, RLS, secrets, or payment paths, or apply a
  **destructive** migration (drop/rename/data-loss) → do **not** auto-ship; open a
  PR and leave `in_progress` (with its `ship_ref`) for human review. Everything
  else the routine can sensibly default → ship it (see "Bias to action").
- **Parallel batch cap: up to 3 disjoint-area items per run**, implemented
  concurrently (one isolated worktree + sub-worker each) but merged serially,
  oldest-first (see "Concurrency: isolated worktrees + up to 3 parallel
  disjoint-area threads"). Same-area items are not parallelised — the oldest runs
  and the rest stay `open` for the next cadence run. Any actionable items beyond
  the batch of 3 also stay `open` for the next run.
- **Report loose ends every cycle, queue empty or not** — open review-holds
  ("Surfacing open review-holds") *and* the git/release residue that no query
  sees ("Loose-ends sweep"). Report-only: never promote, never delete a branch /
  worktree / stash, never PR a branch the routine doesn't own.
- **The watcher runs the gate every 3 minutes without a model.** Its supervisor
  takes and releases the run lock (`start-run` / `end-run`); a headless run drains
  the queue wave by wave until empty or the usage brake trips — brakes are checked between waves,
  never mid-item ("Drain loop and the usage brake").
- **Only one run at a time** — the watcher starts none beside a live run and the
  gate's run lock is the second guard; the atomic per-item claim stops two runs taking the *same* item,
  but it does **not** prevent shared-checkout corruption: every thread works in
  its own isolated worktree (see "Concurrency: isolated worktrees + up to 3
  parallel disjoint-area threads").

## Data model reference

`public.admin_feedback` (see migration `20260707190000_admin_feedback.sql`):

| column           | meaning                                                    |
|------------------|------------------------------------------------------------|
| `seq`            | the topic's **stable reference number** ("#42"), from sequence `admin_feedback_seq_seq` — see `feedback-routine/admin-panel.md` (feedback `21587480`) |
| `status`         | `open` \| `in_progress` \| `shipped` \| `needs_input` (routine-driven) · `issue_created` = hand-off to a GitHub issue, written by the routine on an open `**[ISSUE]**` order or by an admin recording an existing issue · `declined` + `needs_input_author` = admin-driven, user topics only · `rejected` = legacy/admin-only, never set by the routine |
| `ship_ref`       | link that closed the topic: PR/commit URL for `shipped`, GitHub issue URL for `issue_created` (also set on a review-hold `in_progress` row) |
| `processing_note`| routine's note (reject reason / red-build hint) — **admin-only**, never shown to a feedback author |
| `shipped_at`     | set (and re-set) at each merge to `main`; the review loop's query (d) compares the newest reply against it to detect an admin's post-ship continuation |
| `processed_at`   | last time the routine acted on the row                     |
| `source`         | `admin` (default, all legacy rows) \| `user` = filed through the non-admin FAB (feedback `5920cf8c`) |
| `triaged`        | routine release gate; `true` for every admin row, `false` on a fresh user topic and again after its author answered, until an admin releases it |
| `decision_note`  | the admin's explanation on a `declined` user topic — **author-visible** (only while the topic is declined) |
| `status_before_author_question` | admin-only memo: the status a topic had when an admin asked its author something, restored by the answer |
| `route`          | path + query of the page the author stood on when they wrote; no origin, no fragment. Usually, not always, what the topic is about: see `target` |
| `view`           | the modes the page was in: `hq=chart · storage=deck` (`key=value`, joined with ` · `), `holo` / `classic` for a Codex ship page. Published by the component that owns the mode (`src/app/core/page-modes.service.ts`); `null` = a page without modes, or a topic from before #552 |
| `device`         | `browser`, `viewport`, `isPhone` and `beta` = all β switches (`verse`, `codex`, `shell`, `feedback`) as they stood for the author |
| `app_version`    | `<version>+<commit>` the author had on screen |
| `spot`           | the element the topic is pinned to: `selector`, `label`, `rect`, `viewport`, `beta`; `null` = the page as a whole |
| `target`         | the place the topic is about when that is not where the author stood (migration `20261231090000`): `{route, view?, selector?, panel?}`, `panel: true` = the feedback panel itself; `null` = the stored place is right. Written by the routine, wins over `route` / `view` / `spot` as a whole in the panel and the Abnahme images. **Admin-only**, not in `my_feedback` — see "The place it is about" |
| `summary`        | the routine's one-line title for the topic (migration `20260906140000`, ≤ 120 chars) — written on the claim, `null` until then; the board falls back to the body. **Admin-only**, not in `my_feedback` — see "The topic's title" |
| `review_reply_pending` | `true` from the `shipped` UPDATE until the ✅/⏳ review reply is actually posted (migration `20260913131500`); query (f) picks these up first thing in a working run — see `feedback-routine/continuation.md` |
| `complex`        | admin opt-in (migration `20260907220000`, feedback `423e5130`): work this topic **one effort step above the default**. `not null default false`; ticked in the admin new-topic composer, pinned to `false` for `source = 'user'` inserts by `admin_feedback_normalize_user_insert`. Never written by the routine — see "Complex topics" |

`public.routine_heartbeat` (see migration `20260730173500_routine_heartbeat.sql`)
— one row per routine, overwritten in place; see `feedback-routine/gate.md`:

| column         | meaning                                                    |
|----------------|------------------------------------------------------------|
| `id`           | routine key, `admin-feedback-routine` for this routine      |
| `last_seen_at` | start of the most recent tick — the proof of life           |
| `next_run_at`  | when the gate expects the next tick to fire (cadence table + jitter); the panel is green while this + 15 min is ahead (migration `20260913121500`) |
| `state`        | `idle` · `running` (run lock held) · `paused` (usage brake) — see `feedback-routine/gate.md` |
| `run_started_at` / `run_finished_at` | the run lock; a `running` older than 3 h is dead and may be taken over |
| `note`         | machine key (`queue-empty`, `work:<n>`, `shipped:<n>`, `paused-usage-limit`, `gate-error`, `running`) translated by the panel; anything else is shown verbatim — never secrets |
| `updated_at`   | bookkeeping, same instant as `last_seen_at` in practice      |

### Active vs. Archive

**Active** — `open`, `in_progress`, `needs_input`, `needs_input_author`.
**Archive** (terminal at rest, migration `20260724220000`) — `shipped`,
`issue_created`, `declined`, legacy `rejected`; all four reopen on an admin
reply as described under "Contract". `issue_created` is the "tracked elsewhere"
outcome with exactly one writer, the routine, on an open `**[ISSUE]**` order
(`status='issue_created'`, `ship_ref=<issue url>`, `processed_at=now()`); it
lands in the sign-off gate first. **The routine never touches a row while it
rests in `issue_created`** — an admin reply reopens it to `open` first. How the
panel renders the halves: `feedback-routine/admin-panel.md`.

Per-topic replies live in `public.admin_feedback_messages` (see migration
`20260710160000_admin_feedback_threads.sql`):

| column        | meaning                                                       |
|---------------|--------------------------------------------------------------|
| `feedback_id` | FK → `admin_feedback.id` (cascade delete)                    |
| `author_id`   | FK → `profiles.id`; `null` for system/routine replies        |
| `is_system`   | `true` = written by the routine (service_role), not a human   |
| `body`        | markdown reply                                               |
| `created_at`  | thread order                                                 |

The routine authenticates as `service_role` and therefore bypasses RLS (so it
can insert `is_system=true` replies, which the RLS insert policy forbids for
regular admins). **Bypassing RLS is exactly why the routine must respect the
privacy rule by discipline:** it may read everything, but it writes its replies
only into `admin_feedback_messages` — never into the author-visible
`feedback_author_messages` (see `feedback-routine/user-feedback.md`).

The author-visible channel for user-submitted topics lives in
`public.feedback_author_messages` (migration
`20260726170000_user_feedback_channel.sql`):

| column        | meaning                                                       |
|---------------|--------------------------------------------------------------|
| `feedback_id` | FK → `admin_feedback.id` (cascade delete)                    |
| `author_id`   | FK → `profiles.id`; who wrote the message                    |
| `from_admin`  | `true` = admin → author, `false` = the author's own reply (only while a question is open) |
| `is_question` | `true` only on an admin message that asks the author something → sets `status='needs_input_author'` |
