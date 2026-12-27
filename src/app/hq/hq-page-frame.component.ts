import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { map } from 'rxjs';
import { HangarService } from '../hangar/hangar.service';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import type { PageCrumb } from '../shared/page-header/nav-origin.service';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { HqInventoryService } from './data/hq-inventory.service';
import { HqChartNowComponent } from './chart/hq-chart-now.component';
import { HQ_CHART, fitToWindow } from './chart/hq-chart-page';
import { HqChartShelfComponent } from './chart/hq-chart-shelf.component';
import { HqChartStatsComponent } from './chart/hq-chart-stats.component';
import { HqPlacesService } from './chart/hq-places.service';
import { HqViewService } from './chart/hq-view.service';
import { HQ_ROOT, HqPageId } from './hq-routes';
export { HQ_RAIL_CLEAR_PX, hqReserve, railClearance } from './hq-page-measure';
import { NachschubService } from './nachschub/nachschub.service';
import { HqNowComponent } from './now/hq-now.component';
import { HqPlanComponent } from './plan/hq-plan.component';
import { HqStatsComponent } from './stats/hq-stats.component';
import { HqStockComponent } from './stock/hq-stock.component';

/**
 * One HQ page after Start under the beta shell (HQ redesign, 2026-11-29): a real route (`/hq/storage`, `/hq/plan`,
 * `/hq/now`, `/hq/stats`) with the ONE page header (crumb HQ - no eyebrow, the crumb carries the area - the page's
 * only h1, a one-line subtitle), then the page's existing feature component without its own title (`headless`).
 * The way between the pages is the HQ frame's: the left-edge rail and the phone bottom bar (`HqShellComponent`);
 * this frame has no tab row and no floating app pill (round 4). On desktop the frame is exactly window-tall (#470): the
 * page never scrolls, its panels do; phones keep pages as tall as their content. No scroll-snap. Back goes to the page before, because every page switch is a router navigation.
 */
