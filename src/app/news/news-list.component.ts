import { SammlungStripComponent, SammlungStripItem } from '../shared/sammlung-strip/sammlung-strip.component';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnDestroy,
  OnInit,
  TemplateRef,
  ViewContainerRef,
  computed,
  effect,
  linkedSignal,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BetaService } from '../core/beta.service';
import { OverlayOriginService } from '../shared/overlay-frame/overlay-origin.service';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { ScPopupComponent } from '../shared/popup/sc-popup.component';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { NewsService, VerseNewsItem } from './news.service';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { STREAM_CHANNELS } from './news-stage';
import { channelIconSvg } from './channel-icons';
import { nextPatchDistance } from './patch-stats';
import { relativeTime } from './relative-time';
import { NewsThumbComponent } from './news-thumb.component';
import { UpcomingShipsNoticeComponent } from './upcoming-ships-notice.component';
import { isPlainLeftClick } from '../core/modified-click.util';
import { SameRouteRefreshService } from '../core/same-route-refresh.service';
import { NeuroFieldDirective } from '../core/neuro-field.directive';
import { PATH_ICONS } from '../shared/item-path/path-icons';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { AnalyticsService } from '../core/analytics.service';
import { EventsTeaserComponent } from './events-teaser.component';
import { isEventNews } from './news-events';
import { itemReward, runningRewardEnd } from './news-rewards';
import { newsTags } from './news-tags';
import { RewardBadgeComponent } from './reward-badge.component';
import { RewardRunComponent } from './reward-run.component';
import { VerseEventsService } from './verse-events.service';

type FeedFilter = 'all' | 'comm-link' | 'youtube' | 'spectrum' | 'patch' | 'events' | 'ingame' | 'rewards' | 'saved';
const FEED_CHANNELS: readonly VerseNewsItem['channel'][] = [...STREAM_CHANNELS, 'patch'];

/** How many stream tiles the first serving holds, and how many each "more" adds. */
const STREAM_PAGE = 12;
/** How long the share button says "Link copied" / "Couldn't copy link" (same as Starscape). */
const SHARE_HINT_MS = 2600;

/**
 * Angular's HTML sanitizer removes <svg> from an [innerHTML] binding outright —
 * which is why every channel glyph on this page has been rendering as nothing at
 * all since it was introduced (Chrome logs "sanitizing HTML stripped some
 * content" for each one). Every markup string in this file is a compile-time
 * constant with no interpolation, so the bypass carries no injection surface.
 *
 * Cached by source string so a binding keeps referential identity across change
 * detection and does not rewrite its innerHTML on every cycle.
 */
const SAFE_SVG = new Map<string, SafeHtml>();

/**
 * Verse News — "Bühne · Befund · Strom".
 *
 * Rebuilt 2026-08-20 from the rethink in
 * `.claude/rethink/2026-08-20-verse-news-entry/` (design Ⓐ, chosen by the owner
 * on the concept page). What the measurement of the old page found, and what
 * each part of this one answers:
 *
 * - The page was **7,327 px ≈ 7.7 screens** and opened on a filter bar above a
 *   297 px band holding a single video. It now opens on one image.
 * - Its only composed element, the hero tile, was defined as "first item of the
 *   Today bucket" — a bucket that did not exist on the measured day, so the
 *   hero never rendered. The stage is now picked by score over the whole pool
 *   (`pickStage`), which cannot come back empty.
 * - The patch apparatus (rotating KPI carousel, two filter axes, the full
 *   history) occupied **2,019 px entirely above the first news article**. It
 *   moved to `/verse/patches`; what stays here is one sentence — which build is
 *   live and when the next one is due.
 *
 * Three objects, in this order: the stage, the verdict, the stream. The density
 * budget the owner set — at most three eye-catchers — is the reason there is no
 * fourth.
 */
