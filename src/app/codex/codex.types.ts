// Codex domain interfaces — the READ shape Wave 3 consumes.
// -----------------------------------------------------------------------------
// These mirror the extractor output contract (docs/concepts/codex-extraction-
// output.md) AS STORED in the codex_* tables (migration 00008). The promoted
// columns are typed here; the heterogeneous rest lives in `payload` (the full
// per-entity JSON the extractor wrote — typed loosely as the *Payload shapes).
//
// Row types (snake_case, generated) come from src/app/core/database.types.ts —
// import { Tables } from there if you want the exact DB row. The interfaces
// below are the ergonomic camelCase view a service/mapper should expose.
//
// See docs/concepts/codex-extraction-output.md "Wave-2 → Wave-3 read contract"
// for the exact supabase-js queries (search / list-by-kind / detail).

import type { Tables } from '../core/database.types';

// ── DB row aliases (snake_case, exactly as returned by supabase-js) ──────────
export type CodexBuildRow = Tables<'codex_builds'>;
export type CodexManufacturerRow = Tables<'codex_manufacturers'>;
export type CodexShipRow = Tables<'codex_ships'>;
export type CodexWeaponRow = Tables<'codex_weapons'>;
export type CodexComponentRow = Tables<'codex_components'>;
export type CodexItemRow = Tables<'codex_items'>;
export type CodexAmmunitionRow = Tables<'codex_ammunition'>;
export type CodexItemPortRow = Tables<'codex_item_ports'>;
export type CodexEntityStringRow = Tables<'codex_entity_strings'>;
export type CodexKeybindRow = Tables<'codex_keybinds'>;

// ── Shared shapes (from the extraction contract) ─────────────────────────────
export interface LocalizedText {
  de: string;
  en: string;
  key: string; // raw global.ini key for fallback/debug
}

export interface ManufacturerRef {
  code: string;
  name: LocalizedText;
  className: string;
}

export interface ExtractSource {
  channel: string;
  patch: string;
  build: string;
}

export interface ItemPort {
  portName: string | null;
  minSize: number | null;
  maxSize: number | null;
  types: string[];
  flags: string[];
  // ── hardpoint position on the hull (#137 part 3) ──
  // Absent on anything extracted before the uploader learned to read the hull
  // mesh's helper nodes, so all three are optional AND nullable.
  /** Mesh helper node the port attaches to (audit trail for the join). */
  helperName?: string | null;
  /** [x,y,z] metres in hull model space: +X starboard, +Y nose, +Z up. */
  position?: number[] | null;
  /** [x,y,z,w] mount facing in the same space. */
  rotation?: number[] | null;
}

/**
 * Where each of a ship's hardpoints sits on the hull, keyed by RAW port name.
 * Covers the default-loadout mounts too (on ships, weapon/shield hardpoints
 * usually appear nowhere else) plus `hardpoint_*` helper nodes of the mesh.
 * Parsed out of the ship's `.cga` by the desktop uploader — see
 * `data-uploader/python/sc_extract/hardpoints.py` for the axis convention.
 */
export interface HardpointTransformEntry {
  position: number[];
  rotation: number[] | null;
  /** The mesh helper node this resolved to. */
  helper: string;
  /** How it was matched: `helper` | `portName` | `mesh`. */
  source: 'helper' | 'portName' | 'mesh';
}

/** The box hardpoint positions live in, so a consumer can normalise them. */
export interface HardpointFrameData {
  min: number[];
  max: number[];
  /** `bbox` = the hull's own bounding box; `ports` = derived from the points. */
  source: 'bbox' | 'ports';
}

export interface LoadoutEntry {
  itemPortName: string | null;
  entityClassName: string | null; // null = port stock-empty
  /**
   * The stock fit of the item installed HERE — a gun mount's gun, a rack's
   * missiles, a turret's weapon. Absent when the occupant carries nothing (and
   * on every extract made before the uploader resolved it), so consumers must
   * treat "no key" as "unknown", never as "carries nothing".
   */
  entries?: LoadoutEntry[];
}

export type EntityKind = 'ship' | 'weapon' | 'component' | 'item' | 'blueprint';
export type WeaponClass = 'Ship' | 'FPS';
export type ComponentKind =
  | 'PowerPlant' | 'Shield' | 'Cooler' | 'QuantumDrive' | 'Thruster'
  | 'FuelTank' | 'FuelIntake' | 'CargoGrid' | 'Radar' | 'Other';
export type Lang = 'de' | 'en';

