import { ScActionDirective } from '../shared/action/sc-action.directive';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  input,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { BetaService } from '../core/beta.service';
import { OverlayOriginService } from '../shared/overlay-frame/overlay-origin.service';
import { TranslatePipe } from '@ngx-translate/core';
import { LightboxComponent, LightboxImage } from '../shared/lightbox/lightbox.component';
import { AnalyticsService } from '../core/analytics.service';
import { StarscapeService, StarscapeRing, Wallpaper, ringsForRole } from './starscape.service';
import { AuthService } from '../auth/auth.service';
import { ScEntryDirective } from '../shared/entry-motion/entry-motion';
import { SammlungService } from '../hq/nachschub/sammlung.service';
import { ImgReadyDirective, rsiVariant } from '../news/news-thumb.component';
import { RoleService } from '../auth/role.service';
import { AppDownloadMenuComponent } from '../desktop/app-download-menu.component';
import { StarscapeAppPromoComponent } from './starscape-app-promo.component';
import { StarscapeVoteButtonComponent } from './starscape-vote-button.component';
import { StarscapeVotesService } from './starscape-votes.service';
import { StarscapeTilesService } from './starscape-tiles.service';
import { isPlainLeftClick } from '../core/modified-click.util';
import { NeuroFieldDirective } from '../core/neuro-field.directive';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { StarscapeFilterSegmentComponent } from './starscape-filter-segment.component';
import { StagePlan, planStage, prefersReducedMotion } from './starscape-stage';

// Believable, varied masonry-tile shapes for the loading skeletons. The gallery
// rows carry no dimension metadata, so a fixed cycle of plausible shapes gives
// the grid a real "images incoming" silhouette instead of the collapsed border
// stripes a zero-height <img> produces before it decodes.
//
// These are ASPECT RATIOS, not pixel heights: a placeholder has to be the size
// the image will actually be, and that depends on the column width. Fixed
// heights were tuned for a ~260 px desktop column, so in the 173 px column a
// phone used to get they painted 200-340 px blocks that then snapped down to
// ~75 px of real image — a full-page reflow on every decode. A ratio tracks the
// column at every breakpoint, so the tile never resizes when the image lands.
// The cycle leans wide because the source art is: of the 24 wallpapers on page
// one, 16 are wider than 2.2:1 and only 2 are portrait.
const SKEL_RATIOS = ['2.35', '1.78', '2.4', '2.35', '1.85', '3', '2.35', '2', '2.5', '1.6'];
// Number of placeholder tiles painted while the very first page is in flight.
const SKELETON_SLOTS = 12;
// Query parameter carrying a single wallpaper — what the share button hands out,
// and what reopens that wallpaper's lightbox when the link is followed.
const DEEP_LINK_PARAM = 'image';
// How long the clipboard-fallback confirmation stays up.
const SHARE_HINT_MS = 2600;
// Above-the-fold tiles load eagerly (with high fetch priority for the first
// row) so first paint is driven by real bytes, not lazy-load proximity.
const EAGER_TILES = 8;
// How long the first screen of tiles may sit in its placeholder state before the
// page says so. The eager tiles start fetching immediately, so if NOT ONE of them
// has decoded by then, something is wrong with the images rather than with the
// scroll position — and a wall of grey-blue placeholder bars with no explanation
// is exactly what the gallery was reported as (admin feedback 4e54ad2c).
//
// Generous on purpose: the eight eager previews are ~100 KB each, so a genuinely
// slow mobile link needs well over ten seconds before the FIRST one lands. A
// notice that fires while the page is merely slow would be crying wolf at the
// exact users it is meant to help.
const IMAGE_STALL_MS = 20_000;

/**
 * How many tiles the wall paints in its first frame, and how many each following
 * frame adds.
 *
 * The gallery's rows outlive this component (`StarscapeService` is root-scoped),
 * so leaving for another tab and coming back re-enters with every page the user
 * had paged in. Painting all of them in one pass is a single blocking task that
 * grows with every "load more" click — six pages meant ~144 tiles, each with a
 * child vote button and a `<picture>`, built between two frames. That is the
 * stutter in admin feedback 2bf4ab11: the view could not open until the whole
 * accumulated wall existed.
 *
 * Spread over animation frames the browser paints between chunks, so the shell
 * and the first screen are up immediately and the rest fills in downwards. The
 * chunk is a full page rather than a handful of tiles because `.wall` is a CSS
 * multi-column box: every chunk re-balances the columns, so few large steps
 * settle invisibly where many small ones would shuffle tiles sideways. One page
 * per frame is also exactly the amount of work a first load has always cost.
 */
const FIRST_PAINT_TILES = 24;
const RENDER_CHUNK = 24;
/** How long a staged first load waits for the reader's Sammlung before it plays without it. */
const STAGE_SAMMLUNG_WAIT_MS = 600;

/**
 * Starscape (#133) — high-res wallpaper gallery from crawled RSI news imagery.
 * Masonry grid of CDN previews; the lightbox and the download button use the
 * ORIGINAL full-res RSI url (we host no image bytes — hotlinks + attribution).
 */
