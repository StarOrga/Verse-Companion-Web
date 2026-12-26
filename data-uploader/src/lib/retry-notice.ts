/**
 * What the renderer needs of `retry-limit`: what this run lost per part, whether
 * it was started by the uploader itself, and the sentence for a part automatic
 * runs gave up on.
 */

import { t } from './i18n.js';
import type { DonePart } from './done-parts.js';
import { MAX_AUTO_ATTEMPTS, type GaveUpPart, type LimitedPart } from './retry-limit.js';

const NAMES_SHOWN = 8;

/** Set where a run or a resume starts; everything the operator clicked is manual. */
export const currentRun = { automatic: false };

const lost: Record<LimitedPart, string[]> = { hulls: [], silhouettes: [] };

/** What the last attempt at this part could not build or upload. */
export function setLost(part: LimitedPart, names: readonly string[]): void {
  lost[part] = [...names];
}

/** "A, B, C +12" */
export function shortNames(names: readonly string[]): string {
  const more = names.length - NAMES_SHOWN;
  return names.slice(0, NAMES_SHOWN).join(', ') + (more > 0 ? ` +${more}` : '');
}

/** The warning naming the parts and what failed in them; '' when nothing was given up. */
export function gaveUpText(parts: readonly GaveUpPart[] | undefined): string {
  if (!parts?.length) return '';
  const list = parts
    .map((p) => t(`subthemes.names.${p.part}`) + (p.failed.length ? ` (${shortNames(p.failed)})` : ''))
    .join('; ');
  return t('subthemes.gaveUp', { n: MAX_AUTO_ATTEMPTS, parts: list });
}

/** The Done tile of a part the run left out: unchanged on the server, or given up. */
export function leftOutPart(part: LimitedPart, gaveUp: readonly GaveUpPart[] | undefined): DonePart {
  const hit = gaveUp?.filter((g) => g.part === part) ?? [];
  return hit.length ? { kind: 'missing', warn: gaveUpText(hit) } : { kind: 'skipped' };
}

/** Count the attempt. Returns the warning once automatic runs give the part up, else ''. */
export async function noteIncomplete(
  part: LimitedPart,
  count: (part: LimitedPart, run: { automatic: boolean; failed: string[] }) => Promise<boolean>,
): Promise<string> {
  const gaveUp = await count(part, { automatic: currentRun.automatic, failed: lost[part] }).catch(() => false);
  return gaveUp ? gaveUpText([{ part, failed: lost[part] }]) : '';
}
