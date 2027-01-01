import { ModalInertService } from '../../shared/dialog/modal-inert.service';
import {
  ApplicationRef,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Injector,
  NgZone,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { claimRootAttr, setRootVar } from '../../core/root-var';
import { ScreenSpanService } from '../../core/screen-span';
import { PhoneLaneService } from '../lane/phone-lane';
import { onScrollTick } from '../../core/scroll-tick';
import { NgTemplateOutlet } from '@angular/common';
import { NavigationEnd, NavigationStart, Router, RouterLink, Scroll } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LayoutService } from '../../core/layout/layout.service';
import { OverlayRouteScrollService } from '../../core/overlay-route-scroll';
import { pageScrollY } from '../../core/page-scroll-y';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { isFeedbackPress } from '../../core/feedback-press.util';
import { SameRouteRefreshService } from '../../core/same-route-refresh.service';
import { isEditableTarget } from '../../codex/search/codex-search-hub.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { BrandLogoComponent, BrandNameComponent } from '../brand/brand.component';
import { FusionSearchComponent } from './fusion-search.component';
import { ShellChromeService, introBeatCss } from './shell-chrome.service';
import { snapTravelPx } from '../../shared/snap-travel';
import { STAGE_SLOT_MOVED } from './stage-hero.directive';
import { hqPageOfUrl } from '../../hq/hq-routes';
import {
  AREA_ENTRIES,
  BarMode,
  CODEX_SEGMENTS,
  CodexSegment,
  HideTracker,
  activeAreaOf,
  activeSegmentOf,
  TrailPart,
  barModeOf,
  foldTrail,
  trailOf,
  dockProgress,
  hidesOnScroll,
  isCodexToolPage,
  isMainHeaderPage,
  nextStageDocked,
  plateBackOf,
  routeMorphOf,
} from './fusion-bar.model';

/**
 * Morph durations (ms) of "Gleiche Leiste", from the concept's r8 keyframes
 * (10 s loop): docking 22 → 38 % = 1.6 s, undocking 82 → 96 % = 1.4 s.
 */
export const DOCK_MORPH_MS = 1600;
export const UNDOCK_MORPH_MS = 1400;
const DOCK_EASE = 'cubic-bezier(0.55, 0, 0.2, 1)';
/** Stage entrance, concept r8 (8 s loop): fly 0–16 %, bloom to 30 %, trace settled at 38 % = 3.04 s. */
export const ENTER_MS = 3100;
/** The menu switch's light head (r1 mock-sw-head, 5 s loop): in by 5.9 %, sweeps to 32 %, gone at 34 %. */
export const SWEEP_MS = 1700;
/** Longest wait for the router's scroll reset after a route change before the state settles anyway. */
const NAV_SETTLE_MS = 400;
/** A resize-driven height publish waits until the bar/body size has stood still this long. */
const PUBLISH_SETTLE_MS = 140;
/** Tokens shown inside the search field before the rest folds into "+n". */
const MAX_TOKENS = 3;

/**
 * The subheader of the beta shell (concept 2026-10-28 header/subheader, round 8
 * design d2 "Satinkante"): ONE 60px bar in the page frame's width.
 *
 * Main pages (`isMainHeaderPage`: Verse, Codex, HQ, admin hub): the bar's search
 * field stands centred in the scene on the page's stage slot (`[scStageSearch]`)
 * — mode `stage`, only the field. Past `STAGE_DOCK_PX` of scroll the SAME
 * element flies up and widens into the docked subheader (mode `docked`, played
 * once per crossing via FLIP, reversed on the way back); the cinematic header
 * compresses into it — its logo glides onto the bar's logo slot.
 *
 * Other pages: docked from the start (`content` slides away on scroll, `tool` and
 * `hub` stay). Content of the docked bar: logo slot · plate (category + "◂ origin",
 * the full path on hover) · divider · search · Strg K. Codex tool pages add the
 * kind switch, active filters as tokens in the field, the hit count and the
 * Filter button; the filter panel hangs from the bar in the same skin.
 *
 * Phones (≤ 720px): the bar docks at the bottom under the thumb (above
 * `--sc-float-bottom`, clear of the feedback launcher's lane); the route line
 * (category + ◂ back) sits alone at the top.
 *
 * The account menu is the shell's own, projected as `[barAccount]` where no
 * main header carries it.
 */
