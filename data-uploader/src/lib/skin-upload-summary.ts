/**
 * Tally of a 3D-livery upload run and the terminal progress frame it paints.
 *
 * The upload works per SHIP. Every ship the build produced ends in exactly one
 * of four buckets (see `skin-ingest.ts`):
 *
 *  - fresh   — objects PUT + catalog rows committed this run
 *  - cached  — already live from a prior run / earlier in this job (skipped
 *              the transfer, but IS on the server)
 *  - empty   — the build yielded no livery model for this ship, so there was
 *              nothing to send; the pipeline marks it done and moves on
 *  - failed  — sign / PUT / commit raised; the ship is NOT on the server
 *
 * The card's fraction used to be `live / ships.length` with a hard-coded
 * 100 % — so a run with 25 empty or failed ships ended as "251 / 276 (100 %)":
 * the numerator excluded them, the denominator included them, and the
 * percentage ignored both. This module owns the one reading everything paints
 * from: the denominator is what was actually ATTEMPTED (empty ships never
 * were), the percentage is derived from that same fraction, and skipped or
 * failed ships are named separately instead of vanishing into the gap.
 */

import { shortNames } from './short-names.js';
import { partOutcome, type PartOutcome } from './part-outcome.js';

/**
 * Refusals of the R2 cost gate in `ingest-skins` (sign step). They close the
 * gate for every ship, so the upload stops at the first one. Lives here (pure,
 * loaded by main AND renderer) so src/lib never imports from src/main.
 */
export const SKIN_GATE_CODES = ['r2_usage_unknown', 'r2_free_tier_guard', 'storage_quota_exceeded'] as const;
export type SkinGateCode = (typeof SKIN_GATE_CODES)[number];

export function isSkinGateCode(v: unknown): v is SkinGateCode {
  return typeof v === 'string' && (SKIN_GATE_CODES as readonly string[]).includes(v);
}

/** One sentence per gate — fixed keys, so each one stays findable by grep. */
const GATE_KEY: Record<SkinGateCode, string> = {
  r2_usage_unknown: 'skins.gate.r2UsageUnknown',
  r2_free_tier_guard: 'skins.gate.r2FreeTierGuard',
  storage_quota_exceeded: 'skins.gate.storageQuotaExceeded',
};

/**
 * What `sc:skin:upload` answers. An upload stopped by a pause or a discard says
 * so: it used to answer with an empty list, which reads as "nothing was lost"
 * and recorded the hulls as uploaded.
 */
export type SkinUploadOutcome<R extends SkinUploadTallyInput = SkinUploadTallyInput> =
  | { interrupted: 'paused' | 'cancelled' }
  | { interrupted: null; results: R[]; packages: StandalonePackageTally[] };

/** The subset of `SkinUploadResult` the tally reads. */
export interface SkinUploadTallyInput {
  ok: boolean;
  ship_id?: string;
  /** The server refused it for good; the ship counts as failed all the same. */
  refused?: true;
  /** It failed on this PC, not on the way to the server; same for the two below. */
  damaged?: true;
  cached?: boolean;
  empty?: boolean;
  gate?: SkinGateCode;
  /** 3D package and drawings of the ship: they never fail the ship, but they are not on the server either. */
  package?: { ok: boolean; gate?: SkinGateCode; refused?: true; damaged?: true; error?: string };
  blueprint?: { ok: boolean; gate?: SkinGateCode; refused?: true; damaged?: true };
}

/** One kind of package (FPS weapon, item, armor) uploaded after the ships. */
export interface StandalonePackageTally {
  kind: string;
  total: number;
  live: number;
  gate?: SkinGateCode;
  /** Class names of the ones the server refused for good. */
  refused?: string[];
  /** … with a missing or damaged file on disk; the next build makes them again. */
  damaged?: string[];
  /** … that failed on the way for a reason that may pass. */
  waiting?: string[];
  /** The refusal was that the server has no storage for packages at all. */
  noStorage?: boolean;
}

