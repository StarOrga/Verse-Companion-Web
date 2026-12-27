// Folded-module preview chips ("fold-peek", MASTER §6 / B-C8).
// -----------------------------------------------------------------------------
// PURE DOMAIN MODULE. A folded `<details>` summary shows the module's content as
// value chips — `2× S1 WEB aktiv · 4.320 HP` — plus one aggregate chip and the
// "zum Ändern aufklappen" lock hint. No controls, no strings: the model emits
// numbers and i18n KEYS, the component renders them.
//
// One builder per section kind, because the interesting figure differs: shields
// show HP (and the pool), weapons show alpha damage (and the sum), missiles show
// damage, power plants show generated segments, coolers coolant output, quantum
// the jump range. Anything else falls back to a bare census chip — never an
// invented figure.

import { alphaDamage, damagePerSecond, EquippedStatFormat, formatEquippedStatNumber } from './codex-equipped-stats';
import { mountShotDamage } from './codex-weapon-ballistics';
import { cleanLocaleValue, humanizeClassName } from './codex-format';
import { readCombatMetrics } from './codex-missile';
import { findStat, toFiniteNumber } from '../hangar/loadout-stats';
import { quantumRangeGm } from './codex-loadout-stats';
import { isPassiveShield, occupantDraw } from './codex-power';
import type { SummaryOccupant } from './ship-summary-panels';
import type { ShipModuleSection } from './ship-module-sections';
import { sustainedDps, weaponParamsOf } from './codex-sustained-dps';

export interface FoldPeekChip {
  /** stable id (dedupe key) — `<className>:<role>`. */
  id: string;
  /** how many identical hardpoints this chip stands for. */
  count: number;
  /** hardpoint size, null when the payload carries none. */
  size: number | null;
  /** short display name, already humanized when the extract has no localized one. */
  name: string;
  /** `codex.module.role.*` — "aktiv" / "passiv" / null when the kind has no role split. */
  roleKey: string | null;
  /** the chip's number (already ×count), null = the module carries no figure. */
  figure: number | null;
  format: EquippedStatFormat;
  /** unit label key, e.g. `codex.equipped.shieldHp`. */
  unitKey: string | null;
  /** set on the aggregate chip instead of name/role, e.g. `codex.module.peek.pool`. */
  labelKey: string | null;
}

export interface FoldPreview {
  section: ShipModuleSection;
  chips: FoldPeekChip[];
  /** the module aggregate ("Pool 6.480"), null when nothing sums honestly. */
  aggregate: FoldPeekChip | null;
  /** always the same hint — kept in the model so every module says it once. */
  lockKey: string;
  /** census for the summary's right slot: `3 Slots · 2 aktiv · 1 passiv`. */
  census: { slots: number; active: number; passive: number };
}

export const FOLD_PEEK_LOCK_KEY = 'codex.module.peekChange';

function statsOf(payload: unknown): Record<string, Record<string, unknown>> | undefined {
  const s = (payload as { stats?: unknown } | null | undefined)?.stats;
  return s && typeof s === 'object' ? (s as Record<string, Record<string, unknown>>) : undefined;
}

function nameOf(payload: unknown): string {
  const p = payload as
    | { name?: { de?: string; en?: string }; className?: string }
    | null
    | undefined;
  // The extract ships CIG's "TRANSLATION NOT FOUND FOR LOCID …" marker as a
  // localized value for some items — never a name (it leaked into the folded
  // Quantum / life-support previews verbatim).
  const localized = cleanLocaleValue(p?.name?.de) || cleanLocaleValue(p?.name?.en);
  if (localized) return localized;
  return p?.className ? humanizeClassName(p.className) : '';
}

function sizeOf(payload: unknown): number | null {
  return toFiniteNumber((payload as { size?: unknown } | null | undefined)?.size ?? null);
}

function classOf(payload: unknown): string {
  return ((payload as { className?: string } | null | undefined)?.className ?? '').trim();
}

// The passive-shield rule lives in `codex-power.ts` so the dock and this
// preview can never disagree about which generator is on the net (R2).
// Re-exported here because the fold preview is where callers first meet it.
export { isPassiveShield };