@Component({
  selector: 'sc-fusion-bar',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, ScTooltipDirective, FusionSearchComponent, BrandLogoComponent, BrandNameComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'data-feedback-area': 'feedbackCapture.area.bar',
    '[attr.data-mode]': 'mode()',
    '[class.hidden]': 'hidden()',
    '[class.searching]': 'searchOpen()',
    '[class.morph]': 'morphing()',
    '[class.condense]': 'mainPage()',
    '[class.condensing]': 'condensing()',
    '[class.settled]': 'chrome.dockFull()',
    '[class.entering]': 'entering()',
    '[class.hero-intro]': 'heroIntro()',
    '[class.intro-hold]': 'introHold()',
    '[class.intro-hidden]': 'introHidden()',
    '[style.--sc-intro-k]': 'introK()',
    '[style.--sc-intro-search-at]': 'introSearchAt()',
    '[class.placed]': 'placed()',
    '[class.public]': "variant() === 'public'",
    '[class.phone]': 'phone()',
    '[class.snap]': 'chrome.snap()',
    '[class.switching]': 'switching()',
    '[class.tools]': '!!toolbar() || !!segment()',
    '[class.autofocused]': 'autofocused()',
    '(focusin)': 'reveal()',
    '(focusout)': 'autofocused.set(false)',
    '(keydown)': 'onBarInteract()',
    '(pointerdown)': 'onBarInteract()',
  },
  template: `
    @if (searchOpen() && !phone()) {
      <!-- Schwebende Karte: the page behind the open search dims softly. -->
      <span class="scrim" aria-hidden="true"></span>
    }
    <div class="cap" [class.open]="panelShown()">
      <span class="skin" aria-hidden="true"></span>
      <span class="trace" aria-hidden="true"></span>
      <span class="capline" aria-hidden="true"></span>
      <!-- Menu switch main → main: a white light head sweeps along the bar (concept r1 d1-s2). -->
      <span class="head" aria-hidden="true"></span>
      @if (mode() === 'stage') {
        <span class="bloom" aria-hidden="true"></span>
        @if (heroIntro()) {
          <!-- Hub intro: ignite glow + light sheen inside the field (the slot is under the bar). -->
          <span class="ifx" aria-hidden="true"></span>
        }
        <!-- Stage entrance: three echo frames trail the depth fly-in (concept r8 secho). -->
        <span class="echo" aria-hidden="true"></span><span class="echo e2" aria-hidden="true"></span><span class="echo e3" aria-hidden="true"></span>
      }

      @if (variant() === 'public') {
        <a class="brand" routerLink="/" [attr.aria-label]="'nav.brandAria' | translate">
          <sc-brand-logo />
          <sc-brand-name class="title" channel="inline" />
        </a>
        <span class="spacer"></span>
        <a class="home-link" routerLink="/">{{ 'nav.backToHome' | translate }}</a>
      } @else {
        <!-- Logo slot, plate and divider stay mounted while staged (collapsed to zero
             width, inert), so docking can grow them — plate 0 → 170 px, logo slot
             0 → 44 px — instead of popping them in. -->
          <a class="blogo" routerLink="/verse" [attr.aria-label]="'nav.brandAria' | translate"
             [attr.inert]="mode() === 'stage' ? '' : null"
             [scTooltip]="'nav.brandAria' | translate" scTooltipTier="label" (click)="onNav($event, '/verse')">
            <sc-brand-logo />
          </a>
          <div class="plate" [attr.inert]="mode() === 'stage' ? '' : null">
            <!-- Brandcrumb: the brand's name on line 1, the path below it. No second "Verse". -->
            <sc-brand-name class="cat" channel="inline" />
            @if (trail().length || kindSwitch()) {
              <nav #trailNav class="trail" [attr.aria-label]="'pageHeader.crumbsAria' | translate"
                   [scTooltip]="trailFolded() ? trailText() : null" scTooltipTier="label">
                <ol>
                  @for (c of trail(); track $index) {
                    <li [class.fold]="c.fold" [class.ks]="$last && kindSwitch() === 'replace'">
                      @if (c.fold) {
                        <span aria-hidden="true">…</span><span class="sr-only">{{ trailText() }}</span>
                      } @else if ($last && kindSwitch() === 'replace') {
                        <ng-container [ngTemplateOutlet]="kindSwitchTpl" />
                      } @else if (c.link) {
                        <a [routerLink]="$any(c.link)" [queryParams]="$any(c.queryParams) ?? null" [fragment]="c.fragment ?? undefined">{{ c.label ?? (c.labelKey! | translate: (c.labelParams ?? undefined)) }}</a>
                      } @else {
                        <span class="here" [attr.aria-current]="$last ? 'page' : null">{{ c.label ?? (c.labelKey! | translate: (c.labelParams ?? undefined)) }}</span>
                      }
                    </li>
                  }
                  @if (kindSwitch() === 'append') {
                    <li class="ks"><ng-container [ngTemplateOutlet]="kindSwitchTpl" /></li>
                  }
                </ol>
              </nav>
              <ol #trailMeasure class="trail-measure" aria-hidden="true">
                @for (c of fullTrail(); track $index) {
                  <li [class.ks]="$last && kindSwitch() === 'replace'">{{ c.label ?? (c.labelKey! | translate: (c.labelParams ?? undefined)) }}</li>
                }
                @if (kindSwitch() === 'append' && segment(); as seg) {
                  <li class="ks">{{ seg.labelKey | translate }}</li>
                }
              </ol>
            }
          </div>
          <span class="div" aria-hidden="true"></span>

          <!-- Codex tool pages: the kind switch is the path's last step ("Codex › Schiffe ▾"), so the
               field starts and ends at the same spot on every page (no pill that pushes it). -->
          <ng-template #kindSwitchTpl>
            @if (segment(); as seg) {
              <button type="button" class="kindsw" [attr.aria-expanded]="panelOpen()" aria-controls="sc-bar-panel"
                      [attr.aria-label]="'fusionBar.kindSwitch' | translate: { kind: (seg.labelKey | translate) }"
                      (click)="togglePanel()">
                <span class="ks-label">{{ seg.labelKey | translate }}</span>
                @if (kindTotal() !== null) { <i>{{ kindTotal() }}</i> }
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"
                     stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
            }
          </ng-template>

        <sc-fusion-search class="search" [placement]="phone() && mode() !== 'stage' ? 'bottom' : 'top'"
                          [compact]="mode() === 'tool'"
                          [demo]="mode() === 'stage'" (openChange)="onSearchOpen($event)">
          @if (mode() !== 'stage' && tokens().length) {
            <span fsLeading class="toks">
              @for (t of shownTokens(); track t.id) {
                <!-- Short chip: the value only ("Aegis"); the facet's name is its tooltip. -->
                <span class="tok" [scTooltip]="t.labelKey | translate" scTooltipTier="label">
                  <span class="tok-v">{{ t.value ?? (t.labelKey | translate) }}</span>
                  <button type="button" class="tok-x" (click)="t.remove()"
                          [attr.aria-label]="'fusionBar.removeFilter' | translate: { name: (t.labelKey | translate) }"
                          [scTooltip]="'fusionBar.removeFilter' | translate: { name: (t.labelKey | translate) }" scTooltipTier="label">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
                      <line x1="7" y1="7" x2="17" y2="17" /><line x1="17" y1="7" x2="7" y2="17" />
                    </svg>
                  </button>
                </span>
              }
              @if (moreTokens() > 0) {
                <button type="button" class="tok more" (click)="togglePanel(true)"
                        [attr.aria-label]="'fusionBar.moreFilters' | translate: { count: moreTokens() }">+{{ moreTokens() }}</button>
              }
            </span>
          }
          <!-- The list's hit count sits inside the field's right end, so it never narrows the field. -->
          @if (mode() !== 'stage' && hitCount() !== null) {
            <span fsTrailing class="count" aria-live="polite">{{ 'fusionBar.hits' | translate: { count: hitCount() } }}</span>
          }
        </sc-fusion-search>

        @if (mode() !== 'stage') {
          <!-- Codex tool pages have no toolbar, only the kind switch + panel; on a phone the kind
               switch is hidden (the panel's kind row replaces it), so the filter button is the
               ONLY way to the panel there (found in a real phone viewport, d-filter). -->
          @if (toolbar() || (segments() && phone())) {
            <button type="button" class="fbtn" [class.on]="panelOpen()" [attr.aria-expanded]="panelOpen()"
                    [attr.aria-label]="('fusionBar.filters' | translate) + (tokens().length ? ' ' + tokens().length : '')"
                    aria-controls="sc-bar-panel" (click)="togglePanel()">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" />
              </svg>
              <span class="fb-label">{{ 'fusionBar.filters' | translate }}</span>
              @if (tokens().length) { <i>{{ tokens().length }}</i> }
            </button>
          }
          <!-- The account sits at the bar's far end on pages without the main header; on a
               docked main page it fades out with the header (concept r7/r8), on phones it
               moves to the top route line. -->
          <div class="account" [class.pending]="accountPending()" [attr.inert]="accountPending() && !phone() ? '' : null"><ng-content select="[barAccount]" /></div>
        }
      }
    </div>

    @if (panelShown()) {
      <div class="fpanel" id="sc-bar-panel" role="region" [attr.aria-label]="'fusionBar.filters' | translate">
        <span class="skin" aria-hidden="true"></span>
        @if (segments(); as segs) {
          <nav class="kindrow" [attr.aria-label]="'codex.categoriesAria' | translate">
            @for (s of segs; track s.id) {
              <a class="kind" [routerLink]="s.link" [queryParams]="s.queryParams" [class.active]="segment()?.id === s.id"
                 [attr.aria-current]="segment()?.id === s.id ? 'page' : null">{{ s.labelKey | translate }}</a>
            }
          </nav>
        }
        @if (facets().length) {
          <!-- The concept's filter columns (r8 d2-s4): one column of checkboxes per facet. -->
          <div class="fgrid">
            @for (f of facets(); track f.id) {
              <fieldset class="fcol">
                <legend class="fh">{{ f.labelKey | translate }}</legend>
                <div class="fopts">
                  @for (o of f.options; track o.value) {
                    <label class="fopt" [class.on]="f.selected === o.value">
                      <input type="checkbox" [checked]="f.selected === o.value"
                             (change)="f.set($any($event.target).checked ? o.value : null)" />
                      <span>{{ o.label ?? (o.labelKey! | translate) }}</span>
                    </label>
                  }
                </div>
              </fieldset>
            }
          </div>
          @if (filters()?.extra; as extra) {
            <div class="fextra"><ng-container [ngTemplateOutlet]="extra" /></div>
          }
        } @else if (toolbar()) {
          <div class="fcols"><ng-container [ngTemplateOutlet]="toolbar()" /></div>
        }
        @if (filters(); as f) {
          <div class="ffoot">
            <span>
              @if (f.count !== null) { {{ 'fusionBar.hits' | translate: { count: f.count } }} }
            </span>
            @if (f.tokens.length) {
              <button type="button" class="freset" (click)="f.reset()">{{ 'codex.filters.reset' | translate }}</button>
            }
          </div>
        }
      </div>
    }

    @if (phone() && variant() === 'app' && mode() !== 'stage') {
      <!-- Phone: the route line alone at the top; the bar itself sits at the thumb. -->
      <div class="route">
        <!-- The logo stays on top with the route (S3); the thumb bar carries search and filters only. -->
        <a class="rlogo" routerLink="/verse" [attr.aria-label]="'nav.brandAria' | translate" (click)="onNav($event, '/verse')">
          <sc-brand-logo />
        </a>
        @if (trailLast(); as last) {
          <span class="cat">{{ last.label ?? (last.labelKey! | translate: (last.labelParams ?? undefined)) }}</span>
        } @else {
          <span class="cat">{{ areaLabelKey() | translate }}</span>
        }
      </div>
    }
  `,
  styleUrls: ['./fusion-bar.component.scss', './fusion-bar.adapt.scss'],
})
export class FusionBarComponent {
  private readonly router = inject(Router);
  private readonly modalInert = inject(ModalInertService);
  private readonly lane = inject(PhoneLaneService);
  private readonly screenSpan = inject(ScreenSpanService);
  private readonly layout = inject(LayoutService);
  readonly chrome = inject(ShellChromeService);
  private readonly appRef = inject(ApplicationRef);
  private readonly routeScroll = inject(OverlayRouteScrollService);
  private readonly sameRoute = inject(SameRouteRefreshService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);

