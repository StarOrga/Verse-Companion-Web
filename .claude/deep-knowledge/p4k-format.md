# P4K Format Notes

Star Citizen's `Data.p4k` is a modified CryEngine PAK — internally a ZIP container with custom encryption on some entries.

## What the upload pipeline does today (MVP)

`process-p4k` (Supabase edge function) downloads the **first 64 KB** of the uploaded blob and runs:

1. **Magic check** — `PK\x03\x04` for ZIP local-file-header, or `CrCh` / `CrPk` for older CryEngine variants.
2. **Header version** — read at offset 4 (little-endian uint16).
3. **Entry count estimate** — counts the `PK\x03\x04` signature occurrences in the first 64 KB. This is a lower bound (a real Data.p4k has tens of thousands of entries; the central directory is at the end of the file).
4. **Channel + version hint** — comes from the filename (regex in `src/app/p4k/p4k.service.ts`):
   - `(live|ptu|eptu|tech-preview)` token before/after a separator → channel
   - `\d+\.\d+(\.\d+)?` → version (e.g. `3.24.1`, `4.0_eptu`)

The result row in `p4k_uploads.result` looks like:

```json
{
  "magicOk": true,
  "magic": "PK",
  "headerVersion": 20,
  "estimatedEntries": 412,
  "fileSizeBytes": 80523776,
  "channelHint": "live",
  "versionHint": "3.24.1",
  "notes": ["ZIP local-file-header version = 20"],
  "parsedAt": "2026-05-17T..."
}
```

## What we explicitly do NOT do (yet)

- **Full ZIP central-directory parsing.** Would need the last 64KB + size of central directory. Add when phase flips to beta.
- **Decryption** of CryEngine-encrypted entries. The encryption key has been reverse-engineered by the SC community for read-only inspection but is not redistributed here.
- **Manifest.xml extraction.** Phase 2 goal — once we have central-directory parsing.
- **Ship/weapon catalog ingestion.** Phase 3 goal — feeds the loadout planner (erkul-style).

## File size limits

- Frontend cap: `environment.storage.maxP4kSizeMb = 200`. Production Data.p4k is ~150 GB — out of scope. We currently only accept slices/extracts.
- Storage bucket cap: 300 MB (`file_size_limit = 314572800` in migration `00002`). Upload above this hits a Supabase 413.

## FPS equipment + shop data (audited 2026-07-26 against the LIVE archive)

Findings worth not re-deriving — all measured, not assumed:

- **Wearables** are `EntityClassDefinition` records whose
  `SAttachableComponentParams.AttachDef.Type` is `Char_Armor_{Helmet,Torso,Arms,
  Legs,Undersuit,Backpack}`, `Char_Clothing_{Torso_0..2,Legs,Feet,Hat,Hands,
  Backpack}` or `Suit`. `SubType` carries the weight class (`Light`/`Medium`/
  `Heavy`), NOT the slot. `Char_Body`, `Char_Head*` and `Char_Accessory_Head` are
  creature/cosmetic, not player gear.
- **`record_to_dict` does not follow record references** at any `max_depth` — it
  emits `{_RecordId_, _RecordName_, _RecordPath_}` stubs. This is the trap behind
  the armour stat block: `SCItemSuitArmorParams.damageResistance` is a reference
  to a `DamageResistanceMacro` (only 12 macros back all 2298 armour pieces), and
  carry capacity sits behind an `InventoryContainer` reference. The generic
  `_component_stats()` dump therefore yields the macro's *name*
  (`damageResistance._RecordName_ = "DamageResistanceMacro.LightArmor"`) but none
  of the actual per-channel multipliers; `protectedBodyParts` is a list of
  references and is dropped entirely. Resolving those needs an explicit second
  `record_by_id` hop — worth caching, since a dozen macros are shared by
  thousands of items. **Still open as of #273** (see issue for the follow-up).
  The multipliers, once resolved, are the share of damage that GETS THROUGH
  (lower = better), so a UI must invert them.
- **Shop / price data is NOT in the P4K.** `SCItemPurchasableParams` carries no
  price, and the `Data/Scripts/ShopInventories/Inv_*.json` files that do carry
  `BuyPrice` use a pre-4.0 id space (0 of 6317 ids resolve against `Game2.dcb`).
  Don't build a "where to buy" feature on datamining.
- **Crafting is in the P4K**, under `CraftingBlueprintRecord.blueprint.*` — see
  `docs/concepts/codex-extraction-output.md` §0b for the exact nesting.

