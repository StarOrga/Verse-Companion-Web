# Mining crew ops — clickable prototype (concept branch, not shipped)

**Branch:** `concept/mining-crew-ops` · **Date:** 2026-11-29 · **Status:** prototype for owner review.
Background research: [`research/regolith.md`](research/regolith.md) (Regolith features, data model, staged plan) and
[`research/starhead.md`](research/starhead.md) (§ mining explorer, refinery view).

Regolith went offline on 1 June 2026. Its core — crew work orders with a payout split — is pure app logic and fits
our HQ. This branch builds that MVP (research stages S1 + S2, with the S3 payout math) as real Angular pages in the
beta shell, so the screenshots look like the shipped site would. **Nothing here touches Supabase**: no table, no
migration, no edge function. Orders live in `localStorage` (`sc.proto.miningOrders`).

## 1. What the MVP does

| Area | What the reader can do |
|---|---|
| **Crew work orders** (`/hq/mining`) | See every order with status, refinery countdown and profit; filter open / paid out / all; three KPIs (open, refining with "next ready in", still to pay out to the crew). Three demo orders seed the first visit; "Reset demo" restores them. |
| **New order** (`/hq/mining/new`) | One page, numbered sections: **1 Kind** (ship / ROC / on foot / salvage) · **2 Crew** (you + friends from the friend graph + guests without an account, one role each) · **3 Haul** (materials filtered by kind, SCU or cSCU, live refined amount and value) · **4 Refinery** (ship only: station, method with yield/cost/speed, run time with a suggestion) · **5 Costs & split** (expenses with "paid by", split equal / by role / custom shares, live payout table). |
| **Order detail** (`/hq/mining/:id`) | Status stepper (ship: refining → ready → sold → paid out; ROC/FPS/salvage: collected → sold → paid out). Refinery timer with progress bar; "Collect" unlocks when it runs out. "Record sale" asks for the real sale price (app prompt, estimate prefilled). Payout table with a "paid" tick per crew member; ticking everyone sets "paid out". "Copy payout" puts a plain-text payout sheet on the clipboard (for Discord / in-game chat). Delete with a danger confirm. |
| **Refinery & materials** (`/codex/refinery`) | Yield calculator (ore, raw SCU, method, station → refined SCU, fee, run time, profit after fee). Tabs: **Materials** (group chips, mined by, rarity, price, best station bonus) · **Methods** (nine methods, yield/cost/speed meters, factor, fee) · **Stations** (bonus chips per station, up = success, down = warning) · **Data sources** (where each number will come from). |

Every number that is not real yet carries a dashed **"Beispieldaten / Sample data"** tag.

### Payout math (`src/app/hq/mining/mining-proto.calc.ts`)

- Refined SCU (ship) = `floor(raw × 0.85 × (1 + station bonus) × method factor)`, method factor 1 / 0.85 / 0.7 by yield tier
  (third-party formula from the research, § 1). ROC/FPS gems are entered in cSCU and sell raw; salvage sells raw.
- Gross = sale price once sold, else the estimate (refined × sample price).
- Costs = refinery fee (paid by the owner at drop-off) + expenses (each with a claimant).
- **Reimbursement first**, then net = gross − costs is split by weight: equal = 1 each; by role = pilot 1.25 · miner,
  salvager, turret 1 · scout, hauler 0.75 · refiner 0.5; custom = share units per person. Shares are floored to whole
  aUEC, the rounding remainder goes to the owner, so the table always sums to the sale exactly.
- When the sale does not cover the costs, reimbursement is pro rata and nobody gets a profit share.
- Covered by `mining-proto.calc.spec.ts`.

## 2. Route map and where it sits in the IA

| Route | Component | Layout |
|---|---|---|
| `/hq/mining` | `hq/mining/mining-orders.component.ts` | tool |
| `/hq/mining/new` | `hq/mining/mining-order-edit.component.ts` | tool |
| `/hq/mining/:id` | `hq/mining/mining-order.component.ts` | tool |
| `/codex/refinery` | `codex/refinery/refinery-reference.component.ts` | tool (static segment, before `codex/:kind/:className`) |

