# Implement brief — Etappe B · Crew-Aufträge (2026-11-30)

Submission `sub-mx3qxodr-8qhulg1g` (page version 7, action `implement`, stage B). Payload, the authority for every
answer: `docs/concepts/20261129-0440-beta-web-grossaenderungen-decisions-r7.json`. The round the owner answered:
`rounds/07.html` (frozen). Etappe B has this one round.

Where: the session worktree `P:/Projects/Verse-Companion-Web/.claude/worktrees/website-design-polishing-run-eefbe8`,
branch `claude/website-design-polishing-run-eefbe8`. Work only there.

## What the owner answered — word for word

One written remark in the whole round, on `r7-d-costs`: **„GERN AUSWÄHLBAR MACHEN"**. Everything else is a picked
option; the option's own label and consequence are quoted, because that text is what the owner agreed to.

### r7-d-scope — Was umfasst der erste Bau der Crew-Aufträge?
- picked: `shared` (deviates from the recommendation `private`) · hesitation flagged
  > „Private Aufträge und geteilte Crews bauen“ — ≈ 4–6 Sessions. Ein Freund sieht den Auftrag und seinen eigenen Anteil; braucht eigene Zugriffsregeln auf dem Server.
- options offered: `private` „Private Aufträge bauen, Freunde stehen als Namen drin“ · `shared` „Private Aufträge und geteilte Crews bauen“ · `reference` „Nur das Nachschlagewerk bauen“

### r7-d-place — Wo leben die Crew-Aufträge im neuen HQ?
- picked: `plan` · hesitation flagged
  > „Eigene Seite öffnen über Karten auf „Planen““ — 2 Klicks bis zum offenen Auftrag. Der laufende Raffinerie-Timer steht zusätzlich auf „Jetzt“, ausgezahlte Summen auf „Statistik“; die Leiste behält fünf Stopps.
  The option's click path: Leiste: Planen → Karte des Auftrags → Auftrag.
- options offered: `plan` · `rail` „Eigene Seite öffnen über einen sechsten Stopp“ · `einsatz` „Aufträge nur innerhalb eines Einsatzes führen“

### r7-d-link — Wie hängt ein Auftrag mit einem Einsatz zusammen?
- picked: `optional` · hesitation flagged
  > „Verknüpfung anbieten, aber freiwillig lassen“ — Ein Feld „Einsatz“ im Auftrag. Spontane Runs bleiben ein Formular, geplante zeigen ihren Ertrag am Einsatz.

### r7-d-split — Mit welcher Aufteilung startet ein neuer Auftrag?
- picked: `equal`
  > „Mit gleichen Anteilen für alle starten“ — Jeder bekommt denselben Gewinnanteil; niemand muss vorher über Rollen verhandeln.
  (`role` and `custom` stay selectable per order: this sets only the start value.)

### r7-d-weights — Wer darf die Gewichte der Rollen ändern?
- picked: `fixed`
  > „Feste Vorgaben setzen, eigene Gewichte je Nutzer nachreichen“ — Im ersten Bau gelten für alle die Gewichte des Prototyps; eigene Gewichte kommen als eigener Schritt dazu.

### r7-d-fee — Woher kommen Raffineriegebühr und Laufzeit eines Auftrags?
- picked: `typed`
  > „Vom Terminal abtippen, die Schätzung ist vorbelegt“ — Zwei Felder, beide vorausgefüllt; wer nichts ändert, rechnet mit der Schätzung. Später kann die Desktop-App das Ende des Raffinerie-Gangs aus dem Spiel-Log melden.

### r7-d-guests — Dürfen Leute ohne Konto in der Crew eines Auftrags stehen?
- picked: `guests`
  > „Gäste mit Namen zulassen“ — Ein Name genügt; der Gast bekommt Rolle und Anteil wie alle, sieht den Auftrag aber nie selbst in der App.