## Ship default loadouts (verified 2026-07-31 against LIVE 4.9.0)

There is **no separate loadout record** to chase — the trap is subtler, and it
cost us a whole "ships look unarmed" gap. `SEntityComponentDefaultLoadoutParams
.loadout.entries` holds `SItemPortLoadoutEntryParams`, and each one names its
item in **one of two** ways:

| field | count (top-level, all 314 catalog ships) |
| --- | --- |
| `entityClassName` — a bare class-name string | 13 346 |
| `entityClassReference` — a record ref, with `entityClassName` `""` | 10 972 |

All 16 859 references in the ship set point at an `EntityClassDefinition`, so
`_RecordName_` minus its type prefix is the class name the codex joins on.

Entries also **nest**: `entry.loadout` is a further loadout node carrying the
sub-items of the item just installed (10 209 sub-entries, max depth 2). A gun
mount is what bolts to the hull; the gun sits one level down —
`hardpoint_weapon_top_left` → `Mount_Gimbal_S3` → `hardpoint_class_2` →
`KLWE_LaserRepeater_S3`. The sub-port name is a port of the OCCUPANT itself
(9 168 of 9 317 match the occupant's own `itemPorts`), which is the join that
lets a consumer pair a mount with what it carries.

`sc_extract/dataforge_extract.py::_loadout_entries` reads both forms and the
nesting. `Data/Scripts/Loadouts/Vehicles/` (13 files) is a red herring — no
player ship's armament is there.

## Power / energy per module — the resource network (schema 3)

Every powered item's energy numbers live in `ItemResourceComponentParams`, but
**not** where a generic dump finds them: they sit inside `states[]` and its
nested `deltas[]`, and both are **lists**, which the extractor's generic
depth-2 flatten drops entirely. A pre-schema-3 build therefore ships that
struct looking populated — `isRelay`, `defaultPriority`, `selfRepair.*` — while
carrying *zero* power values. That is the single most misleading shape in this
data set: the group is present, so "does the item have resource data?" answers
yes and every actual number still reads `null`.

`dataforge_extract.py::_add_resource_network` (schema 3, PR #523) projects the
lists into flat, **state-prefixed** keys — `online.power.consumeSegments`,
`online.power.generateSegments`, `online.power.minFraction`,
`online.coolant.{consume,generate}`, `online.em.nominal`, `online.ir.nominal`,
plus `stateNames` — and the web app reads the prefixed form **only**, with no
bare-key fallback (`test_resource_stats_contract.py` is the tripwire).

Consequences worth not re-deriving:

- A cooler's cooling rate and a power plant's output are **not** missing from
  the game files, as older comments in `codex-equipped-stats.ts` claimed. They
  are `online.coolant.generate` / `online.power.generateSegments` and appear the
  moment a build is extracted at schema 3.
- Components draw whole `SPowerSegmentResourceUnit` segments; weapons draw
  fractional `SStandardResourceUnit` power. **4/3 standard units = 1 segment**
  (`STANDARD_UNITS_PER_SEGMENT` in `codex.types.ts`) — the one conversion that
  puts a repeater and a cooler on a comparable scale.
- Nothing in the app can backfill this. `codex_builds.schema_version` is written
  by the uploader that produced the extract, so per-module energy stays blank
  until the admin re-runs the data uploader. Checked 2026-09-08: the `is_current`
  LIVE 4.10.0 build was extracted with tool 0.25.3 at schema **2**, ~5 h before
  #523 merged — which is why the energy dock reports `reExtractPending`.

## Weapon → round link (schema 6, verified 2026-09-18 against LIVE 4.10)

`SCItemWeaponComponentParams.ammoContainerRecord` is **null on every ship
weapon** — all ship guns, rocket pods, beams and all 188 countermeasure
launchers — and there is no `<launcher>_AMMO` naming convention. Two prior
readers waited on that field; it is the wrong one. The round a ship weapon
fires sits on the weapon entity's **own** component:

```
EntityClassDefinition.<weapon>.Components[_Type_ == "SAmmoContainerComponentParams"]
  .ammoParamsRecord  → { _RecordId_, _RecordName_: "AmmoParams.<class>", _RecordPath_ }
  .maxAmmoCount      → magazine (48 flares / 5 chaff on a Nomad; a literal 0 on
                        energy weapons, int32 max on salvage heads)
```

FPS weapons are the one family that does use `ammoContainerRecord`: it points
at a separate magazine entity, whose own `SAmmoContainerComponentParams`
carries the same fields (second hop, `_weapon_ammo_link`). Coverage on the
probe: 188/188 launchers (only five rounds exist: BEHR_Flare, TALN_Chaff,
JOKR_Flare, JOKR_Chaff, NOVA_Chaff), 195/196 ship guns + rocket pods — 50 of
them with a round NOT named `<class>_AMMO` (bespoke turrets, PDCs, `RPOD_*`
rocket pods, Idris/LowPoly variants) that the convention silently missed —
390/395 FPS weapons (binoculars carry none), every tractor / towing / salvage
beam (placeholder rounds: `VehicleBullets`, a rifle laser bolt — the web
ignores the salvage head's). Never resolved: mining lasers (no container) and
`BEHR_JavelinBallisticCannon_S7_LowPoly` (container without a round).

Emitted as `weaponParams.ammoClassName` / `ammoGuid` / `ammoCapacity`;
`tests/test_weapon_ammo_link.py` + `tests/fixtures/live_weapon_ammo_links.json`
pin the live shapes. The web (`ammoClassNameFor`) prefers the explicit name
and keeps the `<class>_AMMO` convention only for builds below schema 6.

## Ivo geometry chunks — hardpoint positions (reverse-engineered 2026-07-26)

`scdatatools` 1.0.4 cannot parse SC 4.x Ivo *geometry* chunks, so
`sc_extract/geometry.py` reads them directly. Verified layout (`#ivo` v0x900:
16-byte file header, then a 16-byte-per-chunk header table of `type u32`,
`version u32`, `offset u64`; a chunk runs to the next chunk's offset):

| chunk type   | what it holds | how it is read |
| ------------ | ------------- | -------------- |
| `0x92914444` | AABB (ship L/W/H) | first plausible `(min,max)` float-triple pair, byte offset 24 |
| `0xc201973c` | NAME table (fallback only) | `count` at 0, 16-byte entries at 48 (`crc32(name)` … `u16 node_index`), then a NUL-separated string blob; a name belongs to a node when its CRC-32 is in the table. **On LIVE 4.x this chunk is v0x901 and the last u16 is no longer the node index** (`0xffff` / unrelated values — 1 of 273 Gladius names resolved) |
| `0x70697fda` | NODE table + node names | count in the 2nd u32, records from offset **64** at a **208-byte** stride, each starting with two row-major `Matrix34` (model-space, then parent-relative). Header u32 `[3]` = count of a u16 index list, `[4]` = mesh-subset count (u16 each), `[5]` = string-table size; after the records come those two u16 lists, then **one NUL-terminated name per node in node order** — the authoritative name source on LIVE 4.x (#643) |

Verified against `AEGS_Gladius` (273/273 names resolved) and
`DRAK_Cutlass_Black` (209/209); every rotation block orthonormal. Until #643
(uploader 0.48.0) the names came from the CRC table only, so on LIVE 4.x every
ship's `hardpointTransforms` — and every `codex_silhouettes` anchor — was
empty; a full LIVE 4.10 extract now resolves transforms for 348/349 ships. Both readers
self-validate (the node walk re-derives the stride by requiring EVERY rotation
block to be orthonormal) and return nothing rather than a fabricated coordinate.

This is the **only** place a hardpoint's position on the hull exists — the
DataCore stores just the helper node's NAME
(`SItemPortDef.AttachmentImplementation.Helper.Helper.Name`) plus a relative
offset. `sc_extract/hardpoints.py` joins the two by **exact** node-name match
(helper name, else the port name itself); a near-miss yields no position.
Since #794 (uploader 0.61.0) the helper match also applies that offset
(`AttachmentImplementation.Helper.Helper.Offset.Position`, rotated into the
helper node's frame): many container ports attach to the hull ROOT node (at
the origin) and carry their real position only there — before, 95 Idris-P
transforms sat at 0/0/0. On ship hulls a match that still lands on the origin
is rejected (`reject_origin`) and named in the run's `hardpoints:` warn line;
sub-entity placement (`assets3d/entity.py`) keeps origin matches, since a gun
on its turret's pivot is legitimately at the local origin.
Coordinates are metres in the hull mesh's model space, CryEngine axes
(`+X` starboard, `+Y` nose, `+Z` up), never rescaled.

Opening `Data.p4k` costs ~24 s and reading/decompressing `Data/Game2.dcb`
(330 MB) another ~2 min; cache the raw `.dcb` bytes to disk when iterating on
extraction logic instead of re-reading the archive.

## Top-down silhouettes from the hull mesh (2026-09-20, Holotable ship view)

`data-uploader/python/sc_extract/silhouette_export.py` + `silhouette.py` turn
the raw hull (`.cga` + its `.cgam` geometry) of every ship, weapon, component
and armour entity listed in the extract manifest into one normalised outline:
cgf-converter → glTF (**Y-up** — rotate `(x, y, z) → (x, −z, y)` to get back to
Cry `+X` starboard / `+Y` nose / `+Z` up before projecting, otherwise you get a
front cross-section), drop Z, rasterise at 1024 px, keep every component
≥ 64 px² as its own subpath (nacelles on thin struts), reverse the winding of
holes, Chaikin ×2, Douglas-Peucker with tolerance
`max(0.15 m, 0.3 % of span, 1.5 px)` (an absolute 0.15 m blew the 200k-char
path cap on capital ships), then centre into a 1000-unit viewBox. Hardpoint
anchors go through the **same** min/scale/offset as the path (% of the
viewBox — the `hardpointFrame` AABB from `geometry.py` is a different box).
Cache key = sha of `.cga` + `.cgam` + the tuning constants. Output contract:
`docs/concepts/2026-09-20-codex-schiffsansicht-cinematisch-build/wave0-research.md`
§C1; landing table `codex_silhouettes` (see `supabase.md`). **Not yet run
against a LIVE archive** as of the ship — the first real run is a hand-off.

## Ship interiors — rooms per deck from the object containers (#797, verified 2026-10-25 on LIVE 4.x)

- `VehicleComponentParams.objectContainers[]` lists the interior socpaks
  (`objectcontainers/ships/anvl/carrack/{front,middle,rear}.socpak`) with an
  `Offset` QuatT in the ship frame (Ang3 rotation in degrees — the Hammerhead
  `tail.socpak` sits at z −180°). Entry names are hull sections, not decks.
- A socpak is a ZIP whose **local headers use `\`** while the central directory
  uses `/`: `zipfile.read` raises "File name in directory … and header …
  differ" — read entries from the local header (`ship_rooms.read_zip_entry`).
- `<name>_editor.xml` has names + GUIDs only (no positions); the `.lyr` layer
  files are not in the P4K. The data is in `<name>.soc` (CrCh chunk file): one
  chunk is a CryXmlB `<Entities>` document with full entity XML.
- Rooms: `Room_RN` entities, `EntityComponentRoom@roomName` (loc key, often
  `@procedural_text_null`) and `@interiorMapSection` = the deck record of #796.
  **GUID byte order differs** from DataForge record ids
  (`649bcee0-2974-4755-b033-a7d5249eb419` soc = record
  `29744755-cee0-649b-19b4-9e24d5a733b0`) — `ship_rooms.cry_guid_to_record_id`.
- Room volumes: `GenericShape` (`VA_*`) entities whose `AreaComponent` links the
  room GUID; segments `Shape` (polygon + Height), `Box`, `Trimesh`. Entity
  `Rotate` is **w,x,y,z**. `AreaShape` entities belong to audio, not rooms.
- Coverage on LIVE: ~40 deck ships carry rooms. 890 Jump, Starfarer (base),
  Retaliator, Redeemer, Starlifter and Vulture have rooms in their top-level
  `.soc`s, but **none** sets `interiorMapSection` (probed 2026-10-25), so they
  map to no deck. A single-deck ship (Prospector) takes them anyway. Rejected
  fallbacks, measured against the ~900 sectioned rooms: floor-height breaks
  hit the real deck ~60 % (sections are zones, not levels — Hammerhead 3/47),
  neighbours within ±0.5 m only ~95 % even when unanimous, and position
  matching against a sectioned sibling hull (Starfarer ↔ Gemini) finds 4/48
  rooms within 0.5 m.
- **Level vote with hull-family references (uploader, ships revision 12,
  probe 2026-11-10).** The Starlancer MAX authors no section on any of its 24
  rooms, the TAC on the same `Starlancer_Deck_1/_2` set authors 9 — so a ship
  borrows the sectioned rooms of every vehicle `sections_for_class` maps to
  its deck set. An unsectioned room takes the deck the reference rooms within
  0.5 m of its floor agree on, vetoed when the references within 0.3 m of its
  entity origin agree on another deck; a room without a volume uses the
  origin alone. Leave-one-out over 333 sectioned rooms: 188 decided, 96.3 %
  right (floor alone 93 %, the misses are Hammerhead/Gemini zone sections,
  lifts and stairwells). Requiring both votes is 98.5 % on 135 but empties
  the MAX's lower deck (its origins sit 0.7 m off the TAC's). Families with
  no section anywhere (890 Jump, Retaliator, Redeemer, Starlifter, Vulture)
  still have nothing to vote with and stay on the fallback deck. Deck numbers
  are mostly bottom-up but not always (Reclaimer 2/3, Command Module 1/2), so
  clustering heights onto deck numbers without a reference is not safe.
- Room names: rooms without `roomName` carry nothing better. The
  `TileAttachmentParams@ItemPortName` `[…_Visarea]` token is the surrounding
  zone, not the room ("Toilet 1" → Foyer, "Room_RN_HangarFront" →
  Engineering) — it would mislabel; the web humanizes the entity name.
- **Fallback deck (uploader, ships revision 9).** Every room no deck takes is
  kept on one extra deck `{key: "unassigned", fallback: true}`, named by the
  uploader ("All rooms" when no room mapped, else "Other rooms"); a ship
  without deck records gets only that deck. The web app has no per-ship rule:
  it draws the fallback like any deck and leaves it out of deck-name lists.
  LIVE 2026-10-25: 307 of 360 ships get a plan (236 of them without authored
  decks, 21 with an "Other rooms" deck — Carrack 20, Gemini 15); reading the
  containers of every ship adds ~4 min to a full extract.

## Ship signature sources (#967, probed 2026-11-07 on LIVE 4.10.2)

- `SSCSignatureSystemParams` (Nomad, Cutlass Black, Gladius, Carrack) carries
  no idle or maximum EM/IR field. Its only values are
  `radarProperties.crossSectionParams.crossSection` (Vec3); `baseSignatureParams`
  and `emissionModifierParams` are null on those hulls.
- The only EM/IR numbers in the data are per component state:
  `ItemResourceComponentParams.states[].signatureParams.EMSignature|IRSignature`
  (`nominalSignature`, `decayRate`), already extracted as `<state>.em.nominal`.
  There is no game-side idle or maximum ship value. The owner decided (#967
  round 2, `model`) to compute them: `src/app/codex/codex-em-model.ts`.
- `em.nominal` / `ir.nominal` are the emission at FULL allocation (raw extract:
  Ecouter radar consumeSegments 5, minFraction 0.4, em 1800 = wiki 720–1,800
  over 2–5 segments; Maelstrom generateSegments 20, em 9900 = wiki 495/segment).
  `powerRanges.<band>.modifier` (0.7/0.85/1) is not an emission factor — the
  wiki's per-segment values are linear. `decayRate` is a transient, ignored.
- Model: item EM = nominal × assigned / full segments (flat for minFraction 1
  or no segment draw); reactor EM = Σ nominal × min(load, capacity)/capacity,
  load = Σ assigned consumer segments; IR alike (only coolers carry IR);
  × hull armor factor. Scenarios: idle (minimum = ⌈S × minFraction⌉, shield
  and quantum off), max (all full, shield on), quantum (shield off, drive on).
  Thrusters are left out (EM follows throttle). current (`emLoad`, the strip's
  EM/IR fact) = the same model at the strip's allocation: each item gets its
  column's allocated/demanded share of its full segments, cut columns off.
- Versus StarCitizenWiki (`scripts/em-model-compare.mts <extract>`): EM is
  −11 … −25 %, almost all of it the reactor cap (the wiki sums 495 × demanded
  segments without capping at capacity; Gladius demands 23.6 of 16) plus the
  per-group ceil of weapon units; the wiki's component EM already carries the
  armor factor. IR is +69 … +134 %: the wiki scales cooler IR with the coolant
  in use. The game data cannot drive that: the extractor already exports
  `<state>.coolant.consume`, and on LIVE 4.10.2 it is an explicit 0.0 on every
  ship shield (66/67), quantum drive (57/58), radar (66/68) and power plant
  (84/85); coolers only `coolant.generate` (16–65). The sole non-zero
  consumers are the VNCL Mauler set (power plant 29, shield 6, quantum 11) and
  a few outpost items. The wiki's coolant-in-use is its own derivation, so
  the model keeps cooler IR at its allocated segments (follow-up probed
  2026-11-07; no extractor change needed).
- Carrack (wiki API `vehicles/carrack`, which is 4.10.2, not 4.9): every item
  and its em matches our loadout walk. The whole ~12,300 gap is the reactor
  term — wiki `em_per_segment` 760 = 22,800 / `power.generation_segments` 30
  times `used_segments_shields` 43.2 = 32,832, ours 22,800 × 41.4 / 46 =
  20,518. Both sources give each Reliance generation 23 (46 total); where the
  wiki's ship-level 30 comes from is not in the game data either (probed on
  `ANVL_Carrack`, Gladius, Cutlass Black, Avenger Titan): the only ship-level
  power definition is `SItemPortContainerComponentParams.resourceNetworkPowerPools`
  (WeaponGun FixedPowerPool `poolSize` 8 on the Carrack, 4 on the Gladius;
  Shield `maxItemCount` 2; the other DynamicPowerPools unbounded) — it caps
  consumer pools, it states no generation. `EMPoolParams` is `overrideEmValue`
  0; no 30 outside unrelated fields. The wiki's own record also holds
  `cooling.generation_segments` 104 next to `power.generation_segments` 30, so
  the 30 is a wiki-side value; the model keeps the summed item generation. The wiki also
  counts weapon units as segments (8 × 0.9 = 7.2, ours 8 × 0.9 / (4/3)).
- Radars: no metre detection range; the one distance is
  `aimAssist.distanceMaxAssignment` (exported as `aimAssistRangeM`, shown as
  "Range (aim assist)").

## Verse locations — StarMapObject + system socpaks (#1194, verified 2026-11-21 on LIVE 4.10, #1195)

- `StarMapObjectType` records are **named by a GUID** (`StarMapObjectType.73efbf7b-…`);
  the readable type (`Planet`, `Outpost`, `Manmade_VisibleOnInteraction` …) is their
  `name` field. Reading the ref's record name gives the GUID (`sc_extract/starmap.py`
  `type_names`).
- The system nodes (`StantonSolarSystem` …) sit at `starmap/pu/<x>solarsystem.xml`, are
  `hideInStarmap`, and the stars have **no** parent. 18 of the 20 Stanton L-point records
  (`Stanton1_L1` …) are `hideInStarmap` on 4.10; most Pyro ones are visible.
- `Data/ObjectContainers/PU/system/<sys>/*.socpak`: `<sys>system.socpak` = system frame,
  `stanton1.socpak` … = body frame. Entity `Pos` agrees with its own
  `EntityComponentOrbit` (`OrbitalRadius` + `OrbitalAngle` around `parentGUID`).
- Lagrange rest stops, gateways and the Nyx stations are **not** in those socpaks: they
  sit in the container their opener entity names (`…/system/stanton/lagrangepoints/stanton1_l1.socpak`,
  `…/jumppoints/…`, Nyx ring segments), in the opener's frame — system pos = opener `Pos`
  + opener `Rotate` (w,x,y,z) × inner `Pos`. Pyro rest stops land within 7 cm of
  scunpacked that way. A container opened by several entities (`commarray.socpak`,
  derelict sets) is a template.
- The desktop catalog (scunpacked) has Calliope, Clio, Euterpe and Comm Array ST4-22
  **point-mirrored through microTech**; the socpak values match the in-game measurements
  (Valalol Star-Citizen-Navigation) to < 1 m. Its Stanton L-point stations are 1–13 Mm
  away from the socpak values (in-game check pending, see the #1195 PR).
- How to re-run: the extractor's own `extract_locations` headless with the Data
  Uploader's embedded Python (`resources/python/python.exe -I`, `sys.path` = the
  worktree's `data-uploader/python`), ~75 s including the 36 s archive open.

## Dismantle yield without a blueprint (#1225, probed 2026-12-10 on LIVE 4.10)

**The game files hold none.** Dismantling is one generic blueprint (`GlobalGenericDismantle`, efficiency 0.5,
15 s); the yield comes from the item's own fabrication blueprint and from nothing else. The other records that
name resources were checked over all 30,083 entities: `ResourceContainer` (cargo, fuel, undersuit EVA fuel),
`ItemResource*` (power network), `SCItemSalvageControllerParams` (hull scraping). `CraftingGlobalParams` only
blacklists six resources and two harvestables and names a default quality (500), no default yield. Items with
neither a blueprint nor a base variant that has one stay without a value: e.g. 167 of 514 personal weapons,
441 of 483 weapon attachments, 209 of 491 torso pieces.

## References

- CryEngine PAK overview: <https://wiki.starcitizenbase.com/wiki/Data.p4k>
- Star Citizen Tools — file format reverse-engineering: <https://wiki.starcitizen.tools>
- erkul.games does parsing client-side (uploads stay local). We chose server-side for now to simplify the first MVP — re-evaluate when file size becomes a constraint.
