import { Wallpaper } from './starscape.service';
import {
  REVEAL_PHASE_MS,
  REVEAL_ITEM_IN_MS,
  REVEAL_WINDOW_DAYS,
  RevealPlan,
  isUnseen,
  planReveal,
} from '../shared/new-reveal/new-reveal';

export { prefersReducedMotion } from '../shared/new-reveal/new-reveal';

/**
 * The staged first load of the gallery (batch concept 20261115-2122, B1.7; the
 * binding motion spec is "B1.7 motion spec" in that concept's parity.md), built
 * on the shared "what's new" reveal (#508, `shared/new-reveal/`):
 *
 *   phase 1  announced "Neu in der Galerie" - tiles not seen yet (published within
 *            {@link NEW_WINDOW_DAYS} and after the gallery's last-seen mark)
 *   phase 2  announced "Sammlung"           - tiles in the reader's Sammlung (up-voted)
 *   phase 3  unannounced                    - every other painted tile, staggered
 *
 * Pure planning; the component turns it into CSS custom properties. An empty set
 * skips its phase and the timeline closes up, so a batch already seen is never
 * announced twice.
 */

export const NEW_WINDOW_DAYS = REVEAL_WINDOW_DAYS;
export const PHASE_MS = REVEAL_PHASE_MS;
export const TILE_IN_MS = REVEAL_ITEM_IN_MS;

export const STAGE_NEW_KEY = 'verse.reveal.gallery';
export const STAGE_SAMMLUNG_KEY = 'starscape.stage.sammlung';

export type StagePlan = RevealPlan;

export function isNew(w: Wallpaper, now: number, seenAt: number | null = null): boolean {
  return isUnseen(w.publishedAt, seenAt, now);
}

/** Plan the staged load for the painted tiles, or null when there is nothing to stage. */
export function planStage(
  tiles: readonly Wallpaper[],
  collected: ReadonlySet<string>,
  now: number,
  seenAt: number | null = null,
): StagePlan | null {
  const ids = tiles.map((w) => w.imageId);
  return planReveal(ids, [
    { key: STAGE_NEW_KEY, ids: tiles.filter((w) => isNew(w, now, seenAt)).map((w) => w.imageId) },
    { key: STAGE_SAMMLUNG_KEY, ids: ids.filter((id) => collected.has(id)) },
  ]);
}
