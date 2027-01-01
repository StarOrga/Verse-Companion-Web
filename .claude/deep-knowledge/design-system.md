# Design system — Web and Data Uploader

Decided 2026-11-21 (concept "Design-System Angleichung"). The shared rules live in
StarUI: `docs/DESIGN-RULES.md`, `docs/CATALOG.md` (source `catalog/catalog.json`)
in `StarOrga/StarUI` (installed copy: `node_modules/@starorga/star-ui/`).
This file says how this repo applies them.

**The readable style guide is [`docs/design/STYLEGUIDE.md`](../../docs/design/STYLEGUIDE.md)** — brand,
colour meaning, type, spacing and the page frame, radius, elevation, motion, focus, every shared component
with when-to-use, layout and phone rules, states, i18n and a11y rules, and the StarUI bridge (what maps to
a catalog entry, what is web-only). Read it before building UI; this file stays the process (pragmas,
promotion, checks, scope).

## Where things come from

| What | Source of truth | Here |
|---|---|---|
| Tokens (colour, type families, shadow) | StarUI `lib/design-tokens.css` (core layer) | aliased as `--sc-*` in `src/styles.scss`; uploader: `data-uploader/src/renderer/styles.css` |
| Brand (logo, marks, app icon) | StarUI `assets/brand/` | `public/brand/`, `public/icons/brand/` are copies. The product marks are still web-only (catalog `core.brand.marks`, experimental) and move to StarUI next |
| Web look (scAction tiers, page frame, page header, dialogs) | this repo, root `CLAUDE.md` Key Rules | registered in the StarUI catalog as `web.*`, status experimental, home `web` |
| Uploader look (`.btn`, `.btn-primary`) | `data-uploader/src/renderer/styles.css` | catalog `desktop.uploader-buttons`, experimental; moves onto the StarUI desktop button tiers in phase 2 |
| Shared scales: radius 2 / 4 / 8 / pill, type floor 13px, 4px spacing steps | StarUI `lib/scale.experimental.css` (`--ds-*`) | not read yet; new code may use them |

The web and the uploader keep their own look. StarUI shares the system, not one look.

## Rules for every UI change

1. **Look it up first.** Catalog entry → use it. Token → use it. Only then build new.
2. **New is allowed, hidden is not.** Something the catalog lacks, a variant, or a value
   off the scale gets a pragma at its definition:
   - `/* ds-new: <reason> */` (`<!-- ds-new: … -->` in templates) — a candidate for StarUI.
     Also add an `experimental` entry to the StarUI catalog, or name it as a follow-up.
   - `/* ds-ok: <reason> */` — a deliberate local look that stays here.
3. **Say it.** Every reply and PR that touches UI lists "new / deviates from StarUI: …"
   (or "no deviations").
4. **Scales.** Radius 2 / 4 / 8 / pill. UI text ≥ 13px (a smaller size only for a
   non-text mark, with `ds-ok`). Spacing on the 4px steps.
5. **Promotion** to StarUI stable happens once two surfaces need the same thing. For
   spacing that means the same step for the same role, not the same pixel number.
6. **Not too strict.** A good new idea is never dropped because the catalog lacks it.
7. **A panel scrolls only when its content really exceeds the room.** A floating panel
   that caps its own height from a measurement (`max-height` in px) measures its
   whole border box — `scrollHeight` stops at the padding edge, so add
   `offsetHeight - clientHeight` (border, see `naturalHeight` in
   `src/app/feedback/am-ort/pin-placement.ts`) — and measures again when its content
   changes size (a `ResizeObserver` on its parts, not only window resize/scroll): an
   image that decodes or a section that opens grows it without any change detection
   run. Never paper over it with `overflow: hidden`, that clips real content.
   Incident: admin feedback #466 (2026-12-13) — the "Feedback am Ort" bubble scrolled
   by a few pixels on `/verse` at 1912×914 although the viewport had room: the cap
   was 2px short (border) and stayed at the height from before the seeded page
   screenshot loaded.
8. **A fixed marker (pin, badge, popover) is clamped whole into the visible area.**
   Clamp against `document.documentElement.clientWidth/clientHeight` (the viewport
   without the page scrollbar), never `window.innerWidth/innerHeight`, which include
   it; use the marker's real box per variant, not one shared size; and keep the edge
   margin at least as wide as anything drawn outside the box (a `box-shadow` ring, a
   hover scale). See `pinViewport` / `pinSize` / `pinPoint` in
   `src/app/feedback/am-ort/pin-placement.ts`.
   Incident: admin feedback #468 (2026-12-13) — a "Feedback am Ort" pin on the header
   avatar at the top-right of `/verse` slid under the scrollbar and was cut off: it
   was clamped to `innerWidth` with 4px, its 2px ring outside the box was ignored, and
   a draft pin (34×30) was clamped as 28×28.
