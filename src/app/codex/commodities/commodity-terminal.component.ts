import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { terminalRoute } from './data/commodity-prices.util';

/**
 * A terminal's name wherever the commodity table (and later other price views) names a place: a real anchor to
 * the terminal's shop page (`/codex/shops/:id`, route from `terminalRoute`, `commodity-prices.util.ts`), so a
 * middle click or Ctrl+click opens the shop in a new tab.
 */
@Component({
  selector: 'sc-commodity-terminal',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<a class="t-name" [routerLink]="route()" [attr.data-terminal]="terminalId()">{{ name() }}</a>`,
  styles: [`
    :host { display: inline; min-width: 0; }
    .t-name { overflow-wrap: anywhere; color: var(--sc-accent); text-decoration: none; }
    .t-name:hover { text-decoration: underline; }
  `],
})
export class CommodityTerminalComponent {
  readonly terminalId = input.required<number>();
  readonly name = input.required<string>();
  protected readonly route = computed(() => terminalRoute(this.terminalId()));
}
