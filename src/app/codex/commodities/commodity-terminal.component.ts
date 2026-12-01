import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { terminalRoute } from './data/commodity-prices.util';

/**
 * A terminal's name wherever the commodity table (and later other price views) names a place. The ONE spot that
 * becomes the link to the terminal's shop page: until the shop pages exist it renders plain text; then the
 * template turns into `<a [routerLink]="route()">` (route from `terminalRoute`, `commodity-prices.util.ts`).
 */
@Component({
  selector: 'sc-commodity-terminal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="t-name" [attr.data-terminal]="terminalId()">{{ name() }}</span>`,
  styles: [`:host { display: inline; min-width: 0; } .t-name { overflow-wrap: anywhere; }`],
})
export class CommodityTerminalComponent {
  readonly terminalId = input.required<number>();
  readonly name = input.required<string>();
  /** Where the shop page will live (read by the next step, which turns the name into a link). */
  protected readonly route = computed(() => terminalRoute(this.terminalId()));
}
