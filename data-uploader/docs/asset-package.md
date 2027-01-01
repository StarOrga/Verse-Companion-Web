# 3D asset package (ships, ground vehicles, FPS weapons, ship items, armor)

A **ready-to-display** 3D package per entity, built at upload time by the
Python extractor (`data-uploader/python/sc_extract/assets3d/`). The web only
loads GLBs and shows/hides them — no geometry math, no name matching, no
second coordinate system.

```
root GLB (hull / weapon body) + shared part GLBs + optional interior GLB
                              + manifest (package.json) that places every part
```

## On disk (export `--out`)

| Path | What | Keyed by |
|---|---|---|
| `<ship_id>/models/<ship_id>_<paint>.glb` | hull — unchanged hull3d contract | ship |
| `_parts/<sha256>.glb` | one geometry-only part per distinct item mesh, shared by every entity | content sha256 |
| `_parts/index.json` | cache: geometry path → sha/bytes/bounds/error (`_format: part-geometry-v1`) | geometry path |
| `_interiors/<sha256>.glb` | optional interior layer (`--interior`) | content sha256 |
| `<ship_id>/package.json` | the manifest | ship |
| `_fps/<WeaponClassName>/package.json` | FPS weapon manifest (root = weapon body in `_parts/`) | weapon class |
| `_items/<ItemClassName>/package.json` | standalone ship-item manifest (root = the item's part in `_parts/`) | item class |
| `_armor/<ClassName>/package.json` | armor / clothing manifest (root = the body in `_parts/`) | armor class |

Uploaders (Wave 2) store blobs by sha256 and rewrite nothing: the manifest
already refers to every GLB by sha256 (`root.sha256`, `interior.sha256`,
`parts{sha}`, `placements[].partSha256`).

## Pipeline

| Stage | Module / entry point | Output (typed) |
|---|---|---|
| 1 EXTRACT | `datacore.DataCoreSource(df, reader)` — `.entity(cls)`, `.default_loadout(cls)`, `.helpers(geo)` | `EntityDef`, `LoadoutEntry` |
| 2 RESOLVE | `entity.resolve_entity(root, loadout, source, extra_ports=())` | `ResolvedPort` (CryEngine space, root-relative world matrix) |
| 3 EXPORT | `parts.PartStore(...).export(geometry_path, material_path)` / `package.export_parts(resolved, store)` | `PartRef` (sha256, bytes, bounds) |
| 4 ENRICH | `enrich.enrich(resolved, root, {geometry_path: sha})` | `Placement` rows (glTF space, groups, codex refs, port metadata) |
| 5 PACKAGE | `package.build_package(kind, root, loadout, source, store, root_glb, ...)` → `PackageResult`; `manifest.validate_manifest(m)`, `manifest.write_manifest(m, path)`; `package.check_locators(m, root_glb)` | `Manifest` |

Ship-only wiring lives in `assets3d/ships.py` (`vehicle_ports` — port
sizes/types from the vehicle implementation XML, `export_interior`,
`build_ship_package`). CLI: `python -m sc_extract.skin_export_app … --package
[--interior]`; the `done` event gains `ships[].package` (bytes, placements,
locator check) and a run-level `packages` summary (dedup ratio, cache hits).

### FPS weapons (`kind: "fps_weapon"`, `assets3d/fps.py`)

A personal weapon's `SGeometryResourceParams` points at a **`.cdf`**
(CharacterDefinition), not a `.cga`: skeleton `.chr` + `CA_SKIN` meshes (the
body) + `CA_BONE` `.cgf`s hung on bones. So:

| Piece | Source |
|---|---|
| root GLB (weapon body) | every `CA_SKIN` `.skin` (model space) + every `CA_BONE` mesh at bone × `RelPosition/RelRotation`, merged into ONE part by `PartStore.export_composite(cdf, …)` → `_parts/<sha>.glb`, cached under the `.cdf` path in `_parts/index.json`. Ammo/shell bindings (`…/ammo/`, `…/shells/`) are skipped. Single-mesh weapons (`.cga`/`.cgf`) use `PartStore.export`. |
| port helpers | the **bones** of the `.chr` (`#ivo` `CompiledBones` chunk `0xC2011111`, 68-byte records, world pose; `fps.bones_from_chr`) — `sight_attachment`, `magAttach`, `barrel_attachment`, `underbarrel_attachment`. The converter's `.skin` node tree only carries deforming bones, so it cannot supply them. |
| attachments | ordinary `.cgf` parts via `PartStore.export` — one GLB per attachment geometry, shared by every weapon (and every tint). Their origin is the attach point, so the bone transform places them directly. |
| ports | `SItemPortContainerComponentParams.Ports`, minus interaction helpers (`item_grab`: no types, size 0). Every slot is listed: the default attachment where the loadout has one, otherwise `itemClass: null`, `loadout: "empty"` with `port.types` (e.g. `WeaponAttachment.IronSight`), `minSize`/`maxSize`, flags. Compatible attachments are NOT pre-placed. |

Codex refs: `entity.className`/`guid` = `codex_weapons.class_name`/`guid`
(`weapon_class = 'FPS'`); an attachment placement's `itemClass`/`itemGuid` =
`codex_items.class_name`/`guid`, `itemType`/`itemSubType`/`itemSize` =
`codex_items.attach_type`/`sub_type`/`size` (e.g. `WeaponAttachment` /
`IronSight` / 3).

Which weapons (`fps.fps_weapon_classes`, default of `--fps`): records under
`scitem/weapons/fps_weapons/` (not `…/dev/`; melee/throwables/mines live in
sibling folders), class name passing the codex's `_is_catalog_entity`
(drops template/test/placeholder/AI/NPC tokens), `AttachDef.Type ==
WeaponPersonal`, body geometry present in the P4K. Tint/paint variants are
their own classes; their geometry dedups in `_parts`.

No locator cross-check for FPS (`locators: null`): the bones ARE the
placement source and the body GLB carries no independent locator set.

### Standalone ship items (`kind: "item"`, `assets3d/items.py`)

Components, ship weapons, missiles, racks and gimbals on their own (item
detail page). The root is the item's OWN part — `PartStore.export(item
geometry)`, i.e. the very `_parts/<sha>.glb` a ship package's placement for
that item references (`partSha256`), so nothing is stored twice and the web
links "docked in ship" ↔ item page via `partSha256` / `itemClass`; per-part
`bounds` (for hover highlight) sit in the ship manifest's `parts{}`.
Placements are the item's own ports (rack → missiles, gimbal → gun), same
enrichment as everywhere. They are filled from the ITEM's own default
loadout. Most racks and every gimbal on LIVE 4.x have none (the ship's loadout
fills them), so a standalone `Mount_Gimbal_S3` or `MRCK_S03_AEGS_Sabre_Firebird`
lists its ports as empty slots. Self-filled examples:
`MRCK_S05_BEHR_PDC_Missile_16_S1` (16 missiles) and `AEGS_Idris_K_Turret_Large`.
LIVE 4.x default set: 1356 items. FPS: 387 weapons pass the record rule and
360 of them have a convertible body (60 distinct bodies). The other 27 have a
`.cdf` without a skin or bone mesh and are skipped. Default set (`items.item_classes`): records under
`scitem/ships/`, `_is_catalog_entity`, `AttachDef.Type` in `items.ITEM_TYPES`
(WeaponGun, WeaponMining, WeaponDefensive, Turret, TurretBase,
MissileLauncher, Missile, Torpedo, Bomb, BombLauncher, Shield, PowerPlant,
Cooler, QuantumDrive, JumpDrive, Radar, QuantumInterdictionGenerator, EMP,
TractorBeam, TowingBeam, SalvageHead, MiningModifier), geometry present.

### Armor + clothing (`kind: "armor"`, `assets3d/armor.py`)

Personal armor and clothing take the FPS-weapon path: the entity's geometry is
a `.cdf` (skeleton `.chr` + `CA_SKIN` body meshes + `CA_BONE` pieces) or a plain
`.cga`/`.cgf`, built into ONE content-addressed part by
`fps.export_body` (`PartStore.export_composite`). Ports are the attachment slots
of the record (`is_attachment_port`), placed from the `.chr` bones; no locator
cross-check (`locators: null`).

Which pieces (`armor.armor_classes`, default of `--armor`): any item record
outside `scitem/ships|weapons|vehicles` and `…/dev/`, class name passing
`_is_catalog_entity`, `AttachDef.Type` starting with `Char_Armor_` (Helmet,
Torso, Arms, Legs, Undersuit, Backpack) or `Char_Clothing_`, geometry present in
the P4K, and a material the game draws: `invisible_{light,medium,heavy}_backpack`
hang a real backpack mesh on `visarea_nodraw.mtl`, so there is no model to build
and they are left out (`is_undrawn`; the other `invisible_*` pieces are drawn and
stay in). The record folder is deliberately not hard-wired: the type is the rule.
`entity.className` = `codex_items.class_name`. A piece whose `.cdf` has no
convertible mesh is skipped with a warning (same as the 27 FPS weapons).
Gendered/variant geometry: the first `SGeometryResourceParams` path is used.

Upload: `ingest-skins` accepts `kind: "armor"` (table `asset_packages`, check
widened in migration `20261029190000_uploader_kinds_widen.sql`). In the app the
FPS / item / armor builds are switches under settings -> "3D models"
(`pkgFps`, `pkgItems`, `pkgArmor`, off by default); main passes them to the
export as `--fps` / `--items` / `--armor`.

### Ground vehicles

A ground vehicle is a `ship` package like any ship: `ship_discovery.ref_from_hull`
accepts the spaceship root and the ground-vehicle roots
(`ship_discovery.VEHICLE_ROOTS`: `Data/Objects/Spaceships/Ships`,
`Data/Objects/GroundVehicles`, `Data/Objects/Vehicles`) and `ShipRef.root`
carries the root through the skin build manifest (`skins/_build_manifest.json`,
key `root`; absent = spaceships). The `ingest-skins` path is unchanged (ships
are keyed by class name). Paints/livery lookup is by the `<root>/<MFR>/<Folder>/`
shape; a ground vehicle without a base material is simply "barren" and listed as
skipped.

### Model renders (`renderImage`, feedback #402)

The catalog's only item art is `displayIcon` — the game's white 64×64 family
glyph. While a part is built (`PartStore._publish`), `sc_extract/model_render.py`
draws the RAW converter GLB once more — before `strip_to_geometry` drops its
materials — into a 256 px transparent WebP: orthographic three-quarter view,
Lambert shading, painter's algorithm in Pillow (no GPU, no new dependency).
Colours are each material's `baseColorFactor` where the converter wrote a real
one, otherwise the hull/glass/glow class colour; hidden materials are skipped.

| Path (`.sc-companion-extracts/model-renders/`, never swept — `cleanup.ts` `MODEL_RENDER_DIR`) | What |
|---|---|
| `<part sha256>.webp` | one render per distinct part, written on a cache MISS only |
| `index.json` | `{version, classes: {className: partSha256}}` — written after each `--fps` / `--items` / `--armor` kind; a class whose root has no render is dropped |

Rendering is on whenever any of `--fps` / `--items` / `--armor` is (settings →
"3D models", off by default). The NEXT catalog extract reads the index
(`model_render.RenderIndex`), copies each listed render into `previews/` as
`model_<sha20>.webp` and sets `payload.renderImage` (extract `schema_version`
7); it is uploaded by the same `preview` op as `previewImage`. The list files
(`ingest-catalog/_list-snapshots.ts`) carry it for weapon / component / item.
An item without a model, a failed conversion or a failed render simply has no
field; the web keeps its icon.

Known limits: no textures — the converter output references the `.mtl`'s
`.dds` maps but the part pipeline never extracts them, and the game's layered
HardSurface shader (wear masks, tint palettes) has no offline equivalent here;
so a render is the shaded model in its material colours, not a final in-game
picture. Parts already in the `_parts` cache are not re-rendered; the next
patch (which rebuilds the skins cache) fills them. Order: catalog runs before
the 3D stage, so renders from run N reach the site with run N+1's catalog.

### CLI

```
python -m sc_extract.skin_export_app --p4k … --out … --converter … \
    --fps [--weapon <class|glob> …] --items [--item <class|glob> …] \n    --armor [--armor-class <class|glob> …] [--max-packages N]
