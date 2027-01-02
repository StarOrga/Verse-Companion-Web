# Mining and salvage

`/hq/mining/<step>`, entered from the crew work orders. They answer what somebody asks during an evening, in the order
of the work. The desktop app has the same steps in its cell "Industry Ventures"; rules and tables are the same on both
sides (app: `docs/features/industry.md`).

| Mining | Salvage |
|---|---|
| **Find** (`find`) which place has the ore in the quality I need, and what is at my place | **Wreck** (`wreck`) which ship takes it apart, what comes out, in which order |
| **Check a rock** (`rock`) which ore is this signal, and do we crack it | **Refinery** the same board |
| **Worth it?** (`worth`) value after refining, and do I need it myself | **Sell** hull and structural material |
| **Refinery** (`refinery`) what lies where and when it is ready | **Run log** (`runs`) yield per hour and per wreck type |
| **Sell** (`sell`) best buyer, best buyer on the way | |

What is typed stays in the browser (`industry-notes.service.ts`); the run log is stored with the account
(`hq_salvage_runs`, at most 300). A shared session: [industry-session.md](../contracts/industry-session.md).

## Rules of the answers

Pure functions in `src/app/hq/industry/data/`, tests in `industry-rules.spec.ts`.

| Question | Rule | File |
|---|---|---|
| Where? | share of the rocks that hold the ore x how much of it is in such a rock, only the part that reaches the wanted quality. Same result: the denser place first | `find.ts` |
| Which ore? | the scanner shows the signal of one rock x number of rocks, so the number names both. More rocks than the game puts together is marked | `scan.ts` |
| Do we crack it? | power needed = 0.2 x mass / (1 - resistance). **Unofficial**, worked out by players; its variants differ by up to 15 %, and that band reads "tight". No verdict before mass and resistance are there | `crack.ts` |
| Worth it? | amount after refining x best sound price - fee. Plus: missing on the supply list, in storage, used by own blueprints. An empty blueprint collection is "not known", never "none is yours" | `worth.ts` |
| Which buyer? | on the way = no extra jump and at most a quarter of a detour; without a target = same system. A price far off the others is never recommended | `sell.ts` |
| Which ship for the wreck? | half the diagonal of the hull against the ship's limit from the game data, +/- 5 % reads "borderline" | `salvage.ts` |
| How much RMC? | measured by players for five hulls; between them an estimate by mass +/- 25 %, outside them no number. The own run log stands first | `salvage.ts` |
| When is it ready? | start + the run time typed at the terminal. An order and a session entry for the same refinery within 15 minutes are one job | `board.ts` |

Said on the page because players often expect otherwise: quality does not change the selling price, and fee, run time and
the amount of structural material are typed or "–"; no source has a formula that holds.

## Sources and their stand

Every value shows its patch and day ([data-age.md](data-age.md)).

| Values | Source | Kept current by |
|---|---|---|
| Places, shares, qualities, signals | Star Citizen Wiki API (credited on the page, non-commercial) | edge function `mining-places`: asks once a day for the game version, reads the tables again only for a new one, keeps the last copy in `rsi_patch_cache` (`wiki:mining`) and answers from it while the wiki is down |
| Signals, cluster sizes | the same, as a table in the code (5.0), when the function cannot be read | `industry-tables.ts` |
| Lasers, modules, gadgets, ships, hull sizes, salvage limits | our own Codex build | every data upload |
| Hull material per wreck, raw material per salvage ship | measured by players (Citizen Starter Guide, 5.0) | by hand in `industry-tables.ts` |
| Order at a wreck | Star Citizen Wiki (CC BY-SA 4.0) | by hand |
| Prices, distances | UEX | the price table's own refresh |
