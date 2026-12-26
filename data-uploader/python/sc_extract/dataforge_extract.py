"""Real DataCore extraction: generic exhaustive dump + typed projections.

Consumes a parsed :class:`sc_extract.dataforge.DataForge` (our pure-Python v8
reader) plus localization tables, and writes:

  * ``records/<Type>/*.json`` — EVERY record of EVERY type, fully resolved via
    ``record_to_dict``. This is the "alle Werte von allen Spielelementen"
    guarantee: nothing is dropped, unknown types included.
  * ``ships/``, ``weapons/``, ``components/``, ``ammunition/``,
    ``manufacturers/`` — typed projections matching the domain model
    (docs/concepts/codex-research.md §5), streamed one JSON file per entity.

Classification is driven by the live data: vehicles by their
``libs/foundry/records/entities/{spaceships,groundvehicles,vehicles}/`` record
path OR by carrying ``VehicleComponentParams`` (see ``_VEHICLE_ROOT_RE`` — a
spaceships-only prefix used to drop every ground vehicle), items by their
``SAttachableComponentParams.AttachDef.Type`` (vocabulary discovered from the
live datacore — see datacore_schema.json), with an ``Other`` catch-all so
nothing is silently dropped.
"""

from __future__ import annotations

import copy
import json
import math
import re
import time
from collections import Counter
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from .dataforge import DataForge, Record
from .localization import Localizer
from . import ship_interior as sint
from .ship_decks import SHIP_SETUP, build_deck_index, project_decks, sections_for_class
from .ship_rooms import (LEVEL_WINDOW_FLOOR_M, LEVEL_WINDOW_POS_M, ang3_quat, bounds_of,
                         derive_levels, is_connector,
                         bare_loc_key, cry_guid_to_record_id, deck_by_level, decode_cryxml, humanize_room_key,
                         is_unnamed, room_label_key, tidy_room_label, move,
                         read_zip_entry, rooms_in_container, soc_entities, soc_entries, _vec as _vec_of)

# ── Blueprint candidate-field lists (R1/R2: UNCONFIRMED — see extract_blueprints) ──────────
# RISK HIGH: these leaf-field names are hypotheses derived from SC crafting data
# discovered via scunpacked JSON dumps and community wiki schema notes. They have
# NOT been confirmed against a live Data/Game2.dcb. The first matching key wins;
# if none match, the field resolves to null (never crashes).
#
# Blueprint ingredient array container: DataForge struct name UNKNOWN (R2).
# Candidate top-level field names on CraftingBlueprintRecord that hold the
# ingredient list.
_BP_INGREDIENTS_FIELDS = ("ingredients", "resources", "entries", "inputs",
                          "craftingIngredients", "items")

# Output item ref field names (the thing you craft). `entityClass` is the
# VERIFIED live name, found on blueprint.processSpecificData (struct
# CraftingProcess_Creation); the rest are the older hypotheses, kept as
# fallbacks in case the layout changes again.
_BP_OUTPUT_FIELDS = ("entityClass", "outputItem", "output", "result",
                     "craftingResult", "item", "resultItem")

# Quantity scalar names (on ingredient entries):
_BP_QTY_FIELDS = ("quantity", "count", "amount", "qty", "requiredCount")

# Min-quality threshold scalar (on ingredient entries):
_BP_MINQUALITY_FIELDS = ("minQuality", "minimumQuality", "quality",
                         "requiredQuality", "qualityThreshold")

# Output quantity scalar names:
_BP_OUTPUT_QTY_FIELDS = ("quantity", "count", "amount", "outputCount")

# Blueprint category ref field names:
_BP_CATEGORY_FIELDS = ("category", "craftingCategory", "type", "blueprintCategory")

# Blueprint display name / description localization key fields.
# These override the generic entity loc-key fields when they appear on
# CraftingBlueprintRecord (which is NOT an EntityClassDefinition and thus
# does NOT carry AttachDef.Localization).
_BP_NAME_FIELDS = ("name", "Name", "localizedName", "displayName",
                   "blueprintName", "craftingName")
_BP_DESC_FIELDS = ("description", "Description", "localizedDescription",
                   "displayDescription", "blueprintDescription")

# processSpecificData: VERIFIED struct name for dismantle process is
# "GenericCraftingProcess_Dismantle". The fabrication process struct name is
# UNCONFIRMED (R2). We scan ANY struct under processSpecificData for a
# TimeValue_Partitioned so we are name-agnostic.
_BP_PROCESS_FIELDS = ("processSpecificData", "processData", "process",
                      "craftingProcess", "fabrication", "dismantling")

# Time normalization: VERIFIED from TimeValue_Partitioned struct (@days, @hours,
# @minutes, @seconds). The @ prefix is the DataForge attribute prefix in
# unp4k JSON. Both "@days" and "days" are tried (reader may strip @).
_TIME_DAYS_FIELDS = ("@days", "days", "Days")
_TIME_HOURS_FIELDS = ("@hours", "hours", "Hours")
_TIME_MINS_FIELDS = ("@minutes", "minutes", "Minutes")
_TIME_SECS_FIELDS = ("@seconds", "seconds", "Seconds")

# AttachDef.Type -> our ComponentKind (research §5). Vocabulary verified live.
_COMPONENT_KIND = {
    "PowerPlant": "PowerPlant",
    "Shield": "Shield",
    "Cooler": "Cooler",
    "QuantumDrive": "QuantumDrive",
    "MainThruster": "Thruster",
    "ManneuverThruster": "Thruster",
    "FuelTank": "FuelTank",
    "QuantumFuelTank": "FuelTank",
    "FuelIntake": "FuelIntake",
    "CargoGrid": "CargoGrid",
    # #842: ship radars are components (they sit in a component slot and draw
    # power like one); they used to fall through to `items`.
    "Radar": "Radar",
}

# `SCItemRadarComponentParams.signatureDetection[]` is indexed by signature
# type. VERIFIED LIVE 4.10.2 against the star-citizen.wiki item API: Hunter
# [0.8, 0.8, 0.8, 0, 1, …] = IR/EM/CS 0.80, dB 0, resource 1.00, and Socoria
# [0.95, 0.95, 1.0, 0, 1, …] puts its 1.00 cross-section at index 2. Slots 5–7
# carry no named signature and stay out.
_RADAR_SIGNATURES = ("IR", "EM", "CS", "DB", "RS")

# AttachDef.Type values that denote weapons (ship + FPS).
_SHIP_WEAPON_TYPES = {"WeaponGun", "Turret", "MissileLauncher", "WeaponDefensive"}
_FPS_WEAPON_TYPES = {"WeaponPersonal"}

# AttachDef.Type values that denote personal (FPS) armor / clothing pieces.
# These carry SCItemSuitArmorParams / SCItemClothingParams stat blocks that the
# generic _component_stats() dump surfaces without per-field foreknowledge.
_ARMOR_TYPES = {
    "Char_Armor_Helmet", "Char_Armor_Torso", "Char_Armor_Arms",
    "Char_Armor_Legs", "Char_Armor_Undersuit", "Char_Armor_Backpack",
}

# ── vehicle classification ────────────────────────────────────────────────────
# A vehicle used to be "an entity whose record file sits under
# libs/foundry/records/entities/spaceships/". That single prefix silently
# dropped every GROUND vehicle: the live datacore keeps them in a SIBLING
# directory (entities/groundvehicles, 40 records against 920 spaceships), so the
# URSA, the whole Cyclone family, Storm, Nova, ROC, PTV/STV/UTV/MTC/MDC, ATLS,
# Ballista, Mule, Dragonfly, Nox and X1 never reached the `ships/` projection and
# therefore never reached codex_ships. Downstream that looked like a completely
# different bug — the RSI diff reported them as "flight-ready but missing", i.e.
# ships the app knows nothing about and consequently has no artwork for.
#
# Two signals now, so a future directory rename cannot repeat this:
#   1. the known vehicle roots (fast path, no record resolve needed), and
#   2. VehicleComponentParams on the resolved record — the component that MAKES
#      an entity a vehicle, wherever CIG decides to file it.
_VEHICLE_ROOT_RE = re.compile(
    r"libs/foundry/records/entities/(?:spaceships|groundvehicles|vehicles)/"
)
# The component every drivable/flyable entity carries. Used as the data-driven
# fallback for records filed outside the known roots.
_VEHICLE_COMPONENT = "VehicleComponentParams"

# Overall progress-bar sub-ranges (percent) for the two long phases, so the bar
# advances smoothly instead of freezing at the phase's start value. The host
# (extract.py) owns 0–10 (discover/open/decompress) and 85–100 (validate/
# bundle); everything the extractor itself does lives in 10–85.
_PCT_ENTITIES = (15, 55)   # typed catalog projection (ships/weapons/…)
# Resolve depth for the classification pre-pass: record → Components[] (1) →
# SAttachableComponentParams.AttachDef (2) → Type scalar. 4 leaves headroom
# without walking the deep loadout/param graphs the projections need.
_CLASSIFY_DEPTH = 4
_PCT_RECORDS = (55, 84)    # exhaustive generic dump
# Seconds between live count/progress events in the entity loop.
_COUNT_EMIT_S = 0.25
# Order the typed catalogs are projected in — the same left-to-right order as
# the uploader's category bars (Texte, which runs first, sits left of them).
_ENTITY_ORDER = ("ships", "components", "weapons", "items")


def _category_order(kinds: List[Optional[str]]) -> List[int]:
    """Indices into the entity list, grouped by catalog in ``_ENTITY_ORDER``.

    Stable within a catalog (DataCore order is kept), and records the pre-pass
    could not place (``None`` — non-catalog or unresolvable) go last, where the
    loop skips them cheaply.
    """
    rank = {k: i for i, k in enumerate(_ENTITY_ORDER)}
    last = len(_ENTITY_ORDER)
    return sorted(range(len(kinds)), key=lambda i: rank.get(kinds[i], last))  # type: ignore[arg-type]


def _mapped_pct(current: int, total: int, lo: int, hi: int) -> int:
    """Map a ``current/total`` fraction into the overall-bar sub-range [lo, hi]."""
    if total <= 0:
        return lo
    return min(hi, lo + int((current / total) * (hi - lo)))


def _norm_path(p: Optional[str]) -> str:
    return (p or "").replace("\\", "/").lower()


def _strip_type_prefix(name: str) -> str:
    """Records carry the struct-type prefix, e.g. 'EntityClassDefinition.AEGS_Gladius'."""
    return name.split(".", 1)[1] if "." in name else name


# Tokens that mark a record as dev/test scaffolding (every catalog) or an NPC /
# derelict / world variant (mostly ships, some weapons/items). A record belongs
# in a player-facing catalog only if its class name contains NONE of these as a
# whole, underscore-delimited token. Token boundaries matter: a naive substring
# match would wrongly drop "ContestedZone" (contains "test") or "Temperature"
# ("temp"). Raw records are always kept by dump_all_records(); only the typed
# catalogs (ships/weapons/components/items/ammunition/blueprints) are filtered.
# This is the single source of truth — tune the token lists here.
_JUNK_TOKENS = (
    "template", "temp", "tmp", "test", "debug", "dummy", "placeholder",
    "deprecated", "dev", "proto", "prototype", "obsolete", "unused", "wip",
    "stub", "sample", "example", "broken",
)
_NPC_TOKENS = (
    "ai", "derelict", "unmanned", "shipboarded", "boarded", "lootable",
    "wreck", "hijacked", "stunt", "lowfuel", "nocargo", "halfcargo",
    "modifiers", "simpod",
    # Salvage props: SalvageableDebris_<Ship> is a vehicle record (it carries
    # VehicleComponentParams and reuses the real hull's XML, so it even
    # projects hull mass), but it is a floating wreck chunk, not a ship anyone
    # can own. Also drops SCItem_Debris / VehicleItemDebris from items.
    "debris",
    # EAObjective*: Electronic Access mission-objective props (e.g.
    # EAObjectiveDestructable_Satellite). They carry hull geometry and
    # VehicleComponentParams but are scenery to shoot at, not ships; they
    # showed up as "1/360 ship silhouettes without anchors".
    "eaobjective",
)
_NONCATALOG_RE = re.compile(
    r"(?:^|_)(?:" + "|".join(_JUNK_TOKENS + _NPC_TOKENS) + r")(?:_|$)",
    re.IGNORECASE,
)


def _is_catalog_entity(class_name: str) -> bool:
    """True for real, player-facing entities; False for dev/test scaffolding and
    NPC/derelict/world variants. Shared by every typed catalog."""
    # SC class names are underscore-delimited, but normalise camelCase plus -, .
    # and spaces to '_' first so a variant marker can't hide behind a different
    # separator (e.g. 'Foo-Test', 'ShipBoardedVariant').
    norm = re.sub(r"(?<=[a-z])(?=[A-Z])", "_", class_name)
    norm = re.sub(r"[^0-9A-Za-z]+", "_", norm)
    return _NONCATALOG_RE.search(norm) is None


def _is_real_manufacturer(class_name: str, filename: Optional[str],
                          code: Any) -> bool:
    """True only for a genuine ``SCItemManufacturer`` record.

    The DCB holds thousands of per-paint ``Paint_*_Logo`` and per-shop
    ``Shop_*`` records of the same type. They copy a real maker's localization
    keys (so they show up as "Aegis Dynamics") but have no ``Code`` field of
    their own, and the old ``code or record name`` fallback turned each into a
    manufacturer row whose code equalled its class name. A real maker always
    has a ``Code``; a record under a paints / shops folder never is one.
    """
    if not isinstance(code, str) or not code.strip():
        return False
    path = "/" + _norm_path(filename).lower().strip("/") + "/"
    return not any(t in path for t in _NON_MANUFACTURER_DIRS)


_NON_MANUFACTURER_DIRS = ("/paint/", "/paints/", "/shop/", "/shops/")


def _safe_filename(name: str) -> str:
    keep = "".join(c if (c.isalnum() or c in "._-") else "_" for c in name)
    return keep[:180] or "unnamed"


# More broken records than this in one run is a layout change, not an odd record.
_MAX_FAILED_RECORDS = 20


