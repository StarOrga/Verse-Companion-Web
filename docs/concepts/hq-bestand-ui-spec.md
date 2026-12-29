# HQ Lager — UI spec (Frachtdeck)

> **Wording (2026-11-09):** the umbrella term is **Lager** (EN *Storage*); its three parts are **Inventar**, **Hangar**
> and **Sammlungen** (EN *Inventory / Hangar / Collections*). "Bestand" is gone from every user-visible string; it
> lives on only in code identifiers, i18n key paths (`hq.bestand.*`) and the `bestand=` query param, which stay as they
> are. The HQ rail entry and page bar read "Lager" (`hq.pages.inventar`). This file keeps its old name.

Living spec of the HQ page "Lager" (`/hq#inventar`, component `src/app/hq/stock/hq-stock.component.ts`).
Source: concept `docs/concepts/20261108-2135-hq-bestand/` (design `frachtdeck3`, round 3; brief `briefs/implement.md`,
filter bar `briefs/f7-filter-rows.md`). Change this file together with the page.

## Ships, sets and open kinds (2026-12-29, feedback #552)

- **Ships are pictures.** `hq-ship-bay.component.ts` is the one card for an own ship: the store photo fills it (the
  blueprint drawing, whole, where the store has none), name and facts on a foot of dark, the whole card is the link.
  It replaces the hatched pads of "Alles" and of the Hangar tab.
- **"Alles" starts with the fleet** (`hq-stock-fleet.component.ts`): the flagship as the large card, the others around it,
  the mix of roles as links into the Hangar. `hq-fleet-layout.ts` picks the spans so the last row is always full; three
  rows (two with containers below), then "All n ships". The Schiffe chip shows all, a search shows equal cards.
- **A lane carries its name above it**, so every lane starts at the left edge of the page. Sets show the outlines of their
  first four pieces; a counted container shows its own outline where the build has one.
- **Kinds the stock does not hold** stand as one row of invitations ("Noch frei") on the unfiltered "Alles" only.
- **The Ladeprotokoll without a line** is one line below the list; with lines it keeps its column at the right.

## Frame

- Tabs **Alles · Inventar · Hangar · Sammlungen**, as real anchors (`hqStockLink({ tab })` →
  `/hq?bestand=<tab>#inventar`). A link without `bestand` opens **Inventar**. Tabs carry the item-path icons
  (`PATH_ICONS`: inventar / hangar / sammlung — the same as the search) and **no counts, no SCU**.
- `Alles` is one deck with every lane: Rohstoffe, Waffen, Rüstung, Sonstiges, Sets, Schiffe, Sammlungen.
- The page has no own width: the shell frame (`--sc-page-max`) sizes it. The host keeps
  `padding-bottom: var(--sc-fab-clear-block)` so nothing sits under the feedback launcher; the footer keeps the
  App-Status lane (`.ticker-room`) free.
- Nothing is clipped: the deck pages to what fits between the bar and the launcher lane (`measure()`: columns from the
  deck width, rows from the viewport below the deck minus `--sc-fab-clear-block`; below 1024 px a fixed 8 rows and the
  page scrolls). The pager only appears with more than one page.

## Filter bar (one container)

One bordered flex-wrap container, never stacked chip rows. Order = Tab order:

1. Kind chips (`role=radiogroup`, roving focus with arrows/Home/End, select on Space/Enter):
   `Alle` + Rohstoffe, Waffen, Rüstung, Sonstiges, Sets (Alles adds Schiffe, Sammlungen after a divider).
2. Sub-kind chips **inline behind the active kind** (smaller, dashed): Rohstoffe › Erz, Raffiniert; Rüstung › Helm,
   Torso, Arme, Beine, Unterkleidung, Rucksack; Waffen › Pistole, Primärwaffe, Schwere Waffe, Nahkampf, Wurfwaffe,
   Gadget, Sonstige. Escape in the sub group returns focus to the kind chip.
3. Place select (`sc-hq-place-select`), pinned to the row end: search field on top, every catalogue place grouped by
   system and planet (`hq-stock-places.ts`), the container count under the other filters beside each, empty ones dimmed.
   Phone: full-width trigger, the panel is a bottom sheet clearing `--sc-float-bottom`.
4. Toggles Reserviert, Zerlegbar; then the reset (tertiary X) while any filter is set.

