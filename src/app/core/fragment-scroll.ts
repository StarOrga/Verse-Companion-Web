/**
 * Scrolls to a `#fragment` target that may not exist yet. The router's own
 * `anchorScrolling` fires once on NavigationEnd and silently gives up when the
 * target renders later (lazy route, async data, `@defer`), so deep links
 * landed at the top of long pages. This waits for the element (DOM mutation
 * observer, bounded), scrolls it under the sticky header (`scroll-padding-top`
 * on `<html>` does the offset) and re-aligns while the page above it is still
 * growing (images, late sections), until the reader moves on their own.
 */

/** How long a missing target is waited for (ms). */
export const FRAGMENT_WAIT_MS = 8000;
/** Re-alignment checks after the target was first reached (ms after the first scroll). */
export const FRAGMENT_SETTLE_MS: readonly number[] = [150, 400, 900, 1800];
/** A drift below this many px is not corrected. */
const DRIFT_PX = 6;

/** The element a fragment points at: id first, then a named anchor (what the browser does). */
export function findFragmentTarget(doc: Document, fragment: string): HTMLElement | null {
  if (!fragment) return null;
  let raw = fragment;
  try {
    raw = decodeURIComponent(fragment);
  } catch {
    // keep the raw text
  }
  const byId = doc.getElementById(raw) ?? doc.getElementById(fragment);
  if (byId) return byId;
  const named = doc.getElementsByName(raw)[0];
  return (named as HTMLElement | undefined) ?? null;
}

/** Distance of the element's top from where `scroll-padding-top` would park it (px). */
export function fragmentDrift(el: Element, win: Window): number {
  const pad = parseFloat(win.getComputedStyle(win.document.documentElement).scrollPaddingTop) || 0;
  return el.getBoundingClientRect().top - pad;
}

export const USER_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * Starts the wait-and-scroll. Returns a cancel function (call it when another
 * navigation begins). `onSettle` runs once when the target was reached or the
 * wait ran out (`false`).
 */
export function scrollToFragmentWhenReady(
  win: Window,
  fragment: string,
  onSettle?: (found: boolean) => void,
): () => void {
  const doc = win.document;
  let done = false;
  let mo: MutationObserver | null = null;
  const timers: ReturnType<typeof setTimeout>[] = [];
  let raf = 0;
  const opts = { passive: true } as AddEventListenerOptions;

  const finish = (found: boolean) => {
    if (done) return;
    done = true;
    mo?.disconnect();
    timers.forEach(clearTimeout);
    if (raf) win.cancelAnimationFrame?.(raf);
    for (const ev of USER_EVENTS) win.removeEventListener(ev, onUser, opts);
    onSettle?.(found);
  };
  const onUser = () => finish(true);
  for (const ev of USER_EVENTS) win.addEventListener(ev, onUser, opts);

  const align = (el: HTMLElement) => {
    if (Math.abs(fragmentDrift(el, win)) > DRIFT_PX) el.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
  };

  const tryNow = (): boolean => {
    const el = findFragmentTarget(doc, fragment);
    if (!el) return false;
    mo?.disconnect();
    mo = null;
    el.scrollIntoView({ block: 'start', behavior: 'instant' as ScrollBehavior });
    FRAGMENT_SETTLE_MS.forEach((ms, i) => {
      timers.push(
        setTimeout(() => {
          if (done) return;
          const t = findFragmentTarget(doc, fragment);
          if (t) align(t);
          if (i === FRAGMENT_SETTLE_MS.length - 1) finish(true);
        }, ms),
      );
    });
    return true;
  };

  if (!tryNow()) {
    mo = new MutationObserver(() => {
      if (raf || done) return;
      raf = win.requestAnimationFrame(() => {
        raf = 0;
        if (!done) tryNow();
      });
    });
    mo.observe(doc.body, { childList: true, subtree: true });
    timers.push(setTimeout(() => finish(false), FRAGMENT_WAIT_MS));
  }
  return () => finish(false);
}
