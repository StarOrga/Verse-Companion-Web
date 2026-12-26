import { isPowerOffline } from './codex.types';
// KPI band + offensive/defensive analysis math for the ship analysis page (PR C).
// -----------------------------------------------------------------------------
// Same hard rule as `ship-summary-panels.ts` and `codex-equipped-stats.ts`:
// NEVER invent a number. Every figure here is read straight out of a resolved
// occupant's payload or derived by one documented formula; a stat the extract
// does not carry comes back `null` and the caller renders a gap, not a zero.
//
// This module is intentionally payload-agnostic about WHICH loadout it reads —
// the ship page calls `computeKpiSheet` once for the STOCK occupants and once
// for the DRAFT-resolved occupants, and diffs the two sheets for the KPI band's
// delta chips (03-rules §3.5).

import {
  alphaDamage,
  damagePerSecond,
  impactDamageChannels,
  projectileRange,
  EquippedStatFormat,
} from './codex-equipped-stats';
import { equippedMass, itemMass, SummaryOccupant } from './ship-summary-panels';
import { findStat, toFiniteNumber } from '../hangar/loadout-stats';
import { KpiKey, MissionDef } from './codex-mission';
import { sustainedDps, weaponParamsOf } from './codex-sustained-dps';
import { mountShotDamage, pelletsPerShot } from './codex-weapon-ballistics';
import {
  MissileCategory,
  MissileSignal,
  isMissileRow,
  missileCategoryOf,
  readCombatMetrics,
  trackingSignalOf,
} from './codex-missile';

export type { SummaryOccupant };

const FLT_MAX_SENTINEL = 1e30;

function usable(v: number | null): number | null {
  if (v === null || !Number.isFinite(v) || v <= 0) return null;
  return v >= FLT_MAX_SENTINEL ? null : v;
}

/**
 * A ship's quantum range in Gm: quantum fuel (SCU) ÷ the drive's
 * `quantumFuelRequirement` (SCU burnt per Gm). `null` when either input is
 * missing or not positive.
 *
 * Unit verified against the published values (4.10, expcarry.com "Star Citizen
 * 4.10 fuel changes"; Kama 0.03864 and Pontes 0.12236 also on the
 * starcitizen.tools drive pages, identical to the extract): C2 Hercules
 * 20.9 SCU with the stock Kama (0.03864) = 541 Gm; Gladius 0.6 SCU with the
 * stock Beacon (0.01862) = 32 Gm. The extract's `jumpRange` is FLT_MAX and
 * says nothing.
 */
export function quantumRangeGm(fuelQuantum: number | null | undefined, fuelRequirement: number | null | undefined): number | null {
  if (fuelQuantum == null || fuelRequirement == null) return null;
  if (!Number.isFinite(fuelQuantum) || !Number.isFinite(fuelRequirement) || fuelQuantum <= 0 || fuelRequirement <= 0) return null;
  return fuelQuantum / fuelRequirement;
}

/** Gm → the KPI sheet's range unit (km; the `gm` formatter divides by 1e6). */
const GM_TO_SHEET_UNIT = 1_000_000;

function statsOf(payload: unknown): Record<string, Record<string, unknown>> | undefined {
  const s = (payload as { stats?: unknown } | undefined)?.stats;
  return s && typeof s === 'object' ? (s as Record<string, Record<string, unknown>>) : undefined;
}

function componentKindOf(payload: unknown): string {
  return ((payload as { kind?: string } | undefined)?.kind ?? '').trim();
}

function entityKindOf(o: SummaryOccupant): string {
  return (o.payload as { entityKind?: string } | null | undefined)?.entityKind ?? o.kind ?? '';
}

function classNameOf(payload: unknown): string {
  return ((payload as { className?: string } | null | undefined)?.className ?? '').trim();
}

/**
 * A missile, torpedo or rocket the loadout carries — wherever its rack sits.
 * The extract files every one of them under attach type `Missile`; the rack
 * itself (`MissileLauncher`) is no warhead and never counts.
 */
function isMissileOccupant(o: SummaryOccupant): boolean {
  return isMissileRow({ attach_type: (o.payload as { attachType?: unknown } | null | undefined)?.attachType });
}

/**
 * One missile's warhead: the explosion damage in `stats.SCItemMissileParams`
 * (feedback #350 — the old gun-style impact read found nothing on a missile,
 * so the section never appeared), an impact-damage record as the fallback.
 */
function missileDamageOf(o: SummaryOccupant): number | null {
  return usable(readCombatMetrics(o.payload).damage ?? null) ?? alphaDamage(o.ammoPayload) ?? alphaDamage(o.payload);
}

// ── KPI sheet ─────────────────────────────────────────────────────────────────

