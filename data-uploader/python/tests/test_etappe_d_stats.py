"""Etappe D extraction: armour resistances + carry capacity, ship shield
resistances, weapon fire modes, mining laser + mining module values.

The records below are trimmed to the DataForge shape `record_to_dict` emits
(`_Type_` structs, `{_RecordId_, _RecordName_}` reference stubs). Field names
follow the DataForge schema; the numbers are illustrative, NOT live values —
no LIVE probe backs this change yet (see docs/codex-stats-d.md). Every test
also pins the rule that a field missing in the record stays absent.
"""

from __future__ import annotations

import json
from pathlib import Path

from sc_extract.dataforge_extract import (
    CodexExtractor,
    _add_shield_damage_types,
    _components_of,
    _attach_def,
    _find_component,
    _fire_modes,
    _mining_laser_params,
    _mining_module_params,
)

FX = json.loads((Path(__file__).parent / "fixtures" / "live_mining_salvage.json").read_text(encoding="utf-8"))
CLASSES = {k: v["comps"] for k, v in FX["classes"].items()}

MACRO_GUID = "0d1e2f30-0000-4000-8000-000000000001"
CONTAINER_GUID = "0d1e2f30-0000-4000-8000-000000000002"

MACRO_RECORD = {
    "_RecordName_": "DamageResistanceMacro.LightArmor",
    "_RecordValue_": {
        "_Type_": "DamageResistanceMacro",
        "damageResistance": {
            "_Type_": "DamageResistance",
            "PhysicalResistance": {"_Type_": "DamageResistanceEntry", "Multiplier": 0.8, "Threshold": 0.0},
            "EnergyResistance": {"_Type_": "DamageResistanceEntry", "Multiplier": 0.7, "Threshold": 0.0},
            "DistortionResistance": {"_Type_": "DamageResistanceEntry", "Multiplier": 0.75, "Threshold": 0.0},
            "ThermalResistance": {"_Type_": "DamageResistanceEntry", "Multiplier": 0.6, "Threshold": 0.0},
            "BiochemicalResistance": {"_Type_": "DamageResistanceEntry", "Multiplier": 0.9, "Threshold": 0.0},
            # Stun left out on purpose: must stay absent, never 1.0.
        },
    },
}

CONTAINER_RECORD = {
    "_RecordName_": "InventoryContainer.Armor_Torso_Light",
    "_RecordValue_": {
        "_Type_": "InventoryContainer",
        "interiorDimensions": {"x": 0.3, "y": 0.2, "z": 0.3},
        "inventoryType": {
            "_Type_": "InventoryClosedContainerType",
            "capacity": {"_Type_": "SMicroCargoUnit", "microSCU": 5000},
        },
    },
}


class FakeDF:
    def __init__(self, records: dict) -> None:
        self.records = records
        self.lookups = 0

    def record_by_id(self, guid: str):
        self.lookups += 1
        return self.records.get(guid)

    def record_to_dict(self, rec, max_depth: int = 6):
        return rec


def _extractor(records: dict | None = None) -> CodexExtractor:
    ex = CodexExtractor.__new__(CodexExtractor)
    ex.df = FakeDF(records or {})
    ex.on_log = lambda *_: None
    ex._entity_class_comps = lambda name: CLASSES.get(name, [])  # type: ignore[method-assign]
    return ex


def _armor_comps(with_inventory: bool = True) -> list:
    comps = [
        {"_Type_": "SAttachableComponentParams",
         "AttachDef": {"Type": "Char_Armor_Torso", "SubType": "Light", "Size": 1, "Grade": 1}},
        {"_Type_": "SCItemSuitArmorParams",
         "damageResistance": {"_RecordId_": MACRO_GUID,
                              "_RecordName_": "DamageResistanceMacro.LightArmor",
                              "_RecordPath_": "libs/foundry/records/damage/damageresistancemacros/lightarmor.xml"},
         "temperatureResistance": {"_Type_": "STemperatureResistance",
                                   "MinResistance": -45.0, "MaxResistance": 75.0}},
    ]
    if with_inventory:
        comps.append({"_Type_": "SCItemInventoryContainerComponentParams",
                      "containerParams": {"_RecordId_": CONTAINER_GUID,
                                          "_RecordName_": "InventoryContainer.Armor_Torso_Light"}})
    return comps


