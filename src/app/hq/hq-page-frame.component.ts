import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { map } from 'rxjs';
import { HangarService } from '../hangar/hangar.service';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import type { PageCrumb } from '../shared/page-header/nav-origin.service';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { HqInventoryService } from './data/hq-inventory.service';
import { HqNavComponent, HqNavId } from './hq-nav.component';
import { HqPageNavService } from './hq-page-nav.service';
import { HQ_EINSATZ_PARAM, HQ_ROOT, HqPageId, hqPageHref } from './hq-routes';
import { NachschubService } from './nachschub/nachschub.service';
import { HqLiveTickerComponent } from './now/hq-live-ticker.component';
import { HqNowComponent } from './now/hq-now.component';
import { HqPlanComponent } from './plan/hq-plan.component';
import { HqSpotsComponent } from './spots/hq-spots.component';
import { HqStatsComponent } from './stats/hq-stats.component';
import { HqStockComponent } from './stock/hq-stock.component';

/**
 * One HQ page after Start under the beta shell (concept hq-redesign-prototype, 2026-11-29): a real
 * route (`/hq/lager`, `/hq/planen`, `/hq/jetzt`, `/hq/statistik`, `/hq/spots`) with the ONE page
 * header (crumb HQ, the page's only h1, a one-line subtitle) and the ONE tab strip, then the page's
 * existing feature component without its own title (`headless`). Pages are as tall as their content:
 * no viewport-tall stage, no scroll-snap, no rail, no cue, no phone page bar. Back goes to the page
 * before, because every page switch is a router navigation.
 */
@Component({
  selector: 'sc-hq-page-frame',
  standalone: true,
  imports: [
    TranslatePipe,
    PageHeaderComponent,
    HqNavComponent,
    HqStockComponent,
    HqPlanComponent,
    HqNowComponent,
    HqStatsComponent,
    HqSpotsComponent,
    HqLiveTickerComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      class="ph"
      [crumbs]="crumbs"
      [eyebrow]="'hq.title' | translate"
      [title]="titleKey() | translate"
      [subtitle]="narrow() ? null : (('hq.frame.' + page() + '.subtitle') | translate)"
      [rememberAs]="titleKey() | translate" />
    <sc-hq-nav class="nav" [active]="page()" />
    <div class="body">
      @switch (page()) {
        @case ('inventar') { <sc-hq-stock [headless]="true" /> }
        @case ('planen') { <sc-hq-plan [headless]="true" /> }
        @case ('jetzt') { <sc-hq-now [headless]="true" /> }
        @case ('statistik') { <sc-hq-stats [headless]="true" /> }
        @case ('spots') { <sc-hq-spots [headless]="true" /> }
      }
    </div>
    @if (hqPage(); as p) {
      <sc-hq-live-ticker [page]="p" />
    }
  `,
  styles: [
    `
      :host { display: block; padding-bottom: var(--sc-fab-clear-block, 0px); }
      .ph { margin-bottom: var(--sc-space-3, 12px); }
      .nav { margin-bottom: var(--sc-space-5, 24px); }
      .body { min-width: 0; }
    `,
  ],
})
export class HqPageFrameComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly chrome = inject(ShellChromeService);
  private readonly nav = inject(HqPageNavService);
  private readonly nachschub = inject(NachschubService);
  private readonly inventory = inject(HqInventoryService);
  private readonly hangar = inject(HangarService);

  /** The page this route shows (route data `page`). */
  protected readonly page = toSignal(this.route.data.pipe(map((d) => (d['page'] ?? 'inventar') as HqNavId)), {
    initialValue: (this.route.snapshot.data['page'] ?? 'inventar') as HqNavId,
  });
  /** The page as the HQ chrome knows it (search context, app status chip); Spots has none. */
  protected readonly hqPage = computed<HqPageId | null>(() => (this.page() === 'spots' ? null : (this.page() as HqPageId)));
  protected readonly titleKey = computed(() => (this.page() === 'spots' ? 'hq.spots.title' : 'hq.pages.' + this.page()));
  /** Phones: the subtitle leaves, so the tab strip and the page's first row stand higher (iteration 2). */
  protected readonly narrow = (() => {
    const mq = typeof matchMedia === 'function' ? matchMedia('(max-width: 720px)') : null;
    const sig = signal(mq?.matches ?? false);
    const on = (e: MediaQueryListEvent) => sig.set(e.matches);
    mq?.addEventListener('change', on);
    inject(DestroyRef).onDestroy(() => mq?.removeEventListener('change', on));
    return sig.asReadonly();
  })();
  protected readonly crumbs: readonly PageCrumb[] = [{ labelKey: 'hq.title', link: [HQ_ROOT] }];

  constructor() {
    effect(() => {
      const p = this.hqPage();
      untracked(() => this.chrome.setHqPage(p));
    });
    // Code that asks for a page (Planen's "Route öffnen", a stock "Jetzt" hint) navigates: one history entry per switch.
    const detach = this.nav.attach((p) => {
      const focus = this.nav.routeFocus();
      const queryParams = p === 'planen' && focus ? { [HQ_EINSATZ_PARAM]: focus.id } : {};
      void this.router.navigate([hqPageHref(p)], { queryParams });
    });
    // A finished Nachschub archives itself whenever Lager or Hangar change (was the landing's job, r4 s3-a1).
    void this.nachschub.ensureLoaded();
    const stockReady = signal(false);
    void Promise.all([this.inventory.load(), this.hangar.loadAll()]).then(() =>
      stockReady.set(this.inventory.loaded() && !this.inventory.error() && !this.hangar.error()),
    );
    effect(() => {
      this.inventory.items();
      this.hangar.ships();
      if (!stockReady() || !this.nachschub.loaded()) return;
      untracked(() => void this.nachschub.reconcile());
    });
    inject(DestroyRef).onDestroy(() => {
      detach();
      this.chrome.setHqPage(null);
    });
  }
}