/** Minimal ship-level shape the KPI sheet reads beyond the loadout occupants. */
export interface KpiShipInput {
  flight?: {
    scmSpeed: number | null;
    maxSpeed: number | null;
    // schema 3 (MASTER §14): forward boost and the three angular rates. All
    // optional — a pre-schema-3 payload simply leaves the KPIs as gaps.
    boostSpeed?: number | null;
    pitch?: number | null;
    yaw?: number | null;
    roll?: number | null;
  } | null;
  /** schema 3: hull HP + hull mass from the vehicle XML. */
  hull?: { hp: number | null; mass: number | null } | null;
  /** schema 3: `ARMR_<Ship>` armour HP. */
  armorHp?: number | null;
  /** schema 3: cargo grid capacity in SCU. */
  cargoScu?: number | null;
  /** Σ stock quantum tanks in SCU (`payload.fuel.quantum`) — the range's numerator. */
  fuelQuantum?: number | null;
  /** Ship-level whitelisted stats (currently just SSCSignatureSystemParams, when present). */
  stats?: Record<string, Record<string, unknown>> | null;
}

export type KpiSheet = Record<KpiKey, number | null>;

const EMPTY_SHEET: KpiSheet = {
  alpha: null,
  burstDps: null,
  sustainedDps: null,
  missiles: null,
  shieldHp: null,
  shieldRegen: null,
  hullHp: null,
  effectiveHp: null,
  cargo: null,
  mass: null,
  scm: null,
  maxSpeed: null,
  boost: null,
  agility: null,
  armorHp: null,
  quantumSpeed: null,
  quantumRange: null,
  spool: null,
  ir: null,
  emIdle: null,
  emLoad: null,
  emMax: null,
  emQuantum: null,
  crossSection: null,
};

// Field-name candidates for the ship's signature struct.
//
// VERIFIED against the live Nomad (`SSCSignatureSystemParams`): the struct
// carries NO scalar IR/EM fields at all — `baseSignatureParams` and
// `emissionModifierParams` are null. IR/EM stay permanent gaps (there is no
// field name to fix, unlike the earlier "unverified guess" state); the
// candidate lists below are kept only so a future patch that DOES add real
// scalars here starts working without a code change.
const IR_FIELDS = ['infrared', 'infraredEmittance', 'baseInfraredValue', 'infraredSignature'];
const EM_IDLE_FIELDS = ['electromagneticIdle', 'emIdle', 'electromagneticEmittanceIdle', 'idleElectromagnetic'];
const EM_MAX_FIELDS = ['electromagneticMax', 'emMax', 'electromagneticEmittanceMax', 'maxElectromagnetic'];
// The one real signature value: the radar cross-section Vec3, projected by
// the extractor as `crossSection.x/y/z` (see dataforge_extract.py
// `_add_cross_section`). One axis per candidate list.
const CROSS_SECTION_X_FIELDS = ['crossSection.x'];
const CROSS_SECTION_Y_FIELDS = ['crossSection.y'];
const CROSS_SECTION_Z_FIELDS = ['crossSection.z'];

/** The three raw cross-section axes (metres², CryEngine units), each `null`
 * when absent. Exported so the Schiff panel can show all three honestly
 * instead of collapsing them into one number. */
export function crossSectionAxes(
  shipStats: Record<string, Record<string, unknown>> | null | undefined,
): { x: number | null; y: number | null; z: number | null } {
  return {
    x: usable(findStat(shipStats ?? undefined, 'signature', CROSS_SECTION_X_FIELDS)),
    y: usable(findStat(shipStats ?? undefined, 'signature', CROSS_SECTION_Y_FIELDS)),
    z: usable(findStat(shipStats ?? undefined, 'signature', CROSS_SECTION_Z_FIELDS)),
  };
}

// The KPI band and swap-comparison columns need ONE comparable number per
// ship, not three. We use the MAXIMUM of the three axes — the largest
// visible profile a detector could pick up from its worst angle — rather
// than an average or the "depth" axis alone, since neither of those is a
// meaningful "how stealthy is this ship" figure on its own.
function crossSectionMax(axes: { x: number | null; y: number | null; z: number | null }): number | null {
  const vals = [axes.x, axes.y, axes.z].filter((v): v is number => v !== null);
  return vals.length > 0 ? Math.max(...vals) : null;
}

