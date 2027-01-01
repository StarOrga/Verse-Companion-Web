import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { OPERA_MODE } from '../core/opera-mode';

/** Tells Opera users, and only them, that costly background elements are drawn with less detail there (#574). */
@Component({
  selector: 'sc-opera-note',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe],
  template: `
    @if (opera) {
      <div class="note" role="note" data-testid="settings-opera">
        <strong>{{ 'settings.motion.opera.title' | translate }}</strong>
        <p>{{ 'settings.motion.opera.body' | translate }}</p>
        <p>{{ 'settings.motion.opera.tip' | translate }}</p>
      </div>
    }
  `,
  styles: `
    /* ds-ok: an inline warning in the shape of the login page's .notice (4px radius, warning border on its own tint). */
    .note {
      display: grid;
      gap: 4px;
      margin: 0 0 12px;
      padding: 12px 16px;
      border: 1px solid var(--sc-warning);
      border-radius: 4px;
      background: color-mix(in srgb, var(--sc-warning) 10%, transparent);
      color: var(--sc-fg-1);
      font-size: 0.85rem;
      line-height: 1.45;
    }
    strong { color: var(--sc-warning); font-weight: 600; }
    p { margin: 0; }
  `,
})
export class OperaNoteComponent {
  readonly opera = inject(OPERA_MODE);
}
