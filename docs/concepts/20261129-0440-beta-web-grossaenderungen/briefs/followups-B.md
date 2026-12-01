# Follow-ups of the stage B report (finalize v8, 2026-12-01)

Source: the owner's finalize of round 8 (`docs/concepts/20261129-0440-beta-web-grossaenderungen-decisions-r8.json`,
submission `sub-mx4u4pgu-ao27cap8`). `final: false`, no ship, next stage C. Four of the five findings were routed to
"Jetzt umsetzen"; `oq-internal-names` was left out (dropped, internal names stay). The full English text of every
finding is the `description` of its item in that file: read it, it is the brief for the item.

Three answers the owner gave in chat on 2026-12-01 (asked because two findings were open questions):

- Review clicks v9 to v13 on the stage A page: **"Nein, war ein Versehen"**. Discarded, no review round.
- `oq-salvage-refining`: **"Ja, mit Raffinerie-Schritt"**. Offered wording: "Ein Bergungsauftrag kann wie ein
  Bergbauauftrag Methode, Station, Gebühr und Timer haben, wahlweise. Die Bergungs-Rohstoffe und ihre Stations-Boni
  kommen in die Liste."
- `oq-fee-estimate`: **"An deinen Aufträgen"**. Offered wording: "Die Schätzung lernt aus dem, was du in früheren
  Aufträgen als Gebühr und Laufzeit eingetragen hast, je Methode. Ohne eigene Werte bleibt der Richtwert, klar
  beschriftet."

## Binding rules for every item

- Worktree `P:/Projects/Verse-Companion-Web/.claude/worktrees/website-design-polishing-run-eefbe8`. Commit nothing,
  push nothing, deploy nothing, apply no migration, write to no database. Never run `npm run db:push` or
  `npm run functions:deploy`.
- The ship detail page stays unchanged (`src/app/codex/detail`, `codex-holo*`, everything rendering `/codex/ship/*`
  and `/hq/hangar/:id`), classic and beta.
- Project rules: `CLAUDE.md`, `.claude/deep-knowledge/design-system.md` (StarUI tokens and catalog; mark anything new
  or off-scale `ds-new: <reason>` or `ds-ok: <reason>`; list every deviation in the report; radius 2/4/8/pill, text
  >= 13px, 4px spacing steps), `.claude/rules/*.md`. User-facing strings through ngx-translate (de + en; the thirteen
  machine tables fall back to English, `translation-files.spec.ts` stays green).
- The migration `supabase/migrations/20261130110000_hq_work_orders.sql` is not applied anywhere and is edited in place
  when the schema must change; then `node check-work-orders.mjs --pg 17` / `--pg 19` and
  `node redteam-work-orders.mjs --pg 17` / `--pg 19` in `P:/Projects_scratch/hq-migration-check/` stay green
  (extend the check for what you add).
- Browser runs: reuse the checker's helpers in `P:/Projects_scratch/hq-redesign-shots/crew/qa/` (`qa-lib.cjs`: mocked
  orders, signed-in test account). Never read or print the test account token, never sign it out, abort every non-GET
  Supabase request except read-only RPCs, confirm no writing dialog.
- Tests: run typecheck, ESLint on changed files and the specs of the areas you touched. Not the full suite, not the
  build: the orchestrator runs them once. If the resource governor refuses a command, wait once with its `wait`
  command and re-run the same command once; do not loop.

## F1 · `oq-fee-estimate` — the estimate learns from the owner's own orders

- The prefill of refinery fee and run time (`estimateRefinery` in `src/app/hq/mining/data/work-order-payout.ts`, used
  by `mining-order-edit.component.ts`) follows the owner's own earlier orders when there are any: per refining method,
  from orders where the owner **typed** the value (a value that merely followed the estimate is never a sample, or the
  estimate would feed itself). Scale by raw amount (fee per raw SCU, minutes per raw SCU), take the median, need at
  least two samples for a method; decide and state how old or how many samples count.
