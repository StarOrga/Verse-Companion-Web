import type { FeedbackPinState } from '../../core/analytics/events';
import type { FeedbackSpot } from '../feedback-context';
import type { PanelStation } from './panel-topics';

/**
 * Pure model of the pins "Feedback am Ort" draws (A7, A8, A10).
 *
 * A pin is an open topic of the panel (`panel-topics.ts`, `panelPins`).
 *
 * Unsent text is never a pin (#480): it stays in the open bubble and follows
 * the writer to another spot or page; closing it offers an undo toast.
 */

/** Every state a pin can show. `approval` (Freigabe) only ever comes from the admin source. */
export type DockPinState = Exclude<FeedbackPinState, 'draft'> | 'approval';

/** The colour family of a pin (brief A8). */
export type DockPinTone = 'warning' | 'accent' | 'hot' | 'muted';

export interface DockPin {
  /** Stable id: `topic:<uuid>`. */
  id: string;
  state: DockPinState;
  /** The step the topic stands on, what the pins view filters by. */
  station: PanelStation;
  /** Path + query the pin was written on; null = not tied to a page. */
  route: string | null;
  spot: FeedbackSpot | null;
  /** One-line title (first line of the body, clipped). */
  title: string;
  updatedAt: string;
  /** The `admin_feedback` id. */
  topicId: string;
}

/**
 * Brief A8: Rückfrage = warning, Abnahme = accent, Freigabe = hot (admin only),
 * in Arbeit = grey. Eingegangen reads as "in the queue",
 * the same grey as in Arbeit (round 4, #405).
 */
export function pinTone(state: DockPinState): DockPinTone {
  switch (state) {
    case 'waiting':
      return 'warning';
    case 'review':
    case 'live':
      return 'accent';
    case 'approval':
      return 'hot';
    default:
      return 'muted';
  }
}

/** States that still hang on the page. Live and Nicht umgesetzt live in the panel only. */
export function isOpenPinState(state: DockPinState): boolean {
  return state !== 'live' && state !== 'declined';
}

/** The path part of a route: pins match a page regardless of its filters. */
export function routePath(route: string | null | undefined): string {
  const r = (route ?? '').trim();
  if (!r) return '';
  const cut = r.search(/[?#]/);
  const path = cut >= 0 ? r.slice(0, cut) : r;
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

export function sameRoutePath(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = routePath(a);
  return !!pa && pa === routePath(b);
}

const TITLE_MAX = 80;

/** First non-empty line of a body, markdown images dropped, clipped for one row. */
export function titleOf(body: string | null | undefined): string {
  const lines = (body ?? '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .split('\n')
    .map((l) => l.replace(/^[#>*\-\s]+/, '').trim())
    .filter(Boolean);
  const first = lines[0] ?? '';
  return first.length > TITLE_MAX ? `${first.slice(0, TITLE_MAX - 1).trimEnd()}…` : first;
}

/** Pins that hang on the page at `route`: same path, still open. */
export function pinsOnPage(pins: readonly DockPin[], route: string): DockPin[] {
  return pins.filter((p) => isOpenPinState(p.state) && sameRoutePath(p.route, route));
}

/**
 * The analytics state of a pin (`feedback:pin_open`). `approval` is an admin
 * step the event vocabulary folds into `waiting` ("waits on someone").
 */
export function pinEventState(state: DockPinState): FeedbackPinState {
  return state === 'approval' ? 'waiting' : state;
}