```

Ship flags are independent (`--ship`/`--manifest` may be omitted). `--max-packages`
caps each glob (or the whole kind when no filter is given). The `done` event
gains `fpsPackages` / `itemPackages` / `armorPackages`: `[{className, manifestPath (relative to
--out), bytes (manifest), rootSha256, rootBytes, partBytes, parts, placements,
withPart}]`; `packages` (dedup summary) counts every entity of the run.

Generic changes made for FPS (backwards compatible): `PartStore.export_composite`
+ `parts.merge_glbs` (multi-mesh part), `PartStore._publish` (shared tail of
`_build`), `datacore.port_types_with_subtypes` (port `types` now
`Type.SubType` — ships' DataCore ports gain subtypes too, matching the
vehicle-XML ports), manifest kinds `item` and `armor`.

## Manifest (`schemaVersion: 1`)

Canonical schema: `sc_extract/assets3d/manifest.schema.json`; typed mirror:
`sc_extract/assets3d/manifest.py` (`Manifest`, `Placement`, …); a test keeps
both in step.

| Field | Meaning |
|---|---|
| `kind` | `ship` \| `fps_weapon` \| `item` \| `armor` |
| `coordinateSystem` | always `gltf-y-up-metres` |
| `entity` | `{className, guid}` — DataCore class name + GUID: `codex_ships` / `codex_weapons` (FPS + ship guns) / `codex_components` / `codex_items` `.class_name` + `.guid` |
| `root` | `{sha256, bytes, bounds{min,max}}` or null |
| `interior` | `{sha256, bytes}` or null (lazy layer, same space as root) |
| `parts` | `{sha256: {bytes, geometryPath, bounds}}` — only parts this entity places |
| `placements[]` | every port, parents before children |

Placement: `id` (port path `a/b`, unique), `portName`, `helperName`,
`parentPort` (id or null), `group`
(`weapons|missiles|components|attachments|interior|other`), `itemClass`,
`itemGuid`, `itemType`, `itemSubType`, `itemSize`, `parentClass`
(`codex_item_ports.parent_class_name`), `port` (`{minSize, maxSize, types,
flags, editable}` or null — `types` is the compatible set, `Type.SubType` per accepted
subtype, e.g. `WeaponAttachment.IronSight`), `loadout`
(`default` \| `empty`), `partSha256` (or null), `position` `[x,y,z]`,
`rotation` `[x,y,z,w]` (both null = not placeable).

**Transforms are absolute** (root-relative, every parent already composed).
A viewer puts each part GLB under the root with `position`/`rotation` as-is —
it must NOT nest it under its parent placement. `parentPort` is for
show/hide cascades and labels only.

## Coordinates

Everything after EXTRACT works in glTF space. Helper transforms come from
`DataCoreSource.helpers(geometry_path)`: first the `.cga` chunk scan
(`geometry.helpers_from_cga_bytes`, CryEngine `+Z`-up, converted
`(x, y, z) → (x, z, −y)` in `assets3d/transforms.py`), and — because on LIVE
4.x that scan finds no nodes for ships or items — otherwise the node tree of
the cgf-converter output (`PartStore.helpers`, cached per geometry path in
`_parts/index.json`). That tree is what the published GLBs are built from, so
part origins and placements share one space by construction.

Every build checks root-level placements against the hull GLB's own locators
(`scenes[].extras.hardpoints`, written by hull3d from its separate conversion):
they must coincide within 1 cm (`package.check_locators`, reported per ship).
LIVE 4.x: Gladius 61, Cutlass Black 113, Arrow 57 locators, max error 0.1 mm.

## Upload (Wave 2b)

Code: `src/main/asset-package-ingest.ts` (transport), `src/lib/asset-package.ts`
(planning, retry, concurrency), edge function `ingest-skins` actions
`package_sign` / `package_commit` (`supabase/functions/ingest-skins/_packages.ts`).
`skin_export_app` is always spawned with `--package --interior`; `--fps` only
when the request sets `fps` (off until the extractor flag is on the release).

R2 keys (under `ship-skins/`): `_parts/<sha>.glb`, `_interiors/<sha>.glb`,
`_manifests/<sha256 of the manifest bytes>.json`; a ship's hull stays in
`_hulls/<sha>.glb` (hull flow, uploaded before its package). Manifests are plain
JSON: the Worker streams R2 bytes as stored and a presigned PUT does not carry a
`Content-Encoding`, so compression is left to the edge.

Per entity: skip when `.package-uploaded` holds the manifest sha, or when the
server says `unchanged` (the `asset_packages` row already names it); otherwise
`package_sign` (<= 200 objects, hex sha256 + exact bytes, per-kind size limits)
-> `exists` objects are not PUT, the rest go with 4 parallel PUTs and 3 retries
(500 ms, 1 s, 2 s) -> `package_commit`, which re-reads the manifest, checks its
hash, derives every column from it and verifies each object it names is stored
at the declared size (409 `package_object_missing` / `_size_mismatch` /
`manifest_*`). `known` shares stored shas across entities of one run. Needs
uploader >= 0.41.0 (426 otherwise) and R2 mode (501 `r2_required`). FPS
packages are picked up from `<out>/_fps/<className>/package.json`.

A package that fails (or that a closed cost gate stopped) never fails its ship,
but the run ends as a warning and the hulls are not recorded in the ledger
(`skinUploadComplete`, `src/lib/skin-upload-summary.ts`): the next run retries it.
The same holds for ships the build itself lost (`failed_ships` in the result of
`skin_export_app`; a ship without a hull mesh is not one of them) and for packages
whose build raised (`failed_packages`, and `package.failed` on a ship; a ship
without a DataCore entity has no package and is not one of them).

Automatic runs try an incomplete part (`hulls`, `silhouettes`) three times per game
build and uploader version (`src/lib/retry-limit.ts`, `userData/auto-attempts.json`).
After that they leave it out, name what failed, and the extract may be cleaned up.
A run the operator starts always tries everything. Only a failed build and a
final refusal (a 4xx other than 401, 403, 408, 429, or the 501 of a server without R2,
`src/lib/http-refusal.ts`) are an attempt: a failed download, the network, a 5xx, the
sign-in or a closed cost gate keep the part open without counting, also next to a failed
build. Next to a refusal they only do so when more parts wait than were refused
(`skinsOutcome`): one 5xx must not hide the refusal, an outage must not use up attempts.
A package whose part file is gone or damaged on disk is marked (`package.retry`), built
again by the next run, and counts too. The extract stays until both parts landed or were given up.
An outline the converter is known not to produce (`final` in `silhouettes/skips.json`)
and a ship without hardpoint anchors keep nothing open.
A converter that gets on slowly next to a busy PC is no timeout: its limit counts CPU time,
and the clock only ends one that stands still or runs for an hour (`converter_run.py`).
A tool timeout, a full disk or a locked file is never cached as "has no geometry":
the hull (`retry` in skins.json) or package (`package.retry` next to package.json)
is built again within that limit. Until then neither is uploaded: the complete one on
the server stays. A failure of the converter itself is remembered (same inputs, same
result) and reported as `withheld_ships` / `withheld_packages`: named on every run, but
no attempt, and nothing stays open for it. The package is not uploaded. Of the ship only
the paint icons go up, with `keep_model: true`: `ingest-skins` then leaves the live model
alone. Sign echoes the flag; without the echo (an older deployed function, which would
drop the model) nothing of the ship is sent. What fails on this PC before the server is
asked (`src/lib/local-failure.ts`: a file gone, a hull that cannot be drawn) is an attempt.

Orphan parts after a manifest change are left in place (see storage.md).

## Policy

Geometry only — no CIG texture ever leaves the P4K (RSI Fankit FAQ);
`glb_materials.strip_to_geometry` raises instead of shipping a textured part.
Parts are optimized with simplify + meshopt like the hull.