export interface SkinUploadTally {
  /** Every ship the upload was handed. */
  total: number;
  /** Ships that had a livery to send — `total` minus `empty`. */
  attempted: number;
  /** Ships now live on the server: `fresh + cached`. */
  live: number;
  fresh: number;
  cached: number;
  /** Built no livery model; skipped, not failed. */
  empty: number;
  /** Attempted and lost — these are NOT live. */
  failed: number;
  /** `live / attempted`, floored; 100 when nothing needed sending. */
  pct: number;
  /** The R2 cost gate that stopped the run, if any (first one reported). */
  gate: SkinGateCode | null;
  /** Ships handed to the upload but never tried (the gate stopped it, or no result came back). */
  notAttempted: number;
  /** 3D packages that are not live: a ship's own one, or an FPS weapon / item / armor one. */
  packagesFailed: number;
  /** Ships whose drawings are not live. */
  blueprintsFailed: number;
  /** Ships the local 3D build lost (crash, error), so they never reached the upload. */
  notBuilt: number;
  /** Ships and packages among the lost ones that the server refused for good, one entry per lost part. */
  refused: string[];
  /** Lost on this PC (a file gone or damaged, a drawing that fails); the next run tries again. */
  damaged: string[];
  /** Lost to a failure that may pass (network, 5xx); like `refused`, one entry per lost part. */
  waiting: string[];
  /** The server has no storage for packages (`r2_required`). */
  noStorage: boolean;
  /** Ships and packages whose model the tools cannot make. Named; nothing waits for them. */
  withheld: string[];
}

export function tallySkinUpload(
  results: readonly SkinUploadTallyInput[],
  shipsTotal?: number,
  packages: readonly StandalonePackageTally[] = [],
  notBuilt = 0,
  withheld: readonly string[] = [],
): SkinUploadTally {
  let gate: SkinGateCode | null = null;
  let fresh = 0;
  let cached = 0;
  let empty = 0;
  let failed = 0;
  let packagesFailed = 0;
  let blueprintsFailed = 0;
  const refused: string[] = [];
  const damaged: string[] = [];
  const waiting: string[] = [];
  let noStorage = false;
  for (const r of results) {
    gate ??= r.gate ?? r.package?.gate ?? r.blueprint?.gate ?? null;
    if (r.package?.ok === false) packagesFailed++;
    if (r.blueprint?.ok === false) blueprintsFailed++;
    if (r.package?.error === 'r2_required') noStorage = true;
    for (const part of [r, r.package, r.blueprint]) {
      if (part?.ok !== false || part.gate) continue;
      (part.refused ? refused : part.damaged ? damaged : waiting).push(r.ship_id ?? '?');
    }
    if (!r.ok) failed++;
    else if (r.empty) empty++;
    else if (r.cached) cached++;
    else fresh++;
  }
  for (const p of packages) {
    gate ??= p.gate ?? null;
    packagesFailed += p.total - p.live;
    refused.push(...(p.refused ?? []));
    damaged.push(...(p.damaged ?? []));
    waiting.push(...(p.waiting ?? []));
    noStorage ||= p.noStorage === true;
  }
  const total = results.length;
  const attempted = total - empty;
  const live = fresh + cached;
  const pct = attempted > 0 ? Math.floor((live / attempted) * 100) : 100;
  const notAttempted = Math.max(0, (shipsTotal ?? results.length) - results.length);
  return { total, attempted, live, fresh, cached, empty, failed, pct, gate, notAttempted, packagesFailed, blueprintsFailed, notBuilt, refused, damaged, waiting, noStorage, withheld: [...withheld] };
}

/**
 * The ships to send. One whose hull failed for a reason that may pass (time-out,
 * full disk) still has its icons, but a commit without a model takes the hull
 * that is live now off the server. It waits for the build that gets it done.
 */
export function shipsToUpload<S extends { ship_id: string }>(
  ships: readonly S[],
  failed: readonly { ship_id: string }[] = [],
): S[] {
  const lost = new Set(failed.map((f) => f.ship_id));
  return ships.filter((s) => !lost.has(s.ship_id));
}

/** The ships and packages of this kind the 3D build itself lost, as one more tally of packages. */
export function packagesNotBuilt(failed: readonly string[]): StandalonePackageTally {
  return { kind: 'not_built', total: failed.length, live: 0 };
}

/**
 * True when everything the run set out to upload is on the server. Only then
 * may the hulls be recorded as done (ledger, job file) and the extract go.
 */
export function skinUploadComplete(tally: SkinUploadTally): boolean {
  return !tally.gate && lostParts(tally).every((p) => p.n === 0) && tally.failed === 0;
}

