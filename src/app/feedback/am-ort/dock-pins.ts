import type { FeedbackPinState } from '../../core/analytics/events';
import type { FeedbackSpot } from '../feedback-context';
import type { DraftEntry } from '../feedback-draft.service';
import { isPinScope } from '../feedback-draft.types';
import type { PanelStation } from './panel-topics';

/**
 * Pure model of the pins "Feedback am Ort" draws (A7, A8, A10).
 *
 * A pin is either a draft of this account (`user:pin:<uuid>` scope) or an open
 * topic of the panel (`panel-topics.ts`, `panelPins`).
 */

/** Every state a pin can show. `approval` (Freigabe) only ever comes from the admin source. */
export type DockPinState = FeedbackPinState | 'approval';

/** The colour family of a pin (brief A8). */
export type DockPinTone = 'draft' | 'warning' | 'accent' | 'hot' | 'muted';

export interface DockPin {
  /** Stable id: `draft:<scope>` or `topic:<uuid>`. */
  id: string;
  kind: 'draft' | 'topic';
  state: DockPinState;
  /** Topic pins: the step it stands on, what the pins view filters by. */
  station?: PanelStation;
  /** Path + query the pin was written on; null = not tied to a page. */
  route: string | null;
  spot: FeedbackSpot | null;
  /** One-line title (first line of the body, clipped). */
  title: string;
  updatedAt: string;
  /** Draft pins: the draft scope the bubble's composer writes to. */
  scope?: string;
  /** Topic pins: the `admin_feedback` id. */
  topicId?: string;
}

/**
 * Brief A8: Rückfrage = warning, Abnahme = accent, Freigabe = hot (admin only),
 * in Arbeit = grey, Entwurf = speech bubble. Eingegangen reads as "in the queue",
 * the same grey as in Arbeit (round 4, #405).
 */
export function pinTone(state: DockPinState): DockPinTone {
  switch (state) {
    case 'draft':
      return 'draft';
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

/** Draft pins from the account-bound draft store (A7: restored on every device). */
export function draftPins(entries: Iterable<DraftEntry>): DockPin[] {
  const out: DockPin[] = [];
  for (const e of entries) {
    if (!isPinScope(e.scope) || !e.route) continue;
    out.push({
      id: `draft:${e.scope}`,
      kind: 'draft',
      state: 'draft',
      route: e.route,
      spot: e.spot ?? null,
      title: titleOf(e.body),
      updatedAt: e.updatedAt,
      scope: e.scope,
    });
  }
  return out;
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