/** Aggregate the six-cell KPI raw values from one resolved loadout. */
export function computeKpiSheet(
  occupants: readonly SummaryOccupant[],
  ship: KpiShipInput | null | undefined,
): KpiSheet {
  const sheet: KpiSheet = { ...EMPTY_SHEET };

  let totalAlpha = 0;
  let totalDps = 0;
  let totalSustained = 0;
  let sustainedComplete = true;
  let gunCount = 0;
  let missileDamage = 0;
  let missileCount = 0;
  let shieldHp = 0;
  let shieldRegen = 0;
  let shieldCount = 0;

  for (const o of occupants) {
    if ((o.section === 'weapons' || o.section === 'remoteTurrets' || o.section === 'mannedTurrets') && entityKindOf(o) === 'weapon') {
      const rawAlpha = mountShotDamage(o.payload, o.ammoPayload);
      // A gun the dock left without power still counts, it just deals 0.
      const alpha = rawAlpha !== null && isPowerOffline(o.payload) ? 0 : rawAlpha;
      if (alpha !== null) {
        gunCount += o.count;
        totalAlpha += alpha * o.count;
        const fireRate = toFiniteNumber(
          (o.payload as { weaponParams?: Record<string, unknown> } | undefined)?.weaponParams?.[
            'fireRate'
          ] ?? null,
        );
        const dps = alpha === 0 ? 0 : damagePerSecond(alpha, fireRate);
        if (dps !== null) {
          totalDps += dps * o.count;
          const sus = dps === 0 ? 0 : sustainedDps(dps, fireRate, weaponParamsOf(o.payload)).value;
          if (sus === null) sustainedComplete = false;
          else totalSustained += sus * o.count;
        }
      }
    }
    if (isMissileOccupant(o)) {
      const alpha = missileDamageOf(o);
      if (alpha !== null) {
        missileDamage += alpha * o.count;
        missileCount += o.count;
      }
    }
    if (componentKindOf(o.payload) === 'Shield') {
      shieldCount += o.count;
      const stats = statsOf(o.payload);
      const hp = usable(findStat(stats, 'shield', ['MaxShieldHealth']));
      if (hp !== null) shieldHp += hp * o.count;
      const regen = usable(findStat(stats, 'shield', ['MaxShieldRegen']));
      if (regen !== null) shieldRegen += regen * o.count;
    }
    if (componentKindOf(o.payload) === 'QuantumDrive') {
      const stats = statsOf(o.payload);
      sheet.quantumSpeed = usable(findStat(stats, 'quantum', ['params.driveSpeed', 'driveSpeed']));
      // Derived from the ship's quantum tank and THIS drive's fuel use, so a
      // swapped drive changes it; a real finite `jumpRange` is only the fallback.
      const gm = quantumRangeGm(
        ship?.fuelQuantum,
        findStat(stats, 'quantum', ['params.quantumFuelRequirement', 'quantumFuelRequirement']),
      );
      sheet.quantumRange = gm !== null ? gm * GM_TO_SHEET_UNIT : usable(findStat(stats, 'quantum', ['jumpRange']));
      sheet.spool = usable(findStat(stats, 'quantum', ['params.spoolUpTime', 'spoolUpTime']));
    }
  }

  sheet.alpha = gunCount > 0 ? (totalAlpha === 0 ? 0 : usable(totalAlpha)) : null;
  // Burst = every gun firing without a pause. Sustained counts the pauses
  // (energy regen, reload, overheat — `codex-sustained-dps.ts`) and is only
  // shown when EVERY gun with a burst figure has a known cycle: a partial sum
  // would read as a weaker loadout, a copy of burst as no pauses at all (#343).
  sheet.burstDps = totalDps > 0 ? usable(totalDps) : gunCount > 0 && totalDps === 0 && totalAlpha === 0 ? 0 : null;
  sheet.sustainedDps = sheet.burstDps === 0 ? 0 : sheet.burstDps !== null && sustainedComplete ? usable(totalSustained) : null;
  sheet.missiles = missileCount > 0 ? usable(missileDamage) : null;
  sheet.shieldHp = shieldCount > 0 ? usable(shieldHp) : null;
  sheet.shieldRegen = shieldCount > 0 ? usable(shieldRegen) : null;
  sheet.mass = equippedMass(occupants);
  sheet.scm = usable(toFiniteNumber(ship?.flight?.scmSpeed ?? null));
  sheet.maxSpeed = usable(toFiniteNumber(ship?.flight?.maxSpeed ?? null));
  sheet.boost = usable(toFiniteNumber(ship?.flight?.boostSpeed ?? null));
  // Agility = the mean of the three angular rates (deg/s). One comparable
  // number for the ranking radar; the Schiff panel still shows all three.
  const rates = [ship?.flight?.pitch, ship?.flight?.yaw, ship?.flight?.roll]
    .map((v) => usable(toFiniteNumber(v ?? null)))
    .filter((v): v is number => v !== null);
  sheet.agility = rates.length > 0 ? Math.round((rates.reduce((a, b) => a + b, 0) / rates.length) * 10) / 10 : null;
  sheet.armorHp = usable(toFiniteNumber(ship?.armorHp ?? null));
  sheet.cargo = usable(toFiniteNumber(ship?.cargoScu ?? null));
  sheet.hullHp = usable(toFiniteNumber(ship?.hull?.hp ?? null));
  if (sheet.hullHp !== null && sheet.shieldHp !== null) sheet.effectiveHp = sheet.hullHp + sheet.shieldHp;

  const shipStats = ship?.stats ?? undefined;
  sheet.ir = usable(findStat(shipStats, 'signature', IR_FIELDS));
  sheet.emIdle = usable(findStat(shipStats, 'signature', EM_IDLE_FIELDS));
  sheet.emLoad = usable(findStat(shipStats, 'signature', EM_MAX_FIELDS));
  sheet.crossSection = crossSectionMax(crossSectionAxes(shipStats));

  // hullHp, effectiveHp and cargo have no source in the 4.9.0 extract — stay
  // gaps (null) rather than guessed zeros. effectiveHp only ever fills in once
  // BOTH hull and shield HP exist; see `computeKpiSheet` callers.
  return sheet;
}

// ── deltas (03-rules §3.5) ────────────────────────────────────────────────────

export interface KpiDelta {
  direction: 'up' | 'down';
  /** True when this direction is an improvement for the stat (mass down = better). */
  good: boolean;
  /** "+12%" / "-4%" — null when the change is under 0.5% (dropped, not rounded to 0%). */
  pctText: string | null;
  raw: number;
}

