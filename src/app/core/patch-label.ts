import { Pipe, PipeTransform } from '@angular/core';

/**
 * How a Star Citizen patch is written on screen. Three levels, the coarsest one is the default:
 *
 * - `patchLabel` "4.10": the patch. Everywhere, unless one of the two below applies.
 * - `releaseLabel` "4.10.3": one single release of the patch. Only where exactly that release is the
 *   subject: a patch note, a test build, a stability verdict, the comparison of two data states.
 * - the stored version as it is ("5.0.0", with the build number beside it): data uploads and their history.
 *
 * A date follows the label it stands next to: beside "4.10" the day 4.10 went live, beside "4.10.3" the
 * day of that release. Comparing, caching and uploading always use the stored version, never a label.
 */
const VERSION = /^\s*v?(\d{1,2})\.(\d{1,2})(?:\.(\d{1,2}))?(?![\d.])/i;

/** "4.10.3" / "5.0.0-LIVE.13486822" → "4.10" / "5.0"; anything that is no version stays as it is. */
export function patchLabel(version: string | null | undefined): string {
  const m = VERSION.exec(version ?? '');
  return m ? `${m[1]}.${m[2]}` : (version ?? '');
}

/** "4.10.3-LIVE.1" → "4.10.3"; the first release drops its zero as RSI writes it: "5.0.0" → "5.0". */
export function releaseLabel(version: string | null | undefined): string {
  const m = VERSION.exec(version ?? '');
  if (!m) return version ?? '';
  return m[3] && Number(m[3]) > 0 ? `${m[1]}.${m[2]}.${m[3]}` : `${m[1]}.${m[2]}`;
}

/**
 * The LIVE version a LIVE release-notes slug names:
 * "star-citizen-alpha-4-10-2-live-release-notes" -> "4.10.2", '' for any other slug. Server twin:
 * `liveVersionOfSlug` in supabase/functions/patch-teaser/_sweep.ts.
 */
export function liveVersionOfSlug(slug: string | null | undefined): string {
  const m = /alpha-(\d{1,2})-(\d{1,2})(?:-(\d{1,2}))?-live/.exec((slug ?? '').toLowerCase());
  return m ? [m[1], m[2], m[3]].filter((x) => x !== undefined).join('.') : '';
}

/** `{{ build.patchVersion | scPatch }}` → "4.10" (see {@link patchLabel}). */
@Pipe({ name: 'scPatch', standalone: true })
export class ScPatchPipe implements PipeTransform {
  transform(version: string | null | undefined): string {
    return patchLabel(version);
  }
}
