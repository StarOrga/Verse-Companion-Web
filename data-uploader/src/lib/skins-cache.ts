/**
 * Which 3D build cache (`skins-<label>`) belongs to an extract. The label is the
 * one of the extract folder (`LIVE-4.10.0` → `4.10.0`), not the patch version:
 * a models-only run may reuse an extract that was made under an older label and
 * must continue the hulls built next to it. The build and the cleanup both ask
 * here, or the cleanup reclaims the very cache the build just filled.
 */

/** Dir-name prefix of a 3D build cache. */
export const SKINS_CACHE_PREFIX = 'skins-';

export function skinsCacheLabel(extractDir: string, channel: string, patchVersion: string): string {
  const folder = extractDir.split(/[\\/]/).filter(Boolean).pop() ?? '';
  return folder.replace(`${channel}-`, '') || patchVersion;
}
