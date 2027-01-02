import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { Benefit } from './landing-benefits';

/** `<sc-landing-benefits>`: the three benefits of this visit, each with the reader it is meant for. */
@Component({
  selector: 'sc-landing-benefits',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>{{ 'auth.landing.inside' | translate }}</h2>
    <ul>
      @for (b of benefits(); track b.id) {
        <li [attr.data-perk]="b.id">
          <span class="for">{{ 'auth.landing.for.' + b.audience | translate }}</span>
          <span class="text">{{ 'auth.landing.perks.' + b.id | translate }}</span>
        </li>
      }
    </ul>
  `,
  styles: [`
    :host { display: block; }
    h2 { margin: 0 0 12px; font: 600 1rem / 1.3 var(--sc-font-body); color: var(--sc-fg-0); }
    ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 12px; }
    li { position: relative; display: grid; gap: 4px; padding-left: 16px; }
    li::before {
      content: '';
      position: absolute;
      inset: 4px auto 4px 0;
      width: 2px;
      border-radius: 2px;
      background: linear-gradient(180deg, var(--sc-accent), color-mix(in srgb, var(--sc-accent) 20%, transparent));
    }
    .for {
      font: 500 max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)) / 1.2 var(--sc-font-display);
      letter-spacing: 0.06em;
      color: var(--sc-accent);
    }
    .text { color: var(--sc-fg-1); font-size: 0.94rem; line-height: 1.45; text-wrap: pretty; }
  `],
})
export class LandingBenefitsComponent {
  readonly benefits = input.required<readonly Benefit[]>();
}
