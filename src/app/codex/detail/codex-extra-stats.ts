// The values extract schema 9 added (Etappe D, contract: data-uploader/docs/codex-stats-d.md): armour
// resistances and carry capacity, ship-shield resistances, weapon fire modes, the mining laser and the
// mining module values. Pure builders: each returns an empty list / null when the payload lacks its keys,
// so a build extracted before schema 9 renders nothing — never a placeholder number.
import { formatNumber, humanizeKey } from '../codex-format';

type Rec = Record<string, unknown>;

/** Damage channels in the game's `DamageInfo` order; a channel CIG adds later sorts after them. */
export const DAMAGE_CHANNEL_ORDER = ['physical', 'energy', 'distortion', 'thermal', 'biochemical', 'stun'] as const;

export const ARMOR_STRUCT = 'SCItemSuitArmorParams';
export const CONTAINER_STRUCT = 'SCItemInventoryContainerComponentParams';
export const SHIELD_STRUCT = 'SCItemShieldGeneratorParams';
export const MODULE_STRUCT = 'EntityComponentAttachableModifierParams';

const ARMOR_KEY = /^resistance\.([A-Za-z0-9_]+)\.(multiplier|threshold)$/;
const SHIELD_KEY = /^(resistance|absorption)\.([A-Za-z0-9_]+)\.(min|max)$/;
const CAPACITY_KEYS = new Set(['capacityScu', 'capacityMicroScu']);
const MINING_PREFIX = 'mining.';

function rec(v: unknown): Rec | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : null;
}
function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function statsOf(payload: unknown): Rec | null {
  return rec(rec(payload)?.['stats']);
}
function channelRank(ch: string): number {
  const i = (DAMAGE_CHANNEL_ORDER as readonly string[]).indexOf(ch);
  return i < 0 ? DAMAGE_CHANNEL_ORDER.length : i;
}
function byChannel<T extends { channel: string }>(rows: T[]): T[] {
  return rows.sort((a, b) => channelRank(a.channel) - channelRank(b.channel) || a.channel.localeCompare(b.channel));
}

/** i18n key of a known channel (`codex.damage.*`), else null — the caller shows the humanized name. */
export function channelLabelKey(ch: string): string | null {
  return (DAMAGE_CHANNEL_ORDER as readonly string[]).includes(ch) ? `codex.damage.${ch}` : null;
}

/** A signed percent figure: "+12", "−30" (a real minus), "0". */
export function signedPct(v: number, decimals = 1): string {
  const s = formatNumber(Math.abs(v), undefined, decimals);
  if (s === '0') return '0';
  return v > 0 ? `+${s}` : `−${s}`;
}

// ── armour ────────────────────────────────────────────────────────────────────

export interface ArmorResistanceRow {
  channel: string;
  /** (1 − multiplier) × 100: the share of the damage the piece stops. Negative = it lets more through. */
  protectionPct: number | null;
  /** Damage points under which a hit does nothing. */
  threshold: number | null;
}

export function armorResistances(payload: unknown): ArmorResistanceRow[] {
  const s = rec(statsOf(payload)?.[ARMOR_STRUCT]);
  if (!s) return [];
  const by = new Map<string, ArmorResistanceRow>();
  for (const [k, v] of Object.entries(s)) {
    const m = ARMOR_KEY.exec(k);
    const n = num(v);
    if (!m || n == null) continue;
    const row = by.get(m[1]) ?? { channel: m[1], protectionPct: null, threshold: null };
    if (m[2] === 'multiplier') row.protectionPct = (1 - n) * 100;
    else row.threshold = n;
    by.set(m[1], row);
  }
  return byChannel([...by.values()]);
}

/** Carry capacity in SCU, or null. `capacityScu` first, `capacityMicroScu` / 1e6 when only that is there. */
export function armorCapacityScu(payload: unknown): number | null {
  const c = rec(statsOf(payload)?.[CONTAINER_STRUCT]);
  if (!c) return null;
  const scu = num(c['capacityScu']);
  if (scu != null) return scu;
  const micro = num(c['capacityMicroScu']);
  return micro != null ? micro / 1_000_000 : null;
}

// ── ship shields ─────────────────────────────────────────────────────────────

export interface ShieldResistanceRow {
  channel: string;
  /** Fractions 0..1 as stored (negative = the shield takes more). */
  resistance: { min: number | null; max: number | null } | null;
  absorption: { min: number | null; max: number | null } | null;
}

