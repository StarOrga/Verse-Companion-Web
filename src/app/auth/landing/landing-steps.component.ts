import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

/**
 * `<sc-landing-steps>`: what happens after an application is sent, in three steps. What the texts
 * promise: the request reaches the admins (access_requests), a person decides, and a yes sends the
 * invitation mail whose link leads to /set-password (functions/invite-user).
 */
@Component({
  selector: 'sc-landing-steps',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.sent]': 'sent()' },
  template: `
    <h2>{{ 'auth.landing.steps.title' | translate }}</h2>
    <ol>
      @for (step of steps; track step; let i = $index) {
        <li [class.done]="sent() && i === 0" [class.now]="sent() && i === 1" [attr.aria-current]="sent() && i === 1 ? 'step' : null">
          <span class="n" aria-hidden="true">{{ i + 1 }}</span>
          <span class="t">{{ 'auth.landing.steps.' + step + '.title' | translate }}</span>
          <span class="d">{{ 'auth.landing.steps.' + step + '.text' | translate }}</span>
        </li>
      }
    </ol>
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    h2 {
      margin: 0 0 12px;
      font: 500 max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)) / 1.2 var(--sc-font-display);
      letter-spacing: 0.06em;
      color: var(--sc-fg-2);
    }
    ol { margin: 0; padding: 0; list-style: none; display: grid; gap: 16px; }
    li { position: relative; display: grid; grid-template-columns: 28px minmax(0, 1fr); column-gap: 12px; row-gap: 4px; align-content: start; }
    /* ds-new: numbered step marker with a thread to the next one, for a short "what happens next" strip. */
    .n {
      grid-row: span 2;
      align-self: start;
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, transparent);
      border-radius: 50%;
      background: color-mix(in srgb, var(--sc-bg-0) 70%, transparent);
      font: 600 max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)) / 1 var(--sc-font-display);
      color: var(--sc-accent);
    }
    .t { font-weight: 600; color: var(--sc-fg-0); }
    .d { color: var(--sc-fg-1); font-size: max(var(--sc-fs-ui-min, 13px), 0.86rem, var(--sc-fs-floor)); line-height: 1.45; text-wrap: pretty; }
    /* The thread from one step to the next. */
    li + li::before {
      content: '';
      position: absolute;
      left: 14px;
      bottom: calc(100% - 4px);
      width: 1px;
      height: 16px;
      background: color-mix(in srgb, var(--sc-accent) 35%, transparent);
    }
    .done .n { background: var(--sc-accent); color: var(--sc-bg-0); }
    .now .n { border-color: var(--sc-accent); box-shadow: 0 0 12px color-mix(in srgb, var(--sc-accent) 55%, transparent); }

    @container (min-width: 720px) {
      ol { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 32px; }
      li + li::before { left: -32px; top: 14px; bottom: auto; width: 24px; height: 1px; }
    }
  `],
})
export class LandingStepsComponent {
  /** The visitor's own application is out: step one is ticked, step two is where it stands. */
  readonly sent = input(false);
  protected readonly steps = ['apply', 'review', 'board'] as const;
}