Rules: `Alle` never carries a number. Every option always renders (the list comes from the enum/Codex, never from the
data); an empty option shows `0`, is dimmed and stays clickable. Counts honour the **other** active filters.
State lives in the URL: `cat`, `sub`, `ort`, `res=1`, `zerlegbar=1` (Hangar: `herkunft`, `rolle`; Sammlung: `art`);
clicking the active kind/sub again clears it, a new kind clears `sub`, a new tab clears everything. No hotkeys on
filters. An `aria-live` region announces the hit count.

## Inventar deck

- **Bays** (`.bays`): one per place the filter shows; width = number of shown containers (flex-grow), never SCU or
  pieces; each bay keeps at least three letters of its name (`min-width: calc(3ch + padding)`), full name in the
  tooltip. A bay is a place filter toggle. A ship's hold is labelled with the ship's place:
  `Cutlass` / `Area18 (Stanton)` from `hq_ship_storage`; without a stored place `Weltall`. Never a bare "Frachtraum".
- **Containers** (`sc-hq-crate`): one per resource and place (`aggregateQuality(rows, 'place')`), the quality mark
  `Ø Q 780` with the range, colour band by average quality, unknown quality = grey `Q ?`. Only the reserved share is
  hatched. Hover **and** keyboard focus show a tooltip with "reserviert", the amount, who for, and the exact quality per
  stack. Pieces render as the smaller box with their Codex slot and the scrap mark.
- **Lanes** per kind in fixed order; size class (xl/l/m/s) relative to the lane's largest amount.
- **Sets** lane (kind `Sets`, or with `Alle` when the player has sets): tiles link to `/hq/locker/:id`, plus
  "+ Set anlegen" (prompt for the name, creates an FPS set, opens its editor). The deep link to this view is
  `hqStockLink({ tab: 'inventar', cat: 'sets' })`; the Friends "adopted" link in `hq-stock-shared.component.ts` uses it.
- **Quality view** ("Eisen nach Qualität"): appears when one material is selected (any places) or the search shows one
  material only — bars per 100-quality band (`qualityBands`), the reserved part of a bar hatched, the unknown stack as
  a grey bar, the containers of that item below.
- **Scrap**: `ScrapInfoService` → `zerlegbar` / `nicht zerlegbar` / `unbekannt` (grey). Until the extractor fills
  `codex_blueprints.dismantlable` everything is `unbekannt`; the Zerlegbar toggle then shows nothing — never a guess.

## Modes and selection

- Segment switch **Übersicht / Tabelle**. Tabelle (`sc-hq-stock-table`) in `.sc-table-scroll`: item + sub-kind,
  place, Ø quality, amount as an in-place number field (change/Enter writes `setAmount`), reserved, scrap, delete.
- Selection by highlighting (crate `aria-pressed`, row `aria-selected`), never checkboxes. With a selection a bar
  docks at the bottom (`--sc-float-bottom`, `.sc-dock-phone`, `--sc-fab-clear-inline`): **Reservieren** (purpose
  prompt, reserves the free amount), **Verkaufen**, **Abholen planen**, **Löschen** (danger confirm), clear.
- Verkaufen / Abholen planen / "wünschen und einplanen" hand over to `NachschubTargetPicker.open({ intent, lines })`
  (`sell` / `pickup` / `buy`). Lines come from `linesOf`: one line per item, one stop per selected place with its
  free amount, largest first, the place's system attached. The picker decides the target (existing or new Nachschub).

## Ladeprotokoll

Beside the bays (right column; narrow screens: above the deck). One connected list, newest first: removals
(`HqInventoryService.lastRemovals(live.events())` — the last ten, manual ones included, no time window) and
reservations. Per line only icon + delta + item + place + time; three lines visible, "Alle n Änderungen" expands. A
removal line puts the item back on the wishlist; "Nachbestellen (n)" puts all listed removals with their amounts on
it. The log follows place, kind/sub and search text. The head line names the current filter and the hit count.

## Search

The subheader search is the page search (`ShellChromeService.registerPageSearch`); the page has no own field. Its chip
follows the tab (`hqContext(..., stockTab)`: Lager / Inventar / Hangar / Sammlungen, key stays `hqStock`). Tiers:
the active tab's matches (the deck itself), then "Auch im Lager" (the other areas, anchors with `focus`), then the
Codex ("auf die Wunschliste"). `q>700` / `Q ≥ 700` in the text sets a minimum quality.

Alternatives (`alternativesFor`) appear with a text and **at most three hits**: liegt woanders (same item outside the
place/sub filter, free amount, "Abholen planen"), wünschen und einplanen (with the minimum quality), Ersatz (same Codex
slot, meets the quality), selbst herstellen (owned blueprint by name).

