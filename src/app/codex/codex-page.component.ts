import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, NgZone, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { SceneCameraService } from '../shell/scene/scene-camera.service';
import { ActivatedRoute, Router } from '@angular/router';
import { Location, NgTemplateOutlet } from '@angular/common';
import { isPlainLeftClick } from '../core/modified-click.util';
import { TranslatePipe } from '@ngx-translate/core';
import { CodexLandingComponent } from './codex-landing.component';
import { CodexBrowseComponent } from './codex-browse.component';
import { PageGlide, holdOnLower, lowerStart, wirePageGlide } from '../shared/page-glide';
import { RefineryReferenceComponent } from './refinery/refinery-reference.component';
import { CommoditiesComponent } from './commodities/commodities.component';
import { TradeRoutesComponent } from './trade-routes/trade-routes.component';
import { KeybindsComponent } from './keybinds.component';
import { PageArrival, onPageArrival } from './codex-url-state';
import { CODEX_MORE_ANCHOR, CodexLowerView, CodexToolView, lowerViewOf } from './codex-more-anchor';

/** The two parts of the Codex page: the landing on top and the overview under it ("Mehr in Codex"). */
export type CodexPart = 'top' | 'more';

export const CODEX_TOP_URL = '/codex';
export { CODEX_MORE_ANCHOR, lowerViewOf };
export type { CodexLowerView, CodexToolView };

/**
 * The URL a part keeps in the address bar — always /codex, the lower part as the anchor
 * #more (admin feedback #319: never /codex/index while scrolling), or the anchor of the tool
 * shown there (#refinery, …, #477); the filters ride along.
 */
export function codexPartUrl(part: CodexPart, search: string, view: CodexLowerView = CODEX_MORE_ANCHOR): string {
  return CODEX_TOP_URL + search + (part === 'more' ? '#' + view : '');
}

/** A tool beside "Mehr in Codex": its anchor and its name (admin feedback #477). */
export interface CodexToolLink {
  view: CodexToolView;
  label: string;
}

/**
 * The four tools split around "Mehr in Codex" (#477), in the order the codex pane listed
 * them: the trade tools on the left, the routes and the keybindings on the right.
 */
export const CODEX_TOOLS_LEFT: readonly CodexToolLink[] = [
  { view: 'refinery', label: 'fusionBar.place.refinery' },
  { view: 'commodities', label: 'fusionBar.place.commodities' },
];
export const CODEX_TOOLS_RIGHT: readonly CodexToolLink[] = [
  { view: 'trade-routes', label: 'fusionBar.place.tradeRoutes' },
  { view: 'keybinds', label: 'codex.landing.rail.keybinds' },
];
const TOOL_LABEL: Record<CodexToolView, string> = Object.fromEntries(
  [...CODEX_TOOLS_LEFT, ...CODEX_TOOLS_RIGHT].map((t) => [t.view, t.label]),
) as Record<CodexToolView, string>;

/**
 * The Codex page: the landing (stage) on top and the overview with all
 * entities — filter and area tree on the left — as the lower part under it.
 * The way between them is the "Mehr im Verse" mechanism (shared/page-glide.ts):
 * scrolling on from the stage glides into the overview, scrolling up from its
 * top glides back, and the shell docks its subheader there exactly as it does
 * under the Verse hub. One page, one URL: the lower part is the anchor
 * `/codex#more` (the old `/codex/index` links redirect there); opening it lands
 * there, and the anchor follows the scroll without a navigation.
 *
 * Left and right of "Mehr in Codex" sit the Codex tools (admin feedback #477): Raffinerie &
 * Material, Warenpreise | Handelsrouten, Tastenbelegungen. Each is a real anchor to
 * `/codex#<tool>` (middle click opens it in a new tab); a plain left click puts that tool into
 * the lower part in place of the overview and glides down to it, as "Mehr in Codex" does.
 */
