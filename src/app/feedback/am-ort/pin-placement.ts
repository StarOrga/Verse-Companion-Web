import { FEEDBACK_CONTEXT_LIMITS, FeedbackRect, FeedbackSpot } from '../feedback-context';

/**
 * Where pins and the bubble go (A1, A7, A9). Pure DOM reads, no Angular, so the
 * fallbacks are unit-testable on a hand-built document.
 */

/** Elements of the feedback surface itself: never a spot, never a click target in aim mode. */
export const DOCK_UI = 'sc-feedback-dock, sc-feedback-fab, sc-user-feedback-fab, [data-sc-capture-hide]';

const MAX_DEPTH = 14;

function cssEscape(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`);
}

/** Ids Angular or a library minted at runtime: they differ on the next load. */
function stableId(id: string): boolean {
  return !!id && !/^(?:ng-|cdk-|mat-|sc-tt-|\d)/.test(id) && !/[0-9a-f]{8,}/i.test(id);
}

function nthOfType(el: Element): number {
  let n = 1;
  for (let sib = el.previousElementSibling; sib; sib = sib.previousElementSibling) {
    if (sib.tagName === el.tagName) n++;
  }
  return n;
}

/**
 * A selector that finds `el` again on the next visit, on this or another device.
 *
 * Prefers what the page states about itself (`data-feedback-name`, a stable id),
 * then a short `tag:nth-of-type` path anchored at the nearest such ancestor.
 * When the layout changes enough that it no longer matches, the pin falls back
 * to the page top (A9) — that is the designed failure, not a bug.
 */
export function selectorFor(el: Element): string {
  const doc = el.ownerDocument;
  const parts: string[] = [];
  let node: Element | null = el;
  for (let depth = 0; node && node !== doc.documentElement && depth < MAX_DEPTH; depth++) {
    const name = node.getAttribute('data-feedback-name');
    if (name) {
      parts.unshift(`[data-feedback-name="${name.replace(/"/g, '\\"')}"]`);
      break;
    }
    const id = node.id;
    if (id && stableId(id) && doc.querySelectorAll(`#${cssEscape(id)}`).length === 1) {
      parts.unshift(`#${cssEscape(id)}`);
      break;
    }
    const tag = node.tagName.toLowerCase();
    if (tag === 'body' || tag === 'main') {
      parts.unshift(tag);
      break;
    }
    parts.unshift(`${tag}:nth-of-type(${nthOfType(node)})`);
    node = node.parentElement;
  }
  const selector = parts.join(' > ');
  return selector.length > FEEDBACK_CONTEXT_LIMITS.selector
    ? parts.slice(-6).join(' > ').slice(0, FEEDBACK_CONTEXT_LIMITS.selector)
    : selector;
}

export function rectOf(el: Element): FeedbackRect {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
}

/** The spot record written with a draft or a topic (contracts §3, `FeedbackSpot`). */
export function spotOf(el: Element, label: string, win: Window, beta?: FeedbackSpot['beta']): FeedbackSpot {
  return {
    selector: selectorFor(el),
    label,
    rect: rectOf(el),
    viewport: { w: win.innerWidth, h: win.innerHeight },
    ...(beta ? { beta: { ...beta } } : {}),
  };
}

/** Find a spot's element again; null when it is gone, hidden or the selector is unreadable. */
export function locateSpot(spot: FeedbackSpot | null | undefined, doc: Document): Element | null {
  if (!spot?.selector) return null;
  let el: Element | null;
  try {
    el = doc.querySelector(spot.selector);
  } catch {
    // Swallowed on purpose: a stored selector is client data and may be unparsable (SyntaxError);
    // "spot not found" is the designed answer, and it would fire on every pin re-placement.
    return null;
  }
  if (!el || el.closest(DOCK_UI)) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return el;
}

export type PinPlacement =
  | { kind: 'anchored'; el: Element }
  /** A9: the spot is not on the page any more (or never had one) — the pin moves to the page top. */
  | { kind: 'top'; reason: 'gone' | 'none' };

export function placePin(spot: FeedbackSpot | null | undefined, doc: Document): PinPlacement {
  if (!spot) return { kind: 'top', reason: 'none' };
  const el = locateSpot(spot, doc);
  return el ? { kind: 'anchored', el } : { kind: 'top', reason: 'gone' };
}

/**
 * Room a pin keeps from the edge of the visible area: 4px air plus its 2px ring
 * (`box-shadow: 0 0 0 2px`), which draws outside the box and was cut off first.
 */
export const PIN_EDGE = 6;

/** The pin's box per kind: a draft's speech bubble 34×30 (A8), a numbered pin 28×28, 36×36 in the pins view. */
export function pinSize(draft: boolean, big = false): { w: number; h: number } {
  if (draft) return { w: 34, h: 30 };
  return big ? { w: 36, h: 36 } : { w: 28, h: 28 };
}

/** Topics about the same element would cover each other: each next pin moves one place to the left, then down. */
export function besideOthers(
  at: { x: number; y: number },
  size: { w: number; h: number },
  taken: readonly { x: number; y: number }[],
  edge = PIN_EDGE,
): { x: number; y: number } {
  let { x, y } = at;
  for (let tries = 0; tries < 60 && taken.some((t) => Math.abs(t.x - x) < size.w && Math.abs(t.y - y) < size.h); tries++) {
    x -= size.w + edge;
    if (x < edge) {
      x = at.x;
      y += size.h + edge;
    }
  }
  return { x, y };
}