/**
 * Fold identical occupants into one grouped entry — three hardpoints holding
 * the same gun become one occupant with `count: 3` instead of three separate
 * ones (concept: `3× S3 CF-337 Panther Repeater`, part-06.html:316/part-05.html:125).
 * Every builder above already scales its figure by `count`, so this is the
 * one place that has to merge it — grouping by className + size + active/
 * passive role, since two identical guns are the same occupant but a shield
 * generator that is passive is not interchangeable with one that is active.
 */
export function groupOccupants(occupants: readonly SummaryOccupant[]): SummaryOccupant[] {
  const out: SummaryOccupant[] = [];
  const index = new Map<string, SummaryOccupant>();
  for (const o of occupants) {
    const key = `${classOf(o.payload)}|${sizeOf(o.payload) ?? ''}|${isPassiveShield(o) ? 'p' : 'a'}`;
    const hit = index.get(key);
    if (hit) {
      hit.count = (hit.count || 1) + (o.count || 1);
    } else {
      const copy: SummaryOccupant = { ...o, count: o.count || 1 };
      index.set(key, copy);
      out.push(copy);
    }
  }
  return out;
}

function chip(
  occupant: SummaryOccupant,
  roleKey: string | null,
  figure: number | null,
  format: EquippedStatFormat,
  unitKey: string | null,
): FoldPeekChip {
  return {
    id: `${classOf(occupant.payload)}:${roleKey ?? ''}`,
    count: Math.max(1, occupant.count || 1),
    size: sizeOf(occupant.payload),
    name: nameOf(occupant.payload),
    roleKey,
    figure,
    format,
    unitKey,
    labelKey: null,
  };
}

function aggregateChip(labelKey: string, figure: number, format: EquippedStatFormat): FoldPeekChip {
  return {
    id: labelKey,
    count: 0,
    size: null,
    name: '',
    roleKey: null,
    figure,
    format,
    unitKey: null,
    labelKey,
  };
}

function empty(section: ShipModuleSection): FoldPreview {
  return {
    section,
    chips: [],
    aggregate: null,
    lockKey: FOLD_PEEK_LOCK_KEY,
    census: { slots: 0, active: 0, passive: 0 },
  };
}

/** Shields: one chip per generator (active/passive), aggregate = the HP pool. */
export function buildShieldPreview(occupants: readonly SummaryOccupant[]): FoldPreview {
  const out = empty('shields');
  let pool = 0;
  let poolKnown = false;
  for (const o of occupants) {
    const count = Math.max(1, o.count || 1);
    const passive = isPassiveShield(o);
    const hpEach = findStat(statsOf(o.payload), 'shield', ['MaxShieldHealth']);
    const total = hpEach != null ? hpEach * count : null;
    if (total != null) {
      pool += total;
      poolKnown = true;
    }
    out.chips.push(
      chip(
        o,
        passive ? 'codex.module.badge.passive' : 'codex.module.badge.active',
        total,
        'int',
        'codex.equipped.shieldHp',
      ),
    );
    out.census.slots += count;
    if (passive) out.census.passive += count;
    else out.census.active += count;
  }
  out.aggregate = poolKnown ? aggregateChip('codex.module.badge.pool', pool, 'int') : null;
  return out;
}

/** Fire rate the extract carries on a gun payload, read the same way the KPI
 * sheet does (`codex-loadout-stats.ts`) — so the peek and the KPI band can
 * never disagree about which weapons already have a computable DPS. */
function fireRateOf(payload: unknown): number | null {
  return toFiniteNumber(
    (payload as { weaponParams?: Record<string, unknown> } | null | undefined)?.weaponParams?.['fireRate'] ?? null,
  );
}

/** One-shot alpha-sum preview (missiles: the salvo, not a rate). */
function buildAlphaPreview(
  occupants: readonly SummaryOccupant[],
  section: ShipModuleSection,
  aggregateLabelKey: string,
): FoldPreview {
  const out = empty(section);
  let sum = 0;
  let known = false;
  for (const o of occupants) {
    const count = Math.max(1, o.count || 1);
    // A missile's damage is its warhead, read as the KPI sheet reads it; an impact record is the fallback.
    const warhead = readCombatMetrics(o.payload).damage;
    const alpha = warhead ?? alphaDamage(o.ammoPayload) ?? alphaDamage(o.payload);
    const total = alpha != null ? Math.round(alpha * count * 100) / 100 : null;
    if (total != null) {
      sum += total;
      known = true;
    }
    out.chips.push(chip(o, null, total, 'dec', warhead != null ? 'codex.missile.stat.damage' : 'codex.equipped.alphaDamage'));
    out.census.slots += count;
    out.census.active += count;
  }
  out.aggregate = known ? aggregateChip(aggregateLabelKey, Math.round(sum * 100) / 100, 'dec') : null;
  return out;
}

