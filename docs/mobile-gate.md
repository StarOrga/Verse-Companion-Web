# Mobile & Tablet Gate

A machine-checkable responsive quality gate. It drives a real Chromium over the
DevTools Protocol, emulates iOS and Android phones and tablets, walks the app's
routes and fails the build when a mobile-usability rule is violated. A plain
run walks the **public** surface; everything behind the login wall needs
`--auth` (see below) and is otherwise reported as UNCHECKED rather than quietly
left out of the verdict.

It exists because "mobile looks fine" kept being a judgement call. The gate
turns the judgement into assertions that run at the latest at ship time.

- Runner: [`scripts/mobile-gate.mjs`](../scripts/mobile-gate.mjs)
- Config: [`scripts/mobile-gate.config.json`](../scripts/mobile-gate.config.json)
- Ship hook: `.claude/skills/ship/SKILL.md` rule 1 — Step 2 quality gates
- Test-plan hook: `.claude/skills/devops-test-plan/profile.json`

---

## Running it

```bash
npm run gate:mobile             # public routes + the five faked pages (below), 4 devices
npm run gate:mobile:auth        # + the 9 signed-in routes and the FAB panels
npm run gate:mobile:quick       # 2 devices, public routes (fast inner loop)
npm run gate:mobile:selftest    # prove the checks themselves still work

# explicit target (preview deployment, prod, another port)
node scripts/mobile-gate.mjs --base-url=https://versecompanion-alpha.vercel.app

# narrow it down while fixing something (public routes only)
node scripts/mobile-gate.mjs --devices=iphone-14 --routes=/about,/login

# a gated route cannot be singled out this way: --routes feeds the public pass
# only and never reaches auth.routes. Narrow the signed-in pass by device.
node scripts/mobile-gate.mjs --auth --devices=iphone-14   # test account: npm run test-account

# artefacts
node scripts/mobile-gate.mjs --json=mobile-gate.json --screenshots=.mobile-gate
```

Exit codes: `0` green · `1` at least one `error` finding (the gate failed) ·
`2` the gate could not run at all (no browser, no target, bad config).

On a machine that genuinely has no Chromium (a bare CI container), pass
`--skip-if-unavailable` (or set `MOBILE_GATE_SKIP_IF_UNAVAILABLE=1`). The gate
then prints a loud `SKIPPED` line and exits `0` instead of `2`, so an automated
pipeline is not hard-blocked by a missing browser. A skip is *not* a pass — a
ship that skipped the gate must say so (see the `/ship` rule below).

### What it tests against

Resolution order, first match wins:

1. `--base-url=…` / `MOBILE_GATE_BASE_URL` / `baseUrl` in the config
2. a dev server already listening on `http://127.0.0.1:4200`
3. the production build in `dist/verse-companion/browser`, served by a built-in
   static server on port 4271 (SPA fallback included)

In the ship pipeline case 3 is the normal one: `ship_build` has already run
`npm run build`, so the gate audits exactly the bundle that is about to ship.
If none of the three exist, the gate exits `2` with instructions — it never
silently passes.

### Requirements

A Chromium-family browser. Lookup order:

1. `MOBILE_GATE_CHROME` / `CHROME_BIN` / `CHROME_PATH` (first one that exists).
2. System Chrome / Edge / Chromium at the usual Windows, macOS and Linux paths
   (`/usr/bin/google-chrome`, `google-chrome-stable`, `chromium`,
   `chromium-browser`).
3. Playwright's Chromium (`npx playwright install chromium`) under
   `PLAYWRIGHT_BROWSERS_PATH` or `~/.cache/ms-playwright` (on Windows also
   `%LOCALAPPDATA%\ms-playwright`), newest `chromium-<rev>` first.

As root on Linux (Docker, cloud containers) the gate starts Chromium with
`--no-sandbox`, which Chromium requires there; `MOBILE_GATE_NO_SANDBOX=1`
forces the flag anywhere. If the browser fails to start, the error carries
Chrome's last stderr lines, and a browser that exits early fails at once
instead of after the 30 s DevTools-port timeout.

No npm dependencies — the script uses `node:http`,
the built-in `WebSocket` client and the Chrome DevTools Protocol directly, so
it cannot rot with the Angular dependency tree.

> Git Bash mangles `--routes=/about` into a Windows path. Either prefix-free
> (`--routes=about,login`, the script re-adds the slash) or `MSYS_NO_PATHCONV=1`.

---

## Devices