/**
 * The area a fixed pin can be seen in: the layout viewport WITHOUT the page
 * scrollbar. `window.innerWidth` counts the scrollbar, so a pin clamped to it
 * slid under the scrollbar at the right edge and was cut off (admin feedback
 * #468, a pin on the header's avatar).
 */
export function pinViewport(doc: Document): { w: number; h: number } {
  const root = doc.documentElement;
  const win = doc.defaultView;
  return {
    w: root.clientWidth || win?.innerWidth || 0,
    h: root.clientHeight || win?.innerHeight || 0,
  };
}

/**
 * Viewport coordinates of an anchored pin: the element's top-right corner,
 * clamped so the WHOLE pin — its real size and ring — stays inside `vp`
 * (pass `pinViewport`, never `innerWidth`/`innerHeight`).
 */
export function pinPoint(
  rect: FeedbackRect,
  vp: { w: number; h: number },
  size: number | { w: number; h: number } = 28,
  edge = PIN_EDGE,
): { x: number; y: number; visible: boolean } {
  const { w, h } = typeof size === 'number' ? { w: size, h: size } : size;
  const x = Math.min(Math.max(rect.x + rect.w - w / 2, edge), vp.w - w - edge);
  const y = Math.min(Math.max(rect.y - h / 2, edge), vp.h - h - edge);
  const visible = rect.y + rect.h > 0 && rect.y < vp.h && rect.x + rect.w > 0 && rect.x < vp.w;
  return { x: Math.round(x), y: Math.round(y), visible };
}

export interface BubblePlacement {
  top: number;
  left: number;
  /**
   * Which side of the anchor the bubble opened on; the tail points the other
   * way. `over`: the anchor fills the view (a whole panel, the page), so there
   * is no room beside it — the bubble sits over its top edge, without a tail.
   */
  side: 'below' | 'above' | 'over';
  /** Tail position from the bubble's left edge. */
  tailX: number;
  /** Height cap so the bubble is never clipped by the viewport. */
  maxHeight: number;
}

/** Below this much room beside the anchor the bubble would be a slit with a scrollbar (#463). */
const MIN_ROOM = 280;

/**
 * Put the bubble next to its anchor (A1): below it by default, above when the
 * space below is smaller, horizontally centred on the anchor and clamped into
 * the viewport. The height is capped to the chosen side's room, so the bubble
 * scrolls inside instead of being cut off at the edge.
 *
 * An anchor that leaves no usable room on either side (a picked panel or the
 * page as a whole) gets the bubble laid over its top edge with the full
 * viewport height to grow into — a fixed 120px floor cut the text box off
 * there (#463). `vp.h` is the usable height: the caller passes the dock's top
 * edge, so a bubble never slides under the dock.
 */
export function placeBubble(
  anchor: FeedbackRect,
  size: { w: number; h: number },
  vp: { w: number; h: number },
  margin = 8,
  gap = 14,
): BubblePlacement {
  const w = Math.min(size.w, vp.w - 2 * margin);
  const centre = anchor.x + anchor.w / 2;
  const left = Math.min(Math.max(centre - w / 2, margin), vp.w - margin - w);
  const tailX = Math.round(Math.min(Math.max(centre - left, 16), w - 16));
  const below = vp.h - (anchor.y + anchor.h) - gap - margin;
  const above = anchor.y - gap - margin;
  if (Math.max(below, above) < Math.min(size.h, MIN_ROOM)) {
    const room = Math.max(vp.h - 2 * margin, 120);
    const h = Math.min(size.h, room);
    const top = Math.min(Math.max(anchor.y + gap, margin), vp.h - margin - h);
    return { top: Math.round(Math.max(top, margin)), left: Math.round(left), side: 'over', tailX, maxHeight: Math.round(room) };
  }
  const side: 'below' | 'above' = size.h <= below || below >= above ? 'below' : 'above';
  const room = Math.max(side === 'below' ? below : above, 120);
  const h = Math.min(size.h, room);
  const top = side === 'below'
    ? Math.min(anchor.y + anchor.h + gap, vp.h - margin - h)
    : Math.max(anchor.y - gap - h, margin);
  return { top: Math.round(Math.max(top, margin)), left: Math.round(left), side, tailX, maxHeight: Math.round(room) };
}

/**
 * The height a bubble needs to show everything without scrolling, border included.
 * `scrollHeight` alone stops at the padding edge: the 1px border top and bottom were
 * missing, the height cap came out 2px short and the bubble scrolled by those few
 * pixels although the viewport had room (admin feedback #466). Read through the
 * cap too: `offsetHeight - clientHeight` is the frame (border + a horizontal
 * scrollbar), `scrollHeight` the full content whatever the current cap.
 */
export function naturalHeight(el: Pick<HTMLElement, 'scrollHeight' | 'offsetHeight' | 'clientHeight'>): number {
  return el.scrollHeight + Math.max(0, el.offsetHeight - el.clientHeight);
}

/**
 * The bubble a „Melden“ (the page as a whole) opens: it rises out of the
 * report button in the dock instead of pointing at some element (#463).
 * Horizontally it starts a little left of the button and is clamped into the
 * viewport; vertically it stands on the dock (CSS `bottom`), so it grows upward
 * as images join and never covers the dock. Returns the left edge and the
 * tail's x inside the bubble.
 */
export function dockBubbleX(button: FeedbackRect, width: number, vpW: number, margin = 8): { left: number; tailX: number } {
  const w = Math.min(width, vpW - 2 * margin);
  const centre = button.x + button.w / 2;
  const left = Math.min(Math.max(button.x - 12, margin), vpW - margin - w);
  return { left: Math.round(left), tailX: Math.round(Math.min(Math.max(centre - left, 16), w - 16)) };
}
