import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { followFullscreen } from '../../core/fullscreen-follow';
import { ImpersonationService } from '../../auth/impersonation.service';
import { ScDialogDirective } from '../../shared/dialog/sc-dialog.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { AuthService } from '../../auth/auth.service';
import { ProfileService } from '../../auth/profile.service';
import { AdminTurnService } from '../../admin/feedback/am-ort/admin-turn.service';
import { FeedbackHeartbeatDotComponent } from '../../admin/feedback/am-ort/heartbeat-dot.component';
import { UserFeedbackService } from '../user-feedback.service';
import { DockPin, routePath } from './dock-pins';
import { FeedbackSpotService } from '../feedback-spot.service';
import { FeedbackAimComponent, pinLabel } from './feedback-aim.component';
import { FeedbackBubbleComponent } from './feedback-bubble.component';
import { FeedbackDockGate } from './dock-gate';
import { DockView, FeedbackDockService, TopicSource } from './feedback-dock.service';
import { FeedbackPanelComponent } from './feedback-panel.component';
import { FeedbackPinsLayerComponent } from './feedback-pins-layer.component';
import { PanelIconComponent, PanelIconName } from './panel-icons.component';
import { boardTopics, ownTopics, withOwnQuestions } from './panel-topics';

/**
 * "Feedback am Ort" dock (A1, A8, R5) — replaces today's feedback launcher for
 * an admin or collaborator with the beta area on (B2, `FeedbackDockGate`).
 *
 * One object that grows out of its corner. Folded it is the round launcher (a
 * yellow badge counts questions waiting for this person, R5). Open it is a bar
 * of two equal groups: what you do („Melden“ opens the text box for the page at
 * once, #463; „Zeigen“ points at a spot first) and what you see („Nadeln“ on
 * this page, „Themen“, „Seiten“; the active one closes again). The panel stands
 * on the bar, as wide as it, one surface with it and always the same height.
 * The unfold is a clip-path reveal of the always-rendered bar, so the launcher
 * never jumps (the tray is `inert` while folded).
 *
 * Ctrl+Alt+click (#540) anywhere on the page
 * opens a bubble at that element straight away (no crosshair step): the dock
 * hands `sc-feedback-capture` its sink while it is active.
 *
 * Pins, the crosshair layer, the bubble and the panel are all children of this
 * host, so the host's `data-sc-capture-hide` keeps every one of them out of
 * the page screenshot.
 */