// ── payload JSON shapes (the full per-entity extractor output) ───────────────
export interface BaseEntityPayload {
  className: string;
  guid: string;
  type: string;
  recordTag: string | null;
  name: LocalizedText;
  description: LocalizedText;
  manufacturer: ManufacturerRef | null;
  tags: string[];
  iconPath: null;
  previewImage: string | null; // WebP filename in the codex-previews bucket
  /** Colour still of the item's 3D model, a WebP name in the same bucket (#402); absent when the build has none. */
  renderImage?: string | null;
  source: ExtractSource;
  entityKind: EntityKind;
  /** Traverse of a turret / gimbal mount (#793); absent on every other entity and on older extracts. */
  turretMovement?: TurretMovementAxis[];
}

/**
 * One movement axis of a turret or gimbal mount, from
 * `SCItemTurretParams.movementList` (`_turret_movement` in
 * `data-uploader/python/sc_extract/dataforge_extract.py`). Angles in degrees.
 * Tag-gated limiter states (a stowed gimbal locked to ±1°) are not included.
 */
export interface TurretMovementAxis {
  /** jointName of the moving joint. */
  joint: string | null;
  axis: 'yaw' | 'pitch' | 'roll';
  /** Lowest / highest reachable angle — for a rotation-dependent limit the envelope over all bands. */
  minAngle: number;
  maxAngle: number;
  /** deg/s; absent when the record has none. */
  speed?: number;
  /** Present (true) only when the joint just follows another one. */
  slavedOnly?: true;
  /** Rotation-dependent limits only: the joint whose rotation selects the band. */
  relativeJoint?: string | null;
  /** Rotation-dependent limits only: the band per rotation of `relativeJoint` (degrees). */
  limitsByRotation?: { rotation: number | null; minAngle: number; maxAngle: number }[];
}

// Real-world bounding-box dimensions (metres) parsed from the .cga mesh.
export interface Dimensions {
  length: number;
  width: number;
  height: number;
  min: number[];
  max: number[];
}

/**
 * One deck of a ship (`InteriorMapSectionDefinition` under `ship_setup/`,
 * mapping + naming rules in `data-uploader/python/sc_extract/ship_decks.py`).
 * `order` is 0-based: Lower < Main < Upper for positional decks (bottom first),
 * else CIG's deck number (not verified as bottom-first). `name` is null when
 * neither the record nor its name yields a game string — show a fallback.
 * `de` is often null (the game ships English only); fall back to `en`.
 */
export interface ShipDeck {
  key: string;
  name: { en: string | null; de: string | null } | null;
  order: number;
  /**
   * The uploader's catch-all deck for rooms no authored deck takes (#797) —
   * it carries its own name and draws like any deck, but is no real deck, so
   * deck lists leave it out.
   */
  fallback?: boolean;
  /**
   * Not a game deck: the uploader grouped the rooms of a hull that authors no
   * deck sections (Idris) by floor height (`ship_rooms.derive_levels`). The
   * web says so wherever it names the deck.
   */
  derived?: boolean;
  /** Floor height (m) of a derived level, median of its rooms. */
  floorZ?: number;
  /**
   * Rooms on this deck (#797, `sc_extract/ship_rooms.py`), in the hull's model
   * frame (metres, +X starboard, +Y nose). Absent on decks no room maps to and
   * on every build extracted before the uploader read the object containers.
   */
  rooms?: ShipDeckRoom[];
  /** 2D box over every room of the deck; present together with `rooms`. */
  bounds?: { min: number[]; max: number[] } | null;
}

export interface ShipDeckRoom {
  /** Entity name in the container (`MedicalBay_Room_RN`) — stable id + fallback label. */
  key: string;
  name: { en: string | null; de: string | null } | null;
  /** The game's loc key (`@`-less, lower-cased) when the room has one; absent on older uploads. */
  locKey?: string;
  /**
   * Synthetic locale key `scc_room_<slug>` of the English label when the game ships no German
   * for the room — the translation pipeline translates it (E14, `RoomLabelTranslations`).
   */
  labelKey?: string;
  /** Room pivot [x, y, z]. */
  pos: number[];
  floorZ: number | null;
  height: number | null;
  /** Outlined floor footprints as 2D polygons `[[x, y], …]`. */
  shapes: number[][][];
  /** Floor triangles of trimesh volumes (filled, not outlined); empty with `shapes` = pin only. */
  tris?: number[][][];
  /**
   * A stair, ladder or lift on a derived deck: the keys of every deck it joins
   * (it is listed on each of them).
   */
  connects?: string[];
  /**
   * Relay item port that powers the room's object container
   * (`objectContainers[].resourceNetworkItemportName`, e.g. `hardpoint_relay_messhall_left`).
   * Absent when the container names none and on builds before the interior extract.
   */
  poweredBy?: string;
}

/**
 * Interior element groups (concept 20261117-1810 r1-scope): the filter chips of the
 * holotable and the group of every `ShipInteriorPoi.cat`.
 */
export type ShipInteriorGroup = 'cargo' | 'ways' | 'med' | 'weapons' | 'lockers' | 'fire' | 'tech' | 'living' | 'doors';

