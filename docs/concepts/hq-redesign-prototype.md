# HQ redesign — working prototype (concept branch, not shipped)

Branch `concept/hq-redesign` (from `claude/website-design-polishing-run-eefbe8`), 2026-11-29. Built behind the existing
beta shell flag (`sc.beta.shell`); the classic view is unchanged. Evidence for the case: `hq-redesign-case-20261129.md`.

## Iteration 4 (2026-11-29, owner round 2 of the big-changes concept) — what changed

Decisions: `20261129-0440-beta-web-grossaenderungen-decisions-r2.json`. Screenshots: `assets/polish-run-20261129/hq-proto4-<n>-<desktop|phone>.png`
(0 Storage, 1 Storage with "Saved spots" picked and no spots, 2 Plan with the phone crumb, 3 the spot list with two SAMPLE spots,
4 the place select opened, 5 the "add to inventory" dialog with a spot picked). The test account has no spots, so 3-5 answer the
`user_spots` read locally with two rows named "(Beispiel)"; nothing was written to the database.

| Answer | What changed |
|---|---|
| **Umsetzung prüfen: ok** | Iteration 3 stays as built. |
| **Jetzt: pill beside the row, always visible** | Unchanged (built in iteration 3). |
| **Phone: an "HQ ›" crumb above the title** | `sc-hq-page-frame` marks its header `data-phone-crumb`; a phone-only rule in `styles.scss` shows the header's crumb again (the beta shell hides page crumbs on phones because the bar carries them, and the bar shows no area on a phone). The crumb is the existing real anchor to `/hq`. Desktop unchanged. |
| **Spots: build the shared place model now** | See below. |
| **Next: another prototype round** | This section; nothing ships. |

### Shared place model (spot <-> stock place)

A saved spot becomes a stock place **by its location string**: `spot:<user_spots.id>`. Stock is already keyed by a free
`location` text (`hq_inventory_snapshots`, PK `user_id + location`; items, stacks, reservations and removals carry the same
string), so no new table is needed and the desktop app keeps writing its catalogue strings.

- **Client** (`src/app/hq/stock/hq-spot-places.ts`, pure, unit-tested): `spotPlaceId`, `spotIdOf`, `spotToPlace`, a registry
  `HqSpotsService` refreshes whenever its list changes. `placeInfo`, `groupPlaces` and `formatLocationName` resolve a `spot:`
  id to the spot's name, grouped under its system and body; a renamed spot relabels its stock, nothing is rewritten.
- **Filter:** every saved spot is a known place of the Lager place select, also while empty.
- **Assign:** the "add to inventory" dialog has a "Saved spot" select that sets the place to `spot:<id>`.
- **Migration** `supabase/migrations/20261129120100_hq_spot_places.sql` — additive, **not applied to the cloud project
  yet; validated on a throwaway copy** (PGlite, PG 17 and 19, 61 checks: clean apply on existing rows, write guard,
  `hq_spot_stock()` under RLS, second run, rollback; the guard now also fires on a `user_id` update): a generated `spot_id` column + partial index on `hq_inventory_snapshots`; a BEFORE
  INSERT/UPDATE trigger that rejects a `spot:` location that is not one of the caller's live spots; `hq_spot_stock()`
  (security invoker) returning the caller's stock per spot. Existing owner-only RLS unchanged. The client runs against the
  current schema without it (the migration adds the write guard and the SQL join, not a new access path).

Tests: `hq-spot-places.spec.ts` (mapping, registry, deleted spot placeholder). The unhandled `NG04002 … 'hq/plan'` came from
`item-path.component.spec.ts` (its test router matched `/hq` only; the Operation strip links to `/hq/plan?einsatz=`), fixed with
a catch-all under `hq`; `fusion-search.testing.ts` got the same catch-all. Run after the fix: 157 files / 1746 tests green
(hq, routes, item-path, codex search, shell, codex set, analytics, codex-browse), then item-path + hq stock again without the error.

Not done: moving EXISTING stock to a spot (only new entries can be assigned); no test for the crumb rule or the dialog's
spot select; the migration is unvalidated; the shell-wide phone lane and the entry motion between pages stay open.
Design: `ds-ok` phone-only crumb rule (`styles.scss`); the spot select reuses the capture row styling.

## Iteration 3 (2026-11-29, owner round 1 of the big-changes concept) — what changed