- Without own samples the rough guide stays, labelled as today. With samples the form says so in plain words
  ("aus deinen letzten n Aufträgen mit dieser Methode" / English equivalent) next to the two fields and on
  "Schätzung übernehmen".
- If the stored order cannot tell a typed value from a followed estimate today, add that to the model (and to the
  unapplied migration, with its check).
- Shared (read-only) orders of friends are never samples.
- Specs: no samples → rough guide; one sample → rough guide; two and more → median, per method; a followed estimate is
  ignored; salvage orders with a refinery step (F4) count like mining orders.

## F4 · `oq-salvage-refining` — salvage orders get an optional refinery step

- A salvage order can have the same refinery block as a mining order (method, station, fee, run time, timer), optional:
  a salvage order without it works exactly as today (collected → sold → paid).
- The raw structural-salvage inputs and their station bonuses from `docs/concepts/research/refining-reference.md`
  go into `src/app/hq/mining/data/work-order-reference.ts` with their source and trust level, and show on
  `/codex/refinery` like every other material.
- Status flow, refinery timers on "Jetzt", the card figure on "Planen", the payout table and the yield formula work for
  a refining salvage order as for a mining order. Check every place that branches on the order kind (grep `kind`), and
  the server-side checks in the unapplied migration.
- Specs for the status flow, the payout of a refined salvage order and the form (refinery block optional for salvage).

F1 and F4 share files (`mining-order-edit.component.ts`, `work-order-payout.ts`, the services): one agent builds F4
first, then F1.

## F2 · `oq-price-batch` — live prices in one request

- `supabase/functions/commodity-prices` accepts a list of commodity ids and returns all prices in one response; the
  single-id form and `?list=commodities` keep working; caching as today; function tests under
  `supabase/functions/**` (`npm run test:functions`).
- `src/app/hq/mining/data/work-order-prices.service.ts` loads all materials in one request. **The deployed function is
  the old one until the ship**: when the answer is not the batch shape, fall back to the per-id requests, so nothing
  breaks before the deploy (spec for both paths).
- The loading and source labels (`mining.price.loading`, `priceLabel` in `mining.ui.ts`) keep working.
- Do not touch `work-order-payout.ts`, `mining-order-edit.component.ts` or `work-order-reference.ts` (another agent
  edits them).

## F3 · `oq-shared-under-13` — shared text below 13px

- Raise to at least 13px: the page-header eyebrow (12px phones, 11.52px beta desktop, 10.8px classic desktop,
  `src/app/shared/page-header/`), and in the classic shell the breadcrumb links, the secondary `scAction`
  (`src/app/shared/action/`) and the `sc-segmented` buttons (all 12.3px / 0.82rem). Use the existing floor tokens
  (`--sc-fs-ui-min`, `--sc-fs-floor`) the way stage A did for the primary action and the section rail.
- The ship detail page keeps its old values: pin them under `html[data-sc-ship-freeze]` (`src/app/shell/lane/ship-freeze.ts`,
  the block in `src/styles.scss` stage A added) and prove it: computed font sizes and box sizes of those four building
  blocks on `/codex/ship/AEGS_Gladius` (classic and beta, 1440×900 and 390×844) before and after are identical
  (take the "before" from a `git worktree add` of HEAD in a scratch folder or from `git stash`-free means; remove the
  worktree afterwards).
- Everywhere else: check the widest labels at 390px (secondary actions in page headers, segmented switches with three
  and more options, long breadcrumbs): nothing clipped, nothing off the edge, no new wrap that breaks a bar. Fix what
  the larger text breaks.
- `npm run check:design` counts fewer sub-13px places than before (173); report the number.
- The local 13px floor the fix round added for the form's secondary action (`ds-ok` in
  `mining-order-edit.component.ts`) becomes unnecessary: leave that file alone (another agent edits it) and name it in
  your report so the orchestrator removes the pragma afterwards.