/** One gun's burst and sustained DPS: the only place this module derives either. */
function weaponRates(o: Pick<SummaryOccupant, 'payload' | 'ammoPayload'>): { burst: number | null; sustained: number | null } {
  const alpha = mountShotDamage(o.payload, o.ammoPayload);
  const rate = fireRateOf(o.ammoPayload) ?? fireRateOf(o.payload);
  const burst = alpha != null ? damagePerSecond(alpha, rate) : null;
  return { burst, sustained: sustainedDps(burst, rate, weaponParamsOf(o.payload)).value };
}

/** Formats whose stored value is not in the unit shown (metres → Gm, N → kN). */
const SCALED_FORMATS: ReadonlySet<EquippedStatFormat> = new Set<EquippedStatFormat>(['gm', 'kms', 'kn', 'percent']);

/** "+50" / "-44": a figure's change as a whole number in the unit the figure is shown in; '' when that reads 0. */
export function figureDeltaText(delta: number | null, format: EquippedStatFormat): string {
  if (delta == null) return '';
  const shown = formatEquippedStatNumber({ labelKey: '', value: delta, format: SCALED_FORMATS.has(format) ? format : 'int' });
  return /[1-9]/.test(shown) ? `${delta > 0 ? '+' : ''}${shown}` : '';
}

/**
 * What `count` of the STOCK part would show under `unitKey`, the quantity of the
 * figure beside it: a gun priced in burst DPS is compared in burst DPS even when
 * the stock gun's own chip would say sustained. `null` when the stock part has
 * no figure of that quantity.
 */
export function stockFigure(
  section: ShipModuleSection,
  stock: Pick<SummaryOccupant, 'kind' | 'payload' | 'ammoPayload'>,
  count: number,
  unitKey: string,
  fuelQuantum?: number | null,
): number | null {
  if (unitKey === 'codex.equipped.burstDps' || unitKey === 'codex.equipped.sustainedDps') {
    const rates = weaponRates(stock);
    const dps = unitKey === 'codex.equipped.burstDps' ? rates.burst : rates.sustained;
    return dps != null ? dps * count : null;
  }
  const chip = buildFoldPreview(section, [{ ...stock, section, count }], fuelQuantum).chips[0];
  return chip?.unitKey === unitKey ? chip.figure : null;
}

/**
 * Weapons / remote turrets: sustained DPS per chip (burst while a cycle is
 * unknown), aggregate = Σ Dauer-DPS —
 * the same headline figure the concept's fold-peek and expanded row both
 * quote ("837 Dauer-DPS", concept/part-06.html:316 + :324). A salvo's alpha
 * answers "how much does one shot do"; the concept peek answers "how hard
 * does this ship hit over a fight", which is the fire-rate-derived rate.
 */
export function buildWeaponPreview(
  occupants: readonly SummaryOccupant[],
  section: ShipModuleSection = 'weapons',
): FoldPreview {
  const out = empty(section);
  // Sustained DPS when every gun's fire cycle is known (#343, same formula
  // as the KPI band); otherwise the whole peek says Salven-DPS — never a
  // burst number under the Dauer-DPS label.
  const rows = occupants.map((o) => {
    const count = Math.max(1, o.count || 1);
    return { o, count, ...weaponRates(o) };
  });
  const useSustained = rows.some((r) => r.burst != null) && rows.every((r) => r.burst == null || r.sustained != null);
  let sum = 0;
  let known = false;
  for (const r of rows) {
    const dps = useSustained ? r.sustained : r.burst;
    const total = dps != null ? Math.round(dps * r.count * 100) / 100 : null;
    if (total != null) {
      sum += total;
      known = true;
    }
    out.chips.push(chip(r.o, null, total, 'dec', useSustained ? 'codex.equipped.sustainedDps' : 'codex.equipped.burstDps'));
    out.census.slots += r.count;
    out.census.active += r.count;
  }
  out.aggregate = known
    ? aggregateChip(
        useSustained ? 'codex.module.peek.sustainedDpsTotal' : 'codex.module.peek.burstDpsTotal',
        Math.round(sum * 100) / 100,
        'dec',
      )
    : null;
  return out;
}

