import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, computed, effect, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { filter, map, startWith } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { BetaService } from '../core/beta.service';
import { PageModesService } from '../core/page-modes.service';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { NachschubService } from './nachschub/nachschub.service';
import { HqChartStageComponent } from './chart/hq-chart-stage.component';
import { HqViewService } from './chart/hq-view.service';
import { PageCornerService, type PageViewToggle } from '../shell/corners/page-corner.service';
import { SceneCameraService } from '../shell/scene/scene-camera.service';
import { HqPageBarComponent } from './hq-page-bar.component';
import { HqPageNavService } from './hq-page-nav.service';
import { wireHqPageHotkeys } from './hq-page-scroll';
import { HqRailComponent } from './hq-rail.component';
import { HQ_ROOT, hqPageOfUrl, hqHangar, hqLocker, hqOps, hqPage, hqSpots } from './hq-routes';

/** The star chart: a star with two orbits and their planets. */
const CHART_ICON = 'M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 7c3.9 0 7 2.2 7 5s-3.1 5-7 5-7-2.2-7-5 3.1-5 7-5zM17.2 7.2a1.4 1.4 0 1 0 2.8 0 1.4 1.4 0 0 0-2.8 0zM4 17a1.4 1.4 0 1 0 2.8 0A1.4 1.4 0 0 0 4 17z';

/** One category tab of the HQ frame. */
export interface HqTab {
  link: string;
  labelKey: string;
  exact: boolean;
}

/** Order fixed by the concept (2026-10-08): Übersicht, then Spind · Hangar · Einsätze. */
export const HQ_TABS: readonly HqTab[] = [
  { link: HQ_ROOT, labelKey: 'hq.tabs.overview', exact: true },
  { link: hqLocker, labelKey: 'hq.tabs.locker', exact: false },
  { link: hqHangar, labelKey: 'hq.tabs.hangar', exact: false },
  { link: hqOps, labelKey: 'hq.tabs.ops', exact: false },
  { link: hqSpots, labelKey: 'hq.tabs.spots', exact: false },
];

/**
 * The HQ frame — the personal area's category tabs and the cross-area
 * "Nachschub" (supplies) button around the routed HQ page. No page padding or
 * max-width of its own: the shell's `.content` is the page frame.
 */
