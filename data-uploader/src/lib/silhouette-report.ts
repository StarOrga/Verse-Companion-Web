/** What a finished outline build has to say: its lines for the log and what it could not build. */

import type { t as translate } from './i18n.js';
import { shortNames } from './retry-notice.js';

/** The subset of the sidecar's result the report reads. */
export interface SilhouetteBuildNumbers {
  written?: number;
  skipped?: number;
  cached?: number;
  /** Outlines of ships, and how many of them carry no hardpoint anchor (#643). */
  ships?: number;
  shipsWithoutAnchors?: number;
  failed?: string[];
}

export interface SilhouetteReport {
  lines: { text: string; level: 'ok' | 'warn' }[];
  /** Outlines that are missing. Only these keep the part open. */
  failed: string[];
}

export function silhouetteReport(result: SilhouetteBuildNumbers | undefined, t: typeof translate): SilhouetteReport {
  const { written = 0, skipped = 0, cached = 0, ships = 0, shipsWithoutAnchors = 0, failed = [] } = result ?? {};
  const lines: SilhouetteReport['lines'] = [{ text: t('silhouettes.done', { written, cached, skipped }), level: 'ok' }];
  if (failed.length) {
    lines.push({ text: t('silhouettes.failed', { n: failed.length, names: shortNames(failed) }), level: 'warn' });
  }
  // A ship without anchors shows no hardpoint pins on the website. That is said,
  // so a silent regression is visible, but its outline is there: building it
  // again would end the same way.
  if (ships > 0) {
    lines.push({
      text: t('silhouettes.anchorCoverage', { withAnchors: ships - shipsWithoutAnchors, ships, without: shipsWithoutAnchors }),
      level: shipsWithoutAnchors > 0 ? 'warn' : 'ok',
    });
  }
  return { lines, failed };
}