/**
 * KPIs where a SMALLER number is the better outcome: mass, spool-up time and
 * every signature (a stealthier ship emits LESS). MASTER §12 asks for exactly
 * one named decider for the up/down colour — this set is it, exposed through
 * {@link kpiLowerIsBetter} for the dock facts and the picker columns.
 */
const LOWER_IS_BETTER: ReadonlySet<KpiKey> = new Set<KpiKey>([
  'mass',
  'spool',
  'ir',
  'emIdle',
  'emLoad',
  'emMax',
  'emQuantum',
  'crossSection',
]);

export function kpiLowerIsBetter(key: KpiKey): boolean {
  return LOWER_IS_BETTER.has(key);
}

/**
 * The delta chip for one KPI: stock → current. Returns null when either side
 * is a gap, or when the two sides are numerically equal — "±0 renders nothing"
 * is the rule, not "renders a flat/neutral chip" (03-rules §3.5).
 */
export function computeKpiDelta(
  key: KpiKey,
  stock: number | null,
  current: number | null,
): KpiDelta | null {
  if (stock == null || current == null) return null;
  const diff = current - stock;
  if (diff === 0) return null;
  const direction: 'up' | 'down' = diff > 0 ? 'up' : 'down';
  const downIsBetter = LOWER_IS_BETTER.has(key);
  const good = downIsBetter ? direction === 'down' : direction === 'up';
  const pct = stock !== 0 ? (Math.abs(diff) / Math.abs(stock)) * 100 : null;
  const pctText = pct != null && pct >= 0.5 ? `${diff > 0 ? '+' : '-'}${Math.round(pct)}%` : null;
  return { direction, good, pctText, raw: diff };
}

// ── KPI band cells ───────────────────────────────────────────────────────────

interface KpiMeta {
  labelKey: string;
  format: EquippedStatFormat;
  gapKey: string;
}

const KPI_META: Record<KpiKey, KpiMeta> = {
  alpha: { labelKey: 'codex.kpi.alpha', format: 'dec', gapKey: 'codex.summary.gap.noStockGuns' },
  burstDps: { labelKey: 'codex.kpi.burstDps', format: 'perSec', gapKey: 'codex.summary.gap.noFireRate' },
  sustainedDps: {
    labelKey: 'codex.kpi.sustainedDps',
    format: 'perSec',
    gapKey: 'codex.summary.gap.noSustainedCycle',
  },
  missiles: { labelKey: 'codex.kpi.missiles', format: 'dec', gapKey: 'codex.summary.gap.noMissiles' },
  shieldHp: { labelKey: 'codex.kpi.shieldHp', format: 'int', gapKey: 'codex.summary.gap.noShields' },
  shieldRegen: { labelKey: 'codex.kpi.shieldRegen', format: 'perSec', gapKey: 'codex.summary.gap.noShields' },
  hullHp: { labelKey: 'codex.kpi.hullHp', format: 'int', gapKey: 'codex.summary.gap.noHullMass' },
  effectiveHp: { labelKey: 'codex.kpi.effectiveHp', format: 'int', gapKey: 'codex.summary.gap.noHullMass' },
  cargo: { labelKey: 'codex.kpi.cargo', format: 'int', gapKey: 'codex.summary.gap.noCargoCapacity' },
  mass: { labelKey: 'codex.kpi.mass', format: 'int', gapKey: 'codex.summary.gap.noEquipmentMass' },
  scm: { labelKey: 'codex.kpi.scm', format: 'mps', gapKey: 'codex.summary.gap.noFlight' },
  maxSpeed: { labelKey: 'codex.kpi.maxSpeed', format: 'mps', gapKey: 'codex.summary.gap.noFlight' },
  boost: { labelKey: 'codex.kpi.boost', format: 'mps', gapKey: 'codex.summary.gap.noFlight' },
  agility: { labelKey: 'codex.kpi.agility', format: 'dec', gapKey: 'codex.summary.gap.noFlight' },
  armorHp: { labelKey: 'codex.kpi.armor', format: 'int', gapKey: 'codex.summary.gap.noArmorStats' },
  quantumSpeed: { labelKey: 'codex.kpi.quantumSpeed', format: 'kms', gapKey: 'codex.summary.gap.noQuantum' },
  quantumRange: { labelKey: 'codex.kpi.quantumRange', format: 'gm', gapKey: 'codex.summary.gap.noQuantum' },
  spool: { labelKey: 'codex.kpi.spool', format: 'seconds', gapKey: 'codex.summary.gap.noQuantum' },
  // IR/EM: not a missing extract, the game files never carry these scalars
  // (see the CROSS_SECTION_*_FIELDS comment above) — distinct gap wording.
  ir: { labelKey: 'codex.kpi.ir', format: 'int', gapKey: 'codex.summary.gap.noEmissionModel' },
  emIdle: { labelKey: 'codex.kpi.emIdle', format: 'int', gapKey: 'codex.summary.gap.noEmissionModel' },
  emLoad: { labelKey: 'codex.kpi.emLoad', format: 'int', gapKey: 'codex.summary.gap.noEmissionModel' },
  emMax: { labelKey: 'codex.kpi.emMax', format: 'int', gapKey: 'codex.summary.gap.noEmissionModel' },
  emQuantum: { labelKey: 'codex.kpi.emQuantum', format: 'int', gapKey: 'codex.summary.gap.noEmissionModel' },
  crossSection: { labelKey: 'codex.kpi.crossSection', format: 'int', gapKey: 'codex.summary.gap.noSignature' },
};

