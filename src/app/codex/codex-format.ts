// Codex presentation helpers — pure formatting + grouping logic.
// -----------------------------------------------------------------------------
// Framework-free apart from ONE signal: the active number locale (see
// `numberLocale` below). Everything else here is a pure function of its inputs.
//
// The codex payloads are raw datamine output: descriptions carry literal "\n"
// escape sequences, component `stats` are huge struct dumps (mostly engine
// noise + unresolved @LOC_* keys + file paths), numbers include FLT_MAX
// sentinels, and hardpoint port `types` are PascalCase engine identifiers.
//
// Everything here is GENERIC per entity *type* — no per-ship / per-item special
// cases. The detail view composes these into a readable presentation.

import { signal } from '@angular/core';

// ── text ─────────────────────────────────────────────────────────────────────

/**
 * Restore real newlines/tabs from literal escape sequences that survived the
 * extractor's JSON double-encoding. Stored descriptions look like
 * `"Manufacturer: MISC\\nFocus: …"` — i.e. a backslash followed by `n`, which
 * `white-space: pre-wrap` renders verbatim. This turns them into real breaks.
 */
/**
 * A display string that is safe to show: drops unresolved global.ini keys
 * (`@item_Name_…`, `@vehicle_class_…`) and engine placeholders, returning the
 * fallback instead. Used for name/role values that may carry a raw key when the
 * extractor could not resolve a translation.
 */
export function cleanLocaleValue(
  v: string | null | undefined,
  fallback = '',
): string {
  const s = (v ?? '').trim();
  if (!s || s.startsWith('@') || s === '@LOC_EMPTY' || s === '@LOC_PLACEHOLDER') {
    return fallback;
  }
  // Star-Citizen's localization system emits a literal placeholder string for
  // untranslated LOCIDs, e.g. `! GERMAN_(GERMANY) TRANSLATION NOT FOUND FOR
  // LOCID: item_Namexxx !`. That marker ships in the extract as the "localized"
  // value for many items — never show it; fall back to a humanized class name.
  if (/translation not found/i.test(s)) {
    return fallback;
  }
  return s;
}

// Suffixes carried by raw class names that add no value to a display title.
const CLASSNAME_SUFFIX = /(_SCItem|_PU|_AI|_NT)+$/i;

/**
 * Turn a raw entity class name into a readable title, for entities that ship no
 * localized name (much SC ammunition, some un-catalogued loadout items). Keeps
 * the manufacturer/size tokens but un-snake-cases and spaces them, so
 * `AMRS_LaserCannon_S3_AMMO` → `AMRS Laser Cannon S3 AMMO` instead of leaking
 * the raw slug as the heading. Generic — no per-entity rules.
 */
