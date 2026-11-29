import { StatGroup, StatRow } from '../codex-format';

/**
 * AUD-060 — the curated stat grids (`curateComponentStats` / `meaningfulRows`
 * in codex-format.ts) humanize an engine field name generically (camelCase /
 * underscore split, acronym list) but never translate it: on the German UI a
 * "Radiation Resistance.Maximum Radiation Capacity" tile still reads in
 * English, and a handful of engine-internal fields slip past the upstream
 * noise filter because they arrive as a single lower-case token with no case
 * boundary to split on (`animspeed` humanizes to the innocuous-looking
 * "Animspeed" instead of tripping `isNoiseKey`'s word-list match).
 *
 * This module adds a translation + a second, stricter noise filter on TOP of
 * the already-humanized `StatRow.key` — it never re-parses the raw payload,
 * so it works for every kind (component / weapon / armour) that flows
 * through `codex-detail.component.ts`'s three stat grids without touching
 * codex-format.ts (out of scope for this change).
 */

/**
 * Known stat labels, keyed by their LEAF text — the part of an already
 * humanized `StatRow.key` after the last "." (e.g. "Radiation
 * Resistance.Maximum Radiation Capacity" → "Maximum Radiation Capacity").
 * Keying on the leaf means one entry covers the stat under every struct
 * prefix it can appear behind (an armour resistance, a component health
 * block, …) instead of enumerating every dotted path CIG's data happens to
 * produce. Value is the suffix under the `codex.stat.*` i18n namespace.
 *
 * Unknown keys are NOT dropped — `toDisplayStatRows` keeps the existing
 * humanized string as a fallback so an uncatalogued stat still shows
 * something instead of silently disappearing.
 */
