# Implement brief — Etappe C · Starhead-Ideen (round 9, submitted 2026-12-01, bridge version 19)

Decisions file: `docs/concepts/20261129-0440-beta-web-grossaenderungen-decisions-r9.json` (the submitted payload, word
for word). Baked round: `docs/concepts/20261129-0440-beta-web-grossaenderungen/rounds/09.html` (read the section of
every line you own: it holds the full wording the owner answered). Research: `docs/concepts/research/starhead.md`.

The owner wrote **no comment, no note and no pin** in this round; the order is the nine answers below. Each
checklist line carries the wording of the option the owner chose (German, as on the page). On a conflict between
a line and its quote, the quote wins.

## What the owner answered

| Decision | Answer | Our recommendation |
|---|---|---|
| `r9-d-table` Preistabelle für Waren | **codex**: „Als Werkzeugseite im Codex bauen (/codex/commodities)“ | same |
| `r9-d-routes` Handelsrouten-Finder | **proto**: „Erst als klickbaren Prototyp zeigen, in einer eigenen Runde“ | same |
| `r9-d-shops` Shop-Seiten | **build**: „Shop-Seiten bauen“ | was: not in this Etappe |
| `r9-d-filters` Wertefilter | **build**: „Wertefilter bauen, zuerst auf der FPS-Liste“ | same |
| `r9-d-craft` Aus dem Lager bauen | **build**: „Den Filter ‚aus meinem Lager baubar‘ bauen“ | same |
| `r9-d-mining` Bergbau-Explorer | **pages**: „Materialseiten ohne Fundorte bauen“ | was: not in this Etappe |
| `r9-d-crowd` Eigene Preis-Meldungen | **none**: „Keine eigenen Preis-Meldungen bauen, UEX bleibt die Quelle“ | same |
| `r9-d-api` Öffentliche Schnittstelle | **skip**: „Keine öffentliche Schnittstelle anbieten, solange die Alpha läuft“ | same |
| `r9-d-missing` Was fehlt | **nothing** | same |

## Checklist (one line per accepted item, each with its source quote)

### Preistabelle (`r9-d-table`)

- **C-01** A Codex tool page `/codex/commodities` lists every tradeable commodity with its best place to buy and
  its best place to sell and the age of each price.
  Quote: „Jede Handelsware mit bestem Kauf- und Verkaufsort und dem Alter des Preises; Filter nach System und ‚nur
  frische Preise‘“
- **C-02** The table can be filtered by system and by "only fresh prices", and sorted. Filters live in the URL like
  the other Codex lists (shareable, "back" returns to the filtered list).
  Quote: „Filter nach System und ‚nur frische Preise‘“ · „Aufwand M: Die Preisquelle steht, neu sind Seite, Filter
  und Sortierung“
- **C-03** The page is linked from the Codex landing the same way the refinery reference is.
  Quote: „Die Tabelle steht neben dem Raffinerie-Nachschlagewerk und ist wie dieses von der Codex-Startseite
  verlinkt“. Mechanism to copy ("wie dieses"): the tool link of `/codex/refinery` in
  `src/app/codex/landing/codex-landing-codex-pane.component.ts` (+ `.scss`); `codex-landing.component.spec.ts` pins
  the keybindings link last, so the new link sits with the refinery link above it.
- **C-04** Prices come from UEX through our own proxy; no key reaches the browser; when the proxy does not answer,
  the page shows a translated error state with retry, never an empty table.
  Quote: „Preise von UEX über unseren Proxy“ · „Daten: UEX über unseren Proxy, alle 10 Minuten neu abgefragt“

### Shop-Seiten (`r9-d-shops`)

- **C-05** One page per shop or terminal shows everything it buys and sells according to UEX, each price with its
  age.
  Quote: „Eine Seite je Shop oder Terminal mit allem, was er laut UEX kauft und verkauft“ · „Eine Seite je Shop oder
  Terminal: was er kauft und verkauft, mit Preisalter“