  /** `app` (shell) or `public` (public layout: brand + way home, no search, no account). */
  readonly variant = input<'app' | 'public'>('app');

  private readonly url = signal(this.router.url);
  readonly searchOpen = signal(false);
  readonly panelOpen = signal(false);
  readonly hidden = signal(false);
  readonly morphing = signal(false);
  readonly entering = signal(false);
  /** The hub's title sequence runs: the staged field hides until 2.3 s and ignites in step with it. */
  readonly heroIntro = computed(() => this.chrome.heroIntro() !== null && this.mode() === 'stage');
  /** The entrance is announced but not started yet: the field's animation stands at its hidden first frame. */
  readonly introHold = computed(() => this.chrome.heroIntro()?.hold === true);
  /**
   * A full entrance is ahead or running while the bar is not (yet) on the
   * stage — at boot the hub's search slot does not exist yet, and the bar
   * showed as a plain field, only to vanish when the entrance started and
   * ignite again later (owner feedback 2026-11-04). It stays out of sight
   * until it stands on the stage, where its own entrance takes over.
   */
  readonly introHidden = computed(() => {
    const h = this.chrome.heroIntro();
    return !!h && h.full && (h.hold === true || this.mode() !== 'stage');
  });
  readonly introK = computed(() => this.chrome.heroIntro()?.k ?? 1);
  /** The search field's own ignite beat (null = 2.3 s * k). */
  readonly introSearchAt = computed(() => introBeatCss(this.chrome.heroIntro()?.searchAtMs));
  /** Main page scrolled past the threshold: the staged field docked as the subheader. */
  readonly docked = signal(false);
  /** Mid-condense (0 < progress < 1): the cap travels between the stage slot and the docked bar. */
  readonly condensing = signal(false);
  /** On a main page the bar's account waits (invisible) until the header's copy has glided in. */
  readonly accountPending = computed(() => this.mainPage() && this.mode() === 'docked' && !this.chrome.dockFull());
  /** The staged field stands on its slot (position measured). */
  readonly placed = signal(false);
  /** A phone in portrait (the bar stands at the bottom). A phone on its side is compact: the bar is a top overlay then, like the desktop's. */
  readonly phone = signal(isBottomBar());

  readonly mainPage = computed(() => this.variant() === 'app' && isMainHeaderPage(this.url()));
  readonly mode = computed<BarMode>(() => {
    if (this.mainPage()) return this.docked() ? 'docked' : 'stage';
    return barModeOf(this.layout.layout(), 'none');
  });
  readonly crumbs = this.chrome.crumbs;
  readonly toolbar = this.chrome.toolbar;
  readonly filters = this.chrome.filters;

  private readonly areaEntry = computed(() => {
    const id = activeAreaOf(this.url(), false);
    return AREA_ENTRIES.find((a) => a.id === id) ?? null;
  });
  readonly areaLabelKey = computed(() => this.areaEntry()?.labelKey ?? 'fusionBar.home');
  /** "◂ <origin>": the page header's last crumb (NavOriginService decides where it leads), else the area root. */
  readonly back = computed(() => plateBackOf(this.crumbs()?.crumbs, this.url(), this.areaEntry()));
  private readonly translate = inject(TranslateService);
  private readonly lang = toSignal(this.translate.onLangChange, { initialValue: null });
  /** The full path from the area root to this page (the brandcrumb's source). */
  readonly fullTrail = computed<readonly TrailPart[]>(() =>
    trailOf(this.crumbs()?.crumbs, this.crumbs()?.title, this.areaEntry()),
  );
  /**
   * The whole path does not fit the plate (measured, {@link measureTrail}): the
   * middle folds to "…" — always the first and the last part, never a cut-off middle.
   */
  readonly trailTight = signal(false);
  /** What the second line shows: the whole path, or first · "…" · last when it does not fit. */
  readonly trail = computed(() => (this.trailTight() ? foldTrail(this.fullTrail(), 2) : [...this.fullTrail()]));
  private readonly trailNav = viewChild<ElementRef<HTMLElement>>('trailNav');
  private readonly trailMeasure = viewChild<ElementRef<HTMLElement>>('trailMeasure');
  private readonly searchCmp = viewChild(FusionSearchComponent);
  /** The field got its focus from the load autofocus and was not touched since. */
  readonly autofocused = signal(false);
  // A 3-part path folds to 3 entries too (first · … · last): the fold marker decides, not the count.
  readonly trailFolded = computed(() => this.trail().some((p) => p.fold));
  /** "Verse › Galerie › Bild", translated: the folded path's tooltip and screen-reader text. */
  readonly trailText = computed(() => {
    this.lang();
    return this.fullTrail()
      .map((c) => c.label ?? (c.labelKey ? this.translate.instant(c.labelKey, c.labelParams ?? undefined) : ''))
      .join(' › ');
  });
  /** Phone: only the current page's name. */
  readonly trailLast = computed(() => this.fullTrail().at(-1) ?? null);