### r7-d-costs — Wer trägt den Fehlbetrag, wenn der Verkauf die Kosten nicht deckt?
- picked: NONE OF THE OPTIONS (deviates from the recommendation `keep`)
- note, verbatim: **„GERN AUSWÄHLBAR MACHEN“**
- options offered: `keep` „So lassen: anteilig erstatten, kein Gewinnanteil“ · `split` „Den Verlust nach denselben Gewichten teilen“
- Reading (ours, to be named in the report): the order gets a choice between exactly these two rules. A new order
  starts with `keep` (how the prototype works and what the round recommended); the owner did not say which one starts.

### r7-d-data — Mit welchen Zahlen starten Aufträge und Nachschlagewerk?
- picked: `list`
  > „Mit Live-Preisen und einer gepflegten Liste starten“ — Start ohne Warten: Preise kommen live mit ihrem Alter, Erze und Methoden aus einer Liste mit Stand-Datum. Spieldaten ersetzen sie, sobald der Data Uploader sie liefert.

### r7-d-ref — Wo steht das Nachschlagewerk mit Rechner, Methoden und Stationen?
- picked: `codex`
  > „Als Werkzeugseite in den Codex stellen (/codex/refinery)“ — Steht bei den übrigen Spieldaten; Aufträge und Nachschlagewerk verlinken sich gegenseitig. Eigene Materialseiten folgen, sobald Materialien aus dem Spiel gelesen werden.

