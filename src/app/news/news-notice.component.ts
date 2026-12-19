import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

/**
 * The frame of a dismissible Verse News notice (admin feedback #513): the in-game events and the
 * new / upcoming ships above the stream are one family — same card, same head, same ×. The head
 * is a real anchor to the notice's permanent home (the Events filter, the upcoming list); the ×
 * only hides it until there is something new (each notice remembers what was dismissed). The
 * items differ and are projected.
 */
@Component({
  selector: 'sc-news-notice',
  standalone: true,
  imports: [RouterLink, ScActionDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-kind]': 'kind()' },
  template: `
    <section class="nn" [attr.aria-label]="heading()">
      <div class="nn-head">
        <h2 class="nn-h">
          <a class="nn-title" [routerLink]="link()" [queryParams]="query()">
            <span class="nn-dot" aria-hidden="true"></span>
            <span>{{ heading() }}</span>
          </a>
        </h2>
        @if (sub()) { <span class="nn-sub">{{ sub() }}</span> }
        <button type="button" scAction tier="tertiary" class="nn-x"
                [attr.aria-label]="dismissLabel()" [scTooltip]="dismissLabel()" scTooltipTier="label"
                (click)="dismissed.emit()">
          <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <ng-content />
    </section>
  `,
  styles: [`
    :host { display: block; --nn-accent: var(--sc-accent); }
    .nn {
      position: relative; overflow: hidden;
      display: flex; flex-direction: column; gap: 12px;
      padding: 12px 16px 16px;
      border: 1px solid color-mix(in srgb, var(--nn-accent) 22%, var(--sc-border)); border-radius: 8px;
      background:
        radial-gradient(90% 140% at 0% 0%, color-mix(in srgb, var(--nn-accent) 8%, transparent), transparent 60%),
        color-mix(in srgb, var(--sc-bg-1) 60%, transparent);
    }
    /* ds-new: the notice's accent edge, one family for every dismissible news notice. */
    .nn::before {
      content: ''; position: absolute; inset: 0 auto 0 0; width: 2px;
      background: linear-gradient(180deg, var(--nn-accent), color-mix(in srgb, var(--nn-accent) 10%, transparent));
    }
    .nn-head { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .nn-h { margin: 0; font: inherit; min-width: 0; }
    .nn-title {
      display: inline-flex; align-items: center; gap: 10px; min-height: 44px;
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.18em; text-transform: uppercase; color: var(--sc-fg-0); text-decoration: none;
    }
    .nn-title:hover { color: var(--nn-accent); }
    .nn-title:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); border-radius: 8px; }
    .nn-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--nn-accent); box-shadow: 0 0 8px color-mix(in srgb, var(--nn-accent) 60%, transparent); }
    .nn-sub { color: var(--sc-fg-2); font-size: max(0.8rem, var(--sc-fs-floor)); min-width: 0; overflow-wrap: anywhere; }
    .nn-x { margin-left: auto; flex: none; }
  `],
})
export class NewsNoticeComponent {
  /** Translated heading; also the section's accessible name. */
  readonly heading = input.required<string>();
  /** Translated one-liner beside the heading (the count, the patch), optional. */
  readonly sub = input<string>('');
  /** The notice's permanent home: the head links there. */
  readonly link = input.required<string | readonly unknown[]>();
  readonly query = input<Record<string, string> | null>(null);
  /** Translated name of the × (aria-label and tooltip). */
  readonly dismissLabel = input.required<string>();
  /** Which notice: styling hook only. */
  readonly kind = input<'events' | 'ships'>('events');
  readonly dismissed = output<void>();
}
