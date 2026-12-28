import { Event, NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError } from '@angular/router';
import type { FeedbackSpot } from '../feedback-context';
import { routePath, sameRoutePath } from './dock-pins';

/**
 * „Hingehen“ (#549): the way from a topic's card to the place it is about. Pure parts; the state is in
 * `FeedbackDockService`, the scrolling and the flash in `sc-feedback-pins-layer`.
 */

/** How long a spot that is not on its page yet (lazy data) is waited for, from the page's arrival (ms). */
export const SPOT_WAIT_MS = 6000;
/** How long the spot stays pointed out (ms); the CSS blinks inside this time. */
export const SPOT_FLASH_MS = 2000;

export interface SpotJump {
  topicId: string;
  /** The topic's stored route. */
  route: string;
  spot: FeedbackSpot | null;
  /** The path the reader arrived on; null while the router is still on its way. */
  page: string | null;
  /** A guard sent the navigation somewhere else: wherever that ends is the topic's page now. */
  redirecting: boolean;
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

/** The element is in view as a whole and no scroll container cuts its middle off. */
export function inView(el: Element, doc: Document): boolean {
  const r = el.getBoundingClientRect();
  const root = doc.documentElement;
  const pad = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  if (r.top < pad || r.left < 0 || r.bottom > root.clientHeight || r.right > root.clientWidth) return false;
  return doc.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).some((hit) => el.contains(hit));
}

/** Bring the element into view, clear of the sticky header (`scroll-padding-top`), through nested scroll containers. */
export function bringIntoView(el: Element, doc: Document): void {
  const root = doc.documentElement;
  const pad = parseFloat(getComputedStyle(root).scrollPaddingTop) || 0;
  const tall = el.getBoundingClientRect().height > root.clientHeight - pad;
  el.scrollIntoView({ block: tall ? 'start' : 'center', inline: 'nearest', behavior: 'instant' });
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

/** The panel lies over at least half of what can be seen of the spot. */
export function coversSpot(panel: Box, spot: Box, vp: { w: number; h: number }): boolean {
  const seen = visibleBox(spot, vp);
  if (!seen) return false;
  const w = Math.min(seen.x + seen.w, panel.x + panel.w) - Math.max(seen.x, panel.x);
  const h = Math.min(seen.y + seen.h, panel.y + panel.h) - Math.max(seen.y, panel.y);
  return w > 0 && h > 0 && (w * h) / (seen.w * seen.h) >= 0.5;
}
