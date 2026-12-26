# HQ live contract (desktop <-> VC-Web)

Contract version: 4 (2026-12-22, adds `state.game`). This file exists in BOTH repos at
`docs/contracts/hq-live.md`. The VC-Web file is the master: edit it there, then mirror it into the
VC-App repo with `npm run contracts:sync` (byte-identical; `npm run contracts:check` reports drift).

Writer: VC-App `modules/desktop/src/hq-live-sync-service.js` with the user's VC
session token (PostgREST, RLS self-only). Reader: the web HQ (Jetzt, Bestand, Statistik).

## Opt-in

- `hq.liveSync.enabled` (default false): events + state. `hq.inventory.ocr.enabled`
  (default false): inventory writes. Independent. Off or signed out = no request.
- Tombstones on synced tables are `deleted_at timestamptz` (never a boolean).

## Tables written by the desktop

### `hq_live_events` PK (user_id, id)

| column | desktop writes | note |
|--------|----------------|------|
| user_id uuid | JWT `sub` | |
| id text | sha1 hex | rule below |
| type text | allowed type | list below |
| data jsonb | sanitized, **< 2 KB** (`pg_column_size < 2048`); desktop caps the JSON text at **1800 bytes** because the jsonb binary form can exceed its text | |
| at timestamptz | event time (ISO, UTC) | |
| applied jsonb null | only on `inventory.snapshot` | web owns it otherwise |
| undone bool | never | web owns it |
| synced_at | server default | |

Upsert: `POST ...?on_conflict=user_id,id` with
`Prefer: resolution=ignore-duplicates,return=minimal` - **never merge**; a resend must
not reset `applied` / `undone`.

**Event id:** `sha1( type + "|" + at + "|" + stableJson(data) )`, hex. `at` = ISO-8601 UTC
with milliseconds; `stableJson` = JSON with recursively sorted keys, no whitespace; `data`
is the sanitized object that is also stored (including `unitPrice`). Same log line -> same
id across restarts and re-reads.

**Allowed types** (`GAMELOG_EVENT_TYPES` minus `character.login`, `mobiglas.opened`,
`mobiglas.state`, plus `inventory.snapshot`): `session.joined`, `session.quit`,
`disconnect`, `hangar.ready`, `hangar.queue`, `restricted.entered/exited`,
`crime.crimestat_increased`, `crime.committed`, `crime.fined`, `crime.impounded`,
`contract.accepted/completed/failed/abandoned/objective`, `qt.target`, `qt.arrived`,
`injury`, `incapacitated`, `medbed.healed`, `vehicle.destroyed`,
`party.qt_to_you`, `party.calibration_started/complete`, `party.member_joined/left`,
`refinery.complete`, `armistice.entered/exited`, `monitored.down/restored/entered/exited`,
`shop.purchase`, `shop.purchase_failed`, `insurance.claim_requested/complete`,
`jurisdiction.changed`, `fuel.low`, `blueprint.received`, `mobiglas.app`,
`inventory.opened`, `inventory.snapshot`. Data shapes: VC-App `docs/features/gamelog.md`.

**Privacy filter:** keys `member`, `members`, `victim`, `player`, `playerName`,
`characterId`, `geid`, `handle` are removed, so party events carry only `{ key }`.
No chat. Strings <= 200 chars.

**Fields the web stats read:**

| type | fields |
|------|--------|
| `shop.purchase` | `kind` buy/sell, `price` = TOTAL line amount, `unitPrice` = price / quantity, `quantity`, `item`, `shop`, `result` |
| `contract.completed` | `name`, `missionId` |
| `incapacitated`, `crime.crimestat_increased`, `insurance.claim_complete`, `blueprint.received` | event existence (+ data as in gamelog.md) |
| `refinery.complete` | `count`, `location` |
| `crime.fined` | `amount` (aUEC, summed by Statistik and the logbook; a missing amount counts the fine, adds 0) |
| `fuel.low` | `fuel` hydrogen/quantum (Jetzt names the kind; any other value reads as plain fuel) |
| `hangar.queue` | `position`, `estimatedWaitSec` (Jetzt counts it down from the event), `key` (matched by `hangar.ready`) |
| `injury`, `medbed.healed`, `insurance.claim_requested` | event existence (logbook costs line) |
| `qt.arrived` | `ship` = class name of the vehicle that jumped (HQ Start insight "most quantum jumps in …"; a missing ship counts the jump, names none). `target` is an engine id and is not read as a place |
| `inventory.opened` | `location` = place id (HQ Start insight "inventory opened most often at …"; consecutive opens at one place within a session are one stay) |

**Used by the web / not used** (every allowed type; keep this list in step with the code):

