# Implement brief — Etappe A (HQ-Redesign), implement click of round 5 (2026-11-29)

Submission `sub-mx294jkg-j8low08h` (page version 5, action `implement`, stage A, Live-Treue on). This file replaces the
brief of submission 1 (prototype iteration 3); what that iteration built is the base and listed under „Standing“.

Decisions, one file per round (repo root = integration worktree):
`docs/concepts/20261129-0440-beta-web-grossaenderungen-decisions.json` (round 1), `…-decisions-r2.json`, `…-decisions-r3.json`,
`…-decisions-r4.json`, `…-decisions-r5.json`.

## Where the work happens

- Build location: the session worktree `P:/Projects/Verse-Companion-Web/.claude/worktrees/website-design-polishing-run-eefbe8`
  (branch `claude/website-design-polishing-run-eefbe8`). `feat/hq-redesign` (= `origin/main` 66403ada7 + the prototype's
  five HQ commits ported on top, typecheck green) is merged into it, because agents of this session cannot write into
  another worktree. The old prototype branch `concept/hq-redesign` stays as it is.
- The mocks (binding spec) live in the integration worktree
  `P:/Projects/Verse-Companion-Web/.claude/worktrees/website-design-polishing-run-eefbe8/docs/concepts/20261129-0440-beta-web-grossaenderungen/`:
  - `assets/05/round.tpl.html` + `assets/05/design.css`: the readable source of round 5's mocks (new blocks carry `.b-` / `.v1-` /
    `.v2-` classes; captured live markup is pulled in by `@live` / `@content` / `@part` directives).
  - `rounds/05.html`: the frozen round (design `r5-d2` „News-Band“: screens `r5-d2-s1` Start · App aus, `r5-d2-s2`
    Start · App läuft, `r5-d2-s3` Start am Handy; design `r5-d1`: `r5-d1-s3` Lager, `r5-d1-s5` Lager am Handy).
  - `assets/04/round.tpl.html` + `assets/04/design-b.css`: round 4's design B (`r4-d2`), where the Lager layout comes from.
  - `assets/05/shots/live-hq-desktop.png`, `live-hq-desktop-rail-hover.png`, `live-hq-phone.png`: the rail and the phone bar as
    main renders them today.
- Hard limits: the ship detail page (classic and beta) stays untouched. No cloud database writes, no `npm run db:push`,
  no deploy, no push, no PR. Do not commit (the orchestrator commits). StarUI rules: read
  `.claude/deep-knowledge/design-system.md` first; tokens only, radius 2/4/8/pill, text ≥ 13px, 4px spacing; mark new
  UI `ds-new: <reason>` / `ds-ok: <reason>` at its definition. Every user-facing string through ngx-translate
  (`public/i18n/de.json` + `en.json` only). Navigations are real anchors. One `primary` scAction per page at most.

## Which variant is built (the orchestrator's reading, named in the final report)