/** Missiles: damage per rack, aggregate = Σ salvo damage (concept "Salve gesamt"). */
export function buildMissilePreview(occupants: readonly SummaryOccupant[]): FoldPreview {
  return buildAlphaPreview(occupants, 'missiles', 'codex.module.peek.missileTotal');
}

/** Power plants: generated segments, aggregate = the reactor budget. */
export function buildPowerPlantPreview(occupants: readonly SummaryOccupant[]): FoldPreview {
  const out = empty('powerPlants');
  let sum = 0;
  let known = false;
  for (const o of occupants) {
    const draw = occupantDraw(o);
    const value = draw.missing ? null : draw.generateSegments;
    if (value != null && value > 0) {
      sum += value;
      known = true;
    }
    out.chips.push(chip(o, null, value, 'int', 'codex.energy.unit.segments'));
    out.census.slots += draw.count;
    out.census.active += draw.count;
  }
  out.aggregate = known ? aggregateChip('codex.module.peek.budget', sum, 'int') : null;
  return out;
}

/**
 * Coolers: cooling output, aggregate = total cooling capacity. A plain figure,
 * not a rate — the game shows "34", never "34/s" (4263fed1), and the module
 * row's headline quotes this very chip.
 */
export function buildCoolerPreview(occupants: readonly SummaryOccupant[]): FoldPreview {
  const out = empty('coolers');
  let sum = 0;
  let known = false;
  for (const o of occupants) {
    const draw = occupantDraw(o);
    const value = draw.missing ? null : draw.coolantGenerate;
    if (value != null && value > 0) {
      sum += value;
      known = true;
    }
    out.chips.push(chip(o, null, value, 'dec', 'codex.equipped.coolingRate'));
    out.census.slots += draw.count;
    out.census.active += draw.count;
  }
  out.aggregate = known
    ? aggregateChip('codex.module.peek.coolingTotal', Math.round(sum * 100) / 100, 'dec')
    : null;
  return out;
}

/** Quantum drive: jump range per drive, no aggregate (two drives do not add up). */
export function buildQuantumPreview(
  occupants: readonly SummaryOccupant[],
  fuelQuantum?: number | null,
): FoldPreview {
  const out = empty('quantum');
  for (const o of occupants) {
    const count = Math.max(1, o.count || 1);
    // Same derivation as the stats sheet: the ship's quantum tank / this drive's
    // fuel use, in the sheet's unit (the `gm` formatter divides by 1e6). The
    // extract's `jumpRange` is the FLT_MAX sentinel, so it is never read: no
    // tank or requirement means no figure, never an infinity.
    const gm = quantumRangeGm(
      fuelQuantum,
      findStat(statsOf(o.payload), 'quantum', ['params.quantumFuelRequirement', 'quantumFuelRequirement']),
    );
    const range = gm !== null ? gm * 1_000_000 : null;
    out.chips.push(chip(o, null, range, 'gm', 'codex.equipped.jumpRange'));
    out.census.slots += count;
    out.census.active += count;
  }
  return out;
}

/** Everything else: a census chip with no figure — honest, never invented. */
export function buildGenericPreview(
  occupants: readonly SummaryOccupant[],
  section: ShipModuleSection,
): FoldPreview {
  const out = empty(section);
  for (const o of occupants) {
    const count = Math.max(1, o.count || 1);
    out.chips.push(chip(o, null, null, 'int', null));
    out.census.slots += count;
    out.census.active += count;
  }
  return out;
}

/** Dispatch by section kind — the one entry point the layout component calls. */
export function buildFoldPreview(
  section: ShipModuleSection,
  occupants: readonly SummaryOccupant[],
  fuelQuantum?: number | null,
): FoldPreview {
  switch (section) {
    case 'shields':
      return buildShieldPreview(occupants);
    case 'weapons':
    case 'remoteTurrets':
    case 'mannedTurrets':
      return buildWeaponPreview(occupants, section);
    case 'missiles':
      return buildMissilePreview(occupants);
    case 'powerPlants':
      return buildPowerPlantPreview(occupants);
    case 'coolers':
      return buildCoolerPreview(occupants);
    case 'quantum':
      return buildQuantumPreview(occupants, fuelQuantum);
    default:
      return buildGenericPreview(occupants, section);
  }
}