Decisions: `20261129-0440-beta-web-grossaenderungen-decisions.json` (submission `sub-mx1mw54v-clcakdar`), checklist lines 1-4 and 6.
Line 5 (shell-wide phone bottom lane, "own step") is not in this prototype. Screenshots: `assets/polish-run-20261129/hq-proto3-<n>-<desktop|phone>.png`
(0 Start, 1 Storage, 2 Plan, 3 Now, 4 Stats, 5 Spots inside Storage).

| Decision | What changed |
|---|---|
| **d-hq-go**: another prototype round | This section; nothing ships. |
| **d-hq-routes**: English slugs | `/hq/storage`, `/hq/plan`, `/hq/now`, `/hq/stats` (`HQ_PAGE_SEGMENT`, `hq-routes.ts`). Internal page ids (`inventar`, `planen`, ...) and analytics `page` values are unchanged. The German slugs `/hq/lager|planen|jetzt|statistik` are redirect routes (`HQ_LEGACY_SEGMENT`, query + fragment kept), `/hq#planen` & co. go through the existing `/hq` guard, `/hq/ops` -> `/hq/plan`, `/hq/hangar` and `/hq/locker` -> `/hq/storage?...`. Every link, search target and spec that named a German slug now names the English one. `/hq/hangar/:id`, `/hq/locker/:id` unchanged. UI labels stay translated. |
| **d-hq-tabs**: Lager - Planen - (Jetzt) - Statistik, Jetzt a side element | The row is Start · Storage · Plan · Stats. **Jetzt is a pill beside the row** (`a.now` in `sc-hq-nav`, outside the scrolling `nav.strip`, so a phone never pushes it away): quiet (grey dot) while idle, green with a pulsing dot while the game sends live data (same `isGameLive` as the Start tile), `aria-current` on `/hq/now`, sr-only live/idle text. Present on Start and every HQ page. Hotkeys: 1 Lager, 2 Planen, 3 Statistik, 4 Jetzt (`HQ_PAGES` order); the Start tiles read the digits from it. This is one proposal for "side element vs. tab" - the screenshots (3 = Now) show it. |
| **d-hq-spots**: into Lager's place selection | Spots leaves the strip. The place select in Lager (Inventory) has a first group entry "Saved spots" with the count; picking it shows the saved spots list in place of the stock deck (`?spots=1`, `HQ_STOCK_SPOTS_PARAM`). `/hq/spots` redirects to `/hq/storage?bestand=inventar&spots=1`. **Gap: there is no shared place model.** Spots (`user_spots`: name, system, parent body, note) and stock locations (catalogue + free-text place ids) are two unrelated lists; a spot cannot yet filter stock or be assigned as an item's place. This is the smallest honest version (Spots as a place group); the shared model (spot <-> stock location) is still to be designed. |
| **d-hq-eyebrow**: drop it | The "HQ" eyebrow is gone from the HQ page headers (`hq-page-frame.component.ts`). Desktop: the fusion bar still shows the crumb "HQ > Storage". **Phones do not show where you are by name**: the bar shows only the page title (STORAGE) and there is no crumb; the area is implied by the tab strip (Start · Storage · Plan · Now), which is the only HQ cue left. Cheap fix if wanted: a "HQ" crumb line above the h1 on phones. |

Tests: `app.routes.spec` (slugs, redirects, spots), `hq-page-frame.component.spec` (strip = 3 tabs + pill, hotkeys, no eyebrow), `hq-start` hotkeys 1/2/4/3.
Design: `ds-new` Jetzt live pill (`hq-nav.component.ts`); the place-select "Saved spots" entry reuses the existing option styling.
Not done: shell-wide phone lane (line 5), shared place model, entry motion between pages.

## Iteration 3 (2026-11-29, owner round 1 of the big-changes concept) — what changed

Decisions: `20261129-0440-beta-web-grossaenderungen-decisions.json` (submission `sub-mx1mw54v-clcakdar`), checklist lines 1-4 and 6.
Line 5 (shell-wide phone bottom lane, "own step") is not in this prototype. Screenshots: `assets/polish-run-20261129/hq-proto3-<n>-<desktop|phone>.png`
(0 Start, 1 Storage, 2 Plan, 3 Now, 4 Stats, 5 Spots inside Storage).

