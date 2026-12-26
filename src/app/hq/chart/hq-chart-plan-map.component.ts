import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, untracked } from '@angular/core';
import type { EinsatzStep } from '../data/hq-einsatz.service';
import { HqChartWindowComponent } from './hq-chart-window.component';
import { HqPlacesService } from './hq-places.service';

/** Plan's view on the star chart: the route of the Einsatz picked in the list, also when it is not the running one. */
@Component({
  selector: 'sc-hq-chart-plan-map',
  standalone: true,
  imports: [HqChartWindowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<sc-hq-chart-window mode="plan" />`,
  styles: [`:host { display: grid; min-height: 280px; } @media (max-width: 1023px) { :host { min-height: 380px; } }`],
})
export class HqChartPlanMapComponent {
  readonly steps = input.required<readonly EinsatzStep[]>();
  private readonly places = inject(HqPlacesService);

  constructor() {
    effect(() => {
      const steps = this.steps();
      const open = steps.filter((s) => s.state === 'todo');
      untracked(() => this.places.shown.set(open.length ? open : steps));
    });
    inject(DestroyRef).onDestroy(() => this.places.shown.set(null));
  }
}
