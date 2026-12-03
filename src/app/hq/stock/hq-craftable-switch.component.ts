import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { HqCraftableService } from './hq-craftable';

/**
 * `<sc-hq-craftable-switch>`: the filter switch "Nur aus meinem Lager baubar" (round 9 `r9-d-craft`). One state for the
 * Lager blueprint picker and the Nachschub flow on Planen ({@link HqCraftableService.onlyCraftable}). A filter, not an
 * action: a native `<button role="switch">`, Space/Enter toggle it.
 */
@Component({
  selector: 'sc-hq-craftable-switch',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" role="switch" class="sw" [attr.aria-checked]="svc.onlyCraftable()" (click)="toggle()">
      <span class="kt" aria-hidden="true"><span class="knob"></span></span>
      {{ 'hq.bestand.craftable.switch' | translate }}
    </button>
  `,
  // ds-new: on/off filter switch (track + knob), the same look as the feedback overview's pin switch; StarUI has no switch yet.
  styles: [
    `:host { display: block; }
     .sw { display: inline-flex; align-items: center; gap: 12px; min-height: 36px; padding: 0 8px; margin-inline-start: -8px; border: 0; border-radius: 8px;
       background: transparent; color: var(--sc-fg-0); font: inherit; font-size: max(0.84rem, var(--sc-fs-floor, 0.8125rem)); text-align: start; cursor: pointer; }
     .sw:hover { background: color-mix(in srgb, var(--sc-accent) 10%, transparent); }
     .sw:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
     .kt { position: relative; flex: none; width: 38px; height: 22px; box-sizing: border-box; border-radius: 999px;
       border: 1px solid var(--sc-border); background: var(--sc-bg-0); transition: all 0.16s ease; }
     .knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--sc-fg-2); transition: all 0.16s ease; }
     .sw[aria-checked='true'] .kt { background: color-mix(in srgb, var(--sc-accent) 35%, transparent); border-color: var(--sc-accent); }
     .sw[aria-checked='true'] .knob { transform: translateX(16px); background: var(--sc-accent); }
     @media (prefers-reduced-motion: reduce) { .kt, .knob { transition: none; } }`,
  ],
})
export class HqCraftableSwitchComponent {
  protected readonly svc = inject(HqCraftableService);
  private readonly analytics = inject(AnalyticsService);
  /** Where the switch sits, for the event. */
  readonly surface = input.required<'stock' | 'plan'>();

  protected toggle(): void {
    const on = !this.svc.onlyCraftable();
    this.svc.onlyCraftable.set(on);
    this.analytics.track('hq:craftable_filter_toggle', { surface: this.surface(), on });
  }
}