def _project(ex: CodexExtractor, comps: list) -> dict:
    resolved = {"_RecordValue_": {"_Type_": "EntityClassDefinition", "Components": comps}}
    comps = _components_of(resolved)
    attach = _attach_def(comps)
    ex._base_entity = lambda *a, **k: {}  # type: ignore[method-assign]
    return ex._project_item(None, resolved, comps, attach, attach["Type"])


# ── armour ──────────────────────────────────────────────────────────────────
class TestArmour:
    def test_resistances_resolved_through_the_macro(self) -> None:
        ex = _extractor({MACRO_GUID: MACRO_RECORD, CONTAINER_GUID: CONTAINER_RECORD})
        armor = _project(ex, _armor_comps())["stats"]["SCItemSuitArmorParams"]
        assert armor["resistance.physical.multiplier"] == 0.8
        assert armor["resistance.energy.multiplier"] == 0.7
        assert armor["resistance.distortion.multiplier"] == 0.75
        assert armor["resistance.thermal.multiplier"] == 0.6
        assert armor["resistance.biochemical.multiplier"] == 0.9
        assert armor["resistance.physical.threshold"] == 0.0
        # the existing generic keys stay (additive)
        assert armor["damageResistance._RecordName_"] == "DamageResistanceMacro.LightArmor"
        assert armor["temperatureResistance.MinResistance"] == -45.0

    def test_channel_missing_in_the_record_stays_absent(self) -> None:
        ex = _extractor({MACRO_GUID: MACRO_RECORD, CONTAINER_GUID: CONTAINER_RECORD})
        armor = _project(ex, _armor_comps())["stats"]["SCItemSuitArmorParams"]
        assert not any(k.startswith("resistance.stun") for k in armor)

    def test_carry_capacity_from_the_container_capacity(self) -> None:
        ex = _extractor({MACRO_GUID: MACRO_RECORD, CONTAINER_GUID: CONTAINER_RECORD})
        inv = _project(ex, _armor_comps())["stats"]["SCItemInventoryContainerComponentParams"]
        assert inv["capacityScu"] == 0.005
        assert inv["capacityMicroScu"] == 5000

    def test_no_capacity_field_means_no_capacity(self) -> None:
        box_only = {"_RecordValue_": {"_Type_": "InventoryContainer",
                                      "interiorDimensions": {"x": 1.0, "y": 1.0, "z": 1.0}}}
        ex = _extractor({MACRO_GUID: MACRO_RECORD, CONTAINER_GUID: box_only})
        stats = _project(ex, _armor_comps())["stats"]
        inv = stats.get("SCItemInventoryContainerComponentParams", {})
        assert "capacityScu" not in inv and "capacityMicroScu" not in inv

    def test_unresolvable_references_add_nothing(self) -> None:
        ex = _extractor({})
        stats = _project(ex, _armor_comps())["stats"]
        assert not any(k.startswith("resistance.") for k in stats["SCItemSuitArmorParams"])
        assert "capacityScu" not in stats.get("SCItemInventoryContainerComponentParams", {})

    def test_macro_is_resolved_once_per_guid(self) -> None:
        ex = _extractor({MACRO_GUID: MACRO_RECORD})
        for _ in range(3):
            _project(ex, _armor_comps(with_inventory=False))
        assert ex.df.lookups == 1


# ── ship shields ────────────────────────────────────────────────────────────
SHIELD_PARAMS = {
    "_Type_": "SCItemShieldGeneratorParams",
    "MaxShieldHealth": 2000.0,
    "MaxShieldRegen": 140.0,
    "ShieldResistance": [
        {"_Type_": "SShieldResistance", "Max": 0.0, "Min": 0.0},
        {"_Type_": "SShieldResistance", "Max": 0.0, "Min": 0.0},
        {"_Type_": "SShieldResistance", "Max": 0.15, "Min": -0.15},
        {"_Type_": "SShieldResistance", "Max": 0.0, "Min": 0.0},
        {"_Type_": "SShieldResistance", "Max": 0.5, "Min": 0.5},
        {"_Type_": "SShieldResistance", "Max": 0.5, "Min": 0.5},
    ],
    "ShieldAbsorption": [
        {"_Type_": "SShieldAbsorption", "Max": 0.45, "Min": 0.225},
        {"_Type_": "SShieldAbsorption", "Max": 1.0, "Min": 1.0},
        {"_Type_": "SShieldAbsorption", "Max": 1.0, "Min": 1.0},
        {"_Type_": "SShieldAbsorption", "Max": 1.0, "Min": 1.0},
        {"_Type_": "SShieldAbsorption", "Max": 1.0, "Min": 1.0},
        {"_Type_": "SShieldAbsorption", "Max": 1.0, "Min": 1.0},
    ],
}