| Decision | What changed |
|---|---|
| **d-hq-go**: another prototype round | This section; nothing ships. |
| **d-hq-routes**: English slugs | `/hq/storage`, `/hq/plan`, `/hq/now`, `/hq/stats` (`HQ_PAGE_SEGMENT`, `hq-routes.ts`). Internal page ids (`inventar`, `planen`, ...) and analytics `page` values are unchanged. The German slugs `/hq/lager|planen|jetzt|statistik` are redirect routes (`HQ_LEGACY_SEGMENT`, query + fragment kept), `/hq#planen` & co. go through the existing `/hq` guard, `/hq/ops` -> `/hq/plan`, `/hq/hangar` and `/hq/locker` -> `/hq/storage?...`. Every link, search target and spec that named a German slug now names the English one. `/hq/hangar/:id`, `/hq/locker/:id` unchanged. UI labels stay translated. |
| **d-hq-tabs**: Lager - Planen - (Jetzt) - Statistik, Jetzt a side element | The row is Start · Storage · Plan · Stats. **Jetzt is a pill beside the row** (`a.now` in `sc-hq-nav`, outside the scrolling `nav.strip`, so a phone never pushes it away): quiet (grey dot) while idle, green with a pulsing dot while the game sends live data (same `isGameLive` as the Start tile), `aria-current` on `/hq/now`, sr-only live/idle text. Present on Start and every HQ page. Hotkeys: 1 Lager, 2 Planen, 3 Statistik, 4 Jetzt (`HQ_PAGES` order); the Start tiles read the digits from it. This is one proposal for "side element vs. tab" - the screenshots (3 = Now) show it. |
| **d-hq-spots**: into Lager's place selection | Spots leaves the strip. The place select in Lager (Inventory) has a first group entry "Saved spots" with the count; picking it shows the saved spots list in place of the stock deck (`?spots=1`, `HQ_STOCK_SPOTS_PARAM`). `/hq/spots` redirects to `/hq/storage?bestand=inventar&spots=1`. **Gap: there is no shared place model.** Spots (`user_spots`: name, system, parent body, note) and stock locations (catalogue + free-text place ids) are two unrelated lists; a spot cannot yet filter stock or be assigned as an item's place. This is the smallest honest version (Spots as a place group); the shared model (spot <-> stock location) is still to be designed. |
| **d-hq-eyebrow**: drop it | The "HQ" eyebrow is gone from the HQ page headers (`hq-page-frame.component.ts`). Desktop: the fusion bar still shows the crumb "HQ > Storage". **Phones do not show where you are by name**: the bar shows only the page title (STORAGE) and there is no crumb; the area is implied by the tab strip (Start · Storage · Plan · Now), which is the only HQ cue left. Cheap fix if wanted: a "HQ" crumb line above the h1 on phones. |

Tests: `app.routes.spec` (slugs, redirects, spots), `hq-page-frame.component.spec` (strip = 3 tabs + pill, hotkeys, no eyebrow), `hq-start` hotkeys 1/2/4/3.
Design: `ds-new` Jetzt live pill (`hq-nav.component.ts`); the place-select "Saved spots" entry reuses the existing option styling.
Not done: shell-wide phone lane (line 5), shared place model, entry motion between pages.

## Iteration 2 (same night) — what changed

Merged tonight's later polish (`--sc-page-bar-top` lane, admin, codex) without conflicts, then, taking D4 and D6 as decided:

- **D6 done — Lager filters on phones.** In the narrow HQ frame every filter group is one horizontally scrolling chip row
  (edge fade), the ship roles sit behind one `sc-select`, the Overview/Table switch leaves (a table on a phone is a desktop
  tool), "Add an entry by hand" says "Add", the load log follows the items instead of preceding them. Measured at
  390×844: the first ship (Hangar) is at ≈660px, the first storage place (Inventar) at ≈720px — above the fold
  (before: ≈1100px+). The page header drops its subtitle on phones.
- **D4 shown inside HQ.** With the HQ page bar gone, the bottom lane on a phone is: row 1 search capsule + feedback
  launcher, row 2 the app-status chip on the left (only while a tracking app sends live data, as before) and the Tools dial
  on the right (`--sc-dial-bottom`). The chip's offsets no longer reserve the old 58px page-bar row. The β switch is not
  shown on phones today, so nothing to move. The shell-wide part (status chip into the Jetzt header, β switch into the
  account menu) stays a proposal: it changes the shell for every area, too large for this prototype.
- **Jetzt empty state on phones** is as tall as its three lines (`.now.idle`), no longer half a screen.
- **Detail pages.** The set page (`/hq/locker/:id`, reached from Lager ▸ Sets) now has the crumbs HQ › Lager, leading to
  `/hq/lager?bestand=inventar&cat=sets`; "back to hangar" after a delete goes there too. `/hq/hangar/:id` renders the Codex
  ship view — the owner's rule keeps the ship detail page untouched, so its crumb (`codex.personal.hqCrumb` → `/hq/hangar`)
  stays and reaches Lager ▸ Hangar through the route redirect. Folding it into the HQ frame is a decision for when the ship
  page may be touched again.
