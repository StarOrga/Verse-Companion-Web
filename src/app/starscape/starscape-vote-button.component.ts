import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { StarscapeVotesService } from './starscape-votes.service';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

/**
 * The Star-Citizen thumbs-up (admin feedback 058468f7).
 *
 * Spectrum marks an upvote with two stacked triangles rather than a hand, and
 * that is what this draws: two flat-based triangles, hollow while the image is
 * un-voted and filled once the vote is cast — the outline/solid pair is what
 * makes the state readable at tile size without a colour-only cue. The mark is
 * an inline SVG written here on purpose; no RSI asset is fetched or copied.
 *
 * The badge next to the mark is the AGGREGATE - every user's votes, served by
 * `starscape_vote_state()` / `starscape_top_wallpapers()`, which count the
 * self-read-only `wallpaper_votes` table without ever returning who voted. The
 * filled mark is the caller's own state; the number never is (admin feedback
 * bfd2149a).
 *
 * A vote is a real ACTION, so this is a `<button>`, never an anchor — and it
 * lives OUTSIDE the tile's `<a>` (a button nested in an anchor is invalid HTML
 * and swallows the anchor's middle-click behaviour).
 */
@Component({
  selector: 'sc-vote-button',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The host carries the state so the PARENT can style it — the gallery keeps a
  // cast vote visible on a tile that is not being hovered.
  host: { '[class.is-voted]': 'voted()' },
  template: `
    <!-- The number is EVERYBODY'S tally, never the caller's own state - and a
         bare digit does not say which. So the tooltip/aria-label spells it out
         ("12 votes in total (all users)") and, once the caller has voted, adds
         "your vote is included". Admin feedback bfd2149a: without that you
         cannot tell whether the Top 7 reflects everyone or only yourself. -->
    @let tally = totalKey() | translate: { count: count() };
    @let mine = voted() ? tally + ' · ' + ('starscape.vote.mine' | translate) : tally;
    @let hint = mine + ' · ' + (label() | translate);
    <!-- Wrapped: a disabled <button> gets no pointer events, so the tooltip
         directive (which needs hover/focus on a live element) sits on this
         span instead of the button itself (ui-defaults R1). -->
    <span class="vote-wrap" [scTooltip]="hint" scTooltipTier="label">
      <button
        type="button"
        class="vote"
        [class.voted]="voted()"
        [class.busy]="busy()"
        [class.compact]="compact()"
        [disabled]="!votes.canVote() || busy()"
        [attr.aria-pressed]="voted()"
        [attr.aria-label]="hint"
        (click)="onClick($event)">
        <svg class="vote-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path d="M12 2.4 L20.6 11 L3.4 11 Z" />
          <path d="M12 13 L20.6 21.6 L3.4 21.6 Z" />
        </svg>
        <!-- Rendered at zero too. A blank badge is indistinguishable from "the
             counts never loaded", which is exactly how the missing tally read on
             a gallery where almost nothing has been voted for yet - and on touch
             there is no tooltip to fall back on. -->
        <span class="vote-count" [class.zero]="count() === 0">{{ count() }}</span>
        <!-- Full size (lightbox row): the action is named, so it reads as a button and not a stray badge (#495). -->
        @if (!compact()) { <span class="vote-label">{{ 'starscape.vote.short' | translate }}</span> }
      </button>
    </span>
  `,
  styles: [`
    :host { display: inline-flex; }
    .vote-wrap { display: inline-flex; }
    .vote {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      min-width: 44px; min-height: 32px; padding: 4px 10px;
      border-radius: 999px; cursor: pointer;
      font: inherit; font-size: max(0.72rem, var(--sc-fs-floor)); font-variant-numeric: tabular-nums;
      color: var(--sc-fg-1);
      background: rgba(0, 0, 0, 0.79);
      border: 1px solid var(--sc-border);
      transition: color 0.16s ease, border-color 0.16s ease, background 0.16s ease, transform 0.12s ease;
    }
    .vote:hover:not(:disabled) {
      color: var(--sc-accent); border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 18%, rgba(0, 0, 0, 0.62));
    }
    .vote:active:not(:disabled) { transform: scale(0.94); }
    .vote:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    /* Signed out: still shows the public tally, but says why it does nothing
       (the title/aria-label carries the "sign in to vote" line). */
    .vote:disabled { cursor: not-allowed; opacity: 0.65; }
    .vote.busy { opacity: 0.8; }
    .vote.voted { color: var(--sc-accent); border-color: var(--sc-accent);
      background: color-mix(in srgb, var(--sc-accent) 22%, rgba(0, 0, 0, 0.62)); }

    /* The public tally. Kept legible-but-quiet at zero so an unvoted tile still
       answers "how many votes does this have?" instead of staying silent. */
    .vote-count { font-variant-numeric: tabular-nums; }
    .vote-count.zero { opacity: 0.72; }

    .vote-mark { width: 15px; height: 15px; flex: 0 0 auto; display: block; }
    .vote-mark path {
      fill: none; stroke: currentColor; stroke-width: 1.9;
      stroke-linejoin: round; vector-effect: non-scaling-stroke;
    }
    /* Cast → the triangles fill in. Shape AND fill change together, so the
       state does not rest on colour alone. */
    .vote.voted .vote-mark path { fill: currentColor; }

    /* Full-size control in the lightbox caption, where it sits in a button row
       next to Share/Download rather than floating over artwork. */
    /* ds-ok: white on the dark glass, the same look as the lightbox row's Download / RSI buttons. */
    .vote:not(.compact) {
      min-height: 34px; padding: 6px 14px; color: #fff; border-color: rgba(255, 255, 255, 0.22);
      font-size: max(0.82rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.05em;
    }
    .vote:not(.compact).voted { color: var(--sc-accent); border-color: var(--sc-accent); }
    .vote:not(.compact):hover:not(:disabled) { color: var(--sc-accent); border-color: var(--sc-accent); }

    /* Touch: 48px, matching the gallery's own coarse-pointer floor (the
       app-wide 0.994 press scale measures a 44px control as 43px). */
    @media (pointer: coarse) {
      .vote { min-height: 48px; min-width: 48px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .vote { transition: none; }
      .vote:active:not(:disabled) { transform: none; }
    }
  `],
})
export class StarscapeVoteButtonComponent {
  readonly votes = inject(StarscapeVotesService);

