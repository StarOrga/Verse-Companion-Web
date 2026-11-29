# Research: StarHead (Star Citizen community tool by Knebel)

Research date: 2026-11-29. General game-tool ideas only — nothing here is meant to copy StarHead's text, branding or design.

## TL;DR

- **Product:** `starhead.app` and `starhead.io` do not resolve. Knebel's StarHead lives at **star-head.de** — German-first, ad-free, Patreon-funded.
- **Same name, different project:** `star-head.sc` (EN/FR reference database plus an iOS app by Jordan Guillot / Gtl Studio) is a different project; nothing links it to Knebel (inferred from developer, stack and language).
- **Thin sources:** marketing text is thin. star-head.de is a client-rendered SvelteKit app; the feature list comes from its public route table and client code.
- **What they do well:** crowd-priced trade routing, a mining/refinery explorer, FPS-gear compare with loadouts.
- **Biggest gap for us:** commodity trade and mining. Our codex covers ships, crafting and missions in more depth.

## 1. Which product, and how well verified

| Claim | Evidence | Status |
|---|---|---|
| Knebel's StarHead = star-head.de | Patreon "about" page names star-head.de; the site links discord.gg/knebel and Patreon KnebelDE | Verified |
| starhead.app / starhead.io exist | `getaddrinfo ENOTFOUND` for both | Refuted |
| star-head.sc is a separate project | App Store developer Jordan Guillot / Gtl Studio, Next.js + own REST API vs. SvelteKit | Inferred |
| Feature list of star-head.de | Route manifest `app.js`, page chunks, Patreon posts | Verified for the public build; web hangar and mobile app are only announced |

Patreon post titles (bodies 403-blocked): 2026-03-15 "Crafting, Ressourcen & Blueprints", 2026-03-25 "Mega Update … Crafting, Mining & mehr", 2026-09-20 "Vehikel Kalkulator", 2025-02-18 "Update 02/2025", 2024-04-24 "Update 04.2024". No Discord, Reddit, Spectrum or YouTube coverage found.

## 2. Feature inventory by area, with our coverage

Source for "StarHead has it": the public SvelteKit route table (`https://star-head.de/_app/immutable/entry/app.CX5nFO2h.js`) and page chunks. Our paths are under `src/app/`.

**Database / codex**

| StarHead feature | Verse Companion |
|---|---|
| Ships and vehicles list + detail, size/type filters, vehicle groups, search | **Have, deeper** — `codex/codex-browse.component.ts`, `codex/codex-ship-filters.ts`, `codex/codex-detail.component.ts` |
| FPS items: stat filters, sort, best-in-class, "has blueprint" flag | **Have** — `codex/fps-list.component.ts`, `codex/codex-item-rank.ts` |
| FPS compare: best/worst/differs legend, "lower is better" hint, compare limit | **Partly** — `codex/codex-compare-tray.component.ts`, `codex/codex-build-compare.ts` |
| FPS loadouts: named, aggregate stats, coverage, share link | **Have** — `/hq/locker/:id`, `codex/set/set-readiness.ts` |
| Shops and locations: grouped by celestial object, buys/sells, max inventory SCU, price age | **Partly** — only per-item "where to buy" via the UEX proxy (`codex/uex-shop.service.ts`, `codex/holo/codex-holo-buy-tab.component.ts`); no shop pages |
| Contracts: rewards, drop weight and chance | **Have** — `/codex/mission/:className`, `codex/blueprint-missions.ts` |
| News | **Have, deeper** — `/verse`, `news/` |
| Keybinds, patch stability | **Ours only** — `/codex/keybinds`, `news/patch-stability*.ts` |

**Trading / routes** — route planner (ship, quantum drive, start, container sizes, funds, commodity and price-age filters, inter-system, illegal flag; profit, profit per time, travel estimate; save + share via URL), commodity buy/sell table, crowd price tool with deviation warning, planned quest system for price upkeep. **We have none of these.**

**Mining** — hub with equipment, locations (spawn probability, best deposit, cluster size), materials (spawn chance, quality, difficulty, ship vs. ground vs. FPS, linked blueprints), refineries (method bonuses). **We have mining-laser components only**; no ore, location or refinery views.

**Crafting / blueprints** — list + detail (**have**: `/codex/blueprint/:className`, `codex/codex-crafting.ts`); "craft from what I own" match mode (**partly**: `hq/nachschub/*`, `hq/stock/hq-blueprint-picker.component.ts`); owned/wanted/favourite with "hide owned" (**have**: `hq/nachschub/wish-*`); quality start/end, modifier curve, dismantle quantity (**partly**: `hq/nachschub/nachschub-min-quality.ts`).