export function humanizeClassName(className: string | null | undefined): string {
  const raw = (className ?? '').trim();
  if (!raw) return '';
  return raw
    .replace(CLASSNAME_SUFFIX, '')
    .split('_')
    .filter(Boolean)
    // split camelCase words ("LaserCannon" → "Laser Cannon") but keep size/grade
    // tokens like "S3"/"S01" intact (no letter↔digit split).
    .map((tok) => tok.replace(/([a-z])([A-Z])/g, '$1 $2'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim() || raw;
}

// A raw engine identifier leaking in as a "name": snake_case, no spaces
// (`RELAY_3slot`, `Vehicle_Screen_MFD`, `QDRV_WETK_S04_Idris_TEMP`).
const RAW_IDENTIFIER = /^[A-Za-z0-9-]+(?:_[A-Za-z0-9-]+)+$/;
// Build-pipeline tokens that say nothing to a pilot.
const RAW_NAME_NOISE = new Set(['scitem', 'temp', 'template']);

/**
 * The name to SHOW for a fitted item. A localized name passes through
 * untouched; an item the extract carries no name for arrives as its raw class
 * name and is humanized here (`Radar_Display_Screen_Template` →
 * `Radar Display Screen`) instead of leaking the identifier into the UI.
 */
export function displayItemName(name: string | null | undefined): string {
  const raw = (name ?? '').trim();
  if (!raw || !RAW_IDENTIFIER.test(raw)) return raw;
  const kept = raw.split('_').filter((tok) => tok && !RAW_NAME_NOISE.has(tok.toLowerCase()));
  return humanizeClassName(kept.join('_')) || humanizeClassName(raw);
}

/**
 * Human label for a raw CIG blueprint category (`codex_blueprints.category`).
 *
 * The extractor stores CIG's own PascalCase bucket names — `FPSArmours`,
 * `VehicleComponentS1`, `MissionItem`. They are open-ended (a patch can add a
 * bucket), so translations are best-effort and this is the fallback: never leak
 * a raw i18n key or slug into the UI.
 *
 * Kept separate from `humanizeClassName` on purpose: this splits acronym
 * boundaries (`FPSArmours` → `FPS Armours`), which would mangle entity class
 * names elsewhere.
 */
export function humanizeBlueprintCategory(raw: string | null | undefined): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  return (
    s
      // "VehicleComponent" → "Vehicle Component"
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      // "FPSArmours" → "FPS Armours" (acronym followed by a word)
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .replace(/\s+/g, ' ')
      .trim() || s
  );
}

/**
 * Display name for a blueprint class.
 *
 * Only 1 of ~1600 blueprints carries a `name_localized`, so the class name IS
 * the label in practice — and every one of them starts with `BP_CRAFT_`, which
 * is pure noise repeated on every card. Strip it, then humanize what is left
 * (the crafted item's class): `BP_CRAFT_APAR_MassDriver_S2` → `APAR Mass Driver S2`.
 */
export function humanizeBlueprintName(className: string | null | undefined): string {
  const raw = (className ?? '').trim();
  if (!raw) return '';
  return humanizeClassName(raw.replace(/^BP_CRAFT_/i, '')) || humanizeClassName(raw);
}

export function unescapeText(s: string | null | undefined): string {
  if (!s) return '';
  return s
    .replace(/\r\n/g, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\\t/g, '\t')
    .replace(/[ \t]+\n/g, '\n') // trim trailing spaces before a break
    .trim();
}

// Acronyms that should stay upper-cased when humanizing identifiers.
const ACRONYMS = new Set([
  'SCM', 'HP', 'EM', 'IR', 'QD', 'QT', 'UI', 'AI', 'ID', 'FPS', 'PU', 'NT',
  'ATC', 'GUID', 'SCU', 'RGB',
]);

// Struct-name wrappers stripped before humanizing a component-stats group title.
// Only a wrapper that is followed by the next PascalCase word counts: a port or
// key that merely starts with the letter ("Screen_Right_Top", "Size") keeps it
// ("Creen Right Top" leaked into the Holotable ports list).
const STRUCT_NOISE = /^(SCItem|EntityComponent|Item|InteriorMap|SSC|SC|S)(?=[A-Z])/;

/**
 * Turn an engine identifier (`MaxShieldHealth`, `scmSpeed`, `jump_range`,
 * `SCItemShieldGeneratorParams`) into a human label
 * (`Max Shield Health`, `SCM Speed`, `Jump Range`, `Shield Generator`).
 */
export function humanizeKey(raw: string): string {
  if (!raw) return '';
  // A nested payload key (`regen.maxRegenPerSec`) reads as "Regen · Max Regen
  // Per Sec", never as a dotted token ("REGEN.MAX REGEN PER SEC").
  if (raw.includes('.')) {
    return raw.split('.').filter(Boolean).map(humanizeKey).join(' · ');
  }
  return humanizeKeyLegacy(raw);
}

/** The label as it read before the dotted-key split: the ship page's component popup keeps it. */
function humanizeKeyLegacy(raw: string): string {
  if (!raw) return '';
  let s = raw.replace(/Params$/, '').replace(/Component$/, '');
  if (STRUCT_NOISE.test(s) && s.length > 3) s = s.replace(STRUCT_NOISE, '');
  s = s
    .replace(/_/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .trim();
  return s
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const up = w.toUpperCase();
      if (ACRONYMS.has(up)) return up;
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

// ── numbers / value filtering ─────────────────────────────────────────────────

// Floats at/above this are FLT_MAX-style sentinels ("unset" / "infinite").
const SENTINEL = 1e12;

/** The BCP-47 tag every codex number renders in until the app says otherwise. */
const DEFAULT_NUMBER_LOCALE = 'en';

/**
 * The locale codex numbers are grouped in. A signal, not a plain variable, so a
 * language switch invalidates every `computed()` that formats a figure — the
 * ship page derives most of its read-outs that way, and a plain variable would
 * leave them showing the previous locale until some unrelated input changed.
 *
 * Fed by `CodexNumberLocaleService` (`codex-number-locale.ts`) from
 * `LocaleService.intlLocale()`; nothing else may write it.
 */
const numberLocale = signal<string>(DEFAULT_NUMBER_LOCALE);

/** Point every subsequent {@link formatNumber} at this BCP-47 tag. */
export function setNumberLocale(tag: string | null | undefined): void {
  numberLocale.set((tag ?? '').trim() || DEFAULT_NUMBER_LOCALE);
}

/** The tag {@link formatNumber} currently groups in — for tests and read-outs. */
export function activeNumberLocale(): string {
  return numberLocale();
}

interface NumberSeparators {
  group: string;
  decimal: string;
}

const SEPARATOR_CACHE = new Map<string, NumberSeparators>();

/**
 * The group/decimal characters a locale uses, ASKED OF `Intl` rather than
 * hardcoded — "German is a dot" is a table nobody should maintain here.
 *
 * Only the two CHARACTERS come from Intl; the grouping and rounding below stay
 * hand-rolled. That is deliberate: `toLocaleString` was dropped from this file
 * once before because, depending on locale-data load order, it emitted German
 * separators for an explicit `'en-US'`. Reading `formatToParts` of a known
 * sample and doing the grouping ourselves keeps that failure impossible while
 * still never naming a separator in code.
 */
function separatorsFor(locale: string): NumberSeparators {
  const cached = SEPARATOR_CACHE.get(locale);
  if (cached) return cached;
  let seps: NumberSeparators = { group: ',', decimal: '.' };
  try {
    const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
    const group = parts.find((p) => p.type === 'group')?.value;
    const decimal = parts.find((p) => p.type === 'decimal')?.value;
    if (group && decimal) seps = { group, decimal };
  } catch {
    /* no Intl data for this tag — the en fallback above still renders. */
  }
  SEPARATOR_CACHE.set(locale, seps);
  return seps;
}

/**
 * Format a numeric stat: grouped thousands, up to `maxDecimals` decimals (2
 * unless a caller needs finer; trailing zeros trimmed), FLT_MAX → ∞.
 *
 * Locale-aware since feedback dbdb2ffe (*"wir sind Deutsche also Deutsches
 * Format außer ich englische Sprache eingestellt"*): the separators come from
 * the active UI locale, so the same figure reads `1,636.88` in English and
 * `1.636,88` in German. The rounding and the grouping RULE are unchanged — only
 * the two characters differ — so nothing that compared these strings before
 * behaves differently while the locale stays English.
 */
export function formatNumber(
  v: number,
  locale: string = numberLocale(),
  maxDecimals = 2,
): string {
  if (!Number.isFinite(v) || Math.abs(v) >= SENTINEL) return '∞';
  const { group, decimal } = separatorsFor(locale);
  const scale = 10 ** maxDecimals;
  const rounded = Math.round(v * scale) / scale;
  const neg = rounded < 0;
  const abs = Math.abs(rounded);
  const intPart = Math.trunc(abs);
  const frac = Math.round((abs - intPart) * scale); // 0..scale-1
  const grouped = String(intPart).replace(/\B(?=(\d{3})+(?!\d))/g, group);
  let out = grouped;
  if (frac > 0) {
    // Full width first, then drop trailing zeros: 5 → "05", 20 → "2".
    const fracStr = String(frac).padStart(maxDecimals, '0').replace(/0+$/, '');
    out = `${grouped}${decimal}${fracStr}`;
  }
  return neg ? `-${out}` : out;
}

const PATH_LIKE = /[\\/]|\.(xml|mtl|svg|dds|cga|json)$/i;
const GUID_LIKE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Whether a raw payload value is worth showing to a human. Filters out nulls,
 * empties, unresolved localisation keys (`@LOC_EMPTY`, `@…`), file paths,
 * GUIDs, and engine-internal `_Type_`-style markers.
 */
export function isMeaningfulValue(v: unknown): v is string | number {
  if (v == null) return false;
  if (typeof v === 'boolean') return false; // config flags — not user-facing stats
  if (typeof v === 'number') return Number.isFinite(v) && Math.abs(v) < SENTINEL;
  if (typeof v === 'string') {
    const s = v.trim();
    if (!s) return false;
    if (s.startsWith('@')) return false;
    if (s === 'None' || s === 'Unknown') return false;
    if (s.startsWith('_PointsTo_')) return false; // a link inside the game record
    if (PATH_LIKE.test(s)) return false;
    if (GUID_LIKE.test(s)) return false;
    return true;
  }
  return false;
}

/** Render a meaningful scalar (number → formatted, string → as-is). */
export function formatValue(v: string | number): string {
  return typeof v === 'number' ? formatNumber(v) : String(v);
}

// ── component stats curation ──────────────────────────────────────────────────

export interface StatRow {
  key: string;
  value: string;
  unit?: string;
  /** The number behind `value` (in `unit`), for ranking: the text is grouped in the UI language. */
  raw?: number;
}

/** The number a payload scalar stands for: a number as it is, a plain numeric string ("12.5") parsed. */
function rawNumber(v: unknown): number | undefined {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < SENTINEL ? n : undefined;
}

// Conservative unit lookup, keyed by the lower-cased raw field name (after a
// trailing `Params` strip). Only fields whose unit is unambiguous are mapped —
// a wrong unit is worse than none, so anything uncertain stays unitless.
const UNIT_MAP: Record<string, string> = {
  health: 'HP',
  maxshieldhealth: 'HP',
  maxshieldregen: 'HP/s',
  scmspeed: 'm/s',
  maxspeed: 'm/s',
  boostspeed: 'm/s',
  muzzlevelocity: 'm/s',
  projectilespeed: 'm/s',
  speed: 'm/s',
  firerate: 'rpm',
  roundsperminute: 'rpm',
  rpm: 'rpm',
  lifetime: 's',
};

/** Units added by the item/component page fix; the ship page's popup keeps the table above only. */
const EXTRA_UNIT_MAP: Record<string, string> = {
  engagespeed: 'm/s',
  spooluptime: 's',
  cooldowntime: 's',
  calibrationdelayinseconds: 's',
  interdictioneffecttime: 's',
  disconnectrange: 'm',
  damagedregendelay: 's',
  downedregendelay: 's',
  maxstuntime: 's',
  minstuntime: 's',
};

/** Units of fields whose leaf name alone is ambiguous ("Max Resistance"), keyed by the lower-cased dotted tail. */
const PATH_UNIT_MAP: Record<string, string> = {
  'temperatureresistance.maxresistance': '°C',
  'temperatureresistance.minresistance': '°C',
};

/**
 * Fields the engine stores in one unit and players read in another: the quantum
 * drive's `driveSpeed` is metres per second (259,054,496 on an Atlas) but every
 * tool and the ship page show kilometres per second.
 */
const SCALED_FIELDS: Record<string, { divisor: number; unit: string }> = {
  drivespeed: { divisor: 1000, unit: 'km/s' },
};

/** The last segment of a (possibly dotted `params.driveSpeed`) payload field name, lower-cased. */
function fieldLeaf(raw: string): string {
  const i = raw.lastIndexOf('.');
  return (i >= 0 ? raw.slice(i + 1) : raw).toLowerCase().replace(/params$/, '');
}

/**
 * Unit string for a known engine field, or undefined. A nested field
 * (`params.spoolUpTime`) is looked up by its leaf — the extractor flattens a
 * struct into dotted keys, so the full path never matches the table.
 */
export function unitForField(raw: string): string | undefined {
  const leaf = fieldLeaf(raw);
  return SCALED_FIELDS[leaf]?.unit ?? PATH_UNIT_MAP[raw.toLowerCase().split('.').slice(-2).join('.')] ?? EXTRA_UNIT_MAP[leaf] ?? UNIT_MAP[leaf];
}

/** The unit lookup the ship page's popup has always used: whole key, original table. */
function legacyUnitForField(raw: string): string | undefined {
  return UNIT_MAP[raw.toLowerCase().replace(/params$/, '')];
}

/** Decimals a stat shows: tiny values (a quantum fuel rate of 0.0075) keep their significant places. */
function statDecimals(v: number): number {
  const a = Math.abs(v);
  return a > 0 && a < 0.1 ? 4 : 2;
}

/** One display row for a raw field/value pair: scaled to the unit players read, unit attached. */
export function statRowFor(raw: string, v: string | number, improved = true): StatRow {
  if (!improved) return { key: humanizeKeyLegacy(raw), value: formatValue(v), unit: legacyUnitForField(raw), raw: rawNumber(v) };
  const scale = typeof v === 'number' ? SCALED_FIELDS[fieldLeaf(raw)] : undefined;
  const n = scale && typeof v === 'number' ? v / scale.divisor : v;
  return {
    key: humanizeKey(raw),
    value: typeof n === 'number' ? formatNumber(n, undefined, statDecimals(n)) : String(n),
    unit: unitForField(raw),
    raw: rawNumber(n),
  };
}

// Struct names inside component `stats` that carry genuinely useful, kind-
// specific performance numbers. Everything else (purchasable params, signature
// system, fire igniter, scan data, interior visibility, …) is engine noise.
const USEFUL_STAT_STRUCT = /^SCItem.*Params$/;
const HEALTH_STRUCT = 'SHealthComponentParams';
const DISTORTION_STRUCT = 'SDistortionParams';

// Field names to drop even inside an otherwise-useful struct.
const FIELD_BLACKLIST = new Set([
  'tracePoint',
  'ReservePoolInitialHealthRatio',
  'ReservePoolMaxHealthRatio',
  'ReservePoolRegenRateRatio',
  'ElectricalChargeDamageResistance',
]);

// Word tokens that mark a field as presentation/engine metadata rather than a
// user-facing stat — dropped regardless of value. Matched per camelCase /
// underscore word so "geometryTags", "displayThumbnail", "UIIconType" all hit
// while real stats ("muzzleVelocity", "MaxShieldHealth") pass through.
const NOISE_WORDS = new Set([
  'geometry', 'audio', 'visual', 'animation', 'anim', 'particle', 'material',
  'mesh', 'texture', 'icon', 'sound', 'tag', 'tags', 'record', 'helper',
  'namespace', 'template', 'thumbnail', 'tooltip', 'binding', 'display', 'ui',
]);

/** Lower-cased word tokens of an engine identifier (camelCase + underscores). */
function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

/** Whether a field name is engine/presentation metadata rather than a stat. */
export function isNoiseKey(key: string): boolean {
  return keyWords(key).some((w) => NOISE_WORDS.has(w));
}

const RESOURCE_STRUCT = 'ItemResourceComponentParams';
const RESOURCE_ROWS: readonly (readonly [string, string])[] = [
  ['online.power.generateSegments', 'Power Output'],
  ['online.power.consumeSegments', 'Power Draw'],
  ['online.coolant.generate', 'Cooling Rate'],
  ['online.em.nominal', 'EM Signature On'],
  ['online.ir.nominal', 'IR Signature On'],
];

/** A `online.em.nominal`-style value out of a stats struct that stores it flat-dotted or nested. */
function resourceValue(struct: Record<string, unknown>, path: string): unknown {
  if (path in struct) return struct[path];
  let cur: unknown = struct;
  for (const seg of path.split('.')) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

/**
 * Curate a component's heterogeneous `stats` map down to the rows that matter,
 * generically: the kind-specific `SCItem<Kind>Params` struct, plus Health and
 * Distortion capacity. Returns humanized, formatted rows — no per-kind hardcode.
 */
export function curateComponentStats(
  stats: Record<string, Record<string, unknown>> | undefined,
  opts: { resource?: boolean; improved?: boolean } = {},
): StatRow[] {
  if (!stats) return [];
  const rows: StatRow[] = [];
  const pushStruct = (struct: Record<string, unknown> | undefined) => {
    if (!struct) return;
    for (const [k, v] of Object.entries(struct)) {
      if (FIELD_BLACKLIST.has(k) || isNoiseKey(k)) continue;
      if (!isMeaningfulValue(v)) continue;
      rows.push(statRowFor(k, v, opts.improved === true));
    }
  };

  for (const [name, struct] of Object.entries(stats)) {
    if (USEFUL_STAT_STRUCT.test(name)) pushStruct(struct as Record<string, unknown>);
  }
  // Always surface durability + distortion capacity when present.
  const health = stats[HEALTH_STRUCT]?.['Health'];
  if (isMeaningfulValue(health)) rows.push({ key: 'Health', value: formatValue(health), unit: 'HP', raw: rawNumber(health) });
  const distMax = stats[DISTORTION_STRUCT]?.['Maximum'];
  if (isMeaningfulValue(distMax))
    rows.push({ key: 'Distortion capacity', value: formatValue(distMax), raw: rawNumber(distMax) });

  // Resource-network read-outs: what a power plant delivers, what a cooler removes, what
  // an item draws and how loud it is. They sit in ItemResourceComponentParams, which is
  // not an SCItem*Params struct, so the loop above never saw them — a power plant page
  // listed only its hit points.
  // Opt-in: only the standalone component page asks for them; the ship page's component
  // popup shares this function and keeps its own set.
  const res = opts.resource ? stats[RESOURCE_STRUCT] : undefined;
  if (res) {
    for (const [path, label] of RESOURCE_ROWS) {
      const v = resourceValue(res, path);
      if (isMeaningfulValue(v) && (typeof v !== 'number' || v !== 0 || label.endsWith('Signature On'))) {
        rows.push({ key: label, value: formatValue(v), raw: rawNumber(v) });
      }
    }
  }
  // De-dup by label (some structs repeat e.g. Health), keep first.
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
}

/** Generic filtered rows for any flat scalar record (weaponParams, ammo raw). */
export function meaningfulRows(
  obj: Record<string, unknown> | undefined,
  opts: { improved?: boolean } = {},
): StatRow[] {
  if (!obj) return [];
  const rows: StatRow[] = [];
  for (const [k, v] of Object.entries(obj)) {
    if (isNoiseKey(k)) continue;
    if (!isMeaningfulValue(v)) continue;
    rows.push(statRowFor(k, v, opts.improved === true));
  }
  return rows;
}

// ── ammunition damage (with raw fallback) ─────────────────────────────────────

export interface DamageRow {
  channel: string; // i18n suffix: physical/energy/distortion/thermal/biochemical/stun
  value: number;
}

const DAMAGE_CHANNELS = [
  'physical', 'energy', 'distortion', 'thermal', 'biochemical', 'stun',
] as const;

/**
 * Pull per-channel impact damage from the ammo payload. Prefers the promoted
 * `impactDamage` set; falls back to the nested
 * `raw.projectileParams.damage.Damage<Channel>` the extractor leaves intact.
 */
export function ammoDamage(payload: unknown): DamageRow[] {
  const p = payload as
    | {
        impactDamage?: Record<string, number | null> | null;
        raw?: { projectileParams?: { damage?: Record<string, number> } };
      }
    | undefined;
  const out: DamageRow[] = [];
  const direct = p?.impactDamage ?? null;
  const nested = p?.raw?.projectileParams?.damage ?? null;
  for (const ch of DAMAGE_CHANNELS) {
    const cap = ch.charAt(0).toUpperCase() + ch.slice(1);
    const v =
      (direct?.[ch] as number | null | undefined) ??
      (nested?.['Damage' + cap] as number | undefined);
    if (typeof v === 'number' && v > 0) out.push({ channel: ch, value: v });
  }
  return out;
}

// ── hardpoint / loadout categorisation ────────────────────────────────────────

export type HardpointCategory =
  | 'weapons'
  | 'missiles'
  | 'power'
  | 'propulsion'
  | 'defense'
  | 'avionics'
  | 'cargo'
  | 'systems'
  | 'other';

// Display order of categories in the hardpoints / loadout sections.
export const HARDPOINT_CATEGORY_ORDER: HardpointCategory[] = [
  'weapons', 'missiles', 'defense', 'power', 'propulsion',
  'avionics', 'cargo', 'systems', 'other',
];

// Port `type` (PascalCase engine id) → category. First recognised type wins.
const TYPE_CATEGORY: Record<string, HardpointCategory> = {
  WeaponGun: 'weapons', WeaponMount: 'weapons', WeaponAttachment: 'weapons',
  WeaponDefensive: 'weapons', Turret: 'weapons', TurretBase: 'weapons',
  Gun: 'weapons', ToolArm: 'weapons', TractorBeam: 'weapons',
  Missile: 'missiles', MissileLauncher: 'missiles', MissileController: 'missiles',
  BombLauncher: 'missiles', GroundVehicleMissileLauncher: 'missiles',
  PowerPlant: 'power', EnergyController: 'power', Battery: 'power',
  CapacitorAssignmentController: 'power',
  MainThruster: 'propulsion', ManneuverThruster: 'propulsion', Thruster: 'propulsion',
  JumpDrive: 'propulsion', QuantumDrive: 'propulsion', QuantumFuelTank: 'propulsion',
  QuantumInterdictionGenerator: 'propulsion', FuelTank: 'propulsion',
  FuelIntake: 'propulsion', ExternalFuelTank: 'propulsion', FuelController: 'propulsion',
  Shield: 'defense', ShieldController: 'defense', Armor: 'defense',
  Cooler: 'defense', CoolerController: 'defense',
  Radar: 'avionics', Scanner: 'avionics', Ping: 'avionics', Relay: 'avionics',
  CommsController: 'avionics', FlightController: 'avionics', AIModule: 'avionics',
  TargetSelector: 'avionics', MiningModifier: 'avionics', SalvageModifier: 'avionics',
  Cargo: 'cargo', CargoGrid: 'cargo', Container: 'cargo',
  SalvageInternalStorage: 'cargo', SalvageFillerStation: 'cargo', SalvageHead: 'cargo',
  LifeSupportGenerator: 'systems', LifeSupportTank: 'systems', GravityGenerator: 'systems',
  Door: 'systems', DoorController: 'systems', LandingSystem: 'systems',
  AirTrafficController: 'systems', DockingCollar: 'systems', SelfDestruct: 'systems',
  LightController: 'systems',
};

// Port names that must NOT be read by the generic keyword rules below, because
// the generic rules put them in the wrong cluster and make the ship look armed
// with things that cannot shoot:
//   * `hardpoint_controller_weapon` installs `Controller_Weapon` — an avionics
//     module that assigns fire groups, not a gun mount. Every `controller_*`
//     port is such a module, so they all cluster under avionics instead of
//     being scattered across weapons / defense / power by what they control.
//   * `hardpoint_weapon_rack_*` is the interior rack that stores the crew's
//     personal FPS weapons — furniture, not ship armament.
// Checked before the accepted-`types` lookup so a ship's structural ports and
// its loadout entries always land in the same cluster.
const PORT_NAME_OVERRIDES: [RegExp, HardpointCategory][] = [
  [/weapon_?rack/i, 'systems'],
  [/(^|_)controller(_|$)/i, 'avionics'],
];

// Fallback: classify by keywords in the port NAME (loadout has no `types`).
const NAME_KEYWORDS: [RegExp, HardpointCategory][] = [
  [/weapon|gun|turret|gimbal|mount|tractor/i, 'weapons'],
  [/missile|bomb|rocket|countermeasure|cml/i, 'missiles'],
  [/shield|armor|cooler/i, 'defense'],
  [/power_?plant|battery|capacitor|energy/i, 'power'],
  [/thruster|quantum|fuel|jump|maneuver|mav_/i, 'propulsion'],
  [/radar|scanner|ping|relay|comm|avionic|flight|salvage|mining|ifcs/i, 'avionics'],
  [/cargo|container|storage/i, 'cargo'],
  [/seat|door|light|life|grav|landing|dock|atc|self_?destruct|ladder|interior|room/i, 'systems'],
];

/**
 * Classify a hardpoint: explicit port-name overrides first (see
 * PORT_NAME_OVERRIDES), then its accepted types, then name keywords.
 */
export function categorizePort(types: string[], portName: string | null): HardpointCategory {
  if (portName) {
    for (const [re, cat] of PORT_NAME_OVERRIDES) if (re.test(portName)) return cat;
  }
  for (const t of types) {
    const c = TYPE_CATEGORY[t];
    if (c) return c;
  }
  if (portName) {
    for (const [re, cat] of NAME_KEYWORDS) if (re.test(portName)) return cat;
  }
  return 'other';
}

/** Human label for a single accepted-type token. */
export function humanizePortType(t: string): string {
  return humanizeKey(t);
}

// ── compare table ─────────────────────────────────────────────────────────────

// One comparable attribute of an entity. `id` is the stable union/order key;
// `labelKey` is an i18n key (resolved by the component) or `label` is a literal
// (already-humanized) stat name. Exactly one of labelKey/label is set.
// `group` buckets the row for the purpose-grouped compare surface: 'identity'
// for who/what attributes, otherwise a StatPurpose.
export interface CompareAttr {
  id: string;
  labelKey?: string;
  label?: string;
  value: string;
  /** The number behind `value`; ranking reads it, a row without one is read from its text. */
  raw?: number;
  group?: string;
}

// Minimal entity shape the compare collector needs (subset of CodexDetail).
export interface CompareEntityInput {
  kind: string;
  payload: unknown;
  row: Record<string, unknown>;
  ports: { types: string[]; portName: string | null }[];
}

/** A stat row's cell text. Tiny numbers keep their places: two fuel rates of 0.0075 and 0.012 are not both "0.01". */
function compareText(r: StatRow): string {
  const text = r.raw != null && statDecimals(r.raw) > 2 ? formatNumber(r.raw, undefined, statDecimals(r.raw)) : r.value;
  return r.unit ? `${text} ${r.unit}` : text;
}

/**
 * Collect an entity's comparable attributes for the side-by-side table, in a
 * stable display order. Generic per entity TYPE — reuses the same curation as
 * the detail view (curated component stats, filtered weapon params, ammo damage,
 * port summary) so the comparison matches what the detail page shows.
 */
export function collectCompareAttributes(
  e: CompareEntityInput,
  lang: 'de' | 'en' = 'en',
): CompareAttr[] {
  const out: CompareAttr[] = [];
  const row = e.row;
  const add = (id: string, labelKey: string, value: unknown, group = 'identity', raw?: number) => {
    if (value == null || value === '') return;
    out.push({ id, labelKey, value: String(value), raw, group });
  };

  // Common identity attributes (same id across kinds → they align in the table).
  // Manufacturer follows the data language with EN fallback instead of the
  // former hardcoded `.en` (#50). Inline distinct-pick — no service import here.
  const mfrName = (e.payload as { manufacturer?: { name?: { de?: string; en?: string } } } | undefined)
    ?.manufacturer?.name;
  const cleanStr = (v?: string): string => {
    const s = (v ?? '').trim();
    return s && !s.startsWith('@') ? s : '';
  };
  const mfr =
    (lang === 'de' ? cleanStr(mfrName?.de) : '') ||
    cleanStr(mfrName?.en) ||
    cleanLocaleValue(row['manufacturer_code'] as string);
  add('manufacturer', 'codex.detail.manufacturer', mfr);
  if (row['size'] != null) add('size', 'codex.detail.size', 'S' + row['size'], 'identity', rawNumber(row['size']));
  add('grade', 'codex.detail.grade', row['grade']);

  if (e.kind === 'ship') {
    add('crew', 'codex.detail.crew', row['crew_size'], 'identity', rawNumber(row['crew_size']));
    const dim = (e.payload as { dimensions?: { length: number; width: number; height: number } } | undefined)
      ?.dimensions;
    if (dim && (dim.length || dim.width || dim.height)) {
      add('dimensions', 'codex.detail.dimensions',
        `${formatNumber(dim.length)} × ${formatNumber(dim.width)} × ${formatNumber(dim.height)} m`);
    }
    for (const s of summarizePorts(e.ports)) {
      out.push({
        id: 'hp_' + s.category, labelKey: 'codex.portCategory.' + s.category,
        value: String(s.count), raw: s.count, group: 'identity',
      });
    }
  } else if (e.kind === 'weapon') {
    const wc = row['weapon_class'];
    if (typeof wc === 'string')
      out.push({ id: 'weaponClass', labelKey: 'codex.detail.weaponClass', value: wc, group: 'identity' });
    for (const r of meaningfulRows((e.payload as { weaponParams?: Record<string, unknown> } | undefined)?.weaponParams)) {
      out.push({
        id: 'wp_' + r.key, label: r.key, value: compareText(r), raw: r.raw,
        group: classifyStatPurpose(r.key, r.unit),
      });
    }
  } else if (e.kind === 'component') {
    const ck = row['kind'];
    if (typeof ck === 'string')
      out.push({ id: 'componentKind', labelKey: 'codex.detail.componentKind', value: ck, group: 'identity' });
    for (const r of curateComponentStats(
      (e.payload as { stats?: Record<string, Record<string, unknown>> } | undefined)?.stats)) {
      out.push({
        id: 'cs_' + r.key, label: r.key, value: compareText(r), raw: r.raw,
        group: classifyStatPurpose(r.key, r.unit),
      });
    }
  } else if (e.kind === 'ammunition') {
    const speed = row['speed'];
    if (typeof speed === 'number' && speed > 0)
      add('speed', 'codex.detail.speed', formatNumber(speed) + ' m/s', 'mobility', speed);
    for (const d of ammoDamage(e.payload)) {
      out.push({
        id: 'dmg_' + d.channel, labelKey: 'codex.damage.' + d.channel,
        value: formatNumber(d.value), raw: d.value, group: 'offense',
      });
    }
  }
  return out;
}

export interface CompareColumn {
  key: string;
  name: string;
  kind: string;
  className: string;
}
export interface CompareTableRow {
  id: string;
  labelKey?: string;
  label?: string;
  group?: string; // 'identity' | StatPurpose — purpose bucket for grouped rendering
  values: (string | null)[]; // one cell per column, null = N/A
  // UC-05: per-cell rank when the row is numerically comparable across ≥2
  // columns — 'best' = highest value, 'worst' = lowest. null = not ranked.
  highlight: ('best' | 'worst' | null)[];
  /** true: a smaller value is the better one (recoil, delay, mass...), so 'best' sits on the lowest cell. */
  lowerBetter?: boolean;
  // Delta bar: cell value as % of the row maximum (only when the row is
  // ranked, i.e. ≥2 numeric values with a real spread). null = no bar.
  barPct: (number | null)[];
}

/**
 * Build a unified compare table from per-entity attribute lists. Rows are the
 * ordered union of attribute ids (first-seen order across columns); each cell
 * is the entity's value for that id, or null when it has none.
 */
export function buildCompareTable(
  columns: CompareColumn[],
  perEntity: CompareAttr[][],
): CompareTableRow[] {
  const order: string[] = [];
  const meta = new Map<string, { labelKey?: string; label?: string; group?: string }>();
  for (const attrs of perEntity) {
    for (const a of attrs) {
      if (!meta.has(a.id)) {
        meta.set(a.id, { labelKey: a.labelKey, label: a.label, group: a.group });
        order.push(a.id);
      }
    }
  }
  return order.map((id) => {
    const m = meta.get(id)!;
    const cells = perEntity.map((attrs) => attrs.find((a) => a.id === id));
    const values = cells.map((a) => a?.value ?? null);
    const nums = cells.map((a) => (a ? (a.raw ?? compareNumber(a.value)) : null));
    const lower = isLowerBetterStat(id, m.label);
    return {
      id, labelKey: m.labelKey, label: m.label, group: m.group,
      values, highlight: rankRow(values, nums, lower), lowerBetter: lower, barPct: rowBars(values, nums),
    };
  });
}

/**
 * Group compare rows by their purpose bucket, in stable display order
 * ('identity' first, then the StatPurpose order). Rows without a group land
 * in 'general'. Same bucket order as the detail view — the compare surface
 * reads with the same structure the user just learned.
 */
export function groupCompareRows(
  rows: CompareTableRow[],
): { group: string; rows: CompareTableRow[] }[] {
  const order = ['identity', ...STAT_PURPOSE_ORDER];
  const buckets = new Map<string, CompareTableRow[]>();
  for (const row of rows) {
    const g = row.group && order.includes(row.group) ? row.group : 'general';
    (buckets.get(g) ?? buckets.set(g, []).get(g)!).push(row);
  }
  return order.filter((g) => buckets.has(g)).map((g) => ({ group: g, rows: buckets.get(g)! }));
}

/**
 * Whether a compare row actually differentiates the columns — used by the
 * "differences only" toggle. A row differs when it has ≥2 distinct cell
 * values (null counts as a value: present-vs-absent IS a difference).
 */
export function rowHasDifferences(row: CompareTableRow): boolean {
  return new Set(row.values).size > 1;
}

/**
 * Parse a single comparable number out of a formatted cell, or null: the
 * fallback for a row that carries no `raw` number. Reads the separators of the
 * active number locale ("1.500 HP" is 1500 in German) and a leading minus.
 * Rejects multi-number strings (e.g. dimensions "12 × 8 × 4 m") and ∞ sentinels
 * so they are never ranked; accepts a leading size prefix ("S3" → 3) and unit
 * suffix ("1,196 m/s" → 1196).
 */
function compareNumber(v: string): number | null {
  const { group, decimal } = separatorsFor(numberLocale());
  const [g, d] = [group, decimal].map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const nums = v.match(new RegExp(`(?:(?<![\\w)])[-−])?(?:\\d{1,3}(?:${g}\\d{3})+(?!\\d)|\\d+)(?:${d}\\d+)?`, 'g'));
  if (!nums || nums.length !== 1) return null;
  const n = Number(nums[0].split(group).join('').replace(decimal, '.').replace('−', '-'));
  return Number.isFinite(n) ? n : null;
}

/** The lowest and highest number of a row, or null when it has no spread a reader can see. */
function rowSpread(values: (string | null)[], nums: (number | null)[]): { min: number; max: number } | null {
  const valid = nums.filter((n): n is number => n != null);
  if (valid.length < 2) return null;
  const max = Math.max(...valid);
  const min = Math.min(...valid);
  // Two numbers that differ only behind the rounding print the same text: no winner.
  return max === min || values[nums.indexOf(max)] === values[nums.indexOf(min)] ? null : { min, max };
}

/**
 * Mark the highest cell 'best' and the lowest 'worst' when a row has ≥2
 * numerically comparable values (higher = better unless the row is a lower-is-better stat).
 * A cell that prints the same text as the best one shares its mark.
 */
function rankRow(
  values: (string | null)[],
  nums: (number | null)[],
  lowerBetter = false,
): ('best' | 'worst' | null)[] {
  const spread = rowSpread(values, nums);
  if (!spread) return values.map(() => null);
  const best = values[nums.indexOf(lowerBetter ? spread.min : spread.max)];
  const worst = values[nums.indexOf(lowerBetter ? spread.max : spread.min)];
  return values.map((v, i) => (nums[i] == null ? null : v === best ? 'best' : v === worst ? 'worst' : null));
}

// Stats where a smaller number wins. Matched on the row id / raw stat key (the compare rows carry no
// direction metadata of their own): kick and scatter, waiting times, weight, signatures, drain.
const LOWER_BETTER_STAT = /recoil|spread|spool|delay|cooldown|reload|charge.?time|warm.?up|signature|mass|weight|draw|consumption|fuel.?requirement|heat|noise|volume|cost|price/i;

// Stats the list above catches by a word although more of them is better: a weapon that tolerates
// a higher temperature or sheds heat faster fires longer, a beam with a larger volume cap grabs more.
// "Heat.time Till Cooling Starts" is a waiting time and stays lower = better.
const HIGHER_BETTER_STAT = /overheat.?temperature|cooling(?!.?starts)|heat.?(?:resistance|capacity)|max.?volume/i;

/** true when a lower value of this compare row is the better one. Unknown stats stay higher = better. */
export function isLowerBetterStat(id: string, label?: string): boolean {
  const name = `${id} ${label ?? ''}`;
  return LOWER_BETTER_STAT.test(name) && !HIGHER_BETTER_STAT.test(name);
}

/**
 * Per-cell delta bar widths (% of the row max), under the same conditions
 * rankRow ranks: ≥2 numeric values with a real spread. Negative values are
 * clamped to 0 (bars visualise magnitude, not sign).
 */
function rowBars(values: (string | null)[], nums: (number | null)[]): (number | null)[] {
  const spread = rowSpread(values, nums);
  if (!spread || spread.max <= 0) return values.map(() => null);
  return nums.map((n) => (n == null ? null : Math.max(0, Math.round((n / spread.max) * 100))));
}

// ── stat purpose grouping ("what is it FOR") ──────────────────────────────────

// The purpose buckets a decision stat can belong to. Display order below —
// same buckets drive the detail view sections AND the compare surface groups.
export type StatPurpose =
  | 'offense'
  | 'defense'
  | 'mobility'
  | 'powerThermal'
  | 'capacity'
  | 'handling'
  | 'general';

export const STAT_PURPOSE_ORDER: StatPurpose[] = [
  'offense', 'defense', 'mobility', 'powerThermal', 'capacity', 'handling', 'general',
];

// Keyword → purpose, checked in STAT_PURPOSE_ORDER priority (offense wins over
// powerThermal for "Damage Energy", etc.). Matched per humanized-label word.
const PURPOSE_KEYWORDS: Record<Exclude<StatPurpose, 'general'>, Set<string>> = {
  offense: new Set([
    'damage', 'dps', 'fire', 'firerate', 'projectile', 'muzzle', 'burst',
    'salvo', 'missile', 'rocket', 'penetration', 'pellet', 'pellets',
  ]),
  defense: new Set([
    'shield', 'health', 'armor', 'armour', 'hull', 'resist', 'resistance',
    'absorption', 'regen', 'regeneration', 'durability', 'hardening',
  ]),
  mobility: new Set([
    'speed', 'velocity', 'acceleration', 'boost', 'thrust', 'thruster',
    'scm', 'afterburner', 'agility', 'pitch', 'yaw', 'roll', 'jump',
  ]),
  powerThermal: new Set([
    'power', 'heat', 'cooling', 'coolant', 'thermal', 'temperature',
    'em', 'ir', 'signature', 'wattage', 'draw', 'overclock', 'wear',
  ]),
  capacity: new Set([
    'capacity', 'cargo', 'scu', 'fuel', 'range', 'volume', 'storage',
    'stock', 'ammo', 'magazine', 'rounds', 'count', 'lifetime', 'duration',
  ]),
  handling: new Set([
    'spread', 'recoil', 'spool', 'charge', 'cooldown', 'delay', 'aim',
    'zoom', 'ads', 'swap', 'reload', 'stability', 'sway',
  ]),
};

// Unit → purpose fallback when no keyword hits (units are curated, so this
// is a safe signal: rpm is a fire stat, HP a durability stat, m/s movement).
const PURPOSE_BY_UNIT: Record<string, StatPurpose> = {
  rpm: 'offense',
  HP: 'defense',
  'HP/s': 'defense',
  'm/s': 'mobility',
  s: 'handling',
};

/**
 * Classify a stat row into its purpose bucket by its (humanized or raw) label
 * words, falling back to the unit, then 'general'. Keyword priority follows
 * STAT_PURPOSE_ORDER so ambiguous labels land in the more decision-relevant
 * bucket ("Damage Energy" → offense, not powerThermal).
 */
export function classifyStatPurpose(label: string, unit?: string): StatPurpose {
  // rpm is unambiguously a fire stat — decide before 'rounds' pulls
  // "Rounds Per Minute" into the capacity bucket.
  if (unit === 'rpm') return 'offense';
  const words = new Set(keyWords(label));
  for (const purpose of STAT_PURPOSE_ORDER) {
    if (purpose === 'general') break;
    const kws = PURPOSE_KEYWORDS[purpose];
    for (const w of words) if (kws.has(w)) return purpose;
  }
  if (unit && PURPOSE_BY_UNIT[unit]) return PURPOSE_BY_UNIT[unit];
  return 'general';
}

export interface StatGroup {
  purpose: StatPurpose;
  rows: StatRow[];
}

/**
 * Bucket curated stat rows by purpose, in display order. Buckets that would
 * hold nothing are omitted; callers can render a single 'general' group
 * headerless (grouping only helps once there are ≥2 buckets).
 */
export function groupStatRows(rows: StatRow[]): StatGroup[] {
  const buckets = new Map<StatPurpose, StatRow[]>();
  for (const row of rows) {
    const p = classifyStatPurpose(row.key, row.unit);
    (buckets.get(p) ?? buckets.set(p, []).get(p)!).push(row);
  }
  return STAT_PURPOSE_ORDER.filter((p) => buckets.has(p)).map((p) => ({
    purpose: p,
    rows: buckets.get(p)!,
  }));
}

// ── swap preview deltas (loadout ladder Rung 2) ───────────────────────────────

// One stat changed by a hypothetical swap: installed → candidate. `pct` is
// the relative change (null when the pair isn't numerically comparable).
export interface StatDelta {
  key: string;
  from: string;
  to: string;
  pct: number | null;
  unit?: string;
}

/**
 * Join two curated stat-row sets by label and compute the per-stat change a
 * swap would cause ("+12% Max Shield Health"), sorted by impact (|pct| desc,
 * non-numeric rows last). Rows only one side has are skipped — a delta needs
 * both ends. Pure sandbox math; nothing is persisted (Rung 2 contract).
 */
export function computeStatDeltas(
  installed: StatRow[],
  candidate: StatRow[],
  limit = 6,
): StatDelta[] {
  const byKey = new Map(candidate.map((r) => [r.key, r]));
  const out: StatDelta[] = [];
  for (const from of installed) {
    const to = byKey.get(from.key);
    if (!to || to.value === from.value) continue;
    const a = from.raw ?? compareNumber(from.value);
    const b = to.raw ?? compareNumber(to.value);
    const pct =
      a != null && b != null && a !== 0 ? Math.round(((b - a) / Math.abs(a)) * 100) : null;
    if (pct === 0) continue; // rounds to no change — not worth a row
    out.push({ key: from.key, from: from.value, to: to.value, pct, unit: from.unit });
  }
  out.sort((x, y) => Math.abs(y.pct ?? -1) - Math.abs(x.pct ?? -1));
  return out.slice(0, limit);
}

// ── full spec sheet (Manifest) ────────────────────────────────────────────────

export interface SpecSection {
  /** Humanized section title (from the payload struct name), '' = top-level scalars. */
  title: string;
  rows: StatRow[];
}

// Payload keys that are rendered elsewhere on the detail page (or are pure
// metadata) — the spec sheet skips them instead of duplicating.
const SPEC_SKIP_KEYS = new Set([
  'name', 'description', 'manufacturer', 'source', 'itemPorts', 'defaultLoadout',
  'className', 'guid', 'type', 'recordTag', 'tags', 'iconPath', 'previewImage',
  'entityKind', 'vehicleName', 'raw',
]);

/**
 * Flatten an entity payload into a readable full-spec sheet: one section of
 * top-level scalar values, plus one section per nested struct (stats structs,
 * flight, crew, …) with its meaningful scalar children. Depth 2 — deeper
 * nesting stays in the raw JSON view. Purely additive presentation; the same
 * noise filters as the curated views apply.
 */
export function flattenSpec(payload: unknown): SpecSection[] {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return [];
  const top = payload as Record<string, unknown>;
  const sections: SpecSection[] = [];
  const topRows: StatRow[] = [];

  const structRows = (struct: Record<string, unknown>): StatRow[] => {
    const rows: StatRow[] = [];
    for (const [k, v] of Object.entries(struct)) {
      if (isNoiseKey(k)) continue;
      // One nesting level inside a section: flatten scalar children of
      // sub-structs ("damage.DamageEnergy" → "Damage Energy").
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v as Record<string, unknown>)) {
          if (isNoiseKey(k2) || !isMeaningfulValue(v2)) continue;
          rows.push({ key: humanizeKey(k2), value: formatValue(v2), unit: unitForField(k2) });
        }
        continue;
      }
      if (!isMeaningfulValue(v)) continue;
      rows.push({ key: humanizeKey(k), value: formatValue(v), unit: unitForField(k) });
    }
    // De-dup by label, keep first (mirrors curateComponentStats).
    const seen = new Set<string>();
    return rows.filter((r) => (seen.has(r.key) ? false : (seen.add(r.key), true)));
  };

  for (const [key, value] of Object.entries(top)) {
    if (SPEC_SKIP_KEYS.has(key) || isNoiseKey(key)) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const rows = structRows(value as Record<string, unknown>);
      if (rows.length > 0) sections.push({ title: humanizeKey(key), rows });
      continue;
    }
    if (isMeaningfulValue(value)) {
      topRows.push({ key: humanizeKey(key), value: formatValue(value), unit: unitForField(key) });
    }
  }

  return topRows.length > 0 ? [{ title: '', rows: topRows }, ...sections] : sections;
}

