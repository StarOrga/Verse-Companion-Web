import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { ImpersonationService } from '../../auth/impersonation.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { AdminTurnService } from '../../admin/feedback/am-ort/admin-turn.service';
import { FeedbackHeartbeatDotComponent } from '../../admin/feedback/am-ort/heartbeat-dot.component';
import { adminTurnPins } from './admin-slot';
import { DockPin, routePath } from './dock-pins';
import { FeedbackSpotService } from '../feedback-spot.service';
import { FeedbackAimComponent, pinLabel } from './feedback-aim.component';
import { FeedbackBubbleComponent } from './feedback-bubble.component';
import { FeedbackDockGate } from './dock-gate';
import { FeedbackDockService } from './feedback-dock.service';
import { FeedbackOverviewComponent } from './feedback-overview.component';
import { FeedbackPinsLayerComponent } from './feedback-pins-layer.component';

/**
 * "Feedback am Ort" dock (A1, A8, R5) — replaces today's feedback launcher for
 * an admin or collaborator with the beta area on (B2, `FeedbackDockGate`).
 *
 * One object, three states that grow out of each other: folded it is the round
 * launcher in the corner (a yellow badge counts questions waiting for this
 * person, R5); the launcher unfolds to the left into the pill toolbar —
 * „Melden“ (text box for the page at once, #463), the crosshair (point at a
 * spot first), the counters, „Alle Themen“ — and stays its right-hand
 * cap, now the fold-back button; „Alle Themen“ lifts the sheet out of the pill.
 * The unfold is a clip-path reveal of the always-rendered pill, so the launcher
 * never jumps (the tray is `inert` while folded).
 *
 * Alt+click — or Ctrl+click outside links and fields — anywhere on the page
 * opens a bubble at that element straight away (no crosshair step): the dock
 * hands `sc-feedback-capture` its sink while it is active.
 *
 * Pins, the crosshair layer, the bubble and the sheet are all children of this
 * host, so the host's `data-sc-capture-hide` keeps every one of them out of
 * the page screenshot.
 */