class TestShield:
    def test_component_stats_carry_resistance_and_absorption(self) -> None:
        ex = _extractor()
        stats = ex._component_stats([SHIELD_PARAMS], "Shield")["SCItemShieldGeneratorParams"]
        assert stats["MaxShieldHealth"] == 2000.0
        assert stats["resistance.physical.min"] == 0.0
        assert stats["resistance.distortion.min"] == -0.15
        assert stats["resistance.distortion.max"] == 0.15
        assert stats["resistance.stun.max"] == 0.5
        assert stats["absorption.physical.min"] == 0.225
        assert stats["absorption.physical.max"] == 0.45
        assert stats["absorption.energy.max"] == 1.0

    def test_short_list_only_names_the_channels_it_has(self) -> None:
        flat: dict = {}
        _add_shield_damage_types({"ShieldResistance": [{"Min": 0.1, "Max": 0.2}]}, flat)
        assert flat == {"resistance.physical.min": 0.1, "resistance.physical.max": 0.2}

    def test_no_lists_no_keys(self) -> None:
        flat: dict = {}
        _add_shield_damage_types({"MaxShieldHealth": 1.0}, flat)
        assert flat == {}


# ── fire modes ──────────────────────────────────────────────────────────────
def _leaf(variant: str, **fields) -> dict:
    return {"_Type_": f"SWeaponActionFire{variant}Params", **fields}


FPS_RIFLE_WCP = {
    "_Type_": "SCItemWeaponComponentParams",
    "fireActions": [
        _leaf("Rapid", name="Rapid", localisedName="@weapon_firemode_auto", fireRate=600.0,
              heatPerShot=0.0, spinUpTime=0.0,
              launchParams={"_Type_": "SProjectileLauncher", "pelletCount": 1}),
        _leaf("Burst", name="Burst", localisedName="@weapon_firemode_burst", fireRate=900.0,
              shotCount=3, cooldownTime=0.25,
              launchParams={"_Type_": "SProjectileLauncher", "pelletCount": 1}),
        _leaf("Single", name="Single", localisedName="@LOC_PLACEHOLDER", fireRate=300.0,
              launchParams={"_Type_": "SProjectileLauncher", "pelletCount": 1}),
    ],
}


class TestFireModes:
    def test_one_entry_per_selectable_mode(self) -> None:
        modes = _fire_modes(FPS_RIFLE_WCP)
        assert [m["mode"] for m in modes] == ["rapid", "burst", "single"]
        assert modes[0] == {"mode": "rapid", "name": "Rapid", "nameKey": "@weapon_firemode_auto",
                            "fireRate": 600.0, "heatPerShot": 0.0, "spinUpTime": 0.0,
                            "pelletCount": 1.0}
        assert modes[1]["shotCount"] == 3.0
        assert modes[1]["cooldownTime"] == 0.25
        # placeholder loc key dropped, absent figures absent
        assert "nameKey" not in modes[2]
        assert "shotCount" not in modes[2]

    def test_charged_and_sequence_wrappers(self) -> None:
        wcp = {"fireActions": [
            {"_Type_": "SWeaponActionFireChargedParams", "name": "Charge",
             "chargeTime": 1.2, "overchargeTime": 3.0,
             "weaponAction": _leaf("Single", fireRate=60.0)},
            {"_Type_": "SWeaponActionSequenceParams", "name": "Sequence",
             "sequenceEntries": [{"_Type_": "SWeaponSequenceEntryParams",
                                  "weaponAction": _leaf("Single", fireRate=750.0)}]},
        ]}
        charged, seq = _fire_modes(wcp)
        assert charged["mode"] == "single" and charged["wrapper"] == "charged"
        assert charged["charge"] == {"chargeTime": 1.2, "overchargeTime": 3.0}
        assert charged["fireRate"] == 60.0
        assert seq["wrapper"] == "sequence" and seq["fireRate"] == 750.0

    def test_beams_are_not_fire_modes(self) -> None:
        wcp = _find_component(CLASSES["Mining_Laser_GRIN_Arbor_S1"], "SCItemWeaponComponentParams")
        assert _fire_modes(wcp) == []
        assert _fire_modes({}) == []

    def test_weapon_params_carry_fire_modes(self) -> None:
        ex = _extractor()
        params = ex._weapon_params(FPS_RIFLE_WCP, {"_RecordValue_": {}})
        assert [m["mode"] for m in params["fireModes"]] == ["rapid", "burst", "single"]
        assert params["fireRate"] == 600.0  # the existing pick is unchanged