| Key | Device | Viewport | DPR | OS profile |
|-----|--------|----------|-----|------------|
| `iphone-14` | iPhone 14/15 | 390 × 844 | 3 | iOS (Safari UA, `platform: iPhone`) |
| `pixel-7` | Pixel 7 | 393 × 851 | 2.625 | Android (Chrome UA) |
| `ipad-air` | iPad Air | 820 × 1180 | 2 | iOS (iPadOS Safari UA) |
| `galaxy-tab-s9` | Galaxy Tab S9 | 800 × 1280 | 2 | Android (Chrome UA) |
| `iphone-se` | iPhone SE | 375 × 667 | 2 | iOS — not in the default set, the tightest width |

Each profile sets device metrics, `deviceScaleFactor`, touch emulation
(`maxTouchPoints: 5`) and the platform user-agent, so media queries,
`pointer: coarse`, `hover: none` and UA sniffing all behave like the real
device.

**Honest limitation:** the rendering engine is always Blink. This catches
layout, sizing, overflow and touch-affordance defects on iOS *viewports*, not
WebKit-only rendering bugs (e.g. `-webkit-fill-available`, Safari's dynamic
toolbar `100vh` behaviour). Those still need a real device or a WebKit runner —
the gate is a floor, not a replacement for the occasional real-iPhone check.

---

## Checks

Every check is measured in-page, on every device × route combination. All are
`error` (they fail the gate) except where noted.

| Check | Fails when | Why |
|-------|-----------|-----|
| `horizontal-overflow` | the page can **actually** be dragged sideways — the check scrolls right and reads `scrollX` back, so a wide-but-clipped `scrollWidth` (horizontal carousels, `overflow-x: hidden` wrappers) does not false-positive | the page scrolls sideways — the #1 broken-mobile symptom. The report names the deepest elements that stick out un-clipped, and falls back to "possible cause: this box is N px wide" when everything is inside a clip/scroll container |
| `auth-redirect` | a route was asked for and a page on **another path** was rendered instead — `/login`, `/unavailable`, `/news` or anything else (query and trailing slash do not count) | the app is a login wall (`app.routes.ts` hangs `canActivateChild: [authGuard, approvedGuard]` on the shell), so an unauthenticated visit to a gated route does not fail — it silently becomes a perfectly fine login form that passes every other check. The other guards bounce the same way: `approvedGuard` sends a signed-in, not yet approved account to `/unavailable?redirect=…`, `roleGuard` sends a missing role (a non-admin on `/admin/feedback`) to `/news`. The gate checks where it landed **before** measuring and skips the audit entirely, because findings of the page it landed on, filed under the requested route's name, are worse than none. The report prints `(redirected → …)` on every bounced row, including one without findings |
| `tap-target-too-small` | an interactive element's box is smaller than 44 × 44 px | Apple HIG 44pt / WCAG 2.5.8. Wrapper "touch-target" child elements count as the real hit area; inline links inside running prose are exempt; off-canvas (closed drawer) controls are skipped |
| `text-too-small` | rendered text has `font-size < 12px` (SVG `<text>` is measured after the viewBox scale, i.e. the size on screen, not the user-unit number) | below ~12px body text stops being comfortably readable at arm's length on a phone |
| `input-zoom` | a text-entry field (`input` other than checkbox/radio/range/file/color/button types, `textarea`, native `select`) renders below 16px on an **iOS** device | iOS Safari zooms the whole page when such a field takes focus. Fix via `--sc-fs-input` (`src/styles.scss`): `font-size: max(<design size>, var(--sc-fs-input))`. Only fields rendered on load are measured — closed panels and unlisted routes are not |
| `content-clipped` | a box with `overflow: hidden/clip` has `scrollWidth`/`scrollHeight` beyond its client box **and** no `text-overflow: ellipsis` / `-webkit-line-clamp` | text silently cut in half. Deliberate truncation (ellipsis, line-clamp) passes, and so does the visually-hidden idiom (a 1×1px box such as `.sc-sr-only`), which hides text from sight on purpose |
| `overlapping-content` | the center point of a control hit-tests to a foreign element | the tap does not reach the control |
| `fixed-overlay-covers-control` | the covering element (or an ancestor) is `position: fixed`/`sticky` | sticky headers/bottom bars swallowing buttons — checked at every scroll step, not only at the top of the page. What a bar covers only until the control is scrolled to the middle is no finding |
| `viewport-meta` | the viewport meta is missing `width=device-width`, or blocks pinch-zoom (`user-scalable=no`, `maximum-scale=1`) | zoom-blocking is an accessibility failure |
| `console-error` | `console.error`, an uncaught exception or an error-level log entry occurs on the mobile viewport | mobile-only runtime errors (touch handlers, `matchMedia`, layout observers) |
| `network-error` (**warn**) | a request fails or returns ≥ 400 | hot-linked third-party media makes this noisy, so it reports without failing |