| type | used by | not used - why |
|------|---------|----------------|
| `session.joined`, `session.quit`, `disconnect` | logbook session bounds, Jetzt "game live" | |
| `shop.purchase` | Statistik aUEC, logbook aUEC balance, Jetzt ticker | |
| `contract.completed` | Statistik missions, logbook, Jetzt ticker | |
| `contract.failed`, `contract.abandoned` | Statistik completion rate | |
| `contract.accepted`, `qt.target`, `restricted.*`, `armistice.*`, `monitored.*`, `jurisdiction.changed`, `hangar.ready`, `mobiglas.app` | Jetzt live strip / ticker | |
| `inventory.opened` | Jetzt live strip / ticker, HQ Start insight (place) | |
| `qt.arrived` | logbook jumps, Jetzt ticker, HQ Start insight (ship) | |
| `incapacitated`, `vehicle.destroyed`, `insurance.claim_complete` | Statistik deaths/claims, logbook losses | |
| `crime.crimestat_increased` | Statistik crimestat | |
| `crime.fined` | Statistik fines, logbook costs | |
| `fuel.low` | Statistik fuel warnings, Jetzt hint (10 min from the event, current session only) | |
| `injury`, `medbed.healed`, `insurance.claim_requested` | logbook costs | |
| `refinery.complete` | Statistik refinery, Jetzt ticker | |
| `blueprint.received` | Statistik blueprints, Jetzt | |
| `inventory.snapshot` | Bestand (snapshot + undo), Jetzt ticker | |
| `hangar.queue` | Jetzt hint until the `hangar.ready` with the same `key` (current session only) | |
| `crime.committed`, `crime.impounded` | | no surface yet; crimestat and fines cover the player-facing part |
| `contract.objective` | | too fine-grained for a tile; completion is what counts |
| `party.*` | | carries only `{ key }` after the privacy filter - nothing to show |
| `shop.purchase_failed` | | a failed buy changes no balance |

Price: the log's `client_price[...]` is sent as `price` and treated as the **total** of
the request (it is the amount the client displays and the server validates for the whole
`quantity`). This is not yet verified against a quantity > 1 purchase in a real log (the
fixtures use synthetic lines); if it turns out to be per unit, the desktop changes to
`price = unit * quantity` and the contract version is bumped.

**`inventory.snapshot`** (written by the OCR path): `data = { location, source: 'ocr',
item_count }`, `applied = { kind: 'snapshot', replaced: bool, previous: { snapshot: <hq_inventory_snapshots row>,
items: [<hq_inventory_items rows>] } | null }`. Undo = write `previous` back (`kind` lets the
web pick the undo handler).

### `hq_live_state` PK user_id

`state jsonb` (< 16 KB; desktop caps at 15 KB), `updated_at`. One row per user: the
sanitized `gamelog.state.changed` snapshot (location, jurisdiction, currentShip,
contracts, crimestat, lastQt, ...). Written at most once per 10 s, only when changed.
Upsert `on_conflict=user_id`, merge.

**Life sign (v2):** `state.presence = { gameRunning: bool, at: ISO-8601 UTC }`. The desktop checks
every 60 s, writes each time while the game runs and once when it stops. The web shows a location
as current only while `gameRunning` is true and `at` is younger than 3 minutes; a missing or stale
`presence` means no signal (app closed, crashed, or older than this contract).

The life sign outranks older session events: replay events are never published, so when the app
attaches to the log of a running game the `session.joined` never arrives and the previous session's
`session.quit` stays the newest session event. Only a `session.quit` / `disconnect` newer than
`presence.at` ends live, and so does `state.lastDisconnect` when its `at` is not before
`state.sessionStartedAt` and `recapConsumed` is not set (the client is back in the menu, the process
still runs).

**Game Telemetry (v4):** `state.game`, optional. The desktop sends it only while `hq.liveSync.enabled` AND
`gameConnection.share.enabled` are on. Missing = no information; `{ "live": false }` = released, but no connection
to the game, no values; `{ "live": true, ... }` = values. Fields, rounding and an example: VC-App
`docs/features/game-telemetry-web-contract.md`.

Reader: HQ Jetzt (`hq-live-game.util.ts`, `hq-now-game.component.ts`). It shows the values only while the life sign
above says the game runs, clamps every ratio to 0..1, drops a `null` or unreadable field on its own, ignores unknown
keys and prints an unknown word as plain text. `ship.name`, `place` and `place.armistice` replace the log's ship, place
and armistice zone while live. The block is never shared with friends or shown publicly.

**Recordings:** private bucket `game-telemetry-recordings`, object `<uid>/<recordingId>.vcrec`, at most 50 MB,
`application/octet-stream`, encrypted by the app. Owner folder only, approved accounts only, no admin read path, no
web surface. The player deletes them in the app; deleting the account removes the folder.