  /** Codex kinds: on the Codex tool pages (index, FPS, upcoming, keybinds) the kind switch + panel row. */
  readonly segments = computed<readonly CodexSegment[] | null>(() =>
    this.variant() === 'app' && isCodexToolPage(this.url()) ? CODEX_SEGMENTS : null,
  );
  readonly segment = computed<CodexSegment | null>(() => {
    if (!this.segments()) return null;
    const id = activeSegmentOf(this.url());
    return CODEX_SEGMENTS.find((s) => s.id === id) ?? null;
  });
  /**
   * Where the kind switch sits in the path: in place of the current page's own step
   * ("Codex › Kommend" → "Codex › Kommend ▾"), or after a path that names only the
   * area ("Codex" → "Codex › FPS ▾"); null off the Codex tool pages.
   */
  readonly kindSwitch = computed<'replace' | 'append' | null>(() => {
    if (!this.segment()) return null;
    const trail = this.fullTrail();
    const last = trail.at(-1);
    return trail.length > 1 && last && !last.link ? 'replace' : 'append';
  });
  readonly kindTotal = computed(() => this.filters()?.kindTotal ?? null);
  readonly hitCount = computed(() => this.filters()?.count ?? null);
  readonly tokens = computed(() => this.filters()?.tokens ?? []);
  readonly facets = computed(() => this.filters()?.facets ?? []);
  /** Main → main menu switch in flight: the light head sweeps the bar. */
  readonly switching = signal(false);
  private switchTimer: ReturnType<typeof setTimeout> | null = null;
  readonly shownTokens = computed(() => this.tokens().slice(0, MAX_TOKENS));
  readonly moreTokens = computed(() => Math.max(0, this.tokens().length - MAX_TOKENS));
  readonly panelShown = computed(
    () => this.panelOpen() && this.mode() !== 'stage' && !this.searchOpen() && (!!this.toolbar() || !!this.segments()),
  );

  private readonly tracker = new HideTracker();
  private morphTimer: ReturnType<typeof setTimeout> | null = null;
  private enterTimer: ReturnType<typeof setTimeout> | null = null;
  private placeFrame = 0;
  private anchorRo: ResizeObserver | null = null;
  private barH = readBarHeight();
  /** The stage entrance waits for the field's first placement on the new page. */
  private enterOnPlace = false;
  /** A route change is settling (until the router's scroll reset): scroll crossings only snap. */
  private navQuiet = false;
  private quietTimer: ReturnType<typeof setTimeout> | null = null;
  private snapFrame = 0;
  /** The main ↔ subpage morph, waiting for the router's scroll reset. */
  private pendingFlip: (() => void) | null = null;

  constructor() {
    // The field's ignite counts from the moment the hub starts its sequence, the same clock as
    // the header's beat. Its animation may already exist from the announced (held) entrance or
    // from an earlier mount of the stage slot, and a running CSS animation keeps its own start
    // when only its delay changes - the search grew ~0.4 s off its 3.5 s beat (QA E2).
    // The field's ignite counts from the hub's clock: the menu switch's from the click (the hub
    // passes searchAtMs relative to it), the entrance's from the hub's first painted frame, which
    // the hub reports once its own build animations have started (setIntroClock). Aligned to the
    // startHeroIntro call instead, the field rose ~0.2 s ahead of the title and header, because the
    // hub's heavy first render lies between the two (QA E2). A running CSS animation keeps its own
    // start when only its delay changes, so the start is set here, never left to the style change.
    const align = (at: number | null): void => {
      const el = this.host.nativeElement as HTMLElement;
      for (const a of el.getAnimations({ subtree: true })) {
        if (typeof CSSAnimation === 'undefined' || !(a instanceof CSSAnimation) || !/(^|_)(fi-|sub-trace)/.test(a.animationName)) continue;
        if (at !== null && a.playState !== 'paused') a.startTime = at;
        else a.currentTime = 0;
      }
    };
    effect(() => {
      const h = this.chrome.heroIntro();
      if (!h || h.hold) return;
      untracked(() => afterNextRender(() => align(this.chrome.introStartedAt), { injector: this.injector }));
    });
    effect(() => {
      const at = this.chrome.introClock();
      const h = this.chrome.heroIntro();
      if (at === null || !h || h.hold) return;
      untracked(() => afterNextRender(() => align(at), { injector: this.injector }));
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      // The menu switch's beats count from here (verse hub, QA E4).
      if (e instanceof NavigationStart) this.chrome.markNavStart();
      if (e instanceof Scroll) {
        // The router's scroll reset has been applied: the route change is settled.
        this.runPendingFlip();
        this.settleNav();
        this.trackPlacement();
        return;
      }
      if (e instanceof NavigationStart) {
        if (this.mainPage() && isMainHeaderPage(e.url) && pathOf(e.url) !== pathOf(this.url())) this.sweep();
        return;
      }
      if (!(e instanceof NavigationEnd)) return;
      const wasMain = this.mainPage();
      const wasDocked = this.docked();
      const cap = this.capEl();
      const first = cap && (!wasMain || wasDocked || this.placed()) ? cap.getBoundingClientRect() : null;
      this.url.set(e.urlAfterRedirects);
      // Main → main: the new page starts at its top, the condense jumps back silently.
      if (wasMain && this.variant() === 'app' && isMainHeaderPage(e.urlAfterRedirects)) {
        this.condensing.set(false);
        this.chrome.setDockProgress(0);
      }
      this.setHidden(false);
      const y = typeof window === 'undefined' ? 0 : window.scrollY;
      this.tracker.reset(y);
      if (!this.segments()) this.panelOpen.set(false);
      this.beginNavQuiet();
      const morph = this.variant() === 'app' ? routeMorphOf(wasMain, this.mainPage()) : null;
      const travels = morph === 'undock' && !!first && first.width > 0;
      // Main → main at the top: the field stays exactly where it stands (every main page
      // puts its slot at the same spot, StageHeroDirective) — only its placeholder changes.
      const stays = wasMain && this.mainPage() && !wasDocked;
      // A main page starts staged: the router resets the scroll to its top right after this event.
      this.docked.set(false);
      if (this.mainPage() && !stays && !travels) this.placed.set(false);
      // Arrival on a main page: the depth fly-in plays once the field stands on its slot (it is
      // invisible until then), unless the bar travels down into the stage (undock).
      // The depth fly-in belongs to the arrival on the app's main pages, never to a switch.
      this.enterOnPlace = this.mainPage() && !wasMain && !travels;
      afterNextRender(() => this.autofocusSearch(), { injector: this.injector });
      if (this.mainPage() && travels) this.pulse('morph');
      if ((morph === 'dock' || morph === 'undock') && first && first.width > 0) {
        // Main → subpage after docking: the header is already compressed, only the bar moves.
        this.queueRouteMorph(morph, first);
      }
    });

    effect(() => {
      const m = this.mode();
      const main = this.mainPage();
      // A page that pins the bar (codex classic view) brings a slid-away bar back at once.
      const pinned = this.chrome.barPinned();
      untracked(() => {
        this.chrome.setStageSearch(main ? (m === 'docked' ? 'docked' : 'stage') : 'none');
        if (!hidesOnScroll(m) || pinned) this.setHidden(false);
        // A scroll-linked condense just began (stage -> docked on the first scroll frame): the new
        // height on <html> restyles the whole document, in the very frame the morph starts (the
        // stutter at the subheader transition). Nothing hangs off it while the cap travels; it is
        // published the frame after the morph lands or turns back (condense).
        if (this.condensing()) this.publishAfterCondense = true;
        else this.publishHeight();
      });
    });

    // Staged or not on <html> for the phone rules (html[data-sc-bar], never html:has(sc-fusion-bar…)).
    // Coarse on purpose: every flip restyles the document, the hero's dock fade reads the
    // hero's own attributes (StageHeroDirective).
    effect(() => claimRootAttr('data-sc-bar', this, this.mode() === 'stage' ? 'stage' : 'bar'));
    // One publish when the last modal closes (no polling timer while it is open).
    effect(() => {
      if (this.modalInert.openCount() > 0) return;
      untracked(() => { if (this.publishWhenModalClosed) this.publishHeight(); });
    });

    // The stage slot comes and goes with the page: track it and stand on it.
    effect(() => {
      const anchor = this.chrome.stageAnchor();
      const staged = this.mode() === 'stage';
      untracked(() => {
        this.anchorRo?.disconnect();
        this.anchorRo = null;
        if (!staged) {
          this.placed.set(false);
          return;
        }
        // Between two main pages the old slot is gone before the new one mounts: the
        // field keeps standing where it was (same spot on every main page).
        if (!anchor) return;
        if (typeof ResizeObserver !== 'undefined') {
          this.anchorRo = new ResizeObserver(() => this.schedulePlace());
          this.anchorRo.observe(anchor);
        }
        this.schedulePlace();
      });
    });

    // The trail's room and the whole path's width: refold whenever either changes
    // (bar resize, another page's path, a language switch).
    effect((onCleanup) => {
      const nav = this.trailNav()?.nativeElement;
      const measure = this.trailMeasure()?.nativeElement;
      if (!nav || !measure || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => this.measureTrail());
      ro.observe(nav);
      ro.observe(measure);
      untracked(() => this.measureTrail());
      onCleanup(() => ro.disconnect());
    });

    this.enterOnPlace = this.mainPage();
    afterNextRender(
      () => {
        const unregister = this.chrome.registerDockTarget(this.host.nativeElement as HTMLElement);
        this.injector.get(DestroyRef).onDestroy(unregister);
        this.zone.runOutsideAngular(() => this.listen());
        this.autofocusSearch();
      },
      { injector: this.injector },
    );
    inject(DestroyRef).onDestroy(() => {
      if (this.morphTimer) clearTimeout(this.morphTimer);
      if (this.quietTimer) clearTimeout(this.quietTimer);
      if (this.publishTimer) clearTimeout(this.publishTimer);
      this.pendingFlip = null;
      this.chrome.setSnap(false);
      if (this.enterTimer) clearTimeout(this.enterTimer);
      if (this.switchTimer) clearTimeout(this.switchTimer);
      if (typeof cancelAnimationFrame === 'function') {
        if (this.snapFrame) cancelAnimationFrame(this.snapFrame);
        if (this.trackFrame) cancelAnimationFrame(this.trackFrame);
        if (this.placeFrame) cancelAnimationFrame(this.placeFrame);
        if (this.measureFrame) cancelAnimationFrame(this.measureFrame);
      }
      this.anchorRo?.disconnect();
      this.chrome.setBarHidden(false);
      this.chrome.setStageSearch('none');
      claimRootAttr('data-sc-bar', this, null);
      this.lane.setShellBar(0);
      if (typeof document !== 'undefined') {
        document.documentElement.style.removeProperty('--sc-topbar-h');
        document.documentElement.style.removeProperty('--sc-bar-stack-h');
        document.documentElement.style.removeProperty('--sc-route-h');
      }
    });
  }

