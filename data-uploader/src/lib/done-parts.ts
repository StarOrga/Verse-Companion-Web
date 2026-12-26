/**
 * The Done screen's two run-part tiles: silhouettes and 3D models.
 *
 * The entity counts come from the extract; these two parts are built and
 * uploaded later in the run, so their numbers only exist in the upload step
 * (silhouettes: the `codex_silhouettes` ingest count; 3D models: the ships the
 * livery upload left live, `tallySkinUpload().live`). The upload step records
 * each part's outcome here and the Done screen paints it.
 *
 * A part that did not land never reads as a zero: it shows "missing" and the
 * run's own warning for it. A part the run skipped says so; a part this run did
 * not touch at all (null) gets no tile.
 */

import { t } from './i18n.js';

export type DonePartKey = 'silhouettes' | 'models';

export type DonePart =
  /** Uploaded; `n` is how many landed, `warn` an issue on the way (some lost). */
  | { kind: 'count'; n: number; warn?: string }
  /** Already on the server from an earlier attempt (a resume) — no fresh number. */
  | { kind: 'done' }
  /** The operator's plan left the part out. */
  | { kind: 'skipped' }
  /** Did not land — the run's warning says why. */
  | { kind: 'missing'; warn: string };

export type DoneParts = Record<DonePartKey, DonePart | null>;

export const DONE_PART_KEYS: readonly DonePartKey[] = ['silhouettes', 'models'];

export function emptyDoneParts(): DoneParts {
  return { silhouettes: null, models: null };
}

/**
 * Records the extract could not read. The same record fails in every run, so this
 * is only said, never retried; '' when none was left out.
 */
export function skippedRecordsText(n: number | undefined, translate: DonePartTranslate = t): string {
  return n ? translate('run.skippedRecords', { n }) : '';
}

/** Minimal translate signature — `lib/i18n.t` fits, tests pass a stub. */
export type DonePartTranslate = (key: string, params?: Record<string, string | number>) => string;

export interface DonePartTile {
  key: DonePartKey;
  label: string;
  /** Number or state word shown after the label. */
  value: string;
  /** The run's warning for this part ('' when there is none). */
  warn: string;
  tone: 'ok' | 'muted' | 'warn';
}

/** The tiles in screen order; parts this run did not touch are left out. */
export function donePartTiles(parts: DoneParts, t: DonePartTranslate, locale?: string): DonePartTile[] {
  const out: DonePartTile[] = [];
  for (const key of DONE_PART_KEYS) {
    const p = parts[key];
    if (!p) continue;
    const label = t(`done.part.${key}`);
    switch (p.kind) {
      case 'count':
        // A zero count is not a result: nothing landed, so it reads as missing.
        if (p.n <= 0) {
          out.push({ key, label, value: t('done.part.missing'), warn: p.warn || t('done.part.noneWarn'), tone: 'warn' });
        } else {
          out.push({ key, label, value: p.n.toLocaleString(locale), warn: p.warn ?? '', tone: p.warn ? 'warn' : 'ok' });
        }
        break;
      case 'done':
        out.push({ key, label, value: t('done.part.done'), warn: '', tone: 'ok' });
        break;
      case 'skipped':
        out.push({ key, label, value: t('done.part.skipped'), warn: '', tone: 'muted' });
        break;
      case 'missing':
        out.push({ key, label, value: t('done.part.missing'), warn: p.warn, tone: 'warn' });
        break;
    }
  }
  return out;
}
