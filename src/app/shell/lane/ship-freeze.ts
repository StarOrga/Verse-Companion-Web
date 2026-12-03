import { claimRootAttr } from '../../core/root-var';

/**
 * ds-ok: ship detail page frozen for this run. The ship detail page (Codex ship, and the same view under
 * HQ > Hangar > ship) keeps its pixels while shared building blocks change around it. The shell marks
 * <html data-sc-ship-freeze> while such a page is open, and styles.scss pins the changed values back there
 * (the primary action's label size). An attribute, not `html:has(sc-codex-detail)`: a `:has()` on the root
 * restyles the document on every DOM change (core/root-var.ts). Delete this file, its call in the shell and
 * the `html[data-sc-ship-freeze]` rules when the freeze ends.
 */
export const SHIP_FREEZE_ATTR = 'data-sc-ship-freeze';

/** `/codex/ship/<class>` or `/hq/hangar/<id>` (not the import page), with or without query and fragment. */
export function isShipDetailUrl(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return /^\/codex\/ship\/[^/]+\/?$/.test(path) || (/^\/hq\/hangar\/[^/]+\/?$/.test(path) && !/^\/hq\/hangar\/import\/?$/.test(path));
}

export function markShipFreeze(owner: object, url: string | null): void {
  claimRootAttr(SHIP_FREEZE_ATTR, owner, url !== null && isShipDetailUrl(url) ? '' : null);
}