9. **Every tooltip is one of four categories** (`[scTooltip]`, `src/app/shared/tooltip/`;
   the tier names follow ui-defaults.md R1):

   | # | Category | `scTooltipTier` | Trigger | Use when |
   |---|---|---|---|---|
   | 0 | none | — (no `[scTooltip]`) | — | The visible text already says it: a labelled button/link, a chip with text. A tooltip that echoes the label is noise. |
   | 1 | short | `label` (500 ms; **1500 ms on an action**) | hover, keyboard focus, touch long-press | The tooltip IS the element's only name (icon-only control, `scAction tier="tertiary"`), or it says why a control is disabled, or spells out a value that is cut off on screen. |
   | 1b | short, data mark | `value` (500 ms) | as 1 | A button/link that is a data point (star on the map, paint chip, story bar): its name is what the reader looks for. |
   | 2 | long | `info` (1500 ms) | hover, keyboard focus, touch long-press | Optional extra detail on something already labelled: an abbreviation, a stat explanation, a hint, the exact date behind a relative one. |
   | 3 | click | `help` (0 ms) | click / tap / Enter / Space only — toggles; closes on a click beside it, Escape or Tab away; never on hover | An explicit info "i" / "?" icon that exists only to explain (`<sc-hint-tip>`, the KPI band's ⓘ). |

   Without `scTooltipTier` the directive picks 1 when the tooltip is the host's name (its
   `aria-label` says the same, or the host shows no letter or digit — ✕, ⋯, an SVG) and 2
   otherwise. **An action never pops up fast:** on a button or link whose tooltip only names it
   (FAB, ✕, ★, kebab) `label` waits the long delay, the directive decides that itself; a disabled
   reason, a cut-off text and an "i" / "?" glyph stay short. A short tooltip that just closed does
   not open an action's instantly, and pressing a button with `aria-expanded` drops its pending tooltip. Category 3
   is always explicit. A `help` icon is a disclosure: the directive sets `aria-expanded`,
   gives a bare `<span>` `role="button"` + `tabindex="0"`, swallows its click (an "i"
   inside a card link must not also navigate) and links the bubble via
   `aria-describedby` while open. Use `cursor: pointer` on it, not `cursor: help`.
   Deviation from the plugin default: ui-defaults.md R1 opens its Help tier at 0 ms on
   **hover**; this project opens it on **click only** (a reader who moves the pointer
   across a card must not get a bubble thrown at them).
   Source: admin feedback #473 (2026-12-13) — "wo ist sinnvoll, welche nötig … short
   oder long time … bei expliziten Info-/Fragezeichen-Icons direkt immer, aber nur wenn
   man draufklickt". Actions on the long delay: owner, 2026-12-17 — the FAB tooltips popped up too
   fast, "das sind ja keine info / fragebuttons".
