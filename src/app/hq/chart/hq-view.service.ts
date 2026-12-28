import { Injectable, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';

/** The two views of the HQ: the star chart (2026-12-26) and the pages as they were before it. */
export type HqView = 'chart' | 'classic';

export const HQ_VIEW_KEY = 'sc.hq.view';
export const HQ_VIEW_PARAM = 'view';

/**
 * Which view of the HQ is on. The choice is one for all five pages and is remembered in this browser; `?view=` of a
 * link wins once, like on the Codex detail pages. First visit = the chart.
 */
@Injectable({ providedIn: 'root' })
export class HqViewService {
  private readonly router = inject(Router);
  private readonly analytics = inject(AnalyticsService);
  private readonly state = signal<HqView>(read());
  readonly view = this.state.asReadonly();

  /** `?view=classic` / `?view=chart` of a link: shown and remembered, then taken out of the address. */
  adopt(route: ActivatedRoute): void {
    const v = route.snapshot.queryParamMap.get(HQ_VIEW_PARAM);
    if (v !== 'chart' && v !== 'classic') return;
    this.store(v);
    void this.router.navigate([], { queryParams: { [HQ_VIEW_PARAM]: null }, queryParamsHandling: 'merge', preserveFragment: true, replaceUrl: true });
  }

  toggle(): void {
    const next: HqView = this.state() === 'chart' ? 'classic' : 'chart';
    this.store(next);
    this.analytics.track('hq:view_select', { view: next });
  }

  private store(v: HqView): void {
    this.state.set(v);
    try {
      localStorage.setItem(HQ_VIEW_KEY, v);
    } catch {
      /* private mode / quota: the choice holds for this visit */
    }
  }
}

function read(): HqView {
  try {
    return localStorage.getItem(HQ_VIEW_KEY) === 'classic' ? 'classic' : 'chart';
  } catch {
    return 'chart';
  }
}