def _finite(v: Any) -> Any:
    """``v`` with every NaN / Infinity replaced by None."""
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, dict):
        return {k: _finite(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_finite(x) for x in v]
    return v


def json_text(obj: Any, indent: Optional[int] = None) -> str:
    """JSON the uploader can parse. ``json.dumps`` writes a non-finite float as
    ``NaN`` / ``Infinity``, which ``JSON.parse`` rejects — one such number in
    ``raw`` cost the whole entity. It becomes null instead."""
    try:
        return json.dumps(obj, ensure_ascii=False, indent=indent, allow_nan=False)
    except ValueError:
        return json.dumps(_finite(obj), ensure_ascii=False, indent=indent, allow_nan=False)


def _classify_entity(filename: str, comps: List[Dict[str, Any]],
                     attach: Optional[Dict[str, Any]]) -> Optional[str]:
    """Which typed catalog an entity lands in — ``ships`` / ``weapons`` /
    ``components`` / ``items`` — or ``None`` for entities without an AttachDef
    (rooms, AI templates, …), which only the generic dump captures.

    The ONE decision both the planning pre-pass and the projection loop use, so
    the "expected" totals the UI shows can never drift from what gets written.
    Order matters and mirrors the historical branch order: vehicle path/
    component first, then weapons, then the component kinds, then any other
    attachable."""
    atype = attach.get("Type") if attach else None
    if _VEHICLE_ROOT_RE.search(filename) or _find_component(comps, _VEHICLE_COMPONENT) is not None:
        return "ships"
    if (atype in _SHIP_WEAPON_TYPES or atype in _FPS_WEAPON_TYPES
            or _find_component(comps, "SCItemWeaponComponentParams") is not None):
        return "weapons"
    if atype in _COMPONENT_KIND:
        return "components"
    if attach is not None:
        return "items"
    return None


def _components_of(resolved: Dict[str, Any]) -> List[Dict[str, Any]]:
    comps = resolved.get("_RecordValue_", {}).get("Components")
    return [c for c in comps if isinstance(c, dict)] if isinstance(comps, list) else []


def _find_component(comps: List[Dict[str, Any]], type_name: str) -> Optional[Dict[str, Any]]:
    for c in comps:
        if c.get("_Type_") == type_name:
            return c
    return None


def _attach_def(comps: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    sac = _find_component(comps, "SAttachableComponentParams")
    if sac and isinstance(sac.get("AttachDef"), dict):
        return sac["AttachDef"]
    return None


def _ammo_params_ref(container: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """The ``AmmoParams`` Reference stub on an ``SAmmoContainerComponentParams``
    struct — ``{_RecordId_, _RecordName_: "AmmoParams.<class>", …}`` — or
    ``None`` when the container names no round. A container whose reference
    resolved to something that is not an AmmoParams record is treated as no
    link rather than a wrong one."""
    if not isinstance(container, dict):
        return None
    ref = container.get("ammoParamsRecord")
    if not isinstance(ref, dict):
        return None
    name = ref.get("_RecordName_")
    if not isinstance(name, str) or not name.startswith("AmmoParams."):
        return None
    return ref


# ── default loadout ───────────────────────────────────────────────────────────
# A ship's stock fit lives in SEntityComponentDefaultLoadoutParams.loadout, an
# SItemPortLoadout*Params whose `entries` are SItemPortLoadoutEntryParams. Each
# entry names its item in ONE OF TWO ways — verified against the LIVE 4.9.0
# Data/Game2.dcb over all 314 catalog ships:
#
#   * `entityClassName`  — a bare class-name string (13 346 top-level entries)
#   * `entityClassReference` — a record reference to the item's
#     EntityClassDefinition, with `entityClassName` left as "" (10 972 top-level
#     entries; all 16 859 references in the whole ship set point at an
#     EntityClassDefinition, so `_RecordName_` minus its type prefix IS the
#     class name the codex keys on)
#
# Reading only the first form is what made ship armament look absent: the Nomad
# names every thruster and its missile racks by string, but its three gun mounts
# — and the guns inside them — only by reference.
#
# Entries also NEST: `entry.loadout` is another loadout node holding the
# sub-items of the item just installed. That is where a gun mount's actual gun
# lives (`hardpoint_weapon_top_left` → Mount_Gimbal_S3 → `hardpoint_class_2` →
# KLWE_LaserRepeater_S3), as do a missile rack's missiles and a turret's weapon.
# Measured nesting depth is 2 (10 209 sub-entries across the catalog); the cap
# below is slack against a future deeper tree and against a malformed cycle.
_LOADOUT_MAX_DEPTH = 8


def _loadout_class_name(entry: Dict[str, Any]) -> Optional[str]:
    """The class name an ``SItemPortLoadoutEntryParams`` installs, or None.

    Prefers the literal ``entityClassName``; falls back to the record reference
    the same entry may carry instead. Returns None only when the port really is
    stock-empty — never a guessed or derived name.
    """
    name = entry.get("entityClassName")
    if isinstance(name, str) and name.strip():
        return name.strip()
    ref = entry.get("entityClassReference")
    if isinstance(ref, dict):
        raw = ref.get("_RecordName_")
        if isinstance(raw, str) and raw.strip():
            return _strip_type_prefix(raw.strip()) or None
    return None


def _loadout_entries(loadout: Any, _depth: int = 0) -> List[Dict[str, Any]]:
    """``[{itemPortName, entityClassName, entries?}]`` for one loadout node.

    ``entries`` is present only when the installed item brings its own sub-items,
    so the flat top-level shape older consumers read is unchanged.
    """
    if not isinstance(loadout, dict) or _depth > _LOADOUT_MAX_DEPTH:
        return []
    entries = loadout.get("entries")
    if not isinstance(entries, list):
        return []
    out: List[Dict[str, Any]] = []
    for e in entries:
        if not isinstance(e, dict):
            continue
        item: Dict[str, Any] = {
            "itemPortName": e.get("itemPortName"),
            "entityClassName": _loadout_class_name(e),
        }
        children = _loadout_entries(e.get("loadout"), _depth + 1)
        if children:
            item["entries"] = children
        out.append(item)
    return out


def _loadout_pairs(entries: Any, _depth: int = 0) -> List[Tuple[str, str]]:
    """``(itemPortName, entityClassName)`` of a resolved loadout, nested
    entries included (a cargo pod's grid hangs under the pod)."""
    out: List[Tuple[str, str]] = []
    if not isinstance(entries, list) or _depth > _LOADOUT_MAX_DEPTH:
        return out
    for e in entries:
        if not isinstance(e, dict):
            continue
        cls = e.get("entityClassName")
        if isinstance(cls, str) and cls:
            out.append((str(e.get("itemPortName") or ""), cls))
        out.extend(_loadout_pairs(e.get("entries"), _depth + 1))
    return out


def _scu_of(node: Any) -> Optional[float]:
    """SCU off a cargo-unit struct: `SStandardCargoUnit{standardCargoUnits}`,
    `SCentiCargoUnit{centiSCU}` or `SMicroCargoUnit{microSCU}`."""
    if not isinstance(node, dict):
        return None
    scu = _to_float(node.get("standardCargoUnits"))
    if scu is not None:
        return scu
    centi = _to_float(node.get("centiSCU"))
    if centi is not None:
        return centi / 100.0
    micro = _to_float(node.get("microSCU"))
    if micro is not None:
        return micro / 1_000_000.0
    return None


def _add_missile(c: Dict[str, Any], flat: Dict[str, Any]) -> None:
    """The numbers of a missile the depth-2 flatten cannot reach (feedback e7b6a2a1).

    Probed on LIVE (MISL_S02_IR_NOVP_Rattler): the warhead sits in
    `explosionParams.damage` and the turn rate per flight phase in
    `GCSParams.<phase>Phase.angularSpeed`, both a struct deeper than the flatten."""
    damage = _dig(c, "explosionParams", "damage")
    if isinstance(damage, dict):
        for kind, value in _scalars(damage).items():
            flat[f"explosionParams.damage.{kind}"] = value
    for phase in ("boostPhase", "interceptPhase", "terminalPhase"):
        turn = _to_float(_dig(c, "GCSParams", phase, "angularSpeed"))
        if turn is not None:
            flat[f"GCSParams.{phase}.angularSpeed"] = turn


def _add_radar(c: Dict[str, Any], flat: Dict[str, Any]) -> None:
    """Flat radar keys next to the generic flatten (#842).

    LIVE 4.10 radars carry no metre "detection range": detection is a per-
    signature sensitivity (`signatureDetection[]`, a LIST the generic flatten
    drops). The one distance a radar states is its aim-assist assignment range
    (`aimAssist.distanceMaxAssignment` — what the SC wiki shows as the radar's
    range, 1 029 m on a Hunter S1, 2 691 m on a Socoria S3), so that is the
    range figure, under its real name."""
    aim = c.get("aimAssist")
    if isinstance(aim, dict):
        hi = _to_float(aim.get("distanceMaxAssignment"))
        lo = _to_float(aim.get("distanceMinAssignment"))
        if hi is not None:
            flat["aimAssistRangeM"] = hi
        if lo is not None:
            flat["aimAssistMinRangeM"] = lo
    ping = c.get("pingProperties")
    if isinstance(ping, dict) and _to_float(ping.get("cooldownTime")) is not None:
        flat["pingCooldownS"] = _to_float(ping.get("cooldownTime"))
    det = c.get("signatureDetection")
    if isinstance(det, list):
        for name, slot in zip(_RADAR_SIGNATURES, det):
            if not isinstance(slot, dict):
                continue
            sens = _to_float(slot.get("sensitivity"))
            pierce = _to_float(slot.get("piercing"))
            if sens is not None:
                flat[f"sensitivity{name}"] = sens
            if pierce is not None:
                flat[f"piercing{name}"] = pierce


def _default_loadout_of(comps: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """The stock fit of an entity, from its components. Empty when it has none."""
    dl = _find_component(comps, "SEntityComponentDefaultLoadoutParams")
    return _loadout_entries(dl.get("loadout")) if dl else []


# Extra deck for rooms no authored deck takes (#797). Its name is written here,
# not in the web app, so the frontend renders it like any deck.
FALLBACK_DECK_KEY = "unassigned"
FALLBACK_DECK_NAMES = {
    "all": {"en": "All rooms", "de": "Alle Räume"},
    "other": {"en": "Other rooms", "de": "Weitere Räume"},
}


class CodexExtractor:
    """Drives the generic dump + typed projections over a DataForge instance."""

    def __init__(self, df: DataForge, localizer: Localizer, out_dir: Path,
                 source: Dict[str, str], on_count: Callable[[str, int], None] = lambda k, v: None,
                 on_log: Callable[[str, str], None] = lambda lvl, m: None,
                 on_progress: Callable[..., None] = lambda *a, **k: None,
                 dump_generic: bool = True, p4k=None, extract_assets: bool = True,
                 workers: int = 1, raw_dcb: Optional[bytes] = None,
                 on_expected: Callable[[str, int], None] = lambda k, v: None) -> None:
        self.df = df
        self.loc = localizer
        self.out = out_dir
        self.source = source
        # Worker count is handed DOWN from the host, never inferred here — see
        # parallel_dump.worker_count for why os.cpu_count() is the wrong answer.
        # 1 (the default) keeps every caller that predates parallelism serial.
        self.workers = max(1, int(workers))
        # Raw DataCore bytes, kept only so workers can re-parse them from shared
        # memory. None => the parallel path is unavailable and we stay serial.
        self.raw_dcb = raw_dcb
        self.on_count = on_count
        # "How many of each will there be" — announced once a total is known
        # (the classification pre-pass for entities, the final value for the
        # one-shot counters) so the UI can draw real per-category progress.
        self.on_expected = on_expected
        self.on_log = on_log
        self._bp_sources = None
        self.on_progress = on_progress
        self.dump_generic = dump_generic
        # Without the generic dump its slice of the bar belongs to the typed
        # projection, so the bar fills steadily instead of jumping 55 → 84.
        self._pct_entities = _PCT_ENTITIES if dump_generic else (_PCT_ENTITIES[0], _PCT_RECORDS[1])
        self.p4k = p4k
        self.counts: Dict[str, int] = {}
        # Preview-image + dimension extraction needs the open P4K. Lazily built.
        self._assets = None
        if extract_assets and p4k is not None:
            try:
                from .images import AssetExtractor, preview_cache_dir
                self._assets = AssetExtractor(p4k, out_dir / "previews", on_log=on_log,
                                              cache_dir=preview_cache_dir(out_dir))
            except Exception as exc:  # noqa: BLE001
                on_log("warn", f"asset extractor unavailable: {exc}")
        # Model renders (#402): colour stills the 3D-package build left in
        # `.sc-companion-extracts/model-renders`, shipped as `renderImage`.
        self._renders = None
        if extract_assets:
            try:
                from .model_render import RenderIndex, renders_dir_for
                self._renders = RenderIndex(renders_dir_for(out_dir), out_dir / "previews",
                                            on_log=on_log)
                if len(self._renders):
                    on_log("info", f"model renders available for {len(self._renders)} class(es)")
            except Exception as exc:  # noqa: BLE001
                on_log("warn", f"model renders unavailable: {exc}")
        self._dim_cache: Dict[str, Optional[Dict[str, Any]]] = {}
        # mesh path -> named helper-node transforms (hardpoint positions). Same
        # .cga as the dimensions, parsed once per hull and shared by variants.
        self._helper_cache: Dict[str, Dict[str, Any]] = {}
        # FlightController class name -> its IFCSParams struct (or None), see
        # _flight_controller_ifcs. One resolve per ship class, not per record.
        self._flight_cache: Dict[str, Optional[Dict[str, Any]]] = {}
        # vehicle implementation XML path -> parsed root element (or None).
        # Ship variants share one file, so this is parsed once per hull.
        self._vehicle_xml_cache: Dict[str, Any] = {}
        # className -> port names whose only mesh match was the hull origin (#794).
        self._hp_unresolved: Dict[str, List[str]] = {}
        # className -> gap reasons of its cargo grids, rolled into one line (#417).
        self._cargo_gaps: Dict[str, List[str]] = {}
        # guid -> manufacturer code, built lazily
        self._manu_cache: Dict[str, Dict[str, Any]] = {}
        # Ship-skin (livery) catalog discovery — built lazily on the first ship,
        # index pre-bucketed once so per-ship lookup is cheap. Skins are a
        # sub-property of every ship, extracted inline with the metadata.
        self._skin_disco = None
        self._skins_total = 0
        # Ships that have at least one 3D-buildable paint (a resolvable material),
        # captured as ShipRefs for the follow-on glb build. Written to
        # skins/_build_manifest.json so the build step is driven by the extract
        # instead of manual ship input.
        self._skin_build_refs: List[Dict[str, str]] = []
        # Refs with a hull but no resolvable material — the over-approximation
        # that used to enter the manifest and export nothing (#512).
        self._skin_build_rejected: int = 0
        # Entities with a resolvable mesh, for the sibling silhouette build
        # step (`silhouette_export.py`) — same "manifest drives the follow-on
        # build" pattern as `_skin_build_refs`, but for ships AND weapons /
        # components / armor items (every catalog entity with a mesh), since
        # the silhouette also becomes those kinds' tile-view image.
        self._silhouette_candidates: List[Dict[str, str]] = []
        # Ships the silhouette build can never trace — no geometry path on the
        # record at all. Listed in the manifest as `skips` (#842) so the admin
        # coverage tile names the reason instead of a bare gap.
        self._silhouette_skips: List[Dict[str, str]] = []
        # Classification pre-pass verdict per EntityClassDefinition record (see
        # plan_entity_totals); drives the category-ordered projection loop.
        self._planned_kinds: List[Optional[str]] = []

    # ── public entry ─────────────────────────────────────────────────────────
    def run(self) -> Dict[str, int]:
        self.on_progress("localization", pct=10)
        self.dump_localization()      # full global.ini tables (en/de)
        self.dump_keybinds()          # default action profile (keybindings)
        self.on_progress("reference", pct=13)
        self.extract_manufacturers()
        self.extract_ammunition()
        self.extract_blueprints()     # crafting blueprints (CraftingBlueprintRecord)
        self.extract_missions()       # contracts (MissionBrokerEntry), see missions.py
        self.extract_locations()      # Verse places (StarMapObject + system socpaks), see starmap.py
        self.extract_entities()       # ships / weapons / components / items
        self._dump_room_strings()     # scc_room_* labels for the translation pipeline (E14)
        self._write_skin_build_manifest()
        self._write_silhouette_manifest()
        if self._assets:
            self.on_log("info", f"preview images: {self._assets.converted} converted, "
                                f"{self._assets.misses} missing")
            self._bump("previews", self._assets.converted)
            self._assets.prune_cache()
        if self.dump_generic:
            self.dump_all_records()   # exhaustive generic guarantee
        else:
            # The uploader never reads records/ (nothing uploads it, and the
            # extract dir is deleted after the upload) — writing every record
            # of every type was hundreds of thousands of files of pure disk
            # load. The count stays honest without them.
            self.on_log("info", "skipping generic record dump (--skip-generic)")
            self._bump("records_total", len(self.df.records))
        return self.counts

    # ── one bad record ────────────────────────────────────────────────────────
    #: Records whose projection failed in this run, as manifest warnings.
    failed_records: Tuple[str, ...] = ()

    def _guard(self, kind: str, r: Record, project: Callable[[Any], None]) -> None:
        """``project(r)``; an unexpected record costs itself, not the run.

        Never silent: logged here and listed in the manifest's ``warnings``.
        More than ``_MAX_FAILED_RECORDS`` failures mean the record layout
        changed, and then the run must stop instead of uploading a build full
        of holes. Disk and memory errors are never the record's fault."""
        try:
            project(r)
        except (OSError, MemoryError):
            raise
        except Exception as exc:  # noqa: BLE001 — any shape surprise in one record
            msg = f"{kind}: {r.name} skipped: {type(exc).__name__}: {exc}"
            self.failed_records += (msg,)
            self.on_log("warn", msg)
            if len(self.failed_records) > _MAX_FAILED_RECORDS:
                raise RuntimeError(f"{len(self.failed_records)} records failed to project — "
                                   f"the DataCore layout changed? last: {msg}") from exc

    # ── full localization tables ──────────────────────────────────────────────
    def dump_localization(self) -> None:
        """Write the complete global.ini tables (key→value) per language.

        The typed projections only carry the handful of name/description keys an
        entity references; this dumps the ENTIRE table so the catalog can resolve
        any @-key (roles, port labels, loadout item names, …) — the full
        "übersetzungen anzeigen" guarantee. One JSON file per short lang code.
        """
        d = self.out / "localization"
        d.mkdir(parents=True, exist_ok=True)
        total = 0
        for lang, table in self.loc._tables.items():
            (d / f"{lang}.json").write_text(
                json.dumps(table, ensure_ascii=False), encoding="utf-8")
            total += len(table)
            self.on_log("info", f"localization '{lang}': {len(table)} strings")
        self._bump("strings", total)

    # ── localized text helper ─────────────────────────────────────────────────
    def _localized(self, key: Optional[str]) -> Optional[Dict[str, str]]:
        if not key or key in ("@LOC_EMPTY", "@LOC_PLACEHOLDER", ""):
            return {"de": "", "en": "", "key": key or ""}
        return self.loc.localized_text(key)

    # ── keybindings ───────────────────────────────────────────────────────────
    def _find_profile_entry(self) -> Optional[str]:
        """Locate defaultProfile.xml in the P4K (case-insensitive suffix match)."""
        target = "libs/config/defaultprofile.xml"
        for name in self.p4k.namelist():
            if name.lower().replace("\\", "/").endswith(target):
                return name
        return None

    def dump_keybinds(self) -> None:
        """Write the default keybindings from Data/Libs/Config/defaultProfile.xml.

        Actionmaps + actions + per-device default bindings; labels stay raw
        @-keys (resolved client-side via codex_locale_strings, all languages).
        Needs the open P4K; a missing/unreadable profile is a warning, not a
        failure — the rest of the extract still lands.
        """
        if self.p4k is None:
            return
        entry = self._find_profile_entry()
        if not entry:
            self.on_log("warn", "defaultProfile.xml not found in P4K — no keybinds")
            return
        try:
            info = self.p4k.getinfo(entry)
            with self.p4k.open(info) as f:
                raw = f.read()
        except Exception as exc:  # noqa: BLE001
            self.on_log("warn", f"failed to read {entry}: {exc}")
            return
        from .keybinds import parse_default_profile

        data = parse_default_profile(raw)
        d = self.out / "keybinds"
        d.mkdir(parents=True, exist_ok=True)
        (d / "keybinds.json").write_text(
            json.dumps(data, ensure_ascii=False), encoding="utf-8")
        self.on_log("info", f"keybinds: {len(data['actionmaps'])} actionmaps, "
                            f"{len(data['actions'])} actions")
        self._bump("keybinds", len(data["actions"]))

    # ── manufacturers ─────────────────────────────────────────────────────────
    def extract_manufacturers(self) -> None:
        d = self.out / "manufacturers"
        d.mkdir(parents=True, exist_ok=True)
        n = 0
        skipped: List[Any] = []   # (record, name key) of non-manufacturer records
        by_name_key: Dict[str, Dict[str, Any]] = {}

        def write_one(r: Record) -> None:
            nonlocal n
            if not _is_catalog_entity(_strip_type_prefix(r.name)):
                return
            resolved = self.df.record_to_dict(r, max_depth=8)
            rv = resolved.get("_RecordValue_", {})
            loc = rv.get("Localization") if isinstance(rv.get("Localization"), dict) else {}
            if not _is_real_manufacturer(_strip_type_prefix(r.name), r.filename, rv.get("Code")):
                # Paint / shop / commodity records borrow a real maker's name
                # but carry no code of their own. Not a catalog row; items that
                # reference one are re-pointed to the maker it borrows from.
                skipped.append((r, loc.get("Name")))
                return
            code = rv.get("Code")
            obj = {
                "className": _strip_type_prefix(r.name),
                "guid": r.guid,
                "code": code,
                "name": self._localized(loc.get("Name")),
                "description": self._localized(loc.get("Description")),
                "source": self.source,
            }
            self._manu_cache[r.guid] = obj
            if loc.get("Name"):
                by_name_key.setdefault(loc["Name"], obj)
            (d / f"{_safe_filename(obj['className'])}.json").write_text(
                json_text(obj, indent=2), encoding="utf-8")
            n += 1

        for r in self.df.records_by_type_name("SCItemManufacturer"):
            self._guard("manufacturers", r, write_one)
        # Alias the skipped records' guids to the real maker with the same name
        # key, so an item's AttachDef.Manufacturer still resolves to e.g. AEG.
        for r, name_key in skipped:
            real = by_name_key.get(name_key) if name_key else None
            if real is not None:
                self._manu_cache[r.guid] = real
        if skipped:
            self.on_log("info", f"manufacturers: skipped {len(skipped)} paint/shop "
                                f"records without a manufacturer code")
        self._bump("manufacturers", n)

    def _manufacturer_ref(self, attach_def: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        if not attach_def:
            return None
        m = attach_def.get("Manufacturer")
        if isinstance(m, dict):
            gid = m.get("_RecordId_")
            if gid and gid in self._manu_cache:
                mc = self._manu_cache[gid]
                return {"code": mc["code"], "name": mc["name"], "className": mc["className"]}
        return None

    # ── ammunition ─────────────────────────────────────────────────────────────
    def extract_ammunition(self) -> None:
        d = self.out / "ammunition"
        d.mkdir(parents=True, exist_ok=True)
        n = 0

        def write_one(r: Record) -> None:
            nonlocal n
            if not _is_catalog_entity(_strip_type_prefix(r.name)):
                return
            resolved = self.df.record_to_dict(r, max_depth=12)
            rv = resolved.get("_RecordValue_", {})
            # damage block is nested under projectile params, not a flat `damage`
            # key — locate it generically by its channel field names.
            dmg = _damage_set(_dig(rv, "damage")) or _damage_set_anycase(
                _find_first_dict_with(
                    rv, ("DamagePhysical", "DamageEnergy", "DamageDistortion",
                         "DamageThermal", "DamageBiochemical", "DamageStun")))
            obj = {
                "className": _strip_type_prefix(r.name),
                "guid": r.guid,
                "speed": rv.get("speed"),
                "lifetime": rv.get("lifetime"),
                "size": rv.get("size"),
                "impactDamage": dmg,
                "raw": rv,  # keep everything (ammo schema is small + valuable)
                "source": self.source,
            }
            (d / f"{_safe_filename(obj['className'])}.json").write_text(
                json_text(obj, indent=2), encoding="utf-8")
            n += 1
            # Ammunition silhouette (kind `ammo`): only when the AmmoParams
            # record itself points at a mesh (projectile/shell geometry). Most
            # ballistic rounds are pure physics with none — those are skipped.
            self._note_silhouette_candidate("ammo", obj["className"], [rv])

        for r in self.df.records_by_type_name("AmmoParams"):
            self._guard("ammunition", r, write_one)
        self._bump("ammunition", n)

    # ── missions ───────────────────────────────────────────────────────────────
    def extract_missions(self) -> None:
        from .missions import extract_missions

        self._bump("missions", extract_missions(self.df, self._localized, self.out,
                                                self.source, self.on_log,
                                                contracts=self._blueprint_sources().missions,
                                                guard=self._guard))

    # ── Verse locations ─────────────────────────────────────────────────────────
    def extract_locations(self) -> None:
        """A failure here (unexpected real data) costs the locations, never the run."""
        if self.p4k is None:
            self.on_log("info", "locations: no open P4K — skipped")
            return
        try:
            from .starmap import extract_locations

            self._bump("locations", extract_locations(self.df, self._localized, self.p4k,
                                                      self.out, self.on_log))
        except Exception as exc:  # noqa: BLE001
            self.on_log("warn", f"locations skipped: {type(exc).__name__}: {exc}")

    def _blueprint_sources(self):
        """Contracts that award blueprints, once per run; a failure costs the link, never the run."""
        if self._bp_sources is None:
            from .blueprint_sources import BlueprintSources, build_blueprint_sources
            try:
                self._bp_sources = build_blueprint_sources(self.df, self._localized, self.on_log)
            except Exception as exc:  # noqa: BLE001
                self.on_log("warn", f"blueprint sources: {exc}")
                self._bp_sources = BlueprintSources()
        return self._bp_sources

    # ── blueprints ─────────────────────────────────────────────────────────────
    def extract_blueprints(self) -> None:
        """Project CraftingBlueprintRecord entries to BlueprintPayload JSON.

        Field names used here are UNCONFIRMED hypotheses (R1/R2 — see module-level
        _BP_* constants). Every field falls back to null if no candidate matches.
        We never crash on unexpected structure; all GUID stubs with no matching
        record are kept with className=null and emitted as a warn-count.

        Output shape (§6 BlueprintPayload): className, guid, type, recordTag, name,
          description, entityKind, category, categoryLabel, tier, craftTimeSeconds,
          dismantleTimeSeconds, dismantleEfficiency, ingredients, outputs,
          qualityRefs, gameplayProperties, poolClassName, isDefault,
          missionSource (see blueprint_sources.py), tags, raw, source.

        Ingredients shape (flattened; DB child table is Wave-1b's job):
          [{ className, guid, name, quantity, minQuality, role, raw }, ...]
        """
        d = self.out / "blueprints"
        d.mkdir(parents=True, exist_ok=True)

        # GUID -> className resolution cache for ingredient/output/category refs.
        # Built lazily from the full record list so we can resolve cross-refs.
        ref_cache: Dict[str, Optional[str]] = {}

        def _resolve_guid(guid: Optional[str]) -> Optional[str]:
            """Map a GUID string to a record className; None if unresolvable."""
            if not guid:
                return None
            if guid in ref_cache:
                return ref_cache[guid]
            rec = self.df.record_by_id(guid)
            className = _strip_type_prefix(rec.name) if rec else None
            ref_cache[guid] = className
            return className

        def _pick(d: Any, fields: tuple) -> Any:
            """Return first non-None value for any candidate field name in d."""
            if not isinstance(d, dict):
                return None
            for f in fields:
                v = d.get(f)
                if v is not None:
                    return v
            return None

        def _ref_stub(node: Any) -> Dict[str, Any]:
            """Extract {className, guid} from a DataForge GUID stub dict.

            A GUID stub looks like:
              {"_RecordId_": "...", "_RecordName_": "...", "_RecordPath_": "..."}
            or a resolved Record dict. Returns {className, guid}.
            """
            if not isinstance(node, dict):
                return {"className": None, "guid": None}
            guid = node.get("_RecordId_")
            # _RecordName_ is the full "Type.ClassName" form
            raw_name = node.get("_RecordName_")
            if raw_name:
                className = _strip_type_prefix(raw_name)
            else:
                className = _resolve_guid(guid)
            return {"className": className, "guid": guid}

        def _normalize_time(node: Any) -> Optional[float]:
            """Normalize a TimeValue_Partitioned struct to total seconds.

            VERIFIED: struct has @days, @hours, @minutes, @seconds.
            Scans generically; tries both @ and bare field names.
            Returns None if the struct is absent or has no recognizable fields.
            """
            if not isinstance(node, dict):
                return None
            # Search recursively for a dict that carries any of the time fields
            tv = _find_first_dict_with(
                node, ("@days", "days", "@hours", "hours", "@minutes",
                        "minutes", "@seconds", "seconds"),
                _max_depth=8)
            if tv is None:
                return None
            d_val = _to_float(_pick(tv, _TIME_DAYS_FIELDS)) or 0.0
            h_val = _to_float(_pick(tv, _TIME_HOURS_FIELDS)) or 0.0
            m_val = _to_float(_pick(tv, _TIME_MINS_FIELDS)) or 0.0
            s_val = _to_float(_pick(tv, _TIME_SECS_FIELDS)) or 0.0
            total = d_val * 86400 + h_val * 3600 + m_val * 60 + s_val
            return total if total > 0 else None

        def _craft_time(rv: Dict[str, Any]) -> Optional[float]:
            """Scan processSpecificData for ANY TimeValue_Partitioned struct.

            R2: fabrication process struct name unknown. We try all candidate
            field names for the process container and return the first valid time.
            craftTime and dismantleTime are emitted separately by the caller.
            """
            for pf in _BP_PROCESS_FIELDS:
                proc = rv.get(pf)
                if proc is None:
                    continue
                if isinstance(proc, list):
                    for item in proc:
                        t = _normalize_time(item)
                        if t is not None:
                            return t
                else:
                    t = _normalize_time(proc)
                    if t is not None:
                        return t
            # Also try a flat TimeValue_Partitioned directly on the record
            return _normalize_time(rv)

        def _cost_quantity(node: Any) -> Optional[float]:
            """Quantity off a CraftingCost_Resource `quantity` struct.

            VERIFIED shapes: ``SStandardCargoUnit{standardCargoUnits}`` (SCU)
            and ``SMicroCargoUnit{microSCU}``; a bare number is also accepted.
            """
            if isinstance(node, (int, float)) and not isinstance(node, bool):
                return float(node)
            if not isinstance(node, dict):
                return None
            scu = _to_float(node.get("standardCargoUnits"))
            if scu is not None:
                return scu
            micro = _to_float(node.get("microSCU"))
            if micro is not None:
                return micro / 1_000_000.0
            return _to_float(_pick(node, _BP_QTY_FIELDS))

        def _walk_costs(node: Any, slot: Optional[str], out: List[Dict[str, Any]],
                        depth: int = 0) -> None:
            """Collect CraftingCost_Resource leaves out of a cost tree.

            VERIFIED live structure (SC 4.x): a recipe's ``mandatoryCost`` is a
            ``CraftingCost_Select`` whose ``options`` hold either further
            ``CraftingCost_Select`` nodes (recipe slots, named via
            ``nameInfo.debugName`` / ``nameInfo.displayName``) or the
            ``CraftingCost_Resource`` leaves that name the actual material
            (``resource`` → ``ResourceType.<Material>``) plus ``quantity`` and
            ``minQuality``. Recursion is depth-capped so a cyclic/degenerate
            tree can never hang an extract.
            """
            if depth > 8 or not isinstance(node, dict):
                return
            struct = str(node.get("_Type_") or "")
            info = node.get("nameInfo")
            if isinstance(info, dict):
                label = info.get("debugName") or info.get("displayName")
                if isinstance(label, str) and label:
                    slot = label
            if struct == "CraftingCost_Resource" or "resource" in node:
                ref = _ref_stub(node.get("resource"))
                if ref["className"] or ref["guid"]:
                    out.append({
                        "className": ref["className"],
                        "guid": ref["guid"],
                        "name": None,
                        "quantity": _cost_quantity(node.get("quantity")),
                        "minQuality": _to_float(node.get("minQuality")),
                        "role": slot,
                        "raw": node,
                    })
                return
            for child in (node.get("options") or []):
                _walk_costs(child, slot, out, depth + 1)

        def _verified_ingredients(bp: Dict[str, Any]) -> List[Dict[str, Any]]:
            """Ingredients off the VERIFIED tiers[].recipe.costs cost tree."""
            out: List[Dict[str, Any]] = []
            tiers = bp.get("tiers")
            if not isinstance(tiers, list):
                return out
            for tier in tiers:
                if not isinstance(tier, dict):
                    continue
                recipe = tier.get("recipe")
                costs = recipe.get("costs") if isinstance(recipe, dict) else None
                if not isinstance(costs, dict):
                    continue
                _walk_costs(costs.get("mandatoryCost"), None, out)
                for opt in (costs.get("optionalCosts") or []):
                    _walk_costs(opt, None, out)
            return out

        def _project_ingredients(rv: Dict[str, Any],
                                  dangling_warn: list) -> List[Dict[str, Any]]:
            """Resolve ingredient list from any candidate field.

            Keeps dangling GUIDs (unresolvable) as {className: null, guid: <raw>}.
            Appends to dangling_warn so the caller can emit a single count log.
            """
            raw_list = None
            for f in _BP_INGREDIENTS_FIELDS:
                v = rv.get(f)
                if isinstance(v, list) and v:
                    raw_list = v
                    break
            if not raw_list:
                return []
            out = []
            for entry in raw_list:
                if not isinstance(entry, dict):
                    continue
                # The ingredient item ref may be a GUID stub or a nested ref field
                item_node = (entry.get("item") or entry.get("itemRef")
                             or entry.get("entity") or entry.get("entityRef")
                             or entry)
                ref = _ref_stub(item_node)
                if ref["className"] is None and ref["guid"]:
                    dangling_warn.append(ref["guid"])
                qty = _to_float(_pick(entry, _BP_QTY_FIELDS))
                min_q = _to_float(_pick(entry, _BP_MINQUALITY_FIELDS))
                role = _pick(entry, ("role", "ingredientRole", "resourceRole", "slot"))
                out.append({
                    "className": ref["className"],
                    "guid": ref["guid"],
                    "name": None,  # best-effort; resolve via the joined entity (v1)
                    "quantity": qty,
                    "minQuality": min_q,
                    "role": role if isinstance(role, str) else None,
                    "raw": entry,
                })
            return out

        n = 0
        total_dangling = 0
        # Dismantle yield is derived, not read: see _dismantle_global.
        dglobal = _dismantle_global(self.df)

        def write_one(r: Record) -> None:
            nonlocal n, total_dangling
            if not _is_catalog_entity(_strip_type_prefix(r.name)):
                return
            resolved = self.df.record_to_dict(r, max_depth=16)
            rv = resolved.get("_RecordValue_", {})
            # VERIFIED live: a CraftingBlueprintRecord carries EVERYTHING under a
            # single `blueprint` node (`CraftingBlueprint` for fabrication,
            # `GenericCraftingBlueprint` for the global dismantle record) —
            # category / blueprintName / processSpecificData / tiers all live
            # there, not at the record top level. This code read the top level
            # only, so category, output class and ingredients came back null for
            # every one of the 1595 live blueprints. Search the inner node first,
            # then fall back to the top level so an older layout still resolves.
            bp_node = rv.get("blueprint") if isinstance(rv.get("blueprint"), dict) else {}

            def _pick2(fields: tuple) -> Any:
                """First candidate hit in the blueprint node, then the record."""
                return _pick(bp_node, fields) if _pick(bp_node, fields) is not None \
                    else _pick(rv, fields)

            # name / description localization keys
            name_key = (_pick2(_BP_NAME_FIELDS)
                        or _pick(rv.get("Localization") if isinstance(
                            rv.get("Localization"), dict) else {}, _BP_NAME_FIELDS))
            desc_key = (_pick2(_BP_DESC_FIELDS)
                        or _pick(rv.get("Localization") if isinstance(
                            rv.get("Localization"), dict) else {}, _BP_DESC_FIELDS))

            # category ref → className string + localized label (§6)
            cat_node = _pick2(_BP_CATEGORY_FIELDS)
            category = None
            category_label = None
            if isinstance(cat_node, dict):
                category = _ref_stub(cat_node)["className"]
                cat_name_key = _pick(cat_node, _BP_NAME_FIELDS)
                category_label = (self._localized(cat_name_key)
                                  if isinstance(cat_name_key, str) else None)
            elif isinstance(cat_node, str):
                category = cat_node

            # output item ref(s) → outputs[] array (§6).
            # VERIFIED: the crafted entity is
            # blueprint.processSpecificData.entityClass (struct
            # CraftingProcess_Creation) — checked before the older candidates.
            psd = bp_node.get("processSpecificData")
            out_node = _pick(psd, _BP_OUTPUT_FIELDS) if isinstance(psd, dict) else None
            if out_node is None:
                out_node = _pick2(_BP_OUTPUT_FIELDS)
            output_qty = _to_float(_pick2(_BP_OUTPUT_QTY_FIELDS))
            outputs: List[Dict[str, Any]] = []
            for on in (out_node if isinstance(out_node, list) else [out_node]):
                if not isinstance(on, dict):
                    continue
                oref = _ref_stub(on)
                outputs.append({
                    "className": oref["className"],
                    "guid": oref["guid"],
                    "name": None,  # best-effort; resolve via the joined entity (v1)
                    "quantity": output_qty,
                    "raw": on,
                })
            if not outputs and output_qty is not None:
                outputs.append({"className": None, "guid": None,
                                "name": None, "quantity": output_qty, "raw": {}})

            # craft / dismantle times + dismantle efficiency.
            # VERIFIED: fabrication = CraftingProcess_Creation with the craft time
            # on tiers[].recipe.costs.craftTime (TimeValue_Partitioned, BARE field
            # names days/hours/minutes/seconds — no '@' prefix); dismantle =
            # GenericCraftingProcess_Dismantle with efficiency + dismantleTime
            # inline. Dismantle is still identified by "_Type_" containing
            # "dismantle"; everything else is fabrication.
            craft_time: Optional[float] = None
            dismantle_time: Optional[float] = None
            dismantle_eff: Optional[float] = None
            proc_data = (bp_node.get("processSpecificData")
                         or rv.get("processSpecificData")
                         or rv.get("processData") or [])
            for proc in (proc_data if isinstance(proc_data, list) else [proc_data]):
                if not isinstance(proc, dict):
                    continue
                t = _normalize_time(proc)
                stype = (proc.get("_Type_") or "").lower()
                if "dismantle" in stype:
                    if dismantle_time is None:
                        dismantle_time = t
                    if dismantle_eff is None:
                        dismantle_eff = _to_float(_pick(proc, ("@efficiency", "efficiency")))
                elif craft_time is None and t is not None:
                    craft_time = t
            # Fallback: any TimeValue_Partitioned anywhere on the record
            if craft_time is None and dismantle_time is None:
                craft_time = _craft_time(bp_node) or _craft_time(rv)

            # ingredients (flattened into codex_blueprint_ingredients rows by the
            # uploader). VERIFIED cost tree first, legacy candidate-field scan as
            # the fallback.
            dangling: list = []
            ingredients = _verified_ingredients(bp_node)
            if not ingredients:
                ingredients = _project_ingredients(rv, dangling)
            total_dangling += len(dangling)

            # quality refs (v1: store className refs only; simulator deferred — R3)
            quality_refs = {
                "distribution": _ref_stub(_pick(rv, ("qualityDistribution",
                    "craftingQualityDistribution", "distribution")) or {})["className"],
                "quantization": _ref_stub(_pick(rv, ("qualityQuantization",
                    "craftingQualityQuantization", "quantization")) or {})["className"],
            }
            gp_node = _pick(rv, ("gameplayProperties", "craftingGameplayProperties",
                                 "properties", "gameplayPropertyDefs"))
            gameplay_properties = [
                _ref_stub(g)["className"]
                for g in (gp_node if isinstance(gp_node, list) else [])
                if isinstance(g, dict) and _ref_stub(g)["className"]
            ]
            pool_node = _pick(rv, ("pool", "blueprintPool", "poolRecord", "rewardPool"))
            pool_class = (_ref_stub(pool_node)["className"] if isinstance(pool_node, dict)
                          else pool_node if isinstance(pool_node, str) else None)
            default_node = _pick(rv, ("isAvailableByDefault", "availableByDefault",
                                      "isDefault", "@isAvailableByDefault"))
            is_default = bool(default_node) if isinstance(default_node, bool) else None
            tier_val = _to_float(_pick(rv, ("tier", "Tier", "blueprintTier", "craftingTier")))
            tags_node = _pick(rv, ("tags", "Tags"))
            tags = ([t for t in tags_node if isinstance(t, str)]
                    if isinstance(tags_node, list) else [])

            obj = {
                "className": _strip_type_prefix(r.name),
                "guid": r.guid,
                "type": r.type,
                "recordTag": r.tag,
                "name": self._localized(name_key if isinstance(name_key, str) else None),
                "description": self._localized(desc_key if isinstance(desc_key, str) else None),
                "entityKind": "blueprint",
                "category": category,
                "categoryLabel": category_label,
                "tier": int(tier_val) if tier_val is not None else None,
                "craftTimeSeconds": craft_time,
                "dismantleTimeSeconds": dismantle_time,
                "dismantleEfficiency": dismantle_eff,
                # Derived from the recipe + GlobalGenericDismantle; null = unknown.
                "dismantleYield": _dismantle_yield(
                    bp_node, dglobal["efficiency"], dglobal["resources"],
                    _ref_stub, _cost_quantity),
                "dismantlable": _dismantlable(
                    outputs[0]["className"] if len(outputs) == 1 else None,
                    dglobal["efficiency"], dglobal["entities"]),
                "ingredients": ingredients,
                "outputs": outputs,
                "qualityRefs": quality_refs,
                "gameplayProperties": gameplay_properties,
                "poolClassName": pool_class,
                "isDefault": is_default,
                # Contracts that award it (blueprint_sources.py); null = no contract does.
                "missionSource": self._blueprint_sources().by_blueprint.get(_strip_type_prefix(r.name)),
                "tags": tags,
                "raw": rv,
                "source": self.source,
            }
            (d / f"{_safe_filename(obj['className'])}.json").write_text(
                json_text(obj, indent=2), encoding="utf-8")
            n += 1

        # Ignore Legacy* record types (they are covered by the generic dump)
        for r in self.df.records_by_type_name("CraftingBlueprintRecord"):
            self._guard("blueprints", r, write_one)

        if total_dangling:
            self.on_log("warn", f"blueprints: {total_dangling} ingredient GUID(s) "
                                "unresolvable (kept with className=null)")
        self._bump("blueprints", n)

    # ── entities (ships / weapons / components / items) ────────────────────────
    def extract_entities(self) -> None:
        ships_d = self.out / "ships"; ships_d.mkdir(parents=True, exist_ok=True)
        wpn_d = self.out / "weapons"; wpn_d.mkdir(parents=True, exist_ok=True)
        comp_d = self.out / "components"; comp_d.mkdir(parents=True, exist_ok=True)
        item_d = self.out / "items"; item_d.mkdir(parents=True, exist_ok=True)

        n_ship = n_wpn = n_comp = n_item = n_skip = 0
        # Vehicles the path roots missed and only VehicleComponentParams caught —
        # logged so a directory rename shows up as a number instead of silently
        # shrinking the ship catalog again.
        n_offroot = 0
        self._hp_unresolved = {}
        self._cargo_gaps = {}
        ents = self.df.records_by_type_name("EntityClassDefinition")
        total = len(ents)
        for key, n in self.plan_entity_totals(ents).items():
            self.on_expected(key, n)
        # Walk the catalogs in the order the UI lays them out (ships → components
        # → weapons → items), not in DataCore record order — so the category
        # bars fill left to right instead of all creeping up at once.
        if len(self._planned_kinds) == total:
            ents = [ents[j] for j in _category_order(self._planned_kinds)]
        last_emit = 0.0

        def write_one(r: Record) -> None:
            nonlocal n_ship, n_wpn, n_comp, n_item, n_offroot
            fn = _norm_path(r.filename)
            resolved = self.df.record_to_dict(r, max_depth=20)
            comps = _components_of(resolved)
            attach = _attach_def(comps)
            atype = attach.get("Type") if attach else None
            kind = _classify_entity(fn, comps, attach)
            # A vehicle filed outside the known roots only matched through its
            # component — logged so a directory rename shows up as a number.
            if kind == "ships" and not _VEHICLE_ROOT_RE.search(fn):
                n_offroot += 1

            if kind == "ships":
                obj = self._project_ship(r, resolved, comps, attach)
                ships_d.joinpath(f"{_safe_filename(obj['className'])}.json").write_text(
                    json_text(obj, indent=2), encoding="utf-8")
                n_ship += 1
                self._note_silhouette_candidate("ship", obj["className"], comps,
                                                ground="/groundvehicles/" in fn)
            elif kind == "weapons":
                obj = self._project_weapon(r, resolved, comps, attach, atype)
                wpn_d.joinpath(f"{_safe_filename(obj['className'])}.json").write_text(
                    json_text(obj, indent=2), encoding="utf-8")
                n_wpn += 1
                self._note_silhouette_candidate("weapon", obj["className"], comps)
            elif kind == "components":
                obj = self._project_component(r, resolved, comps, attach, atype)
                comp_d.joinpath(f"{_safe_filename(obj['className'])}.json").write_text(
                    json_text(obj, indent=2), encoding="utf-8")
                n_comp += 1
                self._note_silhouette_candidate("component", obj["className"], comps)
            elif kind == "items":
                # any other attachable item — generic item projection. Personal
                # armor/clothing pieces additionally carry a generic stat block
                # (SCItemSuitArmorParams / SCItemClothingParams via _component_stats).
                obj = self._project_item(r, resolved, comps, attach, atype)
                item_d.joinpath(f"{_safe_filename(obj['className'])}.json").write_text(
                    json_text(obj, indent=2), encoding="utf-8")
                n_item += 1
                # Every item with a mesh gets a silhouette (tiles for armor,
                # tools, consumables, ...). Silhouette kind is `item`, not
                # `armor` — these land in `items/`/`codex_items` on the website
                # (web kind `item`); the DB enum's `armor` value stays unused.
                self._note_silhouette_candidate("item", obj["className"], comps)
            # entities with no AttachDef (rooms, AI templates, etc.) are still
            # captured by dump_all_records().

        for i, r in enumerate(ents):
            # Filter dev/test scaffolding + NPC/derelict/world variants out of the
            # typed catalogs (ships/weapons/components/items) up front — same rule
            # for every entity type. Cheap name check before the costly resolve;
            # the raw record is still captured by dump_all_records().
            if not _is_catalog_entity(_strip_type_prefix(r.name)):
                n_skip += 1
                continue
            self._guard("entities", r, write_one)

            now = time.monotonic()
            if now - last_emit >= _COUNT_EMIT_S:
                # Live counters (the category bars) + a smooth "scanned i of
                # total" line. Time-based, not every N records: with the
                # catalogs sorted, the 349 slow ships would otherwise sit at 0
                # and then jump to full in one step.
                last_emit = now
                self.on_count("ships", n_ship)
                self.on_count("weapons", n_wpn)
                self.on_count("components", n_comp)
                self.on_count("items", n_item)
                self.on_count("skins", self._skins_total)
                self.on_progress("entities", current=i, total=total,
                                 pct=_mapped_pct(i, total, *self._pct_entities))

        self.on_progress("entities", current=total, total=total, pct=self._pct_entities[1])
        self._log_unresolved_hardpoints()
        self._log_cargo_grid_gaps()
        self.on_log("info", f"catalog: {n_ship} ships · {n_wpn} weapons · "
                            f"{n_comp} components · {n_item} items · "
                            f"{self._skins_total} skins "
                            f"({n_skip} dev/NPC variants skipped)")
        if n_offroot:
            self.on_log("warn", f"ships: {n_offroot} vehicle(s) matched only by "
                                f"{_VEHICLE_COMPONENT} — outside the known entity "
                                f"roots; check whether CIG moved a directory")
        self._bump("ships", n_ship)
        self._bump("weapons", n_wpn)
        self._bump("components", n_comp)
        self._bump("items", n_item)
        self._bump("skins", self._skins_total)

    # ── planning pre-pass ────────────────────────────────────────────────────
    def plan_entity_totals(self, ents: List[Record]) -> Dict[str, int]:
        """Count how many entities each typed catalog WILL receive, before the
        projection loop starts — the "y" in the UI's "x von y" per category.

        Same catalog filter and the same ``_classify_entity`` as the loop, but
        resolved only ``_CLASSIFY_DEPTH`` deep (AttachDef.Type + component
        type names), which is a fraction of the full projection resolve. A
        record that fails to resolve here is skipped (the loop will report it)
        rather than aborting the plan; the totals then err low by that record.
        """
        expected: Counter = Counter()
        total = len(ents)
        # Per-record verdict, aligned with ``ents`` — lets the projection loop
        # walk the catalogs in display order without classifying twice.
        self._planned_kinds = [None] * total
        for i, r in enumerate(ents):
            if not _is_catalog_entity(_strip_type_prefix(r.name)):
                continue
            try:
                resolved = self.df.record_to_dict(r, max_depth=_CLASSIFY_DEPTH)
                comps = _components_of(resolved)
                kind = _classify_entity(_norm_path(r.filename), comps, _attach_def(comps))
            except Exception:  # noqa: BLE001 — the projection loop reports it
                continue
            if kind:
                expected[kind] += 1
                self._planned_kinds[i] = kind
            if i % 2000 == 0:
                self.on_progress("classify", current=i, total=total, pct=self._pct_entities[0])
        self.on_log("info", "planned catalog: " + " · ".join(
            f"{expected.get(k, 0)} {k}" for k in ("ships", "weapons", "components", "items")))
        return dict(expected)

    # ── asset helpers (preview image + dimensions) ─────────────────────────────
    def _display_icon(self, resolved: Dict[str, Any]) -> Optional[str]:
        """The entity's displayIcon path from StaticEntityClassData (if any)."""
        secd = resolved.get("_RecordValue_", {}).get("StaticEntityClassData")
        if not isinstance(secd, list):
            return None
        for entry in secd:
            if isinstance(entry, dict):
                icon = entry.get("displayIcon")
                if isinstance(icon, str) and icon:
                    return icon
        return None

    def _preview_image(self, resolved: Dict[str, Any]) -> Optional[str]:
        """Convert the entity's displayIcon DDS to a deduped WebP; return its name."""
        if not self._assets:
            return None
        return self._assets.resolve(self._display_icon(resolved))

    def _hull_path(self, comps) -> Optional[str]:
        """Normalized (Data/-rooted) whole-ship .cga/.cgf mesh path, or None.

        The mesh path lives on a component (e.g. SGeometryResourceParams) whose
        `Geometry` field is an SGeometryNodeParams: comp.Geometry.Geometry.Geometry.path.
        First try that documented nesting; then fall back to a generic deep
        search for ANY .cga/.cgf path string (the nesting depth has varied
        across patches). No per-ship special-casing — same scan for every hull.
        Shared by dimensions parsing and skin-catalog discovery."""
        from .geometry import normalize_geometry_path
        path = None
        for c in comps:
            g = c.get("Geometry")
            if isinstance(g, dict):
                p = _dig(g, "Geometry", "Geometry", "path")
                if isinstance(p, str) and p.lower().endswith((".cga", ".cgf")):
                    path = p
                    break
        if path is None:
            # generic fallback: first .cga/.cgf path anywhere on a component
            for c in comps:
                cand = _find_geometry_path(c)
                if cand:
                    path = cand
                    break
        return normalize_geometry_path(path)

    def _dimensions(self, comps) -> Optional[Dict[str, Any]]:
        """Real-world L/W/H (metres) from the ship's .cga geometry bounding box."""
        if self.p4k is None:
            return None
        from .geometry import bbox_from_cga_bytes
        key = self._hull_path(comps)
        if not key:
            return None
        if key in self._dim_cache:
            return self._dim_cache[key]
        dims = None
        try:
            # case-insensitive lookup
            if not hasattr(self, "_p4k_lower"):
                self._p4k_lower = {n.lower(): n for n in self.p4k.namelist()}
            entry = self._p4k_lower.get(key.lower())
            if entry:
                with self.p4k.open(self.p4k.getinfo(entry)) as f:
                    dims = bbox_from_cga_bytes(f.read())
        except Exception as exc:  # noqa: BLE001 — best-effort
            self.on_log("warn", f"dimensions failed for {key}: {exc}")
        self._dim_cache[key] = dims
        return dims

    def _helper_nodes(self, comps) -> Dict[str, Dict[str, Any]]:
        """Named node transforms of this entity's hull mesh (cached per mesh).

        Same ``.cga`` the dimensions come from, so hardpoint positions and the
        bounding box share one coordinate space. Cached by mesh path because
        variants of a ship reuse the same hull, and each parse walks a few
        hundred node records. Best-effort: any failure means "no positions",
        never an aborted ship.
        """
        if self.p4k is None:
            return {}
        from .geometry import helpers_from_cga_bytes
        key = self._hull_path(comps)
        if not key:
            return {}
        cached = self._helper_cache.get(key)
        if cached is not None:
            return cached
        helpers: Dict[str, Dict[str, Any]] = {}
        try:
            if not hasattr(self, "_p4k_lower"):
                self._p4k_lower = {n.lower(): n for n in self.p4k.namelist()}
            entry = self._p4k_lower.get(key.lower())
            if entry:
                with self.p4k.open(self.p4k.getinfo(entry)) as f:
                    helpers = helpers_from_cga_bytes(f.read())
        except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
            self.on_log("warn", f"helper nodes failed for {key}: {exc}")
            helpers = {}
        self._helper_cache[key] = helpers
        return helpers

    def _hardpoint_positions(
        self, comps, item_ports: List[Dict[str, Any]],
        loadout: List[Dict[str, Any]], dims: Optional[Dict[str, Any]],
    ) -> Dict[str, Any]:
        """``{transforms, frame}`` — where each of this ship's ports sits on the hull.

        Joins the projected item ports + default-loadout port names against the
        hull mesh's helper nodes (see :mod:`sc_extract.hardpoints`). Ships only:
        every lookup costs one mesh parse, and the hull is the only mesh whose
        hardpoint layout a player reads. Returns empty dicts when the mesh has no
        readable node table — the consumer then shows no positions at all rather
        than approximations.
        """
        from .hardpoints import hardpoint_frame, port_helper_offset, resolve_hardpoint_transforms
        helpers = self._helper_nodes(comps)
        if not helpers:
            return {"transforms": {}, "frame": None, "unresolved": []}
        # The helper offset lives on the raw SItemPortDef only; it is joined in
        # here rather than carried on the projected itemPorts rows (#794).
        ipc = _find_component(comps, "SItemPortContainerComponentParams") or {}
        # Keyed like the resolver matches port names (stripped, case-folded),
        # so a projection that normalises the name still finds its offset.
        offsets = {(p.get("Name") or "").strip().lower(): port_helper_offset(p)
                   for p in ipc.get("Ports") or [] if isinstance(p, dict)}
        unresolved: List[str] = []
        transforms = resolve_hardpoint_transforms(
            helpers,
            item_ports=[dict(p, helperOffset=offsets.get(
                            (p.get("portName") or "").strip().lower()))
                        for p in item_ports],
            loadout_port_names=[e.get("itemPortName") for e in loadout],
            unresolved=unresolved,
            reject_origin=True,
        )
        if not transforms:
            return {"transforms": {}, "frame": None, "unresolved": unresolved}
        frame = hardpoint_frame([t["position"] for t in transforms.values()], dims)
        return {"transforms": transforms, "frame": frame, "unresolved": unresolved}

    def _log_unresolved_hardpoints(self) -> None:
        """One line naming the ships whose ports matched only the hull origin.

        Those ports get no position at all (rather than a marker on the ship's
        origin); this line is where a run shows which hulls still need a better
        source for them (#794)."""
        found = self._hp_unresolved
        if not found:
            return
        worst = sorted(found.items(), key=lambda kv: (-len(kv[1]), kv[0]))
        listed = ", ".join(f"{cls} ({len(ports)})" for cls, ports in worst[:20])
        more = f" … +{len(worst) - 20} more" if len(worst) > 20 else ""
        self.on_log("warn", f"hardpoints: {len(worst)} ship(s) with ports resolved only "
                            f"to the hull origin (no position emitted): {listed}{more}")

    # Gap reasons that leave the holotable without a grid it should show. noClass
    # (port empty in the default loadout) and a bare sum difference (cargoScu also
    # counts ore/resource containers, which are no cargo grids) are expected (#417).
    _CARGO_GAP_WARN = ("noDims", "noPos")

    def _note_cargo_grids(self, cls: str, total: Any, located: Any, gaps: List[Dict[str, str]]) -> None:
        """Per-ship cargo-grid line at `info`; the gaps are kept for the one
        rollup `_log_cargo_grid_gaps` writes at the end of the run (#417)."""
        differs = isinstance(total, (int, float)) and total and located != total
        if not (gaps or differs):
            return
        unplaced = ", ".join(g["port"] + " (" + g["reason"] + ")" for g in gaps) or "none (sum differs)"
        self.on_log("info", f"cargo grids of {cls}: {located} of {total if total is not None else '?'} SCU "
                            f"located; unplaced ports: {unplaced}")
        if gaps:
            self._cargo_gaps.setdefault(cls, []).extend(g["reason"] for g in gaps)

    def _log_cargo_grid_gaps(self) -> None:
        """One line for every ship with unplaced cargo-grid ports: count per reason
        and the 20 worst ships. `warn` only while a noDims/noPos gap exists — those
        are the holotable's real data gaps; the rest is expected and stays `info`."""
        found = getattr(self, "_cargo_gaps", None) or {}
        if not found:
            return
        counts: Dict[str, int] = {}
        for reasons in found.values():
            for r in reasons:
                counts[r] = counts.get(r, 0) + 1

        def severity(reasons: List[str]) -> int:
            return sum(1 for r in reasons if r in self._CARGO_GAP_WARN)

        worst = sorted(found.items(), key=lambda kv: (-severity(kv[1]), -len(kv[1]), kv[0]))
        level = "warn" if any(severity(r) for r in found.values()) else "info"
        by_reason = ", ".join(f"{r} {n}" for r, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])))
        listed = ", ".join(
            f"{cls} (" + ", ".join(f"{r} {reasons.count(r)}" for r in sorted(set(reasons))) + ")"
            for cls, reasons in worst[:20])
        more = f" … +{len(worst) - 20} more" if len(worst) > 20 else ""
        self.on_log(level, f"cargo grids: {len(worst)} ship(s) with unplaced grid ports ({by_reason}): "
                           f"{listed}{more}")

    def _skin_catalog(self, class_name: str, comps) -> List[Dict[str, Any]]:
        """Liveries (paint skins) for a ship, as a sub-property of its record.

        Derives the ship's manufacturer/folder from the already-resolved hull
        mesh path (no hard-coded ship table) and returns the cheap paint catalog
        — id, name, description, icon, and whether a 3D material exists. The
        heavy glb build is a separate, cached step; this only enumerates.
        Best-effort: any failure yields an empty list, never aborts the ship."""
        if self.p4k is None:
            return []
        hull = self._hull_path(comps)
        if not hull:
            return []
        from .ship_discovery import ShipDiscovery, ref_from_hull
        if self._skin_disco is None:
            self._skin_disco = ShipDiscovery(self.p4k)
            self._skin_disco.build_index()
        ref = ref_from_hull(class_name, hull)
        if ref is None:
            return []
        dc = self._datacore_paints(comps)
        if dc is not None:
            ref.base_mtl = dc["base_mtl"]
        try:
            cat = self._skin_disco.catalog(ref, hull_cga=hull)
        except Exception as exc:  # noqa: BLE001 — one ship's skins must not fail the run
            self.on_log("warn", f"skin catalog for {class_name}: {type(exc).__name__}: {exc}")
            return []
        build_paints = None
        if dc is not None and dc["paints"]:
            cat, build_paints = _merge_paint_catalog(cat, dc["paints"])
        # Record ships with a buildable (material-backed) paint for the glb build.
        # "Material-backed" is the same rule discover() applies, not "has a hull"
        # — see ShipDiscovery.catalog (#512).
        if any(c.get("has_material") for c in cat):
            entry = {
                "ship_id": ref.ship_id, "mfr": ref.mfr,
                "ship": ref.ship, "series_token": ref.series_token,
                "root": ref.root,
            }
            if build_paints is not None:
                entry["paints"] = build_paints
            if ref.base_mtl:
                entry["base_mtl"] = ref.base_mtl
            self._skin_build_refs.append(entry)
        else:
            # Counted, not logged per ship: a full catalog run rejects hundreds.
            self._skin_build_rejected += 1
        return cat

    # ── liveries from the DataCore ───────────────────────────────────────────
    # VERIFIED LIVE 4.10.2 (MISC_Starlancer_Max / _TAC, GRIN_ROC, AEGS_Idris_P):
    # the ship entity's SGeometryResourceParams lists the hull once at the top
    # and then ONE SubGeometry per livery — `Tags` is the paint item's own tag
    # (`Paint_Starlancer_Grey_White_Grey`), `Material` that livery's .mtl
    # (empty for tint-only paints such as the ArcCorp / Hurston liveries,
    # which recolour the base material). The paint ITEM
    # (`EntityClassDefinition.Paint_*`, AttachDef.Type "Paints") carries the
    # store name and description. Before this, liveries were guessed from
    # PaintColorLogos file names: the Starlancer MAX listed a TAC camo and 8 of
    # its 14 liveries, the TAC none, and names fell back to "starlancer
    # Starlancer Beige Darkblue White".
    _PAINT_PLACEHOLDER = ("<= placeholder =>", "placeholder")

    def _paint_index(self) -> Dict[str, Dict[str, Any]]:
        """paint tag (lower) -> {class, name, description} over every paint
        item with a real store name. Built once per run."""
        idx = getattr(self, "_paint_idx", None)
        if idx is not None:
            return idx
        idx = {}
        for rec in self.df.records_by_type_name("EntityClassDefinition"):
            cn = _strip_type_prefix(rec.name)
            if not cn.lower().startswith("paint_"):
                continue
            try:
                comps = _components_of(self.df.record_to_dict(rec, max_depth=4))
            except Exception as exc:  # noqa: BLE001 — one bad paint never aborts a run
                self.on_log("warn", f"paint resolve failed for {cn}: {exc}")
                continue
            attach = _attach_def(comps) or {}
            if str(attach.get("Type") or "").lower() != "paints":
                continue
            loc = attach.get("Localization") or {}
            name = str((self._localized(loc.get("Name")) or {}).get("en") or "")
            if not name or name.startswith("@") or name.strip().lower() in self._PAINT_PLACEHOLDER:
                continue
            desc = str((self._localized(loc.get("Description")) or {}).get("en") or "")
            if desc.startswith("@") or desc.strip().lower() in self._PAINT_PLACEHOLDER:
                desc = ""
            info = {"class": cn, "name": name.strip(), "description": desc.strip()}
            # The `@`-token is the paint's own tag (what SubGeometry.Tags names);
            # the class name is the fallback (the token is missing on a few).
            for tok in str(attach.get("Tags") or "").split():
                if tok.startswith("@") and len(tok) > 1:
                    idx.setdefault(tok[1:].lower(), info)
            idx.setdefault(cn.lower(), info)
        self._paint_idx = idx
        return idx

    def _datacore_paints(self, comps) -> Optional[Dict[str, Any]]:
        """``{base_mtl, paints:[{id, name, description, mtl, paintClass}]}`` from
        the ship's own geometry + the paint items, or None when the ship's
        geometry lists no livery SubGeometry at all (then the heuristic
        catalog stands)."""
        geo = _find_component(comps, "SGeometryResourceParams")
        node = geo.get("Geometry") if isinstance(geo, dict) else None
        if not isinstance(node, dict):
            return None
        def _mtl(n: Dict[str, Any]) -> Optional[str]:
            path = _dig(n, "Geometry", "Material", "path")
            if not isinstance(path, str) or not path.lower().endswith(".mtl"):
                return None
            # Same Data/-rooted, forward-slash key as the hull mesh path (the
            # DataCore mixes `\` and `/`, see the Citcon2954 livery).
            norm = path.replace("\\", "/").strip().lstrip("/")
            return norm if norm.lower().startswith("data/") else "Data/" + norm

        subs = node.get("SubGeometry")
        if not isinstance(subs, list) or not subs:
            return None
        index = self._paint_index()
        paints: List[Dict[str, Any]] = []
        seen = set()
        for sub in subs:
            if not isinstance(sub, dict):
                continue
            tag = str(sub.get("Tags") or "").strip()
            info = index.get(tag.lower()) if tag else None
            if info is None or info["class"] in seen:
                continue
            seen.add(info["class"])
            paints.append({
                "id": _paint_id(info["class"]),
                "name": info["name"],
                "description": info["description"],
                "mtl": _mtl(sub),
                "paintClass": info["class"],
            })
        return {"base_mtl": _mtl(node), "paints": paints}

    def _write_skin_build_manifest(self) -> None:
        """Drop skins/_build_manifest.json listing every ship with a buildable
        paint. The follow-on 3D-glb build reads this instead of manual ship
        input, so skins ride along the normal extract → upload flow."""
        skins_dir = self.out / "skins"
        skins_dir.mkdir(parents=True, exist_ok=True)
        (skins_dir / "_build_manifest.json").write_text(
            json.dumps({"ships": self._skin_build_refs}, ensure_ascii=False, indent=2),
            encoding="utf-8")
        self.on_log("info", f"skin build manifest: {len(self._skin_build_refs)} "
                            f"ship(s) with buildable liveries")
        if self._skin_build_rejected:
            self.on_log("info", f"skin build manifest: {self._skin_build_rejected} "
                                f"ref(s) skipped — hull but no resolvable material "
                                f"(wrecks, debris, non-liveried entities)")

    def _note_silhouette_candidate(self, kind: str, class_name: str, comps,
                                   ground: bool = False) -> None:
        """Record an entity with a resolvable mesh for the sibling silhouette
        build step (`silhouette_export.py`) — mirrors `_write_skin_build_manifest`
        for the 3D-hull build. An entity without a mesh path is simply not
        listed; the build step never invents a silhouette for one that has no
        geometry to trace.

        Every kind without a traceable mesh gets a `no_mesh` skip (#1004) — before,
        only ships did, so thousands of items and weapons had neither a silhouette
        nor a reason. The detail names the mesh format when the record carries a
        geometry path the tracer does not read yet (`.skin` / `.chr` / `.cdf`, the
        usual case for armour, helmets and many FPS weapons)."""
        mesh = self._hull_path(comps)
        if mesh:
            entry = {"kind": kind, "class_name": class_name, "mesh": mesh}
            # Ground vehicles stay kind "ship" (one codex table) — the flag only
            # feeds the Verse-hub constellation's ship/ground label.
            if ground:
                entry["ground"] = True
            self._silhouette_candidates.append(entry)
            return
        other = None
        for c in comps:
            other = _find_untraced_mesh_path(c)
            if other:
                break
        if other:
            ext = other.rsplit(".", 1)[-1].lower()
            detail = f".{ext} mesh is not traced yet: {other}"
        else:
            detail = "no .cga/.cgf geometry path on the entity record"
        self._silhouette_skips.append({
            "kind": kind, "className": class_name, "reason": "no_mesh", "detail": detail[:300],
        })

    def _write_silhouette_manifest(self) -> None:
        """Drop silhouettes/_build_manifest.json listing every ship / weapon /
        component / item / ammunition entity with a resolvable mesh. The follow-on silhouette
        build (`silhouette_export.py`, driven the same way the skin glb build
        is) reads this instead of re-walking every entity."""
        d = self.out / "silhouettes"
        d.mkdir(parents=True, exist_ok=True)
        (d / "_build_manifest.json").write_text(
            json.dumps({"entities": self._silhouette_candidates,
                        "skips": self._silhouette_skips}, ensure_ascii=False, indent=2),
            encoding="utf-8")
        by_kind: Dict[str, int] = {}
        for e in self._silhouette_candidates:
            by_kind[e["kind"]] = by_kind.get(e["kind"], 0) + 1
        self.on_log("info", f"silhouette build manifest: {len(self._silhouette_candidates)} "
                            f"entit(y/ies) with a mesh ({by_kind})")

    # ── typed projections ──────────────────────────────────────────────────────
    # Leaf field names that carry a localization @-key for name/description.
    # AttachDef.Localization.{Name,Description} is the primary source; some
    # entity types (notably ships via VehicleComponentParams, and a few items)
    # carry the key under a differently-named field. We fall back to a generic
    # deep search so descriptions are populated for every entity type that has
    # one, with NO per-ship special-casing.
    # TODO(phase2-verify): confirm the fallback leaf names against a real P4K.
    _NAME_KEY_FIELDS = ("Name", "name", "localizedName", "displayName",
                        "vehicleName")
    _DESC_KEY_FIELDS = ("Description", "description", "localizedDescription",
                        "displayDescription")

    def _loc_key_from(self, *sources, fields: tuple) -> Optional[str]:
        """First field value that looks like a localization key (a non-empty
        string), searched in order across the given source dicts."""
        for src in sources:
            if not isinstance(src, dict):
                continue
            val = _find_first_key(src, fields)
            if isinstance(val, str) and val and val not in (
                    "@LOC_EMPTY", "@LOC_PLACEHOLDER"):
                return val
        return None

    def _base_entity(self, r: Record, resolved, comps, attach) -> Dict[str, Any]:
        loc = attach.get("Localization") if attach else None
        name_key = loc.get("Name") if isinstance(loc, dict) else None
        desc_key = loc.get("Description") if isinstance(loc, dict) else None
        # Generic fallback: many entity types don't carry the loc key under
        # AttachDef.Localization. Search the AttachDef, then the whole record.
        rv = resolved.get("_RecordValue_", {})
        if not name_key:
            name_key = self._loc_key_from(attach, rv, fields=self._NAME_KEY_FIELDS)
        if not desc_key:
            desc_key = self._loc_key_from(attach, rv, fields=self._DESC_KEY_FIELDS)
        base = {
            "className": _strip_type_prefix(r.name),
            "guid": r.guid,
            "type": r.type,
            "recordTag": r.tag,
            "name": self._localized(name_key),
            "description": self._localized(desc_key),
            "manufacturer": self._manufacturer_ref(attach),
            "tags": _tags(attach),
            "iconPath": None,  # raw DDS path deferred; previewImage is the usable art
            "previewImage": self._preview_image(resolved),  # WebP filename or null
            "source": self.source,
        }
        # Colour still of the item's 3D model (#402); absent when none exists.
        renders = getattr(self, "_renders", None)  # a bare instance (specs) has none
        render = renders.resolve(base["className"]) if renders else None
        if render:
            base["renderImage"] = render
        # Turret / gimbal mounts land in weapons/, components/ or items/
        # depending on their AttachDef.Type — the traverse rides on the shared
        # base so every projection carries it. Absent for non-turrets.
        movement = _turret_movement(comps)
        if movement:
            base["turretMovement"] = movement
        return base

    # Struct names whitelisted for the ship-level `stats` block. Deliberately an
    # allowlist, NOT the item/component blacklist (_SKIP_COMPONENT_STATS) — a
    # ship's Components list is much larger and noisier than a weapon/item's
    # (dozens of entries: every hardpoint's default-loadout stub, geometry,
    # audio…), so dumping "everything not skipped" here would balloon every
    # ship payload for little value. Extend this set deliberately, one struct
    # at a time, as new ship-level stat needs arise (PR A: signature only).
    _SHIP_STATS_WHITELIST = {"SSCSignatureSystemParams"}

    # The ship's own energy-weapon ammo pool (4.x resource network): the
    # weapons' power pips fill a SHIP-level regen pool that every energy gun
    # draws its `regen.requestedAmmoLoad` / `requestedRegenPerSec` from. The
    # struct lives on the vehicle entity, not on an item, and its exact name
    # was not verifiable without a local Data.p4k when this was written — so
    # every vehicle component whose type names a weapon regen pool or the
    # capacitor assignment is kept (both are small scalar structs). Check
    # `payload.stats` of the Nomad after the next upload.
    _SHIP_STATS_PATTERN = re.compile(r"RegenPool|CapacitorAssignment", re.IGNORECASE)

    def _ship_stats(self, comps) -> Dict[str, Any]:
        """Whitelist-only stats block for ships, same struct-keyed shape as
        `_component_stats()` (one level of nested-struct flattening as
        `Sub.field`). Ships get no `stats` key at all when the whitelist finds
        nothing — never an empty object."""
        stats: Dict[str, Any] = {}
        for c in comps:
            t = c.get("_Type_")
            if t not in self._SHIP_STATS_WHITELIST and not (
                isinstance(t, str) and self._SHIP_STATS_PATTERN.search(t)
            ):
                continue
            flat = _flatten_depth2(c)
            if t == "SSCSignatureSystemParams":
                self._add_cross_section(c, flat)
            if flat:
                stats[t] = flat
        return stats

    def _add_cross_section(self, sig_params: Dict[str, Any],
                            flat: Dict[str, Any]) -> None:
        """Targeted (depth-3) pull of the radar cross-section Vec3.

        VERIFIED against the live Nomad: `SSCSignatureSystemParams` carries no
        scalar IR/EM fields at all — the only real signature value is
        `radarProperties.crossSectionParams.crossSection` (a Vec3), one level
        deeper than the generic 1-level flatten above reaches. This does NOT
        deepen that generic flatten (which would pull in unrelated noise from
        every other nested struct) — it reaches for exactly this one known
        path and emits `crossSection.x/y/z` only when the axis value is
        present and finite. No invented defaults.
        """
        cross = _dig(sig_params, "radarProperties", "crossSectionParams", "crossSection")
        if not isinstance(cross, dict):
            return
        for axis in ("x", "y", "z"):
            val = _to_float(cross.get(axis))
            if val is not None and math.isfinite(val):
                flat[f"crossSection.{axis}"] = val

    @staticmethod
    def _ship_size_class(attach) -> Optional[int]:
        """S1-S6 from the vehicle's AttachDef.Size; None when absent or out of range.

        UNVERIFIED against a live build when written (no Data.p4k on the
        authoring machine): check `payload.sizeClass` after the next upload
        (Gladius 2, Cutlass 3, Carrack 5, Idris 6 expected). Out-of-range
        values are dropped rather than shown as a wrong class.
        """
        size = _to_int(attach.get("Size")) if isinstance(attach, dict) else None
        return size if size is not None and 1 <= size <= 6 else None

    def _project_ship(self, r, resolved, comps, attach) -> Dict[str, Any]:
        base = self._base_entity(r, resolved, comps, attach)
        vcp = _find_component(comps, "VehicleComponentParams") or {}
        skins = self._skin_catalog(base["className"], comps)
        self._skins_total += len(skins)
        dims = self._dimensions(comps)
        loadout = self._ship_default_loadout(comps)
        cargo_scu, cargo_status = self._ship_cargo(base["className"], loadout)
        item_ports = self._item_ports(comps) + self._vehicle_xml_weapon_ports(
            vcp, comps, loadout)
        # WHERE each port sits on the hull, from the mesh's helper nodes. Filled
        # in on the ports themselves (so the codex_item_ports rows carry it) and
        # as one ship-level map, because a ship's weapon/shield mounts usually
        # appear only as default-loadout port names, not as item ports.
        hp = self._hardpoint_positions(comps, item_ports, loadout, dims)
        transforms = hp["transforms"]
        if hp["unresolved"]:
            self._hp_unresolved[base["className"]] = hp["unresolved"]
        for port in item_ports:
            t = transforms.get(port.get("portName"))
            if t:
                port["helperName"] = t["helper"]
                port["position"] = t["position"]
                port["rotation"] = t["rotation"]
        base.update({
            "entityKind": "ship",
            "role": vcp.get("vehicleRole"),
            # Career (`@vehicle_focus_*`) sits next to the role
            # (`@vehicle_class_*`) on the same struct; both are localisation
            # keys, resolved by the consumer through the locale tables.
            "career": vcp.get("vehicleCareer"),
            "crew": {"size": vcp.get("crewSize")},
            # Ship size class S1-S6 (Codex index filter, 2026-11-06): the
            # vehicle entity's own AttachDef.Size. None outside 1-6.
            "sizeClass": self._ship_size_class(attach),
            "vehicleName": self._localized(vcp.get("vehicleName")),
            # real-world bounding-box dimensions (metres) parsed from the .cga mesh
            "dimensions": dims,
            # The authored size envelope (`VehicleComponentParams.maxBoundingBoxSize`,
            # metres, CryEngine x = beam, y = length). VERIFIED LIVE 4.10.2:
            # Idris 243 × 127 × 57.5 (the RSI figure), Starlancer 90 × 60 × 20
            # (erkul legacy), ROC 6 × 3.9 × 3.5 (the wiki — the .cga box is
            # 4.3 × 2.8 because the mining arm and wheels are separate parts).
            # A rounded upper bound, not the mesh: kept next to `dimensions`.
            "boundingBox": _envelope(vcp.get("maxBoundingBoxSize")),
            # flight stats: the ship's OWN Components never carry them — they
            # live on the FlightController ITEM entity referenced from the
            # default loadout (see _flight_stats docstring).
            "flight": self._ground_speed(vcp, self._flight_stats(loadout)),
            # hull hitpoints + hull mass from the vehicle implementation XML,
            # armour HP from the ARMR_<Ship> item, cargo capacity from the
            # cargo grid's inventory container. Each stays None when its
            # source is absent - never a guess, never a 0.
            "hull": self._hull_stats(vcp, base["className"]),
            "armorHp": self._armor_hp(base["className"], loadout),
            # WHY the SCU figure is missing (`cargoStatus`), so the UI can tell
            # "this hull has no hold" (a fighter) from "it has one, the files
            # don't size it". Both are cargoScu: null, and printing "no cargo
            # hold" on a hull that hauls would be a false statement.
            "cargoScu": cargo_scu,
            "cargoStatus": cargo_status,
            # Mining / salvage: which Einsatz the stock fit enables (a laser or
            # a salvage head in the loadout) and the salvage buffer (the
            # `SalvageInternalStorage` item, SCU). `salvageStatus` mirrors
            # `cargoStatus`: "measured" or "none" - a hull without a buffer
            # reads as "none", never as 0 SCU.
            "providesMission": self._mining_salvage_scan(loadout)[0],
            "salvageScu": self._mining_salvage_scan(loadout)[1],
            "salvageStatus": ("measured" if self._mining_salvage_scan(loadout)[1] is not None
                              else "none"),
            # Hydrogen / quantum fuel capacity in SCU: Σ the stock fuel tanks'
            # `ResourceContainer.capacity` (VERIFIED LIVE 4.10.2: Starlancer
            # MAX 32.1 / 8.6, matching the wiki). None per kind without a tank.
            "fuel": self._fuel_capacity(loadout),
            "itemPorts": item_ports,
            "defaultLoadout": loadout,
            # portName -> {position, rotation, helper, source}; model-space metres
            # in CryEngine axes (+X right, +Y nose, +Z up) — see hardpoints.py.
            "hardpointTransforms": transforms,
            # The box those positions live in, so a consumer can normalise them
            # without knowing the hull. None when no position resolved.
            "hardpointFrame": hp["frame"],
            # liveries (paint skins) as a sub-property of the ship — catalog only
            # (names + icons); the 3D glb build is a separate cached step.
            "skins": skins,
        })
        ship_stats = self._ship_stats(comps)
        if ship_stats:
            base["stats"] = ship_stats
        # Ordered deck list from the ship_setup interior-map sections (#796);
        # absent (never []) when the hull family has no authored decks.
        decks = self._ship_decks(base["className"]) or []
        self._attach_deck_rooms(decks, vcp, base["className"])
        interior = self._attach_interior(base, vcp, decks)
        if decks:
            base["decks"] = decks
        if interior:
            base["interior"] = interior
        return base

    def _attach_interior(self, base: Dict[str, Any], vcp: Dict[str, Any],
                         decks: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """`payload.interior` (concept 20261117-1810) — and the final deck set it needs:
        merged derived levels, rooms of the catch-all deck moved to the deck they stand on.
        Optional and never fatal: a failure logs and leaves the ship without it."""
        try:
            return self._build_interior(base, vcp, decks)
        except Exception as exc:  # noqa: BLE001 — the interior is optional, never abort a ship
            self.on_log("warn", f"interior of {base.get('className')} failed: {exc}")
            return None

    def _build_interior(self, base: Dict[str, Any], vcp: Dict[str, Any],
                        decks: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        containers = [oc for oc in vcp.get("objectContainers") or [] if isinstance(oc, dict) and oc.get("fileName")]
        if not containers:
            return None
        cls = base.get("className")
        entities: List[Dict[str, Any]] = []
        for oc in containers:
            offset = oc.get("Offset") if isinstance(oc.get("Offset"), dict) else {}
            p = offset.get("Position") if isinstance(offset.get("Position"), dict) else {}
            try:
                origin = tuple(float(p.get(k) or 0) for k in ("x", "y", "z"))
            except (TypeError, ValueError):
                origin = (0.0, 0.0, 0.0)
            rot = ang3_quat(offset.get("Rotation") if isinstance(offset.get("Rotation"), dict) else {})
            name = oc["fileName"].replace("\\", "/").split("/")[-1].replace(".socpak", "")
            for ecls, ename, epos in self._container_entities(oc["fileName"]):
                cat = sint.cat_of(sint.ENT_CATS, ecls)
                if not cat or (cat == "door" and not sint.is_real_door(ecls)):
                    continue
                e = {"cat": cat, "cls": ecls, "name": ename, "pos": move(list(epos), rot, origin)}
                if cat == "door":
                    e["door"] = sint.classify_door(ecls, ename)
                entities.append(e)
            if "stairs" in name.lower():
                entities.append({"cat": "stairs", "cls": None, "name": name, "pos": list(origin)})
        # Deck set: merge derived levels by lift stops, then place catch-all rooms by floor.
        levels = [(d["floorZ"], d["key"]) for d in decks if d.get("derived") and d.get("floorZ") is not None]
        stops = [e["pos"][2] for e in entities if e["cat"] == "lift"]
        mapping = sint.merge_derived_decks(decks, stops)
        sint.reassign_fallback(decks)
        floors = [(z, mapping.get(k, k)) for z, k in levels] if mapping else sint.deck_floors(decks)
        # Loadout elements and cargo grids.
        tf = base.get("hardpointTransforms") or {}
        flat = sint.flatten_loadout(base.get("defaultLoadout"))
        lo_pois: List[Dict[str, Any]] = []
        for e in flat:
            port = e.get("itemPortName") or e.get("portName") or ""
            ecls = e.get("entityClassName") or ""
            t = tf.get(port)
            cat = sint.cat_of(sint.LO_CATS, ecls)
            if not cat or not t or not t.get("position") or "cargogrid" in ecls.lower():
                continue
            row = {"cat": cat, "cls": ecls, "port": port, "pos": list(t["position"]), "name": port}
            if cat == "door":
                if not sint.is_real_door(ecls):
                    continue
                row["door"] = sint.classify_door(ecls, port, from_loadout=True)
            lo_pois.append(row)
        port_names = [str(p.get("name") or p.get("portName") or "") for p in base.get("itemPorts") or []
                      if isinstance(p, dict)] + list(tf.keys())
        grids, gaps = sint.locate_grids(flat, port_names, tf, self._cargo_grid_dims)
        if not decks:
            decks.append({"key": FALLBACK_DECK_KEY, "name": FALLBACK_DECK_NAMES["all"], "order": 0, "fallback": True})
        out = sint.assemble(decks=decks, floors=floors, entities=entities, loadout_pois=lo_pois,
                            grids=grids, gaps=gaps)
        located = out["cargoScuLocated"]
        self._note_cargo_grids(cls, base.get("cargoScu"), located, gaps)
        if not (out["pois"] or out["cargoGrids"] or out["lifts"]):
            if len(decks) == 1 and decks[0].get("fallback") and not decks[0].get("rooms"):
                decks.clear()
            return None
        self.on_log("info", f"interior {cls}: {len(out['pois'])} element(s), {len(out['cargoGrids'])} cargo grid(s) "
                            f"({located} SCU), {len(out['lifts'])} lift(s), {len(decks)} deck(s)")
        return out

    def _cargo_grid_dims(self, class_name: str) -> Optional[List[float]]:
        """Interior box [x, y, z] (m) of a cargo grid item class, None without one."""
        dims = None
        for cc in self._entity_class_comps(class_name):
            if isinstance(cc, dict):
                for field in self._CARGO_CONTAINER_FIELDS:
                    d = self._interior_dimensions(cc.get(field))
                    if d:
                        dims = [float(d.get(a) or 0) for a in "xyz"]
        return dims

    def _container_entities(self, file_name: str) -> List[Tuple[str, str, Tuple[float, float, float]]]:
        """`(entity class, name, pos)` of every interior entity of one socpak in its own frame
        (cached per file, like `_container_rooms`); `[]` when the file is missing."""
        if not hasattr(self, "_container_entities_cache"):
            self._container_entities_cache: Dict[str, list] = {}
        key = file_name.replace("\\", "/").lower()
        if key in self._container_entities_cache:
            return self._container_entities_cache[key]
        out: list = []
        if self.p4k is not None:
            try:
                import io as _io
                import zipfile

                if not hasattr(self, "_p4k_by_lower"):
                    self._p4k_by_lower = {n.lower().replace("\\", "/"): n for n in self.p4k.namelist()}
                real = self._p4k_by_lower.get(key) or self._p4k_by_lower.get("data/" + key)
                if real:
                    with self.p4k.open(self.p4k.getinfo(real)) as f:
                        blob = f.read()
                    zf = zipfile.ZipFile(_io.BytesIO(blob))
                    for info in soc_entries(zf):
                        if "/" in info.filename.replace("\\", "/"):
                            continue  # nested container: placement unknown (see _container_rooms)
                        try:
                            soc = read_zip_entry(blob, info)
                            for m in re.finditer(rb"CryXmlB", soc):
                                try:
                                    root = decode_cryxml(soc[m.start():])
                                except Exception:  # noqa: BLE001 — a non-entity chunk, try the next one
                                    continue
                                if root is None or root.tag != "Entities":
                                    continue
                                for ent in root:
                                    ecls = ent.get("EntityClass") or ""
                                    if sint.cat_of(sint.ENT_CATS, ecls):
                                        out.append((ecls, ent.get("Name") or "", _vec_of(ent.get("Pos"))))
                        except Exception as exc:  # noqa: BLE001 — one bad .soc never drops the others
                            self.on_log("warn", f"object container entry {info.filename} in {file_name}: {exc}")
            except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
                self.on_log("warn", f"object container entities failed for {file_name}: {exc}")
                out = []
        self._container_entities_cache[key] = out
        return out

    def _attach_deck_rooms(self, decks: List[Dict[str, Any]], vcp: Dict[str, Any],
                           class_name: Optional[str] = None) -> None:
        """Room footprints per deck from the ship's object containers (#797).

        A deck gains ``rooms`` + ``bounds`` only when at least one room maps
        to it. Rooms that map to no deck (no interiorMapSection, or a section
        of another hull) are never dropped: they land on one extra
        ``fallback`` deck, so every ship with an interior gets a plan and the
        web app renders it like any other deck. A ship without decks gets
        just that one."""
        try:
            self._attach_deck_rooms_unsafe(decks, vcp, class_name)
        except Exception as exc:  # noqa: BLE001 — rooms are optional, never abort a ship
            self.on_log("warn", f"deck rooms failed: {exc}")
            decks[:] = [d for d in decks if not d.get("fallback")]
            for deck in decks:
                deck.pop("rooms", None)
                deck.pop("bounds", None)

    def _section_deck_key(self, section: Optional[str]) -> Optional[str]:
        """Lower-cased deck key (record name) of a room's interiorMapSection."""
        if not section:
            return None
        sec = (self.df.record_by_id(cry_guid_to_record_id(section) or "")
               or self.df.record_by_id(section))
        return sec.name.split(".", 1)[-1].lower() if sec is not None else None

    def _attach_deck_rooms_unsafe(self, decks: List[Dict[str, Any]], vcp: Dict[str, Any],
                                  class_name: Optional[str] = None) -> None:
        rooms = self._ship_rooms(vcp)
        if not rooms:
            return
        if not decks and self._derive_decks(decks, rooms):
            return
        by_key = {d["key"].lower(): d for d in decks}
        placed: List[Tuple[Dict[str, Any], Optional[Dict[str, Any]]]] = []
        for room in rooms:
            key = self._section_deck_key(room["section"])
            deck = by_key.get(key) if key else None
            if deck is None and not room["section"] and len(decks) == 1:
                # Many hulls leave interiorMapSection empty. With one deck the
                # room can only be on it.
                deck = decks[0]
            placed.append((room, deck))
        if len(decks) > 1 and any(d is None and not r["section"] for r, d in placed):
            # With several decks an unsectioned room takes the deck the
            # authored rooms on its floor level agree on — this hull's and
            # its family's (the Starlancer MAX authors no section at all,
            # the TAC on the same deck set does). No agreement → fallback.
            floor_refs, pos_refs = self._family_level_refs(class_name, by_key)
            for r, d in placed:
                if d is not None and r["section"]:
                    floor_refs.append((r["floorZ"], d["key"].lower()))
                    pos_refs.append((r["pos"][2], d["key"].lower()))
            for i, (r, d) in enumerate(placed):
                if d is not None or r["section"]:
                    continue
                # The floor decides; an entity origin that votes for another
                # deck vetoes it (lifts, stairwells — see ship_rooms). A room
                # without a volume has only its origin.
                by_origin = deck_by_level(r["pos"][2], pos_refs, LEVEL_WINDOW_POS_M)
                key = by_origin
                if r["floorZ"] is not None:
                    key = deck_by_level(r["floorZ"], floor_refs, LEVEL_WINDOW_FLOOR_M)
                    if by_origin is not None and by_origin != key:
                        key = None
                if key:
                    placed[i] = (r, by_key[key])
        unassigned: List[Dict[str, Any]] = []
        for room, deck in placed:
            row = self._room_row(room)
            if deck is None:
                unassigned.append(row)
                continue
            deck.setdefault("rooms", []).append(row)
        if unassigned:
            placed = any(d.get("rooms") for d in decks)
            decks.append({
                "key": FALLBACK_DECK_KEY,
                "name": FALLBACK_DECK_NAMES["other" if placed else "all"],
                "order": max((d.get("order", 0) for d in decks), default=-1) + 1,
                "fallback": True,
                "rooms": unassigned,
            })
        for deck in decks:
            if deck.get("rooms"):
                deck["rooms"].sort(key=lambda r: r["key"].lower())
                deck["bounds"] = bounds_of(deck["rooms"])

    def _room_row(self, room: Dict[str, Any]) -> Dict[str, Any]:
        row = {k: room[k] for k in ("key", "pos", "floorZ", "height", "shapes", "tris")}
        row["name"] = None if is_unnamed(room["locKey"]) else self._deck_name(room["locKey"])
        self._label_room(row, room["locKey"])
        if room.get("poweredBy"):
            row["poweredBy"] = room["poweredBy"]
        return row

    def _derive_decks(self, decks: List[Dict[str, Any]], rooms: List[Dict[str, Any]]) -> bool:
        """Decks from the rooms' floor levels for a hull that authors none
        (see ship_rooms.derive_levels). Fills `decks` and returns True when the
        floors form at least two levels; False leaves the single fallback deck
        to the caller. Every derived deck carries `derived: True`; a stair, a
        ladder or a lift is listed on each level it connects and names them in
        `connects`."""
        rows = [self._room_row(r) for r in rooms]
        conn = [is_connector(r["key"], ((row.get("name") or {}).get("en")))
                for r, row in zip(rooms, rows)]
        derived = derive_levels(rooms, conn)
        if derived is None:
            return False
        levels, assign = derived
        for i, lv in enumerate(levels):
            decks.append({
                "key": f"level_{i + 1}",
                "name": {"en": f"Level {i + 1}", "de": f"Ebene {i + 1}"},
                "order": i,
                "derived": True,
                "floorZ": lv["floor"],
                "rooms": [],
            })
        unassigned: List[Dict[str, Any]] = []
        for row, idx, is_conn in zip(rows, assign, conn):
            if not idx:
                unassigned.append(row)
                continue
            for i in idx:
                r = dict(row)
                if is_conn and len(idx) > 1:
                    r["connects"] = [decks[j]["key"] for j in idx]
                decks[i]["rooms"].append(r)
        if unassigned:
            decks.append({
                "key": FALLBACK_DECK_KEY,
                "name": FALLBACK_DECK_NAMES["other"],
                "order": len(levels),
                "fallback": True,
                "rooms": unassigned,
            })
        for deck in decks:
            if deck.get("rooms"):
                deck["rooms"].sort(key=lambda r: r["key"].lower())
                deck["bounds"] = bounds_of(deck["rooms"])
        self.on_log("info", f"decks: {len(levels)} level(s) derived from floor heights "
                            f"({sum(1 for c in conn if c)} stair/lift room(s) on every level they join)")
        return True

    def _label_room(self, row: Dict[str, Any], loc_key: Optional[str]) -> None:
        """Room label keys for the web (E14). ``locKey``: the game's loc key
        (``@``-less, lower-cased) where the room has one. ``labelKey``: the
        synthetic ``scc_room_*`` key of the English label when the game ships
        no German for it; the key and its English text are collected for the
        English locale table (``_dump_room_strings``), so the translation
        pipeline's delta job translates them as new strings."""
        bare = bare_loc_key(loc_key)
        if bare:
            row["locKey"] = bare
        name = row.get("name") or {}
        if name.get("de"):
            return
        en = (name.get("en") or "").strip()
        if en.lower().startswith("room ") or en.lower().startswith("room_"):
            en = en[5:].strip()
        if not en or "_" in en:
            en = humanize_room_key(row["key"])
        en = tidy_room_label(en)
        key = room_label_key(en)
        if not key:
            return
        row["labelKey"] = key
        if not hasattr(self, "_room_strings"):
            self._room_strings: Dict[str, str] = {}
        self._room_strings[key] = en

    def _dump_room_strings(self) -> None:
        """Adds the collected ``scc_room_*`` labels to the English table and
        rewrites ``localization/en.json`` (it is dumped before the ships)."""
        strings = getattr(self, "_room_strings", None)
        table = self.loc._tables.get("en")
        if not strings or table is None:
            return
        added = 0
        for key, en in strings.items():
            if table.get(key) != en:
                table[key] = en
                added += 1
        d = self.out / "localization"
        d.mkdir(parents=True, exist_ok=True)
        (d / "en.json").write_text(json.dumps(table, ensure_ascii=False), encoding="utf-8")
        self.on_log("info", f"room labels: {len(strings)} scc_room_* strings ({added} new) in 'en'")

    def _ship_rooms(self, vcp: Dict[str, Any]) -> List[Dict[str, Any]]:
        """Rooms of every interior object container, in the ship frame."""
        out: List[Dict[str, Any]] = []
        seen: Counter = Counter()
        for oc in vcp.get("objectContainers") or []:
            if not isinstance(oc, dict) or not oc.get("fileName"):
                continue
            offset = oc.get("Offset") if isinstance(oc.get("Offset"), dict) else {}
            p = offset.get("Position") if isinstance(offset.get("Position"), dict) else {}
            try:
                pos = tuple(float(p.get(k) or 0) for k in ("x", "y", "z"))
            except (TypeError, ValueError):
                pos = (0.0, 0.0, 0.0)
            if not all(math.isfinite(c) for c in pos):
                pos = (0.0, 0.0, 0.0)
            rot = ang3_quat(offset.get("Rotation") if isinstance(offset.get("Rotation"), dict) else {})
            for room in self._container_rooms(oc["fileName"]):
                moved = dict(room)
                # The relay that powers the container (resource network item port).
                if oc.get("resourceNetworkItemportName"):
                    moved["poweredBy"] = str(oc["resourceNetworkItemportName"])
                # Entity names are unique per container only; front/middle/rear
                # may reuse one, and the UI keys rooms by it.
                seen[room["key"]] += 1
                if seen[room["key"]] > 1:
                    moved["key"] = f"{room['key']}~{seen[room['key']]}"
                moved["pos"] = move(room["pos"], rot, pos)
                z = room["floorZ"] or 0.0
                for bucket in ("shapes", "tris"):
                    moved[bucket] = [[move(pt + [z], rot, pos)[:2] for pt in poly]
                                     for poly in room.get(bucket, [])]
                if room["floorZ"] is not None:
                    moved["floorZ"] = move([room["pos"][0], room["pos"][1], room["floorZ"]], rot, pos)[2]
                out.append(moved)
        return out

    def _family_level_refs(self, class_name: Optional[str], by_key: Dict[str, Any]
                           ) -> Tuple[List[Tuple[Optional[float], str]],
                                      List[Tuple[Optional[float], str]]]:
        """``(floor refs, origin refs)`` — ``(height, deck key)`` of every
        sectioned room in the hull family of ``class_name``: all vehicles that
        ``sections_for_class`` maps to the same deck set. Variants of a hull
        share the decks but not always the containers, and only some of them
        author the sections. Built once per family; fresh lists per call."""
        if not class_name or not hasattr(self, "_deck_index"):
            return [], []
        sections = sections_for_class(self._deck_index, class_name)
        if not sections:
            return [], []
        if not hasattr(self, "_level_refs_cache"):
            self._level_refs_cache: Dict[int, Tuple[list, list]] = {}
        fam = id(sections)
        if fam not in self._level_refs_cache:
            floor: List[Tuple[Optional[float], str]] = []
            pos: List[Tuple[Optional[float], str]] = []
            keys = {s["key"].lower() for s in sections}
            for rec in self._deck_family_members(fam):
                try:
                    comps = _components_of(self.df.record_to_dict(rec, max_depth=8))
                    vcp = next((c for c in comps if c.get("_Type_") == _VEHICLE_COMPONENT), None)
                    for room in self._ship_rooms(vcp or {}):
                        key = self._section_deck_key(room["section"])
                        if key in keys:
                            floor.append((room["floorZ"], key))
                            pos.append((room["pos"][2], key))
                except Exception as exc:  # noqa: BLE001 — one bad sibling never drops the others
                    self.on_log("warn", f"deck level refs from {rec.name} failed: {exc}")
            self._level_refs_cache[fam] = (floor, pos)
        floor, pos = self._level_refs_cache[fam]
        return ([(z, k) for z, k in floor if k in by_key],
                [(z, k) for z, k in pos if k in by_key])

    def _deck_family_members(self, fam: int) -> List[Record]:
        """Vehicle records whose class maps to the deck set with ``id()``
        ``fam`` (one pass over the entity classes, then cached for every
        family). The family prefix also matches the hull's own items
        (``ANVL_Carrack_Thruster_*``), hence the vehicle-root filter."""
        if not hasattr(self, "_deck_families"):
            self._deck_families: Dict[int, List[Record]] = {}
            for rec in self.df.records_by_type_name("EntityClassDefinition"):
                cls = rec.name.split(".", 1)[-1]
                if (not re.match(r"^[A-Za-z]{4}_", cls)
                        or not _VEHICLE_ROOT_RE.search(_norm_path(rec.filename))):
                    continue
                hit = sections_for_class(self._deck_index, cls)
                if hit:
                    self._deck_families.setdefault(id(hit), []).append(rec)
        return self._deck_families.get(fam, [])

    def _container_rooms(self, file_name: str) -> List[Dict[str, Any]]:
        """Rooms of one socpak in its own frame, cached per file (variants
        share the hull containers). ``[]`` when the file is missing or holds
        no room."""
        if not hasattr(self, "_container_rooms_cache"):
            self._container_rooms_cache: Dict[str, List[Dict[str, Any]]] = {}
        key = file_name.replace("\\", "/").lower()
        cache = self._container_rooms_cache
        if key in cache:
            return cache[key]
        rooms: List[Dict[str, Any]] = []
        if self.p4k is not None:
            try:
                import io as _io
                import zipfile

                if not hasattr(self, "_p4k_by_lower"):
                    self._p4k_by_lower = {n.lower().replace("\\", "/"): n
                                          for n in self.p4k.namelist()}
                real = self._p4k_by_lower.get(key) or self._p4k_by_lower.get("data/" + key)
                if real:
                    with self.p4k.open(self.p4k.getinfo(real)) as f:
                        blob = f.read()
                    zf = zipfile.ZipFile(_io.BytesIO(blob))
                    for info in soc_entries(zf):
                        try:
                            soc = read_zip_entry(blob, info)
                            if b"Room_RN" not in soc:
                                continue
                            if "/" in info.filename.replace("\\", "/"):
                                # A nested .soc is a child container placed by its
                                # parent; that placement is not read yet, so its
                                # rooms would land in the wrong frame. None of the
                                # 281 LIVE socpaks with nested .socs holds rooms in
                                # them (probed 2026-10-25) — skip loudly, not wrongly.
                                self.on_log("warn", f"rooms in nested container {info.filename} of {file_name} skipped (placement unknown)")
                                continue
                            ents = soc_entities(soc, decode_cryxml)
                            if ents is not None:
                                rooms += rooms_in_container(ents, (0.0, 0.0, 0.0))
                        except Exception as exc:  # noqa: BLE001 — one bad .soc never drops the others
                            self.on_log("warn", f"object container entry {info.filename} in {file_name}: {exc}")
            except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
                self.on_log("warn", f"object container read failed for {file_name}: {exc}")
                rooms = []
        cache[key] = rooms
        return rooms

    def _ship_decks(self, class_name: str) -> Optional[List[Dict[str, Any]]]:
        """``[{key, name, order}]`` for a ship — see ship_decks.py for the rules."""
        if not hasattr(self, "_deck_index"):
            entries = []
            for rec in self.df.records_by_type_name("InteriorMapSectionDefinition"):
                if SHIP_SETUP not in (rec.filename or "").replace("\\", "/").lower():
                    continue
                try:
                    val = self.df.record_to_dict(rec, max_depth=2).get("_RecordValue_", {})
                except Exception as exc:  # noqa: BLE001 — one bad section never aborts a ship
                    self.on_log("warn", f"deck section resolve failed for {rec.name}: {exc}")
                    val = {}
                entries.append((rec.name, rec.filename, val.get("name")))
            self._deck_index = build_deck_index(entries)
        return project_decks(sections_for_class(self._deck_index, class_name),
                             self._deck_name)

    def _deck_name(self, key: str) -> Optional[Dict[str, Optional[str]]]:
        """``{en, de}`` for a deck loc key; None when neither language resolves."""
        loc = self._localized(key) or {}
        en = loc.get("en") if loc.get("en") not in ("", key) else None
        de = loc.get("de") if loc.get("de") not in ("", key) else None
        return {"en": en, "de": de} if (en or de) else None

    def _entity_class(self, class_name: str) -> Optional[Record]:
        """Record for a bare entity class name (no ``EntityClassDefinition.``
        prefix), case-insensitive. The index is built once per run and shared
        by the flight-controller, armour and cargo hops."""
        if not class_name:
            return None
        if not hasattr(self, "_ecd_by_name"):
            self._ecd_by_name = {
                rec.name.split(".", 1)[1].lower(): rec
                for rec in self.df.records_by_type_name("EntityClassDefinition")
                if "." in rec.name
            }
        return self._ecd_by_name.get(class_name.lower())

    def _entity_class_comps(self, class_name: str) -> List[Dict[str, Any]]:
        """Resolved Components of an entity class, ``[]`` when unresolvable."""
        rec = self._entity_class(class_name)
        if rec is None:
            return []
        try:
            d = self.df.record_to_dict(rec, max_depth=10)
        except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
            self.on_log("warn", f"entity resolve failed for {class_name}: {exc}")
            return []
        comps = d.get("_RecordValue_", {}).get("Components")
        return comps if isinstance(comps, list) else []

    # ── hull HP / hull mass (vehicle implementation XML) ──────────────────────
    # VERIFIED against LIVE 4.9.0 (probe 2026-09-04, scripts/probe_hull_cargo.py):
    # the DataCore carries NO hull hitpoints at all — they live in the CryXmlB
    # vehicle implementation referenced by
    # `VehicleComponentParams.vehicleDefinition`
    # (Scripts/Entities/Vehicles/Implementations/Xml/<Ship>.xml). Hull HP is the
    # SUM of every `Part@damageMax` (Nomad 9 800 over 11 parts, Gladius 6 110,
    # Freelancer 34 900); hull mass is the ROOT part's `@mass` — usually named
    # after the ship (`Part[@name="CNOU_Nomad"]`), but variants reuse the base
    # hull's XML (Idris-P -> aegs_idris.xml, root part "AEGS_Idris"), so the
    # name match falls back to the first part that carries a mass.
    def _hull_stats(self, vcp: Dict[str, Any],
                    class_name: str) -> Dict[str, Optional[float]]:
        out: Dict[str, Optional[float]] = {"hp": None, "mass": None}
        root = self._vehicle_xml_root(vcp.get("vehicleDefinition"))
        if root is None:
            return out
        total = 0.0
        seen = False
        named_mass: Optional[float] = None
        # Every part carrying a usable mass, with its depth below the XML root,
        # in document order. The VEHICLE ROOT part is the shallowest one; its
        # children (wings, nacelles, doors) sit deeper and are much lighter.
        masses: list = []

        def _walk(node, depth: int) -> None:
            nonlocal total, seen, named_mass
            for part in node:
                if part.tag == "Part":
                    dmg = _to_float(part.get("damageMax"))
                    if dmg is not None and math.isfinite(dmg):
                        total += dmg
                        seen = True
                    mass = _to_float(part.get("mass"))
                    if mass is not None and math.isfinite(mass) and mass > 0:
                        masses.append((depth, mass, (part.get("name") or "").lower()))
                        if (named_mass is None
                                and (part.get("name") or "").lower() == class_name.lower()):
                            named_mass = mass
                    _walk(part, depth + 1)
                else:
                    _walk(part, depth)

        _walk(root, 0)
        if seen:
            out["hp"] = total

        if named_mass is not None:
            out["mass"] = named_mass
        elif masses:
            # A VARIANT reuses the base hull's XML, so the root part is named
            # after the base ship (Idris-P -> aegs_idris.xml, root "AEGS_Idris")
            # and the exact class-name match misses. Take the shallowest part —
            # the vehicle root. That is the normal case for every variant
            # (hundreds per run), so it is silent when it is unambiguous: one
            # part at the top level, or the top-level part whose name is the
            # class name's base (`AEGS_Idris` for `AEGS_Idris_P_FW_25`). Only a
            # file with several top-level parts and no base-name match is a
            # real guess — the heaviest wins (a wing is never the hull) and
            # that one is logged.
            top = min(d for d, _, _ in masses)
            candidates = [(m, n) for d, m, n in masses if d == top]
            cls = class_name.lower()
            base = [m for m, n in candidates if n and cls.startswith(n + "_")]
            if base:
                out["mass"] = max(base)
            else:
                out["mass"] = max(m for m, _ in candidates)
                if len(candidates) > 1:
                    self.on_log(
                        "warn",
                        f"hull mass: {class_name} has {len(candidates)} top-level "
                        f"parts and none is named after its class - using the "
                        f"heaviest ({out['mass']:g} kg)",
                    )
        return out

    _FUEL_PREFIXES = (("HTNK_", "hydrogen"), ("QTNK_", "quantum"))

    def _fuel_capacity(self, loadout: List[Dict[str, Any]]) -> Dict[str, Optional[float]]:
        out: Dict[str, Optional[float]] = {"hydrogen": None, "quantum": None}

        def walk(entries: Any, depth: int) -> None:
            if not isinstance(entries, list) or depth > _LOADOUT_MAX_DEPTH:
                return
            for e in entries:
                if not isinstance(e, dict):
                    continue
                cls = str(e.get("entityClassName") or "")
                kind = next((k for pre, k in self._FUEL_PREFIXES
                             if cls.upper().startswith(pre)), None)
                if kind:
                    for c in self._entity_class_comps(cls):
                        if isinstance(c, dict) and c.get("_Type_") == "ResourceContainer":
                            scu = _scu_of(c.get("capacity"))
                            if scu is not None:
                                out[kind] = round((out[kind] or 0.0) + scu, 2)
                            break
                walk(e.get("entries"), depth + 1)

        walk(loadout, 0)
        return out

    # ── ground vehicles: top speed from the vehicle XML ───────────────────────
    # VERIFIED LIVE 4.10.2 (GRIN_ROC / _DS): a wheeled vehicle has no
    # FlightController, so `flight` came out all null. Its drive lives in the
    # implementation XML: `MovementParams/<ArcadeWheeled|PhysicalWheeled|...>/
    # Handling/Power@topSpeed` (ROC 32 m/s, ROC-DS 28) and `@reverseSpeed`.
    def _ground_speed(self, vcp: Dict[str, Any],
                      flight: Dict[str, Any]) -> Dict[str, Any]:
        if any(v is not None for v in flight.values()):
            return flight
        if str(vcp.get("movementClass") or "").lower() in ("", "spaceship"):
            return flight
        root = self._vehicle_xml_root(vcp.get("vehicleDefinition"))
        power = root.find(".//MovementParams//Handling/Power") if root is not None else None
        if power is None:
            return flight
        top = _to_float(power.get("topSpeed"))
        rev = _to_float(power.get("reverseSpeed"))
        out = dict(flight)
        if top is not None and math.isfinite(top) and top > 0:
            out["maxSpeed"] = top
        if rev is not None and math.isfinite(rev) and rev > 0:
            out["reverseSpeed"] = rev
        return out

    def _vehicle_xml_root(self, path: Optional[str]):
        """Parsed root element of a vehicle implementation XML, or ``None``.

        Cached per path (ship variants share one implementation file).
        CryXmlB-encoded files are decoded via scdatatools, exactly like the
        keybind profile and the .mtl files the skin pipeline reads.
        """
        if not path or self.p4k is None:
            return None
        key = path.replace("\\", "/").lower()
        if key in self._vehicle_xml_cache:
            return self._vehicle_xml_cache[key]
        root = None
        try:
            import io as _io
            import xml.etree.ElementTree as ET

            if not hasattr(self, "_p4k_by_lower"):
                self._p4k_by_lower = {n.lower().replace("\\", "/"): n
                                      for n in self.p4k.namelist()}
            real = (self._p4k_by_lower.get(key)
                    or self._p4k_by_lower.get("data/" + key))
            if real:
                with self.p4k.open(self.p4k.getinfo(real)) as f:
                    blob = f.read()
                if blob[:7] == b"CryXmlB":
                    from scdatatools.engine.cryxml import etree_from_cryxml_file
                    root = etree_from_cryxml_file(_io.BytesIO(blob)).getroot()
                else:
                    root = ET.fromstring(blob)
            else:
                self.on_log("warn", f"vehicle definition not in P4K: {path}")
        except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
            self.on_log("warn", f"vehicle xml parse failed for {path}: {exc}")
            root = None
        self._vehicle_xml_cache[key] = root
        return root

    # ── cargo capacity ────────────────────────────────────────────────────────
    # One SCU is a 1.25 m cube, so capacity = interior volume (m³) / 1.25³.
    # The capacity is NOT on the ship: it sits on the cargo-grid item in the
    # ship's stock loadout, behind `containerParams` -> `interiorDimensions`.
    # `containerParams` is frequently a CROSS-FILE record reference (a
    # `{_RecordId_, _RecordName_}` stub that `record_to_dict` does not inline),
    # hence the explicit `record_by_id` hop.
    _SCU_EDGE_M = 1.25
    _CARGO_CONTAINER_FIELDS = ("containerParams", "inventoryContainer",
                               "container", "cargoContainer")

    def _cargo_scu(self, loadout: List[Dict[str, Any]]) -> Optional[float]:
        """Total stock cargo capacity in SCU, or ``None`` when the ship has no
        sized hold at all (a fighter must read as "no cargo hold", not 0 SCU)."""
        return self._cargo_measure(loadout)[0]

    def _ship_cargo(self, class_name: str,
                    loadout: List[Dict[str, Any]]) -> Tuple[Optional[float], str]:
        """``(cargoScu, cargoStatus)`` of one hull: the stock loadout's sized
        containers first, else the hull's own named cargo grids (#407)."""
        scu = self._cargo_scu(loadout)
        status = self._cargo_status(loadout)
        if scu is None:
            named = self._hull_grid_scu(class_name)
            if named is not None:
                return named, "measured"
        return scu, status

    # #407, VERIFIED LIVE 4.10.3 (probe 2026-12-12): some hulls carry their
    # cargo grid neither in the stock loadout nor in an interior socpak — the
    # Nomad's bed is a door (`Door_Ship_Exterior_CNOU_Nomad_Cargo_Bed`), yet
    # the DataCore holds `EntityClassDefinition.CNOU_Nomad_CargoGrid_Main`
    # with a 24 SCU inventory container, the hold the game and the wiki list.
    # The fallback only takes grids named EXACTLY `<hull class>_CargoGrid…`,
    # so a variant never inherits a sibling's hold, skips templates, and only
    # trusts a SINGLE such grid: where several match they are module
    # alternatives, not one hold (the Retaliator's five front/rear grids sum
    # to 102 SCU against its 74; the MOTH's four to 320), so those keep the
    # disclosed gap. On LIVE 4.10.3 this sizes the Nomad (24), the Salvation
    # (6), the 135c (4) and the MTC (0.06).
    def _hull_grid_scu(self, class_name: str) -> Optional[float]:
        """SCU of the one sized cargo-grid entity class named after this hull,
        or ``None`` when there is none or more than one."""
        if not class_name:
            return None
        index = getattr(self, "_grid_class_names", None)
        if index is None:
            try:
                names = [rec.name.split(".", 1)[1]
                         for rec in self.df.records_by_type_name("EntityClassDefinition")
                         if "." in rec.name and "cargogrid" in rec.name.lower()]
            except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
                self.on_log("warn", f"cargo grid index failed: {exc}")
                names = []
            index = self._grid_class_names = sorted(names)
        prefix = class_name.lower() + "_cargogrid"
        sized: List[float] = []
        for name in index:
            low = name.lower()
            if not low.startswith(prefix) or "template" in low:
                continue
            scu = self._hold_scu(self._entity_class_comps(name))
            if scu is not None and scu > 0:
                sized.append(scu)
        if len(sized) > 1:
            self.on_log("info", f"cargo grids of {class_name}: {len(sized)} hull-named grids "
                                "outside the stock fit, not summed (module alternatives)")
            return None
        return round(sized[0], 2) if sized else None

    # Names that mark a cargo-carrying entry. A cheap gate, so a ship's whole
    # loadout is never resolved: only these entries are looked up.
    _CARGO_EVIDENCE = ("cargo", "freight")

    def _cargo_status(self, loadout: List[Dict[str, Any]]) -> str:
        """Why `cargoScu` is what it is — `"measured"`, `"unmeasured"` or
        `"none"`.

        `measured`: at least one cargo entry carries a sized container (an
        inventory container with interior dimensions, or a resource container
        with an SCU capacity — the ore pods of a Prospector / MOLE / Golem).
        `none`: no such container — no hold at all, or only things that are
        named after cargo but hold nothing in the game files (a door like the
        Nomad's bed, a lift, a grid whose `containerParams` is null).
        `unmeasured`: a container IS referenced but its record could not be
        resolved — the one case where the files do say "there is a hold" and
        we cannot size it. Never filled with an invented SCU (#842).
        """
        total, unresolved = self._cargo_measure(loadout)
        if total is not None:
            return "measured"
        return "unmeasured" if unresolved else "none"

    def _cargo_measure(self, loadout: List[Dict[str, Any]]) -> Tuple[Optional[float], bool]:
        """``(total SCU or None, any container unresolvable)`` over every cargo
        entry of a stock loadout — memoised per loadout, since `_cargo_scu` and
        `_cargo_status` both ask."""
        memo = getattr(self, "_cargo_memo", None)
        if memo is None:
            memo = self._cargo_memo = {}
        key = id(loadout)
        hit = memo.get(key)
        if hit is not None and hit[0] is loadout:
            return hit[1]
        total = 0.0
        found = False
        unresolved = False
        for _port, cls in self._cargo_entries(loadout):
            comps = self._entity_class_comps(cls)
            scu = self._hold_scu(comps)
            if scu is None:
                unresolved = unresolved or self._container_unresolved(comps)
                continue
            found = True
            total += scu
        result = (round(total, 2) if found else None, unresolved)
        memo[key] = (loadout, result)
        return result

    def _cargo_entries(self, loadout: List[Dict[str, Any]]) -> List[Tuple[str, str]]:
        """``(port, class)`` of every cargo entry of a stock loadout.

        Nested entries are walked as listed. VERIFIED LIVE 4.10 (#842): many
        hulls do not list their grid at all — it hangs in the OWN default
        loadout of the item they install: the Mustang's `Cargo_Rack`, the
        Constellation's cargo-bay door, the 400i / SRV / Perseus / Fortune
        lifts, the Aurora GS rack, the Cyclone module, the F7C cargo mod. So a
        cargo entry whose ship loadout lists no sub-items is expanded one hop
        into its own stock fit (recursively, depth-capped, never twice)."""
        return self._gated_entries(loadout, self._CARGO_EVIDENCE)

    def _gated_entries(self, loadout: List[Dict[str, Any]],
                       evidence: Tuple[str, ...]) -> List[Tuple[str, str]]:
        """``(port, class)`` of every loadout entry whose port or class name
        contains one of ``evidence`` (see `_cargo_entries` for the walk)."""
        out: List[Tuple[str, str]] = []

        def walk(entries: Any, depth: int, seen: frozenset) -> None:
            if not isinstance(entries, list) or depth > _LOADOUT_MAX_DEPTH:
                return
            for e in entries:
                if not isinstance(e, dict):
                    continue
                cls = e.get("entityClassName")
                if not isinstance(cls, str) or not cls:
                    continue
                port = str(e.get("itemPortName") or "")
                evident = any(w in f"{port} {cls}".lower() for w in evidence)
                if evident:
                    out.append((port, cls))
                children = e.get("entries")
                if children:
                    walk(children, depth + 1, seen)
                elif evident and cls not in seen:
                    walk(_default_loadout_of(self._entity_class_comps(cls)), depth + 1, seen | {cls})

        walk(loadout, 0, frozenset())
        return out

    # -- mining / salvage capability + salvage buffer ---------------------------
    # VERIFIED LIVE 4.10 (probe 2026-11-26, the PC's LIVE Data.p4k):
    #   * a mining laser is `AttachDef.Type == "WeaponMining"` and carries
    #     `SEntityComponentMiningLaserParams`; a salvage head is
    #     `Type == "SalvageHead"` with a `SWeaponActionFireSalvageRepairParams`
    #     fire action. Both sit in the ship's stock loadout (under a gimbal
    #     mount / tool arm), named `Mining_Laser_*` / `Salvage_Head_*`.
    #   * `Controller_Salvage_TractorBeamOnly` (Cutlass, Hull, Nomad, Caterpillar,
    #     Polaris, Taurus, Reliant ...) is a TRACTOR controller: no head, so it
    #     does NOT make a hull a salvage ship. The capability is therefore the
    #     head / laser, never the controller.
    #   * the salvage buffer is `SalvageInternalStorage_<Ship>` (Type
    #     `SalvageInternalStorage`), a `ResourceContainer` with an SCU capacity.
    #   * no LIVE 4.10 hull module (Galaxy, Retaliator, Aurora Mk2, Apollo)
    #     installs a laser or head, but the walk expands an installed item's
    #     own default loadout, so a module that ever does is picked up as is.
    _MISSION_EVIDENCE = ("mining", "salvage", "module")
    _MISSION_BY_TYPE = {"WeaponMining": "mining", "SalvageHead": "salvage"}

    def _own_missions(self, comps: List[Dict[str, Any]]) -> List[str]:
        """Missions an item enables by itself (a laser or a salvage head)."""
        attach = _attach_def(comps) or {}
        mission = self._MISSION_BY_TYPE.get(attach.get("Type"))
        if mission == "salvage":
            fa = _find_struct(_find_component(comps, "SCItemWeaponComponentParams") or {},
                              _SALVAGE_ACTION_TYPE)
            if isinstance(fa, dict) and fa.get("salvageRepairMode") == "Repair":
                return []
        return [mission] if mission else []

    def _mining_salvage_scan(self, loadout: List[Dict[str, Any]]) -> Tuple[List[str], Optional[float]]:
        """``(missions, salvage buffer SCU or None)`` over a stock loadout,
        memoised per loadout like `_cargo_measure`."""
        memo = getattr(self, "_ms_memo", None)
        if memo is None:
            memo = self._ms_memo = {}
        hit = memo.get(id(loadout))
        if hit is not None and hit[0] is loadout:
            return hit[1]
        missions: set = set()
        total = 0.0
        found = False
        for _port, cls in self._gated_entries(loadout, self._MISSION_EVIDENCE):
            comps = self._entity_class_comps(cls)
            missions.update(self._own_missions(comps))
            attach = _attach_def(comps) or {}
            if attach.get("Type") == "SalvageInternalStorage":
                scu = self._hold_scu(comps)
                if scu is not None:
                    total += scu
                    found = True
        result = (sorted(missions), round(total, 2) if found else None)
        memo[id(loadout)] = (loadout, result)
        return result

    def _item_missions(self, comps: List[Dict[str, Any]], atype: Any) -> List[str]:
        """``providesMission`` of one item: its own laser / head, and for a hull
        module whatever its own stock loadout installs."""
        missions = set(self._own_missions(comps))
        if atype == "Module":
            found, _scu = self._mining_salvage_scan(_default_loadout_of(comps))
            missions.update(found)
        return sorted(missions)

    def _hold_scu(self, comps: List[Dict[str, Any]]) -> Optional[float]:
        """SCU of one cargo item: a resource container's own SCU capacity
        (ore pods; VERIFIED LIVE 4.10: `Cargo_ShipMining_Pod_Mole` 12,
        `_Prospector` 8, `_Golem` 16, a collapsed pod 0), else its inventory
        container's interior volume ÷ 1.25³. None when it states no size.

        The resource capacity wins: an ore pod that ALSO carries a hand-load
        inventory container (VERIFIED LIVE 4.10.2: the ROC pod holds 1.2 SCU of
        ore in a 1.02 SCU inventory box, the ROC-DS pod 3.4 SCU in 1.28) is
        sized by what it mines, which is what the wiki and erkul list — the
        interior box understated the ROC-DS by more than half."""
        for c in comps:
            if isinstance(c, dict) and c.get("_Type_") == "ResourceContainer":
                scu = _scu_of(c.get("capacity"))
                if scu is not None:
                    return scu
        volume = self._container_volume(comps)
        if volume is not None:
            return volume / (self._SCU_EDGE_M ** 3)
        return None

    def _container_unresolved(self, comps: List[Dict[str, Any]]) -> bool:
        """True when an item references a container record (`containerParams`
        with a record id) that yields no interior dimensions — a hold the files
        name but we could not size. A null `containerParams` is NOT this: such
        a grid has no container in the game files and holds nothing."""
        for c in comps:
            if not isinstance(c, dict):
                continue
            for field in self._CARGO_CONTAINER_FIELDS:
                params = c.get(field)
                if isinstance(params, dict) and params.get("_RecordId_") \
                        and self._interior_dimensions(params) is None:
                    return True
        return False

    def _container_volume(self, comps: List[Dict[str, Any]]) -> Optional[float]:
        """Interior volume (m³) of the first inventory container on an item."""
        for c in comps:
            if not isinstance(c, dict):
                continue
            for field in self._CARGO_CONTAINER_FIELDS:
                params = c.get(field)
                dims = self._interior_dimensions(params)
                if dims is None:
                    continue
                edges = [_to_float(dims.get(a)) for a in ("x", "y", "z")]
                if any(e is None or not math.isfinite(e) or e <= 0 for e in edges):
                    continue
                return edges[0] * edges[1] * edges[2]
        return None

    def _interior_dimensions(self, params: Any) -> Optional[Dict[str, Any]]:
        """`interiorDimensions` off an inline container struct, or off the
        record a cross-file `containerParams` reference points at."""
        if not isinstance(params, dict):
            return None
        dims = params.get("interiorDimensions")
        if isinstance(dims, dict):
            return dims
        guid = params.get("_RecordId_")
        if not isinstance(guid, str) or not guid:
            return None
        try:
            rec = self.df.record_by_id(guid)
            if rec is None:
                return None
            resolved = self.df.record_to_dict(rec, max_depth=6)
        except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
            self.on_log("warn", f"container record resolve failed for {guid}: {exc}")
            return None
        value = resolved.get("_RecordValue_", resolved)
        dims = value.get("interiorDimensions") if isinstance(value, dict) else None
        return dims if isinstance(dims, dict) else None

    def _armor_hp(self, class_name: str,
                  loadout: Optional[List[Dict[str, Any]]] = None) -> Optional[float]:
        """Hull-armour hitpoints from the armour item's
        `SHealthComponentParams.Health` (VERIFIED: Nomad 2 200, Hammerhead
        25 740). ``None`` when the ship has no armour item.

        The item is the one the stock loadout fits on the armour port, NOT
        `ARMR_<class>`: variants share their base hull's armour
        (`MISC_Starlancer_Max` fits `ARMR_MISC_Starlancer`, and no
        `ARMR_MISC_Starlancer_Max` exists — the MAX showed no armour at all),
        while a variant with its own plate (`AEGS_Idris_P` -> `ARMR_AEGS_Idris_P`)
        names that one. The class-name guess stays as the fallback for a
        loadout that does not name its armour."""
        for cls in (*self._armor_classes(loadout or []), f"ARMR_{class_name}"):
            comps = self._entity_class_comps(cls)
            health = _find_component(comps, "SHealthComponentParams") or {}
            hp = _to_float(health.get("Health"))
            if hp is not None:
                return hp
        return None

    @staticmethod
    def _armor_classes(loadout: List[Dict[str, Any]]) -> List[str]:
        """Armour item class names on the ship's top-level loadout ports —
        `hardpoint_armor` / `hardpoint_armour`, or any `ARMR_*` item."""
        out: List[str] = []
        for e in loadout:
            cls = e.get("entityClassName")
            port = str(e.get("itemPortName") or "").lower()
            if cls and (port in ("hardpoint_armor", "hardpoint_armour")
                        or str(cls).upper().startswith("ARMR_")):
                out.append(str(cls))
        return out

    # ── flight stats (generic) ──────────────────────────────────────────────────
    # VERIFIED against a live Data.p4k (CNOU_Nomad / AEGS_Gladius /
    # MISC_Freelancer, 2026-08-18): a ship's OWN Components list never carries
    # movement data. The FlightController is a separate ITEM entity —
    # "EntityClassDefinition.Controller_Flight_<Ship>" — referenced from the
    # ship's default loadout at itemPortName "hardpoint_controller_flight".
    # THAT entity's Components list carries a struct tagged "IFCSParams" with
    # the actual scm/max/boost speeds and per-axis angular-velocity caps.
    # (VehicleComponentParams.vehicleDefinition — a P4K XML path — was also
    # investigated and does NOT carry these; the vehicle XML only references
    # the FlightController by itemType, never inlines its params.)
    #
    # Angular velocity is a Vec3 in CryEngine axes (+X right, +Y nose, +Z up —
    # see the hardpointTransforms comment elsewhere in this file): rotation
    # AROUND the right axis is pitch, around the nose axis is roll, around the
    # up axis is yaw.
    _IFCS_AXIS_TO_RATE = {"x": "pitch", "y": "roll", "z": "yaw"}

    def _flight_controller_ifcs(self, loadout: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
        """The IFCSParams struct off this ship's FlightController item, or ``None``.

        Cached by the item's bare class name (e.g. ``Controller_Flight_CNOU_
        Nomad``) since every ship has exactly one, and re-parsing it per skin
        variant would be wasted work. Best-effort: any resolution failure
        yields ``None``, never an aborted ship.
        """
        entry = next(
            (e for e in loadout
             if "controller_flight" in (e.get("itemPortName") or "").lower()),
            None,
        )
        cls = entry.get("entityClassName") if entry else None
        if not cls:
            return None
        if cls in self._flight_cache:
            return self._flight_cache[cls]
        ifcs: Optional[Dict[str, Any]] = None
        try:
            fc_rec = self._entity_class(cls)
            if fc_rec is not None:
                fc = self.df.record_to_dict(fc_rec, max_depth=12)
                fc_comps = fc.get("_RecordValue_", {}).get("Components") or []
                ifcs = next(
                    (c for c in fc_comps
                     if isinstance(c, dict) and c.get("_Type_") == "IFCSParams"),
                    None,
                )
        except Exception as exc:  # noqa: BLE001 — best-effort, never abort a ship
            self.on_log("warn", f"flight controller resolve failed for {cls}: {exc}")
        self._flight_cache[cls] = ifcs
        return ifcs

    def _flight_stats(self, loadout: List[Dict[str, Any]]) -> Dict[str, Any]:
        """The contract's flight block, resolved from the FlightController item.

        Any field whose source key is absent on the resolved IFCSParams struct
        stays ``None`` — never guessed. ``boostSpeed`` is the FORWARD boost
        speed only: the contract has one slot and backward boost (typically
        ~half of forward) is dropped rather than guessed into it.
        """
        out: Dict[str, Any] = {
            "scmSpeed": None, "maxSpeed": None, "boostSpeed": None,
            "pitch": None, "yaw": None, "roll": None,
        }
        ifcs = self._flight_controller_ifcs(loadout)
        if not ifcs:
            return out
        out["scmSpeed"] = _to_float(ifcs.get("scmSpeed"))
        out["maxSpeed"] = _to_float(ifcs.get("maxSpeed"))
        out["boostSpeed"] = _to_float(ifcs.get("boostSpeedForward"))
        mav = ifcs.get("maxAngularVelocity")
        if isinstance(mav, dict):
            for axis, out_key in self._IFCS_AXIS_TO_RATE.items():
                out[out_key] = _to_float(mav.get(axis))
        return out

    # ── weapon → ammunition link (schema 6, feedback #237) ────────────────────
    # VERIFIED against the LIVE 4.10 Data/Game2.dcb (probe 2026-09-18, all
    # 1 000+ catalog weapons): the round a weapon fires is NOT on
    # `SCItemWeaponComponentParams.ammoContainerRecord` for ship weapons — that
    # field is null on every ship gun and on all 188 countermeasure launchers.
    # The link lives one component over, on the weapon entity's OWN
    #
    #   Components[_Type_ == "SAmmoContainerComponentParams"].ammoParamsRecord
    #
    # a cross-file Reference stub `{_RecordId_, _RecordName_: "AmmoParams.X",
    # _RecordPath_}` straight to the `AmmoParams` record the ammunition/ dump is
    # keyed by. Coverage on that probe: 188/188 countermeasure launchers
    # (BEHR_Flare 77, TALN_Chaff 74, JOKR_Flare 18, JOKR_Chaff 17, NOVA_Chaff
    # 2), 195/196 ship guns (50 of which are NOT `<class>_AMMO` — bespoke
    # turrets, PDCs, rocket pods, LowPoly/Idris variants), every tractor /
    # towing / salvage beam. FPS weapons instead point `ammoContainerRecord` at
    # a separate magazine entity whose container carries the same field —
    # resolved as the second hop below (381/386; the 5 misses are binoculars).
    # Never resolved: mining lasers (no container at all) and the one gun whose
    # container has no round (`BEHR_JavelinBallisticCannon_S7_LowPoly`).
    #
    # `maxAmmoCount` on the same struct is the launcher's magazine — the other
    # half of "how many decoys do I need" (48 flares / 5 chaff on a Nomad).
    # Energy weapons carry a literal 0 there, salvage heads the int32 max.
    _AMMO_COUNT_SENTINEL = 2**31 - 1

    def _weapon_ammo_link(self, comps: List[Dict[str, Any]],
                          wcp: Dict[str, Any]) -> Dict[str, Any]:
        """``ammoClassName`` / ``ammoGuid`` / ``ammoCapacity`` for a weapon, or
        ``{}`` when the DataCore carries no round for it. Read only, never
        guessed from a name or a sibling: an absent link stays absent."""
        acc = _find_component(comps, "SAmmoContainerComponentParams")
        ref = _ammo_params_ref(acc)
        if ref is None:
            # FPS weapons: the container is a separate magazine entity.
            acr = wcp.get("ammoContainerRecord")
            gid = acr.get("_RecordId_") if isinstance(acr, dict) else None
            mag = self.df.record_by_id(gid) if gid else None
            if mag is not None:
                try:
                    mag_comps = _components_of(self.df.record_to_dict(mag, max_depth=6))
                except Exception as exc:  # noqa: BLE001 — best-effort, never abort a weapon
                    self.on_log("warn", f"ammo container resolve failed for {gid}: {exc}")
                    mag_comps = []
                acc = _find_component(mag_comps, "SAmmoContainerComponentParams")
                ref = _ammo_params_ref(acc)
        if ref is None:
            return {}
        out: Dict[str, Any] = {
            "ammoClassName": _strip_type_prefix(ref["_RecordName_"]),
            "ammoGuid": ref.get("_RecordId_"),
        }
        cap = _to_int((acc or {}).get("maxAmmoCount"))
        if cap is not None and 0 < cap < self._AMMO_COUNT_SENTINEL:
            out["ammoCapacity"] = cap
        return out

    def _project_weapon(self, r, resolved, comps, attach, atype) -> Dict[str, Any]:
        base = self._base_entity(r, resolved, comps, attach)
        wcp = _find_component(comps, "SCItemWeaponComponentParams") or {}
        weapon_params = self._weapon_params(wcp, resolved)
        weapon_params.update(self._weapon_ammo_link(comps, wcp))
        # Mining laser / salvage head figures (flat `mining.*` / `salvage.*`).
        weapon_params.update(_mining_laser_params(comps, wcp))
        weapon_params.update(_salvage_head_params(wcp))
        missions = self._item_missions(comps, atype)
        if missions:
            base["providesMission"] = missions
        base.update({
            "entityKind": "weapon",
            "weaponClass": "FPS" if atype in _FPS_WEAPON_TYPES else "Ship",
            # AttachDef.Type (e.g. WeaponGun/Turret/MissileLauncher) — the key
            # that matches a hardpoint's accepted port `types`. Promoted so the
            # slot-compatibility resolver can match weapons to ports.
            "attachType": _undefined_to_none(atype),
            "subType": _undefined_to_none(attach.get("SubType")) if attach else None,
            "size": _to_int(attach.get("Size")) if attach else None,
            "grade": _grade(attach.get("Grade")) if attach else None,
            "weaponParams": weapon_params,
            "itemPorts": self._item_ports(comps),
        })
        # Weapons had no `stats` block at all: power draw, IR/EM signature,
        # health, distortion, mass and aim assist were all unreachable for the
        # UI. Allowlist-based, dropped entirely when nothing matches.
        weapon_stats = self._weapon_stats(comps)
        if weapon_stats:
            base["stats"] = weapon_stats
        self._add_mining_module(comps, atype, base)
        return base

    def _weapon_params(self, wcp: Dict[str, Any],
                       resolved: Dict[str, Any]) -> Dict[str, Any]:
        """Top-level scalars of SCItemWeaponComponentParams PLUS the key combat
        scalars that live nested under fireActions / projectile / ammo params.

        The top-level struct rarely carries fire rate / projectile speed / per
        shot damage directly — those sit on the active fire action and the
        referenced ``AmmoParams``. We surface a small, STABLE derived set
        (generic, identical logic for every weapon) so the UI has fire rate +
        damage without parsing the nested action graph; the raw nested values
        remain in the generic dump.
        """
        params = _scalars(wcp)
        rv = resolved.get("_RecordValue_", {})
        # derived combat scalars — leaf names searched generically.
        # TODO(phase2-verify): confirm leaf names against a real P4K (SC has
        # renamed these; candidate lists cover StarBreaker/erkul observed names).
        # fireRate/projectilesPerShot/heatPerShot are NOT derived here — all
        # three need the SELECTED fire-action struct (below), not an unscoped
        # generic leaf search: `pelletCount`/`heatPerShot` exist on every fire
        # action a weapon carries (single/burst/charge/…), so an unscoped
        # first-match search over the whole record can silently pick a
        # DIFFERENT fire mode's value than the one actually selected — or, for
        # heatPerShot, pick up a real 0.0 from an unrelated mode and leave it
        # sitting in `params` as a stale zero the fire-action stage below then
        # has no positive value to overwrite (verified against the live P4K:
        # `KLWE_LaserRepeater_S3`'s own selected action has heatPerShot 0.0 —
        # a laser weapon genuinely generates no separate shot-heat — and that
        # must come out ABSENT, not `0.0`).
        derived = {
            "projectileSpeed": _to_float(_find_first_key(
                rv, ("muzzleVelocity", "projectileSpeed"))),
        }
        # per-shot damage (6-channel) from the nested projectile/ammo damage block
        dmg = _damage_set_anycase(_find_first_dict_with(
            rv, ("DamagePhysical", "DamageEnergy", "DamageDistortion")))
        if dmg is not None:
            params["impactDamage"] = dmg
        for k, v in derived.items():
            if v is not None and k not in params:
                params[k] = v
        # Fire rate (R4): walk SCItemWeaponComponentParams.fireActions, pick the
        # first genuine fire action's positive fireRate (skipping charge/sequence
        # wrappers sitting at 0), sanity-band it (30-15000 rpm). `_scalars(wcp)`
        # above already copied a literal top-level `fireRate: 0.0` that would
        # otherwise silently shadow the real value — OVERWRITE it unconditionally
        # here rather than the previous only-if-absent merge. No value found (or
        # out-of-band) => fireRate is REMOVED so the field is genuinely absent,
        # never a stale/guessed 0.
        fire_actions = _collect_fire_actions(wcp.get("fireActions"))
        fa, rpm = _select_fire_action(fire_actions)
        if rpm is not None:
            params["fireRate"] = rpm
            if fa is not None:
                # VERIFIED against the live P4K (`KLWE_LaserRepeater_S3`): the
                # fire action leaf has no top-level `projectilesPerShot` field
                # at all — pellet count lives one level deeper, at
                # `launchParams.pelletCount` (an earlier, unverified draft
                # read a nonexistent top-level field and would never have
                # found a value). `heatPerShot` IS a genuine top-level field
                # on the leaf, confirmed against the same weapon.
                launch = fa.get("launchParams")
                pps = _to_float(launch.get("pelletCount")) if isinstance(launch, dict) else None
                if pps is not None and pps > 0:
                    params["projectilesPerShot"] = pps
                heat = _to_float(fa.get("heatPerShot"))
                if heat is not None and heat > 0:
                    params["heatPerShot"] = heat
        else:
            params.pop("fireRate", None)
        # Tractor / towing beams (feedback #233): the beam's reach and pull
        # live on its OWN fire-action struct, which carries no `fireRate` and
        # so never reached the payload — a SureGrip showed nothing but its
        # power draw. Flat `tractorBeam.*` keys, emitted only when the record
        # carries the leaf; see `_tractor_beam_params`.
        params.update(_tractor_beam_params(wcp))
        # Sustained-fire cycle (feedback #343): the energy ammo pool and its
        # regeneration, and the heat/overheat model. Both are nested structs
        # that `_scalars(wcp)` drops, so the codex could only show burst DPS.
        params.update(_weapon_cycle_params(wcp))
        # Fire modes (Etappe D): one entry per selectable top-level fire
        # action, so an FPS rifle's single / burst / rapid modes are all
        # visible, not just the first one the fire-rate pick lands on.
        modes = _fire_modes(wcp)
        if modes:
            params["fireModes"] = modes
        return params

    def _project_component(self, r, resolved, comps, attach, atype) -> Dict[str, Any]:
        base = self._base_entity(r, resolved, comps, attach)
        kind = _COMPONENT_KIND.get(atype, "Other")
        base.update({
            "entityKind": "component",
            "kind": kind,
            "attachType": _undefined_to_none(atype),
            "subType": _undefined_to_none(attach.get("SubType")) if attach else None,
            "size": _to_int(attach.get("Size")) if attach else None,
            "grade": _grade(attach.get("Grade")) if attach else None,
            "stats": self._component_stats(comps, kind),
            "itemPorts": self._item_ports(comps),
        })
        return base

    def _project_item(self, r, resolved, comps, attach, atype) -> Dict[str, Any]:
        base = self._base_entity(r, resolved, comps, attach)
        base.update({
            "entityKind": "item",
            "attachType": _undefined_to_none(atype),
            "subType": _undefined_to_none(attach.get("SubType")) if attach else None,
            "size": _to_int(attach.get("Size")) if attach else None,
            "grade": _grade(attach.get("Grade")) if attach else None,
        })
        # Personal FPS armor / clothing pieces expose a generic stat block
        # (SCItemSuitArmorParams / SCItemClothingParams scalars, keyed by struct
        # name) via the same mechanism ship components use — no per-field
        # foreknowledge, dropped entirely when empty so non-armor items stay lean.
        # Vehicle (hull) armor pieces get the same treatment: gate on the struct
        # actually being present (SCItemVehicleArmorParams), not on AttachDef.Type
        # — the per-hull ARMR_<ship> items don't use the Char_Armor_* vocabulary.
        has_vehicle_armor = _find_component(comps, "SCItemVehicleArmorParams") is not None
        # Powered ITEMS get the same block (feedback c73f83e9 / #227): Radar,
        # LifeSupportGenerator, FlightController, EMP, QuantumInterdiction-
        # Generator, Battery … all carry `ItemResourceComponentParams` with a
        # real Power draw, but none of them is a ComponentKind — so until now
        # the projection threw the resource network away and the energy dock
        # showed "—" for radar, life support and thrusters. Gate on the struct
        # being PRESENT (like the vehicle armor above), never on
        # AttachDef.Type: the vocabulary is CIG's and it grows. Probed against
        # LIVE 4.9 on 2026-09-13: the thrusters themselves (MainThruster /
        # ManneuverThruster) carry a resource group WITHOUT any Power
        # consumption — the "Antriebe" draw sits on the ship's FlightController
        # item (e.g. Controller_Flight_ARGO_RAFT: 6 segments), which this now
        # keeps. Tractor / towing beams carry SCItemWeaponComponentParams and
        # take the weapon path above, whose stats allowlist already kept it.
        has_resource_network = _find_component(comps, "ItemResourceComponentParams") is not None
        # Missiles, torpedoes and rockets carry their flight and warhead numbers
        # in SCItemMissileParams and no resource network (feedback e7b6a2a1).
        has_missile = _find_component(comps, "SCItemMissileParams") is not None
        if atype in _ARMOR_TYPES or has_vehicle_armor or has_resource_network or has_missile:
            stats = self._component_stats(comps, "Item")
            if stats:
                base["stats"] = stats
        if atype in _ARMOR_TYPES:
            self._add_suit_armor_extras(comps, base)
        self._add_mining_module(comps, atype, base)
        # Mining / salvage: a hull module (or a loose item) that installs a
        # laser or a head enables that Einsatz; the salvage buffer item states
        # its SCU; a salvage controller states the grinder / fracture figures.
        missions = self._item_missions(comps, atype)
        if missions:
            base["providesMission"] = missions
        if atype == "SalvageInternalStorage":
            scu = self._hold_scu(comps)
            if scu is not None:
                base["salvageScu"] = round(scu, 2)
        ctrl = _find_component(comps, "SCItemSalvageControllerParams")
        if ctrl is not None:
            flat = _salvage_controller_params(ctrl)
            if flat:
                base.setdefault("stats", {})["SCItemSalvageControllerParams"] = flat
        return base

    # Component params structs are not the same vocabulary as AttachDef.Type;
    # discovered live (e.g. SCItemShieldGeneratorParams, SCItemQuantumDriveParams,
    # EntityComponentPowerConnection, SCItemPurchasableParams ...). Rather than
    # hardcode a brittle per-kind list, we capture the scalars of EVERY
    # non-structural "*Params" component so no stat is dropped — the typed
    # consumer picks the struct it needs by name. (The generic dump still holds
    # the fully-nested version.)
    _SKIP_COMPONENT_STATS = {
        "SAttachableComponentParams", "SGeometryResourceParams",
        "SEntityComponentDefaultLoadoutParams", "SItemPortContainerComponentParams",
        "SEntityAudioControllerParams", "SAudioProxyParams",
    }

    def _component_stats(self, comps, kind) -> Dict[str, Any]:
        """Stats of every params-bearing component, keyed by struct name.

        Captures the component's own top-level scalars AND scalars one level
        down inside nested sub-structs (flattened as ``Sub.field``). Many live
        component params nest their numbers one struct deep (e.g. a Shield's
        regen/health under a face/stage sub-struct, a QuantumDrive's params under
        an inner struct), so a top-level-only scan returned empty maps. We stop
        at depth 2 to avoid pulling in the entire nested graph (that lives in the
        generic dump). Structural/audio/geometry components are skipped.
        """
        stats: Dict[str, Any] = {}
        for c in comps:
            t = c.get("_Type_")
            if not t or t in self._SKIP_COMPONENT_STATS:
                continue
            # top-level scalars + immediate child structs (one level deep)
            flat = _flatten_depth2(c)
            if t == "SCItemVehicleArmorParams":
                self._add_vehicle_armor_depth2(c, flat)
            if t == "ItemResourceComponentParams":
                self._add_resource_network(c, flat)
            if t == "SCItemRadarComponentParams":
                _add_radar(c, flat)
            if t == "SCItemMissileParams":
                _add_missile(c, flat)
            if t == "SCItemShieldGeneratorParams":
                _add_shield_damage_types(c, flat)
            if flat:  # only components that actually carry scalar values
                stats[t] = flat
        return stats

    # Structs a WEAPON is allowed to surface as `stats`. Weapons carry the same
    # noisy Components list ships do (geometry, audio, per-attachment stubs), so
    # this is an allowlist like `_SHIP_STATS_WHITELIST`, not the item blacklist.
    _WEAPON_STATS_WHITELIST = {
        "ItemResourceComponentParams",   # power draw + IR/EM signature
        "SHealthComponentParams",        # Health
        "SDistortionParams",             # distortion pool / regen
        "SEntityPhysicsControllerParams",  # mass
        "SCItemAimableComponentParams",  # gimbal range / tracking rate
    }

    def _weapon_stats(self, comps) -> Dict[str, Any]:
        """Allowlist-only stats block for weapons, same struct-keyed shape as
        `_component_stats()`. Weapons had no `stats` key at all before; they get
        one only when the allowlist actually matches (never an empty object)."""
        stats: Dict[str, Any] = {}
        for c in comps:
            t = c.get("_Type_")
            if t not in self._WEAPON_STATS_WHITELIST:
                continue
            flat = _flatten_depth2(c)
            if t == "ItemResourceComponentParams":
                self._add_resource_network(c, flat)
            if flat:
                stats[t] = flat
        return stats

    # ── resource network (power / coolant / shield / signature) ───────────────
    # VERIFIED against live LIVE-4.9.0 records (probe 2026-09-04): reactor
    # POWR_LPLT_S01_IonBurst, cooler COOL_JUST_S01_UltraFlow, shield
    # SHLD_SECO_S01_WEB, weapon KLWE_LaserRepeater_S3. `states[]` and its
    # `deltas[]` are LISTS, which the generic flatten drops entirely — the whole
    # energy model (segment budget, minimum draw, coolant load, IR/EM) lived
    # exactly there and never reached the payload.
    #
    # Emitted flat keys, one prefix per state (state name lower-cased):
    #   stateNames                            "Online" ("|"-joined when several)
    #   <state>.power.consumeSegments         SPowerSegmentResourceUnit.units
    #   <state>.power.consumeUnits            SStandardResourceUnit.standardResourceUnits
    #   <state>.power.generateSegments        reactor budget (units)
    #   <state>.power.generateUnits
    #   <state>.power.minFraction             minimumConsumptionFraction of the
    #                                         Power-consuming delta (4 dp: the
    #                                         raw value is float32 noise, e.g.
    #                                         0.6666666865348816)
    #   <state>.<resource>.consume/.generate  every non-Power resource by its
    #                                         own lower-cased name, SRU/s
    #                                         (coolant, shield, fuel, …)
    #   <state>.em.nominal/.decayRate         signatureParams.EMSignature
    #   <state>.ir.nominal/.decayRate         signatureParams.IRSignature
    #   <state>.powerRanges.<low|medium|high>.<start|modifier>
    # Amounts of repeated deltas on the same resource+direction are SUMMED.
    # Nothing is defaulted: a key is emitted only when the record carries it —
    # an explicit 0.0 in the file (e.g. a reactor's 0 coolant draw) is kept as 0.
    _SIGNATURE_KEYS = (("EMSignature", "em"), ("IRSignature", "ir"))
    _POWER_RANGE_BANDS = ("low", "medium", "high")

    def _add_resource_network(self, params: Dict[str, Any],
                              flat: Dict[str, Any]) -> None:
        states = params.get("states")
        if not isinstance(states, list):
            return
        names: List[str] = []
        for state in states:
            if not isinstance(state, dict):
                continue
            name = state.get("name")
            if not isinstance(name, str) or not name:
                continue
            names.append(name)
            p = f"{name.lower()}."
            for delta in state.get("deltas") or []:
                if isinstance(delta, dict):
                    self._add_resource_delta(delta, flat, p)
            sig = state.get("signatureParams")
            if isinstance(sig, dict):
                for src, key in self._SIGNATURE_KEYS:
                    entry = sig.get(src)
                    if not isinstance(entry, dict):
                        continue
                    for field_name, out_key in (("nominalSignature", "nominal"),
                                                ("decayRate", "decayRate")):
                        val = _to_float(entry.get(field_name))
                        if val is not None and math.isfinite(val):
                            flat[f"{p}{key}.{out_key}"] = val
            ranges = state.get("powerRanges")
            if isinstance(ranges, dict):
                for band in self._POWER_RANGE_BANDS:
                    entry = ranges.get(band)
                    if not isinstance(entry, dict):
                        continue
                    for field_name in ("start", "modifier"):
                        val = _to_float(entry.get(field_name))
                        if val is not None and math.isfinite(val):
                            flat[f"{p}powerRanges.{band}.{field_name}"] = val
        if names:
            flat["stateNames"] = "|".join(names)

    def _add_resource_delta(self, delta: Dict[str, Any], flat: Dict[str, Any],
                            prefix: str) -> None:
        """One `deltas[]` entry: Generation carries `generation`, Consumption
        carries `consumption`, Conversion carries both."""
        for side, verb in (("consumption", "consume"), ("generation", "generate")):
            amount = delta.get(side)
            if not isinstance(amount, dict):
                continue
            resource = amount.get("resource")
            unit = amount.get("resourceAmountPerSecond")
            if not isinstance(resource, str) or not isinstance(unit, dict):
                continue
            utype = unit.get("_Type_")
            if resource == "Power":
                if utype == "SPowerSegmentResourceUnit":
                    key, val = f"{prefix}power.{verb}Segments", _to_float(unit.get("units"))
                else:
                    key = f"{prefix}power.{verb}Units"
                    val = _to_float(unit.get("standardResourceUnits"))
                if val is not None and math.isfinite(val):
                    _accumulate(flat, key, val)
                if verb == "consume":
                    frac = _to_float(delta.get("minimumConsumptionFraction"))
                    if frac is not None and math.isfinite(frac):
                        flat[f"{prefix}power.minFraction"] = round(frac, 4)
                continue
            raw = unit.get("standardResourceUnits")
            if raw is None:
                raw = unit.get("units")
            val = _to_float(raw)
            if val is not None and math.isfinite(val):
                _accumulate(flat, f"{prefix}{resource.lower()}.{verb}", val)

    # Depth-2 dicts that the live `SCItemVehicleArmorParams` struct nests its
    # real per-damage-type numbers under. Targeted post-step for THIS struct
    # only — `_component_stats()`'s generic 1-level flatten (above) is left
    # untouched for every other component (red-team R3: no shared-blacklist
    # regression, see test_stats_regression.py).
    _VEHICLE_ARMOR_DEPTH2 = (
        ("armorDeflection", "deflectionValue"),
        ("armorPenetrationResistance", "penetrationAbsorptionForType"),
    )

    def _add_vehicle_armor_depth2(self, armor_params: Dict[str, Any],
                                   flat: Dict[str, Any]) -> None:
        """VERIFIED against the live `ARMR_CNOU_Nomad`: `armorDeflection.
        deflectionValue.*` and `armorPenetrationResistance.
        penetrationAbsorptionForType.*` are per-damage-type dicts one level
        deeper than the generic flatten reaches. Emits dotted keys like
        `armorDeflection.deflectionValue.DamagePhysical` only for values that
        are actually present."""
        for outer, inner in self._VEHICLE_ARMOR_DEPTH2:
            sub = armor_params.get(outer)
            if not isinstance(sub, dict):
                continue
            nested = sub.get(inner)
            if not isinstance(nested, dict):
                continue
            for sk, sv in _scalars(nested).items():
                flat[f"{outer}.{inner}.{sk}"] = sv

    # ── personal armour: resistances + carry capacity (Etappe D) ─────────────
    # `SCItemSuitArmorParams.damageResistance` and
    # `SCItemInventoryContainerComponentParams.containerParams` are record
    # REFERENCES (`{_RecordId_, _RecordName_}` stubs, see p4k-format.md "FPS
    # equipment"): the generic depth-2 flatten only ever kept the macro's
    # name. A dozen `DamageResistanceMacro` records back ~2300 armour pieces,
    # so the hop is cached per GUID (`_record_value`).
    #
    # Emitted into the existing struct-keyed `stats` blocks (additive):
    #   stats.SCItemSuitArmorParams["resistance.<channel>.multiplier"]
    #   stats.SCItemSuitArmorParams["resistance.<channel>.threshold"]
    #       <channel> = the `<X>Resistance` field minus "Resistance", first
    #       letter lower-cased (physical, energy, distortion, thermal,
    #       biochemical, stun, …). The multiplier is the share of damage that
    #       GETS THROUGH (lower = better), never inverted here.
    #   stats.SCItemInventoryContainerComponentParams["capacityScu"]
    #   stats.SCItemInventoryContainerComponentParams["capacityMicroScu"]
    #       the container record's own cargo-unit `capacity`; NOT derived
    #       from its interior box (that would be an estimate).
    def _record_value(self, ref: Any) -> Optional[Dict[str, Any]]:
        """The `_RecordValue_` a record reference points at (cached per GUID),
        or the struct itself when it is inline. None when unresolvable."""
        if not isinstance(ref, dict):
            return None
        guid = ref.get("_RecordId_")
        if not isinstance(guid, str) or not guid:
            return None if "_RecordName_" in ref else ref
        cache = getattr(self, "_record_value_cache", None)
        if cache is None:
            cache = self._record_value_cache = {}
        if guid in cache:
            return cache[guid]
        value: Optional[Dict[str, Any]] = None
        try:
            rec = self.df.record_by_id(guid)
            if rec is not None:
                resolved = self.df.record_to_dict(rec, max_depth=6)
                v = resolved.get("_RecordValue_", resolved) if isinstance(resolved, dict) else None
                value = v if isinstance(v, dict) else None
        except Exception as exc:  # noqa: BLE001 — best-effort, never abort an item
            self.on_log("warn", f"record resolve failed for {guid}: {exc}")
        cache[guid] = value
        return value

    def _add_suit_armor_extras(self, comps: List[Dict[str, Any]],
                               base: Dict[str, Any]) -> None:
        stats = base.get("stats") or {}
        sap = _find_component(comps, "SCItemSuitArmorParams")
        if sap is not None:
            res = _suit_resistances(self._record_value(sap.get("damageResistance")))
            if res:
                stats.setdefault("SCItemSuitArmorParams", {}).update(res)
        inv = _find_component(comps, "SCItemInventoryContainerComponentParams")
        if inv is not None:
            scu = _capacity_scu(self._record_value(inv.get("containerParams")))
            if scu is not None:
                stats.setdefault("SCItemInventoryContainerComponentParams", {}).update({
                    "capacityScu": round(scu, 6),
                    "capacityMicroScu": int(round(scu * 1_000_000)),
                })
        if stats:
            base["stats"] = stats

    # ── mining modules (Etappe D) ─────────────────────────────────────────────
    # A mining module is `AttachDef.Type == "MiningModifier"`; its effect sits
    # in `EntityComponentAttachableModifierParams` (see `_mining_module_params`).
    def _add_mining_module(self, comps: List[Dict[str, Any]], atype: Any,
                           base: Dict[str, Any]) -> None:
        if atype != "MiningModifier":
            return
        amp = _find_component(comps, _MODULE_PARAMS_TYPE)
        if amp is None:
            return
        flat = _mining_module_params(amp)
        if flat:
            base.setdefault("stats", {}).setdefault(_MODULE_PARAMS_TYPE, {}).update(flat)

    def _item_ports(self, comps) -> List[Dict[str, Any]]:
        ipc = _find_component(comps, "SItemPortContainerComponentParams")
        if not ipc:
            return []
        ports = ipc.get("Ports")
        if not isinstance(ports, list):
            return []
        from .hardpoints import port_helper_name
        out = []
        for p in ports:
            if not isinstance(p, dict):
                continue
            out.append({
                "portName": p.get("Name") or p.get("name"),
                "minSize": _to_int(p.get("MinSize")),
                "maxSize": _to_int(p.get("MaxSize")),
                "types": _port_types(p),
                "flags": _as_list(p.get("Flags")),
                # Mesh helper node this port attaches to. On its own it is just a
                # name; _hardpoint_positions turns it into a coordinate when the
                # node actually exists in the hull mesh.
                "helperName": port_helper_name(p),
            })
        return out

    def _default_loadout(self, comps) -> List[Dict[str, Any]]:
        return _default_loadout_of(comps)

    # ── turret ports + turret-internal stock guns (#795) ──────────────────────
    # VERIFIED against LIVE 4.x (probe 2026-10-25, AEGS_Hammerhead /
    # AEGS_Idris_P): a ship's SItemPortContainerComponentParams lists only a
    # handful of system ports (fuel, relays, life support). Its turret mounts
    # are `<Part><ItemPort>` entries of the vehicle implementation XML instead
    # (Hammerhead: 117 XML ports, 7 container ports, no overlap), so the codex
    # never listed a single Hammerhead turret port. And a PDC entry in the ship
    # loadout (`hardpoint_pdc_01 => Turret_PDC_BEHR_A`) carries no sub-entries:
    # the gun is the turret ITEM's own stock fit (`hardpoint_turret_weapon =>
    # BEHR_LaserRepeater_PDC_S1`), which a manned turret overrides in the ship's
    # loadout and an automated PDC does not.
    _TURRET_ITEM_TYPES = frozenset({"turret", "turretbase"})
    _XML_WEAPON_PORT_TYPES = frozenset({
        "turret", "turretbase", "weapongun", "weaponmining", "weapondefensive",
        "missilelauncher", "toolarm", "utilityturret",
    })

    def _ship_default_loadout(self, comps) -> List[Dict[str, Any]]:
        """The ship's stock fit, with every turret port the ship loadout leaves
        unnamed filled from the turret item's own stock fit."""
        loadout = self._default_loadout(comps)
        self._fill_turret_stock(loadout, 0)
        return loadout

    def _fill_turret_stock(self, entries: List[Dict[str, Any]], depth: int) -> None:
        if depth > _LOADOUT_MAX_DEPTH:
            return
        for e in entries:
            cls = e.get("entityClassName")
            stock = self._turret_stock(cls) if cls else []
            if stock:
                # The ship loadout wins port by port: a manned turret that
                # overrides only its left gun keeps the stock right gun. An
                # override with an empty class stays empty on purpose.
                own = e.get("entries") or []
                taken = {str(s.get("itemPortName") or "").lower() for s in own} - {""}
                extra = [copy.deepcopy(s) for s in stock
                         if str(s.get("itemPortName") or "").lower() not in taken]
                if extra:
                    e["entries"] = own + extra
            if e.get("entries"):
                # A turret base whose stock fit carries a turret head without
                # sub-items: fill that one from its own stock too (bounded by
                # _LOADOUT_MAX_DEPTH, so a self-referencing fit cannot loop).
                self._fill_turret_stock(e["entries"], depth + 1)

    def _turret_stock(self, class_name: str) -> List[Dict[str, Any]]:
        """Stock fit of a turret item, ``[]`` for any item that is not a turret
        (a seat or a screen keeps exactly what the ship loadout says)."""
        if not hasattr(self, "_turret_stock_cache"):
            self._turret_stock_cache: Dict[str, List[Dict[str, Any]]] = {}
        cache = self._turret_stock_cache
        key = class_name.lower()
        if key not in cache:
            stock: List[Dict[str, Any]] = []
            comps = self._entity_class_comps(class_name)
            att = _find_component(comps, "SAttachableComponentParams") or {}
            kind = str((att.get("AttachDef") or {}).get("Type") or "").lower()
            if kind in self._TURRET_ITEM_TYPES:
                stock = _default_loadout_of(comps)
            cache[key] = stock
        return cache[key]

    def _vehicle_xml_weapon_ports(self, vcp: Dict[str, Any], comps,
                                  loadout: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Turret and weapon ports declared only in the vehicle implementation
        XML, shaped like `_item_ports` rows. Names already in the container are
        skipped (case-insensitive); the casing follows the default loadout,
        which is what the hardpoint helpers and the swap UI key on."""
        root = self._vehicle_xml_root(vcp.get("vehicleDefinition"))
        if root is None:
            return []
        ipc = _find_component(comps, "SItemPortContainerComponentParams") or {}
        seen = {str(p.get("Name") or p.get("name") or "").lower()
                for p in ipc.get("Ports") or [] if isinstance(p, dict)}
        loadout_names = {str(e.get("itemPortName") or "").lower(): e.get("itemPortName")
                         for e in loadout if e.get("itemPortName")}
        out: List[Dict[str, Any]] = []
        for part in root.iter("Part"):
            port = part.find("ItemPort")
            name = part.get("name")
            if port is None or not name or name.lower() in seen:
                continue
            types = [t.get("type") for t in port.iter("Type") if t.get("type")]
            if not any(t.lower() in self._XML_WEAPON_PORT_TYPES for t in types):
                continue
            seen.add(name.lower())
            out.append({
                "portName": loadout_names.get(name.lower()) or name,
                "minSize": _to_int(port.get("minSize")),
                "maxSize": _to_int(port.get("maxSize")),
                "types": types,
                "flags": _as_list(port.get("flags")),
                "helperName": None,
            })
        return out

    # ── exhaustive generic dump ─────────────────────────────────────────────────
    def dump_all_records(self) -> None:
        base = self.out / "records"
        base.mkdir(parents=True, exist_ok=True)
        n_types = len(self.df.record_types)

        # The parallel path needs the raw DataCore blob to hand workers (they
        # re-parse it out of shared memory — the parsed container itself cannot
        # cross a process boundary). Without it, or with a single worker, run
        # the serial path below unchanged: `--workers 1` must stay byte-for-byte
        # what this code did before parallelism existed.
        if self.workers > 1 and self.raw_dcb:
            from .parallel_dump import PoolUnusable, dump_records_parallel

            self.on_log("info", f"generic dump: {self.workers} worker processes")
            try:
                per_type, total, n_fail = dump_records_parallel(
                    self.df, self.raw_dcb, base, self.workers,
                    on_log=self.on_log, on_count=self.on_count,
                    on_progress=self.on_progress, pct_range=_PCT_RECORDS,
                )
            except PoolUnusable as exc:
                # Falling through to the serial dump costs time; NOT falling
                # through costs the data. A pool can be unusable for reasons we
                # cannot see from here (locked-down machine, packaged build
                # without freeze_support, no shared-memory segment available),
                # and the exhaustive dump is a guarantee the run makes.
                self.on_log("warn", f"worker pool unusable ({exc}) — falling back "
                                    f"to the serial record dump")
            else:
                self._finish_record_dump(base, per_type, total, n_fail, n_types)
                return

        per_type = Counter()
        total = 0
        n_fail = 0
        # Denominator for the progress line: every record of every type is
        # written here, so the full record count IS the goal (known up front).
        total_records = len(self.df.records)
        for ti, t in enumerate(sorted(self.df.record_types)):
            tdir = base / _safe_filename(t)
            tdir.mkdir(exist_ok=True)
            recs = self.df.records_by_type_name(t)
            for r in recs:
                try:
                    resolved = self.df.record_to_dict(r, max_depth=24)
                except Exception as exc:  # noqa: BLE001 — never let one record abort the dump
                    resolved = {"_error_": str(exc), "_RecordId_": r.guid,
                                "_RecordName_": r.name}
                    self.on_log("warn", f"record_to_dict failed for {r.name}: {exc}")
                # Keep the GUID suffix (guarantees uniqueness) but cap the name
                # so the full path can't exceed Windows MAX_PATH (260) and abort
                # the whole dump. The write itself is guarded too: a single
                # unwritable record (long path, locked file) must never kill the
                # exhaustive dump — that previously aborted the entire run.
                stem = _safe_filename(_strip_type_prefix(r.name))[:96]
                fname = f"{stem}__{r.guid[:8]}.json"
                try:
                    tdir.joinpath(fname).write_text(
                        json.dumps(resolved, ensure_ascii=False), encoding="utf-8")
                except OSError as exc:  # noqa: BLE001 — skip, never abort the dump
                    n_fail += 1
                    self.on_log("warn", f"write failed for {fname}: {exc}")
                    continue
                per_type[t] += 1
                total += 1
            if ti % 25 == 0:
                # Tick the live records counter + advance the bar against the
                # known total record count; `detail` names the type in flight.
                self.on_count("records_total", total)
                self.on_progress("records", current=total, total=total_records,
                                 pct=_mapped_pct(total, total_records, *_PCT_RECORDS),
                                 detail=_strip_type_prefix(t))
        self.on_progress("records", current=total, total=total_records, pct=_PCT_RECORDS[1])
        self._finish_record_dump(base, per_type, total, n_fail, n_types)

    def _finish_record_dump(self, base: Path, per_type: Counter, total: int,
                            n_fail: int, n_types: int) -> None:
        """Tallies, warnings and the index — identical for serial and parallel."""
        self.on_log("info", f"generic dump: {total:,} records across {n_types} types")
        if n_fail:
            # Surface systemic write failures (disk full, permission, locked dir)
            # rather than hiding them behind per-record warns — a large count here
            # means the dump is materially incomplete even though it did not abort.
            lvl = "error" if n_fail > 50 else "warn"
            self.on_log(lvl, f"generic dump: {n_fail} record(s) unwritable "
                             f"(skipped — long path / locked / disk)")
        self._bump("records_total", total)
        # write an index of per-type counts
        (base / "_index.json").write_text(
            json.dumps({"per_type": dict(per_type.most_common()),
                        "total": total, "n_types": n_types},
                       ensure_ascii=False, indent=2), encoding="utf-8")

    def _bump(self, key: str, n: int) -> None:
        self.counts[key] = n
        # A bumped counter is final: its total is now known, so announce it as
        # the expected value too (idempotent for the pre-planned entity keys).
        self.on_expected(key, n)
        self.on_count(key, n)


# ── value helpers ─────────────────────────────────────────────────────────────
def _envelope(v: Any) -> Optional[Dict[str, float]]:
    if not isinstance(v, dict):
        return None
    x, y, z = (_to_float(v.get(a)) for a in ("x", "y", "z"))
    if any(e is None or not math.isfinite(e) or e <= 0 for e in (x, y, z)):
        return None
    return {"length": round(y, 3), "width": round(x, 3), "height": round(z, 3)}


def _paint_id(paint_class: str) -> str:
    """Stable skin id of a DataCore paint item: the class without `Paint_`,
    slugged (`Paint_Starlancer_Grey_White_Grey` -> `starlancer_grey_white_grey`)."""
    stem = paint_class[len("Paint_"):] if paint_class.lower().startswith("paint_") else paint_class
    return re.sub(r"[^a-z0-9]+", "_", stem.lower()).strip("_")


def _merge_paint_catalog(cat: List[Dict[str, Any]],
                         paints: List[Dict[str, Any]]
                         ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """The DataCore livery list, decorated with what the icon heuristics found.

    Returns ``(catalog rows, build paints)``. The DataCore decides WHICH
    liveries exist and what they are called; a heuristic row with the same
    store name lends its icon and keeps its id (so the 3D rows already on the
    server keep their skin ids). Heuristic rows the DataCore does not list are
    dropped — they were another variant's paint or a file-name guess. The
    factory finish always leads.

    A heuristic row lends itself to ONE paint only: two DataCore paints can
    hit the same row (one by store name, one by id — the Retaliator's
    "Invictus Blue and Gold" and "Grey"), and two rows with one skin id make
    the server's upsert fail (#383). The id match claims first: the icon token
    is the paint class itself (`Paint_Retaliator_Invictus_Grey_Icon`), while
    the heuristic NAME is a localization guess that can belong to a sibling
    paint — name-first gave "Invictus Blue and Gold" the Grey icon and left
    "Grey" iconless as `_2`. A paint whose row is taken gets its own id and no
    borrowed icon, and an id still taken gains `_2`, `_3` …"""
    by_name = {str(c.get("name") or "").strip().lower(): c
               for c in cat if c.get("id") != "standard"}
    # An icon row the heuristics could not name ("starlancer Starlancer Grey
    # White Grey") still carries the paint's own token as its id.
    by_id = {str(c.get("id") or ""): c for c in cat if c.get("id") != "standard"}
    std = next((c for c in cat if c.get("id") == "standard"), None)
    rows: List[Dict[str, Any]] = [std] if std else []
    build: List[Dict[str, Any]] = []
    base_ok = bool(std and std.get("has_material"))
    claimed: set = set()
    olds: List[Optional[Dict[str, Any]]] = [None] * len(paints)
    for lookup in (lambda p: by_id.get(p["id"]),
                   lambda p: by_name.get(p["name"].lower())):
        for i, p in enumerate(paints):
            if olds[i] is not None:
                continue
            hit = lookup(p)
            if hit is not None and id(hit) not in claimed:
                claimed.add(id(hit))
                olds[i] = hit
    # Ids of the claimed rows are reserved first, whatever the paint order,
    # so a fresh paint id never pushes a server id onto `_2`.
    used = {"standard"} if std else set()
    sids: List[str] = [""] * len(paints)
    for pass_old in (True, False):
        for i, (p, old) in enumerate(zip(paints, olds)):
            if (old is not None) != pass_old:
                continue
            base_id = (old or {}).get("id") or p["id"]
            sid, n = base_id, 1
            while sid in used:
                n += 1
                sid = f"{base_id}_{n}"
            used.add(sid)
            sids[i] = sid
    for p, old, sid in zip(paints, olds, sids):
        row = {
            "id": sid,
            "name": p["name"],
            "description": p["description"] or (old or {}).get("description") or "",
            "source": "store",
            "name_verified": True,
            # A tint-only livery recolours the base material, so it is as
            # buildable as the factory finish.
            "has_material": bool(p.get("mtl")) or base_ok,
            "icon": (old or {}).get("icon"),
            "paintClass": p["paintClass"],
        }
        rows.append(row)
        build.append({"id": row["id"], "name": row["name"],
                      "description": row["description"], "mtl": p.get("mtl"),
                      "icon": row["icon"], "source": "store", "name_verified": True})
    return rows, build


def _scalars(d: Dict[str, Any]) -> Dict[str, Any]:
    """Flat scalar fields of a resolved struct (drops nested for typed view)."""
    return {k: v for k, v in d.items()
            if k != "_Type_" and not isinstance(v, (dict, list))}


def _flatten_depth2(d: Dict[str, Any]) -> Dict[str, Any]:
    """Top-level scalars of a resolved struct plus the scalars of its immediate
    child structs, flattened as ``Sub.field`` (the shape `_component_stats()`
    and `_ship_stats()` have always emitted)."""
    flat = _scalars(d)
    for k, v in d.items():
        if not isinstance(k, str) or k.startswith("_"):
            continue
        if isinstance(v, dict):
            for sk, sv in _scalars(v).items():
                flat.setdefault(f"{k}.{sk}", sv)
    return flat


def _accumulate(flat: Dict[str, Any], key: str, value: float) -> None:
    """Sum repeated deltas that target the same resource and direction."""
    prev = flat.get(key)
    flat[key] = value if not isinstance(prev, (int, float)) else prev + value


def _dig(d: Any, *keys) -> Any:
    for k in keys:
        if isinstance(d, dict):
            d = d.get(k)
        else:
            return None
    return d


def _damage_set(d: Any) -> Optional[Dict[str, Any]]:
    if not isinstance(d, dict):
        return None
    keys = ("DamagePhysical", "DamageEnergy", "DamageDistortion",
            "DamageThermal", "DamageBiochemical", "DamageStun")
    if any(k in d for k in keys):
        return {
            "physical": d.get("DamagePhysical"),
            "energy": d.get("DamageEnergy"),
            "distortion": d.get("DamageDistortion"),
            "thermal": d.get("DamageThermal"),
            "biochemical": d.get("DamageBiochemical"),
            "stun": d.get("DamageStun"),
        }
    return None


def _undefined_to_none(v: Any) -> Any:
    """CIG fills AttachDef.Type / SubType with the literal "UNDEFINED" when an
    item has no value. That is "no value", not a category — null it (the web's
    filter lists would otherwise show an "UNDEFINED" chip)."""
    if isinstance(v, str) and v.strip().upper() == "UNDEFINED":
        return None
    return v


def _to_int(v: Any) -> Optional[int]:
    try:
        return int(v) if v is not None else None
    except (TypeError, ValueError, OverflowError):  # OverflowError: Infinity
        return None


def _grade(v: Any) -> Optional[str]:
    i = _to_int(v)
    if i is None:
        return None
    return {1: "A", 2: "B", 3: "C", 4: "D"}.get(i, str(i))


def _tags(attach: Optional[Dict[str, Any]]) -> List[str]:
    if not attach:
        return []
    tags = attach.get("Tags")
    if isinstance(tags, list):
        return [str(t) for t in tags if not isinstance(t, (dict, list))]
    return []


def _port_types(p: Dict[str, Any]) -> List[str]:
    types = p.get("Types") or p.get("types")
    out = []
    if isinstance(types, list):
        for t in types:
            if isinstance(t, dict):
                v = t.get("Type") or t.get("type")
                if v:
                    out.append(str(v))
            elif t is not None:
                out.append(str(t))
    return out


def _as_list(v: Any) -> List[str]:
    """Flag/tag fields as a list of tokens.

    VERIFIED against LIVE 4.10 (probe 2026-09-14, feedback 4263fed1): the
    DataCore emits ``SItemPortDef.Flags`` as ONE whitespace-separated string
    (``"invisible $uneditable"``, ``"dockingport1 uneditable"``), never as a
    list — so the list-only reading below shipped every ``codex_item_ports``
    row with an empty ``flags`` column. Strings are split on whitespace and
    commas; a list is kept token by token.
    """
    if isinstance(v, list):
        return [str(x) for x in v if not isinstance(x, (dict, list))]
    if isinstance(v, str):
        return [t for t in re.split(r"[\s,]+", v.strip()) if t]
    return []


# ── generic deep helpers (no per-ship special-casing) ──────────────────────────
# Dismantle yield (material class + amount handed back per item) and the
# dismantlable flag. VERIFIED against LIVE Data/Game2.dcb (4.x, probe 2026-11-21,
# #1058): no record carries a per-item yield. The schema has exactly two
# dismantle structs, GenericCraftingProcess_Dismantle {efficiency, dismantleTime}
# and CraftingProcess_Dismantle {entityClass, efficiency}; only the first is used,
# by the single record CraftingBlueprintRecord.GlobalGenericDismantle
# (efficiency 0.5, 15 s). The item-specific part comes from the item's OWN
# fabrication blueprint, plus CraftingGlobalParams:
#
#   CraftingGlobalParams
#     dismantleBlacklistResources[]     ResourceType.<X>  -> never handed back
#     dismantleBlacklistEntityClasses[] EntityClassDefinition.<X> -> not dismantlable
#   CraftingBlueprintRecord.blueprint.tiers[].recipe.costs.mandatoryCost
#     CraftingCost_Select "ASPECTS" {count, options[], context[
#         CraftingCostContext_ResultCompositionInclusion {option: Include|Exclude}]}
#       CraftingCost_Select <slot> {count: 1, options: [one leaf]}
#         CraftingCost_Resource {resource, quantity (SCU), minQuality,
#                                context[CraftingCostContext_QuantityMultiplier]}
#         CraftingCost_Item     {entityClass, quantity (pieces), minQuality}
#
# The included costs are the item's resource composition; dismantling hands back
# composition x efficiency minus the blacklisted resources. Anything the data
# cannot settle stays None (= unknown), never a guess: an excluded composition
# (37 magazines), a choice of N out of more slots (3 armour legs) and an item-type
# cost (259 blueprints, an item has no resource composition of its own here).


def _dismantle_global(df: Any) -> Dict[str, Any]:
    """Efficiency + blacklists from GlobalGenericDismantle / CraftingGlobalParams.

    ``efficiency`` is None when no generic dismantle process exists, which
    makes every derived yield unknown.
    """
    out: Dict[str, Any] = {"efficiency": None, "resources": set(), "entities": set()}
    for r in df.records_by_type_name("CraftingBlueprintRecord"):
        if "dismantle" not in r.name.lower():
            continue
        bp = (df.record_to_dict(r, max_depth=6).get("_RecordValue_") or {}).get("blueprint")
        proc = bp.get("processSpecificData") if isinstance(bp, dict) else None
        if isinstance(proc, dict) and proc.get("_Type_") == "GenericCraftingProcess_Dismantle":
            out["efficiency"] = _to_float(proc.get("efficiency"))
            break
    for r in df.records_by_type_name("CraftingGlobalParams"):
        rv = df.record_to_dict(r, max_depth=3).get("_RecordValue_") or {}
        for key, bucket in (("dismantleBlacklistResources", "resources"),
                            ("dismantleBlacklistEntityClasses", "entities")):
            for stub in rv.get(key) or []:
                name = stub.get("_RecordName_") if isinstance(stub, dict) else None
                if isinstance(name, str) and name:
                    out[bucket].add(_strip_type_prefix(name))
    return out


def _context(node: Dict[str, Any], type_name: str) -> Optional[Dict[str, Any]]:
    for c in node.get("context") or []:
        if isinstance(c, dict) and c.get("_Type_") == type_name:
            return c
    return None


def _dismantle_yield(bp_node: Any, efficiency: Optional[float],
                     blacklist: set, ref_stub: Any, cost_quantity: Any) -> Optional[list]:
    """[{material, amount}] handed back when this blueprint's item is dismantled.

    None = unknown (see the module comment above for when); [] = the item is
    made only of blacklisted resources. Amounts are SCU, summed per material,
    in first-seen order.
    """
    if efficiency is None or not isinstance(bp_node, dict):
        return None
    tiers = bp_node.get("tiers")
    if not isinstance(tiers, list) or len(tiers) != 1:
        return None
    costs = ((tiers[0] or {}).get("recipe") or {}).get("costs") or {}
    if costs.get("optionalCosts"):
        return None
    top = costs.get("mandatoryCost")
    if not isinstance(top, dict) or top.get("_Type_") != "CraftingCost_Select":
        return None
    incl = _context(top, "CraftingCostContext_ResultCompositionInclusion")
    if incl is not None and incl.get("option") != "Include":
        return None
    totals: Dict[str, float] = {}

    def walk(node: Any, depth: int) -> bool:
        if depth > 8 or not isinstance(node, dict):
            return False
        t = node.get("_Type_")
        if t == "CraftingCost_Select":
            opts = node.get("options") or []
            if not opts or node.get("count") != len(opts):
                return False
            return all(walk(o, depth + 1) for o in opts)
        if t != "CraftingCost_Resource":
            return False
        material = ref_stub(node.get("resource")).get("className")
        qty = cost_quantity(node.get("quantity"))
        if not material or qty is None:
            return False
        mul = _context(node, "CraftingCostContext_QuantityMultiplier")
        if mul is not None:
            m = _to_float(mul.get("multiplier"))
            if m is None:
                return False
            qty *= m
        if material not in blacklist:
            totals[material] = totals.get(material, 0.0) + qty
        return True

    if not walk(top, 0):
        return None
    return [{"material": m, "amount": round(q * efficiency, 6)} for m, q in totals.items()]


def _dismantlable(output_class: Optional[str], efficiency: Optional[float],
                  blacklist: set) -> Optional[bool]:
    """False for a blacklisted item, True for any other fabricated item."""
    if not output_class or efficiency is None:
        return None
    return output_class not in blacklist


def _to_float(v: Any) -> Optional[float]:
    """Coerce to float, tolerating numeric strings; None on failure."""
    if isinstance(v, bool):  # bool is an int subclass — exclude
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        try:
            return float(v.strip())
        except (TypeError, ValueError):
            return None
    return None


def _find_first_key(node: Any, names: tuple, _depth: int = 0,
                    _max_depth: int = 24) -> Any:
    """Depth-first search for the first scalar value under any of ``names``.

    Generic over the whole resolved object graph. Used to locate fields whose
    *container struct* name varies between entity types but whose *leaf field*
    name is stable (e.g. ``scmSpeed`` may sit on different IFCS structs across
    ship classes). Case-insensitive on keys. Skips DataForge metadata keys.
    """
    if _depth > _max_depth:
        return None
    lowered = {n.lower() for n in names}
    if isinstance(node, dict):
        for k, v in node.items():
            if isinstance(k, str) and k.lower() in lowered and not isinstance(v, (dict, list)):
                return v
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue  # _Type_, _RecordId_, … — never a stat
            found = _find_first_key(v, names, _depth + 1, _max_depth)
            if found is not None:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_first_key(item, names, _depth + 1, _max_depth)
            if found is not None:
                return found
    return None


def _find_first_dict_with(node: Any, required_keys: tuple, _depth: int = 0,
                          _max_depth: int = 24) -> Optional[Dict[str, Any]]:
    """DFS for the first dict that contains ANY of ``required_keys`` directly.

    Returns the containing dict so callers can read several sibling fields off
    one struct (e.g. the damage block carrying all six damage channels).
    """
    if _depth > _max_depth:
        return None
    lowered = {k.lower() for k in required_keys}
    if isinstance(node, dict):
        if any(isinstance(k, str) and k.lower() in lowered for k in node.keys()):
            return node
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue
            found = _find_first_dict_with(v, required_keys, _depth + 1, _max_depth)
            if found is not None:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_first_dict_with(item, required_keys, _depth + 1, _max_depth)
            if found is not None:
                return found
    return None


# ── weapon fire-rate (R4) ────────────────────────────────────────────────────
# Fire actions are INLINE structs under SCItemWeaponComponentParams.fireActions
# (not cross-record refs), but they can be wrapped in sequence action structs
# (`SWeaponActionSequenceParams` -> `sequenceEntries[].weaponAction`) which do
# NOT themselves carry a `fireRate` field at all. A plain depth-first "first
# fireRate anywhere" scan (the previous approach) therefore frequently landed
# on an unrelated nested `fireRate`-shaped leaf instead of the real action's
# value.
#
# VERIFIED against the LIVE 4.9.0 P4K (`KLWE_LaserRepeater_S3`, PR A report):
# the leaf struct actually carrying `fireRate` is `SWeaponActionFireSingleParams`
# (fireRate 750, unit RPM per the enclosing `sequenceEntries[].unit`) — NOT the
# `SWeaponActionFireParams` name an earlier, unverified draft of this file
# assumed (that type does not exist in the live schema; matching only it would
# have found zero fire actions on every real ship weapon). CIG's naming
# convention nests every concrete fire-action variant under the
# `SWeaponActionFire*Params` family (observed: `...FireSingleParams`; likely
# siblings for burst/charge/rapid/beam modes use the same prefix) — so we match
# generically on `_Type_` starting with `SWeaponActionFire` AND the struct
# actually carrying a literal `fireRate` key, rather than hard-coding one
# variant name. This stays generic across weapon types without guessing field
# values: an unrecognised variant simply yields no fire actions (never a wrong
# number).
_FIRE_ACTION_TYPE_PREFIX = "SWeaponActionFire"
_FIRE_RATE_MIN_RPM = 30.0
_FIRE_RATE_MAX_RPM = 15000.0


def _is_fire_action_struct(node: Dict[str, Any]) -> bool:
    t = node.get("_Type_")
    return (isinstance(t, str) and t.startswith(_FIRE_ACTION_TYPE_PREFIX)
            and "fireRate" in node)


def _collect_fire_actions(node: Any, _depth: int = 0,
                          _max_depth: int = 10) -> List[Dict[str, Any]]:
    """DFS collecting every concrete `SWeaponActionFire*Params` struct (any
    variant, matched by literal `fireRate` presence — see module note above)
    under `node`, in encounter order. Descends into sequence-action wrappers
    and lists — fire actions are inline structs, never cross-record
    references."""
    found: List[Dict[str, Any]] = []
    if _depth > _max_depth:
        return found
    if isinstance(node, dict):
        if _is_fire_action_struct(node):
            found.append(node)
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue
            found.extend(_collect_fire_actions(v, _depth + 1, _max_depth))
    elif isinstance(node, list):
        for item in node:
            found.extend(_collect_fire_actions(item, _depth + 1, _max_depth))
    return found


# ── tractor beams (feedback #233) ────────────────────────────────────────────
# A tractor / towing beam is a weapon whose single fire action is a
# `SWeaponActionFireTractorBeamParams` struct. VERIFIED against the LIVE
# 4.10 P4K on 2026-09-17 (GRIN_TractorBeam_S1 "SureGrip S1", GRIN_TractorBeam_S3,
# WEP_TractorBeam_S1_Military_1, WEP_TractorBeam_S2_Utility_1,
# ARGO_ATLS_TractorBeam_S1): the struct carries NO `fireRate`, so the generic
# fire-action walk above never selects it, and its scalars — the beam's reach
# (`maxDistance` / `fullStrengthDistance`, metres) and pull (`minForce` /
# `maxForce`, newtons; `maxVolume`) — never reached the payload.
#
# There is deliberately NO mass figure here: the game files express what a
# beam can move as a FORCE (plus a volume cap and the movement params'
# acceleration band), never as a mass limit. Consumers must not invent one.
# `SGlobalTractorBeamParams` holds only holo/outline visuals (probed) — nothing
# per-beam lives there.
_TRACTOR_ACTION_TYPE = "SWeaponActionFireTractorBeamParams"
_TRACTOR_PARAMS_PREFIX = "tractorBeam."
# (source key on the action struct, emitted key) — SI units as stored.
_TRACTOR_SCALAR_KEYS = (
    ("minForce", "minForce"),                        # N
    ("maxForce", "maxForce"),                        # N
    ("minDistance", "minDistance"),                  # m
    ("maxDistance", "maxDistance"),                  # m
    ("fullStrengthDistance", "fullStrengthDistance"),  # m
    ("maxAngle", "maxAngle"),                        # degrees off boresight
    ("maxVolume", "maxVolume"),                      # engine volume units
    ("tetherBreakTime", "tetherBreakTime"),          # s
    ("safeRangeValueFactor", "safeRangeValueFactor"),  # 0..1 of maxDistance
)
_TRACTOR_MOVEMENT_KEYS = (
    ("minSpeed", "minSpeed"),                        # m/s
    ("maxSpeed", "maxSpeed"),                        # m/s
    ("minAcceleration", "minAcceleration"),          # m/s²
    ("maxAcceleration", "maxAcceleration"),          # m/s²
)


def _find_tractor_action(node: Any, _depth: int = 0,
                         _max_depth: int = 10) -> Optional[Dict[str, Any]]:
    """First `SWeaponActionFireTractorBeamParams` struct under `node` (DFS,
    descends into sequence wrappers and lists like `_collect_fire_actions`)."""
    if _depth > _max_depth:
        return None
    if isinstance(node, dict):
        if node.get("_Type_") == _TRACTOR_ACTION_TYPE:
            return node
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue
            found = _find_tractor_action(v, _depth + 1, _max_depth)
            if found is not None:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_tractor_action(item, _depth + 1, _max_depth)
            if found is not None:
                return found
    return None


# ── sustained-fire cycle (feedback #343) ─────────────────────────────────────
# Burst DPS (alpha × fire rate) ignores every pause; sustained DPS needs the
# two structs that limit how long a gun keeps firing:
#   weaponRegenConsumerParams              energy weapons: ammo pool size,
#       regen per second, cooldown before regen starts, cost per shot
#   connectionParams.simplifiedHeatParams  heat model: overheat temperature,
#       cooling per second, overheat fix time
# Both sit nested under SCItemWeaponComponentParams, so `_scalars(wcp)` never
# kept them. UNVERIFIED leaf names (no live probe in this change): every
# numeric scalar of each struct is copied verbatim under its prefix rather
# than a hand-picked list, and the frontend searches candidate names — an
# absent struct emits nothing, a field is never defaulted.
_REGEN_PARAMS_PREFIX = "regen."
_HEAT_PARAMS_PREFIX = "heat."


def _numeric_scalars(d: Any, prefix: str) -> Dict[str, float]:
    if not isinstance(d, dict):
        return {}
    out: Dict[str, float] = {}
    for k, v in d.items():
        if not isinstance(k, str) or k.startswith("_") or isinstance(v, bool):
            continue
        f = _to_float(v)
        if f is not None:
            out[prefix + k] = f
    return out


def _weapon_cycle_params(wcp: Dict[str, Any]) -> Dict[str, float]:
    """Flat `regen.<key>` / `heat.<key>` scalars of a weapon's regen-consumer
    and simplified-heat structs, or {} when the weapon carries neither."""
    out = _numeric_scalars(wcp.get("weaponRegenConsumerParams"), _REGEN_PARAMS_PREFIX)
    conn = wcp.get("connectionParams")
    heat = conn.get("simplifiedHeatParams") if isinstance(conn, dict) else None
    if heat is None:
        heat = wcp.get("simplifiedHeatParams")
    out.update(_numeric_scalars(heat, _HEAT_PARAMS_PREFIX))
    return out


def _tractor_beam_params(wcp: Dict[str, Any]) -> Dict[str, float]:
    """Flat `tractorBeam.<key>` scalars of a weapon's tractor-beam fire action,
    or {} for every weapon that has none. Nothing is defaulted: a key is
    emitted only when the struct carries a numeric value for it — an explicit
    0.0 (e.g. `minDistance`) is kept as 0.0, an absent field stays absent."""
    fa = _find_tractor_action(wcp.get("fireActions"))
    if fa is None:
        return {}
    out: Dict[str, float] = {}
    for src, dst in _TRACTOR_SCALAR_KEYS:
        v = _to_float(fa.get(src))
        if v is not None:
            out[_TRACTOR_PARAMS_PREFIX + dst] = v
    movement = fa.get("movementParams")
    if isinstance(movement, dict):
        for src, dst in _TRACTOR_MOVEMENT_KEYS:
            v = _to_float(movement.get(src))
            if v is not None:
                out[_TRACTOR_PARAMS_PREFIX + dst] = v
    return out


# -- mining lasers + salvage heads -----------------------------------------------
# VERIFIED LIVE 4.10 (probe 2026-11-26: GRIN Arbor S1/S2, Hofstede, Helix,
# Salvage_Head_standard / _Salvation). `SEntityComponentMiningLaserParams`
# keeps its modifiers in `miningLaserModifiers.<name>.value` (percent, signed;
# the field is null when the laser leaves that axis alone) plus
# `filterParams.filterModifier.value`; the beam itself is the first
# `SWeaponActionFireBeamParams` on `SCItemWeaponComponentParams.fireActions`
# (mannequinTag "laser"): `damagePerSecond.DamageEnergy` is the laser power at
# full throttle, `fullDamageRange` the optimal range and `zeroDamageRange` the
# maximum one. The module slots are ordinary `itemPorts` and need no key. A
# salvage head's numbers sit on its `SWeaponActionFireSalvageRepairParams`.
# Everything is emitted only when the record carries the field.
_MINING_MODIFIER_KEYS = (
    ("laserInstability", "laserInstability"),
    ("optimalChargeWindowSizeModifier", "optimalChargeWindowSize"),
    ("optimalChargeWindowRateModifier", "optimalChargeWindowRate"),
    ("catastrophicChargeWindowRateModifier", "catastrophicChargeWindowRate"),
    ("resistanceModifier", "resistance"),
    ("shatterdamageModifier", "shatterDamage"),
    ("clusterFactorModifier", "clusterFactor"),
)
_BEAM_ACTION_TYPE = "SWeaponActionFireBeamParams"
_SALVAGE_ACTION_TYPE = "SWeaponActionFireSalvageRepairParams"
_SALVAGE_SCALAR_KEYS = (
    "materialEfficiency", "maxVehicleDamageRatio", "maxHealthRepairRate",
    "maxDamageMapRepairRate", "healthToAmmoRatio", "repairedMaterialRatio",
    "rampUpTime", "rampDownTime", "hitRadius",
)
_SALVAGE_RANGE_KEYS = ("maxBeamDistance", "maxSensorDistance", "aimPointSensorRadius")
_SALVAGE_CONTROLLER_KEYS = (
    "fractureTimePerRadiusMetre", "minFracturableRadius", "maxFracturableRadius",
    "minDisintegratableRadius", "maxDisintegratableRadius",
    "disintegrationTimePerRadiusMetre", "disintegrationSCUPerCubicMetre",
    "numFieldSupportersRequired", "fieldAlignmentMaxSpeedMultiplier",
    "fieldAlignmentMaxYieldMultiplier", "fieldAlignmentBaselineFactor",
    "fieldAlignmentFalloffDistanceForward", "fieldAlignmentFalloffDistanceRadial",
)


def _find_struct(node: Any, type_name: str, _depth: int = 0) -> Optional[Dict[str, Any]]:
    """First struct of ``_Type_ == type_name`` under ``node`` (DFS)."""
    if _depth > 10:
        return None
    if isinstance(node, dict):
        if node.get("_Type_") == type_name:
            return node
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue
            found = _find_struct(v, type_name, _depth + 1)
            if found is not None:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_struct(item, type_name, _depth + 1)
            if found is not None:
                return found
    return None


def _mining_laser_params(comps: List[Dict[str, Any]], wcp: Dict[str, Any]) -> Dict[str, float]:
    """Flat `mining.<key>` figures of a mining laser, {} for every other item."""
    ml = _find_component(comps, "SEntityComponentMiningLaserParams")
    if ml is None:
        return {}
    out: Dict[str, float] = {}
    mods = ml.get("miningLaserModifiers")
    if isinstance(mods, dict):
        for src, dst in _MINING_MODIFIER_KEYS:
            node = mods.get(src)
            v = _to_float(node.get("value")) if isinstance(node, dict) else None
            if v is not None:
                out["mining." + dst] = v
        # Etappe D: every further FloatModifier* the struct carries (a modifier
        # CIG adds later), by its own field name — the mapped ones above keep
        # their established keys.
        mapped = {src for src, _dst in _MINING_MODIFIER_KEYS}
        for src, node in mods.items():
            if not isinstance(src, str) or src in mapped or not isinstance(node, dict):
                continue
            t = node.get("_Type_")
            if not (isinstance(t, str) and t.startswith("FloatModifier")):
                continue
            v = _to_float(node.get("value"))
            if v is not None:
                out.setdefault(_mining_modifier_key(src), v)
    fp = ml.get("filterParams")
    fm = fp.get("filterModifier") if isinstance(fp, dict) else None
    v = _to_float(fm.get("value")) if isinstance(fm, dict) else None
    if v is not None:
        out["mining.filter"] = v
    for src in ("throttleMinimum", "throttleLerpSpeed"):
        v = _to_float(ml.get(src))
        if v is not None:
            out["mining." + src] = v
    beams: List[Dict[str, Any]] = []

    def collect(node: Any, depth: int = 0) -> None:
        if depth > 10:
            return
        if isinstance(node, dict):
            if node.get("_Type_") == _BEAM_ACTION_TYPE:
                beams.append(node)
            for k, val in node.items():
                if not (isinstance(k, str) and k.startswith("_") and k.endswith("_")):
                    collect(val, depth + 1)
        elif isinstance(node, list):
            for item in node:
                collect(item, depth + 1)

    collect(wcp.get("fireActions"))
    beam = next((b for b in beams
                 if (b.get("mannequinTag") or {}).get("tag") == "laser"), beams[0] if beams else None)
    if beam is not None:
        dps = beam.get("damagePerSecond")
        energy = _to_float(dps.get("DamageEnergy")) if isinstance(dps, dict) else None
        if energy is not None:
            out["mining.beamPower"] = energy
        for src, dst in (("fullDamageRange", "optimalRangeM"), ("zeroDamageRange", "maxRangeM")):
            v = _to_float(beam.get(src))
            if v is not None:
                out["mining." + dst] = v
    # Etappe D: the second beam (mannequinTag "tractor") is the extraction
    # beam that pulls the fractured ore in — its own power and ranges.
    extraction = next((b for b in beams
                       if (b.get("mannequinTag") or {}).get("tag") == "tractor"), None)
    if extraction is not None:
        dps = extraction.get("damagePerSecond")
        energy = _to_float(dps.get("DamageEnergy")) if isinstance(dps, dict) else None
        if energy is not None:
            out["mining.extractionPower"] = energy
        for src, dst in (("fullDamageRange", "extractionOptimalRangeM"),
                         ("zeroDamageRange", "extractionMaxRangeM")):
            v = _to_float(extraction.get(src))
            if v is not None:
                out["mining." + dst] = v
    return out


def _salvage_head_params(wcp: Dict[str, Any]) -> Dict[str, Any]:
    """Flat `salvage.<key>` figures of a salvage head, {} for every other weapon."""
    fa = _find_struct(wcp.get("fireActions"), _SALVAGE_ACTION_TYPE)
    if fa is None:
        return {}
    out: Dict[str, Any] = {}
    mode = fa.get("salvageRepairMode")
    if isinstance(mode, str) and mode:
        out["salvage.mode"] = mode
    for key in _SALVAGE_SCALAR_KEYS:
        v = _to_float(fa.get(key))
        if v is not None:
            out["salvage." + key] = v
    rng = fa.get("rangeParams")
    if isinstance(rng, dict):
        for key in _SALVAGE_RANGE_KEYS:
            v = _to_float(rng.get(key))
            if v is not None:
                out["salvage." + key] = v
    return out


def _salvage_controller_params(ctrl: Dict[str, Any]) -> Dict[str, float]:
    """Grinder / fracture figures of a `SCItemSalvageControllerParams` (the
    hull-side controller: how fast and how large a wreck it works), keyed by
    leaf name. {} for a tractor-only controller that carries none."""
    st = ctrl.get("structuralParams")
    if not isinstance(st, dict):
        return {}
    out: Dict[str, float] = {}
    for key in _SALVAGE_CONTROLLER_KEYS:
        v = _to_float(st.get(key))
        if v is not None:
            out[key] = v
    return out


# ── turret traverse limits (#793) ───────────────────────────────────────────
# VERIFIED against LIVE 4.10 (probe 2026-10-20, 462 records carrying
# SCItemTurretParams — gimbals, PDCs, manned and remote turrets). The mount's
# traverse lives in `SCItemTurretParams.movementList[]` — a LIST, which the
# generic `_flatten_depth2` drops, so until now the codex only knew the
# gunner's head-look (`SCItemSeatParams`), not how far the mount turns. Each
# entry is one joint (`jointName`) with exactly one of `yawAxis` /
# `pitchAxis` / `rollAxis` set; the axis' `angleLimits` is one of two shapes:
#   SCItemTurretStandardAngleLimitParams  LowestAngle / HighestAngle (degrees)
#   SCItemTurretCustomAngleLimitParams    AngleLimits[] of {TurretRotation,
#       LowestAngle, HighestAngle}: a pitch band that changes with the
#       rotation of `RelativeJointName` (Idris AI turrets, Hammerhead top
#       turret, Polaris side turrets — the hull blocks part of the arc)
# `limitOverwrites[]` are tag-gated limiter states (e.g. a stowed gimbal
# locked to ±1°), not the normal traverse — they are not emitted.
_TURRET_AXES = (("yawAxis", "yaw"), ("pitchAxis", "pitch"), ("rollAxis", "roll"))


def _angle(v: Any) -> Optional[float]:
    f = _to_float(v)
    return round(f, 4) if f is not None else None


def _turret_movement(comps: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Per-axis traverse of a turret/gimbal mount, or [] for every other item.

    One entry per movement axis, in the record's own order:
      joint        jointName of the moving joint
      axis         "yaw" | "pitch" | "roll"
      minAngle     lowest reachable angle in degrees — for a rotation-dependent
      maxAngle     limit the envelope over all of its bands
      speed        deg/s (omitted when the record has none)
      slavedOnly   True only when the joint just follows another (omitted else)
      relativeJoint, limitsByRotation   only for a rotation-dependent limit:
                   [{rotation, minAngle, maxAngle}] keyed by the rotation of
                   `relativeJoint`, in degrees
    """
    tp = _find_component(comps, "SCItemTurretParams")
    if not tp:
        return []
    out: List[Dict[str, Any]] = []
    for move in tp.get("movementList") or []:
        if not isinstance(move, dict):
            continue
        for src, axis_name in _TURRET_AXES:
            axis = move.get(src)
            if not isinstance(axis, dict):
                continue
            limits = axis.get("angleLimits")
            if not isinstance(limits, dict):
                continue
            entry: Dict[str, Any] = {"joint": move.get("jointName"), "axis": axis_name}
            bands = []
            for band in limits.get("AngleLimits") or []:
                if not isinstance(band, dict):
                    continue
                lo, hi = _angle(band.get("LowestAngle")), _angle(band.get("HighestAngle"))
                if lo is None or hi is None:
                    continue
                bands.append({"rotation": _angle(band.get("TurretRotation")),
                              "minAngle": lo, "maxAngle": hi})
            if bands:
                entry["minAngle"] = min(b["minAngle"] for b in bands)
                entry["maxAngle"] = max(b["maxAngle"] for b in bands)
                entry["relativeJoint"] = limits.get("RelativeJointName")
                entry["limitsByRotation"] = bands
            else:
                lo, hi = _angle(limits.get("LowestAngle")), _angle(limits.get("HighestAngle"))
                if lo is None or hi is None:
                    continue
                entry["minAngle"], entry["maxAngle"] = lo, hi
            speed = _to_float(axis.get("speed"))
            if speed is not None:
                entry["speed"] = round(speed, 4)
            if move.get("slavedOnly") is True:
                entry["slavedOnly"] = True
            out.append(entry)
    return out


# ── personal armour resistances + carry capacity (Etappe D) ──────────────────
# `DamageResistanceMacro.damageResistance` is a `DamageResistance` struct with
# one `<X>Resistance` entry per damage type, each `{Multiplier, Threshold}`.
# Matched by shape (a `...Resistance` key holding a Multiplier/Threshold
# struct), not by a fixed channel list: a channel CIG adds is kept, one the
# record leaves out stays absent.
_RESISTANCE_SUFFIX = "Resistance"


def _resistance_entries(node: Any) -> Dict[str, Dict[str, Any]]:
    if not isinstance(node, dict):
        return {}
    out: Dict[str, Dict[str, Any]] = {}
    for k, v in node.items():
        if (isinstance(k, str) and k.endswith(_RESISTANCE_SUFFIX)
                and len(k) > len(_RESISTANCE_SUFFIX) and isinstance(v, dict)
                and any(f in v for f in ("Multiplier", "multiplier", "Threshold", "threshold"))):
            out[k] = v
    return out


def _suit_resistances(macro: Optional[Dict[str, Any]]) -> Dict[str, float]:
    """Flat `resistance.<channel>.multiplier|threshold` of a resolved
    `DamageResistanceMacro` value (or an inline `DamageResistance`)."""
    if not isinstance(macro, dict):
        return {}
    entries = _resistance_entries(macro)
    if not entries:
        entries = _resistance_entries(macro.get("damageResistance"))
    out: Dict[str, float] = {}
    for k, v in entries.items():
        ch = k[: -len(_RESISTANCE_SUFFIX)]
        ch = ch[:1].lower() + ch[1:]
        for src, dst in (("Multiplier", "multiplier"), ("multiplier", "multiplier"),
                         ("Threshold", "threshold"), ("threshold", "threshold")):
            val = _to_float(v.get(src))
            if val is not None and math.isfinite(val):
                out.setdefault(f"resistance.{ch}.{dst}", val)
    return out


def _capacity_scu(container: Optional[Dict[str, Any]], _depth: int = 0) -> Optional[float]:
    """SCU off the first cargo-unit `capacity` inside an `InventoryContainer`
    value (`inventoryType.capacity` on LIVE 4.x; searched by key so a moved
    struct still resolves). None when the record states no capacity."""
    if not isinstance(container, dict) or _depth > 4:
        return None
    scu = _scu_of(container.get("capacity"))
    if scu is not None:
        return scu
    for k, v in container.items():
        if isinstance(k, str) and k.startswith("_"):
            continue
        if isinstance(v, dict):
            scu = _capacity_scu(v, _depth + 1)
            if scu is not None:
                return scu
    return None


# ── ship shield resistances (Etappe D) ───────────────────────────────────────
# `SCItemShieldGeneratorParams.ShieldResistance` / `.ShieldAbsorption` are
# LISTS of `{Min, Max}` structs, one per damage type in the `DamageInfo`
# order (Physical, Energy, Distortion, Thermal, Biochemical, Stun) — lists the
# generic depth-2 flatten drops. Resistance = share of the damage the shield
# ignores, absorption = share of the damage it takes on its HP (fractions
# 0..1 as stored). A dict keyed by channel is read too.
_DAMAGE_CHANNELS = ("physical", "energy", "distortion", "thermal", "biochemical", "stun")
_SHIELD_DAMAGE_LISTS = (("ShieldResistance", "resistance"), ("ShieldAbsorption", "absorption"))


def _min_max(entry: Any) -> Dict[str, float]:
    out: Dict[str, float] = {}
    if not isinstance(entry, dict):
        return out
    for src, dst in (("Min", "min"), ("min", "min"), ("Max", "max"), ("max", "max")):
        val = _to_float(entry.get(src))
        if val is not None and math.isfinite(val) and dst not in out:
            out[dst] = val
    return out


def _add_shield_damage_types(params: Dict[str, Any], flat: Dict[str, Any]) -> None:
    for src, prefix in _SHIELD_DAMAGE_LISTS:
        node = params.get(src)
        if node is None:
            node = params.get(src[:1].lower() + src[1:])
        pairs: List[Tuple[str, Any]] = []
        if isinstance(node, list):
            pairs = list(zip(_DAMAGE_CHANNELS, node))
        elif isinstance(node, dict):
            for ch in _DAMAGE_CHANNELS:
                for key in (ch, ch.capitalize(), "Damage" + ch.capitalize()):
                    if key in node:
                        pairs.append((ch, node[key]))
                        break
        for ch, entry in pairs:
            for bound, val in _min_max(entry).items():
                flat[f"{prefix}.{ch}.{bound}"] = val


# ── weapon fire modes (Etappe D) ─────────────────────────────────────────────
# Each top-level entry of `SCItemWeaponComponentParams.fireActions` is one mode
# the player cycles through. The concrete leaf is a `SWeaponActionFire<Variant>
# Params` carrying `fireRate` (Single / Burst / Rapid / …), possibly wrapped in
# a `SWeaponActionFireChargedParams` or `SWeaponActionSequenceParams`. Beams,
# tractor and salvage actions carry no `fireRate` and are not modes here.
# Per mode: `mode` (variant, lower-cased), `name` (the action's own `name`),
# `wrapper` (charged / sequence), and the leaf's figures when present —
# never defaulted.
_FIRE_MODE_LEAF_KEYS = ("fireRate", "shotCount", "cooldownTime", "heatPerShot",
                        "spinUpTime", "spinDownTime")
_FIRE_MODE_PLACEHOLDER_KEYS = ("@LOC_PLACEHOLDER", "@LOC_INVALID", "@LOC_EMPTY")


def _fire_mode_variant(type_name: str) -> Optional[str]:
    if not type_name.startswith(_FIRE_ACTION_TYPE_PREFIX) or not type_name.endswith("Params"):
        return None
    v = type_name[len(_FIRE_ACTION_TYPE_PREFIX):-len("Params")]
    return v.lower() or None


def _fire_modes(wcp: Dict[str, Any]) -> List[Dict[str, Any]]:
    actions = wcp.get("fireActions")
    if isinstance(actions, dict):
        actions = [actions]
    if not isinstance(actions, list):
        return []
    modes: List[Dict[str, Any]] = []
    for entry in actions:
        if not isinstance(entry, dict):
            continue
        leaves = _collect_fire_actions(entry)
        if not leaves:
            continue
        leaf = next((a for a in leaves if (_to_float(a.get("fireRate")) or 0) > 0), leaves[0])
        variant = _fire_mode_variant(str(leaf.get("_Type_") or ""))
        if variant is None:
            continue
        mode: Dict[str, Any] = {"mode": variant}
        name = entry.get("name") or leaf.get("name")
        if isinstance(name, str) and name:
            mode["name"] = name
        key = entry.get("localisedName") or leaf.get("localisedName")
        if isinstance(key, str) and key.startswith("@") and key not in _FIRE_MODE_PLACEHOLDER_KEYS:
            mode["nameKey"] = key
        etype = str(entry.get("_Type_") or "")
        if entry is not leaf:
            if etype == "SWeaponActionFireChargedParams":
                mode["wrapper"] = "charged"
                charge = _numeric_scalars(entry, "")
                charge.pop("fireRate", None)
                if charge:
                    mode["charge"] = charge
            elif etype == "SWeaponActionSequenceParams":
                mode["wrapper"] = "sequence"
            elif etype:
                mode["wrapper"] = etype
        for k in _FIRE_MODE_LEAF_KEYS:
            v = _to_float(leaf.get(k))
            if v is not None and math.isfinite(v):
                mode[k] = v
        launch = leaf.get("launchParams")
        pellets = _to_float(launch.get("pelletCount")) if isinstance(launch, dict) else None
        if pellets is not None:
            mode["pelletCount"] = pellets
        modes.append(mode)
    return modes


# ── mining modules (Etappe D) ────────────────────────────────────────────────
# A mining module (`AttachDef.Type == "MiningModifier"`) carries its effect in
# `EntityComponentAttachableModifierParams`: every modifier is a
# `FloatModifierMultiplicative` (`value` in percent, signed — the same struct
# a laser's `miningLaserModifiers` uses) under a named field, nested in the
# module's modifier list; active modules add charges / duration scalars.
# Emitted flat into `stats.EntityComponentAttachableModifierParams`:
#   mining.<name>          every FloatModifier* by its field name, mapped
#                          through `_MINING_MODIFIER_KEYS` so a module and a
#                          laser share key names (resistanceModifier ->
#                          mining.resistance); unmapped names lose a
#                          trailing "Modifier"
#   <parent>.<field>       every other numeric scalar, keyed by the struct
#                          field that holds it (top level: just <field>)
# First occurrence wins; nothing is defaulted.
_MODULE_PARAMS_TYPE = "EntityComponentAttachableModifierParams"


def _mining_modifier_key(field_name: str) -> str:
    for src, dst in _MINING_MODIFIER_KEYS:
        if src == field_name:
            return "mining." + dst
    name = field_name[:-len("Modifier")] if field_name.endswith("Modifier") and \
        len(field_name) > len("Modifier") else field_name
    return "mining." + name


def _mining_module_params(amp: Dict[str, Any]) -> Dict[str, float]:
    out: Dict[str, float] = {}

    def walk(node: Any, field_name: Optional[str], depth: int) -> None:
        if depth > 10:
            return
        if isinstance(node, list):
            for item in node:
                walk(item, field_name, depth + 1)
            return
        if not isinstance(node, dict):
            return
        t = node.get("_Type_")
        if isinstance(t, str) and t.startswith("FloatModifier") and field_name:
            v = _to_float(node.get("value"))
            if v is not None and math.isfinite(v):
                out.setdefault(_mining_modifier_key(field_name), v)
            return
        for k, v in node.items():
            if not isinstance(k, str) or k.startswith("_"):
                continue
            if isinstance(v, (dict, list)):
                walk(v, k, depth + 1)
                continue
            f = _to_float(v)
            if f is not None and math.isfinite(f):
                key = k if depth == 0 else f"{field_name}.{k}"
                out.setdefault(key, f)

    walk(amp, None, 0)
    return out


def _select_fire_action(
        fire_actions: List[Dict[str, Any]]
) -> Tuple[Optional[Dict[str, Any]], Optional[float]]:
    """Pick the fire action to derive fireRate/projectilesPerShot/heatPerShot
    from: the FIRST action (in struct order) whose literal `fireRate` is
    positive (skips charge/sequence-wrapper actions sitting at 0 ahead of the
    real one), then sanity-band that single value. Out-of-band is treated as
    absent outright — we do not keep scanning past it, so a bogus first value
    can't be silently papered over by a plausible-looking later one.

    Returns (selected_action_or_None, rpm_or_None).
    """
    for fa in fire_actions:
        rpm = _to_float(fa.get("fireRate"))
        if rpm is not None and rpm > 0:
            if _FIRE_RATE_MIN_RPM <= rpm <= _FIRE_RATE_MAX_RPM:
                return fa, rpm
            return None, None
    return None, None


def _find_geometry_path(node: Any, _depth: int = 0, _max_depth: int = 12) -> Optional[str]:
    """DFS for the first ``.cga``/``.cgf`` mesh path string anywhere in ``node``."""
    if _depth > _max_depth:
        return None
    if isinstance(node, str):
        return node if node.lower().endswith((".cga", ".cgf")) else None
    if isinstance(node, dict):
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue
            found = _find_geometry_path(v, _depth + 1, _max_depth)
            if found:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_geometry_path(item, _depth + 1, _max_depth)
            if found:
                return found
    return None


#: Mesh formats a record can point at that the silhouette tracer does not read (#1004).
_UNTRACED_MESH_EXTS = (".skin", ".chr", ".cdf")


def _find_untraced_mesh_path(node: Any, _depth: int = 0, _max_depth: int = 12) -> Optional[str]:
    """DFS for the first ``.skin``/``.chr``/``.cdf`` path string anywhere in ``node`` —
    only used to name the format in a ``no_mesh`` silhouette skip."""
    if _depth > _max_depth:
        return None
    if isinstance(node, str):
        return node if node.lower().endswith(_UNTRACED_MESH_EXTS) else None
    if isinstance(node, dict):
        for k, v in node.items():
            if isinstance(k, str) and k.startswith("_") and k.endswith("_"):
                continue
            found = _find_untraced_mesh_path(v, _depth + 1, _max_depth)
            if found:
                return found
    elif isinstance(node, list):
        for item in node:
            found = _find_untraced_mesh_path(item, _depth + 1, _max_depth)
            if found:
                return found
    return None


def _damage_set_anycase(d: Optional[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    """Build a 6-channel DamageSet from a struct using case-insensitive keys.

    The live ``DamageInfo`` struct uses keys like ``DamagePhysical`` but casing
    has varied across patches; match case-insensitively and on the bare channel
    name (``Physical``) as a fallback.
    """
    if not isinstance(d, dict):
        return None
    ci = {k.lower(): v for k, v in d.items() if isinstance(k, str)}

    def pick(channel: str) -> Any:
        return ci.get(f"damage{channel}") or ci.get(channel)

    channels = ("physical", "energy", "distortion", "thermal",
                "biochemical", "stun")
    out = {c: pick(c) for c in channels}
    if any(v is not None for v in out.values()):
        return out
    return None