### r7-d-name — Wie heißt der Bereich in der App?
- picked: `crew`
  > „Crew-Aufträge“ — Deckt Bergbau und Bergung und nennt die Crew.
  Applies to (the round's own words): „Seitentitel, HQ-Karten, Suche, Verweise aus dem Codex".

### r7-d-missing — Was fehlt dir an Crew-Aufträgen, das hier nicht vorkommt?
- picked: `nothing`
  > „Nichts ergänzen, der Umfang ist vollständig“ — Gebaut wird, was deine Antworten davor festlegen.

### „Fest steht" of the round (shown as settled, the owner submitted with it)
> - Ausgeliefert wird nichts vor deinem Review; das Ausliefern ist ein einziger Schritt ganz am Ende des Concepts.
> - Die Schiffs-Detailseite wird nicht angefasst.
> - Geldbeträge werden als ganze Zahlen in einem Typ gespeichert, der nicht überlaufen kann. Regolith brach jenseits von 2 Milliarden aUEC.
> - Ein echter Auftrag braucht Datenbank-Tabellen: Die Migration wird beim Bau geschrieben und auf einer Kopie geprüft, in die Cloud kommt sie erst mit dem Ausliefern.
> - Von Regolith werden keine Begriffe, Namen oder Layouts übernommen.

The briefing also named as build work, not as a question: on phones the prototype's forms and tables run off the
right edge (shots 5, 7, 8, 11, 12).

## Sources (read, do not rebuild from this brief alone)

- `docs/concepts/mining-crew-ops-prototype.md` — what the prototype does, payout math, route map, data model (§ 3),
  game data (§ 4), path to production (§ 5), design-system notes (§ 8).
- `docs/concepts/research/regolith.md` — § 4 data sources, § 5 staged plan, § 6 what not to copy.
- The prototype code: branch `concept/mining-crew-ops`, commits `506a836da` and `a48130354` only (the branch also
  carries unrelated polish merges: never merge the branch). Files: `src/app/hq/mining/**` (orders list, edit, detail,
  payout table, `mining-proto.calc.ts` + spec, `.data.ts`, `.store.ts`, `.types.ts`, `.ui.ts`),
  `src/app/codex/refinery/refinery-reference.component.ts`, routes in `src/app/app.routes.ts` / `src/app/hq/hq-routes.ts`,
  i18n keys in `public/i18n/{de,en}.json` (≈ 265 lines each, read them with `git show 506a836da -- public/i18n/de.json`).
  Bring files over with `git checkout concept/mining-crew-ops -- <path>` for the prototype's OWN new files only; port
  changes to shared files (routes, i18n, shell) by hand onto today's code. The HQ was rebuilt since (Etappe A): rail
  with five stops and sub-pages (`src/app/hq/hq-rail.component.ts`, `hq-page-bar.component.ts`, `hq-routes.ts`,
  `hq-page-frame.component.ts`), the phone bottom lane (`src/app/shell/lane/phone-lane.ts`), English HQ routes.
- Screenshots of the prototype: `docs/concepts/assets/polish-run-20261129/mining-proto-<n>-<desktop|phone>.png`.
- Project rules: `CLAUDE.md`, `.claude/deep-knowledge/design-system.md`, `.claude/deep-knowledge/supabase.md`,
  `.claude/rules/ui-render-sites.md`; patterns to follow: owner-private HQ tables with LWW sync
  (`supabase/migrations/20261101010000_hq_einsaetze.sql`, `20261009090000_hq_sync_contract.sql`), RPC-only shared data
  (`supabase/migrations/20261107120000_real_groups.sql`), the price proxy (`supabase/functions/commodity-prices`,
  `supabase/functions/uex-proxy`).

## Checklist — one line per accepted item; the quote decides, not the line

| # | Item | Source quote |
|---|---|---|
| B-01 | Orders are real: stored per owner in the database (list, new, edit, detail, delete with a danger confirm), no browser-only storage left; a signed-in owner sees their orders on every device | „Private Aufträge und geteilte Crews bauen“ · „Ein echter Auftrag braucht Datenbank-Tabellen“ |
| B-02 | Shared crews: the owner can share an order with crew members who are friends with an account; such a friend sees the order and their OWN share in the app (not the others' payouts unless the design shows a reason), read-only; server-side access rules of their own (no client grant on shared data; blocked or suspended accounts see nothing) | „Ein Freund sieht den Auftrag und seinen eigenen Anteil; braucht eigene Zugriffsregeln auf dem Server.“ |
| B-03 | Place: own page (`/hq/mining`, `/hq/mining/new`, `/hq/mining/:id`), reached from a card group on **Planen** (rail: Planen → the order's card → the order = 2 clicks to an open order) | „Eigene Seite öffnen über Karten auf „Planen““ — „2 Klicks bis zum offenen Auftrag.“ |
| B-04 | The running refinery timer also stands on **Jetzt** | „Der laufende Raffinerie-Timer steht zusätzlich auf „Jetzt““ |
| B-05 | Paid-out totals stand on **Statistik** | „ausgezahlte Summen auf „Statistik““ |
| B-06 | The rail keeps five stops, on desktop and in the phone page bar; no sixth entry anywhere in the HQ navigation | „die Leiste behält fünf Stopps“ |
| B-07 | A field „Einsatz" in the order, optional; an order without one is one form; a linked Einsatz shows the order's yield | „Ein Feld „Einsatz“ im Auftrag. Spontane Runs bleiben ein Formular, geplante zeigen ihren Ertrag am Einsatz.“ |
| B-08 | A new order starts with the equal split; by role and custom shares stay selectable per order | „Mit gleichen Anteilen für alle starten“ |
| B-09 | Role weights are the prototype's, fixed for everyone (pilot 1.25 · miner, salvager, turret 1 · scout, hauler 0.75 · refiner 0.5); no editing of weights | „Im ersten Bau gelten für alle die Gewichte des Prototyps“ |
| B-10 | Refinery fee and run time are two typed fields, both prefilled with the estimate; unchanged fields calculate with the estimate | „Zwei Felder, beide vorausgefüllt; wer nichts ändert, rechnet mit der Schätzung.“ |
| B-11 | Crew members without an account: a name is enough, role and share like everyone; a guest never sees the order | „Ein Name genügt; der Gast bekommt Rolle und Anteil wie alle, sieht den Auftrag aber nie selbst in der App.“ |
| B-12 | The shortfall rule is selectable per order between „anteilig erstatten, kein Gewinnanteil" and „Den Verlust nach denselben Gewichten teilen"; the payout table follows the chosen rule, with tests for both; a new order starts with the first | „GERN AUSWÄHLBAR MACHEN“ |
| B-13 | Sale prices come live through the existing price proxy and show their age; ores, the nine methods and station bonuses come from a maintained list that shows its date; no number is presented as game data that is not | „Preise kommen live mit ihrem Alter, Erze und Methoden aus einer Liste mit Stand-Datum.“ |
| B-14 | The reference (yield calculator, materials, methods, stations) is a tool page in the Codex at `/codex/refinery`; orders and reference link to each other | „Als Werkzeugseite in den Codex stellen (/codex/refinery)“ — „Aufträge und Nachschlagewerk verlinken sich gegenseitig.“ |
| B-15 | The area is called „Crew-Aufträge" in the page title, the HQ cards, the search and the references from the Codex (en: the existing English wording of the prototype, consistent everywhere) | „Crew-Aufträge“ · „Seitentitel, HQ-Karten, Suche, Verweise aus dem Codex“ |
| B-16 | Money is stored as whole numbers in a type that cannot overflow (bigint), including sums past 2 billion aUEC, with a test | „Geldbeträge werden als ganze Zahlen in einem Typ gespeichert, der nicht überlaufen kann.“ |
| B-17 | The migration(s) are written and checked on a throwaway copy (PGlite, like `P:/Projects_scratch/hq-migration-check/check.mjs`); nothing is applied to the cloud | „Die Migration wird beim Bau geschrieben und auf einer Kopie geprüft, in die Cloud kommt sie erst mit dem Ausliefern.“ |
| B-18 | No Regolith term, name or layout | „Von Regolith werden keine Begriffe, Namen oder Layouts übernommen.“ |
| B-19 | Phones: no form or table runs off the right edge on the order pages and the reference (390×844) | Briefing: named as build work (shots 5, 7, 8, 11, 12) |
| B-20 | The ship detail page is untouched | „Die Schiffs-Detailseite wird nicht angefasst.“ |

`r7-d-scope`, `r7-d-place` and `r7-d-link` carry a hesitation flag (long dwell, several changes): B-02 to B-07 get no
silent default and the strictest check.

## Binding for every agent

- No cloud database writes, no `npm run db:push`, no migration applied, no deploy, no push, no PR, no commit (the
  orchestrator commits). The test account is real cloud data: in a browser abort every non-GET Supabase request
  except read-only RPCs; never confirm a dialog that writes.
- The ship detail page (classic and beta) stays untouched.
- StarUI: tokens only, radius 2/4/8/pill, text ≥ 13px, 4px spacing, one `primary` scAction per page, `ds-new` /
  `ds-ok` at anything new or off-scale; navigations are real anchors; no native dialogs; every user-facing string via
  ngx-translate in `public/i18n/de.json` + `en.json`; errors via `toErrorKey`; a new user action = an event from the
  catalogue (`src/app/core/analytics/events.ts`); auth-gated routes use `authGuard`; a load failure renders an error
  state with retry.
- New page roots follow the one page frame and `<sc-page-header>`; phone bottom surfaces dock into the lane
  (`scLane` / `dockInLane`).
- The machine is shared with a running game: a resource governor may refuse heavy commands (npm test, tsc, ng).
  On a refusal run the `wait` command it prints once (it may take up to 30 minutes), then retry the SAME command once.
  If it is refused again, do not loop: finish the code, and report exactly which checks did not run.
- Acceptance table in every report: checklist line → `done` / `partial` / `not done` → evidence (file:line, test
  name, screenshot path). A line without evidence counts as not done. Anything that cannot be built is reported with
  the exact reason, never quietly reduced.
