// Per-hardpoint stats of the item a ship actually has equipped.
// -----------------------------------------------------------------------------
// The codex hardpoint layout used to show only the port label plus the
// installed item's name/size — which reads as "Hardpoint Controller Weapon /
// Weapons / S1" and tells a pilot nothing. This module turns a resolved
// loadout entry into the handful of numbers that matter FOR ITS TYPE:
// a gun gets damage / projectile speed / range, a shield gets HP / regen,
// a quantum drive gets jump range / spool-up, a thruster gets thrust.
//
// HARD RULE — never invent a number. Everything here is read out of the
// extractor payload as-is (or derived by one documented formula, `range =
// projectileSpeed × lifetime`). A stat our extract does not carry is simply
// not emitted, so the UI omits the row instead of printing a zero.
//
// What the 4.9.0 extract actually carries (re-audited against the live catalog
// on 2026-07-26, build b77f1586 / patch 4.9.0):
//   * ammunition rows: projectile speed, lifetime, per-channel impact damage,
//     and `raw.projectileParams.penetrationParams.basePenetrationDistance`
//   * shields: MaxShieldHealth, MaxShieldRegen, regen delays, decay ratio
//   * quantum drives: jumpRange, driveSpeed, spoolUpTime, cooldownTime, …
//   * thrusters: thrustCapacity, fuel burn rate
//   * fuel tanks: capacity (SCU, in the ResourceContainer struct)
//   * every entity: manufacturer code, size, grade and a type discriminator
//     (weapon.subType / component.kind / item.attachType) — the "KLA · Gun"
//     identity line
// What it does NOT carry (verified zero / null on ALL 1 303 weapon rows —
// needs the P4K extractor, not the web app):
//   * weapon fireRate → therefore no DPS and no sustained-fire numbers
//   * weapon ammoContainerRecord → therefore no magazine / max-ammo count
//   * weapon heatPerShot on ship guns → no overheat numbers
//   * cargo-grid SCU
// Cooler cooling rate and power-plant power output used to be on that list.
// They are NOT missing from the game files — they sit in the resource-network
// group the extractor only started projecting at schema 3 (see the energy
// section below). They stay blank on any build extracted before that.

import { formatNumber, humanizeClassName } from './codex-format';
import { findStat, toFiniteNumber } from '../hangar/loadout-stats';
import {
  RESOURCE_STATS_GROUP,
  STANDARD_UNITS_PER_SEGMENT,
  hasTractorBeamParams,
  isTractorBeamWeapon,
  resolveResourceState,
  resourceKey,
  tractorBeamKey,
} from './codex.types';
import { isMissileRow, readCombatMetrics } from './codex-missile';
import { sustainedDps, weaponParamsOf } from './codex-sustained-dps';
import { isPowerOffline } from './codex.types';

/** How the UI renders a raw stat value (source units documented per case). */
export type EquippedStatFormat =
  | 'int' // 194,400
  | 'dec' // 43.65 (≤2 decimals, trailing zeros trimmed)
  | 'perSec' // 14,256 /s — value already per-second
  | 'seconds' // 5.55 s
  | 'metres' // 1,924 m
  | 'metresDec' // 0.09 m — sub-metre distances (armour penetration)
  | 'mps' // 1,480 m/s
  | 'gm' // source metres → 340 Gm
  | 'kms' // source m/s → 196,000 km/s
  | 'scu' // 1.6 SCU
  | 'kn' // source newtons → 1,587 kN
  | 'size' // 2 → S2 (a hardpoint/ordnance size, not a quantity)
  | 'percent' // source 0–1 ratio → 25 %
  | 'degrees'; // 60 → 60°

/** One curated headline stat of an equipped item. */
export interface EquippedStat {
  /** i18n key under `codex.equipped.*`. */
  labelKey: string;
  /** Raw value in the source unit documented by `format`. */
  value: number;
  format: EquippedStatFormat;
  /** True when the value was computed rather than read verbatim (UI marks it). */
  derived?: boolean;
  /** The item has no power right now: the row stays, the value reads "—". */
  offline?: boolean;
  /**
   * i18n key of a one-line reading aid the UI attaches to the row (hover
   * title on the card, spelled out on the stat sheet). Set only where the
   * bare number invites a wrong reading — a tractor beam's pull is a FORCE,
   * not the mass it can lift.
   */
  hintKey?: string;
}

/**
 * Stat formats whose value does NOT add up across identical units — a reach,
 * a speed, a duration, an angle, a ratio, a size class. Two SureGrips do not
 * reach 300 m (feedback #233), where three Panthers do deal 3× the alpha.
 */
const PER_UNIT_FORMATS: ReadonlySet<EquippedStatFormat> = new Set<EquippedStatFormat>([
  'seconds',
  'metres',
  'metresDec',
  'mps',
  'gm',
  'kms',
  'size',
  'percent',
  'degrees',
]);

/**
 * Counted stats that are still a property of ONE unit, not an amount the run
 * pools: three Panthers each fire 600 rpm (they do not fire "3× 600"), a flare
 * keeps its own signature, a tractor beam pulls its own target.
 */
const PER_UNIT_LABELS: ReadonlySet<string> = new Set([
  'codex.equipped.fireRate',
  'codex.equipped.cmInfrared',
  'codex.equipped.cmElectromagnetic',
  'codex.equipped.cmCrossSection',
  'codex.equipped.tractorForce',
  'codex.equipped.radarSensitivity',
  'codex.equipped.jumpAlignment',
  'codex.equipped.jumpAlignmentDecay',
  'codex.equipped.jumpTuning',
  'codex.equipped.jumpTuningDecay',
  'codex.equipped.jumpFuelFactor',
]);

/**
 * Whether a stat is an AMOUNT that adds up across a stacked run (damage, HP,
 * output, draw) — only those carry the "3×" reminder on a collapsed row and
 * are summed into its "Gesamt" figure. Everything else (range, speed, fire
 * rate, timings) is the same for every unit and reads once, unprefixed
 * (feedback #351: "Reichweite braucht da nicht 3× 1924 m").
 */
export function statAddsUp(stat: Pick<EquippedStat, 'labelKey' | 'format'>): boolean {
  return !PER_UNIT_FORMATS.has(stat.format) && !PER_UNIT_LABELS.has(stat.labelKey);
}

/**
 * Identity of a stat run for stacking: two units only fold into one row when
 * every curated value matches — "2× 1000 m + 1× 1200 m" are two different
 * items and must keep their own rows (feedback #351).
 */
export function statsFingerprint(stats: readonly EquippedStat[] | null | undefined): string {
  return (stats ?? []).map((s) => `${s.labelKey}=${s.value}`).join(';');
}

