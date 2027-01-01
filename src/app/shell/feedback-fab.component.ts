import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RoleService } from '../auth/role.service';
import { FeedbackDockGate } from '../feedback/am-ort/dock-gate';
import { FeedbackFabPrefsService } from '../core/feedback-fab-prefs.service';
import { AnalyticsService } from '../core/analytics.service';
import { PanelNavigationService } from '../feedback/panel-navigation.service';
import { FeedbackComposerSeedService } from '../feedback/feedback-composer-seed.service';
import { FeedbackPeekService } from '../feedback/feedback-peek.service';
import { FeedbackSpotService } from '../feedback/feedback-spot.service';
import { draftScopes } from '../feedback/feedback-draft.types';
import { AdminFeedbackComponent } from '../admin/feedback/admin-feedback.component';
import { RoutineStatusDirective } from '../admin/feedback/routine-status.directive';
import { DeferErrorComponent } from '../shared/defer-error/defer-error.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';

/**
 * Admin-only feedback launcher. Replaces the former `/admin/feedback` nav item
 * with a floating action button that opens the feedback board as a chat-style
 * overlay panel — reachable from every page.
 *
 * The panel minimizes rather than closes: once opened it stays mounted and is
 * hidden via CSS while minimized, so the embedded board keeps all of its state
 * (draft notes, pending attachments, scroll position). A click elsewhere on the
 * page never dismisses it, and Escape / the header button only minimize — so an
 * admin jotting notes can freely click around the app without losing them.
 */
