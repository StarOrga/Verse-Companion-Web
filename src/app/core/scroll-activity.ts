/**
 * Whether the page is being scrolled right now: a scroll or wheel event in the last
 * {@link SCROLL_QUIET_MS}. Background work that can wait a moment (the 15 Hz ambient
 * animation steps, style reads from timers) asks this and skips its turn, so a scroll frame
 * carries only the work that follows the scroll. One passive capture listener, outside the
 * Angular zone, installed on the first question.
 */
export const SCROLL_QUIET_MS = 220;

let last = -Infinity;
let attached = false;

function mark(): void {
  last = performance.now();
}

function attach(): void {
  if (attached || typeof window === 'undefined') return;
  attached = true;
  const add = (): void => {
    window.addEventListener('scroll', mark, { capture: true, passive: true });
    window.addEventListener('wheel', mark, { capture: true, passive: true });
  };
  const root = (globalThis as { Zone?: { root?: { run<R>(f: () => R): R } } }).Zone?.root;
  if (root) root.run(add);
  else add();
}

/** True while a scroll or wheel event came within the last {@link SCROLL_QUIET_MS}. */
export function scrollingNow(now = performance.now()): boolean {
  attach();
  return now - last < SCROLL_QUIET_MS;
}

/** Installs the listener ahead of the first question (so the first scroll already counts). */
export function watchScrollActivity(): void {
  attach();
}

/** Test hook: forget the last event. */
export function resetScrollActivity(): void {
  last = -Infinity;
}