- **Cleanup.** Deleted `hq-rail`, `hq-cue`, `hq-page-bar` (+ spec) and the scroll-snap part of `hq-page-scroll` (hotkeys stay);
  the snap test in `briefing-dock.spec` now drives `wireSnap` directly. Every link that relied on the `/hq#…` redirect
  now names its route: Codex "open plan", item-path strips and "in HQ" link, Codex search "where stored" / own-item
  targets, cart and Merkliste picks.

## 1. Information architecture (the decision)

**One cinematic Start, every other page a real route, one header, one tab strip.**

| Object | Canonical home | Other places only link there |
|---|---|---|
| Items, stock, places | **Lager** `/hq/lager` (tab Inventar) | Codex search "Inventar", header quick access |
| Ships (own hangar) | **Lager** `/hq/lager?bestand=hangar`; one ship = `/hq/hangar/:id` | Start tile, Codex ship page ownership card |
| Sets / loadouts (FPS role sets) | **Lager** Inventar ▸ kind *Sets* (`/hq/lager?bestand=inventar&cat=sets`); one set = `/hq/locker/:id` | `/hq/locker` redirects here |
| Collections (blueprints, reputation, news, gallery) | **Lager** `/hq/lager?bestand=sammlung` | — |
| Wishes | the **Warenkorb** overlay (`?cart=1`, any page), shown open on Planen by default | header Merkliste popout, Bestand "7 among your wishes" |
| Nachschub (supplies) + Einsätze (operations) — planning | **Planen** `/hq/planen` (7 slots, Einsatz editor, `?einsatz=` focus, `?pick=` from the cart) | `/hq/ops` redirects here; the tab strip shows the running count |
| Einsatz — running | **Jetzt** `/hq/jetzt` | Start tile |
| Stats + logbook | **Statistik** `/hq/statistik` | Start "Stats ›" link |
| Saved places | **Spots** `/hq/spots` | now in the tab strip (was unreachable) |

Rules:

- **Real routes vs. one cinematic Start.** `/hq` stays the cinematic main page (hero, the bar's search in the scene, the three
  tiles). Lager, Planen, Jetzt, Statistik, Spots are routes with a normal tool layout. No scroll-snap, no rail, no cue, no
  stepwise build, no `--hq-page-h`: pages are as tall as their content.
- **One page header** (`sc-page-header`: eyebrow "HQ", the page's only `h1`, a one-line subtitle that says what the page is
  for; the fusion bar shows the crumb "HQ › Plan"). The feature components lose their own title (`headless` input).
- **One tab strip** (`sc-hq-nav`): Start · Lager · Planen · Jetzt · Statistik · Spots, real anchors, `aria-current`,
  hotkeys 1–4 (now a router navigation), the running Nachschub count on Planen. Lager keeps its four segments
  (Alles / Inventar / Hangar / Sammlung) as a segment switch of that one object set, not as a second tab level.
- **Tab order** follows the work: what I own → what I need → what runs → what I did. (Old scroll order was Bestand, Jetzt,
  Planen.)
- **Old URLs.** `/hq#planen`, `/hq#inventar`, `/hq?bestand=hangar#inventar`, `#bestand` … redirect (replacing the history
  entry) to the route with the query kept — a guard on `/hq`. `/hq/hangar` → `/hq/lager?bestand=hangar`, `/hq/ops` →
  `/hq/planen`, `/hq/locker` → `/hq/lager?bestand=inventar&cat=sets`. Without the beta every new route leads to `/hq`.
- **Back button.** Every page switch is a router navigation, so Back returns to the previous page (or the Lager segment
  before, since segments are query params) — no more "Back leaves a stage or a page depending on what was clicked".
  Scrolling never writes the URL any more.
- **Phone bottom-chrome lane (contract).** One lane, from the bottom edge up: safe area → the shell's fused search capsule
  and the feedback launcher (one row, the launcher right) → nothing else fixed. The HQ page bar and the cue are gone (the tab
  strip lives in the page flow and scrolls sideways). The app-status chip and the beta switch do **not** float on phones:
  they belong in the page (status chip under the Jetzt header) and the account menu (beta switch). Pages end with
  `--sc-fab-clear-block` so the last control scrolls clear. *Implemented: page bar and cue removed. Not implemented: moving
  the status chip / beta switch / the shell's "…" circle — they are shell-wide (see open decision D4).*