  private listen(): void {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      const phone = isBottomBar();
      if (phone !== this.phone()) this.zone.run(() => this.phone.set(phone));
      this.barH = readBarHeight();
      this.condenseGeo = null;
      this.publishHeight();
      this.schedulePlace();
    };
    // Scroll-linked: one progress update per frame, on the app's shared scroll tick.
    const offScroll = onScrollTick(() => this.onScroll(pageScrollY()));
    // The stack grows with the panel; the page above the slot can reflow — keep both true.
    const ro =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            this.condenseGeo = null;
            this.scheduleMeasure();
          });
    ro?.observe(this.host.nativeElement as HTMLElement);
    ro?.observe(document.body);
    window.addEventListener('resize', onResize, { passive: true });
    // A main page's hero re-aligned its slot (late data around it): stand on it again.
    const onSlotMoved = () => {
      this.condenseGeo = null;
      this.schedulePlace();
    };
    window.addEventListener(STAGE_SLOT_MOVED, onSlotMoved);
    // A page took the bottom of the phone (or gave it back): the bar changes sides.
    const mo = typeof MutationObserver === 'function' ? new MutationObserver(onResize) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-sc-bar-off'] });
    this.publishHeight();
    this.onScroll(pageScrollY());
    this.injector.get(DestroyRef).onDestroy(() => {
      offScroll();
      window.removeEventListener('resize', onResize);
      window.removeEventListener(STAGE_SLOT_MOVED, onSlotMoved);
      ro?.disconnect();
      mo?.disconnect();
    });
  }

  /** Scroll feed: the main page's dock state machine, the content page's hide/reveal. */
  onScroll(y: number): void {
    if (this.mainPage()) {
      // While a route change settles the scroll belongs to the router (old offset, then its
      // reset): it never docks or undocks the bar — that would cut into the route morph.
      if (this.navQuiet || this.pendingFlip) {
        this.tracker.reset(y);
        return;
      }
      if (!this.searchOpen()) this.condense(reducedMotion() ? (nextStageDocked(this.docked(), y) ? 1 : 0) : dockProgress(y, snapTravelPx()));
      this.tracker.reset(y);
      return;
    }
    if (hidesOnScroll(this.mode()) && !this.chrome.barPinned() && !this.searchOpen() && !this.panelOpen()) {
      const next = this.tracker.update(y, this.barH);
      if (next !== this.hidden()) this.zone.run(() => this.setHidden(next));
    } else {
      this.tracker.reset(y);
    }
  }

  /**
   * Scroll-linked condense: progress `p` (0 = staged, 1 = docked) decides the
   * mode at its ends and, in between, how far the cap has travelled from the
   * stage slot to the docked bar (CSS reads `--sc-dock-p`, the translation is
   * measured here). Crossing 0 or 1 renders the mode synchronously.
   */
  private condense(p: number): void {
    const dockedNow = p > 0;
    const mid = p > 0 && p < 1;
    const restoring = this.navQuiet || this.routeScroll.restoring;
    if (restoring) this.snap();
    // Stage geometry first: the cap's width and travel are measured against the slot.
    // Fresh geometry for every morph; inside one, the cached rects plus scrollY are enough.
    if (!mid) this.condenseGeo = null;
    else this.measureCondense();
    if (dockedNow !== this.docked() || mid !== this.condensing()) {
      const wasFull = this.chrome.dockProgress === 1;
      this.zone.run(() => {
        this.condensing.set(mid);
        this.docked.set(dockedNow);
        if (dockedNow) this.panelOpen.set(false);
        if (p >= 1 && !wasFull && !restoring) this.pulse('morph');
      });
      this.flush();
      // The state classes just changed the cap: measure the morph's geometry after them.
      this.condenseGeo = null;
      if (mid) this.measureCondense();
      // Back on the stage from a scroll: the slot stands where it stood before the morph, so the field's
      // place is already right; it is checked in the next frame instead of forcing a layout of the
      // just-flipped state here. A restore (route change, reload) places it at once.
      else if (!dockedNow) {
        if (restoring) this.placeStage(true);
        else this.schedulePlace();
      }
      if (!mid && this.publishAfterCondense) {
        this.publishAfterCondense = false;
        // Its reads at the start of the next frame (layout clean), its write rendered in that frame.
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => this.publishHeight());
        else this.publishHeight();
      }
    }
    this.chrome.setDockProgress(p);
  }

  /**
   * The geometry the condense frames need, measured once per morph (and again on resize,
   * a moved slot or a reflow) instead of every scroll frame: the slot's page position and
   * the cap's untransformed offsets do not change while the page only scrolls.
   */
  private condenseGeo: {
    anchor: Element;
    w: number;
    cx: number;
    slotDocTop: number;
    dockedCx: number;
    dockedTop: number;
    fixed: boolean;
    lead: number;
  } | null = null;

  /** The stage slot's width and the cap's offset from its docked rect, as CSS vars for the in-between frames. */
  private measureCondense(): void {
    const anchor = this.chrome.stageAnchor();
    const el = this.host.nativeElement as HTMLElement;
    const cap = this.capEl();
    if (!anchor || !anchor.isConnected || !cap) {
      this.condenseGeo = null;
      setVar(el, '--_dx', '0px');
      setVar(el, '--_dy', '0px');
      return;
    }
    const y = window.scrollY;
    let c = this.condenseGeo;
    if (!c || c.anchor !== anchor) {
      const a = anchor.getBoundingClientRect();
      const h = el.getBoundingClientRect();
      const fixed = getComputedStyle(el).position === 'fixed';
      // offsetLeft/Top ignore the cap's own transform: where the docked bar would stand.
      const search = cap.querySelector<HTMLElement>(':scope > .search');
      const first = cap.querySelector<HTMLElement>(':scope > .blogo');
      c = this.condenseGeo = {
        anchor,
        w: Math.round(a.width),
        cx: a.left + a.width / 2,
        slotDocTop: a.top + y,
        dockedCx: h.left + cap.offsetLeft + cap.offsetWidth / 2,
        // A fixed bar stays put while the page scrolls; an in-flow one moves with it.
        dockedTop: h.top + cap.offsetTop + (fixed ? 0 : y),
        fixed,
        // How far the docked search starts right of the cap's first slot (logo, plate, divider): it
        // slides left by this while staged, so the cap's layout never changes during the morph.
        lead: search && first ? Math.max(0, Math.round(search.offsetLeft - first.offsetLeft)) : 0,
      };
    }
    setVar(el, '--_st-w', `${c.w}px`);
    setVar(el, '--_dx', `${Math.round(c.cx - c.dockedCx)}px`);
    // Over a whole snap step the slot scrolls out of view long before the morph lands: the
    // cap then starts where the slot stands at rest and travels in one straight line up into
    // the bar (rounds/05 d5-pb-scroll), instead of riding the slot off screen and coming back.
    const slotTop = snapTravelPx() ? c.slotDocTop : c.slotDocTop - y;
    const dockedTop = c.fixed ? c.dockedTop : c.dockedTop - y;
    setVar(el, '--_dy', `${Math.round(slotTop - dockedTop)}px`);
    setVar(el, '--_lead', `${c.lead}px`);
  }

  /** Transitions off for the next two frames (bar + header), so a state change jumps. */
  private snap(): void {
    this.chrome.setSnap(true);
    if (typeof requestAnimationFrame !== 'function') return;
    if (this.snapFrame) cancelAnimationFrame(this.snapFrame);
    this.snapFrame = requestAnimationFrame(() => {
      this.snapFrame = requestAnimationFrame(() => {
        this.snapFrame = 0;
        this.zone.run(() => this.chrome.setSnap(false));
      });
    });
  }

  /** From NavigationEnd until the router's scroll reset (or {@link NAV_SETTLE_MS}): crossings only snap. */
  private beginNavQuiet(): void {
    this.navQuiet = true;
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => {
      this.runPendingFlip();
      this.settleNav();
      this.trackPlacement();
    }, NAV_SETTLE_MS);
  }

  private settleNav(): void {
    if (!this.navQuiet) return;
    if (this.quietTimer) clearTimeout(this.quietTimer);
    this.quietTimer = null;
    // The scroll event of the reset itself still arrives before the next frame: stay quiet through it.
    const done = () => {
      this.navQuiet = false;
      // Catch up with where the page really stands now (a reload restore, a kept scroll).
      if (!this.pendingFlip && typeof window !== 'undefined') this.onScroll(pageScrollY());
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(done));
    else done();
  }

  /** Render pending state now (no-op when the DOM already shows it). */
  private flush(): void {
    const el = this.host.nativeElement as HTMLElement;
    if (el.getAttribute('data-mode') === this.mode()) return;
    try {
      this.appRef.tick();
    } catch {
      // Already inside a change-detection pass: that pass renders the state itself.
    }
  }

  /**
   * Main ↔ subpage: the cap keeps its old rect (held, so nothing snaps in the
   * frames until the router's scroll reset), then travels into the new one —
   * the same FLIP as docking, while the header compresses / expands.
   */
  private queueRouteMorph(kind: 'dock' | 'undock', first: DOMRect): void {
    this.flush();
    if (kind === 'undock') this.placeStage(true);
    const cap = this.capEl();
    if (!cap || reducedMotion() || typeof cap.animate !== 'function') return;
    const hold = flipCap(cap, first, cap.getBoundingClientRect(), NAV_SETTLE_MS * 4, true);
    this.pendingFlip = () => {
      hold.cancel();
      if (kind === 'undock') {
        // The stage rect is measured after the scroll reset and with the stage state rendered,
        // so the width travels continuously into the field's own width (no last-frame snap).
        this.flush();
        this.placeStage(true);
      }
      this.playMorph(kind, first);
    };
  }

  private runPendingFlip(): void {
    const run = this.pendingFlip;
    this.pendingFlip = null;
    run?.();
  }

  /**
   * The FLIP of a route change main ↔ subpage: the cap travels from `first`
   * into its new rect and widens. (The header's own glide is its eased
   * `--sc-dock-p`; scrolling on a main page is scroll-linked, see {@link condense}.)
   */
  private playMorph(kind: 'dock' | 'undock', first: DOMRect): void {
    const cap = this.capEl();
    if (!cap || reducedMotion() || typeof cap.animate !== 'function') return;
    const last = cap.getBoundingClientRect();
    flipCap(cap, first, last, kind === 'dock' ? DOCK_MORPH_MS : UNDOCK_MORPH_MS, false);
  }

  private measureFrame = 0;

  /** Heights + stage position, one frame later (a write inside a ResizeObserver callback loops it). */
  private scheduleMeasure(): void {
    if (typeof requestAnimationFrame !== 'function' || this.measureFrame) return;
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = 0;
      this.publishHeightSettled();
      this.placeStage();
    });
  }

  private schedulePlace(): void {
    if (typeof requestAnimationFrame !== 'function') {
      this.placeStage();
      return;
    }
    if (this.placeFrame) return;
    this.placeFrame = requestAnimationFrame(() => {
      this.placeFrame = 0;
      this.placeStage();
    });
  }

  /**
   * Stand the staged field on the slot: its position relative to the bar's host,
   * published as CSS vars. While a route change settles (before the router's
   * scroll reset) only a forced call places it — the slot is still at the old
   * scroll offset then.
   */
  private placeStage(force = false): void {
    const anchor = this.chrome.stageAnchor();
    const el = this.host.nativeElement as HTMLElement;
    if (this.mode() !== 'stage' || !anchor || !anchor.isConnected) return;
    if (this.navQuiet && !force) return;
    const a = anchor.getBoundingClientRect();
    const h = el.getBoundingClientRect();
    // Centred on the viewport with the slot's (viewport-derived) width: the same x and width
    // on every main page, whatever column the page puts its slot in. The body's width, not
    // documentElement.clientWidth: with `scrollbar-gutter: stable` and no scrollbar showing,
    // Blink still counts the reserved gutter in clientWidth, which put the field half a
    // gutter (5px) right of the page axis.
    const vw = document.body.getBoundingClientRect().width;
    const span = this.screenSpan.insets();
    const w = Math.round(a.width);
    setVar(el, '--_st-top', `${Math.round(a.top - h.top)}px`);
    // A slot that opts in with `data-stage-inline` stands in its page's own row (HQ Start: beside the title, HQ
    // redesign round 5), so the field takes the slot's own x instead of the viewport axis.
    const left = anchor.hasAttribute('data-stage-inline') ? a.left : span.l + (vw - span.l - span.r - w) / 2;
    setVar(el, '--_st-left', `${Math.round(left - h.left)}px`);
    setVar(el, '--_st-w', `${w}px`);
    if (!this.placed()) {
      this.zone.run(() => {
        this.placed.set(true);
        if (this.enterOnPlace) this.pulse('enter');
        this.enterOnPlace = false;
      });
    }
  }

  private trackUntil = 0;
  private trackFrame = 0;

  /**
   * Follow the slot for a while after a route change: the page's entrance
   * (routeReveal rise, late data in the hero) moves it without resizing it, which
   * no ResizeObserver reports. Cheap: two rect reads per frame, writes only on change.
   */
  private trackPlacement(ms = 1500): void {
    if (!this.mainPage() || typeof requestAnimationFrame !== 'function') return;
    this.placeStage(true);
    this.trackUntil = performance.now() + ms;
    if (this.trackFrame) return;
    const step = () => {
      this.trackFrame = 0;
      this.placeStage(true);
      if (performance.now() < this.trackUntil) this.trackFrame = requestAnimationFrame(step);
    };
    this.trackFrame = requestAnimationFrame(step);
  }

  private capEl(): HTMLElement | null {
    return (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.cap');
  }

  private setHidden(hidden: boolean): void {
    if (this.hidden() === hidden) return;
    this.hidden.set(hidden);
    this.chrome.setBarHidden(hidden);
    this.publishHeight();
  }

  /**
   * `--sc-topbar-h`: where a page's own sticky bar parks — the docked bar's
   * height at the top; 0 while staged, hidden or on a phone (bar at the bottom).
   */
  private publishWhenModalClosed = false;
  /** A mode change inside a scroll-linked condense: `--sc-topbar-h` follows once the morph lands. */
  private publishAfterCondense = false;
  private publishHeight(): void {
    if (typeof document === 'undefined') return;
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.publishTimer = null;
    // A modal holds the page inert: the bar cannot change under it, and the reads below force a
    // layout of the document the dialog just built (round-1 P1, ~450 ms at 4x on a big ship).
    // Remember the request; the effect on ModalInertService.openCount publishes once, when the last modal closes.
    if (this.modalInert.depth > 0) {
      this.publishWhenModalClosed = true;
      return;
    }
    this.publishWhenModalClosed = false;
    const el = this.host.nativeElement as HTMLElement;
    const staged = this.mode() === 'stage';
    // The bar parks `--sc-chrome-top` (minus its 4px padding) below the viewport top: that lift counts.
    const lift = Math.max(0, (parseFloat(getComputedStyle(el).top) || 0) - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sc-imp-banner-h')) || 0));
    // Layout height, not the rect: the morph scales the bar, and every in-between value
    // written on <html> restyled the whole document in that frame.
    const h = el.offsetHeight;
    // Compact: the bar is gone from the layout (it only overlays while the search is open).
    const compact = matches(COMPACT_MQ);
    const px = compact || this.phone() || this.hidden() || staged ? 0 : Math.round(h + lift);
    setRootVar('--sc-topbar-h', `${px}px`);
    // Phone: the whole bottom stack (bar + panel) the page must keep free.
    const stack = this.phone() && !staged && !compact ? Math.round(h) : 0;
    setRootVar('--sc-bar-stack-h', `${stack}px`);
    // The lane's bottom row: a page bar and every transient bar stand above it. The row is kept while the bar
    // is still staged in a page's hero (it docks into that row on the first scroll), so nothing above it jumps then.
    this.lane.setShellBar(this.phone() && !compact ? stack || readBarHeight() : 0);
    // Phone: the route line is fixed at the top (the bar itself sits at the bottom); a page's own
    // sticky head parks below it (--sc-route-h), not under it.
    const routeEl = el.querySelector<HTMLElement>('.route');
    setRootVar('--sc-route-h', `${this.phone() && !staged && routeEl ? Math.round(routeEl.offsetHeight) : 0}px`);
  }

  /**
   * The ResizeObserver path: the bar and the body resize in every frame of a morph or a
   * route swap, and each new value on <html> restyles the whole document (perf-report
   * "Wave 2c root cause"). Publish once the size has stood still for {@link PUBLISH_SETTLE_MS};
   * mode changes still publish at once.
   */
  private publishTimer: ReturnType<typeof setTimeout> | null = null;
  private publishHeightSettled(): void {
    if (this.publishTimer) clearTimeout(this.publishTimer);
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null;
      this.publishHeight();
    }, PUBLISH_SETTLE_MS);
  }

  private pulse(kind: 'morph' | 'enter'): void {
    if (reducedMotion()) return;
    const flag = kind === 'morph' ? this.morphing : this.entering;
    const old = kind === 'morph' ? this.morphTimer : this.enterTimer;
    if (old) clearTimeout(old);
    flag.set(true);
    // The entrance runs fly-in (1.28 s), echoes, bloom (2.4 s) and one trace (settled at 3.04 s).
    const t = setTimeout(() => flag.set(false), kind === 'morph' ? 1100 : ENTER_MS);
    if (kind === 'morph') this.morphTimer = t;
    else this.enterTimer = t;
  }

  /** The menu switch's light head: one sweep (mock-sw-head, 1.7 s). */
  private sweep(): void {
    if (reducedMotion()) return;
    if (this.switchTimer) clearTimeout(this.switchTimer);
    this.switching.set(true);
    this.switchTimer = setTimeout(() => this.switching.set(false), SWEEP_MS);
  }

  /** Focus inside the bar always brings it back (keyboard users never lose it). */
  reveal(): void {
    this.setHidden(false);
  }

  /** A key or press inside the bar: the field is in use now, the bar stays while focused. */
  onBarInteract(): void {
    if (!this.autofocused()) return;
    this.autofocused.set(false);
    this.setHidden(false);
  }

  /** Compare the whole path's width with the trail's room; fold the middle when it does not fit. */
  measureTrail(): void {
    const nav = this.trailNav()?.nativeElement;
    const measure = this.trailMeasure()?.nativeElement;
    if (!nav || !measure) return;
    const room = nav.getBoundingClientRect().width;
    // Collapsed (staged, mid-condense at 0): nothing to decide yet.
    if (room <= 0) return;
    const tight = measure.getBoundingClientRect().width > room + 0.5;
    if (tight !== this.trailTight()) this.zone.run(() => this.trailTight.set(tight));
  }

  /**
   * op-hybrid: on load (and on every page change) the subheader's field takes the
   * caret — desktop pointers only (never touch / coarse), never while the field
   * stands on a running stage, never over a field or dialog the reader is in. The
   * panel stays shut; a press, ↓ or Ctrl+K opens it.
   */
  autofocusSearch(): void {
    if (this.variant() !== 'app' || this.mode() === 'stage' || this.phone()) return;
    if (!matches('(pointer: fine)') || matches('(pointer: coarse)')) return;
    // The HQ pages have page hotkeys (1 to 4, the rail's digits): a caret the reader did not put into the field
    // would swallow them after every page change. "/" and Ctrl+K still take the reader into the field.
    if (hqPageOfUrl(this.url()) !== null) return;
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (active && active !== document.body) {
      if (isEditableTarget(active) || active.closest('[role="dialog"], dialog[open], [aria-modal="true"]')) return;
    }
    if (this.searchCmp()?.autofocus()) this.autofocused.set(true);
  }

  onSearchOpen(open: boolean): void {
    this.searchOpen.set(open);
    if (open) this.setHidden(false);
  }

  togglePanel(force?: boolean): void {
    const opening = force ?? !this.panelOpen();
    if (opening && !this.panelOpen()) {
      const active = typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);
      this.panelOpener = active && (this.host.nativeElement as HTMLElement).contains(active) ? active : null;
    }
    this.panelOpen.set(opening);
    if (!opening) return;
    // The panel comes after the account in the DOM: move focus into it, so Tab walks the
    // panel first (kind row, columns, reset), never the avatar behind the button.
    afterNextRender(
      () => {
        const panel = (this.host.nativeElement as HTMLElement).querySelector<HTMLElement>('.fpanel');
        const first = panel?.querySelector<HTMLElement>('.kind.active, a, button, input');
        first?.focus({ preventScroll: true });
      },
      { injector: this.injector },
    );
  }

  /** The visible control that opened the panel (the kind switch is hidden on phones). */
  private panelOpener: HTMLElement | null = null;

  onNav(ev: MouseEvent, path: string): void {
    if (!isPlainLeftClick(ev)) return;
    this.sameRoute.request(path);
  }

  /** The filter panel is an overlay: a press outside the bar closes it. */
  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointer(ev: Event): void {
    if (!this.panelOpen()) return;
    const t = ev.target as Node | null;
    if (t && (this.host.nativeElement as HTMLElement).contains(t)) return;
    // An option list can live in an overlay of its own (CDK pane): leave those alone.
    if (t instanceof Element && t.closest('.cdk-overlay-container')) return;
    // Marking the panel for feedback and writing in the dock is no press outside (#479).
    if (ev instanceof MouseEvent && isFeedbackPress(ev)) return;
    this.panelOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.panelOpen()) return;
    this.panelOpen.set(false);
    const host = this.host.nativeElement as HTMLElement;
    const visible = (el: HTMLElement | null) => !!el && el.isConnected && el.getClientRects().length > 0;
    const back = visible(this.panelOpener)
      ? this.panelOpener
      : Array.from(host.querySelectorAll<HTMLElement>('.fbtn, .kindsw')).find(visible);
    back?.focus();
    this.panelOpener = null;
  }
}

