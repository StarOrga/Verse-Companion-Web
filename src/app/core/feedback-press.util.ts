/**
 * The feedback tool's presses versus the page's (admin feedback #479).
 *
 * An admin or collaborator points at an element with Ctrl+Alt+click (the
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
 * Are exactly the capture gesture's modifiers held: Ctrl+Alt, on a Mac ⌘+⌥ (admin feedback #540)?
 *
 * Each modifier alone has a click action of its own in the browser: Ctrl opens a tab (#482), Alt
 * downloads a link (#496), Shift opens a window and extends the text selection (#540). A letter
 * starts the type-to-search of the Codex pages and types into the field that holds the caret. F2
 * did neither, but the hand resting on the keyboard had to leave it to get there. Ctrl and Alt
 * sit under that hand, type nothing, and nobody clicks with both held; what the browser would
 * still do with such a click, the capture listener cancels.
 *
 * - AltGr on Windows is Ctrl+Alt to a mouse event, so AltGr+click points too. Harmless: it has
 *   no click action to lose.
 * - ⌘ stands in for Ctrl because Ctrl+click is the context menu on a Mac and sends no click.
 * - With Shift on top it is another chord and stays the browser's or the page's own.
 */
export function isFeedbackChord(ev: MouseEvent | KeyboardEvent): boolean {
  return (ev.ctrlKey || ev.metaKey) && ev.altKey && !ev.shiftKey;
}

/**
 * Is this keydown the one that completes the chord? AltGr (`AltGraph`) is not: it is held to
 * type @ or €, which must not look like the start of a gesture.
 */
export function isFeedbackKey(ev: KeyboardEvent): boolean {
  return (ev.key === 'Control' || ev.key === 'Alt' || ev.key === 'Meta') && isFeedbackChord(ev);
}

/**
 * Is this click the admin's "point at this" gesture (feedback #243)?
 *
 * A left click with Ctrl+Alt (`isFeedbackChord`), everywhere, links included. A click with only
 * one of them, or with Shift, is never the gesture: it stays the browser's or the page's own.
 * The capture listener cancels the click (and the mousedown), so what was clicked does not act.
 *
 * Clicks inside the feedback UI itself never capture.
 */
export function isCaptureClick(ev: MouseEvent, target: Element | null): boolean {
  if (ev.button !== 0 || !isFeedbackChord(ev) || !target || ev.defaultPrevented) return false;
  return !target.closest(FEEDBACK_UI);
}

/** True when the node is (inside) the feedback UI. */
export function isFeedbackUi(node: EventTarget | null | undefined): boolean {
  const el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return !!el?.closest(FEEDBACK_UI);
}

/**
 * True when a press belongs to the feedback tool, not to the page: it lands in
 * the feedback UI, or it is the capture gesture (Ctrl+Alt+click) that marks
 * an element. An overlay's outside-press handler ignores it, so marking the open
 * search and then typing in the dock keeps the search open.
 */
export function isFeedbackPress(ev: MouseEvent): boolean {
  const t = ev.target instanceof Element ? ev.target : null;
  if (!t) return false;
  return isFeedbackUi(t) || isCaptureClick(ev, t);
}