/** Category of one interior element; each belongs to exactly one `ShipInteriorGroup`. */
export type ShipInteriorCat =
  // ways
  | 'lift' | 'stairs' | 'ladder' | 'ramp' | 'airlock' | 'dockingTube' | 'escapePod'
  // med
  | 'medBed' | 'respawn'
  // weapons / lockers
  | 'weaponRack' | 'locker'
  // fire
  | 'fireExt'
  // tech
  | 'relay' | 'powerPlant' | 'cooler' | 'shield' | 'quantumDrive' | 'jumpDrive' | 'lifeSupport'
  | 'radar' | 'fuelTank' | 'maintenance' | 'turret' | 'computer'
  // living
  | 'bed' | 'head'
  // doors
  | 'door';

/** Kind of a door (r2-doors `kind`). */
export type ShipDoorKind = 'room' | 'inner' | 'lift' | 'hangar' | 'bow' | 'airlock' | 'ramp' | 'cell';

/** One interior element in the hull model frame (metres, +X starboard, +Y nose, +Z up). */
export interface ShipInteriorPoi {
  cat: ShipInteriorCat;
  /** Position [x, y, z], rounded to 0.1 m. */
  pos: number[];
  /** Key of the `ShipDeck` it stands on. */
  deck: string;
  /** Key of the `ShipDeckRoom` it stands in, when one contains it. */
  room?: string;
  /** Entity / item class (`Weapon_Rack_…`, `POWR_AEGS_S04_Idris_SCItem`) — search + fallback label. */
  cls?: string;
  /** Loadout item port for loadout elements (components, relays, turrets). */
  port?: string;
  /** Doors only (r2-doors). */
  door?: {
    kind: ShipDoorKind;
    breachable: boolean;
    /** Nearest door control panel [x, y, z], null when none sits beside it. */
    panel: number[] | null;
  };
  /** Ladders and stairs: the deck keys they join (bottom first). */
  connects?: string[];
}

/** One cargo grid of the default loadout. */
export interface ShipCargoGrid {
  port: string;
  cls: string;
  /** Interior dimensions [x, y, z] in metres. */
  dims: number[];
  /** Centre of the grid floor [x, y, z]. */
  pos: number[];
  /** floor(x/1.25)·floor(y/1.25)·floor(z/1.25). */
  scu: number;
  deck: string;
  room?: string;
}

/** A lift shaft: its position and every stop. */
export interface ShipLift {
  /** Shaft position [x, y]. */
  at: number[];
  /** Stop floor heights (m), ascending. */
  stops: number[];
  /** Deck keys it serves, bottom first. */
  decks: string[];
}

/**
 * Interior of a ship (concept 20261117-1810): elements, cargo grids, lifts and the
 * cargo the extract could not place. Absent on every build before the interior extract
 * and on vehicles without interior containers — the UI then shows no interior, never zeros.
 */
export interface ShipInterior {
  pois: ShipInteriorPoi[];
  cargoGrids: ShipCargoGrid[];
  lifts: ShipLift[];
  /** SCU the extract placed (sum of `cargoGrids[].scu`). */
  cargoScuLocated: number;
  /**
   * Cargo grid ports the extract could not place (no item class, no dimensions) —
   * r1-gaps "show": the UI names the gap against the ship's SCU.
   */
  cargoGaps: { port: string; reason: 'noClass' | 'noDims' | 'noPos' }[];
}