The owner set no favourite star in round 5 and wrote one remark, on the banner of variant 2 „News-Band“. Built is
**variant 2's layout** (Next-step card · two columns Storage · Plan · a banner across the width) **with the banner turned
from news into intelligent statistics**. Variant 1's third column is not built: with statistics in it, it would be round 4's
Stats column again, which the owner called „nicht soo wichtig“ and wanted as a banner. The separate quiet statistics line
under the banner (variant 2's footer line) is dropped, because the banner now carries the statistics.

## Checklist — every line with its source quote; the quote wins over the line

### Round 5 (overrides everything before it)

- **A1 · Banner = intelligent statistics.** Quote (pin `r5-d2-s1-a3`, on the news banner, question „Was soll
  ‚intelligent‘ für dich heißen?“): **„kein news, eher statistik! die aber intelligent“**
  → The banner across the width under the two columns shows statistics about the player's own data, as **insights, not
  bare counters**: each insight is a sentence with its figure and, where the data allows, a comparison or a reason
  (a trend against the period before, a record, a notable gap, the most used ship or place). Built only from data the
  HQ already has (`src/app/hq/stats/**` and the services it reads): read them first, list in the report which insights
  exist and from which fields. Ranked by relevance, the top three shown: one lead (display type) and two beside it;
  „Stats ›“ leads to `/hq/stats`. With no statistics yet: one quiet line that says so, never invented figures, never the
  empty banner frame alone. Layout and frame: the news banner of `r5-d2-s1` (`.v2-` rules in `assets/05/design.css`),
  same place, same width, same head.
- **A2 · News leave the HQ Start.** Same quote. → No headlines, no patch verdict, no „All news“ link on the Start page.
  Nothing of the news feature itself changes.

### Round 4 (favourite `r4-d2` „Lagebild“)

- **B1 · The rail carries the HQ navigation.** Quote (pin `r4-d2-s1-a1`, on the tab row under the title): **„Ne, die
  leiste links am bildschirm rand können wir behalten“**
  → Every HQ page shows the left-edge rail main has today: `HqRailComponent` (`src/app/hq/hq-rail.component.ts` on main,
  it feeds `SectionRailComponent`, `src/app/shared/section-rail/section-rail.component.ts`: fixed at the left screen edge
  ≥ 1024px, vertically centred, 36px icon stops, the name slides out on hover/focus, the stop in view has a light bar
  and `aria-current`, a long hover names the hotkey). Five stops in today's order Start · Storage · Now · Plan · Stats.
  New: a stop is a real anchor to its sub-page (`/hq`, `/hq/storage`, `/hq/now`, `/hq/plan`, `/hq/stats`) and
  `aria-current="page"` follows the route. Hotkeys as the rail defines them today.
- **B2 · The tab row and the „Now“ pill go.** Same quote. → `sc-hq-nav` (tab strip with the live pill,
  `src/app/hq/hq-nav.component.ts` on the build branch) is removed from the Start page and from every sub-page header;
  delete the component, its spec and its now unused i18n keys once nothing renders it.
- **B3 · Phones keep today's bottom page bar.** Our reading, shown in round 5 as pin `r5-d1-s4-a1` („Am Handy gibt es
  links keine Leiste: wir behalten die heutige untere Leiste. Passt das?“), left without objection.
  → Under 1024px `HqPageBarComponent` (`src/app/hq/hq-page-bar.component.ts` on main: sticky bottom bar, five tabs) with
  route links like the rail. It must not sit under the feedback launcher or the launcher dial (CLAUDE.md „Phones: nothing
  floats under the feedback launcher“; compare `assets/05/shots/live-hq-phone.png`).
- **B4 · Live state on the Now stop.** Round 2, `r2-d-hq-now` = „Pill neben der Leiste, immer sichtbar — Grauer Punkt
  ohne Spiel, grüner Puls bei Live-Daten; am Handy nie weggescrollt.“ The pill is gone (B2); its signal moves:
  → while the game sends live data the rail's Now stop and the phone bar's Now tab carry the green live dot
  (`r5-d2-s2`, pin „ein kleiner grüner Punkt“); no dot otherwise. `--sc-success`, pulse off under reduced motion.
- **B5 · No Now band; statistics stay quiet.** Quote (pin `r4-d2-s1-a2`, on the Now band): **„ne, da eher gern
  statstik aber tertiary sichtbar info“** → no Now band on Start. The statistics banner (A1) is visibly quieter than the
  Next-step card: no primary action, no strong frame, body text in `--sc-fg-2`, only the lead insight in display type.
- **B6 · Two columns Storage · Plan, statistics as a banner.** Quote (pin `r4-d2-s1-a4`, on the three columns):
  **„finde ich gut, wobei statstiics ist nicht soo wichtig und kann eher ein banner mit interessanten / letzten
  intelligenten news sein“** (read together with A1) → Start shows Storage and Plan as two equal columns with real
  figures as in `r5-d2-s1` (Storage: ships · sets · items, top place, stale count in `--sc-warning`, „View storage ›“;
  Plan: the Operation with progress, „Propose Einsätze“ as secondary, „Open planning ›“); the banner sits below them.