// ── blueprint craft-time formatting ──────────────────────────────────────────

/**
 * Format a craft/dismantle duration in seconds to a human-readable string.
 * Examples: 0 → "0 s", 45 → "45 s", 90 → "1 min 30 s", 3600 → "1 h", 3661 → "1 h 1 min 1 s".
 * Minutes read "min", never "m" — "9 m" reads as metres (audit L29).
 * Nullish or negative input → null (caller shows "n/a").
 */
export function formatCraftTime(seconds: number | null | undefined): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  if (s === 0) return '0 s';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h} h`);
  if (m > 0) parts.push(`${m} min`);
  if (sec > 0) parts.push(`${sec} s`);
  return parts.join(' ');
}

/**
 * A blueprint quantity — an ingredient's SCU amount or the output count. The
 * extractor stores them as 32-bit floats, so 0.2 SCU arrives as
 * 0.20000000298023224 and a raw print leaks the noise. This is
 * {@link formatNumber} with one decimal more than its default: CIG's finest
 * recipe step is 0.015 SCU, which two decimals would round to 0.01. Whole
 * amounts stay whole ("1", "15").
 */
export function formatQuantity(q: number, locale: string = numberLocale()): string {
  return formatNumber(q, locale, 3);
}

// ── blueprint ingredient badges ───────────────────────────────────────────────

/**
 * Top of CIG's crafting quality scale. Mined resources and the recipe slots
 * that take them are rated 0–1000, and `codex_blueprint_ingredients.min_quality`
 * holds that raw number — not a 0–1 fraction (read as one, a 900 printed as
 * "90000 %").
 */
export const QUALITY_MAX = 1000;

/**
 * Whether a recipe slot's minimum quality narrows which material fits. CIG
 * writes 0 into every FPS-gear slot and 1 into every ship-component and
 * ship-weapon slot; both take any material, so neither earns a badge. Only the
 * real requirements (500–900 in the current build) do.
 */
export function hasQualityRequirement(q: number | null | undefined): boolean {
  return q != null && Number.isFinite(q) && q > 1;
}

/**
 * A minimum material quality with its scale spelled out, so it cannot pass
 * for a percentage: 900 → "900 / 1,000", grouped in the UI locale like every
 * codex figure. "n/a" for nullish.
 */
export function formatQuality(q: number | null | undefined, locale: string = numberLocale()): string {
  if (q == null || !Number.isFinite(q)) return 'n/a';
  return `${formatNumber(q, locale)} / ${formatNumber(QUALITY_MAX, locale)}`;
}

/**
 * The `blueprint.role.<suffix>` suffix for an ingredient's slot, or '' when
 * the row has no slot worth a badge.
 *
 * `codex_blueprint_ingredients.role` carries CIG's own slot names, upper-case
 * and open-ended: `FRAME`, `PROTECTIVE SHEATHING`, `BARREL:` (five keep a
 * trailing colon). The suffix camel-cases the words, so `BARREL:` and `BARREL`
 * share a key. `primary` is what the service writes for a row without a role.
 */
export function ingredientRoleKey(role: string | null | undefined): string {
  const words = (role ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const key = words.map((w, i) => (i === 0 ? w : w.charAt(0).toUpperCase() + w.slice(1))).join('');
  return key === 'primary' ? '' : key;
}

/**
 * A CIG slot name in the game's own words, minus the shouting and the stray
 * colon: `PROTECTIVE SHEATHING` → `Protective Sheathing`, `BARREL:` → `Barrel`.
 * The fallback for a slot with no translation, as {@link humanizeBlueprintCategory}
 * is for categories — a patch can add a slot at any time.
 */
export function humanizeIngredientRole(role: string | null | undefined): string {
  return (role ?? '')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/**
 * The slot badge of an ingredient row: the `blueprint.role.*` translation when
 * there is one, otherwise the humanized CIG name — never the raw i18n key.
 * '' = no badge. `translate` is `TranslateService.instant`, which hands a
 * missing key back unchanged.
 */
export function ingredientRoleLabel(
  role: string | null | undefined,
  translate: (key: string) => string,
): string {
  const suffix = ingredientRoleKey(role);
  if (!suffix) return '';
  const key = `blueprint.role.${suffix}`;
  const label = translate(key);
  return label && label !== key ? label : humanizeIngredientRole(role);
}

// ── patch-version comparison (data-freshness) ─────────────────────────────────

/**
 * Compare two Star-Citizen patch strings tolerantly. Returns 1 if `a` is newer
 * than `b`, -1 if older, 0 if equal-or-incomparable.
 *
 * SC patch labels are messy across extractor/uploader versions — "4.x",
 * "4.8.0", "4.8.0-LIVE.9876543", "PTU-4.9". We compare only the leading integer
 * groups (`4.8.0` → [4,8,0]); missing groups count as 0 so "4" == "4.0.0" and
 * "4.x" (→ [4]) sorts BELOW "4.8.0". Anything non-numeric is ignored, so a
 * schema change that reformats the label never throws — it just degrades to a
 * best-effort numeric compare.
 */
export function comparePatchVersion(a: string | null | undefined, b: string | null | undefined): number {
  const parts = (v: string | null | undefined): number[] =>
    (v ?? '').match(/\d+/g)?.map(Number) ?? [];
  const pa = parts(a);
  const pb = parts(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

/**
 * Whether a `latest` known patch is strictly newer than the `current` codex
 * build's patch — i.e. the catalog is stale and a fresh data upload is needed.
 * Never true when either side is missing (fail closed → no false "stale" nag).
 */
export function isCatalogStale(
  latest: string | null | undefined,
  current: string | null | undefined,
): boolean {
  if (!latest || !current) return false;
  return comparePatchVersion(latest, current) > 0;
}

// ── ship equipment summary ────────────────────────────────────────────────────

export interface PortSummaryEntry {
  category: HardpointCategory;
  count: number;
}

// Categories worth summarising at a glance on a ship (the combat/role-defining
// ones). `systems`/`other` are structural noise (seats, doors, lights) — they
// inflate the count without telling you anything about the hull, so we omit
// them from the headline summary (the full grouped list still shows everything).
const SUMMARY_CATEGORIES: HardpointCategory[] = [
  'weapons', 'missiles', 'defense', 'power', 'propulsion', 'avionics', 'cargo',
];

/**
 * Count a ship's hardpoints per functional category, for an at-a-glance
 * equipment summary. Input is the full port list (from codex_item_ports).
 * Returns only the role-defining categories that are present, in display order.
 */
export function summarizePorts(
  ports: { types: string[]; portName: string | null }[],
): PortSummaryEntry[] {
  const counts = new Map<HardpointCategory, number>();
  for (const p of ports) {
    const cat = categorizePort(p.types, p.portName);
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return SUMMARY_CATEGORIES.filter((c) => counts.has(c)).map((c) => ({
    category: c,
    count: counts.get(c)!,
  }));
}