const STAT_LABEL_KEYS: Record<string, string> = {
  Health: 'health',
  'Distortion Capacity': 'distortionCapacity',
  'Max Shield Health': 'maxShieldHealth',
  'Max Shield Regen': 'maxShieldRegen',
  'SCM Speed': 'scmSpeed',
  'Max Speed': 'maxSpeed',
  'Boost Speed': 'boostSpeed',
  'Fire Rate': 'fireRate',
  'Rounds Per Minute': 'roundsPerMinute',
  'Muzzle Velocity': 'muzzleVelocity',
  'Projectile Speed': 'projectileSpeed',
  Lifetime: 'lifetime',
  'Maximum Radiation Capacity': 'radiationCapacityMax',
  'Radiation Resistance': 'radiationResistance',
  'Puncture Resistance': 'punctureResistance',
  'Impact Resistance': 'impactResistance',
  'Energy Resistance': 'energyResistance',
  'Explosive Resistance': 'explosiveResistance',
  'Cold Resistance': 'coldResistance',
  'Heat Resistance': 'heatResistance',
  'Biochemical Resistance': 'biochemicalResistance',
  'Temperature Resistance': 'temperatureResistance',
  Weight: 'weight',
  Durability: 'durability',
  'Cargo Grid': 'cargoGrid',
  'Ammo Capacity': 'ammoCapacity',
  'Magazine Size': 'magazineSize',
  Damage: 'damage',
  'Power Output': 'powerOutput',
  'Power Draw': 'powerDraw',
  'Cooling Rate': 'coolingRate',
  'Alpha Damage': 'alphaDamage',
  'Burst DPS': 'burstDps',
  Range: 'range',
  'Effective Range': 'effectiveRange',
  // Live walk 2026-09-26 (helmet, undersuit, FPS weapon, shield, quantum drive
  // pages of build 4.9): the keys that actually reach the grids. Full dotted
  // paths where the leaf alone is ambiguous ("Max Resistance", "Max Range").
  'g Force Resistance': 'gForceResistance',
  'Temperature Resistance.Max Resistance': 'temperatureMax',
  'Temperature Resistance.Min Resistance': 'temperatureMin',
  'EM Signature On': 'emSignature',
  'IR Signature On': 'irSignature',
  'Atmosphere Capacity': 'atmosphereCapacity',
  'Radiation Dissipation Rate': 'radiationDissipationRate',
  'Atmospheric Pressure Range.Max Range': 'pressureMax',
  'Atmospheric Pressure Range.Min Range': 'pressureMin',
  'Heat Per Shot': 'heatPerShot',
  'Projectiles Per Shot': 'projectilesPerShot',
  'Downed Regen Delay': 'downedRegenDelay',
  'Damaged Regen Delay': 'damagedRegenDelay',
  'Decay Ratio': 'decayRatio',
  'Reserve Pool Drain Rate Ratio': 'reserveDrainRate',
  'Max Alpha Damage Ratio': 'stunMaxAlphaRatio',
  'Min Alpha Damage Ratio': 'stunMinAlphaRatio',
  'Max Stun Time': 'stunMaxTime',
  'Min Stun Time': 'stunMinTime',
  'Spline Jump.Drive Speed': 'splineDriveSpeed',
  'Spline Jump.Engage Speed': 'splineEngageSpeed',
  'Spline Jump.Spool Up Time': 'splineSpoolUpTime',
  'Spline Jump.Cooldown Time': 'splineCooldownTime',
  'Spline Jump.Calibration Rate': 'splineCalibrationRate',
  'Spline Jump.Stage One Accel Rate': 'splineAccelStageOne',
  'Spline Jump.Stage Two Accel Rate': 'splineAccelStageTwo',
  'Spline Jump.Interdiction Effect Time': 'splineInterdictionTime',
  'Spline Jump.Calibration Delay In Seconds': 'splineCalibrationDelay',
  'Spline Jump.Max Calibration Requirement': 'splineCalibrationMax',
  'Spline Jump.Min Calibration Requirement': 'splineCalibrationMin',
  'Drive Speed': 'driveSpeed',
  'Engage Speed': 'engageSpeed',
  'Spool Up Time': 'spoolUpTime',
  'Cooldown Time': 'cooldownTime',
  'Calibration Rate': 'calibrationRate',
  'Calibration Delay In Seconds': 'calibrationDelay',
  'Max Calibration Requirement': 'calibrationMax',
  'Min Calibration Requirement': 'calibrationMin',
  'Stage One Accel Rate': 'accelStageOne',
  'Stage Two Accel Rate': 'accelStageTwo',
  'Interdiction Effect Time': 'interdictionTime',
  'Ramp Up Thermal Energy Draw': 'rampUpHeat',
  Duration: 'duration',
  'Disconnect Range': 'disconnectRange',
  'Quantum Fuel Requirement': 'quantumFuel',
  'In Flight Thermal Energy Draw': 'inFlightHeat',
  'Ramp Down Thermal Energy Draw': 'rampDownHeat',
  'Pre Ramp Up Thermal Energy Draw': 'preRampUpHeat',
  'Post Ramp Down Thermal Energy Draw': 'postRampDownHeat',
};

const STAT_LABEL_LOOKUP = new Map<string, string>(
  Object.entries(STAT_LABEL_KEYS).map(([k, v]) => [k.toLowerCase(), v]),
);

/**
 * Engine/asset plumbing that occasionally slips past `isNoiseKey` upstream
 * (codex-format.ts) because it arrives as a single lower-case token with no
 * camelCase boundary ("animspeed" → "Animspeed", not "Anim Speed"). Matched
 * against the FINAL humanized label so both the struct-qualified ("Other
 * Params.Animspeed") and bare forms are caught. Extend THIS list — never the
 * visible dictionary above — when a new internal token turns up on a detail
 * page; each entry documents the concrete finding it was added for.
 */