export interface ShipPayload extends BaseEntityPayload {
  entityKind: 'ship';
  role: string | null; // localization key
  crew: { size: number | null };
  vehicleName: LocalizedText;
  dimensions: Dimensions | null; // L/W/H in metres from the .cga bounding box
  // Resolved from the FlightController ITEM entity referenced from the
  // ship's default loadout (itemPortName "hardpoint_controller_flight"), NOT
  // from the ship's own Components — that entity's IFCSParams struct carries
  // scmSpeed/maxSpeed/boostSpeed(Forward)/maxAngularVelocity. Any field the
  // struct doesn't carry stays null (never guessed). boostSpeed is forward
  // boost only. See docs/concepts/codex-extraction-output.md §0b.
  flight: {
    scmSpeed: number | null; maxSpeed: number | null; boostSpeed: number | null;
    pitch: number | null; yaw: number | null; roll: number | null; // deg/s
    /** Wheeled vehicles: `Handling/Power@reverseSpeed` of the vehicle XML (m/s). */
    reverseSpeed?: number | null;
  };
  itemPorts: ItemPort[];
  defaultLoadout: LoadoutEntry[];
  // Hardpoint positions on the hull (#137 part 3). Both absent for every ship
  // extracted before the uploader could read them — consumers must treat that
  // as "position unknown", never as an error.
  hardpointTransforms?: Record<string, HardpointTransformEntry> | null;
  hardpointFrame?: HardpointFrameData | null;
  /**
   * Authored decks of the ship's hull family, in display order (#796). Absent
   * (never `[]`) when the hull has no authored decks and on every build
   * extracted before the uploader emitted it.
   */
  decks?: ShipDeck[];
  /** Interior elements, cargo grids and lifts (concept 20261117-1810); see `ShipInterior`. */
  interior?: ShipInterior;
  // Whitelist-only ship stats (PR A task 1) — currently just the signature
  // system (SSCSignatureSystemParams: IR/EM/cross-section). Same struct-keyed
  // shape as ComponentPayload.stats, but on an allowlist (not the item/
  // component blacklist) because a ship's Components list is far larger and
  // noisier — see _SHIP_STATS_WHITELIST in dataforge_extract.py. Absent when
  // the whitelist finds nothing (never an empty object).
  stats?: Record<string, Record<string, string | number | boolean | null>>;
  // ── schema 3 additions (energy-dock / ranking redesign, MASTER §14) ────────
  // All four are OPTIONAL and NULLABLE: every build extracted before schema 3
  // simply lacks them and the UI must render a gap, never a zero.
  /** Hull HP (Σ `Part@damageMax`) and hull mass (kg) from the vehicle XML. */
  hull?: { hp: number | null; mass: number | null } | null;
  /** Armour HP (`SHealthComponentParams.Health`) of the armour item the stock loadout fits. */
  armorHp?: number | null;
  /** Vehicle size class S1-S6 (`AttachDef.Size`); absent on builds before 2026-11-06. */
  sizeClass?: number | null;
  /** Cargo grid capacity in SCU (interiorDimensions ÷ 1.25³). */
  cargoScu?: number | null;
  /** Σ stock fuel tanks in SCU; `quantum` is the quantum range's numerator. */
  fuel?: { hydrogen: number | null; quantum: number | null } | null;
  /**
   * Why `cargoScu` is what it is — `cargoScu` alone cannot say it, because a
   * fighter and a Nomad are both `null`:
   * - `measured`   — a grid or ore pod was found and sized; `cargoScu` carries it.
   * - `unmeasured` — a container record is referenced but could not be
   *   resolved, so the chip must disclose a GAP, not claim "Kein Laderaum".
   *   Since uploader 0.69.0 (#842) only that case; older builds also used it
   *   for every cargo-named entry without a sized grid (the Nomad's bed door).
   * - `none`       — no sized hold in the game files; the ghost chip
   *   "Kein Laderaum" (a Gladius). Since uploader 0.88.0 (#407) a hull whose
   *   only grid is a hull-named one outside the stock fit (the Nomad, 24 SCU)
   *   reads `measured`.
   * Absent on pre-schema-3 extracts — treat a missing value as `unmeasured`
   * only when `cargoScu` is null AND the ship is known to haul, else `none`.
   */
  cargoStatus?: 'measured' | 'unmeasured' | 'none' | null;
  /** `VehicleCareer` reference — localization key or raw career name. */
  career?: string | null;
}

export interface WeaponPayload extends BaseEntityPayload {
  entityKind: 'weapon';
  weaponClass: WeaponClass;
  attachType: string | null; // AttachDef.Type — matches hardpoint port `types`
  subType: string | null;
  size: number | null;
  grade: string | null;
  // Flat scalars of `SCItemWeaponComponentParams` plus the derived combat set
  // (fireRate, projectileSpeed, impactDamage …). Schema 5 adds the
  // tractor-beam block for beams (see TRACTOR_BEAM_PARAM_PREFIX): flat
  // `tractorBeam.<key>` numbers read from the beam's own fire action.
  weaponParams: Record<string, string | number | boolean | null>;
  itemPorts: ItemPort[];
  // Schema 3: weapons gain the same struct-keyed `stats` map components and
  // items already have (allowlisted: ItemResourceComponentParams,
  // SHealthComponentParams, SDistortionParams, SEntityPhysicsControllerParams,
  // SCItemAimableComponentParams). Absent on every pre-schema-3 build.
  stats?: Record<string, Record<string, string | number | boolean | null>>;
}

// ── ItemResourceComponentParams — the energy/signature contract (MASTER §8a) ──
// The extractor emits ONE flat stats group named `ItemResourceComponentParams`
// per component / weapon / item. Keys are prefixed with the resource state they
// belong to (`online.` is the default state every consumer reads); `stateNames`
// lists the states the record actually carries, `|`-joined, so the UI can tell
// "this item has no NAV state" apart from "the extractor did not look".
//
//   online.power.consumeSegments   SPowerSegmentResourceUnit.units (consumption)
//   online.power.consumeUnits      SStandardResourceUnit.standardResourceUnits
//   online.power.generateSegments  SPowerSegmentResourceUnit.units (generation)
//   online.power.minFraction       minimumConsumptionFraction (0..1)
//   online.coolant.consume         SRU/s coolant drawn
//   online.coolant.generate        SRU/s coolant produced
//   online.shield.generate         SRU/s shield regen produced
//   online.em.nominal / em.decayRate
//   online.ir.nominal / ir.decayRate
//   online.powerRanges.{low,medium,high}.{start,modifier}
export const RESOURCE_STATS_GROUP = 'ItemResourceComponentParams';

