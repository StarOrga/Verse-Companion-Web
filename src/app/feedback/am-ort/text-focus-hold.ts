/** How long after a pick focus that wanders off on its own is brought back to the text box. */
export const TEXT_FOCUS_HOLD_MS = 600;

/**
 * Puts the caret at the end of the bubble's text box and keeps it there for a
 * moment (admin feedback #487).
 *
 * WHY
 *   Alt+click on a link opened the bubble without a focused text box: the
 *   composer focuses its field once on first render, but a link (the element
 *   just picked) or the browser's own handling of the Alt release could take
 *   focus back right after, and a re-aim — the bubble already open — never
 *   focused the field at all. For `ms` after the pick, focus that lands outside
 *   the bubble on its own goes back into the field; a press or a key of the
 *   person (Tab, a click elsewhere) ends the hold, so a deliberate move is never
 *   undone.
 *
 * Returns the function that ends the hold early.
 */
export function holdTextFocus(box: HTMLElement, ms = TEXT_FOCUS_HOLD_MS, doc: Document = box.ownerDocument): () => void {
  const field = (): HTMLTextAreaElement | null => box.querySelector('textarea');
  const toField = (): void => {
    const el = field();
    if (!el?.isConnected || doc.activeElement === el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  };
  toField();

  let done = false;
  const onFocusIn = (e: FocusEvent): void => {
    const t = e.target;
    if (t instanceof Node && box.contains(t)) return;
    // After the focus change has settled: the stray focus is undone, not fought mid-event.
    setTimeout(() => { if (!done) toField(); }, 0);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    // Letting go of Alt after the Alt+click: the field keeps (or gets back) the caret.
    if (e.key === 'Alt' && !box.contains(doc.activeElement)) toField();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Alt') return;
    stop();
  };
  const stop = (): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    doc.removeEventListener('focusin', onFocusIn, true);
    doc.removeEventListener('keyup', onKeyUp, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('pointerdown', stop, true);
  };
  doc.addEventListener('focusin', onFocusIn, true);
  doc.addEventListener('keyup', onKeyUp, true);
  doc.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('pointerdown', stop, true);
  const timer = setTimeout(stop, ms);
  return stop;
}