@Component({
  selector: 'sc-starscape',
  standalone: true,
  imports: [ScActionDirective, NeuroFieldDirective, RouterLink,
    TranslatePipe,
    ImgReadyDirective,
    AppDownloadMenuComponent,
    StarscapeAppPromoComponent,
    StarscapeVoteButtonComponent,
    ScEntryDirective,
    StarscapeFilterSegmentComponent,
    LightboxComponent,
    ScTooltipDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page" [scEntry]="'gallery'">
      <!-- Embedded (Verse page) the Verse head carries title and views: no empty head here, or the
           page's flex gap would add a blank band above the grid (admin feedback #491, round 2). -->
      @if (!embedded()) {
      <header class="head ce" style="--ce: 0">
          <div>
            <h1>{{ 'starscape.title' | translate }}</h1>
            <p class="hint">{{ 'starscape.subtitle' | translate }} {{ 'starscape.subtitleAppPre' | translate }}<a class="app-link" routerLink="/apps/starscape">{{ 'starscape.subtitleAppLink' | translate }}</a>{{ 'starscape.subtitleAppPost' | translate }}</p>
          </div>
        <!-- Desktop-only: a Windows tray app cannot be installed from a phone,
             so the menu removes itself on a touch device (feedback dccdcc82) and
             the CSS below additionally drops the column on narrow layouts
             (admin feedback 52a5ef4c) — there, only the gallery matters.
             Since 924bf1d8 this is the SAME
             component the Data Uploader uses on the Codex landing: a compact
             trigger that expands into an overlay with one download per ring.
             The ring is still chosen HERE, before the download: the app reads it
             off the filename and locks to it, no in-app switch. -->
          <!-- The four views sit in the head, next to the app menu (concept
               20261115-2122 d1-segment); embedded, the Verse head carries them as a cycle button. -->
          <div class="head-acts">
            <sc-starscape-filter-segment />
            <div class="app-cta">
              <sc-app-download-menu [product]="'starscape'" [fallbackUrl]="appDownloadUrl" />
            </div>
          </div>
      </header>
      }

      <!-- No filter row and no Sammlung strip any more (concept 20261115-2122,
           B1.3/B1.5): the views are a segment in the page head, and the
           Sammlung is one of them - its images open through the normal tile. -->

      <!-- A failed page load is a dead end without a way back in: the request is
           only ever fired on mount, so a phone that lost the connection for one
           second used to be stuck with whatever it got (admin feedback 4e54ad2c,
           round 3). Below the headline, the kind of failure in words (offline,
           server, …) from describe-error — never the raw message. -->
      @if (svc.error(); as err) {
        <div class="sc-card err" role="alert">
          <p class="err-msg">
            {{ (svc.timedOut() ? 'starscape.errors.timeout' : 'starscape.errors.load') | translate }}
          </p>
          <!-- Our own deadline already reads as the headline above; any other
               failure adds its translated kind. -->
          @if (!svc.timedOut()) {
            <p class="err-detail">{{ err | translate }}</p>
          }
          <button type="button" scAction tier="secondary" [disabled]="svc.loading()" (click)="reload()">
            {{ 'starscape.retry' | translate }}
          </button>
        </div>
      }

      @if (tiles().length === 0 && !svc.loading() && !svc.error()) {
        <div class="sc-card empty">
          <p>{{ (svc.filter() === 'mine' ? 'starscape.filter.emptySammlung' : 'starscape.empty') | translate }}</p>
        </div>
      }

      <!-- First-page load: a believable masonry silhouette of sensor "contacts"
           so the grid reads as "images incoming", never as collapsed stripes.
           The caption is what tells a visitor that the bars ARE the loading
           state — unlabelled, a screen of them just reads as broken content. -->
      @if (svc.loading() && svc.wallpapers().length === 0 && held().length === 0) {
        <p class="wall-status" role="status" aria-live="polite">{{ 'starscape.loadingImages' | translate }}</p>
        <div class="wall" aria-hidden="true">
          @for (i of skeletonSlots; track i) {
            <span class="tile skel-tile sc-skel-field" scNeuroField [neuroIndex]="i"
                  [style.aspectRatio]="skelRatio(i)" [style.--sc-skel-i]="i"></span>
          }
        </div>
      }

      <!-- Rows arrived, pictures did not. Bounded by IMAGE_STALL_MS so the
           placeholders can never be the final state of the page. -->
      @if (imagesStalled()) {
        <div class="sc-card stalled" role="status">
          <p>{{ 'starscape.imagesStalled' | translate }}</p>
          <button type="button" scAction tier="secondary" (click)="retryImages()">
            {{ 'starscape.retryImages' | translate }}
          </button>
        </div>
      }

      <!-- Painted a page at a time, from the top down (see FIRST_PAINT_TILES):
           the wall is re-entered with every page the visitor had loaded, and
           building all of them between two frames is what made coming back from
           another tab stutter (admin feedback 2bf4ab11). -->
      <!-- Staged first load (B1.7, motion spec in the concept's parity.md): an
           announced Neu phase, an announced Sammlung phase, then the rest. The
           veil is decoration only; the tiles stay clickable throughout. -->
      <div class="wall-stage ce" style="--ce: 3" [class.stg]="stage() !== null" [class.stg-wait]="stagePending()">
        @if (stage(); as st) {
          @for (wd of st.words; track wd.key) {
            <div class="stg-veil" aria-hidden="true" [style.--stg-at.ms]="wd.at">
              <span class="stg-word">{{ wd.key | translate }}</span>
            </div>
          }
        }
      @for (k of [wallKey()]; track k) {
      <div class="wall" [class.switching]="held().length > 0" [class.arrive]="k > 0"
           [attr.aria-busy]="held().length > 0 ? 'true' : null">
        @for (w of visibleTiles(); track w.imageId; let i = $index) {
        <!-- The wrapper exists so the thumbs-up can be a SIBLING of the tile
             link: a <button> nested inside an <a> is invalid HTML and would eat
             the anchor's middle-click / "open in new tab" behaviour. -->
        <div class="tile-wrap" [class.stg-tile]="stageDelay(w.imageId) !== null"
             [class.stg-mark]="stageMarked(w.imageId)" [style.--stg-d.ms]="stageDelay(w.imageId)">
          <!-- A tile is a link to the full-res source (d2171662): middle click,
               Ctrl/⌘+click and "open image in new tab" go straight to the CDN
               original; a plain left click keeps the in-page lightbox. -->
          <a class="tile" [class.loaded]="justLocked(w.imageId)"
             [attr.href]="tileHref(w)" [attr.target]="inShell() ? null : '_blank'" [attr.rel]="inShell() ? null : 'noopener noreferrer'"
             [attr.aria-label]="w.title"
             (click)="onTileClick($event, w)"
             (keydown.space)="onTileSpace($event, w)">
            <!-- Skeleton holds the tile's height while its preview decodes, so
                 the column never collapses to a border stripe. Dropped once the
                 image is ready (or has failed) — then the image defines height. -->
            @if (!loaded().has(w.imageId) && !broken().has(w.imageId)) {
              <span class="tile-skel sc-skel-field" scNeuroField [neuroIndex]="i"
                    [style.aspectRatio]="skelRatio(i)" [style.--sc-skel-i]="i" aria-hidden="true"></span>
            }
            <!-- Broken preview: keep the tile's shape and SAY so, with a retry.
                 Before this, a failed image dropped its skeleton and hid the
                 <img>, collapsing the tile to a 2px border stripe with no hint
                 that anything went wrong (admin feedback 4e54ad2c round 3). -->
            @if (broken().has(w.imageId)) {
              <span class="tile-failed" [style.aspectRatio]="skelRatio(i)">
                <span class="tf-msg">{{ 'starscape.imageFailed' | translate }}</span>
                <button type="button" class="tf-retry" (click)="retryTile($event, w.imageId)">
                  {{ 'starscape.retry' | translate }}
                </button>
              </span>
            }
            <!-- Responsive sources. Only two candidates exist upstream: the light
                 post (500w) and the crisp cover (1140w). Which one is right is
                 decided by the tile's real CSS width per breakpoint, measured
                 against the built app rather than assumed:

                   ≤480px  phone, 1 column   → 358-448px tile → post = 1.1-1.4x
                   ≤640px  1 column          → up to 608px    → cover
                   ≤900px  2 columns         → ~350px @DPR2   → cover
                   >900px  3-4 columns       → ~300px @DPR1   → post

                 A phone is pinned to post by the <source> below because "sizes"
                 alone cannot hold it there: sizes is in CSS pixels but candidate
                 selection multiplies it by the device pixel ratio, so a DPR-3
                 phone overshoots the 500w candidate and pulls cover for EVERY
                 tile (admin feedback 4e54ad2c — 7.8 MB per gallery page on
                 mobile against 1.9 MB on desktop, the exact inverse of the
                 intent). At the 358px tile a phone now gets, post is still 1.4x
                 CSS density, which is the usual cap for a browse thumbnail; the
                 crisp copy is one tap away in the lightbox.

                 The pin stops at 480px rather than the 900px it used to cover:
                 above that the tile is 350-608px wide on DPR-2 hardware, where
                 500w works out to 0.8-0.9x CSS density — visibly soft. Those
                 slots need cover, and the honest "sizes" below now asks for it.
                 (The 48vw/31vw/244px it replaces under-declared every slot; they
                 were written for the two-column phone grid this feedback
                 removed, and 244px was never the ~300px desktop tile.) -->
            <picture>
              <source media="(max-width: 480px)" [srcset]="lowResFor(w.previewUrl, w.imageId)" />
              <img
                class="tile-img"
                [class.ready]="loaded().has(w.imageId)"
                [srcset]="srcsetFor(w.previewUrl, w.imageId)"
                [src]="lowResFor(w.previewUrl, w.imageId)"
                sizes="(max-width: 640px) 95vw, (max-width: 900px) 46vw, 300px"
                [alt]="w.title ?? ''"
                decoding="async"
                [attr.loading]="i < eagerTiles ? 'eager' : 'lazy'"
                [attr.fetchpriority]="i < 4 ? 'high' : null"
                [style.aspectRatio]="tileRatio(w.imageId)"
                scImgReady
                (ready)="onLoad(w.imageId, $event)"
                (load)="onLoad(w.imageId, $any($event.target))"
                (failed)="onBroken(w.imageId)"
                (error)="onBroken(w.imageId)"
                [class.hidden]="broken().has(w.imageId)" />
            </picture>
            @if (w.series) { <span class="tile-series">{{ w.series }}</span> }
          </a>
          <!-- Thumbs-up + the PUBLIC tally (every user's votes, never just
               yours). Revealed on hover on precise pointers, but ALWAYS visible
               on touch (there is no hover to reveal it with), once cast, and
               while the Top-N ranking is on screen - that list only answers
               "is this really everyone's top 7?" if you can read its counts
               without hovering all seven tiles (admin feedback bfd2149a). -->
          @if (embedded()) {
            <!-- Share on EVERY image (Verse hub): three connected nodes. -->
            <button type="button" class="tile-share"
                    [attr.aria-label]="'starscape.share.label' | translate"
                    [scTooltip]="'starscape.share.label' | translate"
                    (click)="share(w, 'tile')">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                  <line x1="8.6" y1="10.6" x2="15.4" y2="6.4" /><line x1="8.6" y1="13.4" x2="15.4" y2="17.6" />
                </g>
                <circle cx="6" cy="12" r="2.6" fill="currentColor" />
                <circle cx="18" cy="5" r="2.6" fill="currentColor" />
                <circle cx="18" cy="19" r="2.6" fill="currentColor" />
              </svg>
            </button>
          }
          <sc-vote-button
            class="tile-vote"
            [class.always-on]="svc.filter() === 'top'"
            [imageId]="w.imageId"
            [compact]="true" />
        </div>
        }
      </div>
      }
      </div>

      <!-- Auto-load: reaching this marker (it sits well before the end of the
           wall) pulls the next page. The button stays as the fallback and for
           keyboard / reduced-data users. -->
      @if (svc.hasMore()) {
        <div #sentinel class="sentinel" aria-hidden="true"></div>
        <button type="button" scAction tier="secondary" class="more" [busy]="svc.loading()" [disabled]="svc.loading()" (click)="svc.load()">
          {{ (svc.loading() ? 'starscape.loading' : 'starscape.loadMore') | translate }}
        </button>
      }

      <p class="attribution">{{ 'starscape.attribution' | translate }}</p>
    </section>

    <!-- The download pitch: three seconds in, once per browser session, and only
         on a desktop-sized viewport (admin feedback eb9c6ec3). -->
    @if (tileHint(); as th) { <p class="tile-toast" role="status">{{ th | translate }}</p> }
    <!-- The app lives under APPS in the header; the Verse gallery does not pitch it again. -->
    @if (!embedded()) {
      <sc-starscape-app-promo
        [wallpapers]="promoWallpapers()"
        [downloadUrl]="promoDownloadUrl()"
        [version]="promoVersion()" />
    }

    @if (active(); as w) {
      <!-- ONE popup for the wall and the routed item (shared/lightbox). Phones get
           the 1140w cover (previewFor) instead of the multi-MB original; the
           download and the "open" anchor keep the original (admin feedback 4e54ad2c). -->
      <sc-lightbox [image]="lightboxImage(w)" (closed)="close()">
        <!-- A phone views images here, so the vote and the share stay reachable. -->
        <sc-vote-button [imageId]="w.imageId" />
        <button type="button" scAction tier="secondary" class="lb-share" (click)="share(w)">{{ 'starscape.share.label' | translate }}</button>
        @if (shareHint(); as hint) {
          <p class="lb-hint" role="status" aria-live="polite">{{ hint | translate }}</p>
        }
      </sc-lightbox>
    }
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 18px; }
    .head { display: flex; gap: 18px; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; }
    .head h1 { margin: 0; }
    .head .hint { color: var(--sc-fg-2); margin: 4px 0 0; max-width: 68ch; }

    /* Slot for the shared app-download menu — the menu owns its own styling and
       overlay positioning (sc-app-download-menu); this only aligns the column. */
    .app-cta { display: flex; justify-content: flex-end; flex: 0 0 auto; }
    .head-acts { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; max-width: 100%; }

    /* B1.6 - a view switch holds the old tiles dimmed, then the new wall fades
       in (mock d1-segment-top, fbFade). Never a skeleton wall or an empty flash. */
    .wall { transition: opacity 160ms ease; }
    .wall.switching { opacity: 0.4; pointer-events: none; }
    .wall.arrive { animation: sc-wall-arrive 0.5s ease both; }
    @keyframes sc-wall-arrive { 0% { opacity: 0; filter: blur(3px); } 100% { opacity: 1; filter: none; } }

    /* B1.7 - staged first load. One-shot CSS only; the class goes when it ends. */
    .wall-stage { position: relative; }
    .wall-stage.stg-wait .wall { opacity: 0; }
    .stg .stg-tile { animation: sc-stg-in 420ms cubic-bezier(0.2, 0.7, 0.2, 1) both; animation-delay: var(--stg-d, 0ms); }
    .stg .stg-tile.stg-mark > .tile {
      animation: sc-stg-mark 900ms ease-out both; animation-delay: var(--stg-d, 0ms); }
    .stg-veil {
      position: absolute; z-index: 5; left: 0; right: 0; top: 0; height: min(100%, 70vh);
      display: grid; place-items: center; pointer-events: none; border-radius: 12px; overflow: hidden;
      background: radial-gradient(ellipse at 50% 45%, rgba(2, 7, 13, 0.55), rgba(2, 7, 13, 0.2) 60%, transparent 85%);
      opacity: 0; animation: sc-stg-veil 1100ms linear both; animation-delay: var(--stg-at, 0ms);
    }
    .stg-veil::after {
      content: ''; position: absolute; left: 8%; right: 8%; top: 58%; height: 1px;
      background: linear-gradient(90deg, transparent, var(--sc-accent), transparent); opacity: 0.7;
    }
    .stg-word {
      font-family: var(--sc-font-display); text-transform: uppercase; color: var(--sc-accent);
      font-size: clamp(1.6rem, 5vw, 3.2rem); letter-spacing: 0.32em; padding-left: 0.32em;
      text-shadow: 0 0 24px color-mix(in srgb, var(--sc-accent) 55%, transparent);
      animation: sc-stg-word 1100ms cubic-bezier(0.2, 0.7, 0.2, 1) both; animation-delay: var(--stg-at, 0ms);
    }
    @keyframes sc-stg-in { 0% { opacity: 0; transform: scale(0.96); filter: blur(6px); } 100% { opacity: 1; transform: none; filter: none; } }
    @keyframes sc-stg-mark {
      0% { box-shadow: 0 0 0 0 transparent; }
      30% { box-shadow: 0 0 0 1px var(--sc-accent), 0 0 22px color-mix(in srgb, var(--sc-accent) 45%, transparent); }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    @keyframes sc-stg-veil { 0% { opacity: 0; } 20% { opacity: 1; } 75% { opacity: 1; } 100% { opacity: 0; } }
    @keyframes sc-stg-word {
      0% { opacity: 0; letter-spacing: 0.6em; transform: translateY(8px); }
      25% { opacity: 1; letter-spacing: 0.32em; transform: none; }
      75% { opacity: 1; letter-spacing: 0.32em; }
      100% { opacity: 0; letter-spacing: 0.32em; }
    }
    @media (pointer: coarse) {
      .wall.arrive { animation-name: sc-wall-arrive-flat; }
      .stg .stg-tile { animation-name: sc-stg-in-flat; }
    }
    @keyframes sc-wall-arrive-flat { 0% { opacity: 0; } 100% { opacity: 1; } }
    @keyframes sc-stg-in-flat { 0% { opacity: 0; transform: scale(0.96); } 100% { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) {
      .wall { transition: none; }
      .wall.arrive, .stg .stg-tile, .stg .stg-tile.stg-mark > .tile { animation: none; }
      .stg-veil { display: none; }
      .wall-stage.stg-wait .wall { opacity: 1; }
    }

    /* A grid of uniform cells, not CSS columns. Columns balance their height
       on every append, so a loaded page re-flowed tiles sideways and left
       holes; a grid fills row after row, so each new page simply continues
       downwards. Wallpapers vary in shape (most are ultrawide), so every cell
       crops to one ratio (object-fit: cover) - the lightbox shows the whole
       picture. */
    .wall {
      --sc-tile-ratio: 2 / 1;
      display: grid; gap: 12px;
      grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
      grid-auto-flow: row dense;
    }
    /* The wrapper is the grid cell (tile link + thumbs-up button), so the hover
       lift applies to both together - the overlay button is positioned against
       this element. */
    .tile-wrap { position: relative; display: block; width: 100%; margin: 0;
      aspect-ratio: var(--sc-tile-ratio); transition: transform 0.16s ease; }
    .tile {
      position: absolute; inset: 0; display: block; width: 100%; height: 100%; margin: 0;
      padding: 0; border: 1px solid var(--sc-border); border-radius: 8px;
      overflow: hidden; cursor: zoom-in; background: var(--sc-bg-1);
      color: inherit; text-decoration: none;
      transition: transform 0.16s ease, box-shadow 0.16s ease;
    }
    .tile:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .tile-wrap:hover { transform: translateY(-2px); }
    .tile-wrap:hover > .tile {
      box-shadow: 0 6px 18px rgba(0,0,0,0.45), 0 0 14px color-mix(in srgb, var(--sc-accent) 25%, transparent); }
    /* Scroll marker for the auto-load: zero height, sits a screenful before the end. */
    .sentinel { height: 1px; margin-top: -1px; pointer-events: none; }

    /* Thumbs-up overlay. Base state = VISIBLE: hiding it by default and
       revealing it on hover would make it unreachable on every touch device,
       which is most of this gallery's traffic. The hover reveal below is an
       enhancement scoped to precise pointers only. */
    .tile-vote { position: absolute; top: 8px; right: 8px; z-index: 2; }
    .tile-share {
      position: absolute; top: 8px; left: 8px; z-index: 2;
      display: inline-grid; place-items: center; width: var(--sc-tap-min); height: var(--sc-tap-min);
      border-radius: 50%; border: 1px solid var(--sc-border); cursor: pointer;
      background: color-mix(in srgb, var(--sc-bg-0) 70%, transparent); color: var(--sc-fg-0);
    }
    .tile-share:hover, .tile-share:focus-visible { color: var(--sc-accent); border-color: var(--sc-accent); }
    .tile-share:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    .tile-toast {
      position: fixed; z-index: 30; left: 50%; transform: translateX(-50%);
      bottom: var(--sc-lane-transient-bottom, 16px); padding: 8px 14px; border-radius: 999px;
      background: var(--sc-bg-2); border: 1px solid var(--sc-border); color: var(--sc-fg-0);
      max-width: calc(100vw - 2 * var(--sc-fab-clear-inline, 88px));
    }
    @media (hover: hover) and (pointer: fine) {
      .tile-vote { opacity: 0; transition: opacity 0.16s ease; }
      /* …but a vote you already cast stays on screen — otherwise you cannot see
         what you liked without hovering every tile. */
      .tile-wrap:hover .tile-vote,
      .tile-wrap:focus-within .tile-vote,
      .tile-vote.is-voted,
      /* ...and so does the whole ranking while "Top N only" is on: the counts
         ARE the answer that view exists to give. */
      .tile-vote.always-on { opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) { .tile-vote { transition: none; } }
    /* <picture> is inline by default — it has to become the tile's block box so
       the image keeps filling the column. */
    .tile picture { display: block; position: absolute; inset: 0; }
    .tile img { display: block; width: 100%; max-width: 100%; height: 100%; object-fit: cover; }
    .tile img.hidden { display: none; }

    /* Blur-up "power-on" reveal: the preview develops out of a blur the moment
       it decodes, instead of popping in. While undecoded the <img> carries no
       height — the sibling skeleton reserves the box. */
    .tile-img {
      opacity: 0; transform: scale(1.03);
      transition: opacity 0.42s ease, transform 0.42s cubic-bezier(0.2, 0.8, 0.2, 1);
    }
    .tile-img.ready { opacity: 1; transform: none; }

    /* Skeleton layer (per-tile + the first-load grid) — holds height and runs
       das gemeinsame Neuronenfeld aus .sc-skel-field (styles.scss). */
    .tile-skel { display: block; position: absolute; inset: 0; width: 100%; height: 100%; aspect-ratio: auto !important; border-radius: inherit; }
    .skel-tile {
      display: block; width: 100%; margin: 0; aspect-ratio: var(--sc-tile-ratio) !important;
      border: 1px solid var(--sc-border); border-radius: 8px;
      cursor: default; pointer-events: none;
    }
    .skel-tile:hover { transform: none; box-shadow: none; }

    /* Contact-lock: a one-shot accent flash as the image confirms — the shared
       "signal acquired" punctuation, echoing the news-card reveal. */
    .tile.loaded { animation: sc-tile-lock 0.6s ease-out; }
    @keyframes sc-tile-lock {
      0% { box-shadow: 0 0 0 0 transparent; }
      25% { box-shadow: 0 0 0 1px var(--sc-accent), 0 0 18px color-mix(in srgb, var(--sc-accent) 45%, transparent); }
      100% { box-shadow: 0 0 0 0 transparent; }
    }
    @media (prefers-reduced-motion: reduce) {
      .tile-img { transition: opacity 0.2s ease; filter: none; transform: none; }
      .tile-img.ready { filter: none; }
      .tile.loaded { animation: none; }
      .tile-wrap { transition: none; }
      .tile-wrap:hover { transform: none; }
    }

    .tile-series {
      position: absolute; left: 8px; bottom: 8px;
      padding: 2px 8px; border-radius: 999px; font-size: max(0.62rem, var(--sc-fs-floor));
      background: rgba(0, 0, 0, 0.78); color: var(--sc-fg-1);
    }

    /* Broken preview: the tile keeps the shape it reserved and states the case,
       instead of collapsing into an unexplained border stripe. */
    .tile-failed {
      display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 8px; position: absolute; inset: 0; width: 100%; padding: 12px; text-align: center;
      aspect-ratio: auto !important; background: var(--sc-bg-1);
      border-radius: inherit; box-sizing: border-box;
    }
    .tf-msg { color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); }
    .tf-retry {
      position: relative; z-index: 1;
      padding: 6px 14px; border-radius: 6px; cursor: pointer;
      background: transparent; border: 1px solid var(--sc-accent); color: var(--sc-accent);
      font-family: inherit; font-size: max(0.72rem, var(--sc-fs-floor));
    }
    .tf-retry:hover { background: color-mix(in srgb, var(--sc-accent) 14%, transparent); }

    .more { align-self: center; }
    .empty { color: var(--sc-fg-2); text-align: center; }
    .err { border-color: var(--sc-danger); display: flex; flex-direction: column; gap: 8px; align-items: flex-start; }
    .err .err-msg { margin: 0; color: var(--sc-danger); }
    .err .err-detail { margin: 0; color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); overflow-wrap: anywhere; }
    /* Placeholder caption + the "no picture arrived" notice — same quiet voice. */
    .wall-status { margin: 0; color: var(--sc-fg-2); font-size: max(0.76rem, var(--sc-fs-floor)); }
    .stalled { display: flex; flex-direction: column; gap: 8px; align-items: flex-start; color: var(--sc-fg-2); }
    .stalled p { margin: 0; }
    .attribution { color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); margin: 0; opacity: 0.85; }

    .lb-hint {
      margin: 0; padding: 6px 10px; border-radius: 8px; background: rgba(0, 0, 0, 0.6);
      color: var(--sc-accent); font-size: max(0.72rem, var(--sc-fs-floor));
    }

    @media (max-width: 640px) {
      /* ONE column on phones, not two (admin feedback 4e54ad2c: "immer noch nur
         striche in starscape mobile").

         Starscape's art is desktop wallpaper: of the 24 images on page one, 16
         are wider than 2.2:1 and the median is 2.34:1. Two columns on a 390 px
         screen leave a 173 px column, so the median wallpaper rendered 173x75 px
         — twenty-four horizontal bands stacked into a wall of stripes. The
         images were loading the whole time (all 24 return HTTP 200), which is
         why fixing their byte weight in #331 changed nothing: the geometry, not
         the network, was crushing them.

         A single column is 358 px on the same screen, so the median wallpaper
         lands at 358x153 px and reads as a picture. It is also the layout the
         request asked for by name — a full-width feed is what "mobile friendly
         zum durchscrollen" means. */
      .wall { grid-template-columns: minmax(0, 1fr); }
      /* …but one column also turns the twelve-slot first-load wall into two
         full screens of nothing but shimmering placeholder bars, which is
         precisely the thing being complained about ("ich sehe nur graue blaue
         balken", admin feedback 4e54ad2c round 3). Four slots fill the first
         phone screen; anything past that is a promise the grid does not need to
         make. The desktop grid, where twelve slots are three short rows, is
         untouched. */
      .skel-tile:nth-child(n + 5) { display: none; }
      /* One full-width column on a phone: the thumbs-up sits on the artwork
         with a safe inset and is never hidden behind a hover it cannot get. */
      .tile-vote { top: 10px; right: 10px; }
      .head-acts { width: 100%; }
    }

    /* Touch targets. 48px rather than the 44px minimum because the app-wide
       reveal/press animations scale interactive elements by 0.994, which measures
       a 44px control as 43px. */
    @media (pointer: coarse) {
      .tf-retry { min-height: 48px; }
      /* No blur-up on touch hardware. A 12px blur over a full-width phone tile
         is a GPU-composited layer per tile, and while it is up the picture IS a
         grey-blue smear — on a mid-range phone decoding a whole column at once
         that is most of what you see (admin feedback 4e54ad2c round 3: "ich sehe
         nur graue blaue balken"). The fade alone still reads as a reveal and
         cannot leave a half-composited layer behind. */
      .tile-img { filter: none; transform: none; transition: opacity 0.3s ease; }
      .tile-img.ready { filter: none; transform: none; }
      /* No hover on touch — the lift and the zoom-in cursor are mouse idioms. */
      .tile { cursor: pointer; }
      .tile-wrap:hover { transform: none; }
      .tile-wrap:hover > .tile { box-shadow: none; }
    }

    /* Layout rule only: below the desktop breakpoint the header has no room for
       the CTA column, so it is dropped and only the images matter (admin
       feedback 52a5ef4c, widening the 640px rule from 32cbf3ad). display:none
       also takes it out of the tab order and the a11y tree.
       The "can this device even install a Windows app" question is NOT decided
       here any more — sc-app-download-menu answers it itself via
       DesktopCapabilityService (feedback dccdcc82), which also covers a phone
       held in landscape above 900px. This rule stays as the narrow-window
       layout guard it always really was. */
    @media (max-width: 900px) {
      .app-cta { display: none; }
    }
  `],
})
export class StarscapeComponent implements OnInit {
  /** Inside the Verse hub: the Verse subheader owns the title; every tile gets a share button. */
  readonly embedded = input(false);
  /** Clipboard-fallback confirmation of a TILE share (the lightbox has its own). */
  readonly tileHint = signal<string | null>(null);
  private tileHintTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly analytics = inject(AnalyticsService);
  readonly svc = inject(StarscapeService);
  private readonly shell = inject(BetaService).isEnabled('shell');
  private readonly router = inject(Router);
  private readonly overlayOrigin = inject(OverlayOriginService);
  readonly votes = inject(StarscapeVotesService);
  /** Decode state that has to survive leaving the page — see the service's doc. */
  private readonly tileState = inject(StarscapeTilesService);
  private readonly roles = inject(RoleService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  /**
   * Rings this visitor may download, clamped by role (viewer → stable,
   * collaborator → +beta, admin → +alpha). Anonymous visitors read as viewer.
   */
  readonly allowedRings = computed<readonly StarscapeRing[]>(() => ringsForRole(this.roles.role()));

  /** Ring builds that actually resolved — see `StarscapeService.loadRingReleases`. */
  readonly rings = this.svc.ringReleases;

  /**
   * Fixed fallback download: the stable `wallpaper-app-latest` alias release (a
   * version-less asset the `wallpaper-app` CI republishes on every
   * `wallpaper-app-v*` tag). Used when no `desktop_releases` row is registered yet
   * (or the resolver fails), so the button always works.
   */
  readonly appDownloadUrl =
    'https://github.com/StarOrga/Verse-Companion-Binaries/releases/download/wallpaper-app-latest/starscape-wallpaper.exe';

  /** Registered-build download URL when available, else the never-stale alias. */
  readonly downloadUrl = computed(() => this.svc.desktopRelease()?.downloadUrl ?? this.appDownloadUrl);
  /** Registered build version (e.g. "0.3.2"), or null before it loads / if unregistered. */
  readonly appVersion = computed(() => this.svc.desktopRelease()?.version ?? null);

  /** Stills for the promo's mock desktop — real gallery images, once loaded. */
  readonly promoWallpapers = computed(() =>
    this.svc.wallpapers().slice(0, 3).map((w) => this.lowResFor(w.previewUrl)),
  );
  /** The promo always pitches the safest build the visitor may take. */
  readonly promoDownloadUrl = computed(
    () => this.rings().find((r) => r.ring === 'stable')?.downloadUrl ?? this.downloadUrl(),
  );
  readonly promoVersion = computed(
    () => this.rings().find((r) => r.ring === 'stable')?.version ?? this.appVersion(),
  );

  /** What the grid paints: the active view's rows (the service owns the ordering). */
  readonly tiles = computed<readonly Wallpaper[]>(() => {
    const rows = this.svc.wallpapers();
    const held = this.held();
    return rows.length === 0 && held.length > 0 ? held : rows;
  });

  /**
   * How much of {@link tiles} is currently in the DOM. Grows one
   * {@link RENDER_CHUNK} per animation frame until it covers the list, and drops
   * back to {@link FIRST_PAINT_TILES} whenever the list is replaced rather than
   * appended to (source filter, Top-N toggle).
   */
  private readonly renderLimit = signal(FIRST_PAINT_TILES);

  /** The slice of {@link tiles} the wall actually paints this frame. */
  readonly visibleTiles = computed<readonly Wallpaper[]>(() => {
    const list = this.tiles();
    const limit = this.renderLimit();
    return limit >= list.length ? list : list.slice(0, limit);
  });

  /** The reader's Sammlung (up-voted wallpapers) - what the staged load's second phase lights up. */
  private readonly sammlung = inject(SammlungService);

  /**
   * B1.6: the tiles of the view being LEFT, kept on screen (dimmed) while the
   * picked view's first page is on its way. Empty when no switch is pending.
   */
  readonly held = signal<readonly Wallpaper[]>([]);
  /** Bumped when a switched-to view arrives: re-creates the wall so it fades in once. */
  readonly wallKey = signal(0);
  private lastPainted: readonly Wallpaper[] = [];

  /** B1.7: the staged first load, or null when it is not (or no longer) playing. */
  readonly stage = signal<StagePlan | null>(null);
  /** Rows are in, but the Sammlung is still being read: the wall waits (bounded) for it. */
  readonly stagePending = signal(false);
  private stageArmed = false;
  private stageTimer: ReturnType<typeof setTimeout> | null = null;
  private stageWaitTimer: ReturnType<typeof setTimeout> | null = null;

  /** Scroll marker that pulls the next page - see {@link observeSentinel}. */
  private readonly sentinel = viewChild<ElementRef<HTMLElement>>('sentinel');
  private observer: IntersectionObserver | null = null;

  readonly active = signal<Wallpaper | null>(null);
  /** Translation key of the clipboard-fallback confirmation, or null. */
  readonly shareHint = signal<string | null>(null);
  readonly broken = this.tileState.broken;
  // Preview images that have decoded at least once — gates each tile's blur-up
  // reveal and drops its skeleton. Cache hits are recovered via ImgReadyDirective.
  // Held in the root tile-state service, so coming back to the page does not
  // rebuild a skeleton (and its canvas) for every tile that already painted.
  readonly loaded = this.tileState.decoded;
  /**
   * Previews that had already decoded before this mount. They are not new
   * contacts, so they do not get the acquisition flash — see {@link justLocked}.
   */
  private readonly preDecoded = new Set(this.tileState.decoded());
  /** IMAGE_STALL_MS has passed since the rows arrived. */
  private readonly stallElapsed = signal(false);

  /**
   * Rows are on screen but not a single preview has resolved — the state the
   * gallery gets reported in ("ich sehe nur graue blaue balken"). Distinct from
   * a broken tile, which says so on its own.
   */
  readonly imagesStalled = computed(
    () =>
      this.stallElapsed() &&
      this.svc.wallpapers().length > 0 &&
      this.loaded().size === 0 &&
      this.broken().size === 0,
  );

  // Template constants for the loading skeletons.
  readonly skeletonSlots = Array.from({ length: SKELETON_SLOTS }, (_, i) => i);
  readonly eagerTiles = EAGER_TILES;

  private shareHintTimer: ReturnType<typeof setTimeout> | null = null;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  /** Pending {@link renderLimit} bump, so only one frame is ever queued. */
  private fillHandle: number | null = null;
  /** First tile of the list the current fill belongs to — see the fill effect. */
  private filledFrom: string | null = null;

  constructor() {
    // Re-resolve the ring links whenever the role settles (it arrives after the
    // profile fetch, so a collaborator's beta link appears once it does).
    effect(() => {
      void this.svc.loadRingReleases(this.allowedRings());
    });
    // The staged load's Sammlung phase reads the reader's up-votes.
    void this.sammlung.load();
    // B1.6 - hold the old tiles through a view switch. `lastPainted` is the
    // last non-empty list; the service empties its rows synchronously on a
    // switch, so it still holds the view being left when the filter effect runs.
    effect(() => {
      const rows = this.svc.wallpapers();
      if (rows.length > 0) this.lastPainted = rows;
    });
    let shownFilter = this.svc.filter();
    effect(() => {
      const f = this.svc.filter();
      if (f === shownFilter) return;
      shownFilter = f;
      untracked(() => {
        this.cancelStage();
        if (this.svc.wallpapers().length === 0 && this.lastPainted.length > 0) this.held.set(this.lastPainted);
      });
    });
    effect(() => {
      const settled = this.svc.settledView() === this.svc.filter();
      const rows = this.svc.wallpapers().length;
      if (!settled && rows === 0) return;
      untracked(() => {
        if (this.held().length === 0) return;
        this.held.set([]);
        this.wallKey.update((k) => k + 1);
      });
    });
    // B1.7 - stage the first page of a cold mount (see the motion spec).
    this.stageArmed =
      this.svc.wallpapers().length === 0 &&
      !this.route.snapshot.queryParamMap.get(DEEP_LINK_PARAM) &&
      !prefersReducedMotion();
    effect(() => {
      const rows = this.svc.wallpapers();
      if (!this.stageArmed || rows.length === 0) return;
      untracked(() => this.startStage());
    });
    // Arm the stall watch as soon as there are rows to draw.
    effect(() => {
      if (this.svc.wallpapers().length > 0) this.armStallWatch();
    });
    // Vote counts follow whatever the grid currently shows — one aggregate call
    // per page/ranking change, never one per tile. `starscape_top_wallpapers`
    // already returns its own counts, so only the paged list needs this.
    effect(() => {
      const ids = this.svc.wallpapers().map((w) => w.imageId);
      if (ids.length > 0) void this.votes.syncCounts(ids);
    });
    // Fill the wall downwards over successive frames instead of in one pass.
    // Re-runs on every bump, which is what drives the fill: each run queues the
    // next chunk until the limit covers the list. A list that was REPLACED (a
    // different first tile: source filter, Top-N toggle) starts over at the top,
    // an appended one ("mehr laden") just keeps growing from where it was.
    effect(() => {
      const list = this.tiles();
      const firstId = list[0]?.imageId ?? null;
      if (firstId !== this.filledFrom) {
        this.filledFrom = firstId;
        this.renderLimit.set(FIRST_PAINT_TILES);
      }
      if (this.renderLimit() < list.length) this.scheduleFill(list.length);
    });
    // Signing out while "My votes" is up would strand an empty, unpickable view.
    effect(() => {
      if (this.svc.filter() === 'mine' && !this.auth.isAuthenticated()) void this.svc.setFilter('all');
    });
    // Auto-load. Re-armed on every change that could leave the marker on
    // screen with more to load (page arrived, loading ended, wall painted).
    effect(() => {
      const el = this.sentinel()?.nativeElement;
      void this.svc.wallpapers().length;
      void this.svc.loading();
      void this.renderLimit();
      this.observeSentinel(el ?? null);
    });
    this.destroyRef.onDestroy(() => {
      this.observer?.disconnect();
      this.observer = null;
      if (this.shareHintTimer) clearTimeout(this.shareHintTimer);
      if (this.stallTimer) clearTimeout(this.stallTimer);
      if (this.fillHandle !== null) cancelAnimationFrame(this.fillHandle);
      this.cancelStage();
    });
  }

  /**
   * (Re)observe the scroll marker. Observing anew makes the browser report the
   * marker's current state at once, so a page that landed while the marker is
   * still in view chains straight into the next one. Skipped while a request
   * is running, after an error (no endless retry loop) and while the wall is
   * still painting its already-loaded rows chunk by chunk.
   */
  private observeSentinel(el: HTMLElement | null): void {
    this.observer?.disconnect();
    this.observer = null;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    this.observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        if (this.svc.loading() || this.svc.error() || !this.svc.hasMore()) return;
        if (this.renderLimit() < this.tiles().length) return;
        void this.svc.load();
      },
      { rootMargin: '0px 0px 900px 0px' },
    );
    this.observer.observe(el);
  }

  /**
   * Queue the next chunk of tiles for the next frame. Without frames to spread
   * the work over (a non-browser platform) there is nothing to gain from
   * staging it, so the whole list is rendered at once.
   */
  private scheduleFill(total: number): void {
    if (typeof requestAnimationFrame !== 'function') {
      this.renderLimit.set(total);
      return;
    }
    if (this.fillHandle !== null) return;
    this.fillHandle = requestAnimationFrame(() => {
      this.fillHandle = null;
      this.renderLimit.update((n) => n + RENDER_CHUNK);
    });
  }

  async ngOnInit(): Promise<void> {
    void this.svc.loadDesktopRelease();
    if (this.svc.wallpapers().length === 0) await this.svc.load(true);
    await this.openDeepLink();
  }

  /**
   * Plan and run the staged first load. Waits up to {@link STAGE_SAMMLUNG_WAIT_MS}
   * for the Sammlung when a signed-in reader's set is still being read, so the
   * second phase is not skipped just because its rows came in later.
   */
  private startStage(): void {
    this.stageArmed = false;
    if (this.svc.filter() !== 'all') return;
    if (!this.auth.isAuthenticated() || this.sammlung.loaded()) {
      this.runStage();
      return;
    }
    this.stagePending.set(true);
    let done = false;
    const go = (): void => {
      if (done) return;
      done = true;
      ref.destroy();
      if (this.stageWaitTimer) clearTimeout(this.stageWaitTimer);
      this.stageWaitTimer = null;
      this.stagePending.set(false);
      this.runStage();
    };
    const ref = effect(() => { if (this.sammlung.loaded()) untracked(go); }, { injector: this.injector });
    this.stageWaitTimer = setTimeout(go, STAGE_SAMMLUNG_WAIT_MS);
  }

  private runStage(): void {
    if (this.svc.filter() !== 'all') return;
    const plan = planStage(this.visibleTiles(), this.sammlung.gallery(), Date.now());
    if (!plan) return;
    this.stage.set(plan);
    this.stageTimer = setTimeout(() => {
      this.stageTimer = null;
      this.stage.set(null);
    }, plan.total);
  }

  private cancelStage(): void {
    this.stageArmed = false;
    if (this.stageTimer) clearTimeout(this.stageTimer);
    if (this.stageWaitTimer) clearTimeout(this.stageWaitTimer);
    this.stageTimer = this.stageWaitTimer = null;
    this.stage.set(null);
    this.stagePending.set(false);
  }

  /** The tile's entrance delay while the staged load plays, else null. */
  stageDelay(id: string): number | null {
    return this.stage()?.delays.get(id) ?? null;
  }

  /** Whether the tile belongs to an announced phase (Neu / Sammlung) and gets the accent mark. */
  stageMarked(id: string): boolean {
    return this.stage()?.marked.has(id) ?? false;
  }

  /** Start (or restart) the "no picture has arrived yet" deadline. */
  private armStallWatch(): void {
    if (this.stallTimer) return;
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      this.stallElapsed.set(true);
    }, IMAGE_STALL_MS);
  }

  /** Re-run the page request after a failed or timed-out load. */
  reload(): void {
    void this.svc.load(true);
  }

  /** Re-attempt one broken tile's preview. */
  retryTile(ev: Event, imageId: string): void {
    // The tile is an anchor to the CDN original — a retry must not follow it.
    ev.preventDefault();
    ev.stopPropagation();
    this.tileState.clearBroken([imageId]);
    this.tileState.bumpRetry([imageId]);
  }

  /** Re-attempt every preview that has not resolved yet (the stall notice's action). */
  retryImages(): void {
    const pending = this.svc
      .wallpapers()
      .map((w) => w.imageId)
      .filter((id) => !this.loaded().has(id));
    this.tileState.clearBroken();
    this.stallElapsed.set(false);
    this.tileState.bumpRetry(pending);
    this.armStallWatch();
  }

  /**
   * The retry fragment for an image, or '' on the first attempt. A fragment is
   * purely client-side, so it re-triggers the load without altering the request
   * a CDN (or a signed proxy url) actually receives.
   */
  private retrySuffix(imageId?: string): string {
    return this.tileState.retrySuffix(imageId);
  }

  /**
   * `?image=<id>` — a shared wallpaper link. The image is usually not on the
   * first page, so it is fetched by id rather than searched for in the grid.
   */
  private async openDeepLink(): Promise<void> {
    const id = this.route.snapshot.queryParamMap.get(DEEP_LINK_PARAM);
    if (!id) return;
    const known = this.svc.wallpapers().find((w) => w.imageId === id);
    const wallpaper = known ?? (await this.svc.loadOne(id));
    if (wallpaper) this.active.set(wallpaper);
  }

  /**
   * Plausible varied placeholder aspect ratio for tile `i`, cycled from a fixed
   * set. A ratio rather than a height so the placeholder is the size the image
   * will actually be in whatever column width the current breakpoint gives.
   */
  skelRatio(i: number): string {
    return SKEL_RATIOS[i % SKEL_RATIOS.length];
  }

  /**
   * Responsive `srcset` for a tile: light `post` (≤500w) + crisp `cover` (≤1140w),
   * derived from the stored `cover` preview url. Returns '' for urls that can't be
   * re-varianted (e.g. the signed RSI proxy) so the browser just uses `src`.
   */
  srcsetFor(previewUrl: string, imageId?: string): string {
    const suffix = this.retrySuffix(imageId);
    const post = rsiVariant(previewUrl, 'post');
    const cover = rsiVariant(previewUrl, 'cover');
    return post === cover ? '' : `${post}${suffix} 500w, ${cover}${suffix} 1140w`;
  }

  /** Light `post` variant used as the `src` fallback — the fast, mobile-first source. */
  lowResFor(previewUrl: string, imageId?: string): string {
    return `${rsiVariant(previewUrl, 'post')}${this.retrySuffix(imageId)}`;
  }

  /** `cover` variant (≤1140w) — the lightbox's phone-sized stand-in for the original. */
  previewFor(w: Wallpaper): string {
    return rsiVariant(w.previewUrl, 'cover');
  }

  /** Deep link that reopens this wallpaper's lightbox on our own site. */
  shareUrl(w: Wallpaper): string {
    const origin = typeof location !== 'undefined' ? location.origin : '';
    return `${origin}/verse/gallery?${DEEP_LINK_PARAM}=${encodeURIComponent(w.imageId)}`;
  }

  /**
   * Hand the wallpaper to the platform's own share sheet (Android/iOS) via the
   * Web Share API. Desktop browsers without it fall back to the clipboard, which
   * is confirmed inline — a silent copy reads as a dead button.
   */
  async share(w: Wallpaper, from: 'lightbox' | 'tile' = 'lightbox'): Promise<void> {
    const url = this.shareUrl(w);
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const hint = (key: string) => (from === 'tile' ? this.flashTileHint(key) : this.flashShareHint(key));
    if (nav?.share) {
      this.analytics.track('verse:starscape_share', { image_id: w.imageId, channel: 'native' });
      try {
        await nav.share({ title: w.title ?? 'Starscape', url });
      } catch {
        /* the user dismissed the sheet — not an error */
      }
      return;
    }
    const clipboard = nav?.clipboard;
    if (!clipboard?.writeText) {
      hint('starscape.share.failed');
      return;
    }
    try {
      await clipboard.writeText(url);
      this.analytics.track('verse:starscape_share', { image_id: w.imageId, channel: 'copy' });
      hint('starscape.share.copied');
    } catch {
      hint('starscape.share.failed');
    }
  }

  private flashTileHint(key: string): void {
    this.tileHint.set(key);
    if (this.tileHintTimer) clearTimeout(this.tileHintTimer);
    this.tileHintTimer = setTimeout(() => this.tileHint.set(null), 2600);
  }

  private flashShareHint(key: string): void {
    this.shareHint.set(key);
    if (this.shareHintTimer) clearTimeout(this.shareHintTimer);
    this.shareHintTimer = setTimeout(() => this.shareHint.set(null), SHARE_HINT_MS);
  }

  /**
   * Marks a preview decoded → fades it in and removes its skeleton. The element
   * comes along so its decoded shape can be remembered: that is what lets a
   * revisited tile reserve its exact box without a skeleton (see
   * {@link tileRatio}).
   */
  onLoad(id: string, img?: HTMLImageElement | null): void {
    this.tileState.markDecoded(id, img);
  }

  /**
   * Whether this tile is a NEW contact for this mount — what arms the one-shot
   * `sc-tile-lock` flash.
   *
   * A tile that had already decoded before we mounted is not: its element is
   * created with the class already on it, so on the way back from another tab
   * every previously seen tile would fire that box-shadow animation in the same
   * frame. A hundred simultaneous repaints is the very stutter this is meant to
   * remove; the flash belongs to an image ARRIVING, not to a page opening.
   */
  justLocked(id: string): boolean {
    return this.loaded().has(id) && !this.preDecoded.has(id);
  }

  /**
   * `aspect-ratio` for a tile's `<img>` — the shape it decoded to last time, or
   * null the first time we see it (there the skeleton reserves the box).
   *
   * Without it, dropping the skeleton for an already-decoded tile would leave a
   * zero-height `<img>` until the cache answers, and the wall would reflow tile
   * by tile on the way back in. A string, like {@link skelRatio}.
   */
  tileRatio(id: string): string | null {
    const ratio = this.tileState.ratioOf(id);
    return ratio === null ? null : String(ratio);
  }

  open(w: Wallpaper): void {
    if (this.inShell()) {
      this.overlayOrigin.fromList();
      void this.router.navigate(['/verse/gallery', w.imageId]);
      return;
    }
    this.active.set(w);
  }

  /**
   * Tile links to the original CDN image (d2171662). Only the plain left click is
   * ours (lightbox); middle click, Ctrl/⌘/Shift+click and the context menu keep
   * the browser's native "open in a new tab" behaviour.
   */
  onTileClick(ev: MouseEvent, w: Wallpaper): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.open(w);
  }

  /** Shell beta (on the gallery page): the tile is a real anchor to the image's own route; else the CDN original. */
  tileHref(w: Wallpaper): string {
    return this.inShell() ? `/verse/gallery/${encodeURIComponent(w.imageId)}` : w.sourceUrl;
  }

  inShell(): boolean {
    return this.shell() && this.embedded();
  }

  /** Anchors don't activate on Space the way the old <button> tile did. */
  onTileSpace(ev: Event, w: Wallpaper): void {
    ev.preventDefault();
    this.open(w);
  }

  /** The popup's view of a wallpaper: phones get the 1140w cover as stand-in. */
  lightboxImage(w: Wallpaper): LightboxImage {
    return { title: w.title, sourceUrl: w.sourceUrl, previewUrl: this.previewFor(w), articleUrl: w.articleUrl };
  }

  close(): void {
    this.active.set(null);
    this.shareHint.set(null);
  }

  onBroken(id: string): void {
    // Both `(error)` and the directive's `(failed)` watchdog land here — whichever
    // notices first wins, the other is a no-op. A tile that already painted is
    // never demoted to "broken".
    this.tileState.markBroken(id);
  }
}
