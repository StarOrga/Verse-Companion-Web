import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { NavOriginService, PageCrumb } from './nav-origin.service';
import { FeedbackSpotDirective } from '../../feedback/feedback-spot.directive';
import { BetaService } from '../../core/beta.service';
import { ShellChromeService } from '../../shell/fusion-bar/shell-chrome.service';
import { ScTooltipDirective } from '../tooltip/sc-tooltip.directive';

/**
 * The one page header of the Codex and Hangar pages (2026-10-07: every page
 * had hand-built its own — `.head`, `.kb-head`, `.crumbrow`, `.top-row` or
 * nothing — with the back link in three positions and four wordings).
 *
 *   Codex › Index › …                        [aside: build pill, view toggle]
 *   Title                                     [actions]
 *   Subtitle (one line, ellipsised)
 *
 * Two lines, not three (2026-12-03: the head took a quarter of the admin
 * page): the eyebrow only named the area the crumbs and the nav already name,
 * so the plain header no longer shows it — only a main page hero
 * (`.sc-stage-hero`, styles.scss) keeps its eyebrow. The subtitle is one line;
 * a longer one is cut with an ellipsis and shown whole as a tooltip.
 *
 * The crumbs are real anchors (middle click opens a tab). The page's own title
 * is the `<h1>`, never repeated as the last crumb. A page whose title lives in
 * a stage of its own (the ship page, the set page) leaves `title` empty and
 * gets the crumb row only.
 *
 * Slots: `[phAside]` right of the crumbs, `[phActions]` right of the title,
 * `[phTitle]` adds to the plain `<h1>` text (a title with markup). With
 * `slotTitle` set, the `<h1>` holds the slot alone: the title text comes from
 * the page, wrapped in its own element (the feedback board's liveness-tinted
 * title, admin feedback #422), and `rememberAs` names the page.
 */
