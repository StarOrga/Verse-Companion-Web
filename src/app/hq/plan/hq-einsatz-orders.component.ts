import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { hqMiningOrder } from '../hq-routes';
import { WorkOrdersService } from '../mining/data/work-orders.service';
import { MiningNumberPipe, MiningStatusComponent } from '../mining/mining.ui';
import { orderResult } from './hq-crew-orders.util';

/**
 * The yield of an Einsatz (r7-d-link: "geplante zeigen ihren Ertrag am Einsatz"): the crew work orders linked to it,
 * each with its status and result (the sale once sold, else the estimate) and a link to the order. Renders nothing
 * while no order is linked (or the orders did not load: the Planen card group carries that state).
 */
@Component({
  selector: 'sc-hq-einsatz-orders',
  standalone: true,
  imports: [RouterLink, TranslatePipe, MiningStatusComponent, MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (linked().length) {
      <ul class="eo" [attr.aria-label]="'mining.hq.einsatz.aria' | translate">
        @for (o of linked(); track o.id) {
          @let r = result(o);
          <li>
            <a [routerLink]="orderLink(o.id)" [attr.data-order]="o.id">
              <span class="nm">{{ o.name }}</span>
              <sc-mining-status [status]="o.status" />
              <span class="res">{{ (r.sold ? 'mining.hq.einsatz.sold' : 'mining.hq.einsatz.estimate') | translate: { amount: (r.amount | mpNum) } }}</span>
            </a>
          </li>
        }
      </ul>
    }
  `,
  styles: [
    `
      :host { display: block; min-width: 0; }
      .eo { list-style: none; margin: 0; padding: var(--sc-space-2, 8px) 0 0; display: grid; gap: var(--sc-space-1, 4px); border-top: 1px dashed var(--sc-border); }
      a { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-1, 4px) var(--sc-space-2, 8px); color: inherit; text-decoration: none; border-radius: 4px; }
      a:hover .nm { color: var(--sc-accent); }
      a:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
      .nm { color: var(--sc-fg-0); font-weight: 600; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); overflow-wrap: anywhere; }
      .res { color: var(--sc-fg-1); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
    `,
  ],
})
export class HqEinsatzOrdersComponent {
  readonly einsatzId = input.required<string>();
  private readonly svc = inject(WorkOrdersService);
  protected readonly linked = computed(() => this.svc.ofEinsatz(this.einsatzId()));
  protected readonly orderLink = hqMiningOrder;
  protected readonly result = orderResult;
}
