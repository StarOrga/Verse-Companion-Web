import { Event, NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError, Router } from '@angular/router';
import type { FeedbackSpot } from '../feedback-context';
import { routePath, sameRoutePath } from './dock-pins';
import { locateSpot } from './pin-placement';

/**
 * „Hingehen“ (#549, #554): the way from a topic's card or a page tile to the place it is about. Pure parts; the
 * state is in `FeedbackDockService` (classic board: `SpotJumpService`), the scrolling and the flash in `spot-follow.ts`.
 */

/** How long a spot that is not on its page yet (lazy data) is waited for, from the page's arrival (ms). */
export const SPOT_WAIT_MS = 6000;
/** How long the spot stays pointed out (ms); the CSS blinks inside this time. */
export const SPOT_FLASH_MS = 2000;
/** A spot still missing after this long: its topic's bubble opens at the page top meanwhile (ms). */
export const SPOT_PATIENCE_MS = 1500;
/** Widths this close to the author's lay the page out the same way (a scrollbar more or less). */
const SAME_WIDTH = 0.05;
/** A drift below this many px is not corrected. */
const DRIFT_PX = 6;

export interface SpotJump {
  topicId: string;
  /** The topic's stored route. */
  route: string;
  spot: FeedbackSpot | null;
  /** The path the reader arrived on; null while the router is still on its way. */
  page: string | null;
  /** A guard sent the navigation somewhere else: wherever that ends is the topic's page now. */
  redirecting: boolean;
  /** The topic's bubble opens at the spot (from its card); a page tile only points the pin out. */
  bubble: boolean;
}

/** The jump a link starts. The router skips a navigation to the address on screen, so there the page is reached at once. */
export function startJump(router: Router, link: { path: string; query: Record<string, string> }, to: Pick<SpotJump, 'topicId' | 'route' | 'spot' | 'bubble'>): SpotJump {
  const target = router.serializeUrl(router.createUrlTree([link.path], { queryParams: link.query }));
  return { ...to, page: target === router.url ? routePath(router.url) : null, redirecting: false };
}

/** The jump after a router event; null = the reader went somewhere else, or the page did not open. */
export function jumpAfter(jump: SpotJump, e: Event): SpotJump | null {
  if (e instanceof NavigationEnd) {
    const here = routePath(e.urlAfterRedirects);
    // The page itself may rewrite its query after the arrival; only another path ends the jump.
    if (jump.page !== null) return here === jump.page ? jump : null;
    return jump.redirecting || sameRoutePath(e.url, jump.route) || here === routePath(jump.route) ? { ...jump, page: here } : null;
  }
  if (jump.page !== null) return jump;
  if (e instanceof NavigationError) return null;
  if (e instanceof NavigationCancel) {
    if (e.code === NavigationCancellationCode.Redirect) return { ...jump, redirecting: true };
    // A superseded navigation is answered by the end of the one that took over.
    return e.code === NavigationCancellationCode.SupersededByNewNavigation ? jump : null;
  }
  return jump;
}

interface View {
  /** Height of the visible page, and what the sticky header takes of it. */
  h: number;
  w: number;
  pad: number;
}

function viewOf(doc: Document): View {
  const root = doc.documentElement;
  return { h: root.clientHeight, w: root.clientWidth, pad: parseFloat(getComputedStyle(root).scrollPaddingTop) || 0 };
}

/**
 * Where the top of a spot taller than the view belongs, or null for one that fits. Such a spot („Ganze Seite“, a long
 * section) has no middle to show: what the author looked at is told by how far they had scrolled past its top
 * (`rect.y`, #554), in proportion when the page is laid out for another width now.
 */
function wantedTop(el: Element, spot: FeedbackSpot, view: View): number | null {
  const h = el.getBoundingClientRect().height;
  if (h <= view.h - view.pad) return null;
  const { rect, viewport } = spot;
  if (!(rect?.h > 0 && viewport?.w > 0)) return view.pad;
  if (Math.abs(view.w / viewport.w - 1) < SAME_WIDTH) return rect.y;
  return rect.y < 0 ? (rect.y * h) / rect.h : view.pad;
}

/** A spot taller than the view: it is aligned to a scroll position, not brought into view. */
export function isTall(el: Element, spot: FeedbackSpot, doc: Document): boolean {
  return wantedTop(el, spot, viewOf(doc)) !== null;
}

/**
 * The spot stands where the reader should see it: a tall one at the author's scroll position, any other in view as a
 * whole, with no scroll container cutting its middle off. `clear`: px at the bottom that something else covers.
 */
export function inPlace(el: Element, spot: FeedbackSpot, doc: Document, clear = 0): boolean {
  const view = viewOf(doc);
  const r = el.getBoundingClientRect();
  const top = wantedTop(el, spot, view);
  if (top !== null) return Math.abs(r.top - top) <= DRIFT_PX;
  if (r.top < view.pad || r.left < 0 || r.bottom > view.h - clear || r.right > view.w) return false;
  return doc.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).some((hit) => el.contains(hit));
}

/** Scroll the spot to its place, clear of the sticky header (`scroll-padding-top`), through nested scroll containers. */
export function bringIntoPlace(el: Element, spot: FeedbackSpot, doc: Document, clear = 0): void {
  const top = wantedTop(el, spot, viewOf(doc));
  if (top === null) el.scrollIntoView({ block: clear ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
  else doc.defaultView?.scrollBy({ top: el.getBoundingClientRect().top - top, behavior: 'instant' });
}

/**
 * The spot's element is gone (a release rebuilt the page): go as near as its record allows. The nearest box around it
 * that is still there, else the author's scroll position, else the section it was in.
 */
export function goNear(spot: FeedbackSpot, doc: Document): void {
  const view = viewOf(doc);
  const box = nearestBox(spot, doc);
  if (box && box.getBoundingClientRect().height <= view.h - view.pad) return box.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  if (spot.scroll && Math.abs(view.w / spot.viewport.w - 1) < SAME_WIDTH) doc.defaultView?.scrollTo({ top: spot.scroll, behavior: 'instant' });
  else box?.scrollIntoView({ block: 'start', behavior: 'instant' });
}

/** The closest surviving ancestor along the stored path; the root it starts from is the page itself, not a place on it. */
function nearestBox(spot: FeedbackSpot, doc: Document): Element | null {
  const path = spot.selector.split(' > ');
  for (let n = path.length - 1; n > 1; n--) {
    const el = locateSpot({ ...spot, selector: path.slice(0, n).join(' > ') }, doc);
    if (el) return el;
  }
  return null;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The visible part of a box, `pad` px around it; null when nothing of it is in view. */
export function visibleBox(r: Box, vp: { w: number; h: number }, pad = 0): Box | null {
  const x = Math.max(0, r.x - pad);
  const y = Math.max(0, r.y - pad);
  const w = Math.min(vp.w, r.x + r.w + pad) - x;
  const h = Math.min(vp.h, r.y + r.h + pad) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}
