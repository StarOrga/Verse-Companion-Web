import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import type { NewsMarker } from './news-rewards';

/**
 * "Free items here" marker (feedback #461) on a news card, the stage and an
 * event teaser row: a gift glyph plus whether the reward is collected in game,
 * lands on the RSI account (pledge items, Twitch Drops, codes, contest prizes),
 * or both. The tooltip says what to do about it. The same tag marks a post that
 * sells pledge items (`store`, feedback #462) — in neutral colours and with a
 * price-tag glyph, because those items cost money.
 *
 * ds-new: reward marker — a status tag in `--sc-success` (a gain for the player,
 * not an error, not elevated access); same shape as the stream's stage/video tags.
 * ds-new: store marker — the same tag in `--sc-fg-1` (information, not a gain; readable on a photo too).
 * ds-new: event marker (`event`, feedback #466) — the same tag in `--sc-accent`: an in-game event sorted in
 * among the hub's news rows, told apart from the posts by this "Ingame" tag.
 */
@Component({
  selector: 'sc-reward-badge',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-kind]': 'kind()' },
  template: `
    <span class="rw" [scTooltip]="('news.reward.hint.' + kind()) | translate" scTooltipTier="info" [attr.tabindex]="focusable() ? 0 : null">
      <svg class="rw-ico" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round">
        @if (kind() === 'event') {
          <rect x="2.5" y="3.5" width="11" height="10" rx="1" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
        } @else if (kind() === 'store') {
          <path d="M2 3v4.6l6.6 6.6 5.6-5.6L7.6 2H3Z" /><circle cx="5" cy="5" r="1" />
        } @else {
          <rect x="2" y="6" width="12" height="3" rx="0.5" /><path d="M3 9v5h10V9M8 6v8M8 6C6.5 6 4.5 5.2 5 3.6 5.5 2 7.4 3.4 8 6Zm0 0c.6-2.6 2.5-4 3-2.4.5 1.6-1.5 2.4-3 2.4Z" />
        }
      </svg>
      <span>{{ ('news.reward.label.' + kind()) | translate }}</span>
    </span>
  `,
  styles: [`
    /* Above the card's stretched link (z-index 3), like the card's own actions, so hover and focus reach the hint. */
    :host { display: inline-flex; vertical-align: middle; position: relative; z-index: 6; }
    .rw {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 1px 6px; border-radius: 4px;
      font-family: var(--sc-font-display); font-size: max(0.6rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; line-height: 1.5; white-space: nowrap;
      color: var(--sc-success);
      border: 1px solid color-mix(in srgb, var(--sc-success) 50%, transparent);
      background: color-mix(in srgb, var(--sc-success) 10%, transparent);
    }
    :host([data-kind='store']) .rw {
      color: var(--sc-fg-1);
      border-color: color-mix(in srgb, var(--sc-fg-1) 40%, transparent);
      background: color-mix(in srgb, var(--sc-fg-1) 6%, transparent);
    }
    :host([data-kind='event']) .rw {
      color: var(--sc-accent);
      border-color: color-mix(in srgb, var(--sc-accent) 50%, transparent);
      background: color-mix(in srgb, var(--sc-accent) 10%, transparent);
    }
    .rw:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .rw-ico { width: 12px; height: 12px; flex: none; }
  `],
})
export class RewardBadgeComponent {
  readonly kind = input.required<NewsMarker | 'event'>();
  /** False inside a link (an event row): nothing interactive may nest in an anchor; the link carries the focus. */
  readonly focusable = input(true);
}