10. **A feedback press is never a "click outside".** Every overlay that closes on a press
    outside (search panel, menu, filter panel, popover, the feedback bubble itself) first
    asks `isFeedbackPress(ev)` / `isFeedbackUi(node)` (`src/app/core/feedback-press.util.ts`):
    the Ctrl+Alt+click capture gesture (#540) and any press inside the feedback
    dock/bubble/FAB leave it open. The bubble closes only on a plain left press, so Ctrl+Alt+click
    re-aims it. A modal popup or lightbox leaves the feedback tool live (`FEEDBACK_TOOL_UI` is
    skipped by `ModalInertService`), and in full screen the dock moves into the fullscreen
    element (`followFullscreen`, `src/app/core/fullscreen-follow.ts`) — admin feedback #496.
    Incident: admin feedback #479 (2026-12-16) — marking the open search for feedback and
    then clicking "Neues Thema" closed the search; an Alt+click (then the gesture) beside an open bubble
    closed it first and the re-aimed bubble started without the typed text.
11. **Typing after a feedback pick never waits for the screenshot; only sending does.** After a
    Ctrl+Alt+click (or crosshair, „Melden“) the bubble's text field takes focus and keystrokes at once;
    the page screenshot runs behind it and only the send button stays busy (`[busy]="dock.capturing()"`).
    A first frame that is hidden until placed uses `opacity: 0`, never `visibility: hidden` — a
    `visibility: hidden` field ignores `focus()` silently — and every focus call checks that focus
    landed and retries (`holdTextFocus`, `src/app/feedback/am-ort/text-focus-hold.ts`).
    Incident: admin feedback #490 (2026-12-19) — after Alt+click the box was typeable only once the
    screenshot was done: both focus calls hit the hidden first frame, and the only later one came
    with the screenshot seed (`applySeed`). #487 added the hold but never checked that focus landed.

12. **Wide windows are a supported case: ultrawide monitors (21:9, 32:9) and one window over
    several monitors.** The usual window stays the main case and keeps every pixel; the rest only
    applies once somebody makes the window that wide (owner, 2026-12-31). Shared rule with the app:
    StarUI `docs/DESIGN-RULES.md` section 8. Tokens: `src/app/core/_screen-span.scss`.
    - The scenery (sky, scene, scrims) fills the window. The interface stands on **one** monitor while the
      window spans several: `core/screen-span.ts` reads the bezels from `window.screen` and sets
      `--sc-span-l` / `--sc-span-r` on `<html>` (0 otherwise). `body` pads by them, so everything in flow follows.
    - **A `position: fixed` element counts them itself:** `right: calc(X + var(--sc-span-r, 0px))`,
      `left: calc(X + var(--sc-span-l, 0px))`, centred `left: var(--sc-mid, 50%)`, a full-window dialog
      layer pads by both. Toasts get it from `--sc-toast-end`.
    - **A stage is sized with `--sc-su`** (1 % of the picture, at most 2.35 times as wide as the window is high;
      `--sc-cu` inside a size container), never with plain `vw` / `cqw`, and places its parts from the
      centre: `calc(50% + n * var(--sc-cu))`. The camera world does the same in `sceneFrame()`
      (`shell/scene/scene.model.ts`). `--sc-vw` is 1 % of the interface's monitor.
    - Look at a new or changed stage, overlay or fixed element at 1920 × 950, 3440 × 1300, 5120 × 1300 and
      3840 × 950 with a 1920 px wide `screen` (Playwright: `viewport` + `screen`).
    Incident: on `/verse` everything grew with the width alone, so at 32:9 News and Patches slid into the big
    planet, the Galerie into the sun, and "Mehr im Verse" stood there in twice the title's weight.

## Checks

- `npm run check:design` — report-only drift scan of `src/app`, `src/styles.scss` and the uploader
  (radius off the scale, sub-13px type, raw hex colours, padding/margin/gap px off the 4px grid,
  `var(--x)` with no definition anywhere; lines with `ds-new`/`ds-ok`, `color-literal-ok` are skipped).
  It prints counts, undefined tokens and the top files and exits 0. Baseline and top drift files:
  STYLEGUIDE appendix (2026-11-29: web radius 458 · font 219 · hex 726 · spacing 1890 · undefined 67).
- Prebuild guards that fail the build: `check-legacy-actions`, `check-native-ui`, `check-raw-errors`,
  `check-overlay-sizes`, `check-brand-upstream` (see STYLEGUIDE section 17).
- `scripts/check-brand-upstream.mjs` (prebuild) — the vendored `vc-mark.svg` must
  match the desktop app (fails) and should match StarUI (notice only until StarUI
  carries the current mark).
- Full cross-surface inventory: StarUI `npm run inventory`.

## State 2026-11-29

- StarUI `main` now carries `docs/CATALOG.md`, `docs/DESIGN-RULES.md`, `catalog/catalog.json` and
  `lib/scale.experimental.css`; the installed `@starorga/star-ui` is still 0.2.0 without them — bump it to read
  them from `node_modules`.
- The web owns four experimental catalog entries (`web.actions`, `web.token-aliases`, `web.admin-layout`,
  `core.brand.marks`) plus `components.tabs`. Page header, page frame, popup, section rail, share button, toasts
  and skeleton are web-only and **not yet registered** — candidates for `web.*` entries (STYLEGUIDE section 16).
- Shared since the last revision of this file: one `sc-page-header` on Codex, Hangar, admin and legal pages;
  fragment landing and Back/Forward scroll restore (`core/fragment-scroll.ts`); `closeBeside` info popups.

## Scope notes (2026-12-31)

- Verse, Codex/HQ and the page frame are live for everyone since 2026-12-31 (#565):
  no switch, `sc.beta` no longer counts for them. The web look is changed there.
- A new area or a rebuild starts in beta again (`src/app/core/beta.service.ts` says how an area enters
  and leaves). In beta now: only `feedback` ("Feedback am Ort", staff).
- The old views (old topbar, Verse News list as `/verse`) still exist as the fallback of the PostHog kill
  switch `beta-<area>` = false. Leave them as they are.
- **Leave the ship detail page alone for now**, classic and holo.
- Admin pages: unnest box-in-box layouts (phase 2).
- Tabs are being reworked in parallel; align them after that lands.
