import { DestroyRef, Signal, inject, signal } from '@angular/core';

/** A media query as a signal, for what CSS cannot decide (canvas layout, chart ticks). Injection context only. */
export function mediaSignal(query: string): Signal<boolean> {
  const mq = typeof matchMedia === 'function' ? matchMedia(query) : null;
  const sig = signal(mq?.matches ?? false);
  const on = (e: MediaQueryListEvent): void => sig.set(e.matches);
  mq?.addEventListener('change', on);
  inject(DestroyRef).onDestroy(() => mq?.removeEventListener('change', on));
  return sig.asReadonly();
}
