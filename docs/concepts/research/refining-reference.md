# Refining and mining reference values — sourced 2026-11-30 (Star Citizen Alpha 4.10.3)

Research for the Crew-Aufträge reference list (`src/app/hq/mining/data/work-order-reference.ts`). Live patch at the time:
Alpha 4.10.3 (12 Nov 2026). Every value names its source; "one source" means crowd data without an independent check.
Raw downloads of the research run are not in the repo.

## Summary

- **Replace now:** method ratings, station list, station yield bonuses, material names and mining kinds, fallback prices.
- **Yield formula:** `round(raw × 0.85 × (1 + station bonus) × method yield factor)`, not `floor`. Three real refinery
  reports (UEX `refineries_audits`, all Dinyx) match the rounded value and miss the floored one.
- **No reliable source:** absolute refinery fees, absolute run times, rarity. Fees and times differ between sources and
  do not match the real reports. Honest state: they vary, the terminal quote decides.

## 1 · Refining methods

Tier 1 = best. Ratings: Star Citizen Wiki "Refining" (rev. 414021, 28 Nov 2026) and the UEX `refineries_methods` records
(added 2023-10-11, never modified); the wiki notes that the in-game tooltips are wrong.

| Method | Yield | Cost | Speed | Tier yield / cost / speed | Yield factor | Confidence |
|---|---|---|---|---|---|---|
| Cormack Method | Low | Moderate | High | 3 / 2 / 1 | 0.70 | sources agree |
| Dinyx Solventation | High | Low | Very low | 1 / 1 / 3 | 1.00 | sources agree |
| Electrostarolysis | Moderate | Moderate | Moderate | 2 / 2 / 2 | 0.85 | sources agree |
| Ferron Exchange | High | Moderate | Low | 1 / 2 / 3 | 1.00 | sources agree |
| Gaskin Process | Moderate | High | High | 2 / 3 / 1 | 0.85 | sources agree |
| Kazen Winnowing | Low | Low | Moderate | 3 / 1 / 2 | 0.70 | cost contested (UEX: Moderate, 2023 data) |
| Pyrometric Chromalysis | High | High | Low | 1 / 3 / 3 | 1.00 | sources agree |
| Thermonatic Deposition | Moderate | Low | Low | 2 / 1 / 3 | 0.85 | cost contested (UEX: Moderate, 2023 data) |
| XCR Reaction | Low | High | High | 3 / 3 / 1 | 0.70 | sources agree |

The yield factors 1 / 0.85 / 0.70 are consistent across independent sources as ratios. Numeric time and cost factors
exist in one older community data set only (predates 4.2.0, which made refining faster across the board): do not show
numbers for them, show the tier.

## 2 · Ship ores (refined; names per the wiki's game-data infoboxes, 4.10.3)

Fallback price = UEX average sell price per SCU of the refined form, snapshot 2026-11-30. The live price wins. Two
rows have no average in the source: there the value is the midpoint of the published range and is marked so.

| Name | Systems | Fallback price |
|---|---|---|
| Quantainium | Stanton | 148416 |
| Stileron | Pyro | 137054 |
| Savrilium | Nyx | 119487 |
| Riccite | Pyro | 67992 |
| Lindinium | Nyx | 47266 |
| Ouratite | Stanton, Pyro | 44000 (range 42k–46k, no average) |
| Bexalite | Stanton, Pyro, Nyx | 28622 |
| Gold | Stanton, Pyro, Nyx | 28661 |
| Borase | Stanton, Pyro, Nyx | 27255 |
| Taranite | Stanton, Pyro | 26403 |
| Beryl | Stanton | 19658 |
| Tungsten | Stanton, Pyro, Nyx | 10365 |
| Agricium | Stanton, Pyro | 9697 |
| Laranite | Stanton, Pyro | 8510 |
| Titanium | Stanton, Pyro | 8115 |
| Torite | Stanton, Pyro, Nyx | 7668 |
| Aslarite | Stanton, Pyro | 5100 |
| Pressurized Ice (raw: "Ice (Raw)") | Stanton, Pyro, Nyx | 4950 (range 4.4k–5.5k, no average) |
| Hephaestanite | Stanton, Pyro | 4640 |
| Quartz | Stanton, Pyro | 4317 |
| Tin | Stanton, Pyro | 4043 |
| Copper | Stanton, Pyro | 3730 |
| Aluminum | Stanton, Pyro, Nyx | 3671 |
| Corundum | Stanton, Pyro, Nyx | 3638 |
| Iron | Stanton, Pyro, Nyx | 3391 |
| Silicon | Stanton, Pyro | 2404 |
| Inert Materials | separated out in the job, not refined | 4 |

