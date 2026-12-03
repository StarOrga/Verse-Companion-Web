# Codex stats added in Etappe D (extract schema 9)

Armour resistances and carry capacity, ship shield resistances, weapon fire
modes, and the mining laser and mining module values. All new keys are
**additive**: no existing key was renamed or dropped, so an older web app
reads a schema-9 extract unchanged.

**No estimates.** A key is written only when the game record carries the
field. A channel, mode or modifier that the record leaves out stays absent,
never `0` or `1`. A build extracted before schema 9 has none of these keys.
The web app shows nothing there until the uploader has run again.

Storage: the uploader writes each entity JSON as the row's `payload` jsonb in
`codex_items` / `codex_components` / `codex_weapons` (bodies deduplicated in
`codex_payloads`, read through the views with the old names). No new
column and no migration.

Code: `python/sc_extract/dataforge_extract.py`. Tests:
`python/tests/test_etappe_d_stats.py`.

## Armour (`codex_items`, `attachType` `Char_Armor_*`)

`SCItemSuitArmorParams.damageResistance` and
`SCItemInventoryContainerComponentParams.containerParams` are record
references. The extractor resolves them once per GUID (`_record_value`).

| key (in `payload.stats.<struct>`) | unit | source |
| --- | --- | --- |
| `SCItemSuitArmorParams["resistance.<ch>.multiplier"]` | factor, share of damage that **gets through** (lower = better) | `DamageResistanceMacro.damageResistance.<Ch>Resistance.Multiplier` |
| `SCItemSuitArmorParams["resistance.<ch>.threshold"]` | damage points | `… .<Ch>Resistance.Threshold` |
| `SCItemInventoryContainerComponentParams["capacityScu"]` | SCU | `InventoryContainer.inventoryType.capacity` (`SMicroCargoUnit.microSCU` / `SCentiCargoUnit.centiSCU` / `SStandardCargoUnit.standardCargoUnits`) |
| `SCItemInventoryContainerComponentParams["capacityMicroScu"]` | µSCU (integer) | same as `capacityScu` |

`<ch>` is the `<X>Resistance` field name without `Resistance`, first letter
lower case: `physical`, `energy`, `distortion`, `thermal`, `biochemical`,
`stun`, plus any channel CIG adds. The capacity is never derived from the
container's `interiorDimensions` box.

## Ship shields (`codex_components`, kind `Shield`)

| key (in `payload.stats.SCItemShieldGeneratorParams`) | unit | source |
| --- | --- | --- |
| `resistance.<ch>.min` / `.max` | fraction 0..1 of the damage the shield ignores (negative = takes more) | `ShieldResistance[i].Min` / `.Max` |
| `absorption.<ch>.min` / `.max` | fraction 0..1 of the damage the shield takes on its HP | `ShieldAbsorption[i].Min` / `.Max` |

List index `i` → `<ch>` in `DamageInfo` order: 0 physical, 1 energy,
2 distortion, 3 thermal, 4 biochemical, 5 stun. A dict keyed by channel is
read too.

## Weapon fire modes (`codex_weapons`)

`payload.weaponParams.fireModes`: a list with one object per top-level entry of
`SCItemWeaponComponentParams.fireActions` whose concrete
`SWeaponActionFire<Variant>Params` leaf carries `fireRate`. Beams (mining,
tractor, salvage) are not modes. The existing `weaponParams.fireRate` pick is
unchanged.

| field | unit | source |
| --- | --- | --- |
| `mode` | `single` / `burst` / `rapid` … | `<Variant>` of the leaf `_Type_`, lower case (a charged shot is its leaf's mode plus `wrapper: "charged"`) |
| `name` | text | the action's `name` (e.g. `Burst`) |
| `nameKey` | loc key | `localisedName`, omitted for `@LOC_PLACEHOLDER` / `@LOC_INVALID` / `@LOC_EMPTY` |
| `wrapper` | `charged` / `sequence` / raw `_Type_` | top-level struct when it wraps the leaf |
| `charge` | object of seconds etc. | every numeric scalar of a `SWeaponActionFireChargedParams` wrapper |
| `fireRate` | rounds per minute | leaf `fireRate` |
| `shotCount` | rounds per burst | leaf `shotCount` |
| `cooldownTime` | s | leaf `cooldownTime` |
| `heatPerShot` | heat units | leaf `heatPerShot` |
| `spinUpTime` / `spinDownTime` | s | leaf |
| `pelletCount` | count | leaf `launchParams.pelletCount` |

## Mining lasers (`codex_weapons`, `attachType` `WeaponMining`)

Already present since schema 8 (`payload.weaponParams`): `mining.laserInstability`,
`mining.optimalChargeWindowSize`, `mining.optimalChargeWindowRate`,
`mining.catastrophicChargeWindowRate`, `mining.resistance`,
`mining.shatterDamage`, `mining.clusterFactor`, `mining.filter` (all percent,
signed), `mining.throttleMinimum` (0..1), `mining.throttleLerpSpeed`,
`mining.beamPower`, `mining.optimalRangeM`, `mining.maxRangeM` (m).

New in schema 9:

| key (in `payload.weaponParams`) | unit | source |
| --- | --- | --- |
| `mining.extractionPower` | beam power (energy DPS) | `fireActions[]` `SWeaponActionFireBeamParams` with `mannequinTag.tag == "tractor"`, `damagePerSecond.DamageEnergy` |
| `mining.extractionOptimalRangeM` | m | same beam, `fullDamageRange` |
| `mining.extractionMaxRangeM` | m | same beam, `zeroDamageRange` |
| `mining.<name>` | percent, signed | any further `FloatModifier*` in `miningLaserModifiers`, field name without a trailing `Modifier` |

## Mining modules (`codex_items`, `attachType` `MiningModifier`)

`payload.stats.EntityComponentAttachableModifierParams`, flat:

| key | unit | source |
| --- | --- | --- |
| `mining.<name>` | percent, signed | every `FloatModifier*` struct (`value`) in the component, named like the laser keys (`resistanceModifier` → `mining.resistance`, `laserInstability` → `mining.laserInstability`) |
| `<field>` | as stored | numeric top-level scalars, e.g. `charges` (uses of an active module) |
| `<parent>.<field>` | as stored | every other numeric scalar, keyed by the struct field holding it, e.g. `modifierLifetime.lifetime` (s), `weaponStats.damageMultiplier` (factor on the laser power) |

When a name appears twice, the first one wins.

## Verification state

The armour, shield, fire-mode and module field names follow the DataForge
schema (struct names checked against `sc_extract/datacore_schema.json`). The
mining laser extraction beam is pinned against the LIVE 4.10 fixture
`tests/fixtures/live_mining_salvage.json`. The other shapes have **not** been
probed against a LIVE archive yet; the matching is by shape (any
`<X>Resistance` with `Multiplier`, any `FloatModifier*`, any `capacity`
cargo unit), so a renamed field leaves a key absent rather than wrong. The
first real run should check the coverage of these keys.
