# HQ redesign — working prototype (concept branch, not shipped)

Branch `concept/hq-redesign` (from `claude/website-design-polishing-run-eefbe8`), 2026-11-29. Built behind the existing
beta shell flag (`sc.beta.shell`); the classic view is unchanged. Evidence for the case: `hq-redesign-case-20261129.md`.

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
| Lager ▸ Inventar (filled, Sets row) | `hq-before-1-*`, `hq-lists-2-*` (old /hq/locker) | `hq-proto-1-*` | Header + strip instead of icon/eyebrow/h2; the segment switch and the actions share one row; on a phone the segments scroll in one row. Sets have one home. *Not solved yet:* on a phone the place button, view switch, actions and the filter chips still stack (≈1100px before the first item) — see D6. |
| Lager ▸ Hangar | `hq-lists-0-*` | `hq-proto-2-*` | Same frame; reachable as `/hq/hangar` too. |
| Lager ▸ Sammlung | `hq-lists-1-*` | `hq-proto-3-*` | Same frame. |
| Planen | `hq-before-3-*` | `hq-proto-4-*` | No viewport-tall stage: the slot strip and the open Nachschub panel stand directly under the strip, the footer follows. Count of running slots on the tab. |
| Jetzt (empty: no Einsatz) | `hq-before-2-*` | `hq-proto-5-*` | Desktop: the empty state is a compact panel (≈240px instead of the viewport-high wall, case §6); the run chip stays the page's first row. Phone: the panel still keeps its own minimum height (inside `hq-now`, not the frame) — follow-up. On phones the tab strip scrolls the current tab into view. |
| Statistik | `hq-before-4-*` | `hq-proto-6-*` | Header + strip; range switch stays the content's first row. |
| Spots (empty) | `hq-before-5-*` | `hq-proto-7-*` | Fourth header style gone; reachable from the strip. |

## 4. Open decisions for the owner (each with my recommendation)

- **D1 — Route names.** German slugs `/hq/lager`, `/hq/planen`, `/hq/jetzt`, `/hq/statistik` (match the old fragments and
  the German UI) vs. English (`/hq/storage` …, like `/hq/hangar`, `/hq/locker`). *Recommend: keep German now, they
  match every old link; rename together with the other HQ paths later if ever.*
- **D2 — Tab order.** Lager · Planen · Jetzt · Statistik (work order, prototype) vs. the old Lager · Jetzt · Planen.
  *Recommend: work order.* It moves hotkeys 2/3 — the Start tiles announce the new digits.
- **D3 — Spots in the strip or inside Lager.** Spots are saved places, Lager is "by place". *Recommend: keep the tab for
  now (it was unreachable), fold Spots into Lager's place picker once the place model is shared.*
- **D4 — The shell's floating chrome on phones.** App-status chip, beta switch and the "…" circle still float (they are
  shell-wide, not HQ). *Recommend: one shell lane component that owns the bottom edge (search capsule + launcher), the
  status chip moves into the Jetzt page header, the beta switch into the account menu.* Shell-wide change → own ticket.
- **D5 — Eyebrow "HQ" on every page header.** It repeats the crumb in the fusion bar on desktop. *Recommend: keep* — on
  phones the bar shows only the page name, and Spots already used it.
- **D6 — Lager filter wall on phones** (Hangar: origin + role chips wrap to five rows at 48px touch height). *Recommend:*
  chips in one horizontally scrolling row per group, the role group behind a "Rolle" select. Widget work, not frame work.

## 5. Risks

- **Old fragment links** in code still exist (`codex-browse` "open plan", `item-path` strips, `search-own`, `search-cta`
  use `/hq` + fragment). They work through the redirect guard (one extra navigation, replaced in history); switch them to
  the helpers before shipping.
- **Retired code left in place:** `hq-rail`, `hq-cue`, `hq-page-bar`, `hq-page-scroll` scroll parts (only the hotkey
  wiring is reused). `hq-pages.component` and its spec are deleted; its coverage moved to `hq-page-frame.component.spec.ts`.
- **Analytics:** `hq:page_view` keeps the old `page` values (`inventar`, `planen` …) for routed pages, so dashboards stay
  comparable; the event now fires per route instead of per scroll stage.
- **Search context** reads the page from the route; the stock page still registers itself as the bar's page search.
- **Camera / scene:** the Start flight and the stepwise build were tuned for the one-route landing; the routed pages use
  the tool layout. Navigation between HQ pages now re-renders the page header (no cross-fade yet).
- Detail pages (`/hq/hangar/:id`, `/hq/locker/:id`) still have their own headers; their parent crumb should lead to the
  Lager segment they came from (`originCrumb()`), not checked here.

## 6. Effort to shippable

About **2–3 focused days**: switch the remaining fragment links to helpers and delete the retired rail/cue/page-bar
(0.5 d); D4 shell lane (1 d, shell-wide, own PR); D6 Lager phone filters and the Jetzt phone empty-panel height (0.5–1 d); entry motion between HQ pages and
a QA pass over deep links, Back/Forward, cart/pick flows, Planen `?einsatz=` focus and the Start flight on real data
(0.5–1 d). Classic view stays untouched throughout.

## 7. Design-system notes

- `ds-new`: `sc-hq-nav` underline tab strip with icon + count (no catalogued tab strip yet; tabs rework pending).
- `ds-ok`: edge fade mask on the phone tab strip.
- Everything else uses existing tokens, `sc-page-header`, the 4px spacing steps and the 4/8/pill radii.