- **B7 · Next step leads with Now.** Quote (own pin on the Next-step card's second line): **„Next step sollte immer now
  sein, außer wenn now nix drin ist, dannn inventory etc.“**
  → One Next-step card with exactly one primary action, fixed order: (1) Now, while the game sends live data: where
  you are and what runs, primary „Open Now“ (`r5-d2-s2`); (2) else Storage, when its count is stale or entries lack a
  place: primary as in `r5-d2-s1`; (3) else Plan, when an Operation has no Einsätze; (4) else a calm „all set“ state
  without a primary. No second candidate inside the card. A quiet status line in the card says why (app off · last seen …
  / live · as of …).
- **B8 · The „App off … Start now“ pill leaves the HQ pages.** Part of the accepted mocks (round 4 B, round 5 both
  variants): its message lives in the Next-step card's status line and on the Now page. → `sc-hq-app-launch` is no
  longer rendered as a floating pill on HQ pages; „Start app“ stays reachable from the card and the Now page.
- **B9 · Lager: two control rows instead of five.** Round 4 design B, kept in round 5 (pin `r5-d1-s3-a1` „Das Lager wie
  in Runde 4 gewählt: zwei Steuerzeilen …“, no objection). → Row one: segment All · Inventory · Hangar · Collections +
  „No location“ + place select + view switch (Overview · Table) + „Add an entry by hand“; row two: the filter chips with
  „Reserved“ and „Dismantlable“ at its end. The quick-entry line folds behind the add action. Place groups and Load log
  as today. Phones as `r5-d1-s5` (segment scrolls, place select full width, chips in one scrolling line).
  Mock: `r5-d1-s3` / `r5-d1-s5`, source `assets/04/round.tpl.html` (`r4-d2-s2`, `r4-d2-s4`) + `assets/04/design-b.css`.

### Round 3 (all four as recommended)

- **C1 · Move existing stock to a spot.** `r3-d-hq-move` = **„„Verschieben“-Aktion vor dem Ausliefern bauen — ≈ ½ Tag;
  ein vorhandener Eintrag zieht mit einem Schritt auf einen Spot um.“** → An existing stock entry gets a „Move“ action
  (row menu / detail of the entry) that sets its place to another place, saved spots included, in one step; undo or
  confirm as the stock's other actions do it; reservations and the Load log follow the entry. Unit tests.
- **C2 · Migration checked on a copy.** `r3-d-hq-migration` = **„Auf einer Kopie prüfen, dann einspielen —
  Schreibschutz und SQL-Join greifen; vorher läuft sie einmal gegen eine Kopie der Datenbank.“**
  → `supabase/migrations/20261129120100_hq_spot_places.sql` (renamed during the check: version 20261129120000 collided
  with another migration on main) runs once against a throwaway copy of the schema it touches
  (no Docker on this machine: an embedded Postgres such as PGlite fed from `supabase/migrations/`, outside the repo),
  with a test of the write guard (own live spot accepted, foreign or deleted spot rejected) and of `hq_spot_stock()`.
  Applying it to the cloud project is **not** part of this order: it happens with the ship (out-of-band deploy step).
- **C3 · Finish it.** `r3-d-hq-next` = **„Fertig bauen und ausliefern — ≈ 1,5–2 Tage mit deinen Antworten zu Bestand und
  Migration, Tests für Krümel und Dialog und einem vollen Testlauf; ersetzt danach die Scroll-Landing.“**
  → Tests for the phone crumb rule and for the add dialog's spot select; a full test run (`npm run typecheck`,
  `npm run lint`, `npm test`, `npm run build`) green; under the beta shell the new HQ replaces the scroll landing.
  Shipping itself is the close-out step after this report, not this order.
- **C4 · Iteration 4 is the base.** `r3-d-hq-built` = „Stimmt — Krümel und Ortsmodell gelten als umgesetzt.“

### Standing from rounds 1–2 (built in the prototype, must survive this build)

- **D1** English routes `/hq/storage`, `/hq/plan`, `/hq/now`, `/hq/stats` with every old address redirected
  (round 1 `d-hq-routes` „Englisch: /hq/storage, /hq/plan … — Einheitlich mit Hangar/Locker; alle Weiterleitungen werden
  umgeschrieben.“).
- **D2** No „HQ“ eyebrow (round 1 `d-hq-eyebrow` „Weglassen“); phones show the crumb „HQ ›“ above the title
  (round 2 `r2-d-hq-phone-area` „„HQ“-Krümel über dem Titel am Handy — Eine kleine Zeile „HQ ›“ nur am Handy“).
- **D3** A saved spot is a stock place (round 2 `r2-d-hq-places` „Jetzt vor dem Ausliefern bauen — … ein Spot wird
  Lagerort und Filter“); spots are reached inside Lager, `/hq/spots` redirects there.
- **D4** Not in this order: the shell-wide phone bottom lane (round 1 `d-hq-lane` „Ja, als eigener Schritt“) and the
  entry motion between HQ pages.
- **Replaced** by round 4: the tab order and the Now pill beside the row (round 1 `d-hq-tabs`, round 2 `r2-d-hq-now`) → B1, B2, B4.

## Acceptance

Each implementing agent returns one row per line it owns: line → `done` / `partial` / `not done` → evidence (file:line,
test name, screenshot path). A line without evidence counts as `not done`. An independent check that built nothing
then compares every quote with the real pages (signed-in test account, beta shell, 1440×900 and 390×844) and with the
mock screens named above; its verdict wins.
