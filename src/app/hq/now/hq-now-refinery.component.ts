import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { hqMiningOrder } from '../hq-routes';
import { formatDuration } from '../mining/data/work-order-payout';
import { refineryById } from '../mining/data/work-order-reference';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { MiningKindIconComponent } from '../mining/mining.ui';
import { refineryTimers } from '../plan/hq-crew-orders.util';

/**
 * HQ Jetzt: the running refinery timers of the reader's crew work orders (r7-d-place: "Der laufende Raffinerie-Timer
 * steht zusaetzlich auf Jetzt"). One row per order in the refining state: the order, the station, the time left or
 * "ready" once it ran out, a link to the order. Ticks on the page's own clock (`now`), no second timer.
 * Nothing at all while no order is refining; a failed load is one quiet line with a retry.
 */
@Component({
  selector: 'sc-hq-now-refinery',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, MiningKindIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (signedIn() && svc.state() === 'error') {
      <p class="quiet" role="status" data-state="error">
        {{ 'mining.hq.now.loadError' | translate }}
        <button type="button" scAction tier="secondary" (click)="svc.load()">{{ 'errors.retry' | translate }}</button>
      </p>
    } @else if (timers().length) {
      <section class="ref" aria-labelledby="hq-now-refinery">
        <h3 id="hq-now-refinery" class="h">{{ 'mining.hq.now.title' | translate }}</h3>
        <ul>
          @for (t of timers(); track t.order.id) {
            <li>
              <a [routerLink]="orderLink(t.order.id)" [attr.data-order]="t.order.id" [class.ready]="t.ready">
                <sc-mining-kind-icon [kind]="t.order.kind" />
                <span class="main">
                  <span class="nm">{{ t.order.name }}</span>
                  @if (station(t.order.refineryId); as s) { <span class="st">{{ s }}</span> }
                </span>
                <span class="left" [attr.data-ready]="t.ready ? '' : null">
                  @if (t.ready) {
                    {{ 'mining.timer.done' | translate }}
                  } @else {
                    @let d = dur(t.leftMs);
                    {{ 'mining.timer.left' | translate: { h: d.h, m: d.m } }}
                  }
                </span>
              </a>
            </li>
          }
        </ul>
      </section>
    }
  `,
  styles: [
    `
      :host { display: block; min-width: 0; }
      .quiet { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
      .ref { display: flex; flex-direction: column; gap: var(--sc-space-1, 4px); }
      .h { margin: 0; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); font-weight: 400; }
      ul { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sc-space-1, 4px); }
      a { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px);
        padding: var(--sc-space-1, 4px) var(--sc-space-2, 8px); border: 1px solid var(--sc-border); border-radius: 8px; color: inherit; text-decoration: none; transition: border-color 160ms ease; }
      a:hover { border-color: var(--sc-accent); }
      a:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
      a.ready { border-color: color-mix(in srgb, var(--sc-warning) 60%, var(--sc-border)); }
      .main { display: flex; flex-direction: column; min-width: 0; }
      .nm { color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
      .st { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); overflow-wrap: anywhere; }
      .left { color: var(--sc-fg-1); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums; text-align: right; }
      .left[data-ready] { color: var(--sc-warning); font-weight: 600; }
    `,
  ],
})
export class HqNowRefineryComponent {
  /** The page clock (ms); the timers re-derive when it ticks. */
  readonly now = input.required<number>();
  protected readonly svc = inject(WorkOrdersService);
  private readonly auth = inject(AuthService);
  protected readonly signedIn = computed(() => !!this.auth.user());
  protected readonly timers = computed(() => refineryTimers(this.svc.orders(), this.now()));
  protected readonly orderLink = hqMiningOrder;
  protected readonly dur = formatDuration;

  constructor() {
    if (this.auth.user() && this.svc.state() !== 'loading') void this.svc.load();
  }

  protected station(id: string | null): string | null {
    return refineryById(id)?.name ?? null;
  }
}
