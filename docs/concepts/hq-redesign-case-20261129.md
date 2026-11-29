# HQ redesign case (polish run 2026-11-29)

Evidence for a designer to prototype next. Nothing here is built. Screenshots (before the polish, beta shell, signed-in admin test
account, desktop 1440x900 and phone 390x844) are in `docs/concepts/assets/polish-run-20261129/`: `hq-before-<n>-<desktop|phone>.png`
with n = 0 Start, 1 Bestand, 2 Jetzt, 3 Planen, 4 Statistik, 5 /hq/spots, 6 cart; `hq-lists-<n>-...` = Bestand Hangar,
Sammlung, /hq/locker, Bestand Alles; `hq-cart-0-desktop.png` / `hq-cart-after-*` = the wish cart before / after the density pass.

## What is structurally wrong

1. **Five scroll stages in one route are one page too many.** Start, Bestand, Jetzt, Planen and Statistik are `<section>`s of `/hq`
   with scroll-snap on desktop, a bottom bar on phones, a rail, a cue and hotkeys 1-4 as four parallel navigations. Every page is
   a different tool (a table-ish inventory, a live dashboard, a planner with 7 slots, a stats grid). They share nothing but a
   viewport height, yet pay for that frame: stepwise build, observers that rewrite the URL fragment, snap maths, `--hq-page-h`
   sizing, paddings that differ per breakpoint. See `hq-pages.component.ts` (430 lines of scroll plumbing).
2. **Sub-routes sit outside the five pages and contradict them.** `/hq/hangar` redirects into Bestand (beta), `/hq/ops` redirects
   to Planen (beta) but the classic page remains, `/hq/locker` is an old standalone "Sets" page (`hq-lists-2-*`) with its own
   header, an "Operations 0" chip that leads to the redirecting `/hq/ops`, and a different layout than the five pages;
   `/hq/spots` (`hq-before-5-*`) is a fourth header style (eyebrow, h1, long subtitle, chip alone on a row above) and is not
   reachable from the rail or bar at all. Detail routes (`hangar/:id`, `locker/:id`, `hangar/import`) are real pages with real
   history, while the five pages are fragments: back leaves a stage or a page depending on what was clicked.
3. **The same thing lives in several places.** Wishes: header Merkliste popout, cart dialog (`?cart=1`, overlay on any page), the
   Planen Nachschub panel, wish tab inside Bestand "Sammlung". Nachschub/Einsatz: Planen (editor), Jetzt (live run), Start tiles,
   Statistik (done einsaetze), social. Hangar ships: Bestand Hangar, Alles, Start tile, /hq/hangar/:id. Stock "Sets": Bestand
   Inventar row "SETS", Sammlung, /hq/locker. A user who wants "what do I still need to buy for this ship" has four starting points
   and no obvious one.
4. **Headers are five different designs.** Bestand: icon + eyebrow + h2 + tabs + location button + menu; Jetzt: h2 + run chip + star
   count; Planen: h2 only (then a 7-slot strip); Statistik: h2 + range switch; Spots/Sets: `sc-page-header`. The polish run only
   equalised height and title size. A redesign should decide one header (breadcrumb, title, one tab strip, one action row).
5. **Tabs inside a page inside a page.** Bestand has page-level tabs (Alles / Inventar / Hangar / Sammlung), then category
   chips, then a place dropdown, then toggles, then a view switch (Overview/Table): up to five control rows before the first item
   (`hq-before-1-phone.png`: the first item is below the fold on a phone). The "No location" button and the kebab menu belong to
   none of these.
6. **Empty states are a wall.** With little data (the test account) Jetzt and Planen show a viewport-high panel holding one
   sentence and a button; Planen shows seven slot cards of which six are empty. The fixed-height page model (`--hq-page-h`) forces
   this: pages cannot be as tall as their content.
7. **Floating chrome collides with content.** App-status chip, feedback launcher, beta switch, the shell's "..." circle, the cue and
   the phone page bar all float at the bottom. On the phone they overlap the page bar and the last list rows (`hq-after-2-phone.png`:
   the shell's "..." circle sits over the "Stats" tab; Statistik footnote under the chip on desktop). Each fix is local; the cause is the
   number of independent fixed layers.
8. **What a user tries to do, and where it is hard**
   - "Add the ship I just bought and see what it still needs": Bestand > Hangar > Add a ship, then Planen for the missing parts; no
     link from the ship to its wishes except the small "7 among your wishes" text.
   - "Plan a mining trip": Planen slot, propose Einsaetze, then Jetzt to run it; the connection between a slot and its live run is a
     chip ("FOR ...") that reads like a label, not a navigation.
   - "Share my Nachschub" / social is not in any page header.
   - "Where is my stuff?": place filter, location button and "Alles" tab overlap in meaning.
   - Phone: five-tab bar plus fusion bar plus search capsule plus feedback launcher stack to ~170px of chrome.

## Suggested directions (for the designer, not built)

- Make Bestand, Planen and Jetzt real routes (`/hq/bestand`, `/hq/planen`, `/hq/jetzt`) with one shared `sc-page-header` and one
  tab strip; keep Start as the only cinematic page; drop snap/rail/cue/hotkeys or make them a progressive enhancement.
- One canonical home per object (wish, ship, set, Einsatz) with cross-links, instead of four views.
- Pages sized by content, with an empty state that is a compact inline card.
- One bottom-chrome contract (a single stacking lane) instead of per-component offsets.

## Small polish already done in this run

Compact wish cart rows (~94px instead of ~197px per position), equal head height and title size across the five pages, off-scale radii
(5-14px) snapped to the 4/8 scale across `src/app/hq`, `shell/cart`, `shell/merkliste`, more room under the phone header when a page
anchor lands, Statistik leaves space above the footer for the status chip.
