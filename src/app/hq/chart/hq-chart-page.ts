import { DestroyRef, ElementRef, InjectionToken, type Signal, afterNextRender, inject } from '@angular/core';
import { hqReserve, railClearance } from '../hq-page-measure';
import { HqPlacesService } from './hq-places.service';

/** True inside a page of the star chart view: shared parts then use the chart instead of a picture of their own. */
export const HQ_CHART = new InjectionToken<Signal<boolean>>('HQ_CHART');

const TICK_MS = 30_000;

/** What every page of the star chart view needs once: its places loaded, a clock and the height left in the window. */
export function wireChartPage(): void {
  const places = inject(HqPlacesService);
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const destroyRef = inject(DestroyRef);
  places.load();
  const tick = setInterval(() => places.clock.set(Date.now()), TICK_MS);
  destroyRef.onDestroy(() => clearInterval(tick));
  fitToWindow(host, destroyRef);
}

/** Keeps `--_hq-reserve` (the height outside the page) and `--_rail-pad` (the way clear of the rail) on `host`. */
export function fitToWindow(host: HTMLElement, destroyRef: DestroyRef): void {
  afterNextRender(() => {
    const place = (): void => {
      host.style.setProperty('--_rail-pad', `${railClearance(host.getBoundingClientRect().left)}px`);
      host.style.setProperty('--_hq-reserve', `${hqReserve(host)}px`);
    };
    place();
    window.addEventListener('resize', place, { passive: true });
    // The header, a banner above the page or the footer can change height after the first paint.
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => place()) : null;
    const footer = document.querySelector('sc-footer > footer') ?? document.querySelector('sc-footer');
    if (footer) ro?.observe(footer);
    ro?.observe(document.body);
    destroyRef.onDestroy(() => {
      window.removeEventListener('resize', place);
      ro?.disconnect();
    });
  });
}
