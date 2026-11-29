import type { TurnItem } from '../../admin/feedback/am-ort/admin-turn.logic';
import { displayTitle } from '../../admin/feedback/feedback.types';
import type { DockPin, DockPinState } from './dock-pins';

/**
 * The admin side of "Feedback am Ort" (bundle R, `src/app/admin/feedback/am-ort/`) as dock pins.
 * Contract: docs/concepts/20261128-1255-feedback-panel-neu/briefs/slot-admin.md.
 *
 * Freigabe -> `approval` (hot), Rückfrage-Entwurf -> `waiting` (warning), Abnahme -> `review` (accent).
 */
const STATE: Record<TurnItem['kind'], DockPinState> = {
  release: 'approval',
  question: 'waiting',
  review: 'review',
};

export function adminTurnPins(items: readonly TurnItem[]): DockPin[] {
  return items.map((item) => ({
    id: `admin:${item.row.id}`,
    kind: 'admin' as const,
    state: STATE[item.kind],
    route: item.row.route ?? null,
    spot: item.row.spot ?? null,
    title: displayTitle(item.row, 80),
    updatedAt: item.row.updated_at,
    topicId: item.row.id,
  }));
}
