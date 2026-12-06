import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import type { HqStatsRange } from '../data/hq-db.types';
import { hqMining } from '../hq-routes';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { MiningNumberPipe } from '../mining/mining.ui';
import { payoutTotals } from '../plan/hq-crew-orders.util';

/**
 * HQ Statistik: paid-out totals of the reader's own crew work orders over the page's range (r7-d-place: "ausgezahlte
 * Summen auf Statistik"). A quiet block: what went to the crew, the reader's own profit share, the number of paid
 * orders and a link to the list; one honest line when nothing was paid out in the range. Shared orders do not count
 * (they are someone else's payout).
 */
@Component({
  selector: 'sc-hq-stats-payouts',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (signedIn()) {
      <section class="po" aria-labelledby="hq-stats-payouts" [attr.data-orders]="svc.state()">
        <div class="head">
          <h3 id="hq-stats-payouts" class="h">{{ 'mining.list.title' | translate }}</h3>
          <a class="to" [routerLink]="listLink">{{ 'mining.hq.stats.toList' | translate }}</a>
        </div>
        @switch (svc.state()) {
          @case ('error') {
            <p class="quiet" role="status" data-state="error">
              {{ 'mining.hq.stats.loadError' | translate }}
              <button type="button" scAction tier="secondary" (click)="svc.load()">{{ 'errors.retry' | translate }}</button>
            </p>
          }
          @case ('ready') {
            @let t = totals();
            @if (t.count === 0) {
              <p class="quiet" data-state="none">{{ 'mining.hq.stats.none' | translate }}</p>
            } @else {
              <dl class="sums">
                <div><dt>{{ 'mining.hq.stats.toCrew' | translate }}</dt><dd data-sum="crew">{{ t.toCrew | mpNum }} <small>aUEC</small></dd></div>
                <div>
                  <dt>{{ 'mining.hq.stats.own' | translate }}</dt>
                  <dd data-sum="own" [class.warn]="t.ownShare < 0">
                    @if (t.ownShare < 0) { {{ 'mining.hq.stats.ownLoss' | translate: { amount: (-t.ownShare | mpNum) } }} }
                    @else { {{ t.ownShare | mpNum }} <small>aUEC</small> }
                  </dd>
                </div>
                <div><dt>{{ 'mining.hq.stats.count' | translate }}</dt><dd data-sum="count">{{ t.count }}</dd></div>
              </dl>
            }
          }
          @default {
            <p class="quiet" role="status" aria-busy="true">{{ 'mining.list.loading' | translate }}</p>
          }
        }
      </section>
    }
  `,
  styles: [
    `
      :host { display: block; margin-top: var(--sc-space-4, 16px); }
      .po { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); padding: var(--sc-space-3, 12px) var(--sc-space-4, 16px); border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); }
      .head { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); }
      .h { margin: 0; margin-right: auto; font: 600 1rem var(--sc-font-display, inherit); }
      .to { color: var(--sc-accent); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .quiet { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .sums { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); gap: var(--sc-space-3, 12px); margin: 0; }
      .sums div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
      dt { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      dd { margin: 0; font: 600 1.25rem / 1.2 var(--sc-font-display, inherit); font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
      dd small { font: 400 max(var(--sc-fs-ui-min), var(--sc-fs-floor)) var(--sc-font-body, inherit); color: var(--sc-fg-2); }
      dd.warn { color: var(--sc-warning); }
    `,
  ],
})
export class HqStatsPayoutsComponent {
  /** The Statistik range the page shows. */
  readonly range = input.required<HqStatsRange>();
  protected readonly svc = inject(WorkOrdersService);
  private readonly auth = inject(AuthService);
  protected readonly signedIn = computed(() => !!this.auth.user());
  protected readonly listLink = hqMining;
  protected readonly totals = computed(() => payoutTotals(this.svc.orders(), this.range(), Date.now()));

  constructor() {
    if (this.auth.user() && this.svc.state() !== 'loading') void this.svc.load();
  }
}