@Component({
  selector: 'sc-codex-page',
  standalone: true,
  imports: [CodexLandingComponent, CodexBrowseComponent, RefineryReferenceComponent, CommoditiesComponent, TradeRoutesComponent, KeybindsComponent, NgTemplateOutlet, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="stage">
      <sc-codex-landing />
      <div class="cue-lane">
        @let gone = part() === 'docked';
        <nav class="cue-row" [class.gone]="gone" [attr.aria-hidden]="gone ? 'true' : null" [attr.aria-label]="'codex.page.waysAria' | translate">
          <div class="side start">
            @for (t of toolsLeft; track t.view) {
              <ng-container *ngTemplateOutlet="tool; context: { $implicit: t, gone }" />
            }
          </div>
          <button type="button" class="cx-more-cue" [attr.tabindex]="gone ? -1 : null" (click)="toMore()">
            {{ 'codex.page.more' | translate }}<span class="chev" aria-hidden="true"></span>
          </button>
          <div class="side end">
            @for (t of toolsRight; track t.view) {
              <ng-container *ngTemplateOutlet="tool; context: { $implicit: t, gone }" />
            }
          </div>
        </nav>
      </div>
    </div>
    <ng-template #tool let-t let-gone="gone">
      <a class="cx-more-cue tool" [href]="toolHref(t.view)" [attr.tabindex]="gone ? -1 : null" [attr.data-tool]="t.view"
         [attr.aria-current]="view() === t.view && part() !== 'top' ? 'true' : null" (click)="toTool($event, t.view)">
        {{ t.label | translate }}<span class="chev" aria-hidden="true"></span>
      </a>
    </ng-template>
    <section #more [id]="anchor" class="more sc-below-stage" [class.fit]="lowerReady() && view() === anchor" [attr.aria-label]="sectionLabel() | translate">
      @if (lowerReady()) {
        @switch (view()) {
          @case ('refinery') { @defer (on immediate) { <sc-refinery-reference [headingLevel]="2" /> } }
          @case ('commodities') { @defer (on immediate) { <sc-commodities [headingLevel]="2" /> } }
          @case ('trade-routes') { @defer (on immediate) { <sc-trade-routes [headingLevel]="2" /> } }
          @case ('keybinds') { @defer (on immediate) { <sc-codex-keybinds [headingLevel]="2" /> } }
          @default { <sc-codex-browse [headingLevel]="2" [progressive]="opened === 'top'" [fit]="true" [inView]="part() === 'docked'" /> }
        }
      }
    </section>
  `,
  styles: [
    `
      /* The page places its scroll itself (glide, deep-link landing): the browser's scroll
         anchoring must not add its own corrections when the stage above re-measures. */
      :host { display: block; overflow-anchor: none; }
      .stage { position: relative; min-height: 100dvh; }
      .more { scroll-margin-top: calc(var(--sc-bar-h, 56px) + 16px); min-height: calc(100dvh - var(--sc-bar-h, 56px) - 16px); }
      /*
       * Admin feedback #481: the lower part lands below the docked header, never under it. Its top
       * edge stands where the area tree parks (codex-browse .side --_side-top): under the docked
       * subheader (beta) or the classic topbar. A landing puts it at the root's scroll-padding-top
       * plus this margin (lowerStart counts both), so the margin is the rest of that distance.
       */
      @media (min-width: 721px) {
        .more {
          --cx-dock-top: max(
            calc(var(--sc-chrome-top, 24px) + var(--sc-sub-h, 60px) + var(--sc-space-3, 12px)),
            calc(var(--sc-imp-banner-h, 0px) + var(--sc-topbar-h, 0px) + var(--sc-space-3, 12px)));
          --cx-snap-pad: 0px;
          scroll-margin-top: max(0px, calc(var(--cx-dock-top) - var(--cx-snap-pad)));
        }
        :host-context(html[data-sc-layout]) .more { --cx-snap-pad: var(--sc-bar-h, 64px); }
      }
      /*
       * #481: the overview is one page — it fills the viewport under the docked header down to the
       * footer, and only its lists scroll inside (codex-browse [fit]). Scrolling up from the top of
       * the list chains to the page and glides back to the landing. Phones keep the page scroll
       * (one column, filters in the lane's sheet).
       */
      @media (min-width: 768px) {
        .more.fit {
          --cx-foot: calc(var(--sc-footer-h, 80px) + var(--sc-safe-bottom, 0px));
          display: flex; flex-direction: column;
          min-height: 480px;
          height: calc(100vh - var(--cx-dock-top, 96px) - var(--cx-foot) - var(--sc-space-3, 12px));
          height: calc(100dvh - var(--cx-dock-top, 96px) - var(--cx-foot) - var(--sc-space-3, 12px));
        }
        /*
         * Admin feedback #488: the beta footer is the stage footer (.sf-stage), pulled up over the
         * frame's end by its own height — so below the section there was only the frame's
         * padding-block-end (--sc-space-6), the page could not scroll to the landing, and the list
         * ran under the footer row. The section keeps the footer's height (plus the gap) free
         * below itself: at the landing the document ends at the viewport's bottom edge and the
         * footer row stands in that space, clear of the list.
         */
        :host-context(html[data-sc-layout]) .more.fit {
          margin-bottom: max(0px, calc(var(--cx-foot) + var(--sc-space-3, 12px) - var(--sc-space-6, 32px)));
        }
        .more.fit > sc-codex-browse { flex: 1 1 auto; min-height: 0; }
      }
      /*
       * "Mehr in Codex": the way down to the overview — the Verse cue to the pixel
       * (verse-briefing-planet.scss .more-cue + the chevron mixin of _briefing-worlds.scss).
       * The Verse stage is one viewport (max(520px, 100dvh minus the chrome above it)) and a
       * size container; its cue sits max(12px, 1.4cqw) above the stage's bottom and scales
       * with the stage width. This lane rebuilds that stage box over the Codex stage, which
       * itself may grow taller than the viewport: same width, same height, same container.
       */
      .cue-lane {
        position: absolute; inset: 0 0 auto; z-index: 6; pointer-events: none;
        height: max(520px, calc(100vh - var(--cx-chrome, 94px)));
        height: max(520px, calc(100dvh - var(--cx-chrome, 94px)));
        container-type: inline-size;
      }
      /*
       * The row around the cue (#477): the cue stays dead centre (the middle grid column), the
       * tools split left and right of it in the cue's own look.
       */
      .cue-row {
        position: absolute; left: 50%; bottom: max(12px, 1.4 * var(--sc-cu)); translate: -50% 0; width: calc(100% - 32px);
        display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; gap: max(8px, 1.2 * var(--sc-cu));
        opacity: clamp(0, 1 - var(--dock, 0) * 2.5, 1); transition: opacity 0.4s ease, visibility 0s;
      }
      .cue-row.gone { opacity: 0; visibility: hidden; transition: opacity 0.4s ease, visibility 0s 0.4s; }
      .cue-row.gone .cx-more-cue { pointer-events: none; }
      .side { display: flex; align-items: end; gap: max(8px, 1.2 * var(--sc-cu)); min-width: 0; }
      .side.start { justify-content: flex-end; }
      .side.end { justify-content: flex-start; }
      .cx-more-cue {
        --cs: max(9px, 0.7 * var(--sc-cu));
        pointer-events: auto;
        display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 44px; padding: 4px 12px;
        border: 0; background: none; cursor: pointer; text-decoration: none; text-align: center;
        font: 500 max(11px, 0.66 * var(--sc-cu)) / 1.3 var(--sc-font-body); letter-spacing: 0.24em; text-transform: uppercase; color: var(--sc-fg-1);
      }
      /* A tool reads one step quieter than the cue itself, so "Mehr in Codex" stays the row's centre. */
      .cx-more-cue.tool { color: var(--sc-fg-2); max-width: calc(18 * var(--sc-cu)); }
      .cx-more-cue.tool:hover, .cx-more-cue.tool:focus-visible, .cx-more-cue.tool[aria-current] { color: var(--sc-fg-1); }
      .chev {
        display: inline-block; flex: none; width: var(--cs, 9px); height: var(--cs, 9px);
        border-right: 1px solid currentColor; border-bottom: 1px solid currentColor; color: var(--sc-fg-1);
        transform: rotate(45deg); transition: color 0.2s, opacity 0.25s;
      }
      .cx-more-cue:hover .chev, .cx-more-cue:focus-visible .chev { color: var(--sc-accent); }
      .cx-more-cue:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 6px; }
      /* Narrow: no cue row; the codex pane lists the tools there (as links to their own pages). */
      @media (max-width: 900px) { .cue-row { display: none; } }
      @media (prefers-reduced-motion: reduce) { .cue-row { transition: none; } }
    `,
  ],
})
export class CodexPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly lower = viewChild.required<ElementRef<HTMLElement>>('more');
  private glide: PageGlide | null = null;
  readonly anchor = CODEX_MORE_ANCHOR;

  /** Where the scroll stands: `top` (landing), `fly` (between), `docked` (overview). */
  readonly part = signal<'top' | 'fly' | 'docked'>('top');
  /** The part the page opened with — `/codex#more` (or an old `/codex/index` link) starts down there. */
  readonly opened: CodexPart = lowerViewOf(this.route.snapshot.fragment) ? 'more' : 'top';
  /** What the lower part shows: the overview, or the tool picked beside "Mehr in Codex" (#477). */
  readonly view = signal<CodexLowerView>(lowerViewOf(this.route.snapshot.fragment) ?? CODEX_MORE_ANCHOR);
  readonly toolsLeft = CODEX_TOOLS_LEFT;
  readonly toolsRight = CODEX_TOOLS_RIGHT;
  readonly sectionLabel = computed(() => {
    const v = this.view();
    return v === CODEX_MORE_ANCHOR ? 'codex.page.moreAria' : TOOL_LABEL[v];
  });
  /** True while a deep link to the overview waits for the page to grow tall enough to land on it. */
  private settling = false;
  /** Ends the hold of a deep link on the lower part, while it runs. */
  private endHold: (() => void) | null = null;
  /**
   * The overview under the stage is built after the landing: its first frame (stage and hologram)
   * is the camera flight's destination, and the overview's filter rail and cards in that same
   * frame made it the flight's longest. A deep link to #more builds it at once.
   */
  readonly lowerReady = signal(this.opened === 'more');
  private readonly painted = signal(false);

  constructor() {
    const destroy = inject(DestroyRef);
    this.deferLower(destroy);
    const arrivals = onPageArrival(this.router, this.route, this.location, (to) => this.onArrival(to));
    destroy.onDestroy(() => arrivals.unsubscribe());
    // The cue's stage box is one viewport minus the chrome above the page (topbar height
    // differs per width, banners come and go) — measured as the Verse briefing does it
    // and published as --cx-chrome on the host.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const measure = (): void => {
      // Layout offsets, not getBoundingClientRect: the route reveal moves the page with a transform.
      let top = 0;
      for (let el: HTMLElement | null = host; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
      host.style.setProperty('--cx-chrome', `${Math.ceil(top)}px`);
    };
    afterNextRender(() => this.zone.runOutsideAngular(() => {
      measure();
      let frame = 0;
      const later = (): void => {
        if (!frame) frame = requestAnimationFrame(() => ((frame = 0), measure()));
      };
      const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
      ro?.observe(document.body);
      window.addEventListener('resize', measure);
      destroy.onDestroy(() => {
        ro?.disconnect();
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', measure);
      });
    }));
    afterNextRender(() => {
      const g = wirePageGlide(() => this.lower().nativeElement, this.zone, (st) => {
        this.part.set(st);
        // While a deep link is still settling, the landing's state must not drop the #more anchor.
        if (this.settling && st !== 'docked') return;
        this.syncUrl(st);
      });
      this.glide = g;
      destroy.onDestroy(() => g.destroy());
      if (this.opened === 'more') {
        this.settling = true;
        let gone = false;
        const stop = this.endHold = holdOnLower(g, () => lowerStart(this.lower().nativeElement), () => {
          this.settling = false;
          // Leaving the page ends the hold too: then the address bar already belongs to the next page.
          if (!gone) this.syncUrl(this.part() === 'fly' ? 'top' : this.part());
        });
        destroy.onDestroy(() => {
          gone = true;
          stop();
        });
      }
    });
  }

  /** Build the overview once the landing has painted and the camera stands, in an idle moment. */
  private deferLower(destroy: DestroyRef): void {
    if (this.lowerReady()) return;
    const camera = inject(SceneCameraService);
    afterNextRender(() => this.painted.set(true));
    let idle = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    destroy.onDestroy(() => {
      if (idle && typeof cancelIdleCallback === 'function') cancelIdleCallback(idle);
      if (timer) clearTimeout(timer);
    });
    effect(() => {
      if (this.lowerReady() || !this.painted() || camera.flying() || idle || timer) return;
      const go = (): void => {
        idle = 0;
        timer = null;
        // A flight that started after the first paint: wait for it (the effect re-runs when it ends).
        if (camera.flying()) return;
        this.zone.run(() => this.lowerReady.set(true));
      };
      this.zone.runOutsideAngular(() => {
        if (typeof requestIdleCallback === 'function') idle = requestIdleCallback(go, { timeout: 400 });
        else timer = setTimeout(go, 50);
      });
    });
  }

  /** The tool's real address: `/codex#<tool>` keeps middle click and "open in new tab" (#477). */
  toolHref(view: CodexToolView): string {
    return this.location.prepareExternalUrl(CODEX_TOP_URL + '#' + view);
  }

  /** A plain left click on a tool: it takes the lower part, and the page glides down to it. */
  toTool(ev: MouseEvent, view: CodexToolView): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.show(view);
  }

  /** "Mehr in Codex": all the way down to the overview. */
  toMore(): void {
    this.show(CODEX_MORE_ANCHOR);
  }

  /**
   * A link or Back/Forward led to /codex while the page is on screen (the router keeps the component): the
   * anchor says which part and which lower view. The scroll policy leaves a navigation that only changes
   * the query where it is, so the page goes there itself.
   */
  private onArrival({ fragment, merged }: PageArrival): void {
    if (merged) {
      // Not about the page's parts: the router put back the anchor it knows, the reader has not moved.
      if (!this.settling) this.syncUrl(this.part());
      return;
    }
    this.endHold?.();
    const view = lowerViewOf(fragment);
    if (!view) {
      if (this.part() !== 'top') window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (this.part() === 'docked' && view === this.view()) return;
    this.view.set(view);
    this.lowerReady.set(true);
    // Landing like any other link to an anchor, once the lower part stands.
    if (this.part() !== 'docked') afterNextRender(() => this.glide?.jumpToLower(), { injector: this.injector });
  }

  private show(view: CodexLowerView): void {
    this.view.set(view);
    this.lowerReady.set(true);
    if (this.part() === 'docked') this.syncUrl('docked');
    if (this.glide?.glide(1)) return;
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.lower().nativeElement.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  }

  /**
   * Called by the glide's state: the anchor names the part the reader is in — a
   * replaceState, no router navigation and no new history entry, so nothing re-anchors
   * the scroll (admin feedback #319).
   */
  syncUrl(state: 'top' | 'fly' | 'docked'): void {
    if (state === 'fly') return;
    const want = codexPartUrl(state === 'docked' ? 'more' : 'top', window.location.search, this.view());
    if (this.location.path(true) !== want) this.location.replaceState(want, '', this.location.getState());
  }
}