export interface KpiCell {
  key: KpiKey;
  labelKey: string;
  format: EquippedStatFormat;
  value: number | null;
  delta: KpiDelta | null;
  /** The mission's lead metric — the cell the KPI band should visually accent. */
  accent: boolean;
  gapKey: string | null;
}

/** The six KPI-band cells for the active mission, stock vs. current draft. */
export function buildKpiCells(mission: MissionDef, stock: KpiSheet, current: KpiSheet): KpiCell[] {
  return buildKpiCellsForKeys(mission.kpis, stock, current);
}

/**
 * The same cells for an arbitrary key list — the Holotable's perspective
 * tiles and its sticky strip read EVERY sheet key, not only the six the
 * active Einsatz shows in the band, so "Bewegung" never renders empty on a
 * combat Einsatz. Same meta, same delta rule, same gap wording.
 */
export function buildKpiCellsForKeys(keys: readonly KpiKey[], stock: KpiSheet, current: KpiSheet): KpiCell[] {
  return keys.map((key, i) => {
    const meta = KPI_META[key];
    const value = current[key];
    return {
      key,
      labelKey: meta.labelKey,
      format: meta.format,
      value,
      delta: computeKpiDelta(key, stock[key], value),
      accent: i === 0,
      gapKey: value == null ? meta.gapKey : null,
    };
  });
}

// ── offensive panel ──────────────────────────────────────────────────────────

/** An item's in-game name per language, as the extract stores it. */
export type ItemNameLoc = { de?: string | null; en?: string | null } | null;

export interface WeaponRow {
  className: string;
  /** the in-game name (`CF-337 Panther Repeater`), null when the extract has none. */
  name?: ItemNameLoc;
  size: number | null;
  alpha: number | null;
  sustainedDps: number | null;
  burstDps: number | null;
}

/** One kind of missile on the loadout, identical ones collapsed. */
export interface MissileRow {
  className: string;
  size: number | null;
  category: MissileCategory | null;
  signal: MissileSignal | null;
  count: number;
  /** One warhead; null when the build carries no warhead numbers. */
  damage: number | null;
  /** damage × count; null with `damage`. */
  totalDamage: number | null;
}

/** Who fires: the pilot's guns, the remote turrets, the manned turrets. */
export type DamageSourceKey = 'pilot' | 'remoteTurrets' | 'mannedTurrets';

/** One row of "Schaden nach Quelle" — the guns of one source, summed. */
export interface DamageSource {
  key: DamageSourceKey;
  weapons: number;
  alpha: number | null;
  /** null when a gun of this source has no known fire cycle (#343). */
  sustainedDps: number | null;
  burstDps: number | null;
}

const SOURCE_OF_SECTION: Readonly<Record<string, DamageSourceKey>> = {
  weapons: 'pilot',
  remoteTurrets: 'remoteTurrets',
  mannedTurrets: 'mannedTurrets',
};

export interface OffensivePanel {
  /** Damage per source, always all three in this order (a source without guns reads 0 weapons). */
  sources: DamageSource[];
  weaponCount: number;
  weaponRows: WeaponRow[];
  hasAlphaColumn: boolean;
  hasDpsColumn: boolean;
  footerAlpha: number | null;
  footerDps: number | null;
  /** Σ sustained DPS — null unless every gun with a burst figure has a known cycle (#343). */
  footerSustainedDps: number | null;
  damageChannelTotals: { channel: string; value: number }[];
  effectiveRange: number | null;
  longestRangeGun: string | null;
  mixedRangeWarning: boolean;
  projectileSpeed: number | null;
  /** Every gun is without power: range and speed read "—", the damage 0. */
  gunsOffline?: boolean;
  /** Every missile, torpedo and rocket on the racks — with or without warhead data. */
  missileCount: number;
  missileRows: MissileRow[];
  /** Σ warhead damage of every missile fired at once — a burst, never a DPS. */
  missileSalvoDamage: number | null;
  /** True when some missiles lack warhead data, so the salvo sum leaves them out. */
  missileSalvoPartial: boolean;
  missileLockTime: number | null;
  missileLockNoteSlowest: boolean;
  missileRange: number | null;
  missileSignalTypes: MissileSignal[];
  gapKeys: string[];
}

// A mixed-range gun loadout is worth flagging once the longest gun outranges
// the fleet's effective (shortest) range by more than 15% (03-rules §3.1).
const MIXED_RANGE_THRESHOLD = 1.15;