**Current IA:** HQ gets a sixth sub-page "Crew-Aufträge" in the fusion-bar capsule (`AREA_SECTIONS.hq`) and the classic
HQ tabs (`HQ_TABS`), next to Spots. The work orders are personal, so they belong to HQ; the reference is public
static data, so it belongs to the Codex. Both link to each other (header action, "Compare methods", "Prices and bonuses").

**Redesigned HQ (`concept/hq-redesign`, in parallel):** the list slots in as a card group on the HQ **Planen** page
(open orders next to Einsätze, activity `bergbau`/`bergung`), the refinery countdown as a ticker entry on **Jetzt**
(same place as the `refinery.complete` game-log event), and paid-out totals on **Statistik**. The routes stay, so the
cards are anchors into `/hq/mining/:id`. Nothing in this branch depends on that redesign.

## 3. Data model (prototype → production)

Prototype types: `src/app/hq/mining/mining-proto.types.ts` (`WorkOrder`, `CrewMember`, `OrderLine`, `Expense`).

Production, following the existing patterns (research § 5):

| Table | Pattern | Key columns |
|---|---|---|
| `hq_work_orders` | owner-private, LWW sync like `hq_einsaetze` (`hq_sync_before_write`, `hq_enforce_cap`, tombstones) | `id uuid`, `owner uuid`, `einsatz_id uuid null` (link to an Einsatz), `kind text check (ship/roc/fps/salvage)`, `name`, `refinery_id text`, `method_id text`, `refine_started_at timestamptz`, `refine_minutes int`, `share_mode text`, `sold_for bigint`, `status text`, `game_build text` |
| `hq_work_order_lines` | child of the order, same sync | `order_id`, `material_id text`, `qty numeric(10,2)` |
| `hq_work_order_crew` | child | `order_id`, `member_id`, `user_id uuid null` (friend) / `guest_name text`, `role text`, `shares numeric(6,2)`, `paid bool` |
| `hq_work_order_expenses` | child | `order_id`, `label`, `amount bigint`, `claimant_member_id` |

Money is **`bigint`** (Regolith hit overflow past 2 billion aUEC). RLS: `owner = auth.uid()` for all four, caps per user.

**Shared crews (stage S3)** — a friend sees the order and their own payout: RPC-only tables (`sc_mining_sessions`,
`sc_session_members`) like `sc_groups`: RLS on, no client grants, `SECURITY DEFINER` RPCs `share_work_order(order, friend_ids)`,
`list_shared_work_orders()`, `mark_payout_received(order)`; block- and suspension-aware like real groups. Polling or a
broadcast channel, since select-based realtime is ruled out by the RPC-only model.

**Edge functions:** none for S2. Prices and bonuses: extend the existing `commodity-prices` proxy (UEX `commodities_prices`
is already proxied) and add `refineries_audits` / `refineries_yields` to the `uex-proxy` allow-list. Always show `updatedAt`.

## 4. Game data: what we need and where it lives

| Need | Source | State today |
|---|---|---|
| Mining lasers, modules | `WeaponMining` · `SEntityComponentMiningLaserParams` (`mining.*`), `MiningModifier` | **extracted** (`dataforge_extract.py:4254-4351`) |
| Salvage heads / controller | `SalvageHead`, `SCItemSalvageControllerParams` (`salvage.*`) | **extracted** (`:4264-4384`) |
| Ores, gems, salvage materials | `records/ResourceType` (206), `MineableElement` (46), `CommoditySubtype` (247) | **raw dump only**, no typed projection |
| Refining methods | `records/RefiningProcess` (9 records = the nine methods) | **raw dump only**, fields unverified |
| Rock composition | `MineableComposition` (249), `HarvestablePreset` | raw; location mapping not extractable since 4.0 (crowd) |
| Sale prices | UEX via `supabase/functions/commodity-prices` | **live proxy exists**, no UI consumer yet |
| Station bonuses, fees | UEX refinery audits / crowd reports | not wired |
| Refinery job done | desktop game-log event `refinery.complete` (`docs/contracts/hq-live.md`) | consumed by HQ live; can set `status = ready` |

The explorer's **Data sources** tab shows the same list in the UI.

## 5. Path to production