/**
 * CryEngine writes FLT_MAX (~3.4e38) for "unset/unlimited" — most visibly on
 * quantum-drive jumpRange. Anything at or above this is a sentinel, not data.
 * Mirrors the hangar's threshold so both surfaces agree.
 */
const FLT_MAX_SENTINEL = 1e30;

/** Keep only strictly positive, finite, non-sentinel values. */
function usable(v: number | null): number | null {
  if (v === null || !Number.isFinite(v)) return null;
  if (v <= 0) return null; // 0 means "extractor left it unset" everywhere we checked
  return v >= FLT_MAX_SENTINEL ? null : v;
}

function push(
  out: EquippedStat[],
  labelKey: string,
  raw: number | null,
  format: EquippedStatFormat,
  derived = false,
): void {
  const v = usable(raw);
  if (v === null) return;
  out.push(derived ? { labelKey, value: v, format, derived } : { labelKey, value: v, format });
}

// ── ammunition join ──────────────────────────────────────────────────────────
// Since extractor schema 6 (feedback #237) every weapon that fires a round
// carries the link to it: `weaponParams.ammoClassName` is the `AmmoParams`
// class the ammunition table is keyed by, read off the weapon entity's own
// `SAmmoContainerComponentParams.ammoParamsRecord` (FPS weapons: off the
// magazine entity behind `ammoContainerRecord`). That is what ties a
// countermeasure launcher to its decoy / noise round (188 of 188 in 4.10) and
// the ~50 ship guns whose round is not named after them (bespoke turrets,
// PDCs, rocket pods, Idris / LowPoly variants).
//
// A build extracted below schema 6 carries no such field, so CIG's own naming
// convention `<weaponClass>_AMMO` stays as the fallback. Either way it is an
// EXACT name match, never a prefix or fuzzy search — a wrong projectile would
// silently print wrong damage. Spot-checked against erkul.games:
// KLWE_LaserRepeater_S3 → 43.65 dmg / 1480 m/s / 1924 m, all three exact.
// Mounts (turrets, racks) have no round of their own and correctly resolve to
// nothing on both paths.