# ── mining laser + modules ──────────────────────────────────────────────────
class TestMiningLaserExtraction:
    def test_extraction_beam_from_the_live_arbor(self) -> None:
        name = "Mining_Laser_GRIN_Arbor_S1"
        out = _mining_laser_params(CLASSES[name], _find_component(CLASSES[name], "SCItemWeaponComponentParams"))
        assert out["mining.extractionPower"] == 1850.0
        assert out["mining.extractionOptimalRangeM"] == 60.0
        assert out["mining.extractionMaxRangeM"] == 180.0
        assert out["mining.beamPower"] == 2340.0

    def test_unmapped_modifier_is_kept_by_its_own_name(self) -> None:
        comps = [{"_Type_": "SEntityComponentMiningLaserParams",
                  "miningLaserModifiers": {
                      "_Type_": "MiningLaserModifiers",
                      "inertMaterialsModifier": {"_Type_": "FloatModifierMultiplicative", "value": -20.0},
                      "resistanceModifier": {"_Type_": "FloatModifierMultiplicative", "value": 5.0},
                      "shatterdamageModifier": None}}]
        out = _mining_laser_params(comps, {})
        assert out == {"mining.inertMaterials": -20.0, "mining.resistance": 5.0}


MODULE_COMPS = [
    {"_Type_": "SAttachableComponentParams",
     "AttachDef": {"Type": "MiningModifier", "SubType": "Gun", "Size": 1, "Grade": 1}},
    {"_Type_": "EntityComponentAttachableModifierParams",
     "charges": 5,
     "modifiers": [
         {"_Type_": "ItemMiningModifierParams",
          "modifierLifetime": {"_Type_": "ItemModifierTimedLife", "lifetime": 60.0},
          "MiningLaserModifier": {
              "_Type_": "MiningLaserModifiers",
              "laserInstability": {"_Type_": "FloatModifierMultiplicative", "value": 10.0},
              "resistanceModifier": {"_Type_": "FloatModifierMultiplicative", "value": -15.0},
              "optimalChargeWindowSizeModifier": None,
              "isOptimalRateGood": True}},
         {"_Type_": "ItemWeaponModifiersParams",
          "weaponModifier": {"_Type_": "SWeaponModifierParams",
                             "weaponStats": {"_Type_": "SWeaponStats", "damageMultiplier": 1.35}}},
     ]},
]


class TestMiningModule:
    def test_module_values_are_flat_and_named(self) -> None:
        out = _mining_module_params(MODULE_COMPS[1])
        assert out == {
            "charges": 5.0,
            "modifierLifetime.lifetime": 60.0,
            "mining.laserInstability": 10.0,
            "mining.resistance": -15.0,
            "weaponStats.damageMultiplier": 1.35,
        }

    def test_module_item_projection(self) -> None:
        ex = _extractor()
        ex._item_missions = lambda *_: []  # type: ignore[method-assign]
        obj = _project(ex, MODULE_COMPS)
        assert obj["stats"]["EntityComponentAttachableModifierParams"]["mining.resistance"] == -15.0

    def test_other_items_get_no_module_block(self) -> None:
        ex = _extractor()
        comps = [dict(MODULE_COMPS[0], AttachDef={"Type": "Gadget"}), MODULE_COMPS[1]]
        obj = _project(ex, comps)
        assert "EntityComponentAttachableModifierParams" not in obj.get("stats", {})