  readonly imageId = input.required<string>();
  /** Tile overlay (small) vs. lightbox caption (regular button height). */
  readonly compact = input(false);

  readonly count = computed(() => this.votes.counts().get(this.imageId()) ?? 0);
  readonly voted = computed(() => this.votes.mine().has(this.imageId()));
  readonly busy = computed(() => this.votes.busy().has(this.imageId()));

  /** What a click would DO - the action half of the tooltip. */
  readonly label = computed(() => {
    if (!this.votes.canVote()) return 'starscape.vote.signedOut';
    return this.voted() ? 'starscape.vote.remove' : 'starscape.vote.add';
  });

  /**
   * How the public tally is phrased. ngx-translate has no plural selector here,
   * so the three cases are three keys - "0 Stimmen" and "1 Stimmen" would both
   * be wrong, and this string is the whole point of the feature.
   */
  readonly totalKey = computed(() => {
    const n = this.count();
    if (n === 0) return 'starscape.vote.totalNone';
    return n === 1 ? 'starscape.vote.totalOne' : 'starscape.vote.total';
  });

  onClick(ev: Event): void {
    // The tile behind this button is a link to the CDN original — a vote must
    // never bubble into it, and in the lightbox it must not close the overlay.
    ev.preventDefault();
    ev.stopPropagation();
    void this.votes.toggle(this.imageId());
  }
}