export function shieldResistances(payload: unknown): ShieldResistanceRow[] {
  const s = rec(statsOf(payload)?.[SHIELD_STRUCT]);
  if (!s) return [];
  const by = new Map<string, ShieldResistanceRow>();
  for (const [k, v] of Object.entries(s)) {
    const m = SHIELD_KEY.exec(k);
    const n = num(v);
    if (!m || n == null) continue;
    const [, kind, ch, end] = m as unknown as [string, 'resistance' | 'absorption', string, 'min' | 'max'];
    const row = by.get(ch) ?? { channel: ch, resistance: null, absorption: null };
    const band = row[kind] ?? { min: null, max: null };
    band[end] = n;
    row[kind] = band;
    by.set(ch, row);
  }
  return byChannel([...by.values()]);
}

/** A min/max band of fractions as percent text: "20", "−10 … 40". */
export function bandPct(b: { min: number | null; max: number | null }): string {
  const lo = b.min ?? b.max;
  const hi = b.max ?? b.min;
  if (lo == null || hi == null) return '';
  const f = (v: number) => (v < 0 ? `−${formatNumber(Math.abs(v) * 100, undefined, 1)}` : formatNumber(v * 100, undefined, 1));
  return lo === hi ? f(lo) : `${f(lo)} – ${f(hi)}`;
}

/** True when any end of the band is below zero (the shield takes more than the hit). */
export function bandNegative(b: { min: number | null; max: number | null } | null): boolean {
  return !!b && ((b.min ?? 0) < 0 || (b.max ?? 0) < 0);
}

// ── fire modes ───────────────────────────────────────────────────────────────

export interface FireModeView {
  /** `codex.extraStats.fireMode.<mode>` when the mode is known, else null. */
  labelKey: string | null;
  /** The action's own name, the fallback label. */
  name: string;
  charged: boolean;
  fireRate: number | null;
  shotCount: number | null;
  cooldownTime: number | null;
  heatPerShot: number | null;
  pelletCount: number | null;
  spinUpTime: number | null;
}

/** Modes with a label of their own; any other mode shows the action's own name. */
const KNOWN_MODES = new Set(['single', 'burst', 'rapid']);

export function fireModes(payload: unknown): FireModeView[] {
  const list = rec(rec(payload)?.['weaponParams'])?.['fireModes'];
  if (!Array.isArray(list)) return [];
  const out: FireModeView[] = [];
  for (const raw of list) {
    const m = rec(raw);
    if (!m) continue;
    const mode = typeof m['mode'] === 'string' ? m['mode'].toLowerCase() : '';
    const name = typeof m['name'] === 'string' && m['name'].trim() ? m['name'].trim() : mode ? humanizeKey(mode) : '';
    if (!mode && !name) continue;
    out.push({
      labelKey: KNOWN_MODES.has(mode) ? `codex.extraStats.fireMode.${mode}` : null,
      name,
      charged: m['wrapper'] === 'charged',
      fireRate: num(m['fireRate']),
      shotCount: num(m['shotCount']),
      cooldownTime: num(m['cooldownTime']),
      heatPerShot: num(m['heatPerShot']),
      pelletCount: num(m['pelletCount']),
      spinUpTime: num(m['spinUpTime']),
    });
  }
  return out;
}

// ── mining laser and modules ─────────────────────────────────────────────────

export interface MiningValueRow {
  /** Stable id (the payload key). */
  key: string;
  /** `codex.extraStats.mining.<name>` for a known value; null → `label`. */
  labelKey: string | null;
  label: string;
  value: string;
  unit: string;
}

/** Mining values that are not a signed percent modifier: their unit and how they read. */
const MINING_PLAIN: Record<string, { unit: string; pct?: boolean }> = {
  beamPower: { unit: '' },
  extractionPower: { unit: '' },
  optimalRangeM: { unit: 'm' },
  maxRangeM: { unit: 'm' },
  extractionOptimalRangeM: { unit: 'm' },
  extractionMaxRangeM: { unit: 'm' },
  throttleMinimum: { unit: '%', pct: true },
  throttleLerpSpeed: { unit: '' },
};

/** Known modifier names (signed percent) with a label of their own. */
const MINING_MODIFIERS = new Set([
  'laserInstability', 'optimalChargeWindowSize', 'optimalChargeWindowRate', 'catastrophicChargeWindowRate',
  'resistance', 'shatterDamage', 'clusterFactor', 'filter',
]);