## 2. Route map

| Before (beta) | After (prototype) |
|---|---|
| `/hq` five scroll stages, fragments `#inventar #jetzt #planen #statistik` | `/hq` Start only |
| `/hq#inventar` (+ `?bestand=`) | `/hq/lager` (+ `?bestand=`, `cat`, `focus` … unchanged) |
| `/hq#planen` (+ `?einsatz=`, `?pick=`, `?list=`) | `/hq/planen` (same params) |
| `/hq#jetzt` | `/hq/jetzt` |
| `/hq#statistik` | `/hq/statistik` |
| `/hq/hangar` → `/hq?bestand=hangar#inventar` | → `/hq/lager?bestand=hangar` |
| `/hq/ops` → `/hq#planen` | → `/hq/planen` |
| `/hq/locker` old standalone "Sets" page | → `/hq/lager?bestand=inventar&cat=sets` |
| `/hq/spots` own header, not in any navigation | `/hq/spots` inside the HQ frame + tab |
| `/hq/hangar/:id`, `/hq/hangar/import`, `/hq/locker/:id` | unchanged (detail pages) |

## 3. Per page: what changed and why

Screenshots: beta shell, signed-in admin test account (little data, i.e. close to an empty state), desktop 1440×900 and
phone 390×844, `assets/polish-run-20261129/`.

| View | Before | After | What changed |
|---|---|---|---|
| Start | `hq-before-0-*` | `hq-proto-0-*` | Same hero and tiles; the HQ tab strip under the tiles replaces the rail, cue and phone page bar. Start no longer pretends to be the first of five stages, so it ends where its content ends. |
| Lager ▸ Inventar (filled, Sets row) | `hq-before-1-*`, `hq-lists-2-*` (old /hq/locker) | `hq-proto-1-*` | Header + strip instead of icon/eyebrow/h2; the segment switch and the actions share one row; on a phone the segments scroll in one row. Sets have one home. Iteration 2: on a phone the filters are one row per group and the first item is above the fold (D6). |
| Lager ▸ Hangar | `hq-lists-0-*` | `hq-proto-2-*` | Same frame; reachable as `/hq/hangar` too. |
| Lager ▸ Sammlung | `hq-lists-1-*` | `hq-proto-3-*` | Same frame. |
| Planen | `hq-before-3-*` | `hq-proto-4-*` | No viewport-tall stage: the slot strip and the open Nachschub panel stand directly under the strip, the footer follows. Count of running slots on the tab. |
| Jetzt (empty: no Einsatz) | `hq-before-2-*` | `hq-proto-5-*` | Desktop: the empty state is a compact panel (≈240px instead of the viewport-high wall, case §6); the run chip stays the page's first row. Phone (iteration 2): compact too. On phones the tab strip scrolls the current tab into view. |
| Statistik | `hq-before-4-*` | `hq-proto-6-*` | Header + strip; range switch stays the content's first row. |
| Spots (empty) | `hq-before-5-*` | `hq-proto-7-*` | Fourth header style gone; reachable from the strip. |
| Set page (from Lager ▸ Sets) | — (crumb "Sets" → old /hq/locker) | `hq-proto-8-*` | Iteration 2: crumbs HQ › Lager. |

## 4. Open decisions for the owner (each with my recommendation)

- **D1 — Route names.** German slugs `/hq/lager`, `/hq/planen`, `/hq/jetzt`, `/hq/statistik` (match the old fragments and
  the German UI) vs. English (`/hq/storage` …, like `/hq/hangar`, `/hq/locker`). *Recommend: keep German now, they
  match every old link; rename together with the other HQ paths later if ever.*
- **D2 — Tab order.** Lager · Planen · Jetzt · Statistik (work order, prototype) vs. the old Lager · Jetzt · Planen.
  *Recommend: work order.* It moves hotkeys 2/3 — the Start tiles announce the new digits.
- **D3 — Spots in the strip or inside Lager.** Spots are saved places, Lager is "by place". *Recommend: keep the tab for
  now (it was unreachable), fold Spots into Lager's place picker once the place model is shared.*