@Component({
  selector: 'sc-feedback-dock',
  standalone: true,
  imports: [
    TranslatePipe,
    ScDialogDirective,
    ScTooltipDirective,
    FeedbackAimComponent,
    FeedbackPinsLayerComponent,
    FeedbackBubbleComponent,
    FeedbackPanelComponent,
    FeedbackHeartbeatDotComponent,
    PanelIconComponent,
  ],
  host: { 'data-sc-capture-hide': '' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (gate.active()) {
      <sc-feedback-pins-layer (pinOpen)="openPin($event)" />
      <sc-feedback-aim />
      <sc-feedback-bubble />

      @let view = dock.shownView();
      <div class="wrap" [class.open]="dock.expanded()" [class.has-panel]="!!view" [class.is-large]="dock.large()" (keydown.escape)="onEscape($event)">
        @if (view) {
          <sc-feedback-panel class="panel" animate.enter="panel-in" [class.is-line]="view === 'pins'" [admin]="admin()"
                             scDialog [scDialogModal]="false" scDialogInitialFocus="container" (scDialogEscape)="dock.back()"
                             role="dialog" [attr.aria-label]="'feedbackDock.title' | translate" />
        }
        <div class="shade">
          <div class="bar">
            <div class="tray" role="toolbar" [attr.aria-label]="'feedbackDock.label' | translate" [attr.inert]="dock.expanded() ? null : ''">
              <span class="logo"><sc-panel-icon name="bubble" />@if (admin()) { <sc-feedback-heartbeat-dot /> }</span>
              <span class="grp is-act">
                <button #reportBtn type="button" class="report" (click)="report()" aria-keyshortcuts="Alt+Shift+F"
                        [scTooltip]="'feedbackDock.reportNow' | translate">{{ 'feedbackDock.report' | translate }}</button>
                <button type="button" [class.is-on]="aiming()" [attr.aria-pressed]="aiming()" (click)="toggleAim()"
                        [scTooltip]="'feedbackDock.aimSpot' | translate">{{ 'feedbackDock.point' | translate }}</button>
              </span>
              <span class="grp is-view" role="group" [attr.aria-label]="'feedbackDock.view.label' | translate">
                @for (v of views(); track v.view) {
                  <button type="button" [class.is-on]="view === v.view" [attr.aria-pressed]="view === v.view" (click)="dock.toggleView(v.view)"
                          [attr.aria-label]="ariaOf(v.view)"
                          [scTooltip]="(view === v.view ? 'feedbackDock.view.close' : 'feedbackDock.view.' + v.view + 'Hint') | translate">
                    <sc-panel-icon [name]="v.icon" /><span>{{ 'feedbackDock.view.' + v.view | translate }}</span>
                    @if (v.view === 'topics' && waiting()) { <b class="count" [class.is-hot]="admin()" aria-hidden="true">{{ waiting() > 99 ? '99+' : waiting() }}</b> }
                  </button>
                }
              </span>
            </div>
            <!-- The launcher stays the bar's right-hand cap: it unfolds the dock and folds it back. -->
            <button type="button" class="fab" (click)="toggleDock()" [attr.aria-expanded]="dock.expanded()"
                    [attr.aria-label]="fabLabel() | translate: { count: dock.ownWaiting() }"
                    [scTooltip]="(dock.expanded() ? 'feedbackDock.minimize' : 'feedbackDock.open') | translate" scTooltipTier="label">
              <sc-panel-icon class="ico ico-chat" name="bubble" /><sc-panel-icon class="ico ico-fold" name="fold" />
            </button>
          </div>
        </div>
        @if (dock.ownWaiting() > 0) {
          <span class="badge" aria-hidden="true">{{ dock.ownWaiting() > 9 ? '9+' : dock.ownWaiting() }}</span>
        }
      </div>
    }
  `,
  styles: [`
    /* ds-new: feedback dock — launcher that unfolds into a bar in its corner and carries a docked panel, StarUI candidate "dock". */
    :host { --sc-dock-ease: cubic-bezier(0.22, 1, 0.36, 1); --sc-dock-line: color-mix(in srgb, var(--sc-accent) 34%, transparent); }
    .wrap { --t: 340ms; --bar: 56px; --edge: var(--sc-fab-inset);
      position: fixed; z-index: 1400; right: calc(var(--edge) + var(--sc-span-r, 0px)); bottom: var(--sc-fab-inset); display: flex; flex-direction: column;
      width: min(var(--sc-feedback-panel-width), calc(100vw - 2 * var(--edge))); pointer-events: none; transition: width var(--t) var(--sc-dock-ease); }
    .shade { filter: drop-shadow(0 12px 24px rgba(0, 0, 0, 0.5)); }
    .bar { position: relative; display: flex; align-items: center; height: var(--bar); box-sizing: border-box; white-space: nowrap; pointer-events: auto;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1)); font-size: max(14px, var(--sc-fs-floor));
      /* Folded: only the launcher's circle shows (clip-path also clips hit-testing). */
      clip-path: inset(calc(100% - var(--sc-fab-size)) 0 0 calc(100% - var(--sc-fab-size)) round 28px);
      transition: clip-path var(--t) var(--sc-dock-ease); }
    .open .bar { clip-path: inset(0 0 0 0 round 28px); }
    .has-panel .bar { clip-path: inset(0 0 0 0 round 0 0 28px 28px); background: var(--sc-bg-1); }
    /* The bar's outline; folded, the launcher's own ring draws the circle. */
    .bar::before { content: ''; position: absolute; inset: 0; border: 1px solid var(--sc-dock-line); border-radius: 28px; pointer-events: none; }
    .has-panel .bar::before { border-radius: 0 0 28px 28px; }

    /* One height for every view, so nothing jumps; only the pins view is a line. */
    .panel { box-sizing: border-box; height: min(480px, var(--room)); overflow: hidden; pointer-events: auto; border: 1px solid var(--sc-dock-line); border-bottom: 0; border-radius: 8px 8px 0 0;
      --room: calc(100dvh - 2 * var(--sc-fab-inset) - var(--bar) - env(safe-area-inset-bottom, 0px) - var(--sc-launcher-lift, 0px)); background: #0a1e2b; /* ds-ok: one step under the canvas, the well the tabs stand in */
      box-shadow: 0 18px 36px rgba(0, 0, 0, 0.55); transition: height var(--t) var(--sc-dock-ease); }
    .panel.is-line { height: 49px; }
    .panel:focus { outline: none; }
    .is-large { width: calc(100vw - 2 * var(--edge)); }
    .is-large .panel { height: var(--room); }
    .panel-in { animation: panel-in var(--t) var(--sc-dock-ease); }
    @keyframes panel-in { from { height: 0; } }

    .tray { flex: 1; min-width: 0; align-self: stretch; display: flex; align-items: center; gap: 8px; padding-left: 8px;
      opacity: 0; transform: translateX(24px); transition: opacity 140ms ease, transform var(--t) var(--sc-dock-ease); }
    .open .tray { opacity: 1; transform: none; transition: opacity 220ms ease 90ms, transform var(--t) var(--sc-dock-ease); }
    .logo { position: relative; flex: none; display: grid; place-items: center; width: 40px; height: 40px; color: var(--sc-fg-1); --icon: 20px; }
    /* The dot sits on the icon's corner, with a ring of the bar around it. */
    .logo sc-feedback-heartbeat-dot { position: absolute; top: 8px; right: 7px; border-radius: 50%; box-shadow: 0 0 0 2px var(--sc-bg-1); }
    /* ds-new: pill group of equal text buttons, used once for actions and once as a view switch; StarUI candidate "pill group". */
    .grp { flex: none; display: flex; align-items: center; height: 36px; box-sizing: border-box; padding: 3px; border-radius: 999px; box-shadow: inset 0 0 0 1px var(--sc-dock-line); }
    .grp button { position: relative; display: flex; align-items: center; justify-content: center; height: 30px; padding: 0 14px; border: 0; border-radius: 999px; background: none;
      font: 500 max(14px, var(--sc-fs-floor)) / 1 var(--sc-font-body); color: var(--sc-fg-1); cursor: pointer; transition: background 0.16s ease, color 0.16s ease; }
    .grp button:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); color: var(--sc-fg-0); }
    .is-act button, .is-act button:hover { color: var(--sc-accent); font-weight: 600; }
    .is-act button + button::before { content: ''; position: absolute; left: 0; top: 7px; bottom: 7px; width: 1px; background: var(--sc-dock-line); }
    .is-view { margin-left: auto; background: color-mix(in srgb, var(--sc-bg-0) 40%, transparent); }
    .is-view sc-panel-icon { display: none; }
    .grp button.is-on { background: var(--sc-accent); color: var(--sc-bg-0); }
    .grp button.is-on:hover { background: color-mix(in srgb, var(--sc-accent) 75%, var(--sc-fg-0)); }
    .grp button:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .count { display: grid; place-items: center; min-width: 20px; height: 20px; box-sizing: border-box; margin: 0 -8px 0 4px; padding: 0 4px; border-radius: 999px;
      background: var(--sc-warning); color: var(--sc-bg-0); font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .count.is-hot { background: var(--sc-accent-hot); color: var(--sc-fg-0); }

    .fab { position: relative; z-index: 1; flex: none; align-self: flex-end; display: grid; place-items: center; padding: 0;
      width: var(--sc-fab-size); height: var(--sc-fab-size); box-sizing: border-box; border-radius: 50%;
      border: 1px solid var(--sc-border); background: transparent; color: var(--sc-accent); cursor: pointer;
      transition: border-color 0.2s ease, background 0.2s ease; }
    .fab:hover { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
    /* Inset: the launcher is exactly the folded clip circle, an outer ring would be cut off. */
    .fab:focus-visible { outline: none; border-color: var(--sc-accent); box-shadow: var(--sc-focus-ring-inset); }
    .open .fab { align-self: center; border-color: transparent; color: var(--sc-fg-1); }
    .open .fab:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); color: var(--sc-fg-0); }
    .ico { grid-area: 1 / 1; --icon: 24px; --icon-stroke: 2; transition: opacity 0.2s ease, transform var(--t) var(--sc-dock-ease); }
    .ico-fold { --icon: 20px; opacity: 0; transform: rotate(-90deg) scale(0.6); }
    .open .ico-chat { opacity: 0; transform: rotate(90deg) scale(0.6); }
    .open .ico-fold { opacity: 1; transform: none; }
    .badge { position: absolute; bottom: calc(var(--sc-fab-size) - 16px); right: -2px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box;
      display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--sc-warning);
      color: var(--sc-bg-0); font-size: max(0.66rem, var(--sc-fs-floor)); font-weight: 700; box-shadow: 0 0 0 2px var(--sc-bg-1);
      transition: opacity 0.16s ease, transform 0.22s var(--sc-dock-ease); } /* ds-ok: badge digit inside a 18px pill, same as the old launcher */
    /* Open, the count stands on „Themen“. */
    .open .badge { opacity: 0; transform: scale(0.4); }
    @media (max-width: 720px) {
      .wrap { bottom: calc(var(--sc-fab-inset) + env(safe-area-inset-bottom, 0px) + var(--sc-launcher-lift, 0px)); }
      .wrap.open { --edge: 12px; }
      .panel { height: min(528px, var(--room)); }
      .tray { gap: 4px; }
      .logo { display: none; }
      .grp { height: 44px; padding: 2px; }
      .grp button { height: 40px; min-height: 0; padding: 0 12px; }
      .is-act button + button::before { top: 12px; bottom: 12px; }
      .is-view button { width: 44px; min-width: 0; padding: 0; --icon: 20px; }
      .is-view sc-panel-icon { display: block; }
      .is-view button > span { display: none; }
      .count { position: absolute; top: -6px; right: -2px; margin: 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      .wrap, .panel, .bar, .tray, .open .tray, .ico, .badge, .fab, .grp button { transition: none; }
      .panel-in { animation: none; }
    }
  `],
})
export class FeedbackDockComponent {
  readonly gate = inject(FeedbackDockGate);
  readonly dock = inject(FeedbackDockService);
  private readonly roles = inject(RoleService);
  private readonly imp = inject(ImpersonationService);
  private readonly turn = inject(AdminTurnService);
  private readonly auth = inject(AuthService);
  private readonly profile = inject(ProfileService);
  private readonly spots = inject(FeedbackSpotService);
  private readonly feedback = inject(UserFeedbackService);
  private readonly translate = inject(TranslateService);

  private readonly injector = inject(Injector);
  private readonly panel = viewChild(FeedbackPanelComponent, { read: ElementRef<HTMLElement> });
  private readonly reportBtn = viewChild<ElementRef<HTMLElement>>('reportBtn');

  readonly aiming = computed(() => this.dock.mode() === 'aiming');
  /** Admin surfaces (heartbeat, the whole board) — never in a role preview. */
  readonly admin = computed(() => this.gate.active() && this.roles.isAdmin() && !this.imp.activeOrPending());
  /** The switch on the right; „Nadeln“ only stands there while topics hang on this page. */
  readonly views = computed<{ view: DockView; icon: PanelIconName }[]>(() => [
    ...(this.dock.hasPins() ? [{ view: 'pins' as const, icon: 'pin' as const }] : []),
    { view: 'topics', icon: 'list' },
    { view: 'pages', icon: 'pages' },
  ]);
  /** What waits on this person; not while the topics or pages are on show, they say it themselves. */
  readonly waiting = computed(() => {
    const view = this.dock.shownView();
    return view === null || view === 'pins' ? this.dock.turn().length : 0;
  });
  readonly fabLabel = computed(() => {
    if (this.dock.expanded()) return 'feedbackDock.minimize';
    return this.dock.ownWaiting() > 0 ? 'feedbackDock.openWaiting' : 'feedbackDock.open';
  });
  /** The admin's topics: the whole board, with their own open questions on their own side. */
  private readonly boardSource: TopicSource = {
    topics: computed(() =>
      withOwnQuestions(boardTopics(this.turn.boardRows(), this.turn.boardThreads(), this.turn.items()), ownTopics(this.feedback.topics())),
    ),
    loaded: this.turn.loaded,
    error: this.turn.errorKey,
    people: computed(() => {
      const id = this.auth.user()?.id;
      return { me: id ? { id, username: this.profile.username(), display_name: null } : null, admins: this.turn.admins() };
    }),
    refresh: () => void this.turn.refresh(),
  };

  constructor() {
    // The board feeds an admin's panel and pins; it is polled only while an admin dock holds it.
    let release: (() => void) | null = null;
    effect(() => {
      const admin = this.admin();
      untracked(() => {
        if (admin && !release) {
          release = this.turn.hold();
          this.dock.setTopicSource(this.boardSource);
        } else if (!admin && release) {
          release();
          release = null;
          this.dock.setTopicSource(null);
        }
      });
    });
    inject(DestroyRef).onDestroy(() => release?.());

    // An element in full screen (the gallery lightbox) hides the shell: the dock goes in with it (#496).
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    let unfollow: (() => void) | null = null;
    afterNextRender(() => (unfollow = followFullscreen(host)));
    inject(DestroyRef).onDestroy(() => unfollow?.());

    // Gate off (beta switched off, role lost): leave nothing open behind.
    effect(() => {
      if (!this.gate.active()) untracked(() => this.dock.minimize());
    });

    // A link to a topic about the panel itself (#561).
    effect(() => {
      this.dock.route();
      if (this.gate.active()) untracked(() => this.dock.takeLink());
    });

    // Ctrl+Alt+click on the page opens a bubble right there (sc-feedback-capture
    // owns the gesture rules, #540).
    const sink = (el: Element) => {
      const label = pinLabel(el, this.spots.spots(), (key, params) => this.translate.instant(key, params) as string);
      void this.dock.pick(el, label, 'modifier_click');
    };
    effect(() => {
      const on = this.gate.active();
      untracked(() => this.spots.captureSink.set(on ? sink : null));
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.spots.captureSink() === sink) this.spots.captureSink.set(null);
    });

    // Another page: text being written goes along (#480).
    let lastPath = routePath(this.dock.route());
    effect(() => {
      const path = routePath(this.dock.route());
      if (path === lastPath) return;
      lastPath = path;
      untracked(() => this.dock.followRoute());
    });

    // Alt+Shift+F is „Melden“ from anywhere (never in a text field: Alt+Shift is not typing).
    const onKey = (e: KeyboardEvent) => {
      if (!this.gate.active() || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (e.code !== 'KeyF') return;
      e.preventDefault();
      this.report();
    };
    document.addEventListener('keydown', onKey);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('keydown', onKey));
  }

  toggleDock(): void {
    if (this.dock.expanded()) this.dock.minimize();
    else void this.dock.expand('pins');
  }

  /** „Melden“: the bubble for the whole page, rising out of the button, text box focused. */
  report(): void {
    if (this.aiming()) this.dock.cancelAim();
    void this.dock.report(this.translate.instant('feedbackDock.bubble.wholePage') as string, this.reportBtn()?.nativeElement ?? null);
  }

  toggleAim(): void {
    if (this.aiming()) this.dock.cancelAim();
    else this.dock.startAim();
  }

  /** The switch's label for assistive tech, with what waits behind „Themen“. */
  ariaOf(view: DockView): string {
    const name = this.translate.instant(`feedbackDock.view.${view}`) as string;
    const n = view === 'topics' ? this.waiting() : 0;
    return n ? `${name}, ${this.translate.instant('feedbackDock.waiting', { count: n })}` : name;
  }

  /** A topic's pin brings its topic up, with the focus, so Escape closes it and Tab goes on inside (a bubble takes it itself). */
  openPin(pin: DockPin): void {
    this.dock.openPin(pin);
    if (this.dock.shownView() === 'pins') return;
    afterNextRender(() => this.panel()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }

  /** Escape on the bar closes the panel above it like Escape inside it. */
  onEscape(ev: Event): void {
    if (ev.defaultPrevented || !this.dock.shownView()) return;
    ev.preventDefault();
    this.dock.back();
  }
}
