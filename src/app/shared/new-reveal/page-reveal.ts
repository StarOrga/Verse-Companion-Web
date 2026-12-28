import { DestroyRef, Signal, inject, signal } from '@angular/core';
import { RevealPlan, isUnseen, newestAt, planReveal, prefersReducedMotion } from './new-reveal';
import { NewSeenStore, RevealArea } from './new-seen.store';

export interface RevealCandidate {
  readonly id: string;
  readonly publishedAt: string | null | undefined;
}

export interface PageReveal {
  /** The playing plan, null before, after and without one. */
  readonly plan: Signal<RevealPlan | null>;
  /**
   * Called with the area's items once they are on screen: plays the reveal when
   * some are new since the last visit, then moves the last-seen mark. Only the
   * first call of a mount counts.
   */
  consider(items: readonly RevealCandidate[]): void;
  /** This mount does not show the overview (a direct load of one item): no reveal, no mark. */
  skip(): void;
}

/**
 * The page-level "what's new" reveal (#508) for a list page: one announced
 * phase over the page's reveal zone, the items themselves untouched. Must run in
 * an injection context; the last-seen mark is read at creation, so a mark the
 * same mount writes never hides its own batch.
 */
export function pageReveal(area: RevealArea, wordKey: string): PageReveal {
  const store = inject(NewSeenStore);
  const seenAt = store.seenAt(area);
  const plan = signal<RevealPlan | null>(null);
  let done = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  inject(DestroyRef).onDestroy(() => {
    if (timer) clearTimeout(timer);
  });
  return {
    plan: plan.asReadonly(),
    consider(items) {
      if (done || items.length === 0) return;
      done = true;
      const now = Date.now();
      const unseen = items.filter((i) => isUnseen(i.publishedAt, seenAt, now)).map((i) => i.id);
      store.markSeen(area, newestAt(items.map((i) => i.publishedAt)));
      if (unseen.length === 0 || prefersReducedMotion()) return;
      const p = planReveal(unseen, [{ key: wordKey, ids: unseen }], { stageRest: false });
      if (!p) return;
      plan.set(p);
      timer = setTimeout(() => {
        timer = null;
        plan.set(null);
      }, p.total);
    },
    skip() {
      done = true;
    },
  };
}
