# Follow-ups of Etappe A (HQ-Redesign) — close-out of the stage report, 2026-11-30

Submission `sub-mx3kqvg0-g75i5qh2` (page version 6, action `finalize`, stage A, `final: false`, `ship.run: false`).
The owner routed **all five findings of the report to "Jetzt umsetzen"**. Payload:
`docs/concepts/20261129-0440-beta-web-grossaenderungen-decisions-r6.json`. Nothing ships in this step.

Where: the session worktree `P:/Projects/Verse-Companion-Web/.claude/worktrees/website-design-polishing-run-eefbe8`
(branch `claude/website-design-polishing-run-eefbe8`; the HQ redesign is committed there: `558fc18ea`, `af079fe76`).

## Binding for every item

- **The ship detail page (classic and beta) stays untouched**, pixel for pixel. A change to a shared building block that
  would show there is pinned back to today's values inside that page (marked `ds-ok: ship detail page frozen for this
  run`) or left out; say which.
- No cloud database writes, no `npm run db:push`, no deploy, no push, no PR, no commit (the orchestrator commits).
- StarUI: read `.claude/deep-knowledge/design-system.md` first; tokens only, radius 2/4/8/pill, text ≥ 13px, 4px
  spacing; `ds-new: <reason>` / `ds-ok: <reason>` at the definition of anything new or off-scale.
- Every user-facing string through ngx-translate (`public/i18n/de.json` + `en.json`; other tables only through
  `node scripts/i18n-sync-tables.mjs` when a key is removed). Navigations are real anchors. No native dialogs.
- `.claude/rules/ui-render-sites.md`: list every render site of a block before moving or restyling it.
- Use Edit/Write for file changes. Several agents work in this checkout at once on disjoint files: touch only yours.
- An item that cannot be built is reported as **not built, with the exact reason**; never quietly reduced.

## The five items (title and description exactly as the report carried them)

### 1 · `oq-ship-place-insights` — [FEATURE] Add most used ship and most visited place to the HQ statistics insights
> The HQ Start statistics band (src/app/hq/start/hq-insights.ts) ranks insight sentences built from hq_stats('30d') and
> the logbook events. The implement brief of the HQ redesign also named 'most used ship' and 'most visited place'.
> Neither could be built: no logbook event carries the ship in use, and qt.arrived has no documented location field.
> Needed first: the desktop app has to send the ship (e.g. on session start / vehicle entered) and a resolvable place
> on arrival; then add two insight kinds with tests against a real response.

Report text the owner saw: „Nicht umgesetzt, weil die Spieldaten weder das genutzte Schiff noch den besuchten Ort
enthalten.“ — and still chose "now". So: make a real attempt. Find out what the data really holds (every event kind the
desktop app writes, the live/session tables, the stock places) before concluding anything.

### 2 · `oq-move-log-line` — [FEATURE] Show a stock move as its own line in the Load log
> The new Move action in HQ Storage (src/app/hq/stock/hq-stock-move.service.ts) carries an entry's existing Load-log
> rows to the target place, but the move itself is not logged: hq_inventory_removals.kind has a check constraint
> without a 'move' value, and the table grants select/insert/delete only. Add a migration that allows kind = 'move'
> (with from/to location), write one row per move in the service, render it in the Load log
> (src/app/hq/stock/hq-stock-log.component.ts) and add i18n keys de/en. Verify the migration on a throwaway copy like
> 20261129120100_hq_spot_places.sql (P:/Projects_scratch/hq-migration-check/check.mjs).

### 3 · `oq-phone-bottom-lane` — [FEATURE] Give the whole shell one phone bottom lane
> Parked by the owner in round 1 of the concept 20261129-0440-beta-web-grossaenderungen (decision d-hq-lane: 'Ja, als
> eigener Schritt — ≈ 1 Tag, ein eigener PR für die ganze Shell'). Today each page positions its own bottom surface
> (HQ page bar, selection bars, trays) around the feedback launcher and the launcher dial via --sc-float-bottom /
> --sc-fab-clear-*. Build one shell-wide lane on phones that pages dock into, so a page bar, the dial and the launcher
> never compete. Start from src/app/hq/hq-page-bar.component.ts and the PAGE FRAME / float tokens in src/styles.scss.

### 4 · `oq-text-under-13` — [DESIGN] Raise text below 13px to the design-system floor
> Found by the independent check of the HQ redesign (measured computed font sizes, none added by that diff): the
> primary scAction label renders 12.48px, the section-rail label 12.8px, and older parts of HQ Storage 9.92–12.8px.
> The design system's floor is 13px (CLAUDE.md, .claude/deep-knowledge/design-system.md). The primary action label is
> a shared building block (src/app/shared/action/), so a change shows on every page: check the widest labels on phones
> before raising it. npm run check:design reports the drift.

### 5 · `oq-reserve-select` — [BUG] Reserve dialog: picking an option reopens the select list
> Same bug class as the one fixed in the add dialog during the HQ redesign
> (src/app/hq/stock/hq-stock-popup.component.ts:412): an sc-select wrapped in a label reopens its list when an option
> is clicked, because the click bubbles to the label. src/app/hq/stock/hq-reserve-dialog.component.ts lines 61 and 82
> still use the label pattern (ESLint flags both). Not reproduced live yet. Fix: replace the wrapping label by a div
> with an explicit label association, as in the add dialog and the move dialog; add a component test that picks an
> option and asserts the list is closed.

## Acceptance

Per item: built / partly built / not built → evidence (file:line, test name, screenshot path). An independent check that
built nothing then verifies each item against its text above on the real pages (signed-in test session, beta shell,
1440×900 and 390×844) and runs the full gates.
