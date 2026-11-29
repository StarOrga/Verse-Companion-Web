import type { FeedbackPinState } from '../../core/analytics/events';
import type { FeedbackSpot } from '../feedback-context';
import type { DraftEntry } from '../feedback-draft.service';
import { isPinScope } from '../feedback-draft.types';
import { AuthorFeedbackRow, UserFeedbackStatus, rowUserStatus } from '../user-feedback.types';

/**
 * Pure model of the pins "Feedback am Ort" draws (A7, A8, A10).
 *
 * One list feeds three surfaces: the pins on the page, the dock's counters and
 * the "Alle Themen" sheet. A pin is either a draft of this account
 * (`user:pin:<uuid>` scope), one of the user's own topics (`my_feedback`), or
 * an admin pin handed in by bundle R through {@link FeedbackDockPinSource}
 * (Freigabe / Abnahme / Rückfrage-Entwurf — see briefs/slot-admin.md).
 */

/** Every state a pin can show. `approval` (Freigabe) only ever comes from the admin source. */
export type DockPinState = FeedbackPinState | 'approval';

/** The colour family of a pin (brief A8). */
export type DockPinTone = 'draft' | 'warning' | 'accent' | 'hot' | 'muted';

export interface DockPin {
  /** Stable id: `draft:<scope>`, `topic:<uuid>` or the admin source's own id. */
  id: string;
  kind: 'draft' | 'topic' | 'admin';
  state: DockPinState;
  /** Path + query the pin was written on; null = not tied to a page. */
  route: string | null;
  spot: FeedbackSpot | null;
  /** One-line title (first line of the body, clipped). */
  title: string;
  updatedAt: string;
  /** Draft pins: the draft scope the bubble's composer writes to. */
  scope?: string;
  /** Topic and admin pins: the `admin_feedback` id. */
  topicId?: string;
  /** Topic pins: may the author still withdraw it. */
  canDelete?: boolean;
  /** Admin pins: the short state line ("Freigabe", "Abnahme steht aus"). */
  note?: string;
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

/** States that still hang on the page. Live and Nicht umgesetzt live in the sheet only. */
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

/** The user's own topics as pins. Topics filed in the old panel have no route and stay sheet-only. */
export function topicPins(rows: readonly AuthorFeedbackRow[]): DockPin[] {
  return rows.map((row) => ({
    id: `topic:${row.id}`,
    kind: 'topic' as const,
    state: rowUserStatus(row) as UserFeedbackStatus,
    route: row.route ?? null,
    spot: row.spot ?? null,
    title: titleOf(row.body),
    updatedAt: row.updated_at,
    topicId: row.id,
    canDelete: !!row.can_delete,
  }));
}

/** Pins that hang on the page at `route`: same path, still open. */
export function pinsOnPage(pins: readonly DockPin[], route: string): DockPin[] {
  return pins.filter((p) => isOpenPinState(p.state) && sameRoutePath(p.route, route));
}

/** The dock's counters (round 4: "2 Entwürfe · 4 hier", "1 wartet auf dich"). */
export interface DockCounts {
  drafts: number;
  here: number;
  waiting: number;
}

export function dockCounts(pins: readonly DockPin[], route: string): DockCounts {
  return {
    drafts: pins.filter((p) => p.kind === 'draft').length,
    here: pinsOnPage(pins, route).length,
    waiting: pins.filter((p) => p.kind === 'topic' && p.state === 'waiting').length,
  };
}

/** The groups of the "Alle Themen" sheet, in display order (A10). */
export type OverviewGroup = 'waiting' | 'received' | 'in_progress' | 'live' | 'drafts';
export const OVERVIEW_GROUPS: readonly OverviewGroup[] = ['waiting', 'received', 'in_progress', 'live', 'drafts'];

/** Which group a pin belongs to. Nicht umgesetzt closes a topic, so it sits with Live. */
export function groupOf(pin: DockPin): OverviewGroup {
  switch (pin.state) {
    case 'draft':
      return 'drafts';
    case 'waiting':
    case 'review':
    case 'approval':
      return 'waiting';
    case 'received':
      return 'received';
    case 'live':
    case 'declined':
      return 'live';
    default:
      return 'in_progress';
  }
}

export type OverviewScope = 'page' | 'all';
export type OverviewFilter = 'all' | OverviewGroup;

/** Scope (Diese Seite | Überall) and state filter, newest first inside each group. */
export function overviewGroups(
  pins: readonly DockPin[],
  scope: OverviewScope,
  route: string,
  filter: OverviewFilter,
): { group: OverviewGroup; pins: DockPin[] }[] {
  const inScope = scope === 'page' ? pins.filter((p) => sameRoutePath(p.route, route)) : [...pins];
  return OVERVIEW_GROUPS.filter((g) => filter === 'all' || filter === g)
    .map((group) => ({
      group,
      pins: inScope
        .filter((p) => groupOf(p) === group)
        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0)),
    }))
    .filter((g) => g.pins.length > 0);
}

/** Per-group counts for the filter chips, in the same scope as the list. */
export function overviewCounts(
  pins: readonly DockPin[],
  scope: OverviewScope,
  route: string,
): Record<OverviewFilter, number> {
  const inScope = scope === 'page' ? pins.filter((p) => sameRoutePath(p.route, route)) : pins;
  const counts: Record<OverviewFilter, number> = { all: inScope.length, waiting: 0, received: 0, in_progress: 0, live: 0, drafts: 0 };
  for (const p of inScope) counts[groupOf(p)]++;
  return counts;
}

/**
 * The analytics state of a pin (`feedback:pin_open`). `approval` is an admin
 * step the event vocabulary folds into `waiting` ("waits on someone").
 */
export function pinEventState(state: DockPinState): FeedbackPinState {
  return state === 'approval' ? 'waiting' : state;
}

/** Split a route into what `[routerLink]` + `[queryParams]` need for a real anchor. */
export function routeLink(route: string | null | undefined): { path: string; query: Record<string, string> } | null {
  const r = (route ?? '').trim();
  if (!r.startsWith('/')) return null;
  const [beforeHash] = r.split('#');
  const q = beforeHash.indexOf('?');
  const path = q >= 0 ? beforeHash.slice(0, q) : beforeHash;
  const query: Record<string, string> = {};
  if (q >= 0) {
    for (const [k, v] of new URLSearchParams(beforeHash.slice(q + 1))) query[k] = v;
  }
  return { path, query };
}