@Component({
  selector: 'sc-feedback-fab',
  standalone: true,
  imports: [TranslatePipe, AdminFeedbackComponent, DeferErrorComponent, RoutineStatusDirective, ScTooltipDirective],
  // The feedback launcher and its panel are the one thing on screen *because*
  // the user is writing a report, so a page screenshot taken from inside it
  // leaves this whole subtree out (admin feedback 312a4acc, see
  // `PageScreenshotService`).
  host: { 'data-sc-capture-hide': '' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      <div class="fab-root" #fabRoot [class.peeking]="peek.peeking()">
        @if (mounted()) {
          <!-- “sc-sheet” (styles.scss): a docked corner window above 720px, a
               full-bleed sheet below it. On a 375px phone the docked panel was
               a 343px window inside a 375px viewport — two side insets, a
               border and a corner radius spent on framing a frame, before the
               board inside it added its own (admin feedback 3bc01a3d). -->
          <div
            class="panel sc-sheet"
            [class.minimized]="minimized()"
            [class.maximized]="maximized()"
            role="dialog"
            [attr.aria-hidden]="minimized()"
            [attr.aria-label]="'feedbackFab.title' | translate">
            <header class="panel-head">
              <!-- The title doubles as the dev-PC liveness light: tinted green
                   / red / left grey by scRoutineStatus (feedback a7573f0e). It
                   stays the word and nothing else — the state reaches assistive
                   tech through aria-label, never as text on screen. The
                   attribute's value is the title's own i18n key, so that
                   accessible name can keep saying "Feedback" too. -->
              <span class="panel-title" role="heading" aria-level="2" scRoutineStatus="feedbackFab.title" #rs="scRoutineStatus" [scTooltip]="rs.detail()">{{ 'feedbackFab.title' | translate }}</span>
              <div class="panel-actions">
                <button
                  type="button"
                  class="panel-min panel-maximize"
                  (click)="toggleMaximize()"
                  [attr.aria-pressed]="maximized()"
                  [attr.aria-label]="(maximized() ? 'feedbackFab.restore' : 'feedbackFab.maximize') | translate"
                  [scTooltip]="(maximized() ? 'feedbackFab.restore' : 'feedbackFab.maximize') | translate"
                  scTooltipTier="label">
                  @if (maximized()) {
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <path
                        d="M9 5H5v4M15 5h4v4M9 19H5v-4M15 19h4v-4"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2"
                        stroke-linecap="round"
                        stroke-linejoin="round" />
                    </svg>
                  } @else {
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                      <rect
                        x="5"
                        y="5"
                        width="14"
                        height="14"
                        rx="1"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="2" />
                    </svg>
                  }
                </button>
                <button
                  type="button"
                  class="panel-min"
                  (click)="minimize()"
                  [attr.aria-label]="'feedbackFab.minimize' | translate"
                  [scTooltip]="'feedbackFab.minimize' | translate"
                  scTooltipTier="label">
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                    <path
                      d="M6 17h12"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      stroke-linecap="round" />
                  </svg>
                </button>
              </div>
            </header>
            <div class="panel-body">
              <!-- The board knows only "docked" and "large": maximized here is
                   large, the docked window is not — the board's quick filters
                   and search cap follow that one flag (admin feedback a4f30011). -->
              <!-- @defer: the board is 210 kB of admin code; it loads with the first opening, not with the shell. -->
              @defer (on immediate) {
                <sc-admin-feedback [embedded]="true" [large]="maximized()" />
              } @loading (after 200ms) {
                <p class="panel-wait" role="status">{{ 'common.loading' | translate }}</p>
              } @error {
                <sc-defer-error source="shell.adminFeedback" messageKey="common.deferError.panel" />
              }
            </div>
          </div>
        }

        <button
          type="button"
          class="fab"
          [class.is-open]="isOpen()"
          (click)="toggle($event)"
          [attr.aria-label]="(isOpen() ? 'feedbackFab.minimize' : 'feedbackFab.open') | translate"
          [scTooltip]="(isOpen() ? 'feedbackFab.minimize' : 'feedbackFab.open') | translate"
          scTooltipTier="label"
          aria-haspopup="dialog"
          [attr.aria-expanded]="isOpen()">
          @if (isOpen()) {
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path
                d="M6 17h12"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round" />
            </svg>
          } @else {
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path
                d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4V5z"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linejoin="round" />
            </svg>
          }
        </button>
      </div>
    }
  `,
  styles: [`
    .fab-root {
      position: fixed;
      /* Same 24px as before — now published as a token so a neighbour can
         derive the corner it has to keep free instead of hard-coding it
         (--sc-fab-lane in styles.scss, admin feedback 172ee966). */
      right: calc(var(--sc-fab-inset) + var(--sc-span-r, 0px));
      bottom: var(--sc-fab-inset);
      /* THE app's layer ladder, as far as this launcher is concerned:
           10–50    page furniture (sticky topbar, nav sweep, compare tray,
                    popovers) — where this FAB used to live, at 40.
           60–1300  the modal band: every popup is its own
                    'position: fixed; inset: 0' layer, numbered locally —
                    patch dossier 60, quick-search 100, news lightbox 120,
                    codex component/weapon/swap-picker 140–150, starscape +
                    uploader-access + desktop-download 1200, feedback
                    attachments 1300.
           1400     this launcher.
           1500     global notices (storage-consent bar, update prompt).
         At 40 the launcher lost to every single popup, and because those
         backdrops span the whole viewport they did not merely hide the
         button — they swallowed its clicks. So the one moment a user most
         wants to report something (a popup misbehaving in front of them) was
         the one moment they could not (admin feedback bb2c82de). Nothing
         exotic caused it: no ancestor of this element opens a stacking
         context, so it is plain paint order and the honest fix is to move the
         launcher above the band it must beat. It deliberately stops BELOW the
         notice band — see sc-consent-banner. */
      z-index: 1400;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 14px;
    }

    /* Hold Alt: the whole launcher dissolves and passes pointer events
       through so the page behind can be hovered and referenced (#313). Not
       display/visibility: focus and the draft stay in the composer. */
    .fab-root { transition: opacity 0.18s ease; }
    .fab-root.peeking { opacity: 0; pointer-events: none; }
    .fab-root.peeking * { pointer-events: none; }
    @media (prefers-reduced-motion: reduce) {
      .fab-root { transition: none; }
    }

    .fab {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: var(--sc-fab-size);
      height: var(--sc-fab-size);
      border-radius: 50%;
      border: 1px solid var(--sc-border);
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      color: var(--sc-accent-hot);
      cursor: pointer;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      transition: all 0.18s ease;
    }
    .fab:hover {
      border-color: var(--sc-accent-hot);
      box-shadow: 0 8px 28px rgba(255, 87, 34, 0.28);
      transform: translateY(-1px);
    }
    .fab:focus-visible {
      outline: none;
      border-color: var(--sc-accent-hot);
      box-shadow: 0 0 0 2px rgba(255, 87, 34, 0.4);
    }
    .fab.is-open { color: var(--sc-fg-1); }

    .panel {
      /* Docked size — kept roomy so several expanded threads stay visible at
         once without needing near-fullscreen (feedback fc5373d5). */
      width: min(var(--sc-feedback-dock-width), calc(100vw - 32px));
      height: min(42.5rem, calc(100vh - 120px));
      height: min(42.5rem, calc(100dvh - 120px));
      /* User-resizable: drag the corner grip to enlarge the chat window. */
      resize: both;
      min-width: 320px;
      min-height: 320px;
      max-width: calc(100vw - 32px);
      max-height: calc(100vh - 120px);
      max-height: calc(100dvh - 120px);
      display: flex;
      flex-direction: column;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      border: 1px solid var(--sc-border);
      border-radius: 12px;
      box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-glow);
      overflow: hidden;
    }
    /* Minimized: kept in the DOM (state preserved) but hidden. */
    .panel.minimized { display: none; }
    /* Maximized: one-click near-fullscreen. Breaks out of the bottom-right
       anchor to fill the viewport (leaving a small inset margin). */
    .panel.maximized {
      position: fixed;
      inset: 16px calc(16px + var(--sc-span-r, 0px)) 16px calc(16px + var(--sc-span-l, 0px));
      width: auto;
      height: auto;
      max-width: none;
      max-height: none;
      resize: none;
    }
    .panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 14px;
      border-bottom: 1px solid var(--sc-border);
    }
    .panel-title {
      font-family: var(--sc-font-display);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--sc-fg-0);
    }
    .panel-actions { display: inline-flex; align-items: center; gap: 4px; }
    .panel-min {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 28px;
      height: 28px;
      border-radius: 6px;
      border: 0;
      background: transparent;
      color: var(--sc-fg-2);
      font-size: 0.9rem;
      cursor: pointer;
      transition: all 0.16s ease;
    }
    .panel-min:hover { color: var(--sc-fg-0); background: rgba(255, 255, 255, 0.06); }
    .panel-min:focus-visible {
      outline: none;
      color: var(--sc-fg-0);
      box-shadow: 0 0 0 2px rgba(0, 212, 255, 0.35);
    }

    /* The embedded board fills the body and manages its own scroll, so the
       composer stays pinned below the history instead of overlapping it. */
    .panel-body {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .panel-wait { margin: auto; color: var(--sc-fg-2); }
    .panel-body sc-defer-error { margin: auto; }
    .panel-body sc-admin-feedback {
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-height: 0;
    }

    /* A phone on its side: the disc is 44px (--sc-fab-size, styles.scss), hugs the corner inside the safe areas. */
    @media (orientation: landscape) and (max-height: 500px) {
      .fab-root {
        right: max(var(--sc-fab-inset), env(safe-area-inset-right, 0px));
        bottom: calc(var(--sc-fab-inset) + env(safe-area-inset-bottom, 0px));
      }
    }
    @media (max-width: 720px) {
      .fab-root {
        /* The 16px phone inset now lives on --sc-fab-inset (styles.scss), so
           the lane a neighbour clears shrinks with the launcher. */
        /* Clear of the home indicator / gesture bar on a phone. */
        bottom: calc(var(--sc-fab-inset) + env(safe-area-inset-bottom, 0px) + var(--sc-launcher-lift, 0px));
        gap: 10px;
      }
      /* The sheet fills the screen (see .sc-sheet), so its head IS the app bar
         while it is open: give it the height a thumb expects and drop the
         maximize control — there is nothing left to maximize to. */
      /* The title starts on the sheet's one side gutter (--sc-pad-1, the
         same edge the content below uses) and the minimize button — a full
         touch target on a phone — sits in the corner instead of 14px in, so
         the bar stays one control tall. */
      .panel-head { min-height: 52px; padding: 2px 2px 2px var(--sc-pad-1); }
      .panel-maximize { display: none; }
      /* A panel left maximized at the desk would keep its 16px inset here and
         out-specify .sc-sheet's inset: 0. On a sheet the two states are the
         same state. */
      .panel.maximized { inset: 0; }
      /* ...and the launcher would float on top of its own sheet. The sheet's
         own minimize button is the way back out, and it puts the FAB back. */
      .panel:not(.minimized) ~ .fab { display: none; }
    }
  `],
})
export class FeedbackFabComponent {
  readonly roles = inject(RoleService);
  private readonly fabPrefs = inject(FeedbackFabPrefsService);
  private readonly panelNav = inject(PanelNavigationService);
  private readonly seeds = inject(FeedbackComposerSeedService);
  private readonly analytics = inject(AnalyticsService);
  private readonly spots = inject(FeedbackSpotService);
  readonly peek = inject(FeedbackPeekService);
  private readonly fabRoot = viewChild<ElementRef<HTMLElement>>('fabRoot');

  /**
   * Admin, and the launcher not switched off in Settings → Feedback. Hiding it
   * takes the whole board with it: the panel is only ever reachable through
   * this button, so leaving it mounted-but-buttonless would keep an invisible
   * overlay in the page for nothing.
   */
  /** B2: an admin with "Feedback am Ort" on gets the dock instead of this launcher and board. */
  private readonly dockGate = inject(FeedbackDockGate);
  readonly visible = computed(() => this.roles.isAdmin() && !this.dockGate.active() && this.fabPrefs.show());

  constructor() {
    // While the panel is open the page shows its reference spots (#243).
    effect((onCleanup) => {
      const el = this.isOpen() ? this.fabRoot()?.nativeElement : undefined;
      this.spots.setPanel('admin', el ?? null, draftScopes.adminNew);
      onCleanup(() => this.spots.setPanel('admin', null, draftScopes.adminNew));
    });
    let seen = this.panelNav.navigations();
    effect(() => {
      const n = this.panelNav.navigations();
      if (n === seen) return;
      seen = n;
      if (this.isPhoneSheet() && untracked(() => this.isOpen())) this.minimize();
    });
    // „Hingehen“ on a topic (#549): the page has the screen; the panel comes back on that topic.
    let jumps = this.panelNav.spotJumps();
    effect(() => {
      const n = this.panelNav.spotJumps();
      if (n === jumps) return;
      jumps = n;
      this.minimize();
    });
    // A page seeded a topic and wants the panel on screen (the telemetry
    // page's "report as topic"). Mount if needed, un-minimize either way; the
    // embedded board unfolds its composer on the same request.
    // The same for "open this topic" (a finding that already is one).
    let opens = this.seeds.panelRequests();
    effect(() => {
      const n = this.seeds.panelRequests();
      if (n === opens) return;
      opens = n;
      if (!untracked(() => this.visible())) return;
      this.mounted.set(true);
      this.minimized.set(false);
    });
  }

  /**
   * A link inside the panel routed the app underneath. Above 720px the panel is
   * a docked window and the page is visible next to it, so only the phone sheet
   * has to get out of the way (#517).
   */
  private isPhoneSheet(): boolean {
    return typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(max-width: 720px)').matches
      : false;
  }

  /** Whether the panel is in the DOM. Stays true once first opened so the
   *  embedded board keeps its state while minimized. */
  readonly mounted = signal(false);
  /** Whether the mounted panel is collapsed (hidden) rather than dismissed. */
  readonly minimized = signal(false);
  /** Whether the panel is expanded to near-fullscreen. Preserved while minimized. */
  readonly maximized = signal(false);
  /** Panel is visible when mounted and not minimized. */
  readonly isOpen = computed(() => this.mounted() && !this.minimized());

  /** One-click enlarge/restore between the docked size and near-fullscreen. */
  toggleMaximize() {
    this.maximized.update((m) => !m);
  }

  toggle(event: Event) {
    event.stopPropagation();
    if (!this.mounted()) {
      this.mounted.set(true);
      this.analytics.track('feedback:composer_open', { surface: 'fab' });
      this.minimized.set(false);
      return;
    }
    if (this.minimized()) this.analytics.track('feedback:composer_open', { surface: 'fab' });
    this.minimized.update((m) => !m);
  }

  /** Hide the panel without unmounting it — all board state is preserved. */
  minimize() {
    this.minimized.set(true);
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (!this.isOpen()) return;
    // Escape steps down: near-fullscreen → docked → minimized.
    if (this.maximized()) this.maximized.set(false);
    else this.minimize();
  }
}