export function buildOffensivePanel(occupants: readonly SummaryOccupant[]): OffensivePanel {
  const sourceAcc = new Map<DamageSourceKey, { weapons: number; alpha: number; burst: number; sustained: number; complete: boolean; hasBurst: boolean }>(
    (['pilot', 'remoteTurrets', 'mannedTurrets'] as DamageSourceKey[]).map((k) => [k, { weapons: 0, alpha: 0, burst: 0, sustained: 0, complete: true, hasBurst: false }]),
  );
  const rows: WeaponRow[] = [];
  let footerAlpha = 0;
  let footerDps = 0;
  let footerSustained = 0;
  let sustainedComplete = true;
  let hasAlpha = false;
  let hasDps = false;
  const channelTotals = new Map<string, number>();
  const ranges: { range: number; className: string }[] = [];
  const speeds: number[] = [];
  let gunsOnline = 0;

  for (const o of occupants) {
    if (o.section !== 'weapons' && o.section !== 'remoteTurrets' && o.section !== 'mannedTurrets') continue;
    if (entityKindOf(o) !== 'weapon') continue;
    const p = o.payload as { className?: string; size?: number | null; weaponParams?: Record<string, unknown> } | null;
    const rawAlpha = mountShotDamage(o.payload, o.ammoPayload);
    if (rawAlpha === null) continue;
    const offline = isPowerOffline(o.payload);
    const alpha = offline ? 0 : rawAlpha;
    if (!offline) gunsOnline += o.count;
    const fireRate = toFiniteNumber(p?.weaponParams?.['fireRate'] ?? null);
    const dps = offline ? 0 : damagePerSecond(alpha, fireRate);
    const sustained = offline ? 0 : sustainedDps(dps, fireRate, p?.weaponParams).value;
    for (let i = 0; i < o.count; i++) {
      rows.push({
        className: classNameOf(p) || 'unknown',
        name: ((p as { name?: ItemNameLoc } | null)?.name ?? null),
        size: toFiniteNumber(p?.size ?? null),
        alpha,
        sustainedDps: sustained,
        burstDps: dps,
      });
    }
    footerAlpha += alpha * o.count;
    hasAlpha = true;
    const src = sourceAcc.get(SOURCE_OF_SECTION[o.section] ?? 'pilot')!;
    src.weapons += o.count;
    src.alpha += alpha * o.count;
    if (dps !== null) {
      footerDps += dps * o.count;
      hasDps = true;
      src.burst += dps * o.count;
      src.hasBurst = true;
      if (sustained === null) {
        sustainedComplete = false;
        src.complete = false;
      } else {
        footerSustained += sustained * o.count;
        src.sustained += sustained * o.count;
      }
    }

    // The round (or the gun itself) holds one pellet: the bars add up to the alpha.
    const round = impactDamageChannels(o.ammoPayload);
    const pellets = pelletsPerShot(p?.weaponParams);
    for (const c of round.length > 0 ? round : impactDamageChannels(o.payload)) {
      channelTotals.set(c.channel, (channelTotals.get(c.channel) ?? 0) + (offline ? 0 : c.value * pellets * o.count));
    }
    const ammo = o.ammoPayload as { speed?: number | null; lifetime?: number | null } | undefined;
    const range = projectileRange(ammo?.speed, ammo?.lifetime);
    if (range !== null) ranges.push({ range, className: classNameOf(p) });
    const speed = usable(toFiniteNumber(ammo?.speed ?? null));
    if (speed !== null) speeds.push(speed);
  }

  const effectiveRange = ranges.length > 0 ? Math.min(...ranges.map((r) => r.range)) : null;
  const maxRange = ranges.length > 0 ? Math.max(...ranges.map((r) => r.range)) : null;
  const longestRangeGun =
    effectiveRange !== null && maxRange !== null && maxRange > effectiveRange
      ? ranges.find((r) => r.range === maxRange)?.className ?? null
      : null;
  const mixedRangeWarning =
    effectiveRange !== null && maxRange !== null && maxRange > effectiveRange * MIXED_RANGE_THRESHOLD;
  const projectileSpeed = speeds.length > 0 ? Math.min(...speeds) : null;

  let missileCount = 0;
  let missileDamage = 0;
  let missileWithDamage = 0;
  let missileMaxLock: number | null = null;
  let missileMinRange: number | null = null;
  const signalTypes = new Set<MissileSignal>();
  const missileRows = new Map<string, MissileRow>();
  for (const o of occupants) {
    if (!isMissileOccupant(o)) continue;
    const p = o.payload as { className?: string; size?: number | null; subType?: unknown } | null;
    const className = classNameOf(p) || 'unknown';
    const damage = missileDamageOf(o);
    missileCount += o.count;
    if (damage !== null) {
      missileDamage += damage * o.count;
      missileWithDamage += o.count;
    }
    const row = missileRows.get(className);
    if (row) {
      row.count += o.count;
      row.totalDamage = row.damage !== null ? row.damage * row.count : null;
    } else {
      const signal = trackingSignalOf(className);
      missileRows.set(className, {
        className,
        size: usable(toFiniteNumber(p?.size ?? null)),
        category: missileCategoryOf(p?.subType),
        signal,
        count: o.count,
        damage,
        totalDamage: damage !== null ? damage * o.count : null,
      });
    }
    const metrics = readCombatMetrics(o.payload);
    const lock = metrics.lockTime ?? null;
    if (lock !== null) missileMaxLock = missileMaxLock === null ? lock : Math.max(missileMaxLock, lock);
    const range = metrics.range ?? null;
    if (range !== null) missileMinRange = missileMinRange === null ? range : Math.min(missileMinRange, range);
    const sig = trackingSignalOf(className);
    if (sig) signalTypes.add(sig);
  }

  const gapKeys: string[] = [];
  if (rows.length === 0) gapKeys.push('codex.summary.gap.noStockGuns');
  else if (!hasDps) gapKeys.push('codex.summary.gap.noFireRate');

  const sources: DamageSource[] = [...sourceAcc].map(([key, a]) => ({
    key,
    weapons: a.weapons,
    alpha: a.weapons > 0 ? a.alpha : null,
    burstDps: a.hasBurst ? a.burst : null,
    sustainedDps: a.hasBurst && a.complete ? a.sustained : null,
  }));
  return {
    sources,
    weaponCount: rows.length,
    weaponRows: rows,
    hasAlphaColumn: hasAlpha,
    hasDpsColumn: hasDps,
    footerAlpha: hasAlpha ? footerAlpha : null,
    footerDps: hasDps ? footerDps : null,
    footerSustainedDps: hasDps && sustainedComplete ? Math.round(footerSustained * 100) / 100 : null,
    damageChannelTotals: [...channelTotals.entries()].map(([channel, value]) => ({ channel, value })),
    effectiveRange,
    longestRangeGun,
    mixedRangeWarning,
    projectileSpeed,
    gunsOffline: rows.length > 0 && gunsOnline === 0,
    missileCount,
    // Biggest warhead first: the row that decides the salvo leads.
    missileRows: [...missileRows.values()].sort(
      (a, b) => (b.size ?? 0) - (a.size ?? 0) || (b.damage ?? 0) - (a.damage ?? 0) || a.className.localeCompare(b.className),
    ),
    missileSalvoDamage: missileWithDamage > 0 ? usable(missileDamage) : null,
    missileSalvoPartial: missileWithDamage > 0 && missileWithDamage < missileCount,
    missileLockTime: missileMaxLock,
    missileLockNoteSlowest: missileMaxLock !== null,
    missileRange: missileMinRange,
    missileSignalTypes: [...signalTypes],
    gapKeys,
  };
}