@Component({
  selector: 'sc-hq-shell',
  // No track class: the frame places it by layout — the cinematic overview spans the
  // full track (its first view A, the rest B), the sub pages sit in B.
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TranslatePipe, ScActionDirective, HqRailComponent, HqPageBarComponent, HqChartStageComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Beta "shell": every HQ page brings its own header; the HQ navigation is the left-edge rail (>= 1024px) and
         the phone bottom bar below it (HQ redesign, round 4). This classic bar stays for the classic view only. -->
    @if (chartOn()) {
      <sc-hq-chart-stage />
    }
    @if (shell() && onPages()) {
      <sc-hq-rail />
    }
    <div class="hq-bar" [class.fused]="shell()" [hidden]="onPages() || shell()">
      @if (!shell()) {
        <nav class="hq-tabs" [attr.aria-label]="'hq.tabsAria' | translate">
          @for (t of tabs; track t.link) {
            <a
              class="hq-tab"
              [routerLink]="t.link"
              routerLinkActive="active"
              ariaCurrentWhenActive="page"
              [routerLinkActiveOptions]="{ exact: t.exact }">
              {{ t.labelKey | translate }}
            </a>
          }
        </nav>
      }
      <!-- Nachschub lives in Planen now (the slots): this is the way there, with the number of active slots.
           Not on a hangar ship page: its head is the ship's own (concept codex-kopf-besitz C6), a ship in a
           Nachschub says so in its ownership card. -->
      @if (!onShipPage()) {
      <a
        scAction
        tier="secondary"
        class="supplies-btn"
        [routerLink]="planen.commands"
        [fragment]="planen.fragment"
        [attr.aria-label]="'hq.supplies.buttonAria' | translate: { count: suppliesCount() }">
        <span>{{ 'hq.supplies.button' | translate }}</span>
        <b class="supplies-count mono">{{ suppliesCount() }}</b>
      </a>
      }
    </div>

    <router-outlet />
    <!-- After the page: the bar is sticky to the bottom of this frame, so it closes every HQ page. -->
    @if (shell() && onPages()) {
      <sc-hq-page-bar [class.bleed]="chrome.hqPage() !== 'start'" />
    }
  `,
  styles: [
    `
      :host { display: block; position: relative; }
      /* A short page still fills the view, so the page bar stands in its lane and not under the last card. */
      @media (max-width: 1023px) { :host { display: flex; flex-direction: column; min-height: calc(100vh - 208px); min-height: calc(100dvh - 208px); } sc-hq-page-bar { margin-top: auto; } }
      /* The phone bar spans the viewport on every HQ page, as it does on Start (whose stage is full width): inside
         the page frame it steps out of the frame's side gutter. */
      @media (max-width: 1023px) { sc-hq-page-bar.bleed { margin-inline-start: calc(-1 * var(--sc-page-gutter, 16px)); } }
      @media (max-width: 720px) { sc-hq-page-bar.bleed.above-bar { margin-inline-end: calc(-1 * var(--sc-page-gutter, 16px)); } }
      /* Overview (cinematic, full track): the bar belongs to the stage's first view, A. */
      :host-context([data-layout='cinematic']) .hq-bar {
        box-sizing: border-box;
        width: calc(100% - 2 * var(--sc-rand));
        margin-inline: auto;
      }
      .hq-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--sc-space-3, 12px);
        margin-bottom: var(--sc-space-4, 16px);
        border-bottom: 1px solid var(--sc-border);
      }
      .hq-bar[hidden] { display: none; }
      .hq-bar.fused { justify-content: flex-end; border-bottom: 0; }
      .hq-tabs { display: flex; gap: var(--sc-space-1, 4px); overflow-x: auto; min-width: 0; }
      .hq-tab {
        display: inline-flex;
        flex: none; /* the strip scrolls; shrunk tabs ran into each other on a phone */
        align-items: center;
        min-height: 40px;
        padding: 0 var(--sc-space-3, 12px);
        color: var(--sc-fg-2);
        text-decoration: none;
        border-bottom: 2px solid transparent;
        white-space: nowrap;
      }
      .hq-tab:hover { color: var(--sc-fg-0); }
      .hq-tab.active { color: var(--sc-accent); border-bottom-color: var(--sc-accent); }
      .hq-tab:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
      .supplies-btn { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); flex: none; }
      .supplies-count {
        min-width: 1.5em;
        padding: 0 6px;
        border-radius: 999px;
        background: var(--sc-bg-2);
        color: var(--sc-fg-2);
        text-align: center;
      }
      @media (pointer: coarse) {
        .hq-tab, .supplies-btn { min-height: 48px; }
      }
    `,
  ],
})
export class HqShellComponent {
  constructor() {
    // Hotkeys 1 to 4 (the digits the rail announces) open a page from any HQ page of the beta shell.
    const nav = inject(HqPageNavService);
    const off = wireHqPageHotkeys((p) => {
      if (this.shell() && this.onPages()) nav.open(p);
    }, inject(NgZone));
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(off);

    // Old and new view of the five pages, switched in the shell's corner like the Holotable on a Codex page.
    const corner = inject(PageCornerService);
    const reg: PageViewToggle = {
      holo: computed(() => this.view.view() === 'chart'), toggle: () => this.view.toggle(),
      labels: { toHolo: 'hq.chart.toChart', toClassic: 'hq.chart.toClassic' }, holoIcon: CHART_ICON,
    };
    effect(() => {
      if (this.viewable()) corner.setView(reg);
      else corner.release(reg, null);
    });
    // A feedback topic says which of the two was on screen (#552).
    inject(PageModesService).publish('hq', () => (this.viewable() ? this.view.view() : null), destroyRef);
    // The chart stands over the scene's planet, zoomed in as its ground: the scene dims it and stops redrawing it.
    const scene = inject(SceneCameraService);
    effect(() => scene.covered.set(this.chartOn()));
    destroyRef.onDestroy(() => {
      corner.release(reg, null);
      scene.covered.set(false);
    });
  }

  private readonly view = inject(HqViewService);
  /** One of the five pages is on screen (the crew orders share their frame, not their views). */
  private readonly viewable = computed(() => this.shell() && this.onPages() && hqPageOfUrl(this.url()) !== null && !/^\/hq\/mining/.test(this.url() ?? ''));
  protected readonly chartOn = computed(() => this.viewable() && this.view.view() === 'chart');

  readonly tabs = HQ_TABS;
  readonly planen = hqPage('planen');
  readonly shell = inject(BetaService).isEnabled('shell');
  private readonly nachschub = inject(NachschubService);
  protected readonly chrome = inject(ShellChromeService);
  /**
   * The five-page landing is on screen (beta shell): it is the whole page — the bar with the
   * Nachschub button leaves, supplies move into Planen (web-supply / web-ops packages).
   */
  readonly onPages = computed(() => this.chrome.hqPage() !== null);
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e): e is NavigationEnd => e instanceof NavigationEnd),
      map((e) => e.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );
  /** HQ > Hangar > one ship (`/hq/hangar/:id`): the page renders the ship's Codex head. */
  readonly onShipPage = computed(() => /^\/hq\/hangar\/(?!import(?:[/?#]|$))[^/?#]+/.test(this.url() ?? ''));
  /** Active Nachschub slots (of 7). */
  readonly suppliesCount = computed(() => this.nachschub.active().length);
}
