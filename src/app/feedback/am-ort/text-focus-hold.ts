/** How long after a pick focus that wanders off on its own is brought back to the text box. */
export const TEXT_FOCUS_HOLD_MS = 600;

/** Keys that do nothing on their own: held for the capture gesture, a capital letter or AltGr. */
const MODIFIER_KEYS = new Set(['Control', 'Alt', 'AltGraph', 'Meta', 'Shift']);

/** A key that types a character into a text field (no shortcut chord, no navigation key). */
export function isTypingKey(e: KeyboardEvent): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
}

/**
 * Puts the caret at the end of the bubble's text box and keeps it there for a
 * moment (admin feedback #487, #490).
 *
 * WHY
 *   Alt+click (the capture gesture then, Ctrl+Alt+click since #540) on a link opened
 *   the bubble without a focused text box: the composer focuses its field once on
 *   first render, but a link (the element just picked) or the browser's own
 *   handling of the modifier release could take
 *   focus back right after, and a re-aim — the bubble already open — never
 *   focused the field at all. For `ms` after the pick, focus that lands outside
 *   the bubble on its own goes back into the field; a press or a key of the
 *   person (Tab, a click elsewhere) ends the hold, so a deliberate move is never
 *   undone.
 *
 *   #490: the bubble's first frame is `visibility: hidden` until it is placed,
 *   and a field there cannot take focus — `focus()` does nothing, silently. The
 *   only later focus call came with the page screenshot (`applySeed`), so the box
 *   was typeable only once the screenshot was done. The hold therefore checks that
 *   focus really landed and tries again every frame until it does, and a typed
 *   character that arrives before that pulls the caret in first, so it lands in
 *   the field instead of on the page.
 *
 * Returns the function that ends the hold early.
 */
export function holdTextFocus(box: HTMLElement, ms = TEXT_FOCUS_HOLD_MS, doc: Document = box.ownerDocument): () => void {
  const win = doc.defaultView;
  const field = (): HTMLTextAreaElement | null => box.querySelector('textarea');
  /** Focus the field with the caret at the end; true once it holds focus. */
  const toField = (): boolean => {
    const el = field();
    if (!el?.isConnected) return false;
    if (doc.activeElement === el) return true;
    el.focus({ preventScroll: true });
    if (doc.activeElement !== el) return false;
    const end = el.value.length;
    el.setSelectionRange(end, end);
    return true;
  };

  let done = false;
  let frame = 0;
  /** Not focusable yet (hidden first frame, not mounted): again next frame, for as long as the hold lasts. */
  const settle = (): void => {
    if (done || toField() || !win) return;
    frame = win.requestAnimationFrame(settle);
  };

  const onFocusIn = (e: FocusEvent): void => {
    const t = e.target;
    if (t instanceof Node && box.contains(t)) return;
    // After the focus change has settled: the stray focus is undone, not fought mid-event.
    setTimeout(() => { if (!done) settle(); }, 0);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    // Letting go of Ctrl+Alt after the click: the field keeps (or gets back) the caret.
    if (MODIFIER_KEYS.has(e.key) && !box.contains(doc.activeElement)) settle();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    // The capture gesture's keys, still held (they repeat), are no deliberate move; nor is a
    // bare Shift or AltGr, which only starts a character.
    if (MODIFIER_KEYS.has(e.key)) return;
    // Typing before the caret arrived: focus moved during keydown takes the character along.
    // Still not focusable: the hold goes on, so the next character lands in the field.
    if (isTypingKey(e) && !box.contains(doc.activeElement) && !toField()) return;
    stop();
  };
  const stop = (): void => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (frame && win) win.cancelAnimationFrame(frame);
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
  settle();
  return stop;
}