Mechanics that keep the results honest:

- Every route is loaded, then **scroll-swept** in 85 %-viewport steps (max 8).
  Occlusion checks run at each step, so a sticky bar that only covers content
  further down the page is still caught.

  > The sweep drives `window.scrollTo` and measures against
  > `document.documentElement.scrollHeight`, so it only works while **the
  > viewport is the scroll container**. If a global rule ever moves the scroll
  > port into a nested element — `height: 100%` plus `overflow-x: hidden` on
  > `<body>` is enough, because `overflow-x: hidden` forces `overflow-y` to
  > compute to `auto` — every sweep step silently re-audits the top of the page
  > and the gate goes green on layouts it never looked at. That was the state
  > until admin feedback 4e54ad2c; `src/styles.scss` now keeps
  > `overflow-x: hidden` on `<html>` alone.
- The occlusion checks are skipped while a modal/`cdk-overlay` is open — a modal
  is *supposed* to cover the page.
- Findings are de-duplicated per route and capped at 8 per check, so one broken
  list does not produce 300 lines of output.

---

## Interpreting a red run

The report prints, per device and route:

```
FAIL  iPhone 14/15 390×844 iOS   /news
   x tap-target-too-small: tap target is 48×28px (min 44×44)
       at div.filter-bar > button.chip.all   ("Alle")
   x fixed-overlay-covers-control: fixed/sticky element "header.topbar" covers this control at its center point
       at section.news-page > a.card:nth-of-type(3)
       visible at scrollY=1420px
```

Each line names the check, the measured value against the limit, a CSS-ish path
to the element, its visible label, and — for occlusion findings — the scroll
position where it happens. With `--screenshots=<dir>` a PNG per failing
device/route is written as well.

**A red run is not a reason to move the threshold.** 44 px and 12 px are the
platform minimums; lowering them makes the gate lie.

---

## Skipping a check deliberately

Three levels, from narrowest to widest. All of them live in
`scripts/mobile-gate.config.json` and are visible in review — there is no
environment variable that quietly disables the gate.

1. **Waive one element.** Regex against the reported selector path:

   ```json
   "ignore": { "selectors": { "text-too-small": ["span\\.badge-label$"] } }
   ```

2. **Waive noise from a check that is not about layout.** Console/network
   messages match by message text:

   ```json
   "ignore": { "consolePatterns": ["ERR_BLOCKED_BY_CLIENT", "posthog\\.com"] }
   ```

3. **Downgrade or disable a whole check** via `severity`: `error` → `warn`
   (reported, does not fail) → `off` (not reported).

Every entry must be accompanied by an entry in the `$waivers` array of the
config naming the reason and the follow-up issue. A waiver without a follow-up
is a silent quality regression.

**Skipping the whole gate for one ship** is a conscious act: state
`SKIP-MOBILE-GATE: <reason>` in the ship report so it shows up on the
completion card, exactly like `SKIP-VERIFICATION`. Do it only when the ship
cannot touch the frontend at all (e.g. a docs-only or edge-function-only
change) — for those, the ship skill skips the gate automatically anyway.

---

## CI

- `.github/workflows/web-ci.yml` builds and gates `dist/` on every PR that
  touches the web app (job `production build + mobile gate`), without
  `--skip-if-unavailable`: a missing browser turns the job red.
- The authenticated pass runs there only when the repo secrets
  `SC_TEST_EMAIL` / `SC_TEST_PASSWORD` are set; otherwise the public pass runs
  and the report lists the auth routes as unchecked.
- On a red run, `mobile-gate.json` and the screenshots are attached to the
  workflow run as the `mobile-gate-report` artifact (kept 7 days).

---

## Self-test — who watches the watchman

`npm run gate:mobile:selftest` serves
[`scripts/mobile-gate.fixture.html`](../scripts/mobile-gate.fixture.html) — a
page that violates every rule on purpose — and asserts that **each check fires**.

`auth-redirect` is the one check with no fixture entry: a static file cannot
bounce you to another page, so its decision is pinned by a case table in the
script instead. It is checked in the same run and fails the same way.

```
   ok   viewport-meta
   ok   horizontal-overflow
   ok   tap-target-too-small
   ok   text-too-small
   ok   input-zoom
   ok   content-clipped
   ok   overlapping-content
   ok   fixed-overlay-covers-control
   ok   console-error
   ok   auth-redirect  (11 cases, no fixture — decided in code)
  RESULT: GREEN — all checks detect their fixture violation.
```