const ENGINE_INTERNAL_DENYLIST: RegExp[] = [
  /\banim(?:speed|params?)?\b/i, // "Animspeed" / "Anim Params" (AUD-060 finding)
  /\bhit\s*effect\b/i, // "Hit Effect Lib Name" (AUD-060 finding)
  /\beffect\s*lib\b/i,
  /\blib\s*name\b/i,
  /\bgeometry\b/i,
  /\bparticle\b/i,
  /\btexture\b/i,
  /\bmesh\b/i,
  /\baudio\b/i,
  /\bvisual\b/i,
  /\bthumbnail\b/i,
  /\btemplate\b/i,
  /\bnamespace\b/i,
  /\btooltip\b/i,
  /\bbinding\b/i,
  /\bicon\b/i,
  // Live walk 2026-09-26, build 4.9 — whole families of plumbing on real pages:
  /^(?:other|legacy|local player)(?: params)?\./i, // helmet lamp: fov, style, fog multiplier, shadow quality cap …
  /^legacy thrust(?: params)?\./i, // undersuit EVA thrust tuning
  /\bv?fx\b/i, // "VFX Thruster Threshold", "Params.VFX Pinch Max Velocity" (quantum drive)
  /\bshader\b/i, // "Params.Shader Node Engage Velocity"
  /^(?:f stop|max fov|min fov|focal distance|motion modifier)$/i, // helmet camera
  /^dof\b/i, // "DOF Min Z", "DOF Blur Amount"
  /^(?:stop )?inspect\b/i, // "Inspect Rotate Limits X.Y", "Stop Inspect Interaction"
  /\bconstraint(?: offset)?$/i, // "Global Constraint", "Top Constraint Offset"
  /^puncture max (?:area|number)$/i,
  /\bpost effects?\b/i, // "Transparency Post Effects Exclusion Region"
  /^animate on equip\b/i,
  /^integrity milestone\b/i,
  /\bclass name$/i, // "Ammo Class Name": a raw class token, the ammo has its own link
  /^equip category$/i, // "Pistol" / "HeavyHip" — the weapon type is shown in the header
  /^supplementary fire time$/i,
  /\bangle limit$/i, // quantum calibration angle limits
  /^(?:self refill rate|recipient transfer rate|recipient ideal pressure)$/i, // oxygen plumbing
];

/** A value that is an unresolved engine reference ("_PointsTo_:ptr:6") — never a stat. */
const POINTER_VALUE = /_PointsTo_:ptr/;

function leafOf(key: string): string {
  const i = key.lastIndexOf('.');
  return i >= 0 ? key.slice(i + 1).trim() : key;
}

/** Whether a (humanized) stat label is engine/asset internals that must never reach the UI. */
export function isEngineInternalStatLabel(label: string): boolean {
  // The path separator is " · " since humanizeKey joined nested fields that way; the
  // prefix patterns above are written against ".", so compare the dotted form too.
  const dotted = label.replace(/\s·\s/g, '.');
  return ENGINE_INTERNAL_DENYLIST.some((re) => re.test(label) || re.test(dotted));
}

/** i18n key for a known stat label, or undefined if uncatalogued (caller keeps the humanized fallback). */
export function statLabelI18nKey(label: string): string | undefined {
  // `humanizeKey` joins a nested path with " · " ("Spline Jump · Drive Speed"); the
  // catalogue is keyed with "." — read both so a dotted payload field finds its label.
  const dotted = label.replace(/\s·\s/g, '.');
  const suffix =
    STAT_LABEL_LOOKUP.get(dotted.toLowerCase()) ?? STAT_LABEL_LOOKUP.get(leafOf(dotted).toLowerCase());
  return suffix ? `codex.stat.${suffix}` : undefined;
}

export interface DisplayStatRow extends StatRow {
  /** Set when `key` maps to a catalogued i18n label; the template shows this (translated) instead of `key`. */
  i18nKey?: string;
}

export interface DisplayStatGroup {
  purpose: StatGroup['purpose'];
  rows: DisplayStatRow[];
}

/**
 * Adapt curated stat rows for display: drop engine-internal rows outright,
 * attach the i18n key for catalogued labels, leave everything else as the
 * existing humanized fallback.
 */
export function toDisplayStatRows(rows: StatRow[]): DisplayStatRow[] {
  const out: DisplayStatRow[] = [];
  for (const r of rows) {
    if (isEngineInternalStatLabel(r.key) || POINTER_VALUE.test(r.value)) continue;
    const i18nKey = statLabelI18nKey(r.key);
    out.push(i18nKey ? { ...r, i18nKey } : r);
  }
  return out;
}

/** Same adaptation, applied group-wise; a group emptied entirely by the denylist is dropped. */
export function toDisplayStatGroups(groups: StatGroup[]): DisplayStatGroup[] {
  return groups
    .map((g) => ({ purpose: g.purpose, rows: toDisplayStatRows(g.rows) }))
    .filter((g) => g.rows.length > 0);
}