1. **Probe** (S): run a probe over `records/RefiningProcess`, `ResourceType`, `MineableElement` on the current Data.p4k;
   check whether yield/cost/time fields are populated.
2. **Uploader projection** (M): typed `mining_materials` and `refining_methods` kinds + schema bump (as v8 did), ingest in
   `process-p4k`, public read like the rest of the Codex. Replace `MINING_MATERIALS` / `REFINING_METHODS`.
3. **Prices** (S): wire `commodity-prices` into the explorer and the order estimate; price-age label.
4. **Work orders in Supabase** (M): the four owner-private tables + sync service replacing `MiningProtoStore`; analytics
   events (`work_order_created`, `work_order_sold`, `work_order_paid`) in the catalogue; errors via `toErrorKey`.
5. **Timer from the game** (S): `refinery.complete` → matching open order → `ready` + notification.
6. **Shared crews** (L): RPC-only session tables, friend view of "my payouts", read-only share link.
7. **Later** (L): scouting log + crowd stats (research S4), OCR capture of refinery terminals.

## 6. Open decisions (with recommendation)

| # | Decision | Options | Recommendation |
|---|---|---|---|
| 1 | Where the orders live | own HQ sub-page (this prototype) · inside an Einsatz · both | **Own page, optionally linked to an Einsatz** (`einsatz_id`). A mining run is often spontaneous; forcing an Einsatz first adds a step. |
| 2 | Shared crews in v1? | owner-only (friends are name copies) · shared with friends | **Owner-only first** (S2), share in a second step. The payout sheet copy covers 80 % of "tell the crew". |
| 3 | Default split | equal · by role · custom | **Equal** as default (simplest, fairest-looking), role weights editable later per org. |
| 4 | Role weights | fixed (prototype) · per user · per group | **Per user, fixed defaults**; per group once groups own orders. |
| 5 | Refinery fee | auto (sample from method) · typed from the terminal | **Typed**, prefilled from the estimate — fees drift by patch, the terminal is the truth. Same for run time (already so). |
| 6 | Guests without an account | allow · friends only | **Allow** — many crews include people without Verse Companion. |
| 7 | Where the reference lives | Codex kind · Codex tool page (prototype) · HQ | **Codex tool page** now; a Codex kind (`/codex/material/<id>`) once materials are projected, linked from blueprints. |
| 8 | Naming | "Crew-Aufträge" · "Bergbau" · "Work orders" | **"Crew-Aufträge"** — covers mining and salvage, avoids Regolith's terms. |

## 7. Effort

| Step | Effort |
|---|---|
| Prototype → production UI (tests, analytics, a11y pass, i18n review) | S–M |
| Probe + uploader projection + Codex ingest | M |
| Owner-private tables, RLS, sync service | M |
| Prices + bonuses via UEX | S |
| Game-log timer | S |
| Shared crews (RPCs, friend view) | L |

S2 (private work orders with real materials and prices) is about **2–3 focused sessions**; shared crews another 2–3.

## 8. Design-system notes

New / off-catalogue on this branch:

- `ds-new: sample-data tag` (`mining-proto.ui.ts`) — dashed warning-tone pill; StarUI has no "provisional data" marker.
- `ds-ok: rarity dots` (6px non-text mark) in the reference.
- `ds-ok: native checkbox` tinted with `accent-color` in the payout table; StarUI has no styled checkbox yet.
- Status pill, kind glyph tile, KPI tiles, numbered section heading and the status stepper are local to the prototype
  (built from tokens, radius 4/8/pill, text ≥ 13px, 4px steps). Candidates for StarUI if production keeps them:
  status pill and stepper.

## 9. Screenshots

`assets/polish-run-20261129/mining-proto-<n>-<desktop|phone>.png`:
1 list (open) · 2 list (paid out) · 3 empty list · 4 new order (ship, default) · 5 new order filled (crew, two
materials, expense, split by role) · 6 new order (salvage, no refinery) · 7 detail ship refining (timer) · 8 detail
salvage sold (payout ticks) · 9 detail ROC paid out · 10 record-sale prompt · 11 refinery reference (calculator +
materials) · 12 methods · 13 stations · 14 data sources.