Exit `0` when all checks are alive, `1` when one has gone blind. Run it after
touching `scripts/mobile-gate.mjs`, and whenever a green gate run feels too good
to be true — a check that silently stopped detecting is worse than no gate.

## The faked pass (no account, no network)

Every plain run also checks five signed-in pages whose layout depends on data: the friend duel (`/social`), the RSI
handle card (`/settings`), the hangar import review, the Codex compare tray and the admin access requests. The gate
answers every request that leaves the page's own origin itself (made-up session, long names, no live project) and
replaces `WebSocket` with one that never opens. The answers and the pages live in
[`scripts/lib/mobile-gate-fakes.mjs`](../scripts/lib/mobile-gate-fakes.mjs): a new page is one entry in `FAKED_PAGES`
whose `steps` wait for the thing under test (`see`) or open it (`click`), plus its answer in `RPC` / `TABLES`.
`--routes=/social` narrows this pass too, `--no-fakes` turns it off; `--quick` and `--selftest` run without it.

## The authenticated pass (`--auth`)

Public routes alone leave the role-gated surfaces unaudited. The admin feedback
board (`sc-admin-feedback`, a full-bleed sheet ≤720px) and the viewer feedback
panel never open for an anonymous visitor, so their touch targets, font floors
and horizontal overflow were never measured — the gate reported GREEN without
ever having seen them (#516).

`--auth` closes that hole. It signs a test account in **through the app's own
login form** — not by forging a Supabase session in `localStorage`, because a
forged session would skip exactly the sign-in code that could be broken on a
phone — and then audits:

- every route in `auth.routes` — which is most of the app: `/news`, `/codex`,
  `/codex#more` (the index section; `/codex/index` redirects there), `/codex/keybinds`, `/codex/ship/…`, `/starscape`, `/hq`, `/hq/hangar`,
  `/release-notes` and `/admin/feedback` all sit behind the shell's guard — and
- the feedback panel opened on top of each route in `auth.panelRoutes`
  (default: `/news`), reported as `/news [panel]`.

```bash
npm run test-account          # once: is the account stored and approved?
node scripts/mobile-gate.mjs --auth
```

Rules it keeps:

- **Credentials never live in the repo.** The gate uses the shared test account
  (`scripts/lib/test-account.cjs`): `SC_TEST_EMAIL` / `SC_TEST_PASSWORD`, the
  legacy `SC_GATE_EMAIL` / `SC_GATE_PASSWORD`, or the Windows Credential Manager
  entry `sc-companion/test-account`. The password is never logged or written to
  the JSON report. Setup: `.claude/deep-knowledge/test-account.md`.
- **Missing credentials are a hard stop** (exit `2`), never a silent skip — an
  `--auth` run that audits nothing is the false GREEN this feature exists to
  prevent.
- **`auth.routes` run on every device.** A ship page that breaks on a tablet
  breaks whether or not a login stands in front of it, so the signed-in routes
  get the full device matrix like any public one.
- **`auth.panelRoutes` are phones only.** Above 720px the panels are docked
  windows beside a page the public pass already measured; the full-bleed sheet
  layout under test does not exist there.
- **A failed sign-in is a finding**, reported on the `[auth]` row, so a broken
  test account cannot read as "the panels are fine".
- **At most two signed-in devices at a time**, whatever `--concurrency` says.
  Each device is a fresh browser context (no cohort cache, a full page load per
  route), and every one of them talks to the shared cloud database. Four at once
  pushed a primary-key `profiles` read to 7–11 s on 2026-10-08, past the 5 s
  `approvedGuard` waits, and 1–5 routes per run landed on `/unavailable`.

Which account you point it at decides what gets audited: an admin sees the admin
board, a plain approved user sees the viewer panel.

## Adding routes

`routes` in the config covers the **public** surface only — routes an anonymous
visitor actually reaches. Anything behind the shell's guard goes into
`auth.routes` and runs under `--auth`. When a new route ships, add it to the
right list in the same PR: an untested route is an untested phone.

Putting a gated route in `routes` used to be an invisible mistake — the gate
would follow the redirect, measure the login page and report GREEN for a route
it never rendered. That is what the `auth-redirect` check now catches, so the
misfiling turns the run RED instead of quietly shrinking its coverage.

A run without `--auth` cannot reach `auth.routes`
at all. It does not pretend otherwise: the header lists them under `UNCHECKED`
and the verdict reads

```
  RESULT: GREEN for the 2 route(s) audited — 9 route(s) went UNCHECKED (see above).
```

rather than a bare GREEN. Treat that as "the public surface is fine and the
rest is unknown", never as a pass for the app.