@Component({
  selector: 'sc-news-list',
  standalone: true,
  imports: [
    RewardBadgeComponent,
    RewardRunComponent,
    NeuroFieldDirective,
    TranslatePipe,
    RouterLink,
    NewsThumbComponent,
    UpcomingShipsNoticeComponent,
    ScTooltipDirective,
    ScPopupComponent,
    ScActionDirective,
    SammlungStripComponent,
    EventsTeaserComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="news-page sc-enter-stagger" [class.landed]="landed()">
      <p class="sc-sr-only" role="status" aria-live="polite">{{ (shareHint()?.key ?? '') | translate }}</p>
      <!-- ══ 1 · THE STAGE ══════════════════════════════════════════════════
           Full-bleed artwork, an overline, a headline and one action. No page
           title above it: the stage's own headline IS the page's opening line,
           and a title bar over a hero is the "toolbar above a list" the rethink
           set out to remove. -->
      @if (svc.loading() && !svc.feed()) {
        <div class="stage skel" aria-hidden="true">
          <span class="skel-art sc-skel-field" scNeuroField></span>
          <span class="stage-body">
            <span class="skel-line sc-skel-line sm"></span>
            <span class="skel-line sc-skel-line lg" style="--sc-skel-i: 1"></span>
            <span class="skel-line sc-skel-line" style="--sc-skel-i: 2"></span>
          </span>
        </div>
      } @else if (hero(); as item) {
        <article class="stage sc-enter" style="--sc-enter-i: 1" [attr.data-channel]="item.channel">
          <sc-news-thumb
            class="stage-art"
            [images]="imagesOf(item)"
            [channel]="item.channel"
            [channelLabel]="('news.channels.' + item.channel) | translate"
            [channelIcon]="iconFor(item.channel)"
            [featured]="true" />
          <span class="stage-scrim" aria-hidden="true"></span>
          <div class="stage-body">
            <p class="overline">
              <span class="ch-icon" [class.brand-mark]="item.channel === 'youtube'" [innerHTML]="safeIcon(item.channel)"></span>
              <span>{{ ('news.channels.' + item.channel) | translate }}</span>
              <span class="dot-sep" aria-hidden="true">·</span>
              <time>{{ relTime(item.publishedAt) }}</time>
              @for (tag of tagsOf(item); track tag) { <sc-reward-badge class="overline-reward" [kind]="tag" /> }
            </p>
            <!-- Stretched link (d2171662): the headline is a real anchor to the
                 source and its overlay span covers the whole stage, so middle
                 click and Ctrl/⌘+click reach the article natively. A plain left
                 click stays in the app and opens the detail overlay. -->
            <h2>
              <a class="stage-link" [attr.href]="itemHref(item)" [attr.target]="shell() ? null : '_blank'" [attr.rel]="shell() ? null : 'noopener noreferrer'"
                 (click)="onItemClick($event, item)"
                 (keydown.space)="onItemSpace($event, item)">{{ item.title }}<span
                   class="stage-link-touch-target" aria-hidden="true"></span></a>
            </h2>
            @if (item.summary) { <p class="stage-deck">{{ item.summary }}</p> }
            <!-- The CTA is a real anchor, not a decorated span. As a span with
                 pointer-events:none it looked like the primary control and
                 did nothing: the click fell through to the <p>, which has no
                 handler, so only the strip BELOW the row (bare stage link) ever
                 responded — reported as "the buttons only work at the bottom
                 edge". The row itself is now transparent to the pointer and
                 every control in it takes its own hits. -->
            <p class="stage-actions">
              <a class="cta" [href]="item.url" target="_blank" rel="noopener noreferrer"
                 (click)="onItemClick($event, item)">
                {{ (isVideo(item) ? 'news.stage.watch' : 'news.stage.read') | translate }} →
              </a>
              <button type="button" class="act fav icon-only" [class.on]="isFav(item)"
                      [attr.aria-pressed]="isFav(item)"
                      [scTooltip]="favLabel(item) | translate" scTooltipTier="info"
                      (click)="toggleFavorite($event, item)">
                <span class="ic" [innerHTML]="favIcon(isFav(item))"></span>
                <span class="lbl">{{ favLabel(item) | translate }}</span>
              </button>
              <button type="button" class="act share"
                      (click)="share($event, item)">
                <span class="ic" [innerHTML]="shareIcon()"></span>
                <span class="lbl">{{ shareLabel(item) | translate }}</span>
              </button>
            </p>
          </div>

          <!-- ══ 2 · THE VERDICT ═══════════════════════════════════════════
               Docked into the stage's lower edge, on its own surface. The whole
               of "where does the build stand" above the fold, in one sentence
               plus its basis — and it never appears again further down. -->
          @if (verdictReady()) {
            <aside class="verdict" [class.fresh]="!!verdictFresh()"
                   [attr.data-fresh]="verdictFresh()"
                   [attr.aria-label]="verdictLabelKey() | translate">
              <p class="verdict-label">
                @if (verdictFresh()) { <span class="pulse" aria-hidden="true"></span> }
                {{ verdictLabelKey() | translate }}
              </p>
              <p class="verdict-line" [innerHTML]="verdictLine()"></p>
              @if (verdictBasis(); as basis) {
                <p class="verdict-basis">{{ basis }}</p>
              }
              <a class="verdict-link" routerLink="/verse/patches">
                {{ verdictLinkKey() | translate }} →
              </a>
            </aside>
          }
        </article>
      } @else if (svc.error(); as err) {
        <div class="sc-card err" role="alert">
          <span><strong>{{ 'news.errorTitle' | translate }}:</strong> {{ err | translate }}</span>
          <button type="button" class="retry" [disabled]="svc.loading()" (click)="retry()">{{ 'errors.retry' | translate }}</button>
        </div>
      }

      <!-- Codex "Upcoming Ships" delta (feedback d3fbc023): self-hides when
           there is nothing new since the user last looked. -->
      <sc-upcoming-ships-notice />

      <!-- In-game events (feedback #389): what runs now and the next one, from
           the event timeline. Self-hides when nothing runs or is due. -->
      <sc-events-teaser class="sc-enter" style="--sc-enter-i: 2" variant="news_top" [news]="svc.feed()?.news ?? []" />

      <!-- ══ 3 · THE STREAM ════════════════════════════════════════════════
           One flat, reverse-chronological grid. No Heute/Diese Woche/Älter
           bands: those are what bound the hero to a bucket that is empty on
           most days, and a relative timestamp on the tile carries the same
           information without a section that can render empty. -->
      <!-- The Sammlung pattern (concept nachschub-hq r4-d1-s7n): the posts the reader collected, as one strip above the stream. -->
      <sc-sammlung-strip class="sc-enter" style="--sc-enter-i: 2" [items]="collectedItems()" [wide]="true" [ariaLabel]="'sammlungStrip.newsAria' | translate" />

      <section class="stream sc-enter" style="--sc-enter-i: 2" [attr.aria-label]="'news.stream.title' | translate">
        <header class="stream-head">
          <!-- Source filter chips (toggle buttons). They and the search apply
               to the feed only - the hero above always shows the newest item. -->
          <div class="chips" role="group" [attr.aria-label]="'news.stream.filterAria' | translate">
            @for (f of filters; track f) {
              <button type="button" class="chip" [class.on]="activeFilter() === f" [class.saved]="f === 'saved'"
                      [attr.aria-pressed]="activeFilter() === f"
                      (click)="pickFilter(f)">
                @if (f === 'saved') { <span class="ic" [innerHTML]="favIcon(true)"></span> }
                <span class="chip-lbl">{{ filterLabel(f) | translate }}</span>
                <span class="chip-num">{{ filterCount(f) }}</span>
              </button>
            }
          </div>
          @if (svc.loading() && svc.feed()) {
            <span class="freshness refreshing" role="status" aria-live="polite">
              <span class="pulse" aria-hidden="true"></span>
              {{ 'news.refreshing' | translate }}
            </span>
          } @else if (updatedRel(); as rel) {
            <span class="freshness" [class.stale]="updatedStale()">
              <span class="pulse" aria-hidden="true"></span>
              {{ 'news.lastUpdated' | translate:{ rel: rel } }}
            </span>
          }
        </header>

        @if (svc.loading() && !svc.feed()) {
          <div class="cards" aria-hidden="true">
            @for (n of [1, 2, 3, 4, 5, 6]; track n; let i = $index) {
              <div class="card skel" [style.--sc-skel-i]="i">
                <span class="skel-thumb sc-skel-field" scNeuroField [neuroIndex]="i"></span>
                <span class="skel-body">
                  <span class="skel-line sc-skel-line lg"></span>
                  <span class="skel-line sc-skel-line sm" style="--sc-skel-i: 1"></span>
                </span>
              </div>
            }
          </div>
        } @else if (visibleStream().length === 0) {
          <p class="sc-card empty">
            {{ emptyKey() | translate }}
          </p>
        } @else {
          <div class="cards">
            @for (item of visibleStream(); track item.id) {
              <article class="card sc-reveal" [class.video]="isVideo(item)"
                       [attr.data-channel]="item.channel">
                <div class="thumb-wrap">
                  <sc-news-thumb
                    [images]="imagesOf(item)"
                    [channel]="item.channel"
                    [channelLabel]="('news.channels.' + item.channel) | translate"
                    [channelIcon]="iconFor(item.channel)"
                    [featured]="false" />
                  @if (isVideo(item)) {
                    <span class="play" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.6v12.8a.6.6 0 0 0 .92.5l9.6-6.4a.6.6 0 0 0 0-1L8.92 5.1a.6.6 0 0 0-.92.5z"/></svg>
                    </span>
                  }
                </div>
                <div class="body">
                  <h3>
                    <a class="card-link" [attr.href]="itemHref(item)" [attr.target]="shell() ? null : '_blank'" [attr.rel]="shell() ? null : 'noopener noreferrer'"
                       (click)="onItemClick($event, item)"
                       (keydown.space)="onItemSpace($event, item)">{{ item.title }}<span
                         class="card-link-touch-target" aria-hidden="true"></span></a>
                  </h3>
                  <sc-reward-run [item]="item" [now]="clock()" />
                  <div class="foot">
                    <span class="when">
                      @if (isVideo(item)) {
                        <span class="vid-tag">{{ 'news.videos.badge' | translate }}</span>
                      }
                      <!-- The saved half can hold the item that is also on the
                           stage (eda0e19b). Saying so is cheaper than leaving
                           the reader to wonder why the hero repeats itself. -->
                      @if (onStage(item)) {
                        <span class="stage-tag">{{ 'news.stream.onStage' | translate }}</span>
                      }
                      @for (tag of tagsOf(item); track tag) { <sc-reward-badge class="card-reward" [kind]="tag" /> }
                      <time>{{ relTime(item.publishedAt) }}</time>
                    </span>
                    <!-- Same two controls, same glyphs, same labels as the stage
                         and the detail view — only the label is visually hidden
                         here, where the foot row has no room for it. -->
                    <span class="actions">
                      <button type="button" class="act fav icon-only" [class.on]="isFav(item)"
                              [attr.aria-pressed]="isFav(item)"
                              [scTooltip]="favLabel(item) | translate" scTooltipTier="info"
                              (click)="toggleFavorite($event, item)">
                        <span class="ic" [innerHTML]="favIcon(isFav(item))"></span>
                        <span class="lbl">{{ favLabel(item) | translate }}</span>
                      </button>
                      <button type="button" class="act share icon-only"
                              [scTooltip]="shareLabel(item) | translate" scTooltipTier="info"
                              (click)="share($event, item)">
                        <span class="ic" [innerHTML]="shareIcon()"></span>
                        <span class="lbl">{{ shareLabel(item) | translate }}</span>
                      </button>
                      <a class="act ext" [href]="item.url" target="_blank" rel="noopener noreferrer"
                         (click)="$event.stopPropagation()"
                         [attr.aria-label]="'news.openExternal' | translate:{ host: hostOf(item.url) }"
                         [scTooltip]="'news.openExternal' | translate:{ host: hostOf(item.url) }">{{ hostOf(item.url) }} ↗</a>
                    </span>
                  </div>
                </div>
              </article>
            }
          </div>

          @if (hasMore()) {
            <button type="button" class="more" (click)="showMore()">
              {{ 'news.stream.more' | translate:{ count: remaining() } }}
            </button>
          }
        }
      </section>

      <!-- The upcoming event calendar under the stream (feedback #389). -->
      <sc-events-teaser class="events-bottom" variant="news_bottom" [news]="svc.feed()?.news ?? []" />
    </section>

    <!-- Enlarged in-app detail (CDK overlay, portaled to <body>). -->
    <ng-template #detailTpl>
      @if (selected(); as item) {
        <sc-popup [closeBeside]="true" kind="large" [eyebrow]="'news.detail.eyebrow' | translate" [title]="item.title" (closed)="closeDetail()">
          <div class="thumb-wrap nd-media">
            <sc-news-thumb
              [images]="imagesOf(item)"
              [channel]="item.channel"
              [channelLabel]="('news.channels.' + item.channel) | translate"
              [channelIcon]="iconFor(item.channel)"
              [featured]="true" />
            <!-- For a video the hero doubles as the play target: one tap from
                 the detail view straight into the clip. -->
            @if (isVideo(item)) {
              <a class="play play-link" [href]="item.url" target="_blank" rel="noopener noreferrer"
                 [attr.aria-label]="'news.videos.play' | translate"
                 [scTooltip]="'news.videos.play' | translate" scTooltipTier="label">
                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.6v12.8a.6.6 0 0 0 .92.5l9.6-6.4a.6.6 0 0 0 0-1L8.92 5.1a.6.6 0 0 0-.92.5z"/></svg>
              </a>
            }
          </div>
          <div class="nd-body">
            <div class="nd-chan">
              <span class="ch-icon" [class.brand-mark]="item.channel === 'youtube'" [innerHTML]="safeIcon(item.channel)"></span>
              <span>{{ ('news.channels.' + item.channel) | translate }}</span>
              <span class="dot-sep">·</span>
              <time>{{ relTime(item.publishedAt) }}</time>
              <!-- The detail view names the reward too (feedback #462): opened by a deep link, it is the only view. -->
              @for (tag of tagsOf(item); track tag) { <sc-reward-badge [kind]="tag" /> }
            </div>
            <sc-reward-run [item]="item" [now]="clock()" />
            @if (item.summary) { <p class="nd-summary">{{ item.summary }}</p> }
          </div>
          <ng-container popupActions>
            <a scAction tier="primary" [href]="item.url" target="_blank" rel="noopener noreferrer">
              {{ 'news.openExternal' | translate:{ host: hostOf(item.url) } }} ↗
            </a>
            <button type="button" scAction [class.on]="isFav(item)"
                    [attr.aria-pressed]="isFav(item)" [attr.aria-label]="favLabel(item) | translate"
                    [scTooltip]="favLabel(item) | translate" scTooltipTier="info"
                    (click)="toggleFavorite($event, item)">
              <span class="ic" [innerHTML]="favIcon(isFav(item))"></span>
            </button>
            <button type="button" scAction (click)="share($event, item)">
              <span class="ic" [innerHTML]="shareIcon()"></span>
              {{ shareLabel(item) | translate }}
            </button>
          </ng-container>
        </sc-popup>
      }
    </ng-template>
  `,
  styles: [`
    /* The feed landed after the skeleton showed (\`landed\`): what takes the skeleton's place
       comes at once, in a short fade without a stagger. The page's rise (.sc-enter, delayed
       steps of 560 ms from opacity 0) replayed for every new or re-shown block and left the
       page blank between skeleton and content for a moment (2026-12-13). */
    /* Only what is new at that moment: a block that stood already (the stream head) would restart
       its animation on the switch and flicker. */
    .news-page.landed .stage.sc-enter,
    .news-page.landed sc-events-teaser.sc-enter,
    .news-page.landed .card.sc-reveal { animation: sc-enter-fade 180ms ease-out backwards; animation-delay: 0ms; }
    :host {
      --news-tile: 300px;
      --news-gap: 16px;
      display: block;
    }
    /* --sc-page-lead puts a page that opens on a hard card edge on the same
       optical line as one that opens on an <h1> (see styles.scss). Verse News
       is the only top-level page without a heading, so without it the stage
       reads as sitting tighter under the nav bar than every other menu item. */
    .news-page {
      display: flex; flex-direction: column; gap: 18px;
      padding-top: var(--sc-page-lead);
    }

    /* ---------- 1 · Stage ----------
       Full-bleed art with a horizontal scrim: opaque at the left edge where the
       type sits, clear on the right where the artwork earns its keep. The art
       is cropped (object-fit: cover), never letterboxed — the height below is
       the frame, and the picture fills it whatever its own ratio is. */
    .stage {
      position: relative; overflow: hidden;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 40%, transparent);
      display: flex; align-items: flex-end;
      /* ~1/3 of the viewport; the headline always fits. */
      min-height: clamp(260px, 34vh, 400px);
    }
    .stage-art { position: absolute; inset: 0; display: flex; }
    .stage-art ::ng-deep img { width: 100%; height: 100%; object-fit: cover; }
    .stage-scrim {
      position: absolute; inset: 0; pointer-events: none;
      background:
        linear-gradient(90deg, var(--sc-bg-0) 2%, color-mix(in srgb, var(--sc-bg-0) 72%, transparent) 34%, transparent 64%),
        linear-gradient(0deg, var(--sc-bg-0) 1%, transparent 58%);
    }
    .stage-body { position: relative; padding: 26px 28px 24px; max-width: 56ch; }
    .overline {
      display: inline-flex; align-items: center; gap: 8px; margin: 0 0 10px;
      font-family: var(--sc-font-display); font-size: max(0.68rem, var(--sc-fs-floor));
      letter-spacing: 0.14em; text-transform: uppercase; color: var(--sc-accent);
    }
    .overline .ch-icon { display: inline-flex; width: 14px; height: 14px; }
    .overline .ch-icon svg { width: 100%; height: 100%; display: block; }
    .overline time, .overline .dot-sep { color: var(--sc-fg-2); letter-spacing: 0.04em; }
    .stage-body h2 {
      margin: 0 0 10px; font-size: clamp(1.5rem, 3.2vw, 2.1rem); line-height: 1.08;
      font-family: var(--sc-font-display); letter-spacing: 0.01em;
    }
    /* The headline anchor carries the whole stage's hit area — no visual change,
       but the browser knows the stage is a link (d2171662). A real element, not
       a pseudo-element, so the mobile gate can measure the true tap area. */
    .stage-link { color: inherit; text-decoration: none; }
    .stage-link-touch-target { position: absolute; inset: 0; z-index: 3; }
    /* Touch: a one-line headline is only ~28px tall — below the tap floor. Give
       the anchor a flex box of at least 48px (44 can measure 43). Desktop keeps
       the plain inline anchor. */
    @media (pointer: coarse) {
      .stage-link { display: flex; align-items: center; min-height: max(48px, var(--sc-tap-min)); }
    }
    .stage-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    .stage-deck {
      margin: 0 0 14px; color: var(--sc-fg-1); font-size: 0.9rem; line-height: 1.5;
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
    }
    /* The row itself is transparent to the pointer, so its gaps fall through to
       the stretched stage link; every control in it takes its own hits. */
    .stage-actions {
      display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 0;
      position: relative; z-index: 4; pointer-events: none;
    }
    .stage-actions > * { pointer-events: auto; }
    .cta {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 9px 18px; border-radius: 8px; min-height: var(--sc-tap-min);
      background: var(--sc-accent); color: var(--sc-bg-0); text-decoration: none;
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.1em; text-transform: uppercase;
    }
    .cta:hover { background: color-mix(in srgb, var(--sc-accent) 84%, white); }
    .cta:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    /* ---------- 2 · Verdict ----------
       Its own surface over the artwork, docked bottom-right. It is the entire
       presence of "where does the build stand" on this page. */
    .verdict {
      position: absolute; right: 20px; bottom: 20px; z-index: 5;
      width: min(320px, calc(100% - 40px));
      padding: 12px 14px; border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 93%, transparent);
      border: 1px solid var(--sc-border);
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
    }
    .verdict-label {
      margin: 0; font-family: var(--sc-font-display);
      font-size: max(0.62rem, var(--sc-fs-floor)); letter-spacing: 0.16em;
      text-transform: uppercase; color: var(--sc-fg-2);
    }
    .verdict-line { margin: 6px 0 4px; font-size: 0.94rem; line-height: 1.35; color: var(--sc-fg-0); }
    .verdict-line ::ng-deep b { font-family: var(--sc-font-display); color: var(--sc-accent); font-weight: 600; }
    .verdict-line ::ng-deep b.late { color: var(--sc-warning); }

    /* ---------- 2a · Verdict, fresh release ----------
       A main patch reaching LIVE (or a new line entering the PTU) is the biggest
       event this card ever reports, and for FRESH_RELEASE_DAYS it says so: the
       surface takes the ring's own colour — success for LIVE, warning for PTU,
       the same pairing the patch badges use across the app — the heading names
       the event, and the version is set a step larger. Nothing moves position,
       so the card falls back to the standard read on day four without the page
       reflowing around it. */
    .verdict.fresh {
      --sc-verdict-accent: var(--sc-success);
      border-color: var(--sc-verdict-accent);
      background:
        linear-gradient(180deg,
          color-mix(in srgb, var(--sc-verdict-accent) 17%, transparent),
          transparent 62%),
        color-mix(in srgb, var(--sc-bg-1) 90%, transparent);
      box-shadow:
        0 10px 28px rgba(0, 0, 0, 0.42),
        inset 0 0 0 1px color-mix(in srgb, var(--sc-verdict-accent) 28%, transparent),
        0 0 26px color-mix(in srgb, var(--sc-verdict-accent) 30%, transparent);
    }
    .verdict.fresh[data-fresh='ptu'] { --sc-verdict-accent: var(--sc-warning); }
    .verdict.fresh .verdict-label { color: var(--sc-verdict-accent); }
    .verdict.fresh .verdict-line { font-size: 1.06rem; margin-top: 8px; }
    .verdict.fresh .verdict-line ::ng-deep b { color: var(--sc-verdict-accent); }
    .verdict.fresh .verdict-link { color: var(--sc-verdict-accent); }
    .verdict.fresh .verdict-link:hover { color: color-mix(in srgb, var(--sc-verdict-accent) 80%, white); }

    /* Live dot in the heading. Decorative only — the label already says "Neuer
       Patch", so a screen reader loses nothing by not seeing it. */
    .verdict .pulse {
      display: inline-block; width: 7px; height: 7px; margin-right: 7px;
      border-radius: 50%; vertical-align: 1px;
      background: var(--sc-verdict-accent);
      animation: verdict-pulse 2.4s ease-out infinite;
    }
    @keyframes verdict-pulse {
      0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--sc-verdict-accent) 60%, transparent); }
      70%, 100% { box-shadow: 0 0 0 6px transparent; }
    }
    @media (prefers-reduced-motion: reduce) {
      .verdict .pulse { animation: none; }
    }
    .verdict-basis {
      margin: 0; font-size: max(0.66rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
      font-variant-numeric: tabular-nums;
    }
    .verdict-link {
      display: inline-block; margin-top: 10px; padding-top: 9px;
      border-top: 1px solid color-mix(in srgb, var(--sc-border) 70%, transparent);
      width: 100%; min-height: var(--sc-tap-min);
      font-family: var(--sc-font-display); font-size: max(0.7rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; color: var(--sc-accent); text-decoration: none;
    }
    .verdict-link:hover { color: color-mix(in srgb, var(--sc-accent) 80%, white); }
    .verdict-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    /* On a narrow viewport the verdict leaves the artwork and becomes a plain
       band under it — a 320px card over a 375px-wide hero would cover the
       headline it is supposed to accompany. */
    @media (max-width: 719.98px) {
      .stage { flex-direction: column; align-items: stretch; min-height: 0; }
      .stage-art { position: relative; aspect-ratio: 16 / 9; }
      .stage-scrim { display: none; }
      .stage-body { padding: 18px 18px 16px; max-width: none; }
      .stage-link-touch-target { inset: auto; position: static; }
      .verdict {
        position: static; width: auto; margin: 0 14px 14px; border-radius: 8px;
        -webkit-backdrop-filter: none; backdrop-filter: none; box-shadow: none;
      }
    }

    /* ---------- 3 · Stream ---------- */
    .stream {
      display: flex; flex-direction: column; gap: 12px;
      /* No opaque page box: the scene shows through between the cards. */
      padding: 0;
    }
    .stream-head { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 14px; }
    /* Source chips: separate toggle pills, no shared box. */
    .chips { display: flex; flex-wrap: wrap; gap: 8px; }
    .chip {
      display: inline-flex; align-items: center; gap: 7px;
      padding: 6px 12px; min-height: var(--sc-tap-min);
      background: transparent; border: 1px solid var(--sc-border); border-radius: 999px;
      color: var(--sc-fg-1); font-family: inherit; cursor: pointer;
      font-size: max(0.72rem, var(--sc-fs-floor)); line-height: 1; letter-spacing: 0.04em;
    }
    .chip .ic { display: inline-flex; width: 13px; height: 13px; flex: 0 0 auto; }
    .chip .ic svg { width: 100%; height: 100%; display: block; }
    .chip-num {
      font-variant-numeric: tabular-nums; padding: 2px 7px; border-radius: 999px;
      background: color-mix(in srgb, var(--sc-fg-2) 18%, transparent);
      font-size: max(0.68rem, var(--sc-fs-floor));
    }
    .chip:hover { color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-fg-2) 9%, transparent); }
    .chip.on { color: var(--sc-bg-0); background: var(--sc-accent); }
    .chip.saved.on { background: var(--sc-warning); }
    .chip.on .chip-num { background: color-mix(in srgb, var(--sc-bg-0) 24%, transparent); }
    .chip:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }

    .cards {
      display: grid; gap: var(--news-gap);
      grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--news-tile)), 1fr));
    }
    .card {
      position: relative;
      display: flex; flex-direction: column;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: var(--sc-bg-1); color: inherit; overflow: hidden; min-height: 200px;
      transition: transform 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
    }
    /* The title anchor is a real 48px target (the stretched ::before-span below makes the whole card one). */
    .card-link { display: block; min-height: var(--sc-tap-min, 48px); padding-block: 4px; box-sizing: border-box; color: inherit; text-decoration: none; }
    /* Touch: off-screen cards cost no layout/paint until they scroll near; the lift/glow (hover only) needs no extra paint room. */
    @media (hover: none) {
      .card { content-visibility: auto; contain-intrinsic-size: auto 300px; }
    }
    .card-link-touch-target { position: absolute; inset: 0; z-index: 5; }
    .card-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    .card:hover {
      border-color: var(--sc-accent);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4),
                  0 0 18px color-mix(in srgb, var(--sc-accent) 35%, transparent);
    }
    /* The lift only where a hover pointer exists — on touch it would stick after a tap. */
    @media (hover: hover) {
      .card:hover { transform: translateY(-3px) scale(1.005); }
    }
    /* Videos are stream tiles now, not a rail — they stay readable as videos
       (feedback 0a5268e7), distinct via the YouTube mark in the pill, the play
       disc and the VIDEO tag. The frame is the normal card frame: red is kept
       for errors and elevated access (CLAUDE.md, audit D10). */
    .thumb-wrap { position: relative; display: flex; }
    .thumb-wrap > sc-news-thumb { flex: 1 1 auto; min-width: 0; }
    .play {
      position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
      width: 44px; height: 44px; border-radius: 50%; z-index: 2;
      display: grid; place-items: center; pointer-events: none;
      background: color-mix(in srgb, var(--sc-bg-0) 58%, transparent);
      border: 1px solid color-mix(in srgb, var(--sc-fg-0) 45%, transparent);
      color: var(--sc-fg-0);
    }
    .play svg { width: 20px; height: 20px; }
    .play-link { pointer-events: auto; z-index: 6; }

    .card .body { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; flex: 1; }
    .card .body h3 {
      font-size: 0.98rem; line-height: 1.3; margin: 0;
      font-family: var(--sc-font-body); letter-spacing: 0; font-weight: 600;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .card .body .foot {
      display: flex; justify-content: space-between; align-items: center; gap: 8px;
      margin-top: auto; padding-top: 6px;
      font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
      border-top: 1px dashed color-mix(in srgb, var(--sc-border) 70%, transparent);
    }
    /* Three controls share this row on a 300px tile. The timestamp keeps its
       line and the source host gives way first — it is the one label the
       channel pill above already implies. */
    .card .body .foot .when { white-space: nowrap; flex: 0 0 auto; }
    .vid-tag {
      margin-right: 6px; padding: 1px 6px; border-radius: 4px;
      font-family: var(--sc-font-display); font-size: max(0.6rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; color: var(--sc-fg-1);
      border: 1px solid var(--sc-border);
    }
    /* Same shape as the video badge, in the normal accent — it marks a place,
       not a problem, and nothing here is admin-only. */
    .card-reward { margin-right: 6px; }
    .overline-reward { margin-left: 4px; }
    .stage-tag {
      margin-right: 6px; padding: 1px 6px; border-radius: 4px;
      font-family: var(--sc-font-display); font-size: max(0.6rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; color: var(--sc-accent);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 45%, transparent);
    }
    .actions {
      display: inline-flex; align-items: center; gap: 2px;
      flex: 0 1 auto; min-width: 0; position: relative; z-index: 6;
    }
    /* One control shape for "Merken" and "Teilen" wherever they appear — stage,
       stream tile and detail view use the same glyph and the same label; only
       the tile hides the label, where the foot row has no room for it. */
    .act {
      background: transparent; border: 1px solid transparent; border-radius: 8px;
      cursor: pointer; color: var(--sc-fg-2); font-family: inherit;
      font-size: max(0.72rem, var(--sc-fs-floor)); line-height: 1; letter-spacing: 0.04em;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 7px 10px;
      min-width: var(--sc-tap-min); min-height: var(--sc-tap-min);
    }
    .act .ic { display: inline-flex; width: 15px; height: 15px; flex: 0 0 auto; }
    .act .ic svg { width: 100%; height: 100%; display: block; }
    .act:hover { color: var(--sc-accent); border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    .act.on { color: var(--sc-warning); }
    .act.on:hover { color: var(--sc-warning); border-color: color-mix(in srgb, var(--sc-warning) 55%, transparent); }
    .act.icon-only { padding: 6px; flex: 0 0 auto; }
    .act.icon-only .lbl {
      position: absolute; width: 1px; height: 1px; overflow: hidden;
      clip-path: inset(50%); white-space: nowrap;
    }
    .act.ext {
      font-size: max(0.68rem, var(--sc-fs-floor)); text-decoration: none;
      color: var(--sc-accent); padding: 7px 6px;
      min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      display: inline-block; line-height: 1.6;
    }
    .act:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    /* On artwork the two controls need a surface of their own to stay readable. */
    .stage-actions .act {
      color: var(--sc-fg-1);
      background: color-mix(in srgb, var(--sc-bg-0) 77%, transparent);
      border-color: color-mix(in srgb, var(--sc-border) 85%, transparent);
    }
    .stage-actions .act.on { color: var(--sc-warning); }

    .more {
      align-self: center; margin-top: 4px;
      padding: 9px 20px; border-radius: 999px; min-height: var(--sc-tap-min);
      background: transparent; border: 1px solid var(--sc-border); color: var(--sc-fg-1);
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; cursor: pointer;
    }
    .more:hover { border-color: var(--sc-accent); color: var(--sc-accent); }
    .more:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    /* ---------- Freshness ---------- */
    .freshness {
      display: inline-flex; align-items: center; gap: 7px; margin-left: auto;
      font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
      font-variant-numeric: tabular-nums;
    }
    .freshness .pulse {
      width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto;
      background: color-mix(in srgb, var(--sc-success) 70%, transparent);
    }
    .freshness.stale { color: var(--sc-warning); }
    .freshness.stale .pulse { background: var(--sc-warning); }
    .freshness.refreshing { color: var(--sc-accent); }
    .freshness.refreshing .pulse {
      background: var(--sc-accent);
      animation: fresh-pulse 1.1s ease-out infinite;
    }
    @keyframes fresh-pulse {
      0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--sc-accent) 55%, transparent); }
      70% { box-shadow: 0 0 0 6px transparent; }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    @media (prefers-reduced-motion: reduce) {
      .freshness .pulse { animation: none; }
    }

    /* ---------- Skeletons ---------- */
    .stage.skel { display: block; min-height: clamp(260px, 34vh, 400px); }
    .stage.skel .skel-art { position: absolute; inset: 0; display: block; }
    .stage.skel .stage-body { position: relative; padding-top: 180px; }
    .card.skel { cursor: default; }
    .card.skel:hover { transform: none; box-shadow: none; border-color: var(--sc-border); }
    .skel-thumb { width: 100%; aspect-ratio: 16 / 9; display: block; }
    .skel-body { display: flex; flex-direction: column; gap: 9px; padding: 14px; flex: 1; }
    .skel-line { display: block; height: 11px; width: 100%; }
    .skel-line.lg { height: 20px; width: 78%; }
    .skel-line.sm { width: 42%; }


    .empty { text-align: center; color: var(--sc-fg-2); padding: 36px; margin: 0; background: transparent; border-style: dashed; }
    .err { color: var(--sc-danger); padding: 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .err .retry { margin-left: auto; padding: 6px 14px; border-radius: 8px; background: transparent; border: 1px solid var(--sc-danger); color: var(--sc-danger); cursor: pointer; font-family: inherit; }
    .err .retry:hover:not(:disabled) { background: color-mix(in srgb, var(--sc-danger) 12%, transparent); }
    .err .retry:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .err .retry:disabled { opacity: 0.5; cursor: default; }

    /* ---------- Detail popup ----------
       Frame, head, ✕, footer and width come from <sc-popup kind="large">; only
       the content area is styled here. */
    .nd-media { width: 100%; }
    .play-link { pointer-events: auto; z-index: 6; }

    .card .body { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; flex: 1; }
    .card .body h3 {
      font-size: 0.98rem; line-height: 1.3; margin: 0;
      font-family: var(--sc-font-body); letter-spacing: 0; font-weight: 600;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .card .body .foot {
      display: flex; justify-content: space-between; align-items: center; gap: 8px;
      margin-top: auto; padding-top: 6px;
      font-size: max(0.7rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
      border-top: 1px dashed color-mix(in srgb, var(--sc-border) 70%, transparent);
    }
    /* Three controls share this row on a 300px tile. The timestamp keeps its
       line and the source host gives way first — it is the one label the
       channel pill above already implies. */
    .card .body .foot .when { white-space: nowrap; flex: 0 0 auto; }
    .vid-tag {
      margin-right: 6px; padding: 1px 6px; border-radius: 4px;
      font-family: var(--sc-font-display); font-size: max(0.6rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; color: var(--sc-fg-1);
      border: 1px solid var(--sc-border);
    }
    /* Same shape as the video badge, in the normal accent — it marks a place,
       not a problem, and nothing here is admin-only. */
    .stage-tag {
      margin-right: 6px; padding: 1px 6px; border-radius: 4px;
      font-family: var(--sc-font-display); font-size: max(0.6rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; color: var(--sc-accent);
      border: 1px solid color-mix(in srgb, var(--sc-accent) 45%, transparent);
    }
    .actions {
      display: inline-flex; align-items: center; gap: 2px;
      flex: 0 1 auto; min-width: 0; position: relative; z-index: 6;
    }
    /* One control shape for "Merken" and "Teilen" wherever they appear — stage,
       stream tile and detail view use the same glyph and the same label; only
       the tile hides the label, where the foot row has no room for it. */
    .act {
      background: transparent; border: 1px solid transparent; border-radius: 8px;
      cursor: pointer; color: var(--sc-fg-2); font-family: inherit;
      font-size: max(0.72rem, var(--sc-fs-floor)); line-height: 1; letter-spacing: 0.04em;
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      padding: 7px 10px;
      min-width: var(--sc-tap-min); min-height: var(--sc-tap-min);
    }
    .act .ic { display: inline-flex; width: 15px; height: 15px; flex: 0 0 auto; }
    .act .ic svg { width: 100%; height: 100%; display: block; }
    .act:hover { color: var(--sc-accent); border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); }
    .act.on { color: var(--sc-warning); }
    .act.on:hover { color: var(--sc-warning); border-color: color-mix(in srgb, var(--sc-warning) 55%, transparent); }
    .act.icon-only { padding: 6px; flex: 0 0 auto; }
    .act.icon-only .lbl {
      position: absolute; width: 1px; height: 1px; overflow: hidden;
      clip-path: inset(50%); white-space: nowrap;
    }
    .act.ext {
      font-size: max(0.68rem, var(--sc-fs-floor)); text-decoration: none;
      color: var(--sc-accent); padding: 7px 6px;
      min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      display: inline-block; line-height: 1.6;
    }
    .act:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
    /* On artwork the two controls need a surface of their own to stay readable. */
    .stage-actions .act {
      color: var(--sc-fg-1);
      background: color-mix(in srgb, var(--sc-bg-0) 77%, transparent);
      border-color: color-mix(in srgb, var(--sc-border) 85%, transparent);
    }
    .stage-actions .act.on { color: var(--sc-warning); }

    .more {
      align-self: center; margin-top: 4px;
      padding: 9px 20px; border-radius: 999px; min-height: var(--sc-tap-min);
      background: transparent; border: 1px solid var(--sc-border); color: var(--sc-fg-1);
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.08em; cursor: pointer;
    }
    .more:hover { border-color: var(--sc-accent); color: var(--sc-accent); }
    .more:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    /* ---------- Freshness ---------- */
    .freshness {
      display: inline-flex; align-items: center; gap: 7px; margin-left: auto;
      font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
      font-variant-numeric: tabular-nums;
    }
    .freshness .pulse {
      width: 6px; height: 6px; border-radius: 50%; flex: 0 0 auto;
      background: color-mix(in srgb, var(--sc-success) 70%, transparent);
    }
    .freshness.stale { color: var(--sc-warning); }
    .freshness.stale .pulse { background: var(--sc-warning); }
    .freshness.refreshing { color: var(--sc-accent); }
    .freshness.refreshing .pulse {
      background: var(--sc-accent);
      animation: fresh-pulse 1.1s ease-out infinite;
    }
    @keyframes fresh-pulse {
      0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--sc-accent) 55%, transparent); }
      70% { box-shadow: 0 0 0 6px transparent; }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    @media (prefers-reduced-motion: reduce) {
      .freshness .pulse { animation: none; }
    }

    /* ---------- Skeletons ---------- */
    .stage.skel { display: block; min-height: clamp(260px, 34vh, 400px); }
    .stage.skel .skel-art { position: absolute; inset: 0; display: block; }
    .stage.skel .stage-body { position: relative; padding-top: 180px; }
    .card.skel { cursor: default; }
    .card.skel:hover { transform: none; box-shadow: none; border-color: var(--sc-border); }
    .skel-thumb { width: 100%; aspect-ratio: 16 / 9; display: block; }
    .skel-body { display: flex; flex-direction: column; gap: 9px; padding: 14px; flex: 1; }
    .skel-line { display: block; height: 11px; width: 100%; }
    .skel-line.lg { height: 20px; width: 78%; }
    .skel-line.sm { width: 42%; }


    .empty { text-align: center; color: var(--sc-fg-2); padding: 36px; margin: 0; background: transparent; border-style: dashed; }
    .err { color: var(--sc-danger); padding: 16px; display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .err .retry { margin-left: auto; padding: 6px 14px; border-radius: 8px; background: transparent; border: 1px solid var(--sc-danger); color: var(--sc-danger); cursor: pointer; font-family: inherit; }
    .err .retry:hover:not(:disabled) { background: color-mix(in srgb, var(--sc-danger) 12%, transparent); }
    .err .retry:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .err .retry:disabled { opacity: 0.5; cursor: default; }

    /* ---------- Detail overlay ----------
       Sized to the viewport, not to the picture: the panel can never be taller
       than the screen, and inside it the ART is the elastic part — it gives up
       height to the text, never the other way round. So the headline, the
       summary and all three actions are on screen at every window size without
       a scrollbar. (These rules were lost in the 2026-08-20 rewrite, which left
       the overlay entirely unstyled — a full-bleed image with its actions cut
       off below the fold.) */
    .nd-overlay {
      position: fixed; inset: 0; z-index: 120;
      background: rgba(0, 0, 0, 0.72);
      -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
      display: flex; justify-content: center; align-items: center;
      padding: clamp(12px, 3vh, 30px) calc(clamp(12px, 3vw, 28px) + var(--sc-span-r, 0px)) clamp(12px, 3vh, 30px) calc(clamp(12px, 3vw, 28px) + var(--sc-span-l, 0px));
    }
    .nd-panel {
      position: relative; width: 100%; max-width: 900px;
      /* A definite height, not just a cap: with max-height alone the panel is
         content-sized, so the art never grows past its basis and the view reads
         as a small card floating in a big dark screen. */
      height: min(100%, 720px);
      display: flex; flex-direction: column; overflow: hidden; padding: 0;
      animation: nd-in 0.18s ease;
    }
    @keyframes nd-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .nd-panel { animation: none; } }

    /* Same idiom as the patch board's back link, so "leave this view" looks the
       same wherever it appears. A button, because it closes rather than navigates. */
    .nd-head {
      flex: 0 0 auto; padding: 8px var(--sc-pad-1);
      border-bottom: 1px solid color-mix(in srgb, var(--sc-border) 70%, transparent);
    }
    .nd-back {
      display: inline-flex; align-items: center; min-height: var(--sc-tap-min);
      background: transparent; border: 0; padding: 0; cursor: pointer;
      color: var(--sc-fg-2); font-family: inherit;
      font-size: max(0.76rem, var(--sc-fs-floor));
    }
    .nd-back:hover { color: var(--sc-accent); }
    .nd-back:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }

    /* The art takes everything the text leaves over — it is the only elastic
       row, so the body can never be squeezed into a scrollbar. */
    .nd-media { flex: 1 1 auto; min-height: 96px; width: 100%; }
    /* Beats the featured 21/9 aspect ratio on specificity — here the frame is set by
       what the text leaves over, and the picture crops into it. */
    .nd-media sc-news-thumb { aspect-ratio: auto; height: 100%; }
    .play-link { pointer-events: auto; text-decoration: none; width: 64px; height: 64px; }
    .play-link svg { width: 26px; height: 26px; }
    .play-link:hover, .play-link:focus-visible {
      transform: translate(-50%, -50%) scale(1.1);
      background: var(--sc-accent); color: var(--sc-bg-0); outline: none;
    }
    .play-link:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }

    .nd-body { display: flex; flex-direction: column; gap: var(--sc-gap-2); padding-top: var(--sc-pad-2); }
    .nd-chan {
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px; color: var(--sc-fg-2);
      font-size: max(0.74rem, var(--sc-fs-floor));
      text-transform: uppercase; letter-spacing: 0.06em;
    }
    .nd-chan .ch-icon { display: inline-flex; width: 15px; height: 15px; }
    .nd-chan .ch-icon svg { width: 100%; height: 100%; display: block; }
    /* YouTube brand terms: the icon never renders below 20px, unaltered and
       unanimated, with clear space from the 8px row gap (channel-icons.ts). */
    .overline .ch-icon.brand-mark,
    .nd-chan .ch-icon.brand-mark { width: 20px; height: 20px; flex: 0 0 auto; }
    .nd-chan .dot-sep { opacity: 0.6; }
    /* Clamped so a long Comm-Link teaser cannot push the actions off screen —
       the full text is one click away behind the source link. */
    .nd-summary {
      margin: 0; color: var(--sc-fg-1); font-size: 0.92rem; line-height: 1.55;
      white-space: pre-line;
      display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden;
    }
    .ic { display: inline-flex; width: 15px; height: 15px; flex: 0 0 auto; }
    .ic svg { width: 100%; height: 100%; display: block; }
    [scAction].on { color: var(--sc-warning); }
  `],
})
export class NewsListComponent implements OnInit, OnDestroy {
  readonly svc = inject(NewsService);
  /** The skeleton stands in for the feed. */
  private readonly skeleton = computed(() => this.svc.loading() && !this.svc.feed());
  /** The feed replaced a skeleton that was on screen: its blocks appear at once instead of rising in again. */
  readonly landed = linkedSignal<boolean, boolean>({
    source: this.skeleton,
    computation: (skel, prev) => !skel && (prev?.source === true || prev?.value === true),
  });
  private readonly events = inject(VerseEventsService);
  private readonly analytics = inject(AnalyticsService);

  /** The feed error card's retry — the service's own refresh. */
  retry(): void {
    void this.svc.refresh();
  }
  private readonly t = inject(TranslateService);
  private readonly overlay = inject(Overlay);
  private readonly vcr = inject(ViewContainerRef);
  private readonly route = inject(ActivatedRoute);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly sameRoute = inject(SameRouteRefreshService);
  private readonly sanitizer = inject(DomSanitizer);

  private readonly detailTpl = viewChild.required<TemplateRef<unknown>>('detailTpl');
  private overlayRef: OverlayRef | null = null;

  readonly selected = signal<VerseNewsItem | null>(null);
  private readonly shell = inject(BetaService).isEnabled('shell');
  private readonly router = inject(Router);
  private readonly overlayOrigin = inject(OverlayOriginService);
  /** How many stream tiles are on screen; grows in `STREAM_PAGE` steps. */
  private readonly shown = signal(STREAM_PAGE);

  /** Ticks once a minute so the relative timestamps stay honest. */
  protected readonly clock = signal(Date.now());
  private clockTimer: ReturnType<typeof setInterval> | null = null;

  /** Which item's share button currently reports a clipboard result, and with which key. */
  readonly shareHint = signal<{ id: string; key: string } | null>(null);
  private shareHintTimer: ReturnType<typeof setTimeout> | null = null;

  /** Chips of the feed, in display order. `saved` rides on the service's favourites flag. */
  readonly filters: readonly FeedFilter[] = ['all', 'comm-link', 'youtube', 'spectrum', 'patch', 'events', 'ingame', 'rewards', 'saved'];
  private readonly channel = signal<Exclude<FeedFilter, 'saved'>>('all');
  readonly activeFilter = computed<FeedFilter>(() => (this.svc.favoritesOnly() ? 'saved' : this.channel()));

  /**
   * Search term for the feed: what the user types into the subheader search
   * (`ShellChromeService.registerPageSearch`), else `?q=` from a link.
   */
  private readonly queryParams = toSignal(inject(ActivatedRoute).queryParamMap);
  private readonly barTerm = signal('');
  readonly term = computed(() => (this.barTerm() || (this.queryParams()?.get('q') ?? '')).trim().toLowerCase());
  /** `?filter=` — a computed, so the deep-link effect re-runs only when that value changes. */
  private readonly filterParam = computed(() => this.queryParams()?.get('filter') ?? null);

  /** Everything the feed can show, newest first (patch notes included - they have a chip). */
  private readonly pool = computed(() =>
    (this.svc.feed()?.news ?? [])
      .filter((n) => FEED_CHANNELS.includes(n.channel))
      .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)),
  );

  /** The hero: the newest editorial item - never touched by chips or search. */
  readonly hero = computed<VerseNewsItem | null>(
    () => this.pool().find((n) => STREAM_CHANNELS.includes(n.channel)) ?? null,
  );
  private readonly heroId = computed(() => this.hero()?.id ?? null);

  private matches(n: VerseNewsItem, filter: FeedFilter): boolean {
    switch (filter) {
      case 'all': return n.channel !== 'patch' && n.id !== this.heroId();
      case 'saved': return this.svc.isFavorite(n.id);
      case 'patch': return n.channel === 'patch';
      case 'events': return n.id !== this.heroId() && isEventNews(n, this.events.stems());
      // Like 'saved': the hero stays in, or the one post on the stage would leave its category empty.
      case 'ingame': return newsTags(n).includes('ingame');
      case 'rewards': return itemReward(n) !== null;
      default: return n.channel === filter && n.id !== this.heroId();
    }
  }

  private readonly counts = computed(() => {
    const out = {} as Record<FeedFilter, number>;
    for (const f of this.filters) out[f] = this.pool().filter((n) => this.matches(n, f)).length;
    return out;
  });
  filterCount(f: FeedFilter): number {
    return this.counts()[f];
  }
  filterLabel(f: FeedFilter): string {
    if (f === 'all') return 'news.channels.all';
    if (f === 'saved') return 'news.favorite.saved';
    return `news.channels.${f}`;
  }
  /** A chip pressed by the reader (not a deep link): tracked, then applied. */
  pickFilter(f: FeedFilter): void {
    if (f !== this.activeFilter()) this.analytics.track('news:filter_select', { filter: f });
    this.selectFilter(f);
  }
  selectFilter(f: FeedFilter): void {
    if (f === 'saved') { this.svc.setFavoritesOnly(true); return; }
    this.svc.setFavoritesOnly(false);
    this.channel.set(f);
  }

  readonly stream = computed<VerseNewsItem[]>(() => {
    const f = this.activeFilter();
    const q = this.term();
    const hits = this.pool().filter(
      (n) => this.matches(n, f) && (!q || `${n.title} ${n.summary ?? ''}`.toLowerCase().includes(q)),
    );
    if (f !== 'rewards' && f !== 'ingame') return hits;
    // What can be collected right now leads, the one ending first on top; the rest stays newest first.
    const end = new Map(hits.map((n) => [n.id, runningRewardEnd(n, this.clock())]));
    return hits.sort((a, b) => (end.get(a.id) ?? '9999').localeCompare(end.get(b.id) ?? '9999'));
  });
  readonly emptyKey = computed(() =>
    this.term() ? 'news.stream.noMatch'
      : this.activeFilter() === 'saved' ? 'news.emptyFavorites' : 'news.empty',
  );
  readonly streamTotal = computed(() => this.stream().length);
  readonly visibleStream = computed(() => this.stream().slice(0, this.shown()));
  readonly hasMore = computed(() => this.streamTotal() > this.shown());
  readonly remaining = computed(() => Math.max(0, this.streamTotal() - this.shown()));

  private readonly verdict = this.svc.verdict;
  readonly verdictReady = computed(() => !!this.verdict().liveLine);

  /**
   * Which release, if any, currently owns the card — `'live'` for the first
   * days after a main patch reaches players, `'ptu'` for the first days after a
   * new line enters the test ring, `null` for the standard read.
   */
  readonly verdictFresh = computed(() => this.verdict().fresh);

  /** Card heading: the event while it is fresh, "Aktuell im Verse" the rest of the time. */
  readonly verdictLabelKey = computed(() => {
    switch (this.verdictFresh()) {
      case 'live': return 'news.verdict.freshLiveLabel';
      case 'ptu': return 'news.verdict.freshPtuLabel';
      default: return 'news.verdict.label';
    }
  });

  /** The board reads as history in the standard state and as "the notes" while fresh. */
  readonly verdictLinkKey = computed(() =>
    this.verdictFresh() ? 'news.verdict.toNotes' : 'news.verdict.toBoard',
  );

  /**
   * The verdict sentence. Built through `translate.instant` with the numbers
   * already resolved, so German and English can order "live" and "overdue"
   * however each language wants — the component never concatenates fragments.
   *
   * While a release is fresh the sentence IS the event ("Alpha 4.10 ist jetzt
   * live") and carries no countdown: three days after a patch landed, "the next
   * one is due in 48 days" is neither the news nor what anyone opened the page
   * for — and it is the same number the estimate's own basis line would print.
   *
   * The countdown switches to weeks past a fortnight, through the very helper
   * the board's monitor panel uses. It used to print days no matter how far
   * away the date was, so the two surfaces read as "in 20 Tagen" and "in ~6
   * Wochen" — two claims, one date (feedback ae9f8cba).
   */
  readonly verdictLine = computed(() => {
    const v = this.verdict();
    this.clock();
    const live = `<b>${this.t.instant('news.patch.line', { version: v.liveLine })}</b>`;
    if (v.fresh === 'live') return this.t.instant('news.verdict.freshLive', { line: live });
    if (v.fresh === 'ptu') {
      const test = `<b>${this.t.instant('news.patch.line', { version: v.testLine })}</b>`;
      return this.t.instant('news.verdict.freshPtu', { line: test });
    }
    const days = v.daysUntilLive;
    if (days === null) return this.t.instant('news.verdict.liveOnly', { line: live });
    const d = nextPatchDistance(days);
    if (d.unit === 'today') return this.t.instant('news.verdict.today', { line: live });
    const key = d.overdue
      ? d.unit === 'weeks' ? 'news.verdict.overdueWeeks' : 'news.verdict.overdue'
      : d.unit === 'weeks' ? 'news.verdict.dueWeeks' : 'news.verdict.due';
    const n = d.overdue ? `<b class="late">${d.n}</b>` : `<b>${d.n}</b>`;
    return this.t.instant(key, { line: live, days: n, weeks: n });
  });

  /**
   * The second line under the sentence.
   *
   * Standard state: what the estimate rests on. It used to print "Median 49 T"
   * — but the estimate IS the last release plus that median, so in the days
   * right after a patch the two lines stated the same number twice ("in 48
   * Tagen" over "Median 49 T"). The basis now names its nature, not its
   * arithmetic; the median itself is on the patch board, where the numbers are
   * the subject rather than a footnote. The sample count still gates the line —
   * no samples, no basis.
   *
   * Which nature it names follows `nextBasis`, not "is there a test line":
   * while a build is in a test ring the date comes from that build plus the
   * usual test run, and calling that "die bisherige Patch-Kadenz" would put a
   * wrong caption under a right number (feedback ae9f8cba).
   *
   * Fresh state: how long the release has been up, plus the other ring, so the
   * card stays a complete build status while it celebrates.
   */
  readonly verdictBasis = computed(() => {
    const v = this.verdict();
    this.clock();
    if (v.fresh === 'live') {
      const since = this.sinceLabel(v.daysSinceLive);
      if (!v.testLine) return since;
      return this.t.instant('news.verdict.freshLiveSub', {
        since,
        test: this.t.instant('news.patch.line', { version: v.testLine }),
      });
    }
    if (v.fresh === 'ptu') {
      const since = this.sinceLabel(v.daysSinceTest);
      if (!v.liveLine) return since;
      return this.t.instant('news.verdict.freshPtuSub', {
        since,
        live: this.t.instant('news.patch.line', { version: v.liveLine }),
      });
    }
    if (v.medianDays === null || v.samples === null) return '';
    // Name the measurement that actually produced the date. Saying "Schätzung
    // aus der Patch-Kadenz" under a lead-time projection is simply false, and
    // it was one half of why two surfaces looked like one of them was stale
    // (feedback ae9f8cba).
    if (v.nextBasis === 'leadTime' && v.testLine) {
      return this.t.instant('news.verdict.basisTesting', {
        test: this.t.instant('news.patch.line', { version: v.testLine }),
      });
    }
    return this.t.instant('news.verdict.basis');
  });

  /** "Seit heute" / "Seit gestern" / "Seit 3 Tagen" — no plural rule needed. */
  private sinceLabel(days: number | null): string {
    if (days === null || days <= 0) return this.t.instant('news.verdict.sinceToday');
    if (days === 1) return this.t.instant('news.verdict.sinceYesterday');
    return this.t.instant('news.verdict.sinceDays', { days });
  }

  readonly updatedRel = computed(() => {
    const f = this.svc.feed();
    if (!f?.fetchedAt) return '';
    return relativeTime(f.fetchedAt, this.clock(), (k, v) => this.t.instant(k, v));
  });

  /** Older than three poll intervals — the feed is not keeping itself current. */
  readonly updatedStale = computed(() => {
    const f = this.svc.feed();
    if (!f?.fetchedAt) return false;
    return this.clock() - Date.parse(f.fetchedAt) > 15 * 60 * 1000;
  });

  constructor() {
    // The bar shows an active source chip as a removable token in its search field.
    const chrome = inject(ShellChromeService);
    inject(DestroyRef).onDestroy(chrome.registerPageSearch(this, (term) => this.barTerm.set(term)));
    inject(DestroyRef).onDestroy(
      chrome.registerFilters(this, () => {
        const f = this.activeFilter();
        return {
          count: this.stream().length,
          kindTotal: null,
          tokens: f === 'all' ? [] : [{
            id: 'news-source', labelKey: 'news.stream.sourceFacet', value: this.t.instant(this.filterLabel(f)),
            remove: () => this.selectFilter('all'),
          }],
          reset: () => this.selectFilter('all'),
        };
      }),
    );
    // A nav re-click on the active tab reloads the feed without a skeleton
    // flash; the freshness line carries the echo instead (feedback 7532e639).
    this.sameRoute.onRefresh('/verse')
      .pipe(takeUntilDestroyed())
      .subscribe(() => void this.svc.refresh(true));

    // Deep link: /news?item=<id> opens that item's detail overlay once the feed
    // has arrived.
    effect(() => {
      const feed = this.svc.feed();
      if (!feed) return;
      const wanted = untracked(() => this.route.snapshot.queryParamMap.get('item'));
      if (!wanted || untracked(() => this.selected())) return;
      const hit = feed.news.find((n) => n.id === wanted);
      if (hit) this.openDetail(hit);
    });

    // Deep link into a category: /verse/news?filter=events (the event teasers'
    // heads link here). Read on every change, so a head clicked on this very
    // page switches the chip too.
    effect(() => {
      const wanted = this.filterParam();
      if (wanted && (this.filters as readonly string[]).includes(wanted)) {
        untracked(() => this.selectFilter(wanted as FeedFilter));
      }
    });

    // A fresh serving whenever the filter flips, so "Gemerkt" never opens
    // pre-scrolled into a list the user has not seen.
    effect(() => {
      this.activeFilter();
      this.term();
      untracked(() => this.shown.set(STREAM_PAGE));
    });
  }

  ngOnInit(): void {
    void this.svc.refresh();
    this.svc.startPolling();
    this.clockTimer = setInterval(() => this.clock.set(Date.now()), 60_000);
  }

  ngOnDestroy(): void {
    this.svc.stopPolling();
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.shareHintTimer) clearTimeout(this.shareHintTimer);
    this.closeDetail();
  }

  showMore(): void {
    this.shown.update((n) => n + STREAM_PAGE);
  }

  /**
   * True for the tile that mirrors the item currently on the stage. It can only
   * reach the list through the saved half, where excluding it would drop a
   * saved article out of the user's own list (eda0e19b).
   */
  onStage(item: VerseNewsItem): boolean {
    return this.heroId() === item.id;
  }

  isFav(item: VerseNewsItem): boolean {
    return this.svc.isFavorite(item.id);
  }

  /**
   * The one wording for the saved state, used as the button label on the stage
   * (tooltip and accessible name) on the stage, the stream tile and the detail view.
   */
  favLabel(item: VerseNewsItem): string {
    return this.isFav(item) ? 'news.favorite.saved' : 'news.favorite.save';
  }

  toggleFavorite(ev: Event, item: VerseNewsItem): void {
    ev.preventDefault();
    ev.stopPropagation();
    this.svc.toggleFavorite(item.id);
  }

  async share(ev: Event, item: VerseNewsItem): Promise<void> {
    ev.preventDefault();
    ev.stopPropagation();
    const url = item.url;
    if (navigator.share) {
      try {
        await navigator.share({ title: item.title, url });
      } catch {
        /* user dismissed the sheet — nothing to report */
      }
      return;
    }
    // No share sheet (desktop browsers): copy the link and say so on the
    // button, otherwise the click looks like it did nothing (AUD-190).
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
      await navigator.clipboard.writeText(url);
      this.flashShareHint(item.id, 'news.share.copied');
    } catch {
      this.flashShareHint(item.id, 'news.share.failed');
    }
  }

  /** The share button's label: the clipboard result while it is showing, else "Share". */
  shareLabel(item: VerseNewsItem): string {
    const hint = this.shareHint();
    return hint?.id === item.id ? hint.key : 'news.share.label';
  }

  private flashShareHint(id: string, key: string): void {
    this.shareHint.set({ id, key });
    if (this.shareHintTimer) clearTimeout(this.shareHintTimer);
    this.shareHintTimer = setTimeout(() => {
      this.shareHint.set(null);
      this.shareHintTimer = null;
    }, SHARE_HINT_MS);
  }

  /** The post's tags (in-game, reward, pledge-store offer) — the same on every news surface. */
  readonly tagsOf = newsTags;

  isVideo(item: VerseNewsItem): boolean {
    return item.channel === 'youtube';
  }

  /** The collected posts for the strip: newest first, thumbnail left, the channel and the age under the clamped title. */
  readonly collectedItems = computed<readonly SammlungStripItem[]>(() => {
    const ids = this.svc.favoriteIds();
    return (this.svc.feed()?.news ?? [])
      .filter((n) => ids.has(n.id))
      .sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1))
      .map((n) => ({
        id: n.id,
        title: n.title,
        sub: `${this.t.instant('news.channels.' + n.channel)} · ${this.relTime(n.publishedAt)}`,
        thumb: this.imagesOf(n)[0] ?? null,
        link: ['/verse/news', n.id],
      }));
  });

  imagesOf(item: VerseNewsItem): string[] {
    if (item.images?.length) return item.images;
    return item.thumbnail ? [item.thumbnail] : [];
  }

  relTime(iso: string): string {
    return relativeTime(iso, this.clock(), (k, v) => this.t.instant(k, v));
  }

  hostOf(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return url;
    }
  }

  /**
   * Plain left click stays in the app and opens the overlay; every modified
   * click (middle, Ctrl/⌘, Shift) falls through to the browser so the anchor
   * behaves like an anchor (CLAUDE.md navigation rule, d2171662).
   */
  onItemClick(ev: MouseEvent, item: VerseNewsItem): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.openDetail(item);
  }

  onItemSpace(ev: Event, item: VerseNewsItem): void {
    ev.preventDefault();
    this.openDetail(item);
  }

  /** Shell beta: the card is a real anchor to the item's own route; else the external article. */
  itemHref(item: VerseNewsItem): string {
    return this.shell() ? `/verse/news/${encodeURIComponent(item.id)}` : item.url;
  }

  openDetail(item: VerseNewsItem): void {
    if (this.shell()) {
      this.overlayOrigin.fromList();
      void this.router.navigate(['/verse/news', item.id]);
      return;
    }
    this.selected.set(item);
    if (this.overlayRef) return;
    this.overlayRef = this.overlay.create({
      hasBackdrop: false,
      scrollStrategy: this.overlay.scrollStrategies.block(),
      positionStrategy: this.overlay.position().global(),
    });
    this.overlayRef.attach(new TemplatePortal(this.detailTpl(), this.vcr));
  }

  closeDetail(): void {
    this.selected.set(null);
    this.overlayRef?.dispose();
    this.overlayRef = null;
  }

  private safeSvg(svg: string): SafeHtml {
    let safe = SAFE_SVG.get(svg);
    if (!safe) {
      safe = this.sanitizer.bypassSecurityTrustHtml(svg);
      SAFE_SVG.set(svg, safe);
    }
    return safe;
  }

  /**
   * The saved glyph: the bookmark (`PATH_ICONS.saved`), filled when saved, outlined when
   * not. News says no word for it ("Merken" is the wishes' business, not the news'), so
   * the glyph and its tooltip carry the whole control.
   */
  favIcon(on: boolean): SafeHtml {
    const d = PATH_ICONS.saved[0];
    return this.safeSvg(
      `<svg viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" fill-opacity="${on ? '0.28' : '0'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`,
    );
  }

  /** The share glyph. Replaces the lone ⤴ character the stage used to carry. */
  shareIcon(): SafeHtml {
    return this.safeSvg('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.8 15.7 6.6M8.3 13.2l7.4 4.2"/></svg>');
  }

  /** The channel glyph, ready for an [innerHTML] binding on this page. */
  safeIcon(channel: VerseNewsItem['channel']): SafeHtml {
    return this.safeSvg(this.iconFor(channel));
  }

  /** Inline channel glyphs — defined once in channel-icons.ts (brand marks in their own colours). */
  iconFor(channel: VerseNewsItem['channel']): string {
    return channelIconSvg(channel);
  }
}
