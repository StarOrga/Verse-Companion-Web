# Regolith (regolith.rocks): feature research and a Verse Companion integration plan

**Research date:** from sources dated up to the June 2026 shutdown. Repo state is the worktree at `--root`.

## 0. Conclusions first

1. **Regolith is gone by choice, not by accident.** The developer said he can't keep up with Star Citizen's pace of change. He also expects CIG's in-game tools to make it redundant. The site was to stay up until 1 June 2026 and now shows an "End of Operations" page.
   - Sources: <https://docs.regolith.rocks/blog/2026/03/10/GoodBye-Regolith/>, <https://regolith.rocks/>
   - The shutdown post names UEX and SC-trade tools as candidates to "pick up the slack". Community tools are filling the gap (§2).
2. **Regolith was three products in one:**
   - a private work-order and payout bookkeeper (the core),
   - a crew session manager shared in real time,
   - a crowd-sourced survey database (the Survey Corps).

   The bookkeeping and crew parts are pure app logic. The survey part can't come from game files.
3. **Game files give us the static half.** Mining lasers, mining modules and salvage heads are already extracted. Ore, composition and refining-method records are in the datacore dump, but there is no typed projection yet (§4).
   - Where ore sits and what a rock contains must come from crowd data. A community cheat-sheet author said patch 4.0 removed his ability to extract minerals by location from game data (<https://redmonstergaming.com/mining-cheat-sheets/>).
   - Live prices must come from UEX. We already have the proxy.
4. **Verse Companion already has about 60% of the skeleton:**
   - private ops plans with crew slots and RSVPs,
   - joinable groups with an RPC-only security model,
   - an opt-in crowd-report pipeline with a k-anonymous median,
   - a refinery-complete game-log event,
   - a UEX commodity price proxy.

   The missing pieces are the work-order/payout domain, ore and refinery reference data, and a scouting log.
5. **Recommended order:** reference data and calculators (S), then private work orders and timers in HQ (M), then crew sessions and payouts (M-L), then scouting and crowd stats (L), then leaderboards and API (M).

---

## 1. Regolith's feature set

Source quality: I read search-result excerpts and fetched pages. I did not get full docs pages, Reddit threads, archive.org snapshots or YouTube transcripts. Items marked *(unverified)* are inferred, not confirmed.

| Area | What it did | Evidence |
|---|---|---|
| Purpose | A collaborative app that replaced the author's mining spreadsheet. Goals: track progress solo or in a team over time, calculate loadouts, handle share-splitting math, support ship mining, ROC mining, hand mining and salvage, and let others join a shared session. | Spectrum launch post: <https://robertsspaceindustries.com/spectrum/community/SC/forum/57219/thread/new-collaborative-mining-tool-regolith-co> |
| Mining work orders | A work-order calculator where each order corresponds to one refinery job. Vehicle (ship) orders are distinguished from ROC/FPS orders. | RSI hub post: <https://robertsspaceindustries.com/community-hub/post/regolith-co-don-t-mine-alone-H8fj1ulBN3otx>; release notes: <https://docs.regolith.rocks/releases/> |
| Refinery jobs and timers | Built-in refinery timers. Completion date is tracked per job. | RSI hub post (above); release notes (above) |
| Refinery yield and method calculators | Per-refinery bonuses, which later "pull from UEX". Method bonuses were updated for the 4.5 nerfs. Some low-use calculators were removed once UEX had better ones. | Release notes: <https://docs.regolith.rocks/releases/> |
| Yield formula | Reported by a third party: refined amount = ore × 0.85 × (1 + refinery bonus) × method yield (1, 0.85 or 0.7). It lists nine methods. Fees and timers are not predictable from a formula. The third party says it matches work orders players reported to UEX. | <https://github.com/Harvey-Ryan/ASOP_Terminal/pull/108>. Third-party claim; I did not check it against Regolith's source. |
| Ore prices | Market data for ores and gems, with refinery methods. UEX was Regolith's data partner *(inferred: bonuses pull from UEX, and the shutdown post names UEX)*. | <https://www.starzen.space/t/regolith-top-resources-for-miners-and-salvagers-star-citizen/24585>; release notes |
| Scouting | You log scouted rock clusters, ROC gem clusters and salvage wrecks. The tool computes aUEC value and SCU size. A signal filter matches a scan signal to rock types. | Survey Corps FAQ: <https://docs.regolith.rocks/survey-corps/FAQ/>; Starzen summary (above); Bluesky: <https://bsky.app/profile/regolith.rocks/post/3ljjbx6set22e> |
| Capture / OCR | Capture refinery orders and rock scans by screen-share or screenshot upload. Browser-side OCR lived in a separate repo. | <https://robertsspaceindustries.com/community-hub/post/regolith-capture-refinery-orders-and-rock-scans-iutURLTJLFIcI>; GitHub org: <https://github.com/RegolithCo> |
| Loadout calculator | Mining loadout calculator for ships and ROC. New ships were added, for example the Golem in 1.4.2. | RSI hub post; release notes |
| Salvage work orders | Salvage was in scope from the start (launch post). Scouting covers wrecks. The dedicated salvage work-order screens and fields are *(unverified)*. | Launch post; Survey Corps docs: <https://docs.regolith.rocks/survey-corps/> |
| Crew sessions and share splits | A real-time session manager shows who is doing what, who needs help and who owes whom. Session roles and ship roles exist. Shares can be added by role, with up to 2 decimal places. | RSI hub post; <https://docs.regolith.rocks/releases/2024/12/19/2024/v1.1.4-the-organizers-patch/> |
| Payouts and expenses | Expenses have "claimants", so each can be reimbursed to a different crew member listed in the order's crew shares. The release notes' example is that the repairer, the refiner and the seller can be different people. Large aUEC values needed BigInt. | Release notes (above) |
| Team / org features | Sessions can be org-locked. The Survey Corps has a Discord-org allegiance, and orgs compete on scans. | <https://web-cdn.bsky.app/profile/regolith.rocks/post/3lil3cqdsp22y> |
| Survey Corps / crowd data | An opt-in checkbox on each scan feeds a global pool. It produces charts for ore probability by gravity well (Stanton and Pyro), ore probability per rock type, and a rock-type table. Outliers are filtered by standard deviation from the mean. Leaving the Corps stops future contributions but keeps past data. Data from earlier game versions ("epochs") stays available as a fallback. | RSI hub post: <https://robertsspaceindustries.com/community-hub/post/regolith-survey-corps-join-today-Hau1M5oZgXwna>; FAQ (above) |
| Leaderboards | A scoring leaderboard to "gently incentivize" scouting, plus org-versus-org scan competition. Small incentives were offered to top contributors. | Survey Corps post and FAQ (above); Bluesky 1.3.3 post (above) |
| API | A GraphQL API. The complete schema is public in the MIT-licensed `@regolithco/common` package, which also holds TypeScript types, crew-share and mining-yield calculations, and constants (ore densities, refinery methods, gravity wells). The shutdown post says users could pull their data from the API before the cutoff. | <https://github.com/RegolithCo/RegolithCo-Common>; shutdown post |
| Repos | `RegolithCo-Common` (MIT), `RegolithCo-OCR` (ISC) and `Regolith-Death` (GPL-3.0, a stub site). The listing showed no public full backend or frontend. | <https://github.com/RegolithCo> |
| Mobile | No native app found. It was a responsive website *(unverified)*. | none found |
| Scale claim | "11 Billion aUEC" helped. | RSI hub post (above) |

---

## 2. Why and when it went offline, and what the community uses instead

**Timeline**
- **10 March 2026:** shutdown announced. The site stays up, with no updates, until **1 June 2026**. <https://docs.regolith.rocks/blog/2026/03/10/GoodBye-Regolith/>
- The post also says the author is not burnt out "yet", but the upkeep was already hurting his ability to play.
- Third-party confirmations: <https://lemmy.world/post/44559558>, and a FleetYards pull request that removed the link (<https://github.com/fleetyards/fleetyards/pull/4650>).
- By **1 June 2026** the site was a farewell page (<https://regolith.rocks/>).

**Reasons given**
- **Pace of game change.** He doesn't have time to keep up with Star Citizen's development.
- **Planned obsolescence.** CIG has said 1.0 will include in-game tools for what Regolith does, so deprecation was always inevitable.

**What people use instead** (from search results; I did not verify quality or longevity):

| Tool | What it offers | URL |
|---|---|---|
| UEX Corp | Prices, trade, refinery calculators and crowd-reported refinery audits. | named in the shutdown post; <https://stanton-beacon.com/en/calculadora-refino.html> uses UEX work orders |
| Gallog | Trading, mining and routing. | named in the shutdown post and <https://lemmy.world/post/44559558> |
| Motherlode (cryon.rocks) | Work orders, timers, prices, crew sessions with equal, role-weighted or custom splits, a payout sheet, org stockpiles, a public API and screen scanning. | <https://cryon.rocks/regolith-alternative> |
| scminer.rocks | Refinery tracker, crew splits and live sharing, loadouts. | <https://scminer.rocks/> |
| Rock Syndicate / sc-datapad | Fracture calculator, ore locations, scan signatures, refinery bonuses. | <https://www.rocksyndicate.com/> |
| Star Miners Depot | Refinery calculator and community ore locations, with UEX prices. | <https://starminersdepot.com/> |
| Bedrock | Ore best-sell view, refinery orders, blueprints. | <https://the-forsaken.org/bedrock> |
| Self-hosted session dashboard | Crew status, refinery countdowns and a profit splitter. It has no ore data or prices, and the author says "the SC API is gone". | <https://robertsspaceindustries.com/spectrum/community/SC/forum/65394/thread/i-rebuilt-regolith-s-session-dashboard> |
| Surveyor (Peacefrog) | A Survey Corps-style scan capture and logging tool. | <https://surveyor.peacefroggaming.com/> |

**Reading of the market.** The crowd survey dataset is the part nobody can easily rebuild. Session bookkeeping is easy and already commoditized. The loss of Regolith's ore and location data (a community cheat-sheet author had already moved his charts onto it) is a real gap.

---

## 3. Data model in general terms, and the game data each feature needs

This is a model I derived from the features. It is not Regolith's schema.

| Entity | Key fields | Game or live data it needs |
|---|---|---|
| Session | owner, name, state, org lock, join code or members, roles | None. Social only. |
| Session member | user, session role, ship, status (mining, hauling, scouting, needs help) | Ship catalog (we have it) |
| Work order | session or owner, kind (ship, ROC, FPS, salvage), refinery, method, start time, duration, state, sale price, fees | Refinery list, method list (yield, cost, time), ore list |
| Work order line | ore, quantity (SCU), quality or purity, refined quantity | Ore list. Refined quantity is calculated from refinery bonus × method yield. |
| Crew share | work order, member or role, share type (percent, fixed, equal share) | None |
| Expense | order, amount, payer or claimant | None |
| Scout find | location (gravity well or body), rock type, mass, instability, resistance, composition percentages, optional Survey Corps flag | Rock types, scan signature mapping and ore probabilities |
| Price snapshot | commodity, terminal, buy/sell, age, source | Live (UEX) |
| Loadout | ship, lasers, modules, gadgets | Laser and module stats (we extract these) |
| Leaderboard / score | user or org, points, period | Derived from scout finds |

**Game data each feature needs**
- **Loadout calculator:** laser power, modifiers, charge windows and module effects. Static, from game files.
- **Refinery yield calculator:** per-refinery ore bonuses and method yield, cost and time. Method records exist in the datacore. Bonuses and fees change by patch and are crowd-reported (UEX).
- **Fracture/break calculator:** laser power against rock mass and resistance. Laser side is static. Rock mass and resistance come from scans.
- **Scouting and signature matching:** needs the rock types, their signal strengths and ore probabilities. Partly static in the datacore, but location-to-ore mapping is not extractable per the cheat-sheet author, so it needs crowd data.
- **Salvage:** head, fracture and grinder figures are static. Wreck value is from scouting.

---

## 4. What game-file extraction can provide versus live or crowd data

### 4.1 Already extracted (typed projections)

| Need | What we already extract | Where |
|---|---|---|
| Mining laser identification | Items of type `WeaponMining` with `SEntityComponentMiningLaserParams`; salvage head is type `SalvageHead` | `data-uploader/python/sc_extract/dataforge_extract.py:2742-2746` |
| Mining laser stats | Flat `mining.*` keys: `laserInstability`, `optimalChargeWindowSize`, `optimalChargeWindowRate`, `catastrophicChargeWindowRate`, `resistance`, `shatterDamage`, `clusterFactor`, plus `mining.filter` and `mining.beamPower` | Key table `:4254-4262`; extractor `:4302-4351`; call site `:3051-3053` |
| Salvage head stats | Flat `salvage.*` keys (mode, scalar and range keys such as `maxBeamDistance`) | `:4264-4270`, extractor `:4354-4372` |
| Salvage controller | Grinder and fracture figures (`fractureTimePerRadiusMetre`, min/max fracturable radius) | `:3216`, `:3224-3228`, keys `:4271-4272`, `:4376-4384` |
| Ship capability | `providesMission` (mining or salvage) and `salvageScu` from `SalvageInternalStorage` | `:1921-1923`, scan `:2770-2793`. The comment at `:2747-2750` notes that a tractor-beam-only controller does not make a ship a salvage ship. |
| Schema version | v8 added mining/salvage figures and `providesMission` | `data-uploader/python/sc_extract/extract.py:97-98`; `data-uploader/src/lib/subthemes.ts:123` |
| Mining modules | `MiningModifier` and `SalvageModifier` attach types | `src/app/codex/codex-area-taxonomy.ts:51`, `src/app/codex/codex-format.ts:502` |
| Mining weapon grouping | `WeaponMining` sub-group | `src/app/codex/codex-weapon-taxonomy.ts:88` |
| Holo-table tool figures | `mining.beamPower` and `salvage.maxBeamDistance` | `src/app/codex/holo/codex-holo-stage.component.ts:296`, `:3268-3278` |
| Raw material references | Crafting cost leaves carry `ResourceType.<Material>`, quantity and `minQuality` | `dataforge_extract.py:945-980` |

### 4.2 In the raw dump, but no typed projection yet

The extractor writes every record of every type as `records/<Type>/*.json` (`dataforge_extract.py:1-20`; the bridge notes this at `data-uploader/src/main/python-bridge.ts:236`). The probe histogram `data-uploader/python/sc_extract/datacore_schema.json` lists these relevant record types and counts:

| Record type | Count | Line |
|---|---|---|
| `MineableComposition` | 249 | 641 |
| `MineableElement` | 46 | 703 |
| `ResourceType` | 206 | 648 |
| `ResourceTypeGroup` | 19 | 765 |
| `CommodityType` | 16 | 775 |
| `CommoditySubtype` | 247 | 642 |
| `RefiningProcess` | 9 | 821 |
| `RefineryNotificationConfiguration` | 1 | 982 |
| `MiningGlobalParams` | 7 | 843 |
| `MiningControllerGlobalParams` | 3 | 911 |
| `MiningLaserGlobalParams` | 2 | 971 |
| `HarvestablePreset` | 571 | 631 |
| `HarvestableProviderPreset` | 49 | 701 |
| `HarvestableClusterPreset` | 28 | 736 |
| `AsteroidFieldComposition` | 24 | 750 |

Component-level counts include `MineableParams` (272, line 1421), `HarvestableParams` (305, line 1418), `CommodityComponentParams` (402, line 1413), `SCItemSalvageControllerParams` (17, line 1523) and `MiningTransactionParams` (22, line 1509).

- **Refining methods:** nine `RefiningProcess` records is the same number as the nine methods a third party reports (§1). Whether the yield, cost and time fields are populated is unverified.
- **Not found:** grep of `supabase/functions/process-p4k` and `data-uploader/src` found no mining, refinery, salvage or mineable code. The only hit is a comment at `data-uploader/src/lib/subthemes.ts:123`. So there is no typed projection for ore, composition or refining, and I could not confirm that these raw records are uploaded at all.
- **Next step:** run a probe over `records/RefiningProcess` and `records/MineableComposition` on the current Data.p4k. Check whether the refinery-to-ore bonus and the location-to-ore mapping exist. Do not assume they do (§4.3).

### 4.3 What must come from live or crowd data

| Data | Source | Why |
|---|---|---|
| Ore and gem market prices | UEX via our edge proxy | Dynamic. Already built (§4.4). |
| Per-refinery ore bonuses and refinery fees | UEX, or crowd audits | Change by patch and are not reliably in static data. Regolith itself pulled bonuses from UEX. |
| Where ore is, rock composition probabilities, scan values per location | Crowd survey | A community author says that since 4.0 location-based mineral data can't be extracted from the files (<https://redmonstergaming.com/mining-cheat-sheets/>). |
| Rock-scan signature table | Community-maintained or probed. Star Miners Depot credits a community member for signature data. | Needs verification against the datacore. |
| Live refinery job state | User entry, or the game-log event `refinery.complete` | See §4.4. |
| Salvage wreck contents and value | Scouting | Per-site. |

### 4.4 Existing infrastructure we can reuse

- **UEX commodity prices.** `supabase/functions/commodity-prices/index.ts:1-10` proxies UEX `commodities_prices` and `commodities`.
  - The token is an edge secret, so it never reaches the repo or the client.
  - Responses carry `source: 'uex'`, `fetchedAt` and a per-price `updatedAt` (`prices.ts:17-37`).
  - Responses are cached for 600 seconds (`prices.ts:3`), and `verify_jwt` is off (`index.ts:10`).
  - Grep finds no non-spec consumer. The only mention is a component tag in `src/app/hq/plan/hq-plan.component.spec.ts:173`, so I could not confirm the UI is wired.
- **Narrower UEX proxy** at `supabase/functions/uex-proxy/allow.ts:8-20`. Its allow-list holds items, terminals and locations, and deliberately excludes user and write resources. It has no commodity or refinery resources, so `refineries_audits` would be a deliberate addition.
- **The plan:** `docs/concepts/20261107-0200-backlog-entscheidungen/briefs/implement.md:28,50` already planned "prices with source and age through an edge proxy".
- **Live game events.** `docs/contracts/hq-live.md:47,63,84` defines a `refinery.complete` event with `count` and `location`.
  - It is produced by the desktop companion through the game log.
  - It is consumed at `src/app/hq/now/hq-live.service.ts:307`, in the ticker at `src/app/hq/now/hq-live-ticker.util.ts:6-8`, and in the stats tile at `src/app/hq/stats/hq-stats.component.ts:15,312`.
  - Inventory OCR already exists (`hq-live.md:12,99`), which is a precedent for screenshot capture.
- **Plan area hooks.** `src/app/hq/nachschub/recommend.ts:34,40,157,198-205` has a mining activity and mining-head-to-module recommendations. `src/app/hq/plan/einsatz-proposal.ts:322` proposes mining steps followed by refining.
- **Public API.** `supabase/functions/api/index.ts:9-13,45-49` has scoped read endpoints (`ships`, `components`, `news`, and others) with token routes.

---

## 5. Staged integration plan for Verse Companion

**Fit with existing areas**
- **Codex:** static reference and loadout figures.
- **HQ ops / plan / stats:** private work orders, timers and payout history. The ops activity enum already includes mining and salvage (`bergbau`, `bergung`) in `supabase/migrations/20261101010000_hq_einsaetze.sql:30-31`.
- **Social:** crew sessions reuse groups and crew slots.

**Existing security patterns to copy**
- **Owner-private synced tables.** `hq_einsaetze` and `hq_einsatz_steps` (`hq_einsaetze.sql:13-70`) use last-write-wins, tombstones and per-user caps through `hq_sync_before_write()` and `hq_enforce_cap()`.
- **RPC-only shared tables.** `sc_groups`, `sc_group_members` and `sc_group_einsatz_shares` (`supabase/migrations/20261107120000_real_groups.sql:66-95`) have RLS on and no client grants. All access goes through `SECURITY DEFINER` RPCs that apply approval, blocks and suspension (`:33-58`).
- **Crew slots and RSVPs.** `einsatz_crew_slots` and `einsatz_rsvps` (`supabase/migrations/20261105120000_social_area.sql:182-203`).
- **Insert-only crowd reports.** `hq_community_reports` (`supabase/migrations/20261101040000_hq_community.sql:1-34`).
  - Users can insert but not select.
  - Reads go through an aggregate RPC that needs at least 5 distinct users, with Tukey outlier fences.
  - Abuse limits are 200 inserts per day and 3000 rows per user, with 120-day retention.

| Stage | Scope | Where it lives | Data and edge needs | RLS | Effort |
|---|---|---|---|---|---|
| **S0: reference data** | Ore, commodity and refining-method pages. Probe the raw records first, then add typed projections, a schema bump (as v8 did) and catalog ingest. | Codex, new kinds | Extractor projections for `ResourceType`, `MineableElement`, `RefiningProcess`, plus `process-p4k` and uploader kinds | Public read, like the rest of the codex | **M** |
| **S1: calculators** | Loadout calculator (lasers, modules, gadgets from the existing extraction). Refinery yield calculator (ore × method × refinery bonus). Fracture/charge-window helper. Ore price table with source and age. | Codex tool pages, with links from HQ Plan | The ready `commodity-prices` proxy. Optionally add UEX refinery audits to the proxy allow-list. No new tables. | None (client-only) | **S-M** |
| **S2: private work orders and timers** | Create orders (ship, ROC, FPS, salvage) with lines. Timers started by the user, or completed by `refinery.complete` from the desktop app. Expenses, payout totals, history, a stats tile. | HQ ops, linked to an Einsatz with activity `bergbau` or `bergung` | New `hq_work_orders`, `hq_work_order_lines` and `hq_work_expenses` tables on the `hq_einsaetze` sync pattern. Store money as bigint (Regolith hit overflow past 2 billion aUEC). No new edge function. | Owner-only, with caps and LWW | **M** |
| **S3: crew sessions and payouts** | Share an order with a group. Shares by percent, fixed amount or role, with expense claimants. Status per member. A payout sheet you can copy. | Social, extending `sc_groups` and crew slots | New `sc_mining_sessions`, `sc_session_shares` and `sc_session_expenses` tables behind RPCs (`create_session`, `upsert_share`, `settle`). Poll, or use a broadcast channel, because the RPC-only model rules out select-based realtime. | RPC-only. Visibility only to group members. Block-aware, like the real-groups design. | **L** |
| **S4: scouting log** | Log clusters, gem clusters and wrecks with composition, and run signature matching. Optional opt-in to share anonymously. | HQ for the private log, then an aggregate view in Codex | `hq_scout_finds` (private) plus `scout_reports` (insert-only), with an aggregate RPC for ore probability by body and rock type. Reuse the median and k≥5 distinct-user pattern. Needs a game-version "epoch" column and outlier rejection. Optional desktop OCR capture. | Insert-only plus an aggregate-only read path | **L** |
| **S5: leaderboards, API, org features** | Scouting scores per user or group, a group leaderboard, and `mining:read` and `prices:read` API scopes. | Social and the `api` function | Scoring RPCs. New scopes in `supabase/functions/api/index.ts`. | Scores shown only for opted-in users and members | **M** |

**Cross-cutting notes**
- **Mobile:** treat a responsive layout (or PWA) as enough. No native app is needed.
- **Price freshness:** always show `updatedAt` from the proxy so users see how old a number is.
- **Patch drift:** the stated cause of Regolith's death. Keep refinery bonuses, fees and rock tables data-driven, versioned by game build, and re-probed when the extraction runs. Do not hard-code them in the client.
- **Single point of failure:** we depend on UEX for prices and bonuses. Cache aggressively and degrade to the last known values.

---

## 6. What not to copy

This follows the brief: general game ideas only.

- **Names and branding.** Don't use "Regolith", "Survey Corps", the logo, or the "Regolith Co." persona. Use our own naming, which is already Einsatz, Nachschub and similar.
- **Text and screens.** Don't copy their docs, release notes, UI copy, layouts or screenshots.
- **Their code and schema.** The shared package is MIT-licensed, but the brief asks for general ideas only. Reimplement the share-split, yield and loadout math from the game's own data. If you ever do reuse code, you would owe attribution and license review, so avoid that route by default.
- **Their GraphQL schema shape.** Design our own API on our existing scoped-token pattern.
- **Their data.** Their survey data is not available and must not be scraped or reconstructed. Build our own opt-in pool.
- **UEX data terms.** Keep using the proxy with our own token and cache. Don't bulk-republish UEX data.
- **The Discord-org allegiance model.** Use our own groups instead.

**Open items I could not verify**
- Whether `RefiningProcess` and `MineableComposition` carry usable numbers in the live datacore.
- Whether Regolith had dedicated salvage work-order screens, and whether it had any mobile app.
- Whether the `commodity-prices` function has a live UI consumer.
- The full Regolith docs, Reddit threads and archive.org captures were not retrieved.
