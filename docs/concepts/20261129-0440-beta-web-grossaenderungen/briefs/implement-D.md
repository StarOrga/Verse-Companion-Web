# Implement brief — Etappe D (round 12, submission v22)

Scope = exactly what round 12 accepted. Source of truth: `rounds/12.html` (baked with the owner's answers) and
`briefs/12.md`. Nothing ships in this step; the one ship of the whole concept comes after the stage D report.

## The owner's answers (v22)

| Decision | Answer | Note |
|---|---|---|
| r12-d-board | build — two-pane feedback board | "aber nur die neue version des feedback boards also die beta verison": only the beta view gets it, the classic board stays as it is |
| r12-d-adminnav | anchors — sections with anchors + a sticky in-page bar on `/admin` | |
| r12-d-dock | build — uploader resource dock on the StarUI scale | |
| r12-d-done | build — silhouettes and 3D models on the uploader done screen | |
| r12-d-gaps | armour, shields, firemodes, mining (commodity NOT) | |
| r12-d-advisor | review — adversarial review on the branch, then into the final ship | db:push only at the ship, with the owner's go |
| r12-d-news | writer — `fetch-verse-news` also writes `news_cache` | cron migration + duplicate rule; deploy only at the ship |
| r12-d-fg | replace — every `--sc-fg` use → matching StarUI text token | the energy-dock use on the ship page stays |
| r12-d-date | written — "30. September 2026" / "September 30, 2026", with time "29. November 2026, 03:13" | replaces the owner's earlier slash spec (feedback 38b3d25a) |
| r12-d-shotgun | **lift** — the ship-page freeze is lifted for this fix only | deviates from our recommendation |
| r12-d-holo | **lift** — the ship-page freeze is lifted for these links only | deviates from our recommendation |

## Binding constraints

- The ship detail page (classic + beta, Holotisch) stays frozen EXCEPT the two lifted items (B6), and there only the
  lines those two fixes need. The classic non-ship item view (`codex-detail-classic.component.ts`) stays frozen.
- No `db:push`, no migration applied anywhere, no function deploy, no push, no PR.
- New migrations are files only; their apply order is recorded for the ship.
- Governor pressure is set (the owner is gaming): one implementing agent at a time, touched-file tests only, the full
  suite once at the end; heavy steps wait.

## Bündel

### B5 — Tokens and date format
- `--sc-fg`: replace every use in `src/` with `--sc-fg-0` / `-1` / `-2` by what renders there today (inherited colour
  → the token that matches the parent's text colour). Leave the one in the ship-page energy dock untouched.
- `src/app/core/locale/date-format.ts` (pipe `scDate`): month written out, order by region, no ` / `; with time
  "29. November 2026, 03:13" (DE) / "November 29, 2026, 3:13 AM" (EN by region). Call sites stay; update specs.

### B1 — Admin (nach: B5)
- `/admin/feedback`: two panes from desktop width — list left stays put, the selected thread with history and composer
  right. **Beta view only**; the classic board renders as today. Phone: the single list, a thread opens as its own view.
- `/admin`: sections with anchors and a sticky in-page bar ("Einladungsanfragen · Auffällige Konten · Personen", by the
  sections that exist); each section linkable by `#id`; everything stays on one page.

### B6 — Ship page, the two lifted items (nach: B1)
- Shotgun DPS: rank card and loadout stats of the ship page count all pellets per shot, reusing the weapon page's
  calculation (`codex-weapon-ballistics.ts`). Touch only what that needs; a spec proves 8 pellets × 11 = 88.
- Holotisch item view: shop links (`/codex/shops/<id>`) and material links, reusing the stage C helpers
  (`terminalRoute`, `materialRoute`, `materialIdForIngredient`). Real anchors. Nothing else on the ship page changes.

### B4 — News writer (nach: B6)
- `supabase/functions/fetch-verse-news`: also upsert what it fetches into `news_cache` with a rule against duplicates;
  a new migration schedules the call (pg_cron), file only. Function tests via `npm run test:functions`.
- Advisor hardening: a read-only redteam review of branch `review/advisor-hardening-migration` runs separately; its
  findings get fixed and the migration merged into this branch afterwards (orchestrator).

### B2 — Uploader UI (nach: B4)
- Resource dock (CPU/RAM/disk): every label ≥ 13 px, dials with room for their number, radii and spacing on the scale.
- Done screen: two more tiles next to today's counters — silhouettes and 3D models; a missing part shows the run's
  warning, never a zero. The counts already exist in the upload step.

### B3a — Data gaps, extraction (nach: B2)
- Uploader extraction (`data-uploader/python` and its tests): armour resistances per damage type + carry capacity,
  ship shield resistances per damage type, FPS weapon fire modes (single / burst / …), all mining laser and mining
  module values. No estimates: a value missing in the game files stays absent.

### B3b — Data gaps, Codex display (nach: B3a)
- Codex shows the new values where they belong: armour item page, shield component page, FPS weapon page (modes),
  mining laser and module pages. Without a run of the new uploader version these places show nothing, no placeholder
  number. Not on the ship detail page.