/**
 * Payloads the energy dock left without any power (codex-power-effects).
 * Readers keep the item's rows but show 0 / "—" for what it delivers, so
 * nothing jumps or disappears on a pip click. Kept OUTSIDE the payload: a
 * rank-parts payload is a guarded proxy that declines any unknown key read.
 */
const POWER_OFFLINE = new WeakSet<object>();

/** A payload that must not be spread (a rank-parts slice declines a look at keys
 * it does not carry) copies itself under this key. */
export const PAYLOAD_COPY = Symbol('payload copy');

/** A copy of `payload` with some of its top-level keys replaced. */
export function copyPayload<T extends object>(payload: T, patch: Partial<Record<string, unknown>> = {}): T {
  const copy = (payload as { [PAYLOAD_COPY]?: (patch: object) => object })[PAYLOAD_COPY];
  return (copy ? copy(patch) : { ...payload, ...patch }) as T;
}

/** A copy of `payload` marked as having no power. */
export function markPowerOffline<T extends object>(payload: T): T {
  const copy = copyPayload(payload);
  POWER_OFFLINE.add(copy);
  return copy;
}

export function isPowerOffline(payload: unknown): boolean {
  return !!payload && typeof payload === 'object' && POWER_OFFLINE.has(payload);
}

/** The default resource state every consumer/generator carries. */
export const RESOURCE_DEFAULT_STATE = 'online';

/** Flat key builder for the resource group — `resourceKey('power.consumeSegments')`. */
export function resourceKey(field: string, state: string = RESOURCE_DEFAULT_STATE): string {
  return `${state}.${field}`;
}

/**
 * Standard resource units per whole power segment. Weapons draw
 * `SStandardResourceUnit` power (1.0 units each) while components draw whole
 * `SPowerSegmentResourceUnit` segments; dividing by this puts a gun and a
 * cooler on ONE comparable scale. Lives here, not in a consumer, because the
 * swap picker and the per-module stat sheet both convert and must never drift.
 */
export const STANDARD_UNITS_PER_SEGMENT = 4 / 3;

// ── reading the resource group ───────────────────────────────────────────────
// These three live in the types module rather than in `codex-power.ts` because
// BOTH the energy dock and the per-module stat sheet need them, and the dock
// sits downstream of the stat sheet in the import graph (codex-power →
// codex-loadout-stats → codex-equipped-stats). `codex-power.ts` re-exports
// them, so every existing import path keeps working.

function resourceStatsMap(payload: unknown): Record<string, Record<string, unknown>> | undefined {
  const s = (payload as { stats?: unknown } | null | undefined)?.stats;
  return s && typeof s === 'object' ? (s as Record<string, Record<string, unknown>>) : undefined;
}

/** True when the payload carries an `ItemResourceComponentParams` group at all. */
export function hasResourceGroup(payload: unknown): boolean {
  const stats = resourceStatsMap(payload);
  if (!stats) return false;
  return Object.keys(stats).some((k) =>
    k.toLowerCase().includes(RESOURCE_STATS_GROUP.toLowerCase()),
  );
}

/**
 * The resource states a record carries, in extractor order. Schema 3 writes
 * them `|`-joined into `stateNames`; an empty list means the group is absent.
 */
export function resourceStateNames(payload: unknown): string[] {
  const stats = resourceStatsMap(payload);
  let raw: unknown;
  if (stats) {
    for (const [structName, fields] of Object.entries(stats)) {
      if (!structName.toLowerCase().includes(RESOURCE_STATS_GROUP.toLowerCase())) continue;
      if (!fields || typeof fields !== 'object') continue;
      for (const [k, v] of Object.entries(fields)) {
        if (k.toLowerCase() === 'statenames') raw = v;
      }
    }
  }
  if (typeof raw !== 'string') return [];
  return raw
    .split('|')
    .map((n) => n.trim())
    .filter((n) => n !== '');
}

/**
 * Which state's numbers to read. The extractor ALWAYS prefixes its keys with
 * the lower-cased state name, so there is no bare-key fallback to try: prefer
 * `online`, otherwise the first state the record lists. `null` when the record
 * carries no resource group at all — that is `missing`, not a zero.
 */
export function resolveResourceState(payload: unknown): string | null {
  const names = resourceStateNames(payload).map((n) => n.toLowerCase());
  if (names.length === 0) return hasResourceGroup(payload) ? RESOURCE_DEFAULT_STATE : null;
  if (names.includes(RESOURCE_DEFAULT_STATE)) return RESOURCE_DEFAULT_STATE;
  return names[0];
}