// ── defensive panel ──────────────────────────────────────────────────────────

export interface ArmorFacts {
  reductionPhysicalPct: number | null;
  reductionEnergyPct: number | null;
  reductionDistortionPct: number | null;
  /** VERIFIED absolute value (e.g. Nomad `0.2`), NOT a multiplier — no
   * `1 - x` reduction math applied, unlike the `reduction*Pct` fields. */
  penetrationReduction: number | null;
  /** VERIFIED absolute values (e.g. Nomad phys `10.0` / energy `9.0`),
   * NOT multipliers — same as `penetrationReduction`. */
  deflectionPhysical: number | null;
  deflectionEnergy: number | null;
}

export interface DefensivePanel {
  shieldHp: number | null;
  shieldRegen: number | null;
  fullInSeconds: number | null;
  regenDelay: number | null;
  downedDelay: number | null;
  shieldGeneratorCount: number;
  mixedGeneratorNote: boolean;
  resistances: { channel: string; pct: number }[];
  armor: ArmorFacts | null;
  hullHp: number | null;
  effectiveHp: number | null;
  gapKeys: string[];
}

const RESISTANCE_FIELDS: Readonly<Record<string, string[]>> = {
  physical: ['physicalResistance', 'PhysicalResistance'],
  energy: ['energyResistance', 'EnergyResistance'],
  distortion: ['distortionResistance', 'DistortionResistance'],
};

// SCItemVehicleArmorParams field names, VERIFIED against the live
// `ARMR_CNOU_Nomad`: per-channel multipliers under `damageMultiplier.*`
// (reduction % = `(1 - multiplier) * 100`, e.g. 0.7 -> "30% less damage
// taken"), and two ABSOLUTE (not multiplier) sub-structs —
// `armorPenetrationResistance.basePenetrationReduction` and
// `armorDeflection.deflectionValue.{DamagePhysical,DamageEnergy}` — which
// pass through unscaled, never run through the `1 - x` reduction math.
function armorReductionOf(stats: Record<string, Record<string, unknown>> | undefined): ArmorFacts | null {
  if (!stats) return null;
  const physMul = findStat(stats, 'armor', ['damageMultiplier.DamagePhysical']);
  const enMul = findStat(stats, 'armor', ['damageMultiplier.DamageEnergy']);
  const distMul = findStat(stats, 'armor', ['damageMultiplier.DamageDistortion']);
  const penRed = findStat(stats, 'armor', ['armorPenetrationResistance.basePenetrationReduction']);
  const deflPhys = findStat(stats, 'armor', ['armorDeflection.deflectionValue.DamagePhysical']);
  const deflEn = findStat(stats, 'armor', ['armorDeflection.deflectionValue.DamageEnergy']);
  if (
    physMul === null && enMul === null && distMul === null &&
    penRed === null && deflPhys === null && deflEn === null
  ) {
    return null;
  }
  return {
    reductionPhysicalPct: physMul !== null ? (1 - physMul) * 100 : null,
    reductionEnergyPct: enMul !== null ? (1 - enMul) * 100 : null,
    reductionDistortionPct: distMul !== null ? (1 - distMul) * 100 : null,
    penetrationReduction: penRed,
    deflectionPhysical: deflPhys,
    deflectionEnergy: deflEn,
  };
}

/**
 * Survivability read-out. `armorPayload` is the ship's ARMR_ item's payload
 * (found by the caller via `defaultLoadout` className prefix) — null when the
 * ship carries no ARMR_ entry or that entry has no stats.
 */