@Component({
  selector: 'sc-feedback-dock',
  standalone: true,
  imports: [
    TranslatePipe,
    ScActionDirective,
    ScTooltipDirective,
    FeedbackAimComponent,
    FeedbackPinsLayerComponent,
    FeedbackBubbleComponent,
    FeedbackOverviewComponent,
    FeedbackHeartbeatDotComponent,
  ],
  host: { 'data-sc-capture-hide': '' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (gate.active()) {
      <sc-feedback-pins-layer (pinOpen)="openPin($event.pin, $event.anchor)" />
      <sc-feedback-aim />
      <sc-feedback-bubble />
      <sc-feedback-overview />

      <div class="wrap" [class.open]="dock.expanded()" [class.sheet]="dock.overviewOpen()">
        <div class="dock">
          <div class="tray" role="toolbar" [attr.aria-label]="'feedbackDock.label' | translate"
               [attr.inert]="dock.expanded() ? null : ''">
            <span class="dt">{{ 'feedbackDock.title' | translate }}
              @if (admin()) { <sc-feedback-heartbeat-dot /> }
            </span>
            <!-- #463: „Melden“ opens the text box for this page at once; pointing at a spot is the crosshair beside it. -->
            <button #reportBtn type="button" scAction tier="secondary" class="report" (click)="report()"
                    aria-keyshortcuts="Alt+Shift+F" [scTooltip]="'feedbackDock.reportNow' | translate">
              <!-- Pencil on a speech bubble: write a report. Same 24-grid, round caps and stroke as every scAction icon. -->
              <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M11 4H5a2 2 0 0 0-2 2v14l4-4h11a2 2 0 0 0 2-2v-3"/><path d="M17.5 3.5a2.12 2.12 0 0 1 3 3L14 13l-4 1 1-4z"/></svg>
              <span class="lbl">{{ 'feedbackDock.report' | translate }}</span>
            </button>
            <button type="button" scAction tier="tertiary" class="aim" [class.is-on]="aiming()"
                    [attr.aria-pressed]="aiming()" (click)="toggleAim()"
                    [attr.aria-label]="'feedbackDock.aimSpot' | translate" [scTooltip]="'feedbackDock.aimSpot' | translate">
              <!-- Crosshair: ring, centre dot, four ticks that stop at the ring (the aim hint bar draws the same). -->
              <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle class="dot" cx="12" cy="12" r="1.25"/><path d="M12 2.5V6M12 18v3.5M2.5 12H6M18 12h3.5"/></svg>
            </button>
            <span class="sep" aria-hidden="true"></span>
            <span class="dc">{{ 'feedbackDock.counts' | translate: { drafts: dock.counts().drafts, here: dock.counts().here } }}</span>
            @if (dock.counts().waiting > 0) {
              <button type="button" class="dc is-q" (click)="openWaiting()">
                {{ 'feedbackDock.waiting' | translate: { count: dock.counts().waiting } }}
              </button>
            }
            @if (turnCount() > 0) {
              <button type="button" class="dc is-hot" (click)="openWaiting()">
                {{ 'feedbackDock.yourTurn' | translate: { count: turnCount() } }}<span class="sc-sr-only"> {{ 'feedbackDock.adminOnly' | translate }}</span>
              </button>
            }
            <button type="button" class="dlink" [class.is-on]="dock.overviewOpen()" [attr.aria-expanded]="dock.overviewOpen()" (click)="toggleOverview()">
              {{ 'feedbackDock.overview.open' | translate }} <span class="chev" aria-hidden="true">›</span>
            </button>
          </div>
          <!-- The launcher stays the pill's right-hand cap: it unfolds the dock and folds it back. -->
          <button type="button" class="fab" (click)="toggleDock()" [attr.aria-expanded]="dock.expanded()"
                  [attr.aria-label]="fabLabel() | translate: { count: dock.counts().waiting }"
                  [scTooltip]="(dock.expanded() ? 'feedbackDock.minimize' : 'feedbackDock.open') | translate" scTooltipTier="label">
            <svg class="ico ico-chat" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4V5z" />
            </svg>
            <svg class="ico ico-fold" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l6 6-6 6M12 6l6 6-6 6" /></svg>
          </button>
        </div>
        @if (dock.counts().waiting > 0) {
          <span class="badge" aria-hidden="true">{{ dock.counts().waiting > 9 ? '9+' : dock.counts().waiting }}</span>
        }
      </div>
    }
  `,
  styles: [`
    /* ds-new: feedback dock — launcher that unfolds into a pill toolbar in its corner, StarUI candidate "dock". */
    .wrap { --dock-ease: cubic-bezier(0.22, 1, 0.36, 1); --dock-t: 360ms;
      position: fixed; z-index: 1400; right: var(--sc-fab-inset); bottom: var(--sc-fab-inset);
      max-width: calc(100vw - 2 * var(--sc-fab-inset)); pointer-events: none;
      filter: drop-shadow(0 12px 24px rgba(0, 0, 0, 0.5)); }
    .dock { position: relative; display: flex; align-items: center; height: var(--sc-fab-size); box-sizing: border-box;
      border-radius: 999px; background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      font-size: max(0.82rem, var(--sc-fs-floor)); white-space: nowrap; pointer-events: auto;
      /* Folded: only the right-hand circle shows (clip-path also clips hit-testing). */
      clip-path: inset(0 0 0 calc(100% - var(--sc-fab-size)) round 999px);
      transition: clip-path var(--dock-t) var(--dock-ease); }
    .open .dock { clip-path: inset(0 0 0 0 round 999px); }
    /* The pill's outline; folded, the launcher's own ring draws the circle. */
    .dock::before { content: ''; position: absolute; inset: 0; border: 1px solid var(--sc-border); border-radius: inherit;
      pointer-events: none; transition: border-color 0.2s ease; }
    .sheet .dock::before { border-color: color-mix(in srgb, var(--sc-accent) 45%, var(--sc-border)); }
    /* Full dock height: the tray clips for the fold, and at content height it cut the pill's glow and the focus rings. */
    .tray { align-self: stretch; display: flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; padding: 0 4px 0 20px;
      opacity: 0; transform: translateX(24px); transition: opacity 140ms ease, transform var(--dock-t) var(--dock-ease); }
    .open .tray { opacity: 1; transform: none; transition: opacity 220ms ease 90ms, transform var(--dock-t) var(--dock-ease); }
    .dt { display: inline-flex; align-items: center; gap: 8px; font-family: var(--sc-font-display); letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600; color: var(--sc-fg-0); }
    /* ds-ok: in the dock the crosshair stands as a 36px circle, level with the „Melden“ pill beside it; both icons 18px. */
    .aim .sc-action-icon { width: 18px; height: 18px; }
    .aim .dot { fill: currentColor; stroke: none; }
    @media (pointer: fine) { .aim.sc-action--tertiary { width: 36px; height: 36px; border-radius: 999px; } }
    .aim.is-on { color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 14%, transparent); }
    .aim.is-on:not(:focus-visible) {
      box-shadow: inset 0 0 0 1px var(--sc-accent); }
    .sep { flex: none; width: 1px; height: 20px; background: var(--sc-border); }
    .dc { padding: 4px; border: 0; border-radius: 4px; background: none; font: inherit; color: var(--sc-fg-1); }
    button.dc { cursor: pointer; font-weight: 600; }
    button.dc:hover { background: color-mix(in srgb, currentColor 10%, transparent); }
    button.dc:focus-visible, .dlink:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    /* Inset: the launcher is exactly the folded clip circle, an outer ring would be cut off. */
    .fab:focus-visible { outline: none; border-color: var(--sc-accent); box-shadow: var(--sc-focus-ring-inset); }
    .dc.is-q { color: var(--sc-warning); }
    .dc.is-hot { color: var(--sc-accent-hot); }
    .dlink { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border: 0; border-radius: 999px; background: none;
      font: inherit; font-weight: 600; color: var(--sc-accent); cursor: pointer; transition: background 0.16s ease; }
    .dlink:hover, .dlink.is-on { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .chev { display: inline-block; transition: transform 0.22s var(--dock-ease); }
    .dlink.is-on .chev { transform: rotate(-90deg); }
    .fab { position: relative; z-index: 1; flex: none; display: grid; place-items: center; padding: 0;
      width: var(--sc-fab-size); height: var(--sc-fab-size); box-sizing: border-box; border-radius: 50%;
      border: 1px solid var(--sc-border); background: transparent; color: var(--sc-accent); cursor: pointer;
      transition: border-color 0.2s ease, background 0.2s ease; }
    .fab:hover { border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
    .open .fab { border-color: transparent; }
    .open .fab:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); }
    .ico { grid-area: 1 / 1; width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round;
      transition: opacity 0.2s ease, transform var(--dock-t) var(--dock-ease); }
    .ico-fold { width: 20px; height: 20px; opacity: 0; transform: rotate(-90deg) scale(0.6); }
    .open .ico-chat { opacity: 0; transform: rotate(90deg) scale(0.6); }
    .open .ico-fold { opacity: 1; transform: none; }
    .badge { position: absolute; top: -2px; right: -2px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box;
      display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--sc-warning);
      color: var(--sc-bg-0); font-size: max(0.66rem, var(--sc-fs-floor)); font-weight: 700; box-shadow: 0 0 0 2px var(--sc-bg-1);
      transition: opacity 0.16s ease, transform 0.22s var(--dock-ease); } /* ds-ok: badge digit inside a 18px pill, same as the old launcher */
    /* Open, the count lives in the pill („N wartet auf dich“). */
    .open .badge { opacity: 0; transform: scale(0.4); }
    @media (max-width: 720px) {
      .wrap { bottom: calc(var(--sc-fab-inset) + env(safe-area-inset-bottom, 0px) + var(--sc-launcher-lift, 0px));
        max-width: calc(100vw - var(--sc-fab-inset) - 8px); }
      .tray { padding-left: 8px; gap: 4px; }
      .dt, .sep { display: none; }
      .dc:not(button) { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .dock, .tray, .open .tray, .ico, .badge, .chev, .fab, .dlink, .dock::before { transition: none; }
    }
  `],
})
export class FeedbackDockComponent {
  readonly gate = inject(FeedbackDockGate);
  readonly dock = inject(FeedbackDockService);
  private readonly roles = inject(RoleService);
  private readonly imp = inject(ImpersonationService);
  private readonly turn = inject(AdminTurnService);
  private readonly spots = inject(FeedbackSpotService);
  private readonly translate = inject(TranslateService);

  private readonly reportBtn = viewChild<ElementRef<HTMLElement>>('reportBtn');

  readonly aiming = computed(() => this.dock.mode() === 'aiming');
  /** Admin surfaces (heartbeat, "Du bist dran", admin pins) — never in a role preview. */
  readonly admin = computed(() => this.gate.active() && this.roles.isAdmin() && !this.imp.activeOrPending());
  readonly turnCount = computed(() => (this.admin() ? this.turn.count() : 0));
  private readonly adminPins = computed(() => adminTurnPins(this.turn.items()));
  readonly fabLabel = computed(() => {
    if (this.dock.expanded()) return 'feedbackDock.minimize';
    return this.dock.counts().waiting > 0 ? 'feedbackDock.openWaiting' : 'feedbackDock.open';
  });

  constructor() {
    // Bundle R's AdminTurnService feeds "Du bist dran N" and the admin pins; it
    // polls only while an admin dock holds it.
    let release: (() => void) | null = null;
    effect(() => {
      const admin = this.admin();
      untracked(() => {
        if (admin && !release) {
          release = this.turn.hold();
          this.dock.setAdminPins(this.adminPins);
        } else if (!admin && release) {
          release();
          release = null;
          this.dock.setAdminPins(null);
        }
      });
    });
    inject(DestroyRef).onDestroy(() => release?.());

    // Gate off (beta switched off, role lost): leave nothing open behind.
    effect(() => {
      if (!this.gate.active()) untracked(() => this.dock.minimize());
    });

    // Alt/Ctrl+click on the page opens a bubble right there (sc-feedback-capture
    // owns the gesture rules: Ctrl+click never inside a link or a text field).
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

    // A bubble belongs to its page: another page folds it into its pin.
    let lastPath = routePath(this.dock.route());
    effect(() => {
      const path = routePath(this.dock.route());
      if (path === lastPath) return;
      lastPath = path;
      untracked(() => {
        if (this.dock.bubble()) this.dock.collapse();
        if (this.dock.mode() === 'aiming') this.dock.cancelAim();
      });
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
    else void this.dock.expand();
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

  toggleOverview(): void {
    if (this.dock.overviewOpen()) this.dock.closeOverview();
    else this.dock.openOverview();
  }

  openWaiting(): void {
    this.dock.overviewFilter.set('waiting');
    this.dock.overviewScope.set('all');
    this.dock.openOverview();
  }

  openPin(pin: DockPin, anchor: Element | null): void {
    // Admin pins are worked in bundle R's rows in the sheet (Freigabe / Rückfrage / Abnahme).
    if (pin.kind === 'admin') {
      this.openWaiting();
      return;
    }
    this.dock.openPin(pin, anchor);
  }
}
