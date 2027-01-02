import type { DataStand } from '../../../shared/data-age/data-age';
import { RAW_BY_SALVAGER, RMC_MEASURED, SALVAGE_STAND } from './industry-tables';

/**
 * Salvage: which ship can take a wreck apart, what comes out roughly, and what the own runs brought. Pure.
 *
 * Size limit: the game gives every salvage ship a largest radius it can fracture. A wreck's radius is the ball around
 * its bounding box, half the diagonal. That reading fits what players report for five ships, but the game does not
 * state it, so the edge (5 %) reads "tight".
 */
const EDGE = 0.05;
/** Spread of an estimate between two measured hulls. */
const RMC_SPREAD = 0.25;

export interface HullSize {
  readonly length: number;
  readonly width: number;
  readonly height: number;
}
export type FitVerdict = 'yes' | 'tight' | 'no';

/** Half the diagonal of the bounding box in metres, or null. */
export function radiusOf(size: HullSize | null | undefined): number | null {
  return size && size.length > 0 && size.width > 0 && size.height > 0 ? Math.hypot(size.length, size.width, size.height) / 2 : null;
}

/** Whether a ship with this limit takes the wreck apart; null when a size is missing. */
export function canFracture(wreckRadiusM: number | null, maxRadiusM: number | null): FitVerdict | null {
  if (!wreckRadiusM || !maxRadiusM) return null;
  if (wreckRadiusM <= maxRadiusM * (1 - EDGE)) return 'yes';
  return wreckRadiusM <= maxRadiusM * (1 + EDGE) ? 'tight' : 'no';
}

/** Raw structural material the ship makes out of a hull (id of the reference list), or null. */
export function rawMaterialOf(salvagerClass: string | null): string | null {
  return RAW_BY_SALVAGER.find((r) => salvagerClass === r.className || salvagerClass?.startsWith(`${r.className}_`))?.material ?? null;
}

export interface RmcEstimate {
  readonly min: number;
  readonly max: number;
  /** `measured` = this very hull; `between` = the line between the two nearest measured hulls. */
  readonly basis: 'measured' | 'between';
  readonly stand: DataStand;
}

/**
 * Hull material (RMC) of a full scrape. Measured for a few hulls; in between the line between the two nearest
 * measurements by hull mass. Outside of them nobody measured, so there is no number.
 */
export function estimateRmc(hull: { className: string; massKg: number | null }): RmcEstimate | null {
  // Variants of one hull (Gladius Valiant) carry another class name but weigh the same to the kilogram.
  const same = RMC_MEASURED.find((m) => m.className === hull.className || m.massKg === hull.massKg);
  if (same) return { min: same.scuMin, max: same.scuMax, basis: 'measured', stand: SALVAGE_STAND };
  const mass = hull.massKg;
  if (!mass || mass <= 0) return null;
  const upper = RMC_MEASURED.findIndex((m) => m.massKg >= mass);
  if (upper <= 0) return null;
  const a = RMC_MEASURED[upper - 1];
  const b = RMC_MEASURED[upper];
  const mid = (m: { scuMin: number; scuMax: number }) => (m.scuMin + m.scuMax) / 2;
  const scu = mid(a) * (mid(b) / mid(a)) ** (Math.log(mass / a.massKg) / Math.log(b.massKg / a.massKg));
  return { min: scu * (1 - RMC_SPREAD), max: scu * (1 + RMC_SPREAD), basis: 'between', stand: SALVAGE_STAND };
}

// ---------------------------------------------------------------------------
// Run log
// ---------------------------------------------------------------------------

/** One wreck of a run, everything typed by the player. */
export interface RunWreck {
  readonly id: string;
  /** Codex class of the wreck; null = not named. */
  readonly shipClass: string | null;
  readonly label: string;
  readonly rmcScu: number | null;
  readonly cmScu: number | null;
  /** What the parts taken out were worth. */
  readonly partsAuec: number | null;
}
export interface SalvageRun {
  readonly id: string;
  readonly startedAt: string;
  readonly endedAt: string | null;
  /** The salvage ship. */
  readonly shipClass: string | null;
  readonly wrecks: readonly RunWreck[];
  /** What the run brought in sales; null = not sold yet. */
  readonly auec: number | null;
}

/** A run nobody stopped (the PC went off) must not count days of work. */
export const MAX_RUN_MS = 16 * 3_600_000;
/** Under five minutes there is no meaningful rate. */
const MIN_RATE_MS = 5 * 60_000;

export interface RunSummary {
  readonly ms: number;
  readonly rmc: number;
  readonly cm: number;
  readonly parts: number;
  readonly scu: number;
  readonly scuPerHour: number | null;
  readonly auecPerHour: number | null;
}

/** One run: its time, what came in, and that per hour. */
export function runSummary(run: SalvageRun, now: number = Date.now()): RunSummary {
  const start = Date.parse(run.startedAt);
  const end = run.endedAt ? Date.parse(run.endedAt) : now;
  const ms = Number.isFinite(start) && Number.isFinite(end) ? Math.min(MAX_RUN_MS, Math.max(0, end - start)) : 0;
  const sum = (of: (w: RunWreck) => number | null) => run.wrecks.reduce((s, w) => s + (of(w) ?? 0), 0);
  const rmc = sum((w) => w.rmcScu);
  const cm = sum((w) => w.cmScu);
  const perHour = (n: number | null): number | null => (ms >= MIN_RATE_MS && n !== null ? n / (ms / 3_600_000) : null);
  return { ms, rmc, cm, parts: sum((w) => w.partsAuec), scu: rmc + cm, scuPerHour: run.wrecks.length ? perHour(rmc + cm) : null, auecPerHour: perHour(run.auec) };
}

export interface WreckStat {
  readonly shipClass: string;
  readonly label: string;
  readonly count: number;
  /** Averages per wreck. */
  readonly rmc: number;
  readonly cm: number;
  readonly parts: number;
}

/**
 * Average haul per wreck type over all runs, most frequent type first. A wreck without a type is left out: it says
 * nothing about one. An amount nobody typed counts as nothing taken.
 */
export function wreckStats(runs: readonly SalvageRun[]): WreckStat[] {
  const byType = new Map<string, { label: string; wrecks: RunWreck[] }>();
  for (const wreck of runs.flatMap((r) => r.wrecks)) {
    if (!wreck.shipClass) continue;
    const row = byType.get(wreck.shipClass);
    if (row) row.wrecks.push(wreck);
    else byType.set(wreck.shipClass, { label: wreck.label, wrecks: [wreck] });
  }
  return [...byType]
    .map(([shipClass, { label, wrecks }]) => {
      const mean = (of: (w: RunWreck) => number | null) => wrecks.reduce((s, w) => s + (of(w) ?? 0), 0) / wrecks.length;
      return { shipClass, label, count: wrecks.length, rmc: mean((w) => w.rmcScu), cm: mean((w) => w.cmScu), parts: mean((w) => w.partsAuec) };
    })
    .sort((a, b) => b.count - a.count || b.rmc + b.cm - (a.rmc + a.cm) || a.label.localeCompare(b.label));
}