### `hq_inventory_snapshots` PK (user_id, location)

`location text, system text|null, source text, taken_at timestamptz, item_count int`. A new
snapshot replaces the old one (merge upsert). Desktop source value: `ocr`.

### `hq_inventory_items` PK (user_id, location, name)

`class_name text|null, name text, qty numeric, unit 'pcs'|'scu'`. Per location the desktop
upserts the new list first (names merged case-insensitively, qty summed), then deletes only
the old names that are not in it - never a delete-all-then-insert, so a failure in between
cannot empty the location.

`reservations jsonb` (web-only, default `[]`): `[{ amount, note, at }]`, part of `qty` earmarked
for someone or something ("Spieler X", "Verkauf"); available = `qty` minus their amounts. The
desktop never writes it: its upsert leaves the column alone, and a name it deletes takes its
reservations with it.

### `hq_inventory_stacks` PK (user_id, location, name, quality)

Quality split of an item row (VC-Web `docs/contracts/hq-inventory-quality.md`): `quality
smallint 1..1000, qty numeric > 0`, FK to the item row (on delete cascade). The desktop writes
stacks only for items whose parsed rows carried a quality, upsert `on_conflict=user_id,location,
name,quality`: deletes of vanished qualities and lowered amounts before the item upsert, new and
raised stacks after it, so `sum(stacks) <= item qty` holds at every step.

### Blueprint shelf (`hq_inventory_items` at `location = 'Blueprints'`)

Since contract version 3 the desktop also pushes its blueprint journal (`blueprint.journal.get`,
the app's own view scope: the active character, or every character with the aggregate toggle)
to the web Sammlung. Same opt-in as the events (`hq.liveSync.enabled`), same token, no snapshot
row and no event row.

- Row: `location 'Blueprints'`, `class_name` = the blueprint's codex class name (plain, no
  `blueprint:` prefix), `name` = the app's display name, `qty 1`, `unit 'pcs'`. Upsert
  `on_conflict=user_id,location,name` with `ignore-duplicates`.
- A class already on the shelf (any name, plain or `blueprint:<class>` ref) is not written
  again, so a mark made on the web keeps its row and label.
- Removal: only a class the desktop put there itself (local ledger per account) and that the
  player marked `MISSING` or `SOLD` by hand in the app. `UNKNOWN` never removes, and a web mark
  ("Ich habe diese") is never deleted by the desktop.
- When: on every `blueprint.journal.changed`, and once in full after sign-in, an account
  switch or turning the opt-in on. An unchanged plan writes nothing.
- The 400-items cap applies: the desktop adds at most up to 400 rows at `Blueprints` and logs
  the overflow.
- Live pickups keep their own path: `blueprint.received` events, applied by the web.

### `hq_replace_inventory(p_location, p_system, p_source, p_taken_at, p_items, p_event)`

One scan of a place in one transaction (migration `20261225190000`): event, snapshot row, items and
stacks, or nothing. The desktop calls it first and uses the single upserts above only while the
function is missing (HTTP 404, `PGRST202`).

- `p_items`: 1..400 of `{ name, class_name|null, qty, unit, stacks?: [{ quality, qty }] }`, names
  unique. An item without `stacks` keeps the stacks it has; kept items keep `reservations`.
- `p_event` (optional): `{ id, type, data, at }`. The function writes the event itself, with
  `applied` as described under `inventory.snapshot`; an id that exists already is left alone. A previous
  content past 64 KB is left out (`previous: null`, `previous_omitted: true`), so that scan has no undo.
- `p_taken_at` ahead of the server clock counts as now.
- Answer `{ "applied": true }`, or `{ "applied": false, "reason": "stale" }` when a newer scan of the
  place is stored: nothing was written, the caller drops the scan.
- `22023`, `23514` and `42501` are final refusals. An empty scan is refused and keeps its own path.

### `hq_ship_storage` (user_id, ship_ref, location, source, taken_at)

Upsert `on_conflict=user_id,ship_ref` merge. (All conflict targets were verified against the
web migration.)

## Limits and retention

- 20 000 events / user (oldest 500 pruned), 300 inventory locations, 400 items / location,
  500 ship storage rows. Desktop clamps items to 400 per location.
- Events are deleted after **90 days** (pg_cron on the web side).
- Batches: every 5 s or 50 events; state 1 / 10 s; backoff 15 s ... 15 min.

## Related contracts

- `docs/contracts/scc-app-event-progress.md` (event progress, location / Arena Commander mode, received rewards) extends
  this contract: same opt-in, same session token, same RLS-self-only rule, no new live table. It follows the same copy
  rule: the VC-Web file is the master and the VC-App copy is mirrored from it with `npm run contracts:sync`.