- **C-06** The shop page is linked from commodities (every place named in the commodity table) and from items (the
  shops the existing "Kaufen" view of an item names).
  Quote: „verlinkt von Items und Waren“
- **C-07** Stock figures appear only where UEX reports carry them; nothing is estimated or invented.
  Quote: „Lagerbestände stehen nur dort, wo UEX-Meldungen sie nennen.“

### Wertefilter (`r9-d-filters`)

- **C-08** The FPS list gets range filters for values (at least "damage at least" and "mass at most"; add the other
  numeric values the list already shows where they make sense) next to the four existing select filters.
  Quote: „Felder wie ‚Schaden mindestens‘ und ‚Masse höchstens‘ neben den bestehenden Filtern“
- **C-09** The range filters are part of the link like the existing filters and can be shared; "back" returns to
  the filtered list.
  Quote: „wie diese stehen sie im Link und lassen sich teilen“. Mechanism to copy ("wie diese"): how the existing
  FPS filters are written to and read from the URL (`src/app/codex/fps-list.component.ts`,
  `src/app/codex/codex-url-state.ts`, `src/app/codex/codex-list-engine.ts`; read them, name file:line in your
  report).

### Aus dem Lager baubar (`r9-d-craft`)

- **C-10** The blueprint picker in the Lager ("Blaupause anlegen") gets a switch that keeps only the blueprints
  whose materials the owner's stock covers.
  Quote: „Ein Schalter behält nur die Blaupausen, deren Material dein Lager deckt.“
- **C-11** The check uses the owner's own stock and the material need from the game files (the Codex blueprint
  data), not a guess; a blueprint with unknown material need is never shown as craftable.
  Quote: „Gerechnet wird mit deinem eigenen Lagerbestand und dem Materialbedarf aus den Spieldateien.“
- **C-12** The same answer is available where the round says it applies: "Blaupausen-Auswahl im Lager, Nachschub
  auf Planen". Find every place that renders the blueprint choice or the Nachschub list
  (`.claude/rules/ui-render-sites.md`) and either give it the filter or name why it stays as it is.
  Quote: „Gilt für: Blaupausen-Auswahl im Lager, Nachschub auf Planen“

### Materialseiten (`r9-d-mining`)

- **C-13** Every material of the refinery reference gets its own Codex page with its value, its best refinery and
  the blueprints that need it.
  Quote: „Je Material eine Seite aus dem Raffinerie-Nachschlagewerk: Wert, beste Raffinerie, Blaupausen, die es
  brauchen.“
- **C-14** The pages are reachable from the refinery reference (each material row) and from blueprints that need
  the material.
  Quote: „Gilt für: Codex (Materialseiten), Verweise aus Blaupausen, Raffinerie-Nachschlagewerk“
- **C-15** No page claims where a material is found or how often: there is no location and no probability on it,
  and it says in one line that find locations are not available yet.
  Quote: „Materialseiten ohne Fundorte bauen“ · „Kleiner Gewinn, denn ‚wo‘ steht nirgends.“

### Not built in this order (answers that say so)

- **C-16** Route finder: **no code**. The owner chose the clickable prototype in a round of its own
  („Du gibst Schiff, Startort und Budget ein und siehst die Ergebnisliste mit Beispielwerten, bevor gebaut wird.
  Kostet eine Runde; der Bau (≈ 2–3 Sessions) folgt erst nach deinem Blick darauf.“). The orchestrator writes that
  round after this build; builders leave the route finder alone but keep the price data reusable for it.
- **C-17** No own crowd price reports, no "report at UEX" link („Keine eigenen Preis-Meldungen bauen, UEX bleibt die
  Quelle“). Every price keeps showing its age.
- **C-18** No public API, no export („Keine öffentliche Schnittstelle anbieten, solange die Alpha läuft“).

## Rules that bind every line (from the concept's "Fest steht" and the project)