export function buildDefensivePanel(
  occupants: readonly SummaryOccupant[],
  armorPayload: unknown,
  /** The ship's own `hull.hp` (Σ `Part@damageMax` of the vehicle XML), absent on old extracts. */
  hullHpRaw: number | null = null,
): DefensivePanel {
  const shields: {
    hp: number | null;
    regen: number | null;
    delayDamaged: number | null;
    delayDowned: number | null;
    className: string;
    payload: unknown;
  }[] = [];

  for (const o of occupants) {
    if (componentKindOf(o.payload) !== 'Shield') continue;
    const stats = statsOf(o.payload);
    const hp = usable(findStat(stats, 'shield', ['MaxShieldHealth']));
    const regen = usable(findStat(stats, 'shield', ['MaxShieldRegen']));
    const delayDamaged = usable(findStat(stats, 'shield', ['DamagedRegenDelay']));
    const delayDowned = usable(findStat(stats, 'shield', ['DownedRegenDelay']));
    const className = classNameOf(o.payload);
    for (let i = 0; i < o.count; i++) {
      shields.push({ hp, regen, delayDamaged, delayDowned, className, payload: o.payload });
    }
  }

  const shieldHp = shields.reduce((sum, s) => sum + (s.hp ?? 0), 0);
  const shieldRegen = shields.reduce((sum, s) => sum + (s.regen ?? 0), 0);
  const strongest = shields.reduce<(typeof shields)[number] | null>(
    (best, s) => (best === null || (s.hp ?? 0) > (best.hp ?? 0) ? s : best),
    null,
  );
  // The whole pool over the whole regeneration, the two figures it stands
  // beside: a reserve generator adds HP but no regeneration (P4b).
  const fullInSeconds = shieldHp > 0 && shieldRegen > 0 ? shieldHp / shieldRegen : null;
  const distinctClasses = new Set(shields.map((s) => s.className)).size;

  const resistances: { channel: string; pct: number }[] = [];
  if (strongest) {
    const stats = statsOf(strongest.payload);
    for (const [channel, fields] of Object.entries(RESISTANCE_FIELDS)) {
      const v = usable(findStat(stats, 'shield', fields));
      if (v !== null) resistances.push({ channel, pct: v <= 1 ? v * 100 : v });
    }
  }

  const armorStats = statsOf(armorPayload);
  const armor = armorReductionOf(armorStats);

  const gapKeys: string[] = [];
  if (shields.length === 0) gapKeys.push('codex.summary.gap.noShields');
  // Hull HP is in every extract since schema 3 (the vehicle XML); only an
  // older build without it still gets the gap.
  const hullHp = usable(toFiniteNumber(hullHpRaw));
  if (hullHp === null) gapKeys.push('codex.summary.gap.noHullMass');
  if (!armor) gapKeys.push('codex.summary.gap.noArmorStats');

  return {
    shieldHp: shields.length > 0 ? usable(shieldHp) : null,
    shieldRegen: shields.length > 0 ? usable(shieldRegen) : null,
    fullInSeconds,
    regenDelay: strongest?.delayDamaged ?? null,
    downedDelay: strongest?.delayDowned ?? null,
    shieldGeneratorCount: shields.length,
    mixedGeneratorNote: distinctClasses > 1,
    resistances,
    armor,
    hullHp,
    // Shields + hull, only when both are known — never a half sum.
    effectiveHp: hullHp !== null && shields.length > 0 ? hullHp + shieldHp : null,
    gapKeys,
  };
}

/** The hull armor's signal multipliers — feedback #242 follow-up. */
export interface ArmorSignalMultipliers {
  ir: number;
  em: number;
  crossSection: number;
}

/**
 * The ARMR_ item's `SCItemVehicleArmorParams.signal{Infrared,Electromagnetic,CrossSection}`
 * — the factor the game applies to everything the fitted components emit
 * (4.10: 75 of 199 armors differ from 1, e.g. Eclipse 0.6, Centurion IR 0.4 /
 * EM 0.3, Vanguard 1.334). A channel the armor does not carry stays 1 — the
 * neutral factor, not a guess. Null when there is no armor or no such field
 * at all, so the caller can tell "unscaled" from "scaled by 1".
 */
export function armorSignalMultipliers(armorPayload: unknown): ArmorSignalMultipliers | null {
  const stats = statsOf(armorPayload);
  if (!stats) return null;
  const read = (field: string): number | null => {
    const v = findStat(stats, 'VehicleArmor', [field]);
    return v !== null && v >= 0 ? v : null;
  };
  const ir = read('signalInfrared');
  const em = read('signalElectromagnetic');
  const cs = read('signalCrossSection');
  if (ir === null && em === null && cs === null) return null;
  return { ir: ir ?? 1, em: em ?? 1, crossSection: cs ?? 1 };
}

/** Finds the ship's own ARMR_ item payload among its resolved loadout occupants. */
export function findArmorPayload(occupants: readonly SummaryOccupant[]): unknown | null {
  for (const o of occupants) {
    const className = classNameOf(o.payload);
    if (className.toUpperCase().startsWith('ARMR_')) return o.payload;
  }
  return null;
}

export { itemMass };
