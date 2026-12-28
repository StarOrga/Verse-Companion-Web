/**
 * The feedback tool's presses versus the page's (admin feedback #479).
 *
 * An admin or collaborator points at an element with F2+click (the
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
 * The key an admin holds while clicking to point at an element: F2 (admin feedback #540).
 *
 * Every modifier has a click action of its own in the browser: Ctrl opens a tab (#482), Alt
 * downloads a link (#496), Shift opens a window and extends the text selection (#540). A
 * letter has none, but every letter starts the type-to-search of the Codex pages and the
 * Verse hub (`isTypeToSearchKey`), and it types into the search field that holds the caret
 * after a page load or into the bubble's composer. F2 types nothing, has no action in the
 * browser and no page uses it, so the gesture works wherever the caret is.
 */
export const FEEDBACK_KEY = 'F2';

/** Is this key event the gesture's key, without a modifier? Its auto-repeat counts too. */
export function isFeedbackKey(ev: KeyboardEvent): boolean {
  return ev.key === FEEDBACK_KEY && !ev.ctrlKey && !ev.altKey && !ev.shiftKey && !ev.metaKey;
}

let feedbackKeyHeld = false;

/**
 * Follow `FEEDBACK_KEY` being held. The one place that knows; only `sc-feedback-capture`
 * starts it, for the people the gesture is for, so for everybody else no click is ever a
 * capture click. On the window in the capture phase, so no page handler can hide a key. A
 * release the page never sees (focus moved to another window, tab or iframe) counts as
 * released: a stuck key must not swallow the next click. Returns the stop function.
 */
export function trackFeedbackKey(win: Window = window): () => void {
  const doc = win.document;
  const down = (ev: KeyboardEvent): void => {
    // A repeat never arms: after a blur the key has to be pressed afresh.
    if (isFeedbackKey(ev) && !ev.repeat) feedbackKeyHeld = true;
  };
  const up = (ev: KeyboardEvent): void => {
    if (ev.key === FEEDBACK_KEY) feedbackKeyHeld = false;
  };
  const release = (): void => {
    feedbackKeyHeld = false;
  };
  win.addEventListener('keydown', down, true);
  win.addEventListener('keyup', up, true);
  win.addEventListener('blur', release);
  doc.addEventListener('visibilitychange', release);
  return () => {
    win.removeEventListener('keydown', down, true);
    win.removeEventListener('keyup', up, true);
    win.removeEventListener('blur', release);
    doc.removeEventListener('visibilitychange', release);
    release();
  };
}

/**
 * Is this click the admin's "point at this" gesture (feedback #243)?
 *
 * A left click while F2 is held (`trackFeedbackKey`), everywhere, links included. A click
 * with Ctrl, Alt, Shift or ⌘ is never the gesture: it stays the browser's or the page's own.
 * The capture listener cancels the click (and the mousedown), so what was clicked does not act.
 *
 * Clicks inside the feedback UI itself never capture.
 */
export function isCaptureClick(ev: MouseEvent, target: Element | null): boolean {
  if (!feedbackKeyHeld || ev.button !== 0 || !target || ev.defaultPrevented) return false;
  if (ev.shiftKey || ev.altKey || ev.ctrlKey || ev.metaKey) return false;
  return !target.closest(FEEDBACK_UI);
}

/** True when the node is (inside) the feedback UI. */
export function isFeedbackUi(node: EventTarget | null | undefined): boolean {
  const el = node instanceof Element ? node : node instanceof Node ? node.parentElement : null;
  return !!el?.closest(FEEDBACK_UI);
}

/**
 * True when a press belongs to the feedback tool, not to the page: it lands in
 * the feedback UI, or it is the capture gesture (F2+click) that marks an
 * element. An overlay's outside-press handler ignores it, so marking the open
 * search and then typing in the dock keeps the search open.
 */
export function isFeedbackPress(ev: MouseEvent): boolean {
  const t = ev.target instanceof Element ? ev.target : null;
  if (!t) return false;
  return isFeedbackUi(t) || isCaptureClick(ev, t);
}
