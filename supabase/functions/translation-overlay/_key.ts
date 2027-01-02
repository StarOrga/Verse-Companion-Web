// Validates the query of translation-overlay and maps it to the R2 key
// (translation-overlay/<lang>/<build_id|latest>.json), or null when it is malformed.
// `ns` selects a slice the orchestrator writes next to latest.json: `rooms` = room labels
// (translation-overlay/<lang>/rooms.json, E14), `descriptions` = ship descriptions (#580).
// A slice has no per-build variant.

export const OVERLAY_NAMESPACES = ['rooms', 'descriptions'] as const;

export function overlayObjectKey(
  lang: string | null,
  buildId: string | null,
  langRe: RegExp,
  buildRe: RegExp,
  ns: string | null = null,
): string | null {
  if (!lang || !langRe.test(lang)) return null;
  if (ns !== null && ns !== '') {
    if (!(OVERLAY_NAMESPACES as readonly string[]).includes(ns)) return null;
    if (buildId !== null && buildId !== '') return null;
    return `translation-overlay/${lang}/${ns}.json`;
  }
  if (buildId !== null && buildId !== '' && !buildRe.test(buildId)) return null;
  return `translation-overlay/${lang}/${buildId ? buildId : 'latest'}.json`;
}
