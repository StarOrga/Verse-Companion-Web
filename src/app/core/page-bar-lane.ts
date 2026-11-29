import { DestroyRef, ElementRef, afterNextRender, effect, inject } from '@angular/core';
import { setRootVar } from './root-var';

/**
 * How high a floating phone surface (the Tools dial) has to stand so it clears a page's own bottom bar:
 * the bar's bottom offset (computed `bottom`, which a transform does not move) plus its height while the bar is shown, 0 while it
 * is hidden, off-layout (display: none, >= 1024 px) or parked at the top (compact landscape: `bottom` is auto, so NaN).
 */
export function pageBarTopPx(shown: boolean, barHeight: number, bottomOffset: number): number {
  return shown && barHeight > 0 && Number.isFinite(bottomOffset) ? Math.max(0, Math.round(bottomOffset + barHeight)) : 0;
}

/**
 * Publishes `--sc-page-bar-top` on <html> for a page-bar component (HQ, Translations): the dial's
 * lane (`--sc-dial-bottom`, styles.scss) rides above the bar instead of on it. Call in the
 * constructor; `shown` is read reactively (the bar's hide-on-scroll signal) and the bar's own size
 * is observed, so a late-rendered tab row or a resize is followed.
 */
export function usePageBarLane(shown: () => boolean): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const destroyRef = inject(DestroyRef);
  const publish = (on: boolean) => {
    const cs = on ? getComputedStyle(host) : null;
    setRootVar('--sc-page-bar-top', `${pageBarTopPx(on, on ? host.offsetHeight : 0, cs ? parseFloat(cs.bottom) : 0)}px`);
  };
  let ro: ResizeObserver | null = null;
  effect(() => publish(shown()));
  afterNextRender(() => {
    if (typeof ResizeObserver === 'undefined') return;
    ro = new ResizeObserver(() => publish(shown()));
    ro.observe(host);
  });
  destroyRef.onDestroy(() => {
    ro?.disconnect();
    setRootVar('--sc-page-bar-top', '0px');
  });
}