/** The `AmmoParams` class the extractor linked this weapon to (schema 6+), or null. */
export function explicitAmmoClassName(payload: unknown): string | null {
  const v = (payload as { weaponParams?: { ammoClassName?: unknown } } | null | undefined)
    ?.weaponParams?.ammoClassName;
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/**
 * The ammunition class name a weapon's projectile stats live under: the
 * extractor's explicit link when the payload carries one, else the
 * `<weaponClass>_AMMO` convention.
 */
export function ammoClassNameFor(
  weaponClassName: string | null | undefined,
  payload?: unknown,
): string | null {
  const explicit = explicitAmmoClassName(payload);
  if (explicit) return explicit;
  const cn = weaponClassName?.trim();
  return cn ? `${cn}_AMMO` : null;
}

/**
 * Every ammo class name worth batch-fetching for a set of weapon classes.
 * `payloadOf` hands over the already-loaded entity payload of a class so its
 * explicit link wins over the convention — without it only the convention
 * names are fetched, exactly the pre-schema-6 behaviour.
 */
export function ammoClassNamesFor(
  weaponClassNames: (string | null | undefined)[],
  payloadOf?: (className: string) => unknown,
): string[] {
  const out = new Set<string>();
  for (const cn of weaponClassNames) {
    const ammo = ammoClassNameFor(cn, cn && payloadOf ? payloadOf(cn) : undefined);
    if (ammo) out.add(ammo);
  }
  return [...out];
}

/** Per-channel damage set, as stored on ammo payloads and some weaponParams. */
type DamageSetLike = Record<string, number | null | undefined> | null | undefined;

const DAMAGE_CHANNELS = [
  'physical',
  'energy',
  'distortion',
  'thermal',
  'biochemical',
  'stun',
] as const;

/**
 * Read the per-channel impact damage from either the promoted `impactDamage`
 * set or the raw `projectileParams.damage.Damage<Channel>` fallback the
 * extractor leaves intact. Returns only channels that actually do damage.
 */
export function impactDamageChannels(payload: unknown): { channel: string; value: number }[] {
  const p = payload as
    | {
        impactDamage?: DamageSetLike;
        weaponParams?: { impactDamage?: DamageSetLike };
        raw?: { projectileParams?: { damage?: Record<string, unknown> } };
      }
    | undefined;
  const direct = p?.impactDamage ?? p?.weaponParams?.impactDamage ?? null;
  const nested = p?.raw?.projectileParams?.damage ?? null;
  const out: { channel: string; value: number }[] = [];
  for (const channel of DAMAGE_CHANNELS) {
    const cap = channel.charAt(0).toUpperCase() + channel.slice(1);
    const v = usable(
      toFiniteNumber(direct?.[channel] ?? nested?.['Damage' + cap] ?? null),
    );
    if (v !== null) out.push({ channel, value: v });
  }
  return out;
}

/** Total alpha damage across all channels — the "Alpha Damage" the admin asked for. */
export function alphaDamage(payload: unknown): number | null {
  const channels = impactDamageChannels(payload);
  if (channels.length === 0) return null;
  return channels.reduce((sum, c) => sum + c.value, 0);
}

/**
 * Damage per trigger pull: the round's damage times the pellets one shot fires.
 * A shotgun's ammo record holds ONE pellet (BR-2: 11 physical), the weapon fires
 * eight of them — reading the ammo alone understates it eightfold.
 */
export function shotDamage(weaponParams: unknown, ammoPayload: unknown): number | null {
  const alpha = alphaDamage(ammoPayload);
  if (alpha === null) return null;
  return alpha * pelletsPerShot(weaponParams);
}

/**
 * Pellets one trigger pull fires: `projectilesPerShot`, else the older `pelletCount`, else 1.
 * The one reading for the weapon page and every ship-side figure, so the two never disagree.
 */
export function pelletsPerShot(weaponParams: unknown): number {
  const wp = weaponParams as { projectilesPerShot?: unknown; pelletCount?: unknown } | null | undefined;
  const num = (v: unknown): number | null => {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;
  };
  return num(wp?.projectilesPerShot) ?? num(wp?.pelletCount) ?? 1;
}

/**
 * The same damage per trigger pull for a gun mounted on a ship: the round it
 * fires first, the gun's own payload as the fallback, both times the gun's
 * pellets per shot. The ship page's KPI band, rank card, loadout analysis and
 * Holotisch weapon column all read this, so a scattergun counts every pellet
 * there just as on the weapon page.
 */
export function mountShotDamage(payload: unknown, ammoPayload: unknown): number | null {
  const weaponParams = (payload as { weaponParams?: unknown } | null | undefined)?.weaponParams;
  return shotDamage(weaponParams, ammoPayload) ?? shotDamage(weaponParams, payload);
}

/**
 * The damage channels a weapon actually deals, strongest first. Drives the
 * damage-type tag on the hardpoint row (`ENERGY`, `PHYSICAL`, `DISTORTION` …) —
 * the one identity fact that tells a pilot at a glance whether a gun eats
 * shields or hull. Reads the projectile first, falling back to weapons that
 * carry their own impactDamage. Almost always exactly one channel.
 */
export function damageChannelsOf(payload: unknown, ammoPayload: unknown): string[] {
  const rows = impactDamageChannels(ammoPayload);
  const used = rows.length > 0 ? rows : impactDamageChannels(payload);
  return [...used].sort((a, b) => b.value - a.value).map((r) => r.channel);
}

/**
 * How far a round bites into armour, in metres. Lives only in the untouched
 * `raw` projectile params — the extractor does not promote it, but it IS there
 * on every gun that has ammo (spot-check: KLWE_LaserRepeater_S3 → 0.085 m,
 * matching the "pen 0.09" third-party tools publish).
 */
export function penetrationDistance(ammoPayload: unknown): number | null {
  const p = ammoPayload as
    | { raw?: { projectileParams?: { penetrationParams?: Record<string, unknown> } } }
    | undefined;
  const raw = p?.raw?.projectileParams?.penetrationParams?.['basePenetrationDistance'];
  return usable(toFiniteNumber(raw ?? null));
}

/**
 * Effective projectile range in metres. Derived — a bullet simply stops
 * existing when its lifetime expires, so `speed × lifetime` is the distance it
 * can cover. This is the same figure third-party tools publish as "range".
 */
export function projectileRange(
  speed: number | null | undefined,
  lifetime: number | null | undefined,
): number | null {
  const s = usable(toFiniteNumber(speed));
  const l = usable(toFiniteNumber(lifetime));
  return s === null || l === null ? null : s * l;
}

/**
 * DPS = total alpha damage × shots per second. Only computable once the
 * extractor resolves a real fireRate (rounds/min); it is 0 on every weapon in
 * the 4.9.0 catalog, so this returns null today and starts working by itself
 * the moment the extract carries the value.
 */
export function damagePerSecond(
  alpha: number | null,
  fireRateRpm: number | null | undefined,
): number | null {
  const a = usable(alpha);
  const rpm = usable(toFiniteNumber(fireRateRpm));
  return a === null || rpm === null ? null : (a * rpm) / 60;
}

// ── ordnance racks ───────────────────────────────────────────────────────────

/** One missile port of a rack, as the extract stores it. */
interface RackPort {
  types?: (string | null)[] | null;
  minSize?: number | null;
  maxSize?: number | null;
}

/** What a missile rack can carry, read from the rack's OWN `itemPorts`. */
export interface MissileRackLoad {
  /** How many missiles fit on the rack (number of Missile sub-ports). */
  count: number;
  /** The size those missiles have, or null when the ports disagree/are open. */
  size: number | null;
}

/**
 * How much ordnance a rack holds (admin request 1add86a4: "bei Raketen … da
 * müssten schon welche drin sein"). The rack's own size ("S4") says what the
 * HULL gives it, not what it carries — `MRCK_S04_CNOU_Quad_S02_*` is a size-4
 * rack for four size-2 missiles, and only its four `Missile` sub-ports say so.
 *
 * Which missiles are LOADED is a different question and the extract does not
 * answer it: the sub-ports resolve to no occupant, exactly like the stock guns.
 * So this reports capacity, never a missile name.
 */
export function missileRackLoad(payload: unknown): MissileRackLoad | null {
  const ports = (payload as { itemPorts?: RackPort[] } | null | undefined)?.itemPorts;
  if (!Array.isArray(ports)) return null;
  const missilePorts = ports.filter((p) =>
    (p?.types ?? []).some((t) => (t ?? '').trim().toLowerCase() === 'missile'),
  );
  if (missilePorts.length === 0) return null;
  const sizes = new Set(
    missilePorts.map((p) => (p.minSize != null && p.minSize === p.maxSize ? p.minSize : null)),
  );
  const size = sizes.size === 1 ? [...sizes][0] : null;
  return { count: missilePorts.length, size };
}

// ── countermeasure rounds ────────────────────────────────────────────────────

/**
 * The signature numbers a decoy / noise round puts into the sky, straight out
 * of `raw.projectileParams.typeParams` on the countermeasure's AMMO record
 * (`CounterMeasureFlareParams` / `CounterMeasureChaffParams` in 4.9.0):
 * infrared, electromagnetic and cross-section pull, plus the chaff cloud's
 * radius and standing time.
 *
 * These are exactly the numbers the admin asked for ("1 Decoy hat einen
 * Hitzewert von X, damit der User sich ausrechnen kann, wie viele er braucht").
 * They live on the ROUND; the launcher reaches it through the explicit
 * `weaponParams.ammoClassName` link the extractor carries since schema 6
 * (feedback #237 — `ammoContainerRecord` is null on every launcher, the real
 * link is the launcher's own `SAmmoContainerComponentParams.ammoParamsRecord`,
 * 188 of 188 resolve). The launcher itself contributes the other half of the
 * sum — how many rounds it carries (`weaponParams.ammoCapacity`, 48 flares /
 * 5 chaff on a Nomad). A build extracted below schema 6 has neither, so the
 * row stays empty rather than borrowing a sibling round: nothing here is
 * ever guessed.
 */
export function countermeasureStats(ammoPayload: unknown, launcherPayload?: unknown): EquippedStat[] {
  const raw = (ammoPayload as { raw?: Record<string, unknown> } | null | undefined)?.raw;
  const params = (raw?.['projectileParams'] as { typeParams?: Record<string, unknown> } | undefined)
    ?.typeParams;
  const out: EquippedStat[] = [];
  const capacity = (launcherPayload as { weaponParams?: { ammoCapacity?: unknown } } | null | undefined)
    ?.weaponParams?.ammoCapacity;
  push(out, 'codex.equipped.cmCapacity', toFiniteNumber(capacity ?? null), 'int');
  if (params) {
    const at = (key: string): number | null => toFiniteNumber(params[key] ?? null);
    push(out, 'codex.equipped.cmInfrared', at('StartInfrared'), 'int');
    push(out, 'codex.equipped.cmElectromagnetic', at('StartElectromagnetic'), 'int');
    push(out, 'codex.equipped.cmCrossSection', at('StartCrossSection'), 'int');
    const radius = (params['radiusRange'] as { maximum?: number } | undefined)?.maximum ?? null;
    push(out, 'codex.equipped.cmRadius', toFiniteNumber(radius), 'metres');
    push(out, 'codex.equipped.cmCloudLifetime', at('volumeLifetime'), 'seconds');
  }
  push(out, 'codex.equipped.cmLifetime', toFiniteNumber(raw?.['lifetime'] ?? null), 'seconds');
  return out;
}

// ── per-type stat pickers ────────────────────────────────────────────────────

const SHIELD_STRUCT = 'shield';
const QUANTUM_STRUCT = 'quantum';
const THRUSTER_STRUCT = 'thruster';
const RADAR_STRUCT = 'radar';
const JUMP_DRIVE_STRUCT = 'SCItemJumpDriveParams';

type StatsMap = Record<string, Record<string, unknown>> | undefined;

function statsOf(payload: unknown): StatsMap {
  const s = (payload as { stats?: unknown } | undefined)?.stats;
  return s && typeof s === 'object' ? (s as Record<string, Record<string, unknown>>) : undefined;
}

/** Item durability — the one stat that is meaningful for every component. */
function pushHealth(out: EquippedStat[], stats: StatsMap): void {
  push(out, 'codex.equipped.health', findStat(stats, null, ['Health']), 'int');
}

// ── energy / resource network (extractor schema 3) ───────────────────────────
// Feedback 590230e3: "alles könnte Energie brauchen — Waffen, Schilde,
// Antriebe". Every powered module carries its own draw in the flat
// `ItemResourceComponentParams` group (see codex.types.ts), but until now only
// the ship's aggregate energy dock and the swap picker read it — the per-module
// sheet, which is where a pilot looks at ONE thing, said nothing about energy.
//
// The same hard rule as everywhere in this module applies: a build below
// extractor schema 3 carries the group WITHOUT its state-prefixed keys, so
// every read below is `null` and not a single row is emitted. Nothing here
// invents a number, and no row appears until the catalog is re-extracted.

/** One state-prefixed field of the resource group, or null. */
function resourceStat(stats: StatsMap, field: string, state: string | null): number | null {
  return state === null ? null : findStat(stats, RESOURCE_STATS_GROUP, [resourceKey(field, state)]);
}

/**
 * What the module takes off the reactor, in whole power segments — the one
 * energy figure compact enough for a hardpoint card. Guns draw fractional
 * `SStandardResourceUnit` power instead of segments; those are converted
 * (4/3 units = 1 segment, hence `derived`) so a repeater and a cooler compare
 * on one scale. Exactly the derivation the swap picker's Power column uses.
 */
function pushPowerDraw(out: EquippedStat[], stats: StatsMap, state: string | null): void {
  const segments = resourceStat(stats, 'power.consumeSegments', state);
  const units = resourceStat(stats, 'power.consumeUnits', state);
  if (segments === null && units === null) return;
  const total = (segments ?? 0) + (units ?? 0) / STANDARD_UNITS_PER_SEGMENT;
  push(
    out,
    'codex.equipped.powerDraw',
    Math.round(total * 100) / 100,
    'dec',
    units !== null && units > 0,
  );
}

/**
 * The rest of the module's network footprint. Deliberately appended AFTER
 * durability: these belong on the full stat sheet (the inspect modal, which
 * asks for every row) rather than on a six-row hardpoint card.
 */
function pushResourceDetail(out: EquippedStat[], stats: StatsMap, state: string | null): void {
  // minimumConsumptionFraction is a 0..1 ratio — the share of its draw the
  // module keeps even when the pilot cuts its channel to the floor.
  push(out, 'codex.equipped.minPower', resourceStat(stats, 'power.minFraction', state), 'percent');
  push(out, 'codex.equipped.coolantDraw', resourceStat(stats, 'coolant.consume', state), 'perSec');
  push(out, 'codex.equipped.emSignature', resourceStat(stats, 'em.nominal', state), 'int');
  push(out, 'codex.equipped.irSignature', resourceStat(stats, 'ir.nominal', state), 'int');
}

// ── tractor beams (extractor schema 5, feedback #233) ────────────────────────
// "Info in Traktor Beam. Welche Reichweite und welche Masse kann das tragen."
// The beam's numbers live on its own fire action and reach the payload as
// flat `weaponParams.tractorBeam.*` scalars (see codex.types.ts for the key
// contract). Reach is two distances — where the beam still grips at all and
// up to where it pulls at full force. "Mass" has no source: the game files
// cap a beam by FORCE (and volume), never by mass, so the pull is shown in
// kN with a hint saying exactly that, and nothing is derived from it.

/** One `tractorBeam.*` number of the payload, or null. */
function tractorParam(payload: unknown, field: string): number | null {
  const params = (payload as { weaponParams?: Record<string, unknown> } | null | undefined)
    ?.weaponParams;
  return toFiniteNumber(params?.[tractorBeamKey(field)] ?? null);
}

/**
 * The tractor beam's own rows, card order: reach first (the question asked),
 * then the pull, then the handling numbers the stat sheet still wants.
 */
export function tractorBeamStats(payload: unknown): EquippedStat[] {
  const out: EquippedStat[] = [];
  push(out, 'codex.equipped.tractorRange', tractorParam(payload, 'maxDistance'), 'metres');
  push(
    out,
    'codex.equipped.tractorFullStrengthRange',
    tractorParam(payload, 'fullStrengthDistance'),
    'metres',
  );
  const force = usable(tractorParam(payload, 'maxForce'));
  if (force !== null) {
    out.push({
      labelKey: 'codex.equipped.tractorForce',
      value: force,
      format: 'kn',
      hintKey: 'codex.equipped.tractorForceHint',
    });
  }
  push(out, 'codex.equipped.tractorAngle', tractorParam(payload, 'maxAngle'), 'degrees');
  push(out, 'codex.equipped.tractorTetherBreak', tractorParam(payload, 'tetherBreakTime'), 'seconds');
  push(out, 'codex.equipped.tractorSpeed', tractorParam(payload, 'maxSpeed'), 'mps');
  return out;
}

/**
 * The i18n key of the note a hardpoint row shows UNDER its stats when the
 * occupant is a tractor beam whose reach and pull this extract does not carry
 * (every build below schema 5), or a jump drive without its own parameters
 * (#543). Null for everything else — a beam with its numbers, a gun, a mount. Distinct from {@link weaponStatsUnavailable}: the
 * beam still has its power rows, so the row is not bare, just incomplete.
 */
export function equippedStatsNoteKey(item: EquippedItem): string | null {
  if (isJumpDrive(item.payload)) {
    return statsOf(item.payload)?.[JUMP_DRIVE_STRUCT] ? null : 'codex.equipped.jumpDriveNoStats';
  }
  if (!isTractorBeamWeapon(item.payload)) return null;
  return hasTractorBeamParams(item.payload) ? null : 'codex.equipped.tractorNoStats';
}

function weaponStats(payload: unknown, ammoPayload: unknown): EquippedStat[] {
  const out: EquippedStat[] = [];
  const subType = (payload as { subType?: string | null } | null | undefined)?.subType ?? '';

  // A countermeasure launcher has no damage of its own — everything a pilot can
  // act on sits on the round it throws, plus how many of them it carries.
  if (subType === 'CountermeasureLauncher') return countermeasureStats(ammoPayload, payload);

  // A tractor beam shoots nothing: no alpha, no fire rate, no projectile. Its
  // reach and pull lead, then it pays for power like any other module.
  if (isTractorBeamWeapon(payload)) {
    // The card holds MAX_STATS_PER_SLOT rows: reach, full-strength reach,
    // pull, cone and tether time, then the power draw the row already showed
    // before — the move speed is a stat-sheet extra behind it.
    const beam = tractorBeamStats(payload);
    const isSpeed = (r: EquippedStat): boolean => r.labelKey === 'codex.equipped.tractorSpeed';
    out.push(...beam.filter((r) => !isSpeed(r)));
    const stats = statsOf(payload);
    const state = resolveResourceState(payload);
    pushPowerDraw(out, stats, state);
    out.push(...beam.filter(isSpeed));
    pushResourceDetail(out, stats, state);
    return out;
  }

  // A rack leads with what it CARRIES; its own size is already the row badge.
  const rack = missileRackLoad(payload);
  if (rack) {
    push(out, 'codex.equipped.missileCount', rack.count, 'int');
    push(out, 'codex.equipped.missileSize', rack.size, 'size');
  }

  // A salvage head is a beam too. The round the DataCore links to it
  // (`klwe_rifle_energy_01_ammo_laser`, a rifle's laser bolt) is an engine
  // placeholder, not something the head shoots — and since schema 6 that link
  // is delivered, so it is dropped here or a Vulture would print a rifle's
  // alpha under its salvage head.
  const attachType = (payload as { attachType?: string | null } | null | undefined)?.attachType ?? '';
  if (attachType === 'SalvageHead') ammoPayload = undefined;

  // Damage lives on the projectile for guns, and directly on weaponParams for
  // the handful of turrets/mounts that carry their own impactDamage. Per
  // trigger pull: a scattergun counts every pellet, as on its own page.
  const alpha = mountShotDamage(payload, ammoPayload);
  push(out, 'codex.equipped.alphaDamage', alpha, 'dec');

  const fireRate = toFiniteNumber(
    (payload as { weaponParams?: Record<string, unknown> } | undefined)?.weaponParams?.[
      'fireRate'
    ] ?? null,
  );
  push(out, 'codex.equipped.fireRate', fireRate, 'int');
  const burst = damagePerSecond(alpha, fireRate);
  push(out, 'codex.equipped.dps', burst, 'dec', true);
  // The fire cycle behind the sustained figure (erkul: "6s fire · 5.7s
  // recharge"): how long the gun fires before its capacitor, magazine or heat
  // forces a pause, and how long that pause lasts. Follows the energy pips.
  const cycle = sustainedDps(burst, fireRate, weaponParamsOf(payload));
  push(out, 'codex.equipped.sustainedDps', cycle.value, 'dec', true);
  push(out, 'codex.equipped.fireTime', cycle.fireTime, 'seconds', true);
  push(out, 'codex.equipped.pauseTime', cycle.downtime, 'seconds', true);

  const ammo = ammoPayload as { speed?: number | null; lifetime?: number | null } | undefined;
  push(out, 'codex.equipped.projectileSpeed', toFiniteNumber(ammo?.speed ?? null), 'mps');
  push(out, 'codex.equipped.range', projectileRange(ammo?.speed, ammo?.lifetime), 'metres', true);
  push(out, 'codex.equipped.penetration', penetrationDistance(ammoPayload), 'metresDec');

  // A gun is a consumer like any other module — it just pays in standard units.
  const stats = statsOf(payload);
  const state = resolveResourceState(payload);
  pushPowerDraw(out, stats, state);
  pushResourceDetail(out, stats, state);
  return out;
}

function componentStats(kind: string, payload: unknown): EquippedStat[] {
  const out: EquippedStat[] = [];
  const stats = statsOf(payload);
  const state = resolveResourceState(payload);

  switch (kind) {
    case 'Shield':
      push(out, 'codex.equipped.shieldHp', findStat(stats, SHIELD_STRUCT, ['MaxShieldHealth']), 'int');
      push(
        out,
        'codex.equipped.shieldRegen',
        findStat(stats, SHIELD_STRUCT, ['MaxShieldRegen']),
        'perSec',
      );
      {
        // Empty to full at the current regen (erkul: "full charge").
        const hp = usable(findStat(stats, SHIELD_STRUCT, ['MaxShieldHealth']));
        const regen = usable(findStat(stats, SHIELD_STRUCT, ['MaxShieldRegen']));
        push(out, 'codex.equipped.fullCharge', hp !== null && regen !== null && regen > 0 ? hp / regen : null, 'seconds', true);
      }
      push(
        out,
        'codex.equipped.regenDelay',
        findStat(stats, SHIELD_STRUCT, ['DamagedRegenDelay']),
        'seconds',
      );
      push(
        out,
        'codex.equipped.downedDelay',
        findStat(stats, SHIELD_STRUCT, ['DownedRegenDelay']),
        'seconds',
      );
      break;
    case 'QuantumDrive':
      push(out, 'codex.equipped.jumpRange', findStat(stats, QUANTUM_STRUCT, ['jumpRange']), 'gm');
      push(
        out,
        'codex.equipped.driveSpeed',
        findStat(stats, QUANTUM_STRUCT, ['params.driveSpeed', 'driveSpeed']),
        'kms',
      );
      push(
        out,
        'codex.equipped.spoolTime',
        findStat(stats, QUANTUM_STRUCT, ['params.spoolUpTime', 'spoolUpTime']),
        'seconds',
      );
      push(
        out,
        'codex.equipped.cooldown',
        findStat(stats, QUANTUM_STRUCT, ['params.cooldownTime', 'cooldownTime']),
        'seconds',
      );
      break;
    case 'Thruster':
      // thrustCapacityNew supersedes thrustCapacity where both exist.
      push(
        out,
        'codex.equipped.thrust',
        findStat(stats, THRUSTER_STRUCT, ['thrustCapacityNew', 'thrustCapacity']),
        'kn',
      );
      break;
    case 'FuelTank':
    case 'QuantumFuelTank':
      push(
        out,
        'codex.equipped.fuelCapacity',
        findStat(stats, null, ['capacity.standardCargoUnits', 'capacity']),
        'scu',
      );
      break;
    case 'FuelIntake':
      push(out, 'codex.equipped.fuelRate', findStat(stats, 'fuelintake', ['fuelPushRate']), 'perSec');
      break;
    case 'PowerPlant':
      // The reactor's segment budget — the number the ship's whole energy dock
      // is funded from, and the reactor's real headline stat. Before schema 3
      // a power plant showed durability and nothing else.
      push(
        out,
        'codex.equipped.powerOutput',
        resourceStat(stats, 'power.generateSegments', state),
        'dec',
      );
      break;
    case 'Cooler':
      // Cooling output — likewise the cooler's headline, and likewise absent
      // from every pre-schema-3 build. The game shows it as a plain figure
      // ("34"), never as a rate, so it carries no "/s" here either (4263fed1:
      // *"Kühlleistung wird ingame nur als Einheit und nicht mit /s definiert"*).
      push(
        out,
        'codex.equipped.coolingRate',
        resourceStat(stats, 'coolant.generate', state),
        'dec',
      );
      // Set by the energy dock when this cooler runs below full pips.
      push(out, 'codex.equipped.coolingFull', resourceStat(stats, 'coolant.generateFull', state), 'dec');
      break;
    case 'Radar':
      // #842: LIVE 4.10 radars state no metre detection range. Detection is a
      // per-signature sensitivity (IR / EM / cross-section share one rating);
      // the one distance on the record is the aim-assist assignment range,
      // which is what the game's own stat sheets call the radar's range.
      push(out, 'codex.equipped.aimAssistRange', findStat(stats, RADAR_STRUCT, ['aimAssistRangeM']), 'metres');
      // Set by the energy dock when the radar runs below full pips.
      push(out, 'codex.equipped.aimAssistFull', findStat(stats, RADAR_STRUCT, ['aimAssistFullRangeM']), 'metres');
      push(out, 'codex.equipped.radarSensitivity', findStat(stats, RADAR_STRUCT, ['sensitivityIR']), 'percent');
      push(out, 'codex.equipped.pingCooldown', findStat(stats, RADAR_STRUCT, ['pingCooldownS']), 'seconds');
      break;
    default:
      // Life support, tractor beams and friends have no dedicated params
      // struct; the resource rows below are all they can honestly show.
      break;
  }

  // Placed after the type block and BEFORE durability on purpose: the card caps
  // at MAX_STATS_PER_SLOT, and on a shield or a quantum drive "what does this
  // cost me" outranks the distortion pool. The modal asks for every row.
  pushPowerDraw(out, stats, state);
  pushHealth(out, stats);
  push(
    out,
    'codex.equipped.distortion',
    findStat(stats, 'distortion', ['Maximum']),
    'int',
  );
  pushResourceDetail(out, stats, state);
  return out;
}

/**
 * A missile, torpedo or rocket on a rack (feedback #331): the warhead leads —
 * it is the row's headline figure — then reach, speed and lock time, read from
 * `stats.SCItemMissileParams` exactly as the missile's own page reads them. A
 * build uploaded before items revision 5 carries none of these, so the row
 * stays bare instead of printing zeros.
 */
function missileStats(payload: unknown): EquippedStat[] {
  const m = readCombatMetrics(payload);
  const out: EquippedStat[] = [];
  push(out, 'codex.missile.stat.damage', m.damage ?? null, 'int');
  push(out, 'codex.missile.stat.range', m.range ?? null, 'metres');
  push(out, 'codex.missile.stat.speed', m.speed ?? null, 'mps');
  push(out, 'codex.missile.stat.lockTime', m.lockTime ?? null, 'seconds');
  return out;
}

/** A jump drive is a catalog `item`, not a component — only its attach type names it. */
function isJumpDrive(payload: unknown): boolean {
  return (payload as { attachType?: unknown } | null | undefined)?.attachType === 'JumpDrive';
}

/**
 * The jump drive in a quantum drive's sub-port (#543). Its rates are printed
 * as the game files state them: they carry no unit there, so none is added.
 */
function jumpDriveStats(payload: unknown): EquippedStat[] {
  const out: EquippedStat[] = [];
  const stats = statsOf(payload);
  const param = (field: string): number | null => findStat(stats, JUMP_DRIVE_STRUCT, [field]);
  push(out, 'codex.equipped.jumpAlignment', param('alignmentRate'), 'dec');
  push(out, 'codex.equipped.jumpAlignmentDecay', param('alignmentDecayRate'), 'dec');
  push(out, 'codex.equipped.jumpTuning', param('tuningRate'), 'dec');
  push(out, 'codex.equipped.jumpTuningDecay', param('tuningDecayRate'), 'dec');
  push(out, 'codex.equipped.jumpFuelFactor', param('fuelUsageEfficiencyMultiplier'), 'dec');
  pushHealth(out, stats);
  push(out, 'codex.equipped.distortion', findStat(stats, 'distortion', ['Maximum']), 'int');
  return out;
}

/** How many stats a single hardpoint row shows before it hurts readability. */
export const MAX_STATS_PER_SLOT = 6;
/** A gun card shows its fire cycle too (alpha, rate, burst, sustained, fire/pause, speed, range, pen). */
export const MAX_GUN_STATS_PER_SLOT = 10;

/** Input for {@link equippedStats} — one resolved hardpoint occupant. */
export interface EquippedItem {
  /** codex kind of the installed entity ('weapon' | 'component' | 'item' | …). */
  kind: string | null;
  /** the installed entity's payload, or null when unresolved. */
  payload: unknown;
  /** the matching `<class>_AMMO` payload for guns, when one exists. */
  ammoPayload?: unknown;
}

/**
 * The curated headline stats for what is installed on a hardpoint, picked by
 * the occupant's type: a gun never shows a shield row, a shield never shows a
 * DPS row. Returns [] when the extract has nothing worth printing.
 *
 * `limit` caps how many rows come back — a hardpoint card only has room for a
 * handful, while a comparison table wants every column the type can fill, so
 * that surface passes `Infinity`.
 */
export function equippedStats(item: EquippedItem, limit?: number): EquippedStat[] {
  const { kind, payload, ammoPayload } = item;
  if (!payload || typeof payload !== 'object') return [];
  const entityKind = (payload as { entityKind?: string }).entityKind ?? kind ?? '';

  let rows: EquippedStat[];
  if (entityKind === 'weapon') {
    rows = weaponStats(payload, ammoPayload);
    if (isPowerOffline(payload)) rows = rows.map((r) => ({ ...r, offline: true }));
  } else if (entityKind === 'component') {
    rows = componentStats((payload as { kind?: string }).kind ?? '', payload);
  } else if (isMissileRow({ attach_type: (payload as { attachType?: unknown }).attachType })) {
    rows = missileStats(payload);
  } else if (isJumpDrive(payload)) {
    rows = jumpDriveStats(payload);
  } else {
    // Plain items (controllers, seats, racks…) carry no performance stats.
    rows = [];
  }
  const gun = entityKind === 'weapon' && rows.some((r) => r.labelKey === 'codex.equipped.alphaDamage');
  const cap = limit ?? (gun ? MAX_GUN_STATS_PER_SLOT : MAX_STATS_PER_SLOT);
  return Number.isFinite(cap) ? rows.slice(0, cap) : rows;
}

// Type discriminators the extract fills in with a placeholder rather than
// leaving empty — showing them would put "Undefined" on the row.
const PLACEHOLDER_TYPE = new Set(['undefined', 'unknown', 'none', 'other']);

/**
 * What the installed thing IS, in one word: "Gun", "Gun Turret", "Quantum
 * Drive", "Mid Range Radar". Reads the type discriminator that the entity's own
 * kind uses (component → `kind`, weapon/item → `subType`, then `attachType`),
 * so an item without a subType still identifies itself by what it attaches to.
 *
 * Deliberately NOT translated: like every other catalog value on the page these
 * are engine identifiers rendered readably, not UI copy.
 */
export function equippedTypeLabel(item: EquippedItem): string | null {
  const p = item.payload as
    | { entityKind?: string; kind?: string; subType?: string; attachType?: string }
    | null
    | undefined;
  if (!p || typeof p !== 'object') return null;
  const entityKind = p.entityKind ?? item.kind ?? '';
  const candidates =
    entityKind === 'component' ? [p.kind, p.subType, p.attachType] : [p.subType, p.attachType];
  for (const c of candidates) {
    const s = (c ?? '').trim();
    if (s && !PLACEHOLDER_TYPE.has(s.toLowerCase())) return humanizeClassName(s);
  }
  return null;
}

/**
 * True when a slot holds a real gun but our extract has no numbers for it —
 * the cue for the UI to say "stats missing from this extract" instead of
 * rendering a silently bare row.
 */
export function weaponStatsUnavailable(item: EquippedItem): boolean {
  const p = item.payload as { entityKind?: string; subType?: string } | null | undefined;
  if (!p || p.entityKind !== 'weapon') return false;
  if (p.subType !== 'Gun') return false; // mounts/turrets legitimately have none
  return equippedStats(item).length === 0;
}

// ── port classification ──────────────────────────────────────────────────────

// A gun/turret MOUNT — something a pilot bolts a weapon onto.
const WEAPON_MOUNT_PORT = /weapon|turret|gimbal/i;
// …excluding the fire-group controller module, the interior rack that stores the
// crew's personal FPS weapons, and the relay and capacitor pool that feed a mount
// (#541). They merely have "weapon" or "turret" in the name.
const NOT_A_MOUNT_PORT = /controller|weapon_?rack|(^|_)relay(_|$)|regen_?pool/i;

/**
 * Whether a port name denotes an actual ship-weapon mount. Used to tell
 * "this ship's guns are missing from the extract" apart from "this ship has
 * no gun mounts at all" — a distinction the pilot deserves.
 */
export function isWeaponMountPort(portName: string | null | undefined): boolean {
  if (!portName) return false;
  return WEAPON_MOUNT_PORT.test(portName) && !NOT_A_MOUNT_PORT.test(portName);
}

// ── rendering ────────────────────────────────────────────────────────────────

/**
 * Render one stat's value with its unit. Unit suffixes are physical symbols
 * (m, m/s, HP, s, SCU, kN, Gm, km/s, %) — identical in DE and EN, so they stay
 * out of the translation files while every LABEL is translated via `labelKey`.
 */
export function formatEquippedStat(stat: EquippedStat): string {
  if (stat.offline) return '—';
  return withUnit(stat.format, formatEquippedStatNumber(stat));
}

/** Append a format's unit symbol to an already formatted number. */
function withUnit(format: EquippedStatFormat, n: string): string {
  switch (format) {
    case 'int':
    case 'dec':
      return n;
    case 'perSec':
      return `${n}/s`;
    case 'seconds':
      return `${n} s`;
    case 'metres':
    case 'metresDec':
      return `${n} m`;
    case 'mps':
      return `${n} m/s`;
    case 'gm':
      return `${n} Gm`;
    case 'kms':
      return `${n} km/s`;
    case 'scu':
      return `${n} SCU`;
    case 'kn':
      return `${n} kN`;
    case 'size':
      return `S${n}`;
    case 'percent':
      return `${n} %`;
    case 'degrees':
      return `${n}°`;
  }
}

/**
 * The number a stat renders — scaled and rounded exactly as
 * {@link formatEquippedStat} does, but without the unit symbol. The KPI delta
 * chip needs this: the concept draws the change as a bare "+28" / "−225"
 * beside a value that already carries the unit (03-rules §3.5).
 */
export function formatEquippedStatNumber(stat: EquippedStat): string {
  const v = stat.value;
  switch (stat.format) {
    case 'int':
    case 'perSec':
    case 'metres':
    case 'mps':
    case 'size':
      return formatNumber(Math.round(v));
    case 'dec':
    case 'seconds':
    case 'scu':
      return formatNumber(v);
    case 'metresDec':
      // Sub-metre distances would round to a flat "0 m" — keep the decimals.
      return formatNumber(v);
    case 'gm':
      // metres → giga-metres, matching the hangar's jump-range presentation.
      return formatNumber(Math.round(v / 1_000_000));
    case 'kms':
      return formatNumber(Math.round(v / 1_000));
    case 'kn':
      return formatNumber(Math.round(v / 1_000));
    case 'percent':
      return formatNumber(Math.round(v * 100));
    case 'degrees':
      return formatNumber(Math.round(v));
  }
}

/**
 * From this magnitude on (in the unit the value is SHOWN in) the KPI band
 * drops the decimals: "150.000,09" carries nothing a pilot reads at a glance,
 * and the long string is what pushed the band's values out of their cells
 * (feedback #460). Below it the decimals still say something ("2,5 s").
 */
export const KPI_WHOLE_FROM = 100;

/** The value in the unit {@link formatEquippedStatNumber} shows it in. */
function displayMagnitude(stat: EquippedStat): number {
  switch (stat.format) {
    case 'gm':
      return stat.value / 1_000_000;
    case 'kms':
    case 'kn':
      return stat.value / 1_000;
    case 'percent':
      return stat.value * 100;
    default:
      return stat.value;
  }
}

/**
 * The KPI band's short number: from {@link KPI_WHOLE_FROM} on a whole number
 * rounded TOWARD ZERO (the band never claims more than the ship has), below it
 * exactly what {@link formatEquippedStatNumber} renders. Band only — spec
 * sheets keep the shared formatter.
 */
export function formatKpiStatNumber(stat: EquippedStat): string {
  const m = displayMagnitude(stat);
  if (!Number.isFinite(m) || Math.abs(m) < KPI_WHOLE_FROM) return formatEquippedStatNumber(stat);
  return formatNumber(Math.trunc(m));
}

/** {@link formatKpiStatNumber} with the unit — the value the KPI band prints. */
export function formatKpiStat(stat: EquippedStat): string {
  if (stat.offline) return '—';
  return withUnit(stat.format, formatKpiStatNumber(stat));
}

// ── identical-slot grouping ──────────────────────────────────────────────────

/** Minimal slot shape the grouping needs (a superset is fine). */
export interface GroupableSlot {
  className: string | null;
  size: number | null;
  grade: string | null;
  /**
   * Extra identity beyond the installed class — set it when two hardpoints can
   * hold the SAME item and still differ (e.g. two identical gimbal mounts with
   * different guns inside). Slots that differ here never collapse into one row.
   */
  variantKey?: string | null;
  /**
   * Opt this hardpoint OUT of collapsing entirely — it stands for one decision
   * a pilot makes individually (a shield bay, a countermeasure launcher, an
   * unfitted mount). Set by the ship page for unfitted configurable ports.
   */
  noCollapse?: boolean;
  /**
   * An explicit, caller-computed grouping key that overrides the default
   * className/size/grade/variantKey derivation. The draft write path (PR B,
   * R5/Falle 4) sets this to the STOCK identity so a per-slot draft edit can
   * change what a row DISPLAYS without ever splitting or reordering a
   * collapsed run mid-interaction — grouping stays anchored to what the ship
   * actually ships with, independent of what the pilot is trying on.
   */
  groupKey?: string | null;
}

/** A run of hardpoints holding the exact same thing, collapsed to one row. */
export interface GroupedSlot<T extends GroupableSlot> {
  /** The first slot of the run — carries the port label and the swap action. */
  slot: T;
  /** How many identical hardpoints this row stands for (≥1). */
  count: number;
  /** Every port label in the run, for the tooltip. */
  ports: T[];
}

/**
 * Collapse identical occupants into one row so a ship with twelve identical
 * manoeuvring thrusters reads "12×" instead of twelve near-duplicate lines.
 * Grouping is by installed class + size + grade, so "3× S3" only ever appears
 * when the ship really does carry three of the same size-3 item. Empty ports
 * group with each other (same null class) but never with a filled one.
 * Order of first appearance is preserved.
 *
 * A slot flagged `noCollapse` always keeps its own row — the caller has decided
 * that hardpoint is an individual choice (a shield bay, a countermeasure
 * launcher, an unfitted mount) and folding it away would hide that choice.
 */
export function groupIdenticalSlots<T extends GroupableSlot>(slots: T[]): GroupedSlot<T>[] {
  const out: GroupedSlot<T>[] = [];
  const index = new Map<string, GroupedSlot<T>>();
  let solo = 0;
  for (const slot of slots) {
    const key = slot.noCollapse
      ? `\u0000solo|${solo++}`
      : (slot.groupKey ?? `${slot.className ?? '\u0000empty'}|${slot.size ?? ''}|${slot.grade ?? ''}|${slot.variantKey ?? ''}`);
    const hit = index.get(key);
    if (hit) {
      hit.count += 1;
      hit.ports.push(slot);
    } else {
      const group: GroupedSlot<T> = { slot, count: 1, ports: [slot] };
      index.set(key, group);
      out.push(group);
    }
  }
  return out;
}

/** What {@link separateMixedDrafts} reads of a slot besides its group. */
interface DraftableSlot extends GroupableSlot {
  draftState?: string | null;
  children?: readonly { className?: string | null; count?: number; draftState?: string | null }[];
}

/**
 * A `groupKey` names the STOCK identity, so a run stays one row while the pilot
 * swaps it as a whole. When only some of its hardpoints were swapped, one row
 * would claim the new part (and its total) for all of them: "2× AllStop, 6,600
 * shield HP" on a ship carrying one. Such a run splits by what was swapped in.
 * A part still in stock counts as stock, not by its class: four turrets of one
 * run carry four per-side class names (#541).
 */
export function separateMixedDrafts<T extends DraftableSlot>(slots: readonly T[]): T[] {
  const part = (p: { className?: string | null; draftState?: string | null }): string => (p.draftState ? (p.className ?? 'empty') : 'stock');
  const installed = (s: T): string =>
    s.draftState || s.children?.some((c) => c.draftState)
      ? [part(s), ...(s.children ?? []).map((c) => `${c.count ?? 1}×${part(c)}`)].join('|')
      : '';
  const variants = new Map<string, Set<string>>();
  for (const s of slots) if (s.groupKey) variants.set(s.groupKey, (variants.get(s.groupKey) ?? new Set()).add(installed(s)));
  return slots.map((s) => (s.groupKey && variants.get(s.groupKey)!.size > 1 ? { ...s, groupKey: `${s.groupKey}|draft:${installed(s)}` } : s));
}

/**
 * The size badge for a grouped row: "3× S3" when several identical sized items
 * share a category, "S3" for a single one, and nothing at all when the extract
 * has no size for the occupant (never guess a size).
 */
export function sizeBadge(count: number, size: number | null): string | null {
  if (size == null) return count > 1 ? `${count}×` : null;
  return count > 1 ? `${count}× S${size}` : `S${size}`;
}

/** Above this many distinct positions the suffix list stops being readable. */
const MAX_LISTED_PORT_VARIANTS = 3;

/**
 * A label that is true for EVERY port in a collapsed row. Reusing the first
 * port's name would lie: the Nomad's three empty gun mounts are top-left,
 * top-right and bottom, so "3× Hardpoint Weapon Top Left" claims three
 * top-left mounts.
 *
 * So: take the words all ports share, then append the differing tails when
 * there are few enough to read — "Hardpoint Weapon (Top Left / Top Right /
 * Bottom)" is both accurate and more useful than either alternative. Beyond
 * three variants (twelve manoeuvring thrusters…) only the shared part is kept
 * and the full list stays in the row's hover text.
 */
export function commonPortLabel(labels: string[]): string {
  if (labels.length === 0) return '';
  if (labels.length === 1) return labels[0];

  const wordLists = labels.map((l) => l.trim().split(/\s+/).filter(Boolean));
  const [first, ...rest] = wordLists;
  let shared = 0;
  while (
    shared < first.length &&
    !rest.some((words) => words[shared]?.toLowerCase() !== first[shared].toLowerCase())
  ) {
    shared++;
  }
  if (shared === 0) return labels[0];

  const prefix = first.slice(0, shared).join(' ');
  const suffixes = [...new Set(wordLists.map((w) => w.slice(shared).join(' ')).filter(Boolean))];
  if (suffixes.length === 0 || suffixes.length > MAX_LISTED_PORT_VARIANTS) return prefix;
  return `${prefix} (${suffixes.join(' / ')})`;
}