@Component({
  selector: 'sc-hq-page-frame',
  standalone: true,
  imports: [TranslatePipe, PageHeaderComponent, HqStockComponent, HqPlanComponent, HqNowComponent, HqStatsComponent, HqChartNowComponent, HqChartShelfComponent, HqChartStatsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: HQ_CHART, useFactory: () => { const v = inject(HqViewService).view; return computed(() => v() === 'chart'); } }],
  host: { '[class.hq-chart]': 'chart()' },
  template: `
    <sc-page-header
      class="ph"
      data-phone-crumb
      [crumbs]="crumbs"
      [title]="'hq.pages.' + page() | translate"
      [subtitle]="narrow() || chart() ? null : (('hq.frame.' + page() + '.subtitle') | translate)"
      [rememberAs]="'hq.pages.' + page() | translate" />
    <div class="body" [class.fit]="page() !== 'statistik'">
      @switch (page()) {
        @case ('inventar') {
          @if (chart()) { <sc-hq-chart-shelf class="shelf" /> }
          <sc-hq-stock [headless]="true" />
        }
        @case ('planen') { <sc-hq-plan [headless]="true" /> }
        @case ('jetzt') { @if (chart()) { <sc-hq-chart-now [headless]="true" /> } @else { <sc-hq-now [headless]="true" /> } }
        @case ('statistik') {
          @if (chart()) { <sc-hq-chart-stats [headless]="true" /> } @else { <sc-hq-stats [headless]="true" /> }
        }
      }
    </div>
  `,
  styles: [
    `
      :host(.hq-chart) {
        position: relative; z-index: 1;
        --sc-bg-0: color-mix(in srgb, var(--surface-canvas) 42%, black);
        --sc-bg-1: color-mix(in srgb, var(--sc-accent) 5%, color-mix(in srgb, var(--surface-canvas) 62%, black));
        --sc-border: color-mix(in srgb, var(--sc-accent) 17%, transparent);
      }
      :host(.hq-chart) .ph { margin-bottom: var(--sc-space-3, 12px); }
      :host { display: block; padding-bottom: var(--sc-fab-clear-block, 0px); }
      /* The rail hangs on the left screen edge (>= 1024px). Where the page frame starts under it (windows narrower
         than the frame's centring), the page steps aside by exactly the overlap, measured in railClearance(). */
      @media (min-width: 1024px) { :host { padding-inline-start: var(--_rail-pad, 0px); } }
      .ph { margin-bottom: var(--sc-space-5, 24px); }
      .body { min-width: 0; }
      /* Desktop: one HQ page = one window (admin feedback #470). The frame is exactly as tall as the window minus what
         stands above it and the main padding + footer below it (--_hq-reserve, measured in fitToWindow()), so the
         document never scrolls. Now, Plan and Storage fill the body and scroll inside their own panels; Stats is a
         grid of tiles and lists, so its body is the one region that scrolls. The launchers sit in the footer row, so
         the launcher clearance below the page is not needed here. Short windows keep the page as tall as its content. */
      @media (min-width: 1024px) and (min-height: 640px) {
        :host {
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
          padding-bottom: 0;
          height: max(28rem, calc(100vh - var(--_hq-reserve, 224px)));
          height: max(28rem, calc(100dvh - var(--_hq-reserve, 224px)));
        }
        .ph { flex: none; }
        .body { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
        .body:not(.fit) { overflow-y: auto; overscroll-behavior: contain; }
        /* The limb and the range switch stand a little above the list that scrolls. */
        :host(.hq-chart) .body:not(.fit) { margin-top: -60px; padding-top: 60px; }
        .body > * { flex: 1 0 auto; }
        .body.fit > * { flex: 1 1 0; min-height: 0; }
        .body.fit > .shelf { flex: none; }
      }
      /* The phone bottom bar closes the page (it is sticky right after this frame): the launcher clearance would
         only push it away from the content. */
      @media (max-width: 1023px) {
        /* A short page (a loading state) still fills the view, so the bar stands in its lane and not mid-screen. */
        :host { padding-bottom: var(--sc-space-4, 16px); box-sizing: border-box; min-height: calc(100vh - 208px); min-height: calc(100dvh - 208px); }
      }
    `,
  ],
})
export class HqPageFrameComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly chrome = inject(ShellChromeService);
  private readonly nachschub = inject(NachschubService);
  private readonly inventory = inject(HqInventoryService);
  private readonly hangar = inject(HangarService);

  /** The page this route shows (route data `page`). */
  protected readonly page = toSignal(this.route.data.pipe(map((d) => (d['page'] ?? 'inventar') as HqPageId)), {
    initialValue: (this.route.snapshot.data['page'] ?? 'inventar') as HqPageId,
  });
  /** Phones: the subtitle leaves, so the page's first row stands higher (iteration 2). */
  protected readonly narrow = (() => {
    const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 720px)') : null;
    const sig = signal(mq?.matches ?? false);
    const on = (e: MediaQueryListEvent) => sig.set(e.matches);
    mq?.addEventListener('change', on);
    inject(DestroyRef).onDestroy(() => mq?.removeEventListener('change', on));
    return sig.asReadonly();
  })();
  /** The star chart view of the page (else the pages as before). */
  protected readonly chart = inject(HQ_CHART);
  private readonly view = inject(HqViewService);
  protected readonly crumbs: readonly PageCrumb[] = [{ labelKey: 'hq.title', link: [HQ_ROOT] }];

  constructor() {
    // Right away, not first in an effect: between two HQ pages the frame's rail and bar must never see "no page".
    this.chrome.setHqPage(this.page());
    effect(() => {
      const p = this.page();
      untracked(() => this.chrome.setHqPage(p));
    });
    // A finished Nachschub archives itself whenever Lager or Hangar change (was the landing's job, r4 s3-a1).
    void this.nachschub.ensureLoaded();
    const stockReady = signal(false);
    void Promise.all([this.inventory.load({ reuse: true }), this.hangar.loadAll({ reuse: true })]).then(() =>
      stockReady.set(this.inventory.loaded() && !this.inventory.error() && !this.hangar.error()),
    );
    effect(() => {
      this.inventory.items();
      this.hangar.ships();
      if (!stockReady() || !this.nachschub.loaded()) return;
      untracked(() => void this.nachschub.reconcile());
    });
    inject(DestroyRef).onDestroy(() => this.chrome.setHqPage(null));

    // Keep the page clear of the left-edge rail: the host's own left edge does not move with its padding.
    this.view.adopt(this.route);
    // Only the chart joins everything at its places: the previous view reads what it always read.
    const injector = inject(Injector);
    effect((onCleanup) => {
      if (!this.chart()) return;
      const places = untracked(() => injector.get(HqPlacesService));
      untracked(() => places.load());
      const tick = setInterval(() => places.clock.set(Date.now()), 30_000);
      onCleanup(() => clearInterval(tick));
    });
    fitToWindow(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, inject(DestroyRef));
  }
}
