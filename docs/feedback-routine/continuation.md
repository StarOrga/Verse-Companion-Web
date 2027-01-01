# Appendix: the post-ship review reply and continuations

> Read when: an item just shipped, query (f) owes a review reply, or query (d) /
> (e) handed you a continuation. Core contract: [`../feedback-routine.md`](../feedback-routine.md).

## Post-ship review & continue (the review step)

Shipping is **not** the end of the conversation. The moment a topic ships the
admin usually wants to **look at the change live**, and often has a follow-up
("close, but move it left"; "now do the same for X"). Two mechanisms make that a
first-class step of the routine instead of a dead end — and the loop is built to
**converge** (it never re-fires on the routine's own messages) and to **self-heal**
(an interrupted continuation is reaped and redone without ever double-shipping).

### 1) On every ship, post a review reply (per-item procedure step 5b)

After the ship UPDATE **and after the deploy is verified reachable** (see the
next subsection — that ordering is the whole point) — for a fresh ship **and** for
a continuation re-ship, and also when marking an already-merged PR shipped —
insert a `is_system=true` reply that (a) links the PR, (b) says in one line what
changed, (c) points at where to see it **live**, and (d) invites the admin to
reply in-thread to continue. The live pointer depends on the area:

- **web** (`src/`, `public/`) → `https://versecompanion-alpha.vercel.app` + the exact
  route/view the change touches (e.g. `/hangar`, the admin feedback panel), named
  only once the Production deployment for the merge SHA reports `success`.
- **migration / edge function** → it is live once `db push` / `functions deploy`
  ran; name where its effect shows.
- **desktop** (uploader / Starscape) → live only after the CI build + the
  `desktop_releases` row; point at the release/channel to update.

#### The review reply must not be posted before the change is reachable

**Merging is not shipping.** The squash-merge only *starts* the production build.
Telling the admin "live ansehen" one second later is a claim the routine has not
checked — and it has already burned us:

> Topic `ae9f8cba` (PR #534) merged at 22:46:06Z. The review reply went out at
> 22:46:42Z saying *"Vercel braucht nach dem Merge ~1 Min"*. The admin answered
> **75 seconds later**: *"ich sehe wieder nochh nix"*. He was right — and the truth
> was worse than the routine assumed: **30 minutes after the merge there was still
> no Production deployment carrying the merge SHA at all**, and production was two
> merges behind. The estimate was wrong twice over, because the four production
> deploys before it had taken 5.3 / 6.2 / 8.2 / 9.5 minutes. Never one.

**And then it burned us again, the same night, with the rules above already
written down** — which is why step 5b is no longer only prose:

> Topic `a33ba528` (PR #531) merged at 22:02:38Z. The review reply went out
> **68 seconds later**, again with *"Vercel braucht nach dem Merge ~1 Min"*, and
> again without the PWA caveat. The admin looked at 22:06:56Z and answered *"ich
> sehe live 0 unterschied?!"*. He was right: the Production deployment for the
> merge SHA did not report `success` until **22:12:10Z** — five minutes after he
> looked, nine and a half after the merge. The change itself was fine and is live.

Twice in one night is not forgetfulness, it is a **process defect**: at the end of
a long ship the correct reply costs a poll loop and the wrong one costs nothing,
so under pressure the wrong one wins every time. A rule that is only prose in a
2000-line runbook loses that race. So the rule now has a body:

```bash
npm run verify:ship-live -- --sha <merge-sha> --pr <PR-Link> --changed "<ein Satz>" --route admin/feedback
```

`scripts/verify-ship-live.mjs` does the waiting and **prints the reply to post**.
It emits the ✅ wording *only* after it has observed the deployment `success` and
seen the merge actually served: by default it greps `release-notes.json` for the
version the commit carries in `package.json` (every ship bumps it, so every ship
has a needle); pass `--probe <needle>` only for a string the merge introduced,
and `--probe-url` as a site path **without** the leading slash. A short `--sha`
is resolved to the full one — the deployments endpoint answers an abbreviated id
with an empty list, which reads as "no deployment yet" and polled a green deploy
to the timeout twice on 2026-09-13. Otherwise it prints the ⏳ "merged, not live
yet" reply and exits non-zero. The observed `HH:MM` and the
PWA caveat are baked into its output, so the correct reply is now the cheap one and
a ✅ nobody verified cannot be produced by accident. Pass `--route` **without** the
leading slash — Git Bash rewrites a leading-slash argument into a Windows path.

Three amendments from 2026-11-23 (#391/#393 — 19 silent minutes between the
merge and the reply, the board showing both topics as "Du bist dran"):

- **Post a "merged" note first.** Right after the `shipped` UPDATE, before any
  waiting: `🔀 Gemerged in <PR> — <Deploy|Release> läuft, die Bestätigung folgt
  hier.` The board treats `review_reply_pending` as the routine's turn, so the
  sign-off is offered only after the ✅/⏳ reply landed.
- **Not a web change → no web wait.** When the merge touches nothing under
  `src/`/`public/` (or the Angular/Vercel config), `verify:ship-live` prints a
  "not a website change" reply and exits 0 at once (`--web` forces the full
  check). Post it right after the item's own deploy/release check.
- **Don't serialise the waits.** Start each web verify in the background right
  after its merge and post each reply when its own verify exits. The version
  probe accepts a newer `current` than the merge's own — in a wave the later
  merge goes live first, and the exact-version match made #391 time out at 888 s
  on a green deployment.

So step 5b runs as five rules, in this order:

1. **Wait for the production deployment that carries the merge SHA.** After the
   squash-merge *and* after every out-of-band deploy (`db push`, `functions
   deploy`, the `*-v<ver>` tag), poll until that deployment reports `success`,
   bounded at **15 minutes** (poll every ~30 s). Match on the **merge SHA** — "the
   site responds" proves nothing, the site was up the entire time it was serving
   the old build:

   `npm run verify:ship-live` (above) is the sanctioned way to do this — it polls
   on a 30 s interval to a 15-minute bound and hands you the finished reply. The
   calls it makes, if you ever need them by hand:

   ```bash
   SHA=$(git rev-parse origin/main)   # the squash-merge commit
   gh api "repos/StarOrga/Verse-Companion-Web/deployments?sha=$SHA&environment=Production" --jq '.[].id'
   gh api "repos/StarOrga/Verse-Companion-Web/deployments/<id>/statuses" --jq '.[0].state'
   # state: success | failure | in_progress
   ```

   An **empty deployment list is a negative result, not "still building"** — a
   production build can be skipped or never start, which is exactly what happened
   to #534. Keep polling to the timeout, then treat it as not-ready. Where a cheap
   content probe exists it is the stronger confirmation: fetch an **unhashed**
   asset the change touched, with the service worker bypassed, and grep for a
   string the merge introduced —
   `curl -s 'https://versecompanion-alpha.vercel.app/i18n/en.json?ngsw-bypass=true' | grep '<new key>'`.
2. **Only then post the reply — worded as a measured fact, never as a promise.**
   "ist live seit 22:53" is checkable and was observed; "Vercel braucht nach dem
   Merge ~1 Min" is a guess the admin has to test on our behalf. **Never state a
   deploy duration the routine did not measure**, and do not write "gleich", "in
   Kürze" or "~1 Min" at all.
3. **Not ready inside the timeout, or failed → post the other reply.** No
   "✅ Geshipped … live ansehen". Say that the merge landed and that the deployment
   is still building / failed, and link the deployment or CI run so the admin can
   watch it himself instead of reloading a page that cannot change yet. The topic
   still counts as **shipped** — the merge happened and the work is done; this rule
   governs the wording and the timing of the reply, it is **not** a reason to
   re-hold the item, skip the ship UPDATE, or leave it `in_progress`.
4. **Every web reply carries the PWA caveat — prominently, not as a footnote.**
   The app is a PWA: `ngsw` serves the **cached shell** to anyone who has been on
   the site before, which is always the admin. So even once the deployment is
   genuinely live he keeps seeing the old version until a hard reload
   (`Strg+Shift+R`) or `?ngsw-bypass=true`. This is a recurring source of "ich sehe
   nix" reports that look exactly like a failed deploy and are not one, so it
   belongs in **every** review reply for a `src/`/`public/` change — not only once
   something already looks wrong.
5. **The reply closes the ask — no open question, no offered alternative.** Post
   the printed text as it is, with nothing appended, and send no separate
   "zur Logik …, soll ich auch …?" note after it: the board offers ✓ Abgenommen
   next to it. A fork still open is decided on its default and named as a fact
   in `--changed`, or the topic is not ship-closed but parked `needs_input`
   (core, "A ship answers the ask"). Only the standing invite stays. (#394,
   2026-11-21.)

```sql
-- step 5b: post the review reply after the ship UPDATE *and* the verified deploy (service_role)
insert into public.admin_feedback_messages (feedback_id, is_system, body)
values ('<id>', true, '<review reply, markdown — PR link + what changed + verified live state + invite>');
```

Examples (German — the admin's language; the routine's system replies address the
admin directly). **Deployment verified `success`:**

> ✅ Geshipped in <PR-Link>. Geändert: <ein Satz>.
> Live seit <HH:MM> auf `https://versecompanion-alpha.vercel.app/<route>` — das Deployment
> für die Merge-SHA ist geprüft. Siehst du noch den alten Stand: die Seite ist eine
> PWA und liefert dir zuerst den gecachten — einmal `Strg+Shift+R`, oder
> `<route>?ngsw-bypass=true` aufrufen.
> Passt etwas nicht, oder willst du weiter dran arbeiten? Antworte einfach hier im
> Thread — die Routine nimmt das Thema dann automatisch wieder auf.

**Deployment still building after the timeout, or failed** — the merge is still a
ship, but the admin is *not* sent to look at something that is not there:

> ✅ Gemerged in <PR-Link>. Geändert: <ein Satz>.
> ⏳ Das Production-Deployment ist noch nicht durch (Stand <HH:MM>,
> <Deployment-/Run-Link>) — ich schicke dich bewusst nicht auf eine Seite, auf der
> die Änderung noch nicht drauf ist. Sobald es durch ist:
> `https://versecompanion-alpha.vercel.app/<route>`, und weil die Seite eine PWA ist dann
> einmal `Strg+Shift+R` (sonst zeigt sie dir den gecachten Stand).
> Passt etwas nicht, oder willst du weiter dran arbeiten? Antworte einfach hier im
> Thread — die Routine nimmt das Thema dann automatisch wieder auf.

#### Abnahme images: Vorher / Nachher (Feedback am Ort, R3)

For a topic filed from the new panel (it carries `route` and `spot`) the admin
signs off on the topic's card in the panel ("Team ist dran"), where the two images lie
on top of each other as one before/after slider. The
routine produces them with `scripts/routine-review-capture.mjs`; it never blocks
a ship and never writes anything else.

| Image | Column | Taken | Why then |
|---|---|---|---|
| Vorher | `admin_feedback.review_before_url` | STEP 4 item 1b, **before** the squash-merge | Production still serves the old build: after the deploy the old state is gone. |
| Jetzt live (Nachher) | `admin_feedback.review_after_url` | 1. by the **worker** from its own dev server (`after --serve`) once its PR is green; 2. again by the routine after `verify:ship-live` printed ✅, before the review reply | The admin asked (#463, 2026-12-12) for "Jetzt live" to come from the test server during development: the card has its image the moment the PR exists, whatever the deploy does. The live shot replaces it; on ⏳ the dev-server image stays. |

How: the script reads the topic's `target`, else its `route` + `spot`, with the service key (in memory only)
and opens the route in headless Chromium as the **test account**
(`scripts/playwright/test-session.cjs`, `.claude/deep-knowledge/test-account.md`: a script reads
the credential, the model never sees a password or token).

**The place is what the topic is about, not where the author stood (#561).** Set `target` before `before`
runs. With one, the shot opens its route and frames its `selector` (none: the viewport), never the author's
spot. A topic about the feedback panel itself (`panel: true`) gets no image, `reason: "panel-target"`: a
picture of the page behind the panel is worse than none, and the panel with everybody's topics in it does
not go into the bucket.

**Still or animation.** A still proves a change only when the change is visible in a single
frame: a colour, a label, a layout, a spacing at rest. A **behaviour** topic shows nothing in a
still, so it is captured moving — the same `before` and `after` calls with `--motion`:

| Topic is about | Call | What is recorded |
|---|---|---|
| scroll, sticky, something that appears or moves on scroll | `--motion scroll` | 24 evenly spaced steps through ¾ of the viewport height, centred on where the author stood; always the whole viewport |
| hover: a lift, a highlight, a popover | `--motion hover` | the spot at rest, then the pointer on its middle; cut around the element (160 px padding) |
| anything else (click- or load-driven animation, focus/keyboard) | no image | the review reply says what to try on the live page |

The result is a looping animated WebP the card's `<img>` plays as it is, at most 1.5 MB (the
width and quality step down, then frames are dropped). Frames are Playwright screenshots, encoded
by Chromium itself and joined by `scripts/lib/webp-anim.mjs`; no encoder to install. A recording
in which nothing changes is **not stored** (`reason: "no-motion"`), neither is a hover whose
selector no longer resolves (`no-hover-target`) or a file that cannot be brought under the limit
(`motion-too-large`). Then the review reply says what to try live; never attach a still instead,
and never two stills that look identical.

Incident: #458, 2026-12-13 — the topic was the gap above the sticky "Kennzahlen" bar of the classic
ship view, which only shows while scrolling. The card carried "Vorher" and "Jetzt live" stills of
the page at rest that looked alike; the admin asked why, and for an animation instead ("devops
learn").

**Where (origin chain).** `--serve` starts `ng serve` from the checkout the script runs in, on a
free port 4300–4399 (needs that checkout's `node_modules`), and tries it first; then every
`--origin` in the order given (repeatable or comma-separated: a PR preview, a server already
running, production). Without either, production alone. Production is never appended silently
behind `--serve`/`--origin`: for `after` before the merge it would show the old build.

**When the page counts as rendered.** Until 2026-12-12 the shot was taken 800 ms after
`domcontentloaded`: without a spot selector that was the boot splash (#404, #461) or the empty
backdrop (#447). Now the script waits for the splash (`.scb`) to be gone, the routed page in
`#sc-main` to hold content, the network to be quiet (live subscriptions excluded, capped), fonts
and visible images, no `aria-busy`, then a settle delay; the dock and every
`data-sc-capture-hide` element are hidden and animations stopped. A page that never gets there
(splash, empty, bounced to `/login`) is retried once in a fresh context, then the next origin;
it is **never stored**, an image stored earlier stays.

**What the shot frames: what the author SAW.** `spot.rect` is the element's box in the author's
viewport at report time (`getBoundingClientRect`; `rect.y < 0` = scrolled past its top), measured
in `spot.viewport`, which the capture uses as its own viewport. When `spot.selector` resolves, the
script first scrolls the element's scroll container until the element stands where it stood for the
author, waits (capped) for the element to reach the author's height (content built late, e.g. the
/verse hub below the stage), lets lazy content and images in view load, and aligns once more. Then:

- **An element larger than the author's viewport, or the routed page itself** (`#sc-main > <page>`):
  the shot is the author's viewport at that scroll offset, **never a crop of the element** — a crop
  of a page-tall element is its top, not the place the author was looking at.
- A smaller element: a crop around it (padded 48 px).
- A selector that no longer resolves: the viewport.

The view matches the author's too: a spot filed since #464 carries the author's β switches
(`spot.beta`) and the capture seeds those of the areas still in beta. The live areas (`verse`,
`codex`, `shell`) and `feedback` are always on, whatever an old topic recorded.

**No review shots:** the panel falls back to the author's pictures; which one and how it is cut:
[`admin-panel.md`](admin-panel.md), "Which picture a topic shows" (#530).

**What the card says.** The Abnahme card names what changed without the
thread: the "Geändert: …" sentence of the latest system message that carries one (the review reply
above, `shipChange` in `src/app/admin/feedback/am-ort/admin-turn.logic.ts`), else the topic summary.
Then the decision (✓ Passt / Nachbessern / Später). Keep the "Geändert:" sentence one line and
specific: it is the card's only statement of the change.

Incident: #467, 2026-12-13 — the card showed two large stills of the /verse start page and the
request summary, the title cut after "…sollen b…"; the admin could not tell what had been changed.

Incident: #464, 2026-12-12 — the Vorher/Nachher images of a /verse topic showed the hero at the
page top while the admin had been looking at the news / patch status 770 px further down (the spot
was the whole page component, taller than the viewport, and the headless view lacked the beta
shell), and the thumbnails could not be enlarged.

**Launch.** Playwright's own Chromium first; when that revision is not downloaded (the routine PC,
2026-12-12: every launch failed) a system Chrome or Edge, then any cached Chromium.

**Git Bash.** Git Bash rewrites `--route /news` to `C:/Program Files/Git/news` before node sees
it; the script turns that back (it used to answer `no-route`).

The image goes to `feedback-images/routine/<topic>-<kind>-<ms>-<rand>.png` (`.jpg` for an oversized still,
`.webp` for an animation; the bucket has no MIME allow-list since 20260904040000); the bucket's public
object URL (the stable reference the app signs at render time, like every attachment) is written
to the column. Output is one JSON line, `{ok:true, origin, …}` or `{ok:false, reason, tried}`,
exit 0 either way (2 only for a malformed call). `--out <file>` captures to a local file and
writes nothing; `--dry-run` prints the URLs it would open. A topic without `route` (old panel,
desktop app) still gets both images when its change lives on a page: pass `--route <the route
given to verify:ship-live, with a leading slash>` to `before` **and** `after` (a dynamic segment
takes one concrete example, e.g. a real ship slug for `/codex/ships/<slug>`; a refused route stays
refused). Only a change without any page (data-uploader, workflows, functions, migrations,
desktop) is skipped; the script then answers `reason: "no-route"`. Without the override, #404
(2026-11-30, route NULL) shipped twice with "Kein Bild aufgenommen". The script needs
`playwright` from `node_modules` of the checkout it runs in; without it the call fails soft. The
columns are routine/admin written only; the author's insert policy pins both to NULL and
`my_feedback` never projects them.

### Review reply as a checkpoint — query (f)

The ✅ reply is posted only after the Production deployment for the merge SHA
was observed green, up to 15 minutes after the merge — and that polling is the
last thing a run does, exactly where a run dies when the usage limit hits
(2026-09-06 13:07Z: three PRs merged, the run died at 98 % mid-verification, no
reply ever posted). The reply must therefore not depend on the same run
surviving (concept 2026-09-13, 6d):

- The UPDATE that marks a topic `shipped` also sets `review_reply_pending =
  true` (migration `20260913131500`).
- The run that posts the review reply clears it in the same step
  (`update admin_feedback set review_reply_pending = false where id = <id>`).
- **Query (f)** — `status = 'shipped' and review_reply_pending`, oldest
  `shipped_at` first — is read **first thing in every working run**, before
  new items are claimed. For each hit the run **re-verifies the deployment**
  (`npm run verify:ship-live -- --sha <merge sha> --pr <url> …`; never trusts
  the old merge — Vercel may have rate-limited it) and posts the ✅ or the ⏳
  reply the dead run owed, then clears the flag. (f) counts as actionable work
  for the gate.

### 2) An admin reply to a shipped topic reopens it as a continuation

The queue read gains a fourth query, **(d)**: shipped topics whose newest thread
message is a **human** reply posted **after** `shipped_at`.

```sql
-- (d) continue-after-ship: shipped topics the admin replied to after the ship
select f.id, f.body, f.shipped_at, f.ship_ref
from public.admin_feedback f
join lateral (
  select is_system, created_at
  from public.admin_feedback_messages m
  where m.feedback_id = f.id
  order by m.created_at desc
  limit 1
) last on true
where f.status = 'shipped'
  and last.is_system = false
  and last.created_at > coalesce(f.shipped_at, f.processed_at, f.created_at)
order by f.created_at asc;
```

Because the routine's own review reply is `is_system=true`, a shipped topic
re-enters the queue **only** when a *human* posts after the ship — so the loop
converges: ship → review reply → quiet; admin replies → reopened → ship → review
reply → quiet.

### How a continuation is worked (the robust part)

A continuation is the same per-item procedure with three deltas, chosen so an
interrupted continuation self-heals exactly like a first-time item and **never
double-ships**:

- **Claiming clears `ship_ref`.**
  `update admin_feedback set status='in_progress', ship_ref=null, processed_at=now()
  where id=<id> and status='shipped'` (atomic single-flight; zero rows → another run
  took it, skip). Clearing `ship_ref` is load-bearing: it keeps the stale-claim
  reaper correct. A continuation in flight then looks exactly like any other
  interrupted claim (`in_progress`, `ship_ref IS NULL`), so if the run dies the
  reaper reopens it on a later tick — a bare `in_progress` is *never* misread as a
  review-hold and stranded. The previous PR link is not lost: it still lives in the
  thread's review reply. Claiming also flips the topic out of the Archive tab back
  into Active (`in_progress` = "In Arbeit"), so the admin sees the routine is on it.

- **Deterministic per-round branch** `feat/feedback-<short-id>-<trigger-msg-short>`,
  where `<trigger-msg-short>` is the first 8 chars of the id of the **triggering
  message** (the newest human reply newer than `shipped_at`). This is deterministic
  — a reaped redo recomputes the same branch and the STEP 3 idempotency check
  reconciles any PR the interrupted run already opened, unchanged — yet **distinct
  from the already-merged base branch** `feat/feedback-<short-id>`, so the base PR
  can never false-positive the "merged PR → mark shipped" short-circuit and skip the
  follow-up work. Each further round has a newer triggering message → a fresh branch,
  so multi-round back-and-forth stays clean.

- **Re-ship bumps `shipped_at`.** The green ship UPDATE sets `shipped_at=now()` and
  the new `ship_ref`, then posts a fresh review reply (step 5b). That pushes
  `shipped_at` past the triggering message, so query (d) no longer matches — unless
  the admin replied again meanwhile, which correctly starts the next round.

A continuation is otherwise a normal item: park it `needs_input` if the follow-up
needs a decision, hold it as a review-PR if it is sensitive/red, and count it toward
the batch cap and area-disjointness like any web item (its area is whatever files
the follow-up touches — usually the same subtree as the original, so two
continuations of the same feature serialise).

### Recognising a reaped continuation

After the reaper reopens a stranded continuation it is `status='open'` (not
`shipped`), so query (a) picks it up, not (d). It is still recognisable as a
continuation — and worked as one — by the same signal: **`shipped_at IS NOT NULL`
and a human message newer than `shipped_at`**. STEP 3's implementation therefore
checks that signal first: a continuation uses the continuation branch and does
**not** treat the already-merged base PR as "done"; a first-time `open` item
(`shipped_at IS NULL`) is unaffected.