/**
 * FLIP of the cap from `first` into its laid-out rect `last` (or a hold at
 * `first`). A cap the bar centres re-centres while its width animates, so the
 * start is checked against what the first frame really shows and corrected —
 * the field starts exactly where it stood, on every layout (centred, stretched,
 * placed on the stage slot).
 */
function flipCap(cap: HTMLElement, first: DOMRect, last: DOMRect, duration: number, hold: boolean): Animation {
  const frames = (x: number, y: number): Keyframe[] => {
    const from = { transform: `translate(${x}px, ${y}px)`, width: `${first.width}px` };
    return hold ? [from, from] : [from, { transform: 'none', width: `${last.width}px` }];
  };
  const opts: KeyframeAnimationOptions = hold ? { duration, fill: 'both' } : { duration, easing: DOCK_EASE };
  let x = first.left - last.left;
  let y = first.top - last.top;
  let anim = cap.animate(frames(x, y), opts);
  const at = cap.getBoundingClientRect();
  const ex = first.left - at.left;
  const ey = first.top - at.top;
  if (Math.abs(ex) > 0.5 || Math.abs(ey) > 0.5) {
    anim.cancel();
    x += ex;
    y += ey;
    anim = cap.animate(frames(x, y), opts);
  }
  return anim;
}

function pathOf(url: string): string {
  return url.split(/[?#]/, 1)[0];
}

function setVar(el: HTMLElement, name: string, value: string): void {
  if (el.style.getPropertyValue(name) !== value) el.style.setProperty(name, value);
}

/** --sc-bar-h in px (64 desktop, 56 phone). */
function readBarHeight(): number {
  if (typeof document === 'undefined') return 64;
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sc-bar-h'));
  return Number.isFinite(v) && v > 0 ? v : 64;
}

/** A phone on its side (core/viewport-mode.ts COMPACT_QUERY): the bar leaves the bottom, the header carries search. */
const COMPACT_MQ = '(orientation: landscape) and (max-height: 500px)';
/** The bar stands at the bottom: a phone in portrait, unless the page took the bottom (`html[data-sc-bar-off]`, ship sheet) — then it is a top overlay like in compact. */
function isBottomBar(): boolean {
  const off = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-sc-bar-off');
  return matches('(max-width: 720px)') && !matches(COMPACT_MQ) && !off;
}

function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

function reducedMotion(): boolean {
  return matches('(prefers-reduced-motion: reduce)');
}