/**
 * The extractor `schema_version` this app's ship page is written against.
 * A loaded build BELOW this number is missing additions this page reads —
 * the data pill turns gold with "Re-Extract ausstehend" (MASTER §2/§11).
 * Schema 4 (feedback #227): plain ITEMS keep their resource network, which is
 * where the radar, life-support, tractor and flight-controller draws live.
 * Schema 5 (feedback #233): tractor beams carry their reach and pull
 * (`weaponParams.tractorBeam.*`).
 * Schema 6 (feedback #237): every weapon links to the round it fires
 * (`weaponParams.ammoClassName` / `ammoGuid` / `ammoCapacity`) — the link a
 * countermeasure launcher needs before its hardpoint can show the decoy's
 * signature values and the rounds carried.
 */
export const EXPECTED_SCHEMA_VERSION = 6;

// ── tractor beams (extractor schema 5, feedback #233) ────────────────────────
// A tractor / towing beam is a weapon whose only fire action is CIG's
// `SWeaponActionFireTractorBeamParams`. The extractor flattens that struct's
// scalars onto `weaponParams` under this prefix, SI units as stored:
//
//   tractorBeam.maxDistance           m    — how far the beam reaches at all
//   tractorBeam.fullStrengthDistance  m    — up to here it pulls at full force
//   tractorBeam.minDistance           m
//   tractorBeam.maxForce              N    — the pull; NOT a mass (see below)
//   tractorBeam.minForce              N
//   tractorBeam.maxVolume                  — engine volume cap of the target
//   tractorBeam.maxAngle              °    — off-boresight cone
//   tractorBeam.tetherBreakTime       s    — how long an overstressed tether holds
//   tractorBeam.safeRangeValueFactor  0..1 — of maxDistance
//   tractorBeam.minSpeed / maxSpeed   m/s  — movement band of the held object
//   tractorBeam.minAcceleration / maxAcceleration  m/s²
//
// The game files know NO mass limit for a beam — what it can move is a force
// (F = m·a: a heavier object simply moves slower, and the tether breaks when
// the required force stays above `maxForce` for `tetherBreakTime`). The UI
// therefore shows the force and says so, and never derives a "max mass".
export const TRACTOR_BEAM_PARAM_PREFIX = 'tractorBeam.';

/** Flat key builder for the block — `tractorBeamKey('maxDistance')`. */
export function tractorBeamKey(field: string): string {
  return `${TRACTOR_BEAM_PARAM_PREFIX}${field}`;
}

/**
 * True when the weapon IS a tractor / towing beam — by CIG's own attach type
 * (`TractorBeam`, `TowingBeam`) or, for the size-3 heads that attach as
 * `SalvageHead` (GRIN_TractorBeam_S3, WEP_TractorBeam_S3_*), by the class
 * name. Deliberately NOT by name alone: the remote TURRET that carries a beam
 * (`DRAK_Ironclad_Remote_Turret_Tractor_Beam`, attachType `Turret`) is a
 * mount, has no beam numbers of its own and must never be told it is missing
 * them. Independent of whether the extract already carries the beam's
 * numbers, so the UI can say "not in this extract" on a pre-schema-5 build.
 */
export function isTractorBeamWeapon(payload: unknown): boolean {
  const p = payload as
    | { entityKind?: string; attachType?: string | null; className?: string | null }
    | null
    | undefined;
  if (!p || typeof p !== 'object' || p.entityKind !== 'weapon') return false;
  const attach = (p.attachType ?? '').toLowerCase();
  if (attach === 'tractorbeam' || attach === 'towingbeam') return true;
  return attach === 'salvagehead' && /tractor|towing/i.test(p.className ?? '');
}

/** True when the payload carries at least one `tractorBeam.*` number. */
export function hasTractorBeamParams(payload: unknown): boolean {
  const params = (payload as { weaponParams?: Record<string, unknown> } | null | undefined)
    ?.weaponParams;
  if (!params || typeof params !== 'object') return false;
  return Object.entries(params).some(
    ([k, v]) => k.startsWith(TRACTOR_BEAM_PARAM_PREFIX) && typeof v === 'number',
  );
}

/** True when the loaded build predates {@link EXPECTED_SCHEMA_VERSION}. */
export function isReExtractPending(schemaVersion: number | null | undefined): boolean {
  return typeof schemaVersion === 'number' && schemaVersion < EXPECTED_SCHEMA_VERSION;
}

export interface ComponentPayload extends BaseEntityPayload {
  entityKind: 'component';
  kind: ComponentKind;
  attachType: string | null;
  subType: string | null;
  size: number | null;
  grade: string | null;
  // Heterogeneous: keyed by the LIVE component-params struct name
  // (e.g. SCItemShieldGeneratorParams, SCItemQuantumDriveParams, ...).
  stats: Record<string, Record<string, string | number | boolean | null>>;
  itemPorts: ItemPort[];
}

