# Verse Companion Web — Style Guide

The single readable description of how Verse Companion Web looks and behaves. It is derived from
the code, not invented: every entry names its source file. **When this guide and the code
disagree, the code wins — then fix the guide.** (Last reconciled with the code on 2026-11-29,
v0.302.5.)

Audience: whoever builds UI here, and whoever carries the look into the Verse Companion desktop /
mobile app and into StarUI (`@starorga/star-ui`). Each section says what is **StarUI** (shared,
exists there), what is **web-only** (registered in the StarUI catalog as `web.*`, status
experimental) and what is **local** (a deliberate look, `ds-ok`).

How the process works (pragmas `ds-new` / `ds-ok`, promotion to StarUI, scope notes):
[`.claude/deep-knowledge/design-system.md`](../../.claude/deep-knowledge/design-system.md).
Hard rules for code: root [`CLAUDE.md`](../../CLAUDE.md) "Key Rules". StarUI side:
`node_modules/@starorga/star-ui/docs/` (`STYLEGUIDE.md` for the desktop app; the newer `CATALOG.md` /
`DESIGN-RULES.md` are on StarUI `main`, not yet in the installed 0.2.0 copy).

## Contents

1. [Principles](#1-principles)
2. [Brand](#2-brand)
3. [Colour](#3-colour)
4. [Typography](#4-typography)
5. [Spacing, density and the page frame](#5-spacing-density-and-the-page-frame)
6. [Radius](#6-radius)
7. [Elevation and surfaces](#7-elevation-and-surfaces)
8. [Motion](#8-motion)
9. [Focus, keyboard and touch](#9-focus-keyboard-and-touch)
10. [Components](#10-components)
11. [Layout patterns](#11-layout-patterns)
12. [States: loading, empty, error](#12-states-loading-empty-error)
13. [i18n rules](#13-i18n-rules)
14. [Accessibility rules](#14-accessibility-rules)
15. [Navigation: anchors, not buttons](#15-navigation-anchors-not-buttons)
16. [StarUI bridge](#16-starui-bridge)
17. [Guards and how to check](#17-guards-and-how-to-check)
18. [Appendix: drift counts and known gaps](#appendix-drift-counts-and-known-gaps)

---

## 1. Principles

- **Dark only.** `color-scheme: dark`; the app has one theme (`src/styles.scss` `:root`). Surfaces are
  deep blue-teal, the accent is cyan, text is cool grey-white.
- **Dense, then scaled for touch.** The type scale is deliberately small (15px body). The touch
  baseline (`@media (pointer: coarse)`) raises text floor, input size and hit areas instead of
  designing a second layout (section 9).
- **Colour carries meaning, words do not.** Cyan = everything a viewer may use; copper = collaborator
  surfaces; red `hot` = admin only; red `danger` = error or destructive; amber = a worse comparison or a
  warning. No visible "Admin only" labels (section 3.2).
- **One of each.** One action control (`scAction`), one page header (`sc-page-header`), one popup
  scaffold (`sc-popup`), one select (`sc-select`), one tooltip (`scTooltip`), one confirm service.
  A second dialect of any of these is drift.
- **Look it up, then build, then declare.** Catalog entry or token first; new or off-scale things
  are welcome but carry `ds-new: <reason>` (StarUI candidate) or `ds-ok: <reason>` (deliberate local
  look) and are named in the PR.
- **Scope of look changes:** the live view (Verse, Codex/HQ and the page frame left beta on 2026-12-31), never the
  old fallback views; the ship detail page (`/codex/ship/<className>`,
  `/codex/vehicle/...`) is off limits for look changes (scope note 2026-11-21).

---

## 2. Brand

| Asset | File | Notes |
|---|---|---|
| Product mark `vc-mark` | [`public/icons/brand/vc-mark.svg`](../../public/icons/brand/vc-mark.svg) | **Master**, vendored byte-for-byte from the desktop app's `app-icon-taskbar.svg`. Used unchanged at every size (tab, PWA, header, boot splash, extension). `check-brand-upstream.mjs` (prebuild) fails if it drifts from the app. |
| Mono / tray variants | `vc-mark-mono.svg`, `vc-mark-tray.svg`, `vc-monochrome-512.png` | Generated (`npm run gen:brand-icons`, verified by `check:brand-icons`). Do not hand-edit. |
| PWA / OS rasters | `vc-96/192/512.png`, `vc-maskable-512.png`, `vc-apple-touch-180.png`, `vc-og-1200x630.png` | Generated. Filenames are cache-busting: a changed icon gets a new name. |
| Sibling marks | `uploader-mark*.svg`, `starscape-mark*.svg` | The master plus a badge (arrow = Data Uploader, monitor = Starscape). All three share the **same cyan**: hue is not a product differentiator because the desktop tray uses hue for *state*. |
| Animated app logo | [`public/brand/app-logo.svg`](../../public/brand/app-logo.svg) via [`<sc-app-logo>`](../../src/app/shared/app-logo/app-logo.component.ts) | Always round (masked to a circle, never an oval). `size` is a CSS length, default `1em`. |
| Product name | [`src/brand.json`](../../src/brand.json) → [`src/app/core/brand.ts`](../../src/app/core/brand.ts) | `BRAND_NAME` / `BRAND_HOST` / `BRAND_INITIALS`. Change only with `node scripts/apply-brand.mjs`. Never hardcode the name in a component. |

Full generation rules: [`public/icons/brand/README.md`](../../public/icons/brand/README.md).

**StarUI mapping:** `core.brand.logo` (stable; the web and the app each still carry a diverged copy
of the wordmark, StarUI must take over the current one), `core.brand.app-icon` (stable),
`core.brand.marks` (**experimental, home: web** — the product marks live here and move to StarUI
`assets/brand/marks/` next), `core.logo-animations` (stable, app).

Do / Don't
- Do use the mark unchanged; use the cyan family. Don't redraw a "compact" small-size mark — an earlier
  version did and the browser tab looked like another product than the taskbar icon (feedback #344).
- Don't colour a product mark red/amber to tell products apart; hue means state.

---

## 3. Colour

Source: StarUI [`lib/design-tokens.css`](../../node_modules/@starorga/star-ui/lib/design-tokens.css)
(core layer), aliased as `--sc-*` in [`src/styles.scss`](../../src/styles.scss) `:root`. Components
reference the `--sc-*` alias, never the StarUI name and never a literal.

### 3.1 Core tokens

| Role | Web token | → StarUI token | Value |
|---|---|---|---|
| Page background | `--sc-bg-0` | `--surface-canvas` | `#0d2635` |
| Card / panel | `--sc-bg-1` | `--surface-panel` | `#123246` |
| Alternate panel | `--sc-bg-2` | `--surface-canvas-alt` | `#103246` |
| Emphasised panel | `--sc-bg-3` | `--surface-panel-strong` | `#164664` |
| Text | `--sc-fg-0` | `--text-primary` | `#e8ebed` |
| Secondary text | `--sc-fg-1` | `--text-secondary` | `#9fb3c8` |
| De-emphasised text, placeholders | `--sc-fg-2` | `--text-tertiary` | `#84a0b6` (AA: 5.71:1 on canvas, 4.89:1 on panel) |
| Accent (interactive, links, focus) | `--sc-accent` | `--accent-primary` | `#52c1e6` |
| Success | `--sc-success` | `--status-success` | `#5fd698` |
| Warning / worse comparison | `--sc-warning` | `--accent-warning` | `#f0c27b` |
| Danger (text, icons on dark) | `--sc-danger` | `--accent-danger-light` | `#ff8282` |
| Hot (admin only) | `--sc-accent-hot` | `--accent-hot` | `#ff5722` |
| Collab (admin + collaborator) | `--sc-accent-collab` | web-only | `#c27a5a` (muted copper) |
| Hairline border | `--sc-border` | `--border-subtle` | `rgba(82,193,230,.18)` |
| Glow | `--sc-glow` | `--shadow-glow` | `0 0 16px rgba(82,193,230,.25)` |

StarUI also offers `--border-default` (.30), `--border-strong` (.45), `--accent-strong`, `--accent-gold*`
(`--holo-gold` aliases gold for the holotable) and the category colours `--cat-*` (`--sc-area-movement`
uses `--cat-ai`). The RGB triplets (`--accent-primary-rgb`, `--status-success-rgb`, …) exist for
`rgba(var(--…-rgb), a)`.

`--accent-danger` (`#c0392b`) reaches only 2.87:1 on canvas: fills and large surfaces only. Text and
icons use `--sc-danger` (the light variant).

### 3.2 Meaning rules (binding)

1. **Two colours mark elevated access, never words.** `--sc-accent-hot` = admin-only surfaces (admin
   nav links, admin feedback FAB, Admin hub entry). `--sc-accent-collab` = surfaces an admin **and** a
   collaborator see but a plain viewer never does (Data Uploader, "Ansehen als", the beta switch, the
   apps-menu uploader entry). `--sc-accent` = everything a viewer may use, including the public Starscape
   App download. Inside a group box of one colour, entries of a wider audience keep the wider colour.
2. **No visible "Nur Admin" / "Nur Admin & Collaborator" text.** The words stay as `.sc-sr-only` text
   and/or `[scTooltip]`, never as a visible badge, tag or eyebrow.
3. **`--sc-danger` is reserved for errors and destructive actions.** A **worse comparison value** (a
   negative delta, a weaker axis) uses `--sc-warning`; a comparison is not an error. Green inside the
   same tile means "better".
4. **Foreign brands are the one exception.** A third-party mark (YouTube, Spectrum) appears as its
   unaltered logo in its own colours ([`news/channel-icons.ts`](../../src/app/news/channel-icons.ts)); its
   label, border, badges and hover stay on app tokens, and a brand colour never becomes a state token.
5. **A popup's rail colour is the kind, never the consequence.** All kinds share `--sc-accent`; an area
   may set `--sc-popup-rail`, but never to hot / collab / danger / warning. A delete shows danger only on
   its own `scAction tone="danger"` button.
6. **Mission/area hues are quiet and always paired with a symbol** (`--sc-mission-*`, `--sc-area-*`,
   `--sc-int-*`); never red for "all", never the warning colour. `--sc-area-offensive` is a holo red,
   never `--sc-accent-hot` (admin) nor `--sc-danger` (errors).

### 3.3 Data-viz and domain tokens (web-only)

`--sc-offense` (orange, weapons/physical damage), `--sc-idle` / `--sc-idle-bg` (open loadout position),
`--sc-warn` (`#e8a33d`, alias older components used with a fallback), holotable `--sc-holo`,
`--sc-holo-hi`, `--sc-holo-select` (`#7dff9c`, the one selection colour, mirrors `HOLO_SELECT` in
[`codex/holo-look.ts`](../../src/app/codex/holo-look.ts)), `--sc-area-*`, `--sc-mission-*`, `--sc-int-*`.
These are domain colours of the Codex and have no StarUI counterpart; promote only when the app needs
the same.

### 3.4 Don't

- Don't write a raw hex in a component (674+ today — see appendix); use a token or declare
  `color-literal-ok:` / `ds-ok:`.
- Don't use `--sc-danger` for a negative number in a comparison; use `--sc-warning`.
- Don't write `rgba(0,0,0,…)` for shadows/scrims: mix `--sc-depth` (`color-mix(in srgb, var(--sc-depth) 45%, transparent)`).
- Don't use `var(--sc-fg)`: that token does not exist (use `--sc-fg-0`).

StarUI: `core.tokens` (stable), `web.token-aliases` (experimental, home web).

---

## 4. Typography

Families (StarUI `core.fonts`, stable; imported once through StarUI's `design-tokens.css`, the single font
source — `index.html` carries no second link):

| Role | Token | Family |
|---|---|---|
| Body, UI text | `--sc-font-body` | Inter |
| Display: headings, eyebrows, primary action, uppercase labels | `--sc-font-display` | Orbitron |
| Data, numbers, class names | `--font-monospace` | Share Tech Mono |
| Handwritten accent (StarUI only, not used on the web) | `--font-handwritten-accent` | Caveat |

Base ([`styles.scss`](../../src/styles.scss) `html, body`): 15px, `line-height: 1.5`, antialiased. With the
live page frame on, the root grows with window **height** (`clamp(16px, 100vh / 90, 32px)`) and body is
`0.9375rem`, so every `rem` token scales on tall screens; phones stay at 16px. Use `rem` for UI sizes.

`h1`–`h4`: display face, `letter-spacing: .04em`, `margin: 0 0 .6em`. `h1` breaks long words
(`overflow-wrap`); a known long title carries a soft hyphen in its translation.

**Where the uppercase display face is used** (and only there): primary `scAction` (`.05em`),
`.sc-pill` (`.08em`), `.sc-kind-tag` (`.1em`), page-header eyebrow (`.14em`, accent colour), section
eyebrows. Body copy, secondary actions and table text are never uppercase.

**Size scale.** There is no `--sc-font-*` scale in the web yet; sizes are `rem` literals. The StarUI
experimental scale (`--ds-font-sm/md/lg/xl/2xl` = 13/14/16/20/26px,
`lib/scale.experimental.css` on StarUI `main`, not in the installed 0.2.0) is the
target. Body 15px sits between md and lg; keep new UI text on 13 / 14 / 16 / 20 / 26.

**The 13px floor.** Rule: UI text is ≥ 13px; smaller only for a non-text mark (badge count, keycap)
with `ds-ok`. Mechanism for the dense legacy scale: `font-size: max(<design rem>, var(--sc-fs-floor))`.
`--sc-fs-floor` is `0px` with a mouse (design size wins) and `12px` on `pointer: coarse`. **Reality:**
219 declarations are still below 13px (appendix); new code must not add to them. The shared labels
(page-header eyebrow and breadcrumb, the hero eyebrow, the secondary `scAction`, `sc-segmented`) keep
their rem size and take the floor as a second argument:
`max(0.82rem, var(--sc-fs-label-min, var(--sc-fs-ui-min)), var(--sc-fs-floor))`, so they are 13px at the
classic shell's 15px root and 13.12px in the live shell. `--sc-fs-label-min` is set in one place only:
`html[data-sc-ship-freeze]` switches the floor off while the ship detail page is frozen. Text fields use
`max(1em, var(--sc-fs-input))` (16px on touch) so iOS Safari does not zoom.

Do / Don't
- Do let the page-header's `<h1>` be the only `h1`; `level="2"` keeps the h1 *look* with an h2 outline.
- Don't set a title size per page (the legal pages each hand-built an h1 with differing size and offset,
  fixed in 4de47dc19); use `sc-page-header`.
- Don't use the technical class name as a title or subtitle: it is a small mono chip
  ([`sc-class-chip`](../../src/app/shared/class-chip/class-chip.component.ts)).

---

## 5. Spacing, density and the page frame

### 5.1 Spacing scale

The rule is **4px steps**. Tokens ([`styles.scss`](../../src/styles.scss) "SHELL TOKENS"):

| Token | px | Use |
|---|---|---|
| `--sc-space-1` | 4 | tight pair: label over its value, chip to chip, icon to its text |
| `--sc-space-2` | 8 | items of one group; a group head to its items |
| `--sc-space-3` | 12 | blocks inside a card; the card's own padding |
| `--sc-space-4` | 16 | between two groups |
| `--sc-space-5` | 24 | section gaps |
| `--sc-space-6` | 32 | page-level gaps (`--sc-gap-head` on content pages) |
| `--sc-space-7` / `-8` | 48 / 64 | rare, hero spacing |

Pick the step for the **role**, not the pixel. StarUI's experimental `--ds-space-1…6` (4/8/12/16/24/32)
is the same grid; promotion to StarUI counts steps per role, not equal pixel values.

### 5.2 Density scale (container padding)

`--sc-pad-1` (top-level surface: card, panel, page shell) / `--sc-pad-2` (a section inside) / `--sc-pad-3`
(a leaf: bubble, chip strip), with `--sc-gap-1/2/3` as sibling rhythm. Desktop 20/12/10 and 16/10/8;
≤ 720px 14/10/8 and 12/8/6; ≤ 480px 12/8/6 and 10/8/6. A component says **which level** it is; the
breakpoints decide the pixels. Reason: four nested paddings ate a third of a 375px screen ("Ränder in
Rändern in Rändern", feedback 3bc01a3d). Don't nest a card inside a card; unnest in the live view.

### 5.3 The page frame

Only the shell's `.content` (and the public layout's) sizes a page. A routed page **never** sets
`max-width`, a centring margin or side/top padding on its root — that is how pages drifted into eight
widths (620…1180px).

| Token | Meaning |
|---|---|
| `--sc-page-max` | The frame: 1280px up to 1920 viewport, grows to 1600px at 2560 (`clamp(1280px, 50vw + 320px, 1600px)`) |
| `--sc-page-gutter` | Side padding: 28px; 16px ≤ 720px; 12px ≤ 400px |
| `--sc-measure` | Running text line length, `70ch` |
| `--sc-content-narrow` | Narrower column inside the frame (forms), `56rem` |
| `--sc-page-lead` | 11px optical head room for a page that opens on a hard edge (card border, hero) instead of an `<h1>`; a page that opens on a heading must **not** use it |

**Live frame** (an element carries `data-layout`): exactly two widths, margin `--sc-rand =
clamp(16px, 2.5vw, 64px)` (16px on phones). **A** = the stage (100% − 2·Rand): only a stage hub's first,
unscrolled view (`/verse`, `/codex`, `/hq`, `/admin/hub`, auth stages). **B** = `--sc-b-w =
min(100% − 2·Rand, max(80rem, 67vw), 200vh)`: every other page and every section below a stage; the
docked subheader (`--sc-dock-w`) is B. Running text inside B caps at `--sc-measure`. The `.sc-frame`
grid exposes named tracks (`.sc-track-full | -stage | -narrow | -measure | -page`); `.sc-stage-a` and
`.sc-below-stage` place content inside a stage hub. `--sc-gap-head` (bar → first line) is one value per
page type: cinematic 0, content/plain `--sc-space-6` (5 on phones), tool/overlay `--sc-space-5` (4).

**Wide windows** (ultrawide, one window over several monitors): `--sc-span-l` / `-r` are the insets of the
interface's monitor (0 in a normal window), `--sc-vw` 1 % of it, `--sc-mid` the `left` of a centred fixed element,
`--sc-su` / `--sc-cu` the stage unit (`min(1vw, 2.35vh)`). Rule 12 in `.claude/deep-knowledge/design-system.md`.

What reads better narrower limits **itself** inside the frame: running text takes `--sc-measure`; a
page of text cards uses `.sc-card-page` (one column, two from 900px; non-card children and `.wide`
span the row); a dialog-like card keeps its own `max-width`.

Do / Don't
- Don't `max-width` + `margin: auto` a page root. Don't add `padding-top` for the first heading
  (the bar gap comes from `--sc-gap-head`).
- Don't hand-pick 6/7/9/10px gaps; use a `--sc-space-*` step (the holotable follows this since #386).

---

## 6. Radius

Scale: **2 / 4 / 8 / pill** (StarUI `core.scale`, experimental: `--ds-radius-xs/sm/md/pill`; today's
StarUI `--radius-sm/md/lg/xl` top out at 4px, desktop only).

| Radius | Use in the web |
|---|---|
| 2px | small controls, chips, inputs on dense surfaces (`--holo-r-xs`) |
| 4px | primary action, `.sc-input`, holotable (`--holo-r`), dense list items |
| 8px | `.sc-card`, detail facts, large surfaces, dialogs, the Analyse cards (one card radius, #408) |
| pill (`999px`) | secondary action, `.sc-pill`, `.sc-kind-tag`, segmented control, toggles |
| `50%` | round marks, avatars, the logo |

Known off-scale values in the **central** styles (found by the scanner, no pragma yet):
tertiary action `7px` ([`styles.scss`](../../src/styles.scss) `.sc-action--tertiary`), subheader
`--sc-sub-radius: 5px`, one `border-radius: 5px` in the loading system. They are candidates for
`ds-ok` or snapping to 4/8 in the live view.

Do / Don't
- Do snap an off-scale radius to the next step (fixed repeatedly: 10px → 8px skeleton fallback
  10fd43e9c; news/patch cards d326561bb; index/keybinds/FPS f4a88a17a).
- Don't give two neighbouring boxes two radii (loadout boxes 4px beside Analyse cards 8px, #408 fixed
  by sharing 8px; the Holotable's calm mode keeps 0).

---

## 7. Elevation and surfaces

StarUI's rule is "border glows only, no positive-Y drop shadows" (`--shadow-soft/elevated/glow`). The web
follows it for **resting** surfaces (`.sc-card` → `box-shadow: var(--sc-glow)`, hairline `--sc-border`)
and deliberately uses depth for **floating** ones.

| Token | Use |
|---|---|
| `--sc-glow` | resting card glow (= StarUI `--shadow-glow`) |
| `--sc-float-shadow` | floating surfaces: search card, dropdown panel (deep drop + contact shadow) |
| `--sc-lift-shadow` | a docked bar lifted off the page by depth only (no outline) |
| `--sc-sub-shadow` | the subheader's glow + drop |
| `--sc-depth` (`#000`) | the black of every shadow and scrim: mix it, never write `rgba(0,0,0,…)` |
| `--sc-scrim` | the page behind an open floating card dims softly top → bottom |
| `--sc-well` | a recessed field inside a bar (darker than the bar) |
| `--sc-skel-base/-hi/-field-bg` | loading surfaces (section 12) |

Subheader skin "Satinkante": `--sc-sub-h` 60px, `--sc-sub-fill`, `--sc-sub-edge`, `--sc-sub-sheen`,
`--sc-sub-trace-*`, `--sc-sub-focus-glow`. The staged search and the docked subheader are one element in
one skin.

Overlay sizes (one phone breakpoint, 720px; enforced by `check-overlay-sizes.mjs`):

| Tier | Token | Width | For |
|---|---|---|---|
| Menu | `--sc-ov-menu` | 20rem | anchored at its trigger |
| S | `--sc-ov-s` | 28rem | a question, sign-in card |
| M | `--sc-ov-m` | 48rem | a detail dialog |
| Area | `--sc-ov-area` | subheader width B | overlay frame, dossier, tray |
| Toast / Tooltip | `--sc-toast-w` / `--sc-tooltip-w` | 24rem / 18rem | |

Height `--sc-ov-max-h` with inner scroll; below 720px M + Area become a full-screen sheet
(100% × 100dvh, radius 0, safe-area padding). Stacking: `.cdk-overlay-container` 1500 (above the feedback
panel 1400 and bundle popups 1200); in browsers with the Popover API CDK overlays sit in the top layer.

---

## 8. Motion

One motion vocabulary; durations/easings are tokens.

| Token | Value | Use |
|---|---|---|
| `--sc-t-fast` (= `--holo-t-fast`) | 160ms | hover, colour, focus, press, every leave |
| `--sc-t-base` (= `--holo-t-base`) | 280ms | popovers, inspector card, tiles, view swap, rail collapse |
| `--sc-t-slow` | 420ms | longer settle |
| `--holo-t-slow` | 900ms | arrival choreography only (scan, materialise) |
| `--sc-e-out` (= `--holo-e-out`) | `cubic-bezier(.2,.7,.2,1)` | what arrives or settles |
| `--sc-e-io` (= `--holo-e-io`) | `cubic-bezier(.65,0,.35,1)` | moves between two states, every leave |
| `--holo-rise` | 6px | the one entrance distance |
| `--sc-reveal-ms` / `--sc-snap-ms` | 260ms / 420ms | card reveal (`.sc-reveal`) / snap |
| `--sc-bar-hide-ms` | 250ms (0 with reduced motion) | header auto-hide |
| `--sc-skel-step` / `--sc-skel-cap` / `--sc-wait` | 55ms / 6 / 2.2s | skeleton stagger, capped; one build-up cycle |

**Entry motion.** A page opts in with [`[scEntry]="'<kind>'"`](../../src/app/shared/entry-motion/entry-motion.ts)
(`cine` first open of a page kind, `quick` every later open at a third of the time, `still` under reduced
motion); children take class `ce` and `--ce: n` (focus order). Camera-world pages use
[`page-motion.styles.ts`](../../src/app/shared/page-motion/page-motion.styles.ts): `.pm-rise` (card rises
with a light edge), `.pm-pop` (list row), `.pm-glide` (rail icon), `.pm-scan` (headline scan), active only
under `.pm-on`. Generic: `.sc-enter` / `.sc-enter-stagger`, `.sc-reveal`. Popups use the popup-motion
(`pm-out` 160ms collapse). Only `transform` / `opacity` / `filter` / `clip-path` animate.

**Reduced motion** is honoured everywhere an animation exists: skeleton shimmer stands still, spinners
slow to 2.4s, bar hide is instant, entry becomes one short fade, page motion shrinks to a 200ms fade.
A new animation ships with its `prefers-reduced-motion` branch.

**Background motion** (endless loops nobody waits for) runs while the page can be seen, focus or not, and
stands still when it is hidden; the reader can also stop it whenever the window loses the focus (Settings,
"Animations"). A new background loop asks [`AmbientMotionService`](../../src/app/core/ambient-motion.service.ts)
(`running()` / `onChange`), never `blur` or `document.hasFocus()`, and picks up without a time jump.

**One browser is slow: reduce there only.** Opera draws some background elements with less detail
([`opera-mode.ts`](../../src/app/core/opera-mode.ts): token `OPERA_MODE`, `html[data-sc-opera]`), and the
settings tell its users so (`/settings`, "Animations"). Never lower the picture for everybody because of one
browser, and never take a function away. What is reduced: `docs/performance-plan.md`, section 10.

Do / Don't
- Do animate transform/opacity only; stagger by index with a cap (an uncapped 24th tile waited 1.4s and
  looked stuck).
- Don't write a new bare `0.3s ease` — use `--sc-t-*` / `--sc-e-*`. (`.sc-action` still carries
  `0.15s ease` literals — candidate to move onto the tokens.)

---

## 9. Focus, keyboard and touch

**Focus ring — keyboard only, on text fields too.** `:focus-visible` draws `box-shadow:
var(--sc-focus-ring)` (cyan 1px + soft glow; outline stays `transparent` so forced-colors still draws
one). Variants: `--sc-focus-ring-inset`, `--sc-focus-ring-hot` (admin surfaces), `--sc-tab-ring` (wrapper
of a bare input). A browser matches `:focus-visible` on a clicked text field, so
`:root:not([data-sc-tabbing])` blanks the ring tokens on a focused text field until Tab moves focus
([`core/focus-modality.ts`](../../src/app/core/focus-modality.ts) sets `<html data-sc-tabbing>`). A clicked
field only recolours the border it already has.
- A focus rule draws a ring only as `var(--sc-focus-ring…)`, never a hard-coded `box-shadow` ring/glow.
- A wrapper never rings on `:focus-within`; it rings on `:has(input:focus-visible)` with `--sc-tab-ring`.
- A dialog container (`.sc-dialog`, `tabindex="-1"`) shows no ring; the controls inside do.
- StarUI's equivalent token is `--keyboard-focus-glow` (a 2px + 5px double ring); the web keeps its
  thinner cyan ring (`ds-ok`, registered under `web.token-aliases`).

**Keyboard.** Every flow is keyboard-operable. Dialogs: `[scDialog]` (focus in, Tab trap via CDK anchors,
Escape, focus return; Escape is read from the host so an inner widget that consumed it, like an open
`sc-select`, wins). Popovers: `[scPopoverDismiss]` (Escape and outside click close a trigger + popover
pair, focus back to the trigger). Skip link: `.sc-skip-link`. Hotkeys only on essential elements, hinted
by an app-styled `<kbd>` (`--sc-sub-kbd`).

**Touch baseline** (`@media (pointer: coarse)`): `--sc-tap-min` 48px (Material's minimum, so an element
animated from `scale(.994)` is still ≥ 44px mid-flight), `--sc-tap-primary` 52px, `--sc-fs-floor` 12px,
`--sc-fs-input` 16px. Buttons, links, `[role=button|tab|switch|menuitem]` get `min-height/min-width`
(never `height`; inline links inside prose are exempt). Tertiary actions grow to 48×48; pressed feedback
is `transform: scale(.97)`. No hover-only, right-click-only or shortcut-only action without a touch path
(tooltips open on long-press, 500ms).

---

## 10. Components

Convention for each entry: **selector → source → when to use → StarUI mapping**. `web.*` =
registered experimental in the StarUI catalog, home `web`; "local" = deliberate look, `ds-ok`.

### 10.1 Action — `scAction`
[`shared/action/sc-action.directive.ts`](../../src/app/shared/action/sc-action.directive.ts) · CSS block
"ACTION (scAction)" in [`styles.scss`](../../src/styles.scss) · StarUI: **`web.actions`** (experimental).

On a native `<button>` or `<a>` (a navigation stays an anchor). Inputs `tier`, `tone`, `busy`.

| Tier | Look | Rule |
|---|---|---|
| `primary` | 40px, 4px radius, filled, display face uppercase `.05em` | the page's one main step; **at most one per page/dialog** |
| `secondary` (default) | 36px pill, 1px border, 9% tint, soft glow | every further real action |
| `tertiary` | 32px icon square, hover tint | icon only; `aria-label` **and** `[scTooltip]` mandatory |

| Tone | Meaning |
|---|---|
| default | cyan accent |
| `hot` | elevated access (admin) |
| `danger` | destructive |

`[busy]="true"` shows a ring, sets `aria-busy`, blocks clicks; `.is-done` is the caller-set confirmation
moment. Icon slot: a child `svg.sc-action-icon` (24-unit viewBox, the glyphs of
[`item-path/path-icons.ts`](../../src/app/shared/item-path/path-icons.ts) — the one icon family). Touch:
secondary 48px, primary 52px, tertiary 48×48.

Not actions, so not `scAction`: filter chips, steppers (−/+), tabs, navigation links, segment switches.
Bespoke designed controls (stage CTAs, holo controls, the quick-search row CTA) keep their own classes.

Do / Don't
- Do use `secondary` for an error-card retry (3a9116a85 replaced bespoke danger-outlined retry buttons).
  Known leftover: the retry in `news-list.component.ts` is still a bespoke `.retry` button.
- Don't ship two `primary` actions in one dialog; don't reintroduce `.sc-btn` / `.btn` / `.link-btn`
  (`check-legacy-actions.mjs` fails the build).
- Don't make an icon-only button without tooltip + aria-label.

### 10.2 Page header — `<sc-page-header>`
[`shared/page-header/`](../../src/app/shared/page-header/page-header.component.ts) · web-only (no StarUI entry yet).

Opens every Codex, Hangar, admin and legal page: real-anchor crumbs, eyebrow (accent, display, uppercase
`.14em`), the page's **only `<h1>`**, subtitle (`--sc-measure`), slots `phAside` / `phActions` / `phTitle`.
`level="2"` keeps the h1 look with an h2 outline. A detail page's parent crumb comes from `originCrumb()`
([`NavOriginService`](../../src/app/shared/page-header/nav-origin.service.ts)) so it leads back to where
the reader came from (index with filters, FPS list, the ship), never a hard-wired "← Zurück". A page whose
title lives in its own stage passes no `title`, only crumbs and `rememberAs`. On phones in the live shell
the crumbs are hidden (the subheader's route line carries them).

Do / Don't: don't hand-build a `.head` / `.kb-head` / `.crumbrow` / `.top-row` (that was the state before
2026-10-07, back link in three positions and four wordings; legal and admin pages followed in
4de47dc19 / f64220439).

### 10.3 Cards — `.sc-card`, `.sc-card-page`, detail blocks
Global classes in [`styles.scss`](../../src/styles.scss) · web-only.

`.sc-card`: gradient `--sc-bg-2` → `--sc-bg-1`, hairline border, **8px radius**, `--sc-pad-1`, `--sc-glow`.
`.sc-card-page`: grid of text cards (1 col, 2 from 900px). Detail-page shape: `.sc-detail-hero`
(art | name + key facts), `.sc-detail-block` (section), `.sc-detail-facts` / `.sc-detail-fact`
(`--sc-fg-2` label, display-face value), `.sc-kind-tag`, `.sc-pill` (`.live | .ptu | .eptu | .tech` status
pills on success / warning / hot / accent). Don't nest a card in a card.

### 10.4 Popup — `<sc-popup>` + `[scDialog]` + `ScConfirmService`
[`shared/popup/`](../../src/app/shared/popup/sc-popup.component.ts),
[`shared/dialog/`](../../src/app/shared/dialog/sc-confirm.service.ts) · web-only (`components.dropdown`
covers only the desktop dropdown).

`<sc-popup>` is the ONE scaffold. Kinds: `menu | panel | dialog | large | notice`; sizes `menu | s | m |
area | fill`; access `admin | collab | null` (role colour on the top edge). A coloured left rail (46px;
36px for menu + notice) carries the popup's symbol and the vertical eyebrow; title + header tools + ✕ in
the head row; only the body scrolls; footer actions left in reading order (primary first), status text
right. A light popout (non-modal panel at its trigger) shows only the 3px accent edge.

Closing rules:
- A **modal that holds input** (form, `confirm()` / `prompt()`) closes only through its own X / Abbrechen /
  Escape — never on a scrim click (work would be lost).
- An **info window without input** (component window, item detail, craft calculator, news detail, log)
  passes `[closeBeside]="true"` and closes on a plain left click on the scrim, but **not within the
  `SC_POPUP_BESIDE_MARGIN` (20px)** safety margin around its frame, so a near miss keeps it open (#406).
- A lightbox without a close button, a menu/popover and the quick-search palette close on a click beside.

`ScConfirmService` (`confirm()` / `prompt()`, `tone: 'danger'` for destructive; one dialog at a time; a
confirm over an open dialog gets a transparent backdrop so the page dims once). Any dialog-like element
gets `[scDialog]`. `check-native-ui.mjs` fails the build on `window.confirm/prompt/alert`.

### 10.5 Tooltip — `[scTooltip]`
[`shared/tooltip/`](../../src/app/shared/tooltip/sc-tooltip.directive.ts) · StarUI: `components.tooltips`
(stable, desktop CSS; the web's directive is the behaviour layer, "Web Component candidate").

Tiers: `info` (default; the element is understandable without it) opens after
`SC_TOOLTIP_INFO_DELAY` 1500ms; `label` (the tooltip IS the element's name, or explains a disabled state
or a truncated value) after `SC_TOOLTIP_LABEL_DELAY` 500ms, but on an action (a button or link it only
names: a FAB, ✕, ★) after the long 1500ms; `value` is always 500ms, for a button or link that is a data
mark (star, paint chip, story bar); `help` (explicit "i" / "?" icons) opens on click only. Once one has closed, the next opens instantly within 300ms (shared
skip window; a short one does not do that for an action). Hoverable (WCAG 1.4.13, 150ms grace), keyboard focus opens instantly,
touch long-press 500ms, Escape closes. Placement `above | below | caption`. Never a native `title`
(`check-native-ui.mjs`). For explanation that would otherwise be a paragraph: `<sc-hint-tip>` (a small
"i", sentence also in the DOM as hidden text) or `<sc-info-note>` (folds a paragraph away). Status,
data-gap, warning and error lines stay visible text.

### 10.6 Select — `<sc-select>`
[`shared/sc-select.component.ts`](../../src/app/shared/sc-select.component.ts) · StarUI: `components.dropdown`
(experimental, home app — the web version follows the same behaviour doc `desktop-dropdown-behavior.md`).

A `button[role=combobox]` + `ul[role=listbox]` the page owns and paints (a native `<select>` opens an OS
menu no CSS reaches — feedback fd58a5eb). Options carry `labelKey` (i18n); `aria-activedescendant`, arrows
/ Home / End / Enter / Space / Escape, type-to-jump. Uniform per menu. Never a native `<select>` (build
guard).

### 10.7 Segmented control
[`shared/segmented-control.component.ts`](../../src/app/shared/segmented-control.component.ts) · StarUI:
`components.tabs` (experimental, home web — **being reworked in parallel; align after that lands**).

One row of mutually exclusive choices in one pill. **Buttons** mode = WAI-ARIA radio group with roving
tabindex; **Links** mode (`option.link`) renders real anchors for URL state (`aria-current`, no roving
tabindex). Segments never wrap, so the height cannot change when a label does. Extracted from the
telemetry time-range picker so there is one "pick exactly one" look instead of a chip-bar dialect per page
(feedback 1f78e57f).

### 10.8 Tabs, chips, steppers, tri-state
- **Tabs** — live shell (`role="tab"` in the codex detail shell and holotable); align to the catalog entry
  `components.tabs` once the parallel rework lands.
- **Filter chips** — page-local today (no shared component); not `scAction`. A chip that navigates is an
  anchor. A candidate for a shared `ds-new` component.
- **Stepper** — [`<sc-qty-stepper>`](../../src/app/shared/qty-stepper/qty-stepper.component.ts): − value +,
  `role="group"`, buttons with aria-label and tooltip, 30px mouse / 48px touch; `valueChange` emits the new
  clamped value, buttons disable at the bounds.
- **Tri-state** — [`<sc-tristate>`](../../src/app/shared/tristate/sc-tristate.component.ts): `ring` or
  `checkbox`, `role="checkbox"` with `aria-checked="mixed"` for partial; reports the click, the host owns
  the model.
- **Step** — [`<sc-step>`](../../src/app/shared/step/sc-step.component.ts): the one HQ step (kind icon =
  map shape, verb, label, state, optional undo).
- **Class chip** — [`<sc-class-chip>`](../../src/app/shared/class-chip/class-chip.component.ts): technical
  class name as a small mono chip; `[copyable]="false"` inside a card that is itself a link.
- **Cycle button** — [`<sc-starscape-view-cycle>`](../../src/app/starscape/starscape-view-cycle.component.ts)
  (`ds-new`): one pill in a head's action area that steps through a short set of views (press = next,
  Shift + press / ArrowLeft = back) and shows only the current one plus a step dot per view; the pick
  loads after 400 ms without a further press. For three to five views where a segment row costs too
  much room (gallery, admin feedback #491). Not `scAction` — it filters.
- **Info note / hint tip** — see 10.5.

### 10.9 Section rail
[`shared/section-rail/`](../../src/app/shared/section-rail/section-rail.component.ts) · web-only.

Real links with icon + name; the section in view carries a light bar and `aria-current`. `edge` (default):
slim icons on the left screen edge outside the content column, name slides out on hover/focus; under 1024px
the same links become a compact strip under the header (icon + short name, scrolls sideways) so a phone has
one-tap access and nothing floats under the launcher. `inline`: icons in a column inside a panel. Pure
presentation: the page owns hrefs, scrolling and the active item.

### 10.10 Share button
[`shared/share-button/`](../../src/app/shared/share-button/share-button.component.ts) · web-only.

Sticky on long pages: shares URL + the current section anchor (the last h2/h3 with an `id` above the
reading line) — or a page-registered URL (ship page's Holotisch state) — through the Web Share API, else the
clipboard plus a status toast. Sits bottom-right beside the feedback launcher (`--sc-fab-clear-inline`); on
phones above the bottom bar.

### 10.11 Toasts
[`toast-stack`](../../src/app/shared/toast-stack/toast-stack.ts) (`[scToastSlot]`),
[`star-toast`](../../src/app/shared/star-toast/star-toast.component.ts),
[`undo-toast`](../../src/app/shared/undo-toast/undo-toast.component.ts) · web-only.

One stack: star toast, undo toast and app notice each sit at `--sc-toast-bottom`; a newer toast rides above
the older one (oldest lowest, nearest the launcher). Width `--sc-toast-w`. Hover or focus pauses the
timer. **Undo toast** = deferred commit ("undo send"): the action shows as done at once, the write runs when
the window closes; leaving the page commits it. Toasts are non-blocking and never hold input.

### 10.12 Skeleton and loading
[`<sc-skeleton>`](../../src/app/shared/skeleton/skeleton.component.ts) and the global LADE-MOTION-SYSTEM
(`.sc-skel`, `.sc-skel-field` + `scNeuroField`, `.sc-skel-line`). See section 12.

### 10.13 Inputs
`.sc-input` (4px radius, `--sc-bg-1`, hairline border; focus recolours the border, no second ring) and
`.sc-float-field` (floating label). Always `font-size: max(1em, var(--sc-fs-input))`.

### 10.14 Other shared pieces
[`lightbox`](../../src/app/shared/lightbox/lightbox.component.ts),
[`overlay-frame`](../../src/app/shared/overlay-frame/overlay-frame.component.ts) (area overlay at B),
[`popover`](../../src/app/shared/popover/sc-popover-dismiss.directive.ts),
[`area-symbol`](../../src/app/shared/area-symbol/area-symbol.component.ts),
[`sammlung-strip`](../../src/app/shared/sammlung-strip/sammlung-strip.component.ts),
[`column-menu`](../../src/app/shared/column-menu.component.ts).

---

## 11. Layout patterns

- **Page frame** — section 5.3. One width per page type; the first heading sits on one line.
- **Phones: nothing floats under the feedback launcher.** The launcher is a fixed disc
  (`--sc-fab-size` 56px, `--sc-fab-inset` 24px; 44px/12px on phones) bottom-right.
  - A floating bottom surface (tray, toast, sticky composer, confirmation bar) positions itself with
    `--sc-float-bottom` (inset + safe area), `--sc-fab-clear-inline` (lane + gutter) and
    `--sc-fab-clear-block` (surface bottom edge above the disc). `--sc-fab-lane` is the strip from the
    right edge; never copy a magic number.
  - **One phone bottom lane, owned by the shell** ([`shell/lane/phone-lane.ts`](../../src/app/shell/lane/phone-lane.ts),
    tokens in `styles.scss` "PHONE BOTTOM LANE"). Rows from the bottom up: shell bar (the docked fusion bar,
    the launcher's disc at its end) → page bar → transient bar → Tools dial → toasts. A surface **docks**
    (`scLane="page"` / `scLane="transient"` on the element, or `dockInLane()` for a component host) and reads
    its offset from the lane: `bottom: var(--sc-lane-page-bottom)` + `margin-inline-end: var(--sc-lane-page-end)`
    for a page's own bottom bar (HQ pages, Translations sections, the Codex filter button),
    `bottom: var(--sc-lane-transient-bottom)` for a selection bar, tray, composer or notice (it keeps
    `--sc-fab-clear-inline` free at its end: the dial stands in its row). The shell measures what is docked
    and publishes the row heights; the dial, the toasts (`--sc-toast-bottom`) and the footer's end
    (`--sc-lane-reserve`) follow. A page never adds bar heights up itself. With nothing docked and no shell
    bar every lane offset equals `--sc-float-bottom`, so a wide window is unchanged.
  - A page's own transient bar uses **`.sc-dock-phone`** (sticky ≤ 720px in the lane's transient row, ends
    before the launcher lane); add `scLane="transient"` so toasts ride above it.
  - Outside the lane on purpose: the storage notice (it owns the bottom edge until answered, `--sc-consent-h`),
    the ship detail page's own strips and sheets, and dialogs.
  - A wide table sits in **`.sc-table-scroll`** (scrolls inside its own box; the table keeps real table
    layout).
  - Viewport-tall sheets and dialogs size with **`dvh`** (a `vh` line before it only as the fallback), so
    the mobile URL bar never cuts them off.
- **Compact (a phone on its side)** — `vp.sc-compact` mixin ([`shell/_viewport.scss`](../../src/app/shell/_viewport.scss),
  mirrored by `core/viewport-mode.ts`): 48px header row, no bottom bar.
- **Anchors never hide under the bar** — `scroll-padding-top: var(--sc-bar-h)` (phones: header + route
  line + `--sc-space-2`, plus `scroll-padding-bottom` for the bottom bar). Fragment landing waits for a
  late target ([`core/fragment-scroll.ts`](../../src/app/core/fragment-scroll.ts)).
- **Long words** — `.sc-longword`; a page title with a long word carries a soft hyphen.
- **Scroll hints** — `.sc-scroll-hint` + `scScrollHint` for overflow affordances; `.sc-snap-x` for
  scroll-snap rows. Scrollbars are styled once, globally, from tokens — never per component.
- **Admin pages** — flat sections, no box-in-box (`web.admin-layout`, planned phase 2).
- **Detail page shape** — `sc-page-header` → `.sc-detail-hero` → `.sc-detail-block`s.

---

## 12. States: loading, empty, error

| State | Pattern |
|---|---|
| **Loading** | Reserve the final box: `<sc-skeleton h="96px" [lines]="3">` (shimmer = `translate` only, still under reduced motion, one polite live region says "loading"). By surface: `.sc-skel-field` content tile (canvas neuron field, `scNeuroField`), `.sc-skel` structure/chrome (four hard steps, `steps(1,end)`, no permanent shimmer), `.sc-skel-line` text line (block run-in in 7 steps). One tempo; stagger via `--sc-skel-i` (capped at 6). |
| **Empty** | Text that says what is missing and what to do; a data gap in a codex fact is a dash with the reason as its tooltip (`.gap-dash`, focusable and tap-sized on touch). |
| **Error** | A load failure renders an **error state with retry**, never the empty state (release notes showed empty on failure: 7d2109b24). The message is translated: `toErrorKey(scope, op, err)` / `describeError` ([`core/describe-error.ts`](../../src/app/core/describe-error.ts)) → an `errors.*` key. Retry is `scAction secondary` with `errors.retry`. `role="alert"` for errors that appear after an action. Log via `core/log.ts` (`logWarn` / `logError`), never `console.*`; `check-raw-errors.mjs` enforces both. |
| **Busy action** | `scAction [busy]` (ring + `aria-busy` + click block). |
| **Done** | `.is-done` on the action for the confirmation moment; undo toast for reversible writes. |

Do / Don't
- Don't show a raw `err.message` or `Error: …`; don't leave a skeleton block `display:block` over a flex
  column host (the four reserved blocks touched each other, 10fd43e9c).
- Don't let a skeleton's height differ from the loaded content: reserved box = no layout shift.

---

## 13. i18n rules

- **All user-facing strings go through ngx-translate** (`{{ 'key' | translate }}`). Never hardcode UI text in
  German or English; add the key to `public/i18n/de.json` **and** `en.json`. Fifteen tables exist
  (`APP_LANGUAGES`, [`core/locale/locale.types.ts`](../../src/app/core/locale/locale.types.ts)); the other
  thirteen are machine translations — a missing key reads English (`fallbackLang`), so a new key needs only
  de/en. `translation-files.spec.ts` guards that they never carry a key English lacks or lose a `{{ }}` /
  markup token.
- **Fixed UI strings name one thing one way**; chat and prose may vary, a different concept gets a
  different term.
- **Numbers and dates use the app language**, not the browser locale (3a9116a85: mission rewards and the
  craft dialog).
- **Product name from `BRAND_NAME`**, never typed.
- Component-translated options (`ScSelectOption.labelKey`) are keys, not text.
- Wording that carries meaning for assistive tech only (`.sc-sr-only`) is translated too.

---

## 14. Accessibility rules

- Contrast: `--sc-fg-2` is AA on canvas and panel; danger text uses the light red; don't put
  `--accent-danger` text on dark.
- Every interactive element has an accessible name; icon-only → `aria-label` + `[scTooltip]`.
- Focus is visible for keyboard users, invisible for mouse users (section 9); dialogs trap, restore and
  close with Escape.
- Hit area ≥ 48px on touch; inputs ≥ 16px so iOS does not zoom.
- Roles: tabs/segments as radio groups with roving tabindex; combobox/listbox with
  `aria-activedescendant`; tri-state `aria-checked="mixed"`; `aria-current` for the active link;
  `aria-busy` while an action runs.
- Colour never carries meaning alone: elevated access, mission and area hues all come with a symbol or
  `.sc-sr-only` words.
- Anchors never hide under sticky chrome (`scroll-padding`); fragment targets get focus/scroll.
- Motion respects `prefers-reduced-motion` (section 8). `.sc-skip-link` jumps to content.
- Tooltips are hoverable, dismissible and keyboard-reachable (WCAG 1.4.13).

---

## 15. Navigation: anchors, not buttons

Anything that takes the user somewhere — card, tile, list row, thumbnail, crumb, segment with URL state,
rail icon, version label — renders as `<a [routerLink]>` or `<a [href] target="_blank" rel="noopener
noreferrer">`, **never** a `<div>` / `<button>` with `(click)`. Middle click, Ctrl/⌘+click and "open link in
new tab" are browser features that only work on an anchor.

Where the plain left click stays in-app (overlay, lightbox), gate the handler with `isPlainLeftClick`
([`core/modified-click.util.ts`](../../src/app/core/modified-click.util.ts)) so modified clicks fall through
untouched. Real *actions* (toggle, delete, submit, open a picker) stay `<button>`. An `scAction` on an `<a>`
keeps the navigation an anchor.

---

## 16. StarUI bridge

What to carry into the desktop/mobile app and StarUI, in order of readiness. Catalog source:
StarUI `catalog/catalog.json` (24 entries: 16 stable, 8 experimental; the web owns four of the
experimental ones).

| Web building block | StarUI catalog id | Status | Carry over |
|---|---|---|---|
| `--sc-*` colour/font aliases | `core.tokens`, `web.token-aliases` | stable / experimental | Already StarUI tokens; keep the alias layer web-only. |
| Collab copper `--sc-accent-collab`, hot `--sc-accent-hot` semantics | (not in catalog) | **gap** | Register as `ds-new` token entries; the app needs the same access-colour meaning. |
| Scales 2/4/8/pill, 13px floor, 4px steps | `core.scale` | experimental | The web does not read `--ds-*` yet; promote once both surfaces read it. |
| Product marks (vc / uploader / starscape) | `core.brand.marks` | experimental, home web | Move files into StarUI `assets/brand/marks/`. |
| App logo | `core.brand.logo` | stable | Take over the current SVG (both consumers carry diverged copies). |
| `scAction` primary / secondary / tertiary | `web.actions` (cf. `components.forms`) | experimental, home web | App has `.scc-btn`; target is one button family per surface on shared tokens. Pill uses `--ds-radius-pill` once scale is stable. |
| Tooltip | `components.tooltips` | stable | Web's behaviour (tiers, skip window, long-press) is the reference for a Web Component. |
| Select | `components.dropdown` | experimental, home app | Shared behaviour doc `desktop-dropdown-behavior.md`. |
| Segmented control / tabs | `components.tabs` | experimental, home web | Wait for the parallel tab rework. |
| Page header, page frame, popup, section rail, share button, toasts, skeleton | — | **web-only, not registered** | Candidates for `web.*` entries; carry the *behaviour rules* (closeBeside, one primary, launcher lane) to the app even where the component stays web. |
| Focus ring (`--sc-focus-ring`) vs `--keyboard-focus-glow` | `core.tokens` | differs | Decide one ring; the web's modality rule (`data-sc-tabbing`) is the part worth sharing. |
| Radius: web 8px cards / pill actions | `core.radius` (max 4px) | differs | Declared: "the web stays light and rounded, the app stays dense and sharp". StarUI shares the system, not one look. |

The uploader (`data-uploader/src/renderer/styles.css`, `.btn`/`.btn-primary`) is its own look
(`desktop.uploader-buttons`, experimental).

---

## 17. Guards and how to check

| Guard | What it enforces | When |
|---|---|---|
| `npm run check:design` ([`scripts/check-design-drift.mjs`](../../scripts/check-design-drift.mjs)) | **Report only.** Radius off 0/2/4/8/pill, font < 13px, raw hex, padding/margin/gap px off the 4px grid, `var(--x)` with no definition. Lines with `ds-new:` / `ds-ok:` / `color-literal-ok:` are skipped; `ds-new` lines are listed as the experimental register. Scans `src/app`, `src/styles.scss` and the uploader. Flags: `--files N`, `--json`. | manual |
| `check-legacy-actions.mjs` | no `.sc-btn` / `.btn` / `.link-btn` | prebuild, fails |
| `check-native-ui.mjs` | no `window.confirm/prompt/alert`, native `title`, native `<select>` | prebuild, fails |
| `check-raw-errors.mjs` | errors via `toErrorKey`; no `console.*` in `src/app` | prebuild, fails |
| `check-overlay-sizes.mjs` | no hard px widths in an overlay (tier tokens only; `overlay-size: exception - <reason>`) | prebuild, fails |
| `check-brand-upstream.mjs`, `check:brand-icons` | `vc-mark.svg` equals the desktop app's; generated marks match | prebuild |
| `translation-files.spec.ts`, `i18n-catalogue.spec.ts` | translation tables stay consistent | `npm test` |
| Mobile gate (`docs/mobile-gate.md`) | touch floor, text floor, overflow | CI |

Verify visually in the browser at desktop (1440×900) and phone (390×844) for any look change; look
changes land in the live view, which needs no `sc.beta`.

---

## Appendix: drift counts and known gaps

### A. `npm run check:design` — before and after (2026-11-29, v0.302.5)

| Surface | Metric | Before (scanner as of #1254) | After (extended scanner) |
|---|---|---|---|
| web | radius off-scale | 455 | 458 (+3: `src/styles.scss` now scanned) |
| web | font < 13px | 218 | 219 (+1, `styles.scss`) |
| web | raw hex literals | 674 | 726 (+52, mostly token definitions in `styles.scss`) |
| web | spacing off the 4px grid | not measured | 1890 |
| web | `var(--x)` with no definition | not measured | 67 |
| web | `ds-new` register | 11 | 11 |
| uploader | radius / font / hex | 10 / 16 / 13 | 10 / 16 / 13 |
| uploader | spacing off grid / undefined var | not measured | 114 / 0 |

The numbers are a ceiling for new work, not a goal for one PR: spacing off-grid is dominated by
2/6/10/14px legacy values, a part of them inside the off-limits ship detail page. The two new metrics are
report-only like the rest.

### B. Top drift files (combined findings)

`src/app/codex/codex-detail.component.ts` 93 (ship detail — off limits), `src/app/hq/stock/hq-stock.component.ts` 83,
`src/styles.scss` 74 (largely token definitions), `src/app/codex/codex-hardpoint-layout.component.ts` 66 (ship detail),
`src/app/news/news-list.component.ts` 64, `src/app/codex/holo/codex-holo-stage.component.ts` 57,
`src/app/verse/pages/briefing/briefing-moon.component.scss` 57, `src/app/admin/translations/translation-cards.component.ts` 56,
`src/app/codex/ship-skin-viewer.component.ts` 51, `src/app/codex/holo/codex-holo-strip.component.ts` 50,
`src/app/verse/pages/briefing/verse-briefing.component.scss` 50, `src/app/admin/feedback/feedback-dashboard.component.ts` 49,
`src/app/codex/landing/codex-landing-holotable.table.scss` 46; uploader: `data-uploader/src/renderer/styles.css` 153.

### C. Referenced but undefined tokens (found by the scanner)

| Token | Uses | State | Suggested fix (not applied: it would change pixels) |
|---|---|---|---|
| `--k-top`, `--k-bot`, `--rf`, `--f-*` | 1–2 each | element-local custom properties set by script/inline style | fine; not tokens |

### D. Known off-scale values in central styles (no pragma yet)

`.sc-action--tertiary` radius 7px; `--sc-sub-radius` 5px and one `border-radius: 5px` in the loading system;
`.sc-action` transition literals `0.15s ease` (not `--sc-t-*`); the 11 registered `ds-new` blocks
(holotable part card, energy columns, comparison bar, search thumbnail, area symbol).

### E. Open points for the style guide itself

- No shared filter-chip component; the chip bar is page-local.
- Tabs wait for the parallel rework (`components.tabs`).
- The installed `@starorga/star-ui` is 0.2.0 and lacks `CATALOG.md` / `DESIGN-RULES.md`; bump it to read the
  catalog from `node_modules` (until then the files are on StarUI `origin/main`).
- A type-size token scale (`--sc-font-*` onto `--ds-font-*`) does not exist on the web yet.