/** Reading order of the laser block: power and reach first, then the modifiers. */
const MINING_ORDER = [
  'beamPower', 'optimalRangeM', 'maxRangeM', 'extractionPower', 'extractionOptimalRangeM', 'extractionMaxRangeM',
  'throttleMinimum', 'throttleLerpSpeed', ...MINING_MODIFIERS,
];

function miningRow(key: string, name: string, v: number): MiningValueRow {
  const plain = MINING_PLAIN[name];
  const known = !!plain || MINING_MODIFIERS.has(name);
  const labelKey = known ? `codex.extraStats.mining.${name}` : null;
  const label = humanizeKey(name);
  if (plain) {
    const value = plain.pct ? formatNumber(v * 100, undefined, 1) : formatNumber(v);
    return { key, labelKey, label, value, unit: plain.unit };
  }
  return { key, labelKey, label, value: signedPct(v), unit: '%' };
}

function miningOrder(name: string): number {
  const i = MINING_ORDER.indexOf(name);
  return i < 0 ? MINING_ORDER.length : i;
}

/** Every `mining.*` number of a mining laser's `weaponParams`, in reading order. */
export function miningLaserValues(payload: unknown): MiningValueRow[] {
  const p = rec(rec(payload)?.['weaponParams']);
  if (!p) return [];
  const rows: { name: string; row: MiningValueRow }[] = [];
  for (const [k, v] of Object.entries(p)) {
    const n = num(v);
    if (!k.startsWith(MINING_PREFIX) || n == null) continue;
    const name = k.slice(MINING_PREFIX.length);
    rows.push({ name, row: miningRow(k, name, n) });
  }
  return rows.sort((a, b) => miningOrder(a.name) - miningOrder(b.name) || a.name.localeCompare(b.name)).map((r) => r.row);
}

/** A mining module: its `mining.*` modifiers (signed %), then uses, lifetime and the laser power factor. */
export function miningModuleValues(payload: unknown): MiningValueRow[] {
  const s = rec(statsOf(payload)?.[MODULE_STRUCT]);
  if (!s) return [];
  const mods: { name: string; row: MiningValueRow }[] = [];
  for (const [k, v] of Object.entries(s)) {
    const n = num(v);
    if (!k.startsWith(MINING_PREFIX) || n == null) continue;
    const name = k.slice(MINING_PREFIX.length);
    mods.push({ name, row: miningRow(k, name, n) });
  }
  const out = mods.sort((a, b) => miningOrder(a.name) - miningOrder(b.name) || a.name.localeCompare(b.name)).map((r) => r.row);
  const charges = num(s['charges']);
  if (charges != null) out.push({ key: 'charges', labelKey: 'codex.extraStats.module.charges', label: 'Charges', value: formatNumber(charges), unit: '' });
  const life = num(s['modifierLifetime.lifetime']);
  if (life != null) out.push({ key: 'modifierLifetime.lifetime', labelKey: 'codex.extraStats.module.lifetime', label: 'Lifetime', value: formatNumber(life), unit: 's' });
  const dmg = num(s['weaponStats.damageMultiplier']);
  if (dmg != null) {
    out.push({ key: 'weaponStats.damageMultiplier', labelKey: 'codex.extraStats.mining.beamPower', label: 'Laser power', value: `×${formatNumber(dmg)}`, unit: '' });
  }
  return out;
}

// ── the generic grid: keys the blocks above show are taken out of it ──────────

/** `stats` without the keys the armour / shield blocks render, so the item page does not list them twice. */
export function withoutExtraStatKeys<T extends Record<string, Record<string, unknown>>>(stats: T | undefined): T | undefined {
  if (!stats) return stats;
  const strip = (struct: string, drop: (k: string) => boolean) => {
    const s = stats[struct];
    if (!s) return;
    const kept = Object.fromEntries(Object.entries(s).filter(([k]) => !drop(k)));
    (out as Record<string, Record<string, unknown>>)[struct] = kept;
  };
  const out = { ...stats };
  strip(ARMOR_STRUCT, (k) => ARMOR_KEY.test(k));
  strip(CONTAINER_STRUCT, (k) => CAPACITY_KEYS.has(k));
  strip(SHIELD_STRUCT, (k) => SHIELD_KEY.test(k));
  return out;
}

/** `weaponParams` without the `mining.*` numbers the mining block renders. */
export function withoutMiningKeys<T extends Record<string, unknown>>(params: T | undefined): T | undefined {
  if (!params) return params;
  return Object.fromEntries(Object.entries(params).filter(([k]) => !k.startsWith(MINING_PREFIX))) as T;
}