export interface ItemPayload extends BaseEntityPayload {
  entityKind: 'item';
  attachType: string | null;
  subType: string | null;
  size: number | null;
  grade: string | null;
  // Personal FPS armor / clothing pieces carry a heterogeneous stat block,
  // keyed by the LIVE component-params struct name (e.g. SCItemSuitArmorParams,
  // SCItemClothingParams). Absent for stat-less items.
  stats?: Record<string, Record<string, string | number | boolean | null>>;
}

export interface DamageSet {
  physical: number | null; energy: number | null; distortion: number | null;
  thermal: number | null; biochemical: number | null; stun: number | null;
}

export interface AmmunitionPayload {
  className: string;
  guid: string;
  speed: number | null;
  lifetime: number | null;
  size: number | null;
  impactDamage: DamageSet | null;
  raw: Record<string, unknown>; // full resolved AmmoParams — nothing lost
  source: ExtractSource;
}

export interface ManufacturerPayload {
  className: string;
  guid: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  source: ExtractSource;
}

// ── Ergonomic camelCase read models (promoted columns + typed payload) ───────
export interface CodexBuild {
  id: string;
  channel: string;
  patchVersion: string;
  buildNumber: string;
  schemaVersion: number;
  qualityScore: number | null;
  toolVersion: string | null;
  entityCounts: Record<string, number> & { seeded?: Record<string, number> };
  isCurrent: boolean;
  extractedAt: string | null;
}

export interface CodexShip {
  classNameSlug: string; // class_name (permalink key)
  guid: string | null;
  manufacturerCode: string | null;
  role: string | null;
  crewSize: number | null;
  isVariant: boolean;
  nameLocalized: string | null;
  payload: ShipPayload;
}

export interface CodexWeapon {
  classNameSlug: string;
  guid: string | null;
  weaponClass: WeaponClass | null;
  subType: string | null;
  size: number | null;
  grade: string | null;
  manufacturerCode: string | null;
  isVariant: boolean;
  nameLocalized: string | null;
  payload: WeaponPayload;
}

export interface CodexComponent {
  classNameSlug: string;
  guid: string | null;
  kind: ComponentKind | null;
  attachType: string | null;
  subType: string | null;
  size: number | null;
  grade: string | null;
  manufacturerCode: string | null;
  isVariant: boolean;
  nameLocalized: string | null;
  payload: ComponentPayload;
}

export interface CodexItem {
  classNameSlug: string;
  guid: string | null;
  attachType: string | null;
  subType: string | null;
  size: number | null;
  grade: string | null;
  manufacturerCode: string | null;
  isVariant: boolean;
  nameLocalized: string | null;
  payload: ItemPayload;
}

export interface CodexAmmunition {
  classNameSlug: string;
  guid: string | null;
  speed: number | null;
  lifetime: number | null;
  size: number | null;
  payload: AmmunitionPayload;
}

export interface CodexManufacturer {
  classNameSlug: string;
  guid: string | null;
  code: string | null;
  nameLocalized: string | null;
  payload: ManufacturerPayload;
}

export interface CodexItemPort {
  parentClassName: string;
  parentKind: string;
  portName: string | null;
  minSize: number | null;
  maxSize: number | null;
  types: string[];
  flags: string[];
  portIndex: number;
  /** Hull mesh helper node this port attaches to; null = unresolved. */
  helperName: string | null;
  /** [x,y,z] metres in hull model space; null = position unknown. */
  position: number[] | null;
  /** [x,y,z,w] mount facing; null = unknown. */
  rotation: number[] | null;
}

export interface CodexEntityString {
  entityClassName: string;
  entityKind: string;
  lang: Lang;
  field: string;
  value: string | null;
  locKey: string | null;
}

// A detail view = an entity row + its ports + its localized strings.
export interface CodexEntityDetail<TPayload> {
  classNameSlug: string;
  payload: TPayload;
  ports: CodexItemPort[];
  strings: CodexEntityString[];
}

// ── Blueprint types ───────────────────────────────────────────────────────────
// Added by Wave-2 frontend (blueprints). Wave-1 DB migration applies
// codex_blueprints + codex_blueprint_ingredients tables; database.types.ts
// regeneration is a Wave-1 follow-up (types not yet generated from cloud).

export type BlueprintCategory =
  | 'ship_components'
  | 'fps_weapons'
  | 'ship_weapons'
  | 'consumables'
  | 'armor'
  | 'clothing'
  | 'food'
  | 'medicine'
  | 'other';

/**
 * Ingredient role within a blueprint recipe, as first planned. 'primary' is
 * still what the service writes for a row without a role; the live data
 * carries CIG's slot names instead (`FRAME`, `SUBSTRATE`, `BARREL:` …) —
 * label them with `ingredientRoleLabel` (codex-format.ts).
 */