1. **The ship detail page stays untouched**, classic and beta (`/codex/ship/...`, the Holotable and every overlay
   opened from it). A shared component that also renders there may only change behind a condition that leaves the
   ship page exactly as it is; prove it (no diff in the ship page's components, or a measured before/after).
2. **Nothing ships.** No `npm run db:push`, no migration applied to the cloud, no `npm run functions:deploy`, no
   deploy of any kind, no git push, no PR. A changed or new edge function is written and tested
   (`npm run test:functions`), and the client must work against the function that is deployed TODAY until the ship
   (fallback or a clear error state), as `work-order-prices.service.ts` does for the batch form.
3. **No StarHead text, names, layout or branding.** General ideas only.
4. **No number we have no source for** (travel times, spawn probabilities, shop stock): it does not appear at all.
5. Project rules in `CLAUDE.md` and `.claude/deep-knowledge/design-system.md` (read both first): standalone
   components, signals, OnPush; every visible string through ngx-translate in `public/i18n/de.json` and `en.json`;
   navigations are real anchors (`routerLink`), actions are `scAction` (at most one primary per page); one page
   header (`<sc-page-header>` with `originCrumb()`), one page frame (no own max-width or padding on a page root);
   tables in `.sc-table-scroll`; phones: nothing under the feedback launcher, text ≥ 13px, 4px spacing, radius
   2/4/8/pill; no native `title` / `<select>` / `confirm`; errors through `toErrorKey` / `describeError` with a
   retry state; no `console.*`; a worse value uses `--sc-warning`; no API key in the client. New or off-scale UI is
   marked `ds-new: <reason>` or `ds-ok: <reason>` and listed in your report. A new user action gets an event from
   the catalogue (`src/app/core/analytics/events.ts`, `docs/analytics/event-naming.md`).
6. **Translations:** the thirteen machine tables in `public/i18n/` (everything except `de.json` and `en.json`)
   must keep at least 90 % of the English keys (`src/app/core/locale/translation-files.spec.ts`). Count before you
   finish; if your new keys push a table under the mark, add machine translations of your shortest new keys to all
   thirteen (same `{{ }}` tokens), and say how many you added.
7. **Tests:** specs for every new pure function and every new page (loading, error with retry, empty, filled;
   filters in the URL). Run your own area with `npm test -- --include=app/<area>/**/*.spec.ts`. The machine is
   under load from another program: a resource governor may refuse heavy commands; then wait once with the command
   it prints (`--timeout 30m`), retry once, and otherwise report the run as not done instead of working around it.
8. **Shared files:** `public/i18n/*.json`, `src/app/app.routes.ts` (or the Codex routes file) and
   `src/app/core/analytics/events.ts` are edited by several agents at once. Touch only your own keys and routes,
   with small exact edits; never rewrite or reformat such a file, never run a formatter over it.
9. Commit on the session branch `claude/website-design-polishing-run-eefbe8` only (never main, never a push): `wip(<scope>): <what>` after every green sub-step and at the latest every ~10 file-changing tool calls, so a cut-off loses nothing; stage only your own files. Report: one row per checklist line you own (item → done / partial / not done → proof: spec name,
   file:line, screenshot path), every `ds-new` / `ds-ok`, every decision you took yourself, everything you could
   not check and why.

## Browser checks (signed-in)

`P:/Projects_scratch/hq-redesign-shots/crew/qa/qa-lib.cjs` exports `{ chromium, path, data, open }`;
`open(browser, { phone, beta, state })` returns a signed-in page (test account), classic or beta shell, 1440×900 or
390×844, and aborts every non-GET Supabase request except read-only RPCs. Run scripts from the worktree root as
`node <script> http://127.0.0.1:4200 <outDir>`; use `127.0.0.1`, never `localhost`; set
`page.setDefaultNavigationTimeout(120000)`. Never read or print the test account's token, never sign it out, never
confirm a dialog that writes. Screenshots and scripts go to `P:/Projects_scratch/hq-redesign-shots/stage-c/<area>/`.