## Hangar and Sammlungen

- Hangar bar: origin (Pledge, Ingame, Leihschiff) and role (Codex `SHIP_ROLES` via `ensureKinds`) as two radiogroups
  in one bar, `Alle` / `Alle Rollen`, the wishlist counter as an anchor to the cart. Ship tiles show place, origin,
  role and the number of variants (carried over from the old hangar dashboard). ⋮ menu: "Importieren …" anchor to
  `/hq/hangar/import`, and the danger reset.
- Sammlungen bar: Blaupausen, Ruf, News, Galerie. Ruf stays an honest empty panel; News/Galerie show their saved count
  and a link to their page.

## Empty states

One sentence, one primary action, one second way, no 0, no pager. Inventar: "Eintragen" + "Mit der App einlesen";
filtered empty: "Filter zurücksetzen"; Hangar: "Schiff anlegen" + "RSI-Hangar holen"; Sammlungen: "Blaupause anlegen" +
"Im Codex stöbern".

## Degradation

Until the wave-1 migrations are pushed, `stacks`, reservations, removals and kinds come back empty: containers show
`Q ?`, the log shows snapshot drops only, sub-kinds fall back to the row heuristics (weapons/armor tokens, ore vs
refined), roles stay unset (role chips 0). No error state for missing columns.

## Manual entries

The capture form of the stock popup starts with the last known location (`HqInventoryService.lastKnownLocation()`),
editable, never overwriting typed text. The sub-kind of a manual entry follows from the Codex class it is picked from.

## Lager search (#354, concept `2026-11-15-lager-suche-mengen.html`, id d83b72d8)

Changes are marked `#354` in the code so they can be found (and reverted) quickly.

- **Stable head**: the title block has a fixed width (`.ttl`, 10rem, the tab name ellipsised), so "Alles · Inventar ·
  Hangar · Sammlungen" stands at the same x on every tab. Right of it the **Standort** button
  (`hq-here-button.component.ts`, `HqHereService`): green dot = live from the app (always wins), accent dot = set by hand
  (held until changed, `profiles.ui_prefs` key `hq.here` + a local copy), empty ring = none. Booking never moves it.
- **Search** (`hq-stock-search.component.ts`, pure part `hq-stock-search.model.ts`): fields Gegenstand, Ort (separate
  from the Standort), Menge, with suggestions (arrows, Enter/Tab take one, Escape closes). One row per item, its places as
  chips (nearest first, without a reference point the largest amount); a chip opens the in-row panel with
  "Hier einlagern" / "Rausnehmen".
- **Einlagern / Rausnehmen** book at once (item = a known name only, place = a single place in Ort, else the Standort,
  amount = Menge or 1); the undo toast offers the counter-booking. A greyed button says why in its tooltip.
- **Quantity search** (`hq-stock-route.ts`): one ranked list of ways (top four, rest behind "weitere"), at most
  1–3 stops, balance Kürzester Weg (+0) / Ausgewogen (+3 min per further stop) / Lieber ein Stopp (+15); a combination
  with a superfluous stop never shows. Minutes = flight legs + approach per stop (station 2, outpost 4, city 6). Measured
  from a single place in Ort when an amount is set, else from the Standort. Filter kept in `ui_prefs` key `hq.stockFilter`.
- **Flight legs** come from the codex coordinates (`codex_locations` of the current build, `hq-location-coords.ts`,
  loaded once a reference point exists): body-frame positions add onto their parent, minutes = 1 min align + distance
  at 120 000 km/s, another system 30. A place the codex lacks falls back to the tiers (same planet 3, ring step 5 + 3).
- **Ladeprotokoll** (`hq-stock-log.component.ts`, right of the search and the bays): Einlagern (+, `add`), amounts raised
  (`raise`), removals (−) and reservations in one log. Additions share `hq_inventory_removals` (kinds `add` / `raise`,
  migration `20261122160000_hq_inventory_log_additions.sql`); "zuletzt aufgebraucht" still counts removals only, and
  an undone Einlagern drops its fresh `add` line. A stock move is one more line ("Moved from A to B", kind `move`,
  `location` = the target place, `from_location` = the place it left; migration
  `20261130100000_hq_inventory_log_moves.sql`). It counts neither as a removal nor as an addition and is found under
  either of its places. Until that migration is applied the insert is refused and the move goes through without a line.
