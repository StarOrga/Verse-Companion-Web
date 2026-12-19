---
name: ship
description: Project-specific overrides for /ship in Verse Companion.
---

# /ship — Verse Companion overrides

This file extends the plugin skill at
`~/.claude/plugins/cache/dotclaude/devops/<v>/skills/ship/`.
Plugin defaults still apply; only the rules below override or add.
(Rules 2–6 were merged in from the legacy `.claude/skills/devops-ship/`
extension when the plugin dropped the `devops-` skill prefix; the numbering
below is canonical — external docs cite it.)

## Project rules

1. **Mobile + tablet gate — MANDATORY extra quality gate in Step 2.**
   Any ship whose diff touches `src/**`, `public/**` or `angular.json` must run
   the responsive gate **after** `ship_build` succeeded (it audits the freshly
   built `dist/verse-companion/browser`):

   ```bash
   npm run gate:mobile        # add --json=mobile-gate.json for an artefact
   ```

   It emulates iPhone 14 (390×844), Pixel 7 (393×851), iPad Air (820×1180) and
   Galaxy Tab S9 (800×1280) over the public routes and asserts: no horizontal
   overflow, tap targets ≥ 44 px, text ≥ 12 px, no clipped or overlapping
   content, no sticky/fixed element covering a control, a zoomable viewport
   meta, and no console errors on the mobile viewport.

   - **Exit 1 ⇒ ship blocked** — `render_completion_card` variant
     `ship-blocked`, quoting the failing device/route lines.
   - **Exit 2 ⇒ the gate could not run** (no Chrome, no target). That counts as
     red, never as green. Only an environment that provably has no Chromium may
     re-run with `npm run gate:mobile -- --skip-if-unavailable`; that exits `0`
     with a `SKIPPED` line, which must then be reported as a skip (not a pass)
     exactly like `SKIP-MOBILE-GATE` below.
   - Never lower `thresholds.minTapTargetPx` (44) or `minFontSizePx` (12) to get
     green. False positives get a narrow `ignore` entry plus a `$waivers` note
     in `scripts/mobile-gate.config.json`.
   - Backend-only ships skip it automatically (nothing frontend changed). A
     deliberate skip on a frontend ship needs `SKIP-MOBILE-GATE: <reason>` in
     the response **and** a `tests` line on the completion card.

   Full documentation: [`docs/mobile-gate.md`](../../../docs/mobile-gate.md).

   *Why this rule exists:* admin feedback c21fab87 ("Mobile ist es einfach noch
   nicht gut") — phone/tablet quality had only ever been eyeballed, so
   regressions shipped repeatedly. This is the last point where they can still
   be caught before users see them.

2. **Watch this repo's downstream deploy surfaces — they land after the merge.**
   `ship_release` only confirms PR merge + GitHub release/tag. The real
   artefacts arrive MINUTES later: the `data-uploader-build.yml` workflow
   (tag-push) gates a usable binary, the `edge-functions-deploy.yml` workflow
   (main-push) pushes changed Supabase functions, and the Vercel web deploy runs
   on main-push. The plugin automates part of this — Step 4b spawns the
   post-merge watcher for the main-push CI run, Step 4c verifies declared live
   surfaces, Step 4d gates out-of-band deploys — but **tag-triggered builds sit
   outside the merge watcher**: after pushing a `*-v*` tag, run
   `gh run watch <run-id> --exit-status` in the background before calling
   `render_completion_card`.

   The completion-card **variant** choice (merged ⇒ `ship-successful`;
   unverified downstream ⇒ a `userFinalTest` item, never a downgrade to the
   pre-ship `ready` variant) is owned by the **plugin base skill** — see the
   plugin's `skills/ship/SKILL.md` Step 6. Do NOT re-encode it here; this
   project file only enumerates the project-specific surfaces (rule 3) to flag.

   *Why this rule exists:* in the 2026-05-24 Phase-2 ship, I rendered
   `ship-successful` immediately after `ship_release` returned ok. The
   `desktop-v0.3.0` tag-triggered Windows build then failed silently 2
   minutes later (numpy/Python compat) — the user had to ask "ist das
   schon durch, ist alles live?" to surface it. The Vercel deploy was
   never set up at all but my card didn't flag that either. The card
   IS the user's source of truth for "what worked"; rendering it
   prematurely makes me look done when I'm not.

3. **List every external deploy target in the completion card explicitly.**
   When the ship affects multiple deploy surfaces (web → Vercel, desktop →
   GH Release binary, edge functions → Supabase), enumerate ALL of them
   under `tests` or `userFinalTest` with their verification status —
   "Vercel: deployed ✓ / not deployed / pre-existing 404", "Binary build:
   green / red / pending", "Edge Functions: redeployed ✓". Don't hide an
   unverified-or-broken surface behind a global "shipped" headline.

   **Edge functions deploy themselves now — verify the run, don't claim the
   deploy.** `.github/workflows/edge-functions-deploy.yml` fires on every
   main-push touching `supabase/functions/**` or `supabase/config.toml` and
   pushes exactly the functions that changed
   (`scripts/changed-edge-functions.mjs` decides). So the card line is the
   *run's* verdict — `gh run list --workflow=edge-functions -L 1` — not "I
   deployed it". Two things still need a human:
   - The job **fails loudly** if the `SUPABASE_ACCESS_TOKEN` secret is missing.
     That is deliberate; fix the secret, never the check.
   - To redeploy without a code change (a stale function, a rolled-back
     deploy), use the manual trigger:
     `gh workflow run edge-functions -f functions=<slug|all>`.

   *Why this rule exists:* 2026-07-31 — PR #309 hardened `starscape-summary`
   and was merged on 07-29; nobody ran the deploy. Prod served the pre-#309
   code until a comm-link shipped a 7680×3292 image, then returned `546 Memory
   limit exceeded` on every request and Starscape's weekly wallpaper was gone
   for two days. Repo green, every local test green, production broken. Rule 3
   already asked for an "Edge Functions" card line — nothing enforced it, so
   the workflow enforces it now.

4. **Tag-only retries: bump the tag, don't re-push the same one.**
   When the binary build fails and we need to retry after a fix, push a
   new patch tag (`data-uploader-v0.3.1`, then `.0.3.2`, …) — never delete +
   re-push the same tag. The GH-Action artefacts retention + release
   history rely on monotonic tags. The first failed tag stays as
   permanent record that "v0.3.0 binary never shipped, v0.3.1 was the
   actual first delivery".

5. **Monorepo subpackage version bumps: do them yourself.**
   `mcp__plugin_devops_dotclaude-ship__ship_version_bump` only updates the
   ROOT `package.json` (the one it auto-detects via `projectType: "npm"`).
   This repo has at least two version-baked-into-artefact `package.json`
   files: root (web app) AND `data-uploader/package.json` (electron-vite
   bakes `process.env.npm_package_version` into `__SC_TOOL_VERSION__`,
   which ends up in the Tool's update banner, OAuth headers, and the
   web's Data Uploader download page after admin-registration).

   **Required after `ship_version_bump` succeeds (root only):**
   - `grep -n '"version"' data-uploader/package.json data-uploader/package-lock.json`
     to confirm the subpackage version
   - If it doesn't match the new root version, bump it manually +
     run `npm install --package-lock-only` inside the subpackage to
     refresh the lockfile
   - Commit alongside the version-bump commit, never in a separate PR

   *Why this rule exists:* v0.3.0 / v0.3.1 / v0.3.2 all ended up with
   binaries reporting `0.1.3-dev` internally because the bump was missed.
   User had to surface this by checking the live page. Symptom: shipped
   tag number ≠ binary version constant ≠ DB-registered version. Three
   places to keep in sync, and the plugin tool only knows about one.

6. **Data-uploader ship ⇒ ALSO release the binary — not just a source bump.**
   When a ship touches `data-uploader/**`, completing the binary release is a
   **default part of the ship**, not a manual afterthought. Merging to `main`
   only bumps the source + runs typecheck/test; a source bump alone is invisible
   to users. So after the merge, unless the user says otherwise, DO the release:
   1. push the `data-uploader-v<binVersion>` tag (triggers CI build);
   2. let CI publish the private source release **and** the **full** public
      mirror (NOT a prerelease — else `/releases/latest` + the download page skip
      it);
   3. register the build in the catalog + point the **alpha** channel at it in
      one statement: `WITH new_rel AS (INSERT INTO public.desktop_releases
      (version, release_token, platforms, notes) VALUES (...) RETURNING id)
      INSERT INTO public.desktop_channels (product, channel, release_id) SELECT
      'uploader', 'alpha', id FROM new_rel ON CONFLICT (product, channel) DO
      UPDATE SET release_id = EXCLUDED.release_id, updated_at = now();`.
      `desktop_releases` is an immutable build catalog; `desktop_channels`
      (**keyed `(product, channel)`** since Starscape got its own rings —
      `ON CONFLICT (channel)` alone now errors) picks which build each ring serves. New releases default to the
      **alpha** ring; promotion to beta/stable is a deliberate later step via the
      `/admin/desktop-releases` panel or `promote_desktop_channel(version,
      channel)` — never auto-promote on ship. The CI "Print catalog-register SQL"
      step prints this ready CTE (URLs/sha512/sizes filled in); the
      `release_token` UUID comes from `gh run download -n release-token`.
      **Register only after that run is green, with THAT run's token, then run
      `node scripts/verify-uploader-release.mjs --version <v> --run <id>`** —
      why: `.claude/deep-knowledge/data-uploader-release.md` § One build per version.
      `/desktop` + the in-app updater resolve the release through the channel
      pointer (role-clamped: admin→alpha, collaborator→beta, viewer→stable) —
      without the row + alpha pointer the page stays on the old version.
   Then verify live in Edge (`/desktop` shows the new version + GitHub
   `/releases/latest` = the new tag).

   **Only deferral:** the catalog-register CTE needs Supabase **write**
   access. When it is genuinely unavailable in the session (Supabase MCP
   unauthenticated AND no linked `supabase` CLI), do steps 1–2, then **flag the
   binary loudly as "built + mirrored but NOT live"** and hand off the
   ready-to-run SQL (token already substituted). Never render a plain
   `ship-successful` while the row + alpha pointer are missing.
   `BINARIES_RELEASE_TOKEN` PAT must be ≤ 366 days (StarOrga org policy); if the
   CI mirror step fails, mirror the built assets via admin `gh` (no PAT). Full
   commands + the Supabase-auth blocker:
   `.claude/deep-knowledge/data-uploader-release.md`.

   **Do not stall this on a confirmation.** The Data Uploader is a
   collaborator/admin tool — it is not a public download, and `/desktop`
   role-clamps the rings anyway (admin→alpha, collaborator→beta,
   viewer→stable). A new build lands on **alpha**, and alpha is alpha: the
   people who receive it are the same people who asked for the change. So the
   tag push and the catalog-register CTE are ordinary ship steps, not
   outward-facing publishing that needs sign-off. Treat "this reaches real
   users" caution as belonging to *stable* promotion, which is a separate,
   deliberate act via `/admin/desktop-releases` or
   `promote_desktop_channel(version, channel)`.

   The monotonic-tag rule (never delete + re-push a tag, §4) is about keeping
   the release history honest, not a reason to hesitate before tagging — a
   failed build is answered with the next patch tag, which is cheap.

   *Why this rule exists:* 2026-06-13 I bumped the uploader to 0.7.0 and rendered
   `ship-successful` with no binary built → `/desktop` still served 0.6.1.
   2026-07-09 I shipped 0.13.0 source-only and stopped — the user had to say
   "release it too". Both times a source bump was mistaken for a release. Source
   bump ≠ release; for uploader ships the release rides along by default.

7. **Run the test runner as its OWN Bash call — never chained behind other
   commands.** The plugin's V&V flags (`post.flow.completion`) classify a Bash
   call as a test run by its command string and take a non-zero exit as a red
   run. `python patch.py && npm run test:gate && git commit …` that dies in
   `patch.py` is recorded as **TESTS ROT** although no test ran, and the next
   completion card carries the stamp (2026-09-18, three cards in a row;
   upstream: Jerry0022/dotclaude#409). So: `npm run test:gate` / `npm test`
   alone in one call, then the rest in the next. A stale red flag clears with
   one green stand-alone run.
   Second trap: node's own green summary `ℹ fail 0` matches the hook's
   fail-regex when the tool response carries no exit code — `npm run
   test:gate` therefore runs through `scripts/run-gate-tests.mjs`, which
   rewrites that one line to `ℹ failures 0`; use the same wrapper for any new
   `node --test` script.

8. **Cloud sessions: `ship_release` merges, the tag push does not.**
   A claude.ai cloud session loads the devops plugin via `.claude/settings.json`,
   so `ship_release` runs — but the cloud git proxy answers the tag push with
   HTTP 403 (git may still print "Everything up-to-date"). Always squash-merge,
   then hand the tag to the owner (Jerry0022/dotclaude#566/#567) with the exact
   commands, as in the "Release tag not set" addendum of
   `.claude/audit/2026-09-26-full-app/findings.md`:

   ```
   git fetch origin main
   git tag -a alpha/vX.Y.Z -m "alpha/vX.Y.Z" <squash-commit-sha>
   git push origin alpha/vX.Y.Z
   git ls-remote --tags origin alpha/vX.Y.Z
   ```

9. **Edge-function diffs run `npm run test:functions`** (own Bash call, rule 7)
   before merge. CI runs the same suite under Node and Deno in the
   `edge-functions` workflow's `plan` job; a red test blocks the deploy.

10. **Deploys and migrations are part of the ship. Run them; never hand them
    over as a to-do list.** After the merge, the ship brings every surface the
    diff touches live: migrations, the assets worker, edge functions (CI),
    post-deploy scripts and the uploader binary. It stops only for an
    interactive login, a missing secret, or a data-destroying migration the
    user has not approved. The order, commands and why this was manual until
    2026-10-03 are in `deep-knowledge/deploy-surfaces.md`.

11. **UI from a concept ships only past the screenshot gate.** When the diff
    implements a concept page (a `docs/concepts/{slug}/briefs/implement.md`
    exists), Step 2 takes a screenshot of every changed screen in the real app,
    signed in with the test account (`.claude/deep-knowledge/test-account.md`)
    where the route needs auth, and sets it next to the chosen mock screen.
    Every deviation gets a one-line reason in the PR body. A screen without a
    real-data screenshot is not done — mock-data or "could not sign in" checks
    block the ship instead of passing it.
    *Why:* the Codex holo stage (#858) and the 09-20 holodeck shipped verified
    only against mock data or not opened at all; follow-up "parity / fidelity /
    polish" commits (#634/#638, #834, #843, #848) kept repairing what a first
    visual acceptance would have caught (analysis 2026-11-01).

12. **Vercel deploy limit reached ⇒ the card offers a web guide for the
    manual production deploy.** Read the merge commit's Vercel status before
    the card calls the web app live; "Deployment rate limited" means the merge
    goes nowhere on its own. Try `create_deployment` on the Vercel MCP first.
    If that fails (MCP not authorized, or still refused), the card stays
    `ship-successful`, `tests` names the version production really serves,
    and `open` gets one item with `guide: "web"` and
    `service: "Vercel Dashboard"`, so the card shows "Web-Guide starten" for
    the deploy from the dashboard. Never a click path as text. The manual
    deploy counts against the same rolling limit, so the item says when the
    next slot frees. Tells, the exact item, the guide's path and the slot
    calculation: `deep-knowledge/vercel-rate-limit.md`.
    *Why:* the limit was hit three times (2026-09-05, 2026-11-06 twice); each
    card named the production lag but left the way out to the user as prose.

13. **Analytics catalogue stays green.** A diff that touches
    `src/app/core/analytics/events.ts` or adds a `track(` call needs
    `npm run check:analytics-events` green. It is part of `prebuild`, so
    `npm run build` runs it (own Bash call, rule 7). For a new event the PR body
    says that `npm run analytics:sync` (and, for a new dashboard tile,
    `npm run posthog:apply`) is the owner's follow-up — both need the personal
    API key, `docs/analytics/posthog-setup.md`.
    *Why:* the catalogue is the only list of what the app may send; a raw
    `capture('…')` or an unnamed event breaks the PostHog reports silently.

14. **CHANGELOG lines feed the "Was ist neu" page — write them for it.**
    `scripts/gen-release-notes.js` (prebuild) turns every bullet into an entry of
    `/release-notes`, with a topic (`area`) for the "Diese Woche" notice and an
    optional link. So every new bullet:
    - **opens with its area** where one fits: `News: …`, `Codex: …`,
      `Data Uploader 0.90.0: …`, `Starscape 0.13.0: …`, `Browser extension 0.1.7: …`.
      The other apps of this repo write into this one CHANGELOG too; their name at
      the start gives the entry its app tag on the page.
    - **ends with `→ /route`** when it is about a page or an element a reader can
      open: `- News: the events notice drops duplicates. → /verse/news`. Query and
      fragment are allowed (`→ /codex/fps#weapons`), a detail page too
      (`→ /codex/ship/aegs_gladius`). Leave it off for admin-only pages and for
      changes without a place. The generator strips the marker from the text,
      renders it as a real anchor and drops (with a build warning) a route whose
      first segment the app does not know. A path already in the prose that is
      exactly a static route (`/verse/news`) links by itself.
    Parser and topic table: `scripts/lib/release-notes-parse.mjs`
    (tests: `scripts/release-notes-parse.test.mjs`, part of `test:gate`).
    *Why:* admin feedback #523 (2026-12-19) — a weekly top-3 above the timeline
    and links from new entries to the page they are about, for every app.