/**
 * What the run means for the hulls. `packagesNotBuilt` of the tally's lost
 * packages failed in the build, the rest on the way to the server, for good or not.
 *
 * A refusal counts although something else is still waiting for the server, but
 * not in an outage: with more waiting than refused, giving up would cost what
 * only needs the server back.
 */
export function skinsOutcome(tally: SkinUploadTally, packagesNotBuilt: number): PartOutcome {
  const lost = tally.failed + tally.packagesFailed + tally.blueprintsFailed;
  const waiting = lost - packagesNotBuilt - tally.refused.length - tally.damaged.length;
  return partOutcome({
    notBuilt: tally.notBuilt + packagesNotBuilt + tally.damaged.length > 0,
    refused: tally.refused.length > 0,
    notUploaded: tally.gate !== null || tally.notAttempted > 0 || waiting > tally.refused.length,
  });
}

/** What is missing on the server besides failed ships, each with its line. */
function lostParts(tally: SkinUploadTally): { n: number; key: string }[] {
  return [
    { n: tally.notBuilt, key: 'skins.notBuilt' },
    { n: tally.notAttempted, key: 'skins.gate.notAttempted' },
    { n: tally.packagesFailed, key: 'skins.packagesFailed' },
    { n: tally.blueprintsFailed, key: 'skins.drawingsFailed' },
  ];
}

function lostNotes(tally: SkinUploadTally, t: SkinUploadTranslate): string[] {
  const notes = lostParts(tally)
    .filter((p) => p.n > 0)
    .map((p) => t(p.key, { n: p.n }));
  if (tally.withheld.length) notes.push(t('skins.withheld', { names: shortNames(tally.withheld) }));
  if (tally.noStorage) notes.push(t('skins.noStorage'));
  const damaged = [...new Set(tally.damaged)];
  if (damaged.length) notes.push(t('skins.damaged', { names: shortNames(damaged) }));
  const refused = [...new Set(tally.refused)];
  if (refused.length) notes.push(t('skins.refused', { names: shortNames(refused) }));
  return notes;
}

/** Minimal translate signature — `lib/i18n.t` fits, tests pass a stub. */
export type SkinUploadTranslate = (key: string, params?: Record<string, string | number>) => string;

/** What the progress card is told once the upload stage has finished. */
export interface SkinUploadFrame {
  phaseLabel: string;
  current: number;
  total: number;
  overallPct: number;
  /** "25 skipped (no livery model) · 2 failed" — empty when nothing to say. */
  detail: string;
}

/**
 * The terminal frame for the progress card. `current / total` is
 * `live / attempted`, `overallPct` is the same fraction — the two can no
 * longer disagree — and the head label only says "uploaded" without a
 * qualifier when every attempted ship made it.
 */
export function skinUploadFrame(tally: SkinUploadTally, t: SkinUploadTranslate): SkinUploadFrame {
  const notes: string[] = [];
  if (tally.empty > 0) notes.push(t('skins.skippedNoModel', { n: tally.empty }));
  if (tally.failed > 0) notes.push(t('skins.failedCount', { n: tally.failed }));
  notes.push(...lostNotes(tally, t));
  return {
    phaseLabel:
      tally.failed > 0
        ? t('skins.stepUploadDonePartial', { n: tally.failed })
        : t('skins.stepUploadDone'),
    current: tally.live,
    total: tally.attempted,
    overallPct: tally.pct,
    detail: notes.join(' · '),
  };
}

/**
 * The status line under the card. Fully successful runs keep the old
 * "3D skins done — N ship(s) live"; anything skipped or failed is spelled out
 * with the same numbers the card shows.
 */
export function skinUploadStatus(
  tally: SkinUploadTally,
  t: SkinUploadTranslate,
): { message: string; level: 'ok' | 'warn' } {
  // The cost gate stopped the run: one sentence naming it, instead of a
  // "sign failed" per ship.
  if (tally.gate) {
    return { message: [t(GATE_KEY[tally.gate]), ...lostNotes(tally, t)].join(' · '), level: 'warn' };
  }
  const head =
    tally.failed > 0
      ? t('skins.partialStatus', { live: tally.live, attempted: tally.attempted, failed: tally.failed })
      : t('skins.done', { n: tally.live });
  const notes = lostNotes(tally, t);
  if (tally.empty > 0) notes.push(t('skins.noModels', { n: tally.empty }));
  return { message: [head, ...notes].join(' · '), level: skinUploadComplete(tally) ? 'ok' : 'warn' };
}