export type IngredientRole = 'primary' | 'secondary' | 'catalyst';

/** Quality summary entry (STATIC — interactive sliders are deferred to v2). */
export interface QualityStatSummary {
  stat: string;           // e.g. "durability", "fireRate"
  primary: boolean;       // true = headline stat, false = secondary
  baseValue: number | null;
  unit?: string;
}

/**
 * Full blueprint payload as stored in codex_blueprints.payload.
 * Matches the extractor contract in docs/concepts/codex-blueprints-research.md §6.
 */
export interface BlueprintPayload {
  className: string;
  guid: string | null;
  name: LocalizedText;
  description: LocalizedText;
  category: BlueprintCategory | string;
  tier: number | null;            // crafting tier (1–5)
  craftTimeSec: number | null;    // seconds to craft at base quality
  dismantleTimeSec: number | null;
  outputClassName: string | null; // primary output entity className
  outputQuantity: number | null;
  qualityStats: QualityStatSummary[];
  /** The contracts that award it (sc_extract/blueprint_sources.py); null or absent = none known. */
  missionSource?: BlueprintMissionSource | null;
  source: ExtractSource;
}

/** A blueprint's missions: the first ones, best first, and how many exist in all. */
export interface BlueprintMissionSource {
  total: number;
  missions: BlueprintMissionRef[];
}

/** One mission that awards a blueprint; `className` is its codex_missions row. */
export interface BlueprintMissionRef {
  className: string;
  title: { en: string; de: string };
  giver: { en: string; de: string } | null;
  location: { en: string; de: string } | null;
}

/** One ingredient row from codex_blueprint_ingredients. */
export interface BlueprintIngredientPayload {
  blueprintClassName: string;
  ingredientIndex: number;
  ingredientClassName: string | null; // null = unresolved / engine-internal
  quantity: number;
  minQuality: number | null;          // CIG quality 0–1000; 0 and 1 take any material
  role: IngredientRole | string;      // CIG slot name (FRAME, SUBSTRATE, …)
  // Resolved display fields (denormalized from codex_items/codex_components at ingest)
  nameLocalized: string | null;
  entityKind: string | null;          // 'item' | 'component' | 'weapon' | null
}

/** Output row (mirrors the ingredient shape for the outputs side). */
export interface BlueprintOutputPayload {
  blueprintClassName: string;
  outputClassName: string | null;
  quantity: number;
  nameLocalized: string | null;
  entityKind: string | null;
}

/** Ergonomic camelCase model for a blueprint row. */
export interface CodexBlueprint {
  classNameSlug: string;
  nameLocalized: string | null;
  category: string | null;
  tier: number | null;
  craftTimeSec: number | null;
  dismantleTimeSec: number | null;
  payload: BlueprintPayload;
}

/** Ergonomic model for one blueprint ingredient row. */
export interface CodexBlueprintIngredient {
  blueprintClassName: string;
  ingredientIndex: number;
  ingredientClassName: string | null;
  quantity: number;
  /** What `quantity` counts: pieces of an item (`count`), or SCU of a resource (also when absent). */
  unit?: 'scu' | 'count';
  /** Minimum material quality on CIG's 0–1000 scale; 0 and 1 take any material. */
  minQuality: number | null;
  /** CIG slot name (`FRAME`, `SUBSTRATE`, `BARREL:` …); 'primary' when the row names none. */
  role: string;
  nameLocalized: string | null;
  entityKind: string | null;
}

// ── Keybindings ─────────────────────────────────────────────────────────────
// Default action bindings extracted from Data/Libs/Config/defaultProfile.xml.
// Labels are raw @-keys resolved via codex_locale_strings (CodexService
// .resolveLocaleKeys) — all languages, no denormalized copies.

export interface CodexKeybindBinding {
  keyboard: string | null;
  mouse: string | null;
  gamepad: string | null;
  joystick: string | null;
}

/** The four input devices a keybinding can target. */
export type KeybindDevice = keyof CodexKeybindBinding;

/** Ergonomic model for one keybinding action row. */
export interface CodexKeybind {
  actionmap: string;
  actionName: string;
  labelKey: string | null;
  descriptionKey: string | null;
  categoryLabelKey: string | null;
  activationMode: string | null;
  bindings: CodexKeybindBinding;
  sort: number;
}

// The table names exposed for SELECT (RLS: any authenticated user can read).
export const CODEX_ENTITY_TABLES = {
  ship: 'codex_ships',
  weapon: 'codex_weapons',
  component: 'codex_components',
  item: 'codex_items',
  ammunition: 'codex_ammunition',
  manufacturer: 'codex_manufacturers',
  blueprint: 'codex_blueprints',
} as const;
export type CodexEntityTable =
  (typeof CODEX_ENTITY_TABLES)[keyof typeof CODEX_ENTITY_TABLES];
