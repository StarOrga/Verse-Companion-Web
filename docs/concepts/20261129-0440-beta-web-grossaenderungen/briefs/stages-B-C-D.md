# Briefs for the next Etappen (written during the 2026-11-29 polish run)

Round 1 is Etappe A (HQ-Redesign). The owner starts B, C or D from the ☰ panel. Each Etappe is a `decision` round with
`data-analysis="full"`, German text, the real screenshots in `docs/concepts/assets/polish-run-20261129/`
(locally untracked; also on branch `docs/polish-run-20261129-assets`) as `[data-example]` pairs, mock CSS prefixed `.d1-`.
Constraint for every Etappe: the ship detail page stays untouched.

## Etappe B — Crew-Aufträge (Regolith-Ersatz)

- Source: `docs/concepts/mining-crew-ops-prototype.md`, research `docs/concepts/research/regolith.md`.
- Prototype: branch `concept/mining-crew-ops` (pushed), routes `/hq/mining`, `/hq/mining/new`, `/hq/mining/:id`,
  `/codex/refinery`. Data in localStorage only, sample values tagged "Beispieldaten".
- Screenshots: `mining-proto-1..14-<desktop|phone>.png` (1 list open, 2 list paid, 3 empty, 4 new default, 5 new filled,
  6 salvage, 7 refining + timer, 8 salvage sold + paid ticks, 9 ROC paid, 10 record-sale prompt, 11 reference calculator,
  12 methods, 13 stations, 14 data sources).
- Topics: "Grundsatz" (go: build S2 / another prototype round / drop; own HQ page vs inside an Einsatz; owner-only v1 vs
  shared crews) and "Regeln" (default split equal / role / custom; role weights fixed vs per group; refinery fee typed vs
  calculated; guests without account yes/no; reference as codex tool page vs codex kind; name "Crew-Aufträge").
- Recommendations from the write-up: own HQ page with optional Einsatz link; owner-only v1; equal split; fixed role
  weights; typed fee prefilled from estimate; guests allowed; codex tool page now; name Crew-Aufträge.
- Effort: S2 (private orders, real materials and prices) ≈ 2–3 sessions; shared crews another 2–3.
- Data plan: ore compositions and refinery methods are not extracted yet (uploader release + migration); see
  `regolith.md` § 4.

## Etappe C — Starhead-Ideen

- Source: `docs/concepts/research/starhead.md` § 4.
- Already shipped tonight (small additions): price age on non-ship item pages, compare legend incl. "lower is better",
  share button on codex index and FPS list.
- Decide (multi): commodity price table, trade route finder, mining explorer (shared with B), shop pages, crowd price
  refresh with plausibility check, public data API, "what can I craft from what I own" filter, stat range filters.
  Recommendation order from the research: commodity table → route finder (same UEX source), stat filters, craft-from-own.

## Etappe D — Weitere Kandidaten (not built)

- `/admin/feedback` two-pane board (list left, thread + composer right) — `adm-fb-top-desktop.png`.
- `/admin` long scroll → anchored sections or tabs — `adm-users-after-0-desktop.png`.
- Data Uploader: resource dock redesign (6.5–10 px labels) — `uploader-install-before.png`; done screen summary of
  silhouettes and 3D models — `uploader-done-after.png`.
- Codex data extraction gaps (uploader release): armour resistances + carry capacity, mining laser/module stats,
  commodities (price, instability), shield resistances, FPS fire modes (single vs burst).
- Backend: advisor-hardening migration on branch `review/advisor-hardening-migration` (search_path, 56 policies to
  `(select auth.uid())`, revokes, FK indexes) → review then `npm run db:push`; enable leaked-password protection in the
  Supabase dashboard; `/v1/news` has no writer (cron needed or drop the endpoint).
- Owner decisions: the undefined `--sc-fg` token (45 uses, text inherits today); the app date format
  "September / 30 / 2026" (feedback 38b3d25a); shotgun DPS in rank card and ship loadout stats ignores pellets
  (fix touches the ship page).