**Locations / maps** — no map in their public build. We have `hq/plan/map/*`, `hq/spots`, `verse/starmap`.
**Fleet / hangar** — announced only (web hangar, ship calculator). We have `/hq/hangar`, import, the browser extension.
**Org / team** — none public. We have `/social`, shared loadouts, invites.
**Overlay / desktop** — a voice-assistant bridge to a third-party tool. We have the Starscape desktop app and the uploader.
**Mobile** — app announced; PWA manifest only for a mini-game. We are a PWA.
**Accounts** — login-gated blueprint ownership; routes and loadouts in localStorage. We have invite-gated accounts with roles.

## 3. What they do especially well (general ideas)

1. **One planner, many saved scenarios** — inputs persist; results save and share as one URL parameter; an invalid parameter shows a clear error.
2. **Price age everywhere** — every price carries "last updated" and a max-age filter.
3. **Crowd data with plausibility checks** — a typed price far from the known one warns; upkeep can be gamified.
4. **Compare with a legend** — best/worst/differs, "lower is better", hard limit, add/remove stat filters.
5. **Ownership-aware filtering** — hide owned, wanted, favourites, owned-materials match mode.
6. **Hub then explorer** — one mining hub, four lenses; the material page unifies ship/ground/FPS mining and links blueprints.
7. **Probability, not just lists** — spawn probability and rarity turn raw data into a decision.
8. **Performance and share basics** — hover preload, privacy-friendly analytics, deep links on every entity.
9. **Open API** (star-head.sc) — public JSON API with a catalog.

## 4. Ranked ideas for Verse Companion

"Big" = changes an area larger than a thumb on screen.

| # | Idea | Player value | Fit | Effort | Data | Size |
|---|---|---|---|---|---|---|
| 1 | Price-age labels on every price we show | trust | `codex/uex-shop.service.ts`, holo buy tab | S | UEX | Small |
| 2 | Commodity price table (buy/sell, multi-select, age filter) | basic hauling answer | new codex kind or `/hq/plan` source | M | UEX | Big |
| 3 | Trade route finder (ship, SCU, start, funds, profit/time) | core hauling loop | new page, reuses `hq/plan/map/hq-route.ts` + hangar | L | UEX + game files | Big |
| 4 | Share/save any planner state as a URL | sharing in chat | `codex/codex-url-state.ts`, `shared/loadout/:token` | S | own | Small |
| 5 | Mining explorer (materials, locations, probability) | "where do I find X" | new codex kind + links from blueprints | L | game files | Big |
| 6 | Refinery view (methods, yield bonuses by station) | completes mining | tab in #5 | M | game files + UEX | Medium |
| 7 | "What can I craft from what I own?" | wishlist → action | `/hq/stock` blueprint picker | M | own + game files | Small–Medium |
| 8 | Stat range filters on lists | faster search | `codex/fps-list.component.ts`, `codex/codex-list-engine.ts` | S–M | game files | Small |
| 9 | Compare legend (best/worst/differs, lower-is-better) | readable compare | `codex/codex-compare-tray.component.ts` | S | game files | Small |
| 10 | Shop pages (buys/sells, inventory, linked from items) | "where do I sell this" | new codex detail route | M | UEX | Big |
| 11 | Crowd price refresh with plausibility check | current prices | Data Uploader | M | crowd | Medium |
| 12 | Status chip with history; CCU upgrade-cost calculator | daily utility | `news/verse-status-chip.component.ts`, `/hq` | S–M | RSI | Small / Medium |
| 13 | Public data API + catalog | goodwill, fewer scrapers | `supabase/functions` | M | own DB | Medium |
| 14 | Gamified data upkeep | sustains crowd data | after #11 | L | crowd | Big |

Ship #1, #4, #8, #9 first (small additions). #2 then #3 share the UEX source. Mining (#5, #6) gets its own concept stage, shared with the Regolith plan (`regolith.md`).

## Verification

| Fact | Result |
|---|---|
| starhead.app / .io do not resolve | Confirmed |
| Route list of star-head.de | Confirmed from the client route manifest |
| Hangar, vehicle calculator, mobile app announced only | Confirmed |
| star-head.sc is not Knebel's | Inferred |
| Our coverage rows | Verified by file listing; behaviour not run |
| "No mining data in our app" | grep for ore/refinery terms; may miss data under other names |

## Sources

- https://www.patreon.com/KnebelDE/about?l=de (Nov 2026)
- https://www.patreon.com/cw/KnebelDE/sitemap (Nov 2026)
- https://www.patreon.com/posts/122543077 (Feb 2025, search snippet only)
- https://star-head.de/ (route manifest and client chunks, Nov 2026)
- https://star-head.sc/en and https://star-head.sc/llms.txt (separate project)
- https://apps.apple.com/gb/app/star-head/id6772905475 (v1.0.9)
- https://robertsspaceindustries.com/orgs/KNEBELARMY