Not currently mineable (leave out): Diamond, Cobalt. Mining kind not determinable (leave out): Saldynium, Jaclium,
Sadaryx, Carinite.

## 3 · Gems (sold raw, never refined)

| Name | Kind | Fallback price per SCU |
|---|---|---|
| Janalite | hand | 1504270 |
| Hadanite | hand, also ROC (some deposits need a size-0 laser) | 533823 |
| Feynmaline | vehicle (ROC / ATLS GEO) | 333284 |
| Dolivine | hand | 144573 |
| Beradom | vehicle | 141624 |
| Aphorite | hand | 98749 |
| Glacosite | vehicle | 96320 |

ROC as a second kind for Aphorite, Dolivine and Janalite rests on one older guide (4.7): unconfirmed, do not claim it.

## 4 · Salvage

| Name | Origin | Refined? | Fallback price |
|---|---|---|---|
| Recycled Material Composite | hull scraping | no, sold directly | 6869 |
| Construction Materials | refined product of structural salvage | is the output | 11814 |
| Construction Material Salvage / Rubble / Pebbles | structural salvage, raw (three types by ship size, since 4.3.2) | yes, into Construction Materials | none |

Which raw type comes from which ship size: not found.

## 5 · Refineries (20, per UEX `refineries_capacities`, reports Oct–Nov 2026)

| System | Stations |
|---|---|
| Stanton (12) | ARC-L1, ARC-L2 (Lively Pathway Station), ARC-L4 (Faint Glen Station), CRU-L1, HUR-L1, HUR-L2, MIC-L1, MIC-L2, MIC-L5 (Modern Icarus Station), Pyro Gateway, Nyx Gateway, Terra Gateway |
| Pyro (5) | Checkmate Station, Orbituary, Ruin Station, Stanton Gateway, Nyx Gateway |
| Nyx (3) | Levski, Pyro Gateway, Stanton Gateway |

Full names were sourced for the three stations in brackets only. Keep the names the reference module already has for
the stations it lists, and take the full names of the others from the app's own Codex locations where they exist
(otherwise the short id is the name). The wiki's lists are stale (one page has six stations,
one adds gateways that are not in the game); UEX's list is the one with current reports for every entry.

## 6 · Station yield bonuses (UEX `refineries_yields`, monthly value, modified 2026-10-16 to 2026-11-19)

Percent; an ore that is not named has 0.

| Station(s) | Bonuses |
|---|---|
| HUR-L1, Checkmate, Orbituary, Ruin, Stanton Gateway (Pyro), Nyx Gateway (Pyro), Pyro Gateway (Nyx), Stanton Gateway (Nyx) | Tungsten +4, Quantainium +2, Laranite +2, Borase +1, Bexalite −2, Gold −3, Aluminum −4, Copper −5, Corundum −5, Iron −5, Agricium −8 |
| ARC-L1, Nyx Gateway (Stanton) | Quartz +11, Beryl +7, Titanium +5, Quantainium +3, Iron +1, Laranite −2, Corundum −4, Hephaestanite −4, Aluminum −5, Taranite −6 |
| CRU-L1, Pyro Gateway (Stanton) | Beryl +7, Corundum +7, Iron +2, Tungsten +2, Titanium −1, Hephaestanite −2, Bexalite −6, Gold −6, Laranite −8 |
| MIC-L1, Terra Gateway (Stanton) | Agricium +8, Aluminum +7, Copper +4, Corundum +2, Laranite +2, Gold +1, Quartz −3, Beryl −6 |
| ARC-L2 | Gold +7, Copper +6, Quantainium +3, Titanium +3, Bexalite +2, Borase +2, Corundum −3, Tungsten −6, Hephaestanite −8 |
| ARC-L4 | Taranite +5, Titanium −2, Quartz −2, Aluminum −3, Agricium −4, Beryl −4, Copper −4, Gold −4, Hephaestanite −5, Tungsten −5, Corundum −9 |
| HUR-L2 | Quantainium +2, Beryl +1, Corundum +1, Gold +1, Laranite −1, Agricium −2, Copper −3, Taranite −3 |
| MIC-L2 | Bexalite +9, Gold +9, Tungsten +9, Corundum +6, Titanium +6, Copper +2, Quantainium +1, Laranite −1, Borase −3, Quartz −5, Beryl −8 |
| MIC-L5 | Titanium +13, Bexalite +12, Borase +9, Copper +9, Hephaestanite +8, Iron +8, Torite +8, Beryl +7, Lindinium +7, Savrilium +6 |
| Levski | Pressurized Ice +10, Tin +9, Construction Material Rubble +9; +8 each: Agricium, Aluminum, Beryl, Bexalite, Borase, Construction Material Salvage, Copper, Corundum, Hephaestanite, Iron, Quartz, Silicon, Taranite, Titanium, Tungsten; Laranite +7, Gold +5, Quantainium +5, Lindinium +4, Savrilium +1, Torite +1 |

