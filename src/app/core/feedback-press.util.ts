/**
 * The feedback tool's presses versus the page's (admin feedback #479).
 *
 * An admin or collaborator points at an element with Alt+click (the
 * capture gesture, `sc-feedback-capture`) and then writes about it in the
 * "Feedback am Ort" dock/bubble or the old feedback panel. Neither is a "click
 * outside" for whatever overlay is open on the page: the search panel, a menu or
 * a filter panel must stay open, or the admin loses the very thing they are
 * describing. Every "a press outside closes me" handler asks `isFeedbackPress`
 * first and bows out when it says yes.
 */

/** Parts of the app that are the feedback UI itself (dock, bubble, aim layer, FABs, capture flash) — never a reference. */
export const FEEDBACK_UI = 'sc-feedback-dock, sc-feedback-fab, sc-user-feedback-fab, sc-feedback-capture, [data-sc-capture-hide]';

/**
 * Is this click the admin's "point at this" gesture (feedback #243)?
 *
 * Only Alt+click (Option+click on a Mac) — everywhere, links included. It has
 * no meaning in the app, and the capture listener cancels the browser's own
 * alt-click (download a link). Ctrl+click is NOT the gesture (admin feedback
 * #482): it opened links in a new tab too often to be useful, so it stays the
 * browser's (new tab, multi-select, …). Ctrl+Alt is skipped on purpose: on a
 * German keyboard that is AltGr.
 *
 * Clicks inside the feedback UI itself never capture.
 */
export function isCaptureClick(ev: MouseEvent, target: Element | null): boolean {
  if (ev.button !== 0 || !target || ev.shiftKey || ev.defaultPrevented) return false;
  if (!ev.altKey || ev.ctrlKey) return false;
  return !target.closest(FEEDBACK_UI);
}

/** True when the node is (inside) the feedback UI. */
export function isFeedbackUi(node: EventTarget | null | undefined): boolean {
  const el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return !!el?.closest(FEEDBACK_UI);
}

/**
 * True when a press belongs to the feedback tool, not to the page: it lands in
 * the feedback UI, or it is the capture gesture (Alt+click) that marks an
 * element. An overlay's outside-press handler ignores it, so marking the open
 * search and then typing in the dock keeps the search open.
 */
export function isFeedbackPress(ev: MouseEvent): boolean {
  const t = ev.target instanceof Element ? ev.target : null;
  if (!t) return false;
  return isFeedbackUi(t) || isCaptureClick(ev, t);
}
