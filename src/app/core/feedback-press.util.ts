/**
 * The feedback tool's presses versus the page's (admin feedback #479).
 *
 * An admin or collaborator points at an element with Shift+click (the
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
 * The feedback tool of admins and collaborators (the "Feedback am Ort" dock with its bubble,
 * aim layer and pins, the old admin panel, the capture flash) — the part that has to stay
 * usable while the page shows a modal popup, a lightbox or an element in full screen
 * (admin feedback #496): the admin describes exactly what that popup shows. The viewers'
 * `sc-user-feedback-fab` is not part of it; it stays behind a modal like the rest of the page.
 */
export const FEEDBACK_TOOL_UI = 'sc-feedback-dock, sc-feedback-fab, sc-feedback-capture';

/**
 * Is this click the admin's "point at this" gesture (feedback #243)?
 *
 * Only Shift+click — everywhere, links included (admin feedback #496). It was
 * Alt+click until then, but on a link the browser's own Alt+click downloads the
 * page as an HTML file, and that slipped through too often. The capture listener
 * cancels the click (and the mousedown), so the browser's Shift+click — a link
 * in a new window, extending a text selection — never runs along with it.
 * Ctrl+click is NOT the gesture (admin feedback #482): it stays the browser's
 * (new tab, multi-select, …). A chord with Ctrl, Alt or ⌘ (Ctrl+Shift = new
 * tab in the foreground, AltGr = Ctrl+Alt) is never the gesture either.
 *
 * Clicks inside the feedback UI itself never capture.
 */
export function isCaptureClick(ev: MouseEvent, target: Element | null): boolean {
  if (ev.button !== 0 || !target || ev.defaultPrevented) return false;
  if (!ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
  return !target.closest(FEEDBACK_UI);
}

/** True when the node is (inside) the feedback UI. */
export function isFeedbackUi(node: EventTarget | null | undefined): boolean {
  const el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return !!el?.closest(FEEDBACK_UI);
}

/**
 * True when a press belongs to the feedback tool, not to the page: it lands in
 * the feedback UI, or it is the capture gesture (Shift+click) that marks an
 * element. An overlay's outside-press handler ignores it, so marking the open
 * search and then typing in the dock keeps the search open.
 */
export function isFeedbackPress(ev: MouseEvent): boolean {
  const t = ev.target instanceof Element ? ev.target : null;
  if (!t) return false;
  return isFeedbackUi(t) || isCaptureClick(ev, t);
}