Stanton stations: confirmed by a second, independent (older, game-data based) table on every value except HUR-L2
Corundum (+1 here, 0 there), MIC-L2 Quartz (−5 here, 0 there) and the Nyx ores at MIC-L5 (not in the older table).
Pyro and Nyx stations: one source. Stileron and Riccite have no bonus at any station.

## 7 · Yield, fee and time

- **Yield:** `round(raw × 0.85 × (1 + station bonus) × method yield factor)`. Checked against three real reports
  (2872 Laranite at MIC-L2, −1 % → 2417; 588 Bexalite at Ruin, −2 % → 490; 281 Laranite at Ruin, +2 % → 244): all three
  match rounded, none floored. Inert material is reported separately and is not part of `raw`. The method factors
  below 1 are not covered by a report.
- **Fee and time:** no formula matches the reports (predicted fees 3985 and 630 against 3231 and 351 reported;
  predicted time 1050 against 174). State of knowledge: they vary by station, ore and patch; the terminal quote decides.
  An in-app estimate for them is a rough guide at best and must say so.

## 8 · Sources, terms, attribution

- UEX Corp API (`api.uexcorp.uk/2.0`: `refineries_methods`, `refineries_yields`, `refineries_capacities`,
  `refineries_audits`, `commodities`, `commodities_prices`), fetched 2026-11-30, readable without a key, quota
  "172800 requests (or 120 requests per minute)". Terms, quoted: "You're welcome to use the UEX API in any project,
  open source or closed, free or paid." / "UEX API data comes from community reports. As a crowdsourced project,
  errors may happen." / "Data is community-maintained and may not reflect live servers." No attribution is required;
  recommended line: "Data: UEX Corp (community reports, may not reflect live servers)" with a link.
  `refineries_audits` carries the reporting player's in-game name (`datarunner`): never display or store it.
  The repo's `supabase/functions/uex-proxy/allow.ts` has no refinery resources yet.
- Star Citizen Wiki (starcitizen.tools): "Refining" (28 Nov 2026), material pages (trade data labelled 4.10.3). Text is
  CC BY-SA 4.0: cite as "Star Citizen Wiki (CC BY-SA 4.0)" with a link, never copy its wording.
- An older community data set (MIT licensed) served as the independent cross-check for the yield factors and the
  Stanton bonuses only; none of its tables is copied into the repo.

## 9 · Mapping onto `work-order-reference.ts`

- **`MATERIALS`** — the 22 existing names are right as written. Replace every `price` with the fallback prices above.
  Drop `rarity` from the model's UI use (no source). Kinds: `hadanite` roc + fps confirmed; `aphorite`, `dolivine`,
  `janalite` fps only. Add ship ores `aluminum`, `corundum`, `quartz`, `tin`, `silicon`, `ice` ("Pressurized Ice"),
  `torite`, `lindinium`, `savrilium`, `aslarite`, `ouratite`; vehicle gems `beradom`, `feynmaline`, `glacosite`
  (kind roc). Do not add Diamond, Cobalt, Saldynium, Jaclium, Sadaryx, Carinite. The raw structural-salvage inputs
  (Construction Material Salvage / Rubble / Pebbles) are refined: adding them means salvage orders can use a refinery,
  a model change to decide deliberately, not silently.
- **`REFINING_METHODS`** — dinyx, ferron, electrostarolysis, gaskin, cormack, xcr confirmed. Change
  `pyrometric.speedTier` 2 → 3, `thermonatic.speedTier` 2 → 3, `kazen.speedTier` 1 → 2.
- **`BASE_RECOVERY` / `YIELD_FACTOR`** — 0.85 and 1 / 0.85 / 0.7 confirmed; change `floor` to `round` in code and comment.
- **`FEE_PER_SCU` / `MINUTES_PER_SCU`** — no reliable figures: tiers in the UI, no absolute numbers presented as
  reference; an estimate that prefills a form field stays marked as rough.
- **`REFINERIES`** — existing ids and names stay; every `bonus` is replaced from § 6 (as fractions, +0.07); `system`
  must allow `nyx`; add the twelve missing stations.
- **`REFERENCE_GROUPS`** — add a trust level for "crowd data with a date" (e.g. `sourced`): material names `names`;
  material prices `sourced` (snapshot 2026-11-30, live price wins); rarity dropped; method names `names`; method tiers
  `sourced`; yield formula `formula`; method fees and times `unverified` (tier only); station bonuses `sourced`
  (2026-10-16 to 11-19); role weights `decision`.