- **D4 — The shell's floating chrome on phones.** *(Iteration 2: the HQ part is built, the shell part is not.)* App-status chip, beta switch and the "…" circle still float (they are
  shell-wide, not HQ). *Recommend: one shell lane component that owns the bottom edge (search capsule + launcher), the
  status chip moves into the Jetzt page header, the beta switch into the account menu.* Shell-wide change → own ticket.
- **D5 — Eyebrow "HQ" on every page header.** It repeats the crumb in the fusion bar on desktop. *Recommend: keep* — on
  phones the bar shows only the page name, and Spots already used it.
- **D6 — Lager filter wall on phones** *(built in iteration 2)* (Hangar: origin + role chips wrap to five rows at 48px touch height). *Recommend:*
  chips in one horizontally scrolling row per group, the role group behind a "Rolle" select. Widget work, not frame work.

## 5. Risks

- **Old fragment links** from outside (bookmarks, shared links) still go through the redirect guard; all links in code
  name their route since iteration 2. Retired code is deleted (iteration 2); `hq-pages` coverage lives in
  `hq-page-frame.component.spec.ts`.
- **Toggles on phones:** "Reserved" / "Dismantlable" still wrap to their own row under the place select.
- **Analytics:** `hq:page_view` keeps the old `page` values (`inventar`, `planen` …) for routed pages, so dashboards stay
  comparable; the event now fires per route instead of per scroll stage.
- **Search context** reads the page from the route; the stock page still registers itself as the bar's page search.
- **Camera / scene:** the Start flight and the stepwise build were tuned for the one-route landing; the routed pages use
  the tool layout. Navigation between HQ pages now re-renders the page header (no cross-fade yet).
- Detail pages (`/hq/hangar/:id`, `/hq/locker/:id`) still have their own headers; their parent crumb should lead to the
  Lager segment they came from (`originCrumb()`), not checked here.

## 6. Effort to shippable

After iteration 2 about **1.5–2 focused days**: D4 shell lane (1 d, shell-wide, own PR); entry motion between HQ pages and
a QA pass over deep links, Back/Forward, cart/pick flows, Planen `?einsatz=` focus and the Start flight on real data
(0.5–1 d). Classic view stays untouched throughout.

## 7. Design-system notes

- `ds-new`: `sc-hq-nav` underline tab strip with icon + count (no catalogued tab strip yet; tabs rework pending).
- `ds-ok`: edge fade mask on the phone tab strip and on the phone filter chip rows (iteration 2).
- Everything else uses existing tokens, `sc-page-header`, the 4px spacing steps and the 4/8/pill radii.

## 8. Built: rounds 4 and 5 (2026-11-29, concept `20261129-0440-beta-web-grossaenderungen`)

Sections 1 to 7 describe the prototype. What the implement order of round 5 changed on top of it:

- **Navigation:** the tab strip `sc-hq-nav` and its "Now" pill are gone. `HqShellComponent` renders the left-edge rail
  (`sc-hq-rail`, >= 1024px) and the phone bottom bar (`sc-hq-page-bar`, below it) on every HQ page of the beta shell;
  a stop is the page's route, `aria-current="page"` follows the route, hotkeys 1 to 4 in the rail's order
  (Storage, Now, Plan, Stats). The Now stop and the Now tab carry a green live dot while the game sends data.
- **Start** (`src/app/hq/start/`): one column with the title row (h1 + the bar's search slot, `data-stage-inline`),
  the Next-step card (`hq-next-step.ts`: Now, then Storage, then Plan, else "all set"; one primary action), Storage and
  Plan as two columns, and the statistics banner (`hq-insights.ts`: ranked insights from `hq_stats` 30d and the
  logbook events, top three shown, one quiet line when there are none). No news, no Now band.
- **App pill:** `sc-hq-live-ticker` is deleted (with the patch hit of the old hero and the event names of the old Plan
  tile); the app's state is the status line of the Next-step card, "Start app" lives in the card and on the Now page.
- **Statistics:** `hq_stats('30d')` answers in WEEK buckets, so the trends compare the last full week with the week
  before and the record is the best week.
- **Hotkeys and the search:** the bar's page-change autofocus skips the HQ pages (`hqPageOfUrl`), otherwise the caret
  in the search field would swallow the digits 1 to 4.
- **Deep link:** `/hq/plan?propose=<operation id>` opens "Propose Einsätze" for that Operation (from Start).
- **Design-system notes:** `ds-new` Next-step card, Start block frame, statistics banner and its quiet empty line,
  live dot on a rail stop / bar tab; `ds-ok` the stage slot standing in the title row. The `ds-new` tab strip of
  section 7 no longer exists.