@Component({
  selector: 'sc-page-header',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, FeedbackSpotDirective, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- One [phTitle] slot for both heading levels: two <ng-content> with the same selector project into one only. -->
    <ng-template #titleSlot><ng-content select="[phTitle]" /></ng-template>
    <div class="ph-top">
      @if (crumbs().length) {
        <nav class="crumbs" [attr.aria-label]="'pageHeader.crumbsAria' | translate">
          <ol>
            @for (c of crumbs(); track $index) {
              <li>
                <a class="crumb" [routerLink]="$any(c.link)" [queryParams]="c.queryParams ?? null">{{
                  c.label ?? (c.labelKey! | translate: (c.labelParams ?? undefined))
                }}</a>
              </li>
            }
          </ol>
        </nav>
      }
      <div class="ph-aside"><ng-content select="[phAside]" /></div>
    </div>
    @if (title() || slotTitle() || eyebrow() || subtitle()) {
      <div class="ph-main" [scFeedbackSpot]="'feedbackSpot.headline'" [scFeedbackSpotText]="title() ?? rememberAs()">
        <div class="ph-title">
          @if (eyebrow(); as e) { <p class="eyebrow">{{ e }}</p> }
          @if (title() || slotTitle()) {
            @if (level() === 2) {
              <h2 class="ph-h">{{ title() }}<ng-container [ngTemplateOutlet]="titleSlot" /></h2>
            } @else {
              <h1 class="ph-h">{{ title() }}<ng-container [ngTemplateOutlet]="titleSlot" /></h1>
            }
          }
          @if (subtitle(); as s) {
            <p class="sub" [scTooltip]="s" [scTooltipDisabled]="!subClipped()"
               (pointerenter)="measureSub($event)">{{ s }}</p>
          }
        </div>
        <div class="ph-actions"><ng-content select="[phActions]" /></div>
      </div>
    }
  `,
  styles: [`
    :host { display: block; }
    .ph-top { display: flex; align-items: center; gap: 10px 16px; flex-wrap: wrap; min-height: 28px; }
    /* Nothing to show in the top row (no crumbs, or the shell bar carries them, and no aside):
       drop the row, or it stays as 28px of empty space above the title. */
    .ph-top:not(:has(.crumbs, .ph-aside > *)) { display: none; }
    .ph-aside { margin-left: auto; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .ph-aside:empty { display: none; }
    .crumbs ol { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; align-items: center; }
    .crumbs li { display: inline-flex; align-items: center; min-width: 0; }
    .crumbs li + li::before {
      content: '›'; color: var(--sc-fg-2); margin: 0 8px; opacity: 0.6;
    }
    .crumb {
      font-size: max(0.82rem, var(--sc-fs-label-min, var(--sc-fs-ui-min)), var(--sc-fs-floor)); color: var(--sc-fg-2); text-decoration: none;
      max-width: 28ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      display: inline-flex; align-items: center; min-height: var(--sc-tap-min);
      transition: color 0.16s;
    }
    .crumb:hover, .crumb:focus-visible { color: var(--sc-accent); text-decoration: none; }
    .ph-main {
      display: flex; justify-content: space-between; align-items: flex-end;
      gap: 12px 24px; flex-wrap: wrap; margin-top: 4px;
    }
    .ph-top:not(:has(.crumbs, .ph-aside > *)) + .ph-main { margin-top: 0; }
    .ph-title { display: flex; flex-direction: column; gap: 4px; min-width: 0; flex: 1 1 auto; }
    /* Shown only in a main page hero (styles.scss .sc-stage-hero, which sets its font at the
       --sc-fs-label-min floor), never in the plain header. */
    .eyebrow { display: none; }
    .ph-h { margin: 0; line-height: 1.15; }
    /* Level 2 keeps the h1 look: only the outline changes, never the page. */
    h2.ph-h { font-size: 2em; overflow-wrap: break-word; }
    .sub {
      margin: 0; color: var(--sc-fg-2); max-width: var(--sc-measure);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      /* The uncut line must not count as the header's min-content width, or a grid/flex parent
         widens to it and a phone scrolls sideways (keybinds REQ-24 at 375px). */
      contain: inline-size;
    }
    .ph-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .ph-actions:empty { display: none; }
    @media (max-width: 720px) {
      .ph-main { flex-direction: column; align-items: stretch; }
      .crumb { max-width: 22ch; }
      /* Tighter on a phone: with the 13px crumb a short aside (a time stamp and one action) no longer fitted beside the trail at 390px. */
      .ph-top { column-gap: var(--sc-ph-top-gap, 8px); }
    }
    /* Touch: a long path scrolls sideways in one row instead of wrapping into two rows of thin targets;
       every crumb is >= 44px wide and as tall as the touch floor (separators are decoration). */
    @media (pointer: coarse) {
      .crumbs { overflow-x: auto; scrollbar-width: none; overscroll-behavior-x: contain; }
      .crumbs ol { flex-wrap: nowrap; white-space: nowrap; }
      .crumbs li { flex: none; scroll-snap-align: start; }
      .crumb { min-width: 44px; justify-content: center; padding-inline: 10px; }
      .crumbs li + li::before { margin: 0 2px; }
      /* The trail starts on the page edge, in line with the eyebrow and the title below it: the first crumb keeps its
         44px target but not the leading pad. */
      .crumbs li:first-child .crumb { padding-inline-start: var(--sc-crumb-lead-pad, 0px); justify-content: var(--sc-crumb-lead-justify, flex-start); }
    }
    /* Beta "shell": the trail lives in the Fusion bar from tablet up (phones keep it here). */
    @media (min-width: 721px) {
      :host-context([data-layout]) .crumbs { display: none; }
      /* …and with no aside the row would stay as empty space above the title. */
      :host-context([data-layout]) .ph-top:not(:has(.ph-aside > *)) { display: none; }
      :host-context([data-layout]) .ph-main { margin-top: 0; }
    }
  `],
})
export class PageHeaderComponent {
  private readonly origin = inject(NavOriginService);
  private readonly router = inject(Router);

  /** Ancestor pages, outermost first. The current page is the title, not a crumb. */
  readonly crumbs = input<readonly PageCrumb[]>([]);
  readonly eyebrow = input<string | null | undefined>(null);
  readonly title = input<string | null | undefined>(null);
  /** 2 when the header sits in the lower half of a page that already has its <h1> ("Mehr in Codex"): same look, one <h1> per page. */
  readonly level = input<1 | 2>(1);
  readonly subtitle = input<string | null | undefined>(null);
  /** The heading renders from `[phTitle]` alone (no `title`); pass `rememberAs` as the page's name. */
  readonly slotTitle = input(false);
  /**
   * The name later pages show in a crumb back to this one — defaults to
   * `title`; a page whose title sits in its own stage passes it here.
   */
  readonly rememberAs = input<string | null | undefined>(null);
  /** The subtitle is cut by its ellipsis: only then does it carry the whole text as a tooltip. */
  protected readonly subClipped = signal(false);

  constructor() {
    effect(() => {
      const name = this.rememberAs() ?? this.title();
      if (name) this.origin.rememberTitle(this.router.url, name);
    });
    // Beta "shell": hand the trail + title to the Fusion bar (it shows them in the capsule).
    const chrome = inject(ShellChromeService);
    const shellOn = inject(BetaService).isEnabled('shell');
    let unpublish: (() => void) | null = null;
    effect(() => {
      unpublish?.();
      unpublish = shellOn()
        ? chrome.publishCrumbs(this, { crumbs: this.crumbs(), title: this.title() ?? this.rememberAs() ?? null })
        : null;
    });
    inject(DestroyRef).onDestroy(() => unpublish?.());
  }

  protected measureSub(e: PointerEvent): void {
    const el = e.currentTarget as HTMLElement;
    this.subClipped.set(el.scrollWidth > el.clientWidth + 1);
  }
}
