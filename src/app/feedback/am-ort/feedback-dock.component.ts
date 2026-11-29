import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RoleService } from '../../auth/role.service';
import { ImpersonationService } from '../../auth/impersonation.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { AdminTurnService } from '../../admin/feedback/am-ort/admin-turn.service';
import { FeedbackHeartbeatDotComponent } from '../../admin/feedback/am-ort/heartbeat-dot.component';
import { adminTurnPins } from './admin-slot';
import { DockPin, routePath } from './dock-pins';
import { FeedbackAimComponent } from './feedback-aim.component';
import { FeedbackBubbleComponent } from './feedback-bubble.component';
import { FeedbackDockGate } from './dock-gate';
import { FeedbackDockService } from './feedback-dock.service';
import { FeedbackOverviewComponent } from './feedback-overview.component';
import { FeedbackPinsLayerComponent } from './feedback-pins-layer.component';

/**
 * "Feedback am Ort" dock (A1, A8, R5) — replaces today's feedback launcher for
 * an admin or collaborator with the beta area on (B2, `FeedbackDockGate`).
 *
 * Folded, it is the familiar round launcher in the same corner (a yellow badge
 * counts questions waiting for this person, R5). Open, it is a pill toolbar:
 * „Melden“ (crosshair), the counters, „Alle Themen ›“ and minimise. Pins, the
 * crosshair layer, the bubble and the sheet are all children of this host, so
 * the host's `data-sc-capture-hide` keeps every one of them out of the page
 * screenshot.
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

      @if (dock.expanded()) {
        <div class="dock" role="toolbar" [attr.aria-label]="'feedbackDock.label' | translate">
          <span class="dt">{{ 'feedbackDock.title' | translate }}
            @if (admin()) { <sc-feedback-heartbeat-dot /> }
          </span>
          <button type="button" scAction tier="secondary" class="aim" [class.is-on]="aiming()"
                  [attr.aria-pressed]="aiming()" (click)="toggleAim()" aria-keyshortcuts="Alt+Shift+F"
                  [scTooltip]="'feedbackDock.reportKey' | translate">
            <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/></svg>
            <span class="lbl">{{ 'feedbackDock.report' | translate }}</span>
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
          <button type="button" class="dlink" [attr.aria-expanded]="dock.overviewOpen()" (click)="toggleOverview()">
            {{ 'feedbackDock.overview.open' | translate }} ›
          </button>
          <button type="button" scAction tier="tertiary" (click)="dock.minimize()"
                  [attr.aria-label]="'feedbackDock.minimize' | translate" [scTooltip]="'feedbackDock.minimize' | translate">
            <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 17h12"/></svg>
          </button>
        </div>
      } @else {
        <button type="button" class="fab" (click)="dock.expand()" aria-haspopup="true"
                [attr.aria-label]="(dock.counts().waiting > 0 ? 'feedbackDock.openWaiting' : 'feedbackDock.open') | translate: { count: dock.counts().waiting }"
                [scTooltip]="'feedbackDock.open' | translate" scTooltipTier="label">
          <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
            <path d="M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4V5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          </svg>
          @if (dock.counts().waiting > 0) {
            <span class="badge" aria-hidden="true">{{ dock.counts().waiting > 9 ? '9+' : dock.counts().waiting }}</span>
          }
        </button>
      }
    }
  `,
  styles: [`
    /* ds-new: feedback dock — pill toolbar in the launcher corner, StarUI candidate "dock". */
    .dock { position: fixed; z-index: 1400; right: var(--sc-fab-inset); bottom: var(--sc-fab-inset);
      display: flex; align-items: center; gap: 8px; max-width: calc(100vw - 2 * var(--sc-fab-inset)); box-sizing: border-box;
      padding: 4px 4px 4px 16px; border: 1px solid var(--sc-border); border-radius: 999px;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1)); box-shadow: 0 18px 48px rgba(0, 0, 0, 0.55), var(--sc-glow);
      font-size: max(0.82rem, var(--sc-fs-floor)); white-space: nowrap; }
    .dt { display: inline-flex; align-items: center; gap: 8px; font-family: var(--sc-font-display); letter-spacing: 0.08em; text-transform: uppercase; font-weight: 600; color: var(--sc-fg-0); }
    .aim.is-on { border-color: var(--sc-accent); color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 14%, transparent); }
    .sep { width: 1px; height: 20px; background: var(--sc-border); }
    .dc { padding: 4px; border: 0; border-radius: 4px; background: none; font: inherit; color: var(--sc-fg-1); }
    button.dc { cursor: pointer; font-weight: 600; }
    button.dc:focus-visible, .dlink:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .dc.is-q { color: var(--sc-warning); }
    .dc.is-hot { color: var(--sc-accent-hot); }
    .dlink { padding: 4px 8px; border: 0; border-radius: 4px; background: none; font: inherit; font-weight: 600; color: var(--sc-accent); cursor: pointer; }
    .dlink:hover { text-decoration: underline; }
    .fab { position: fixed; z-index: 1400; right: var(--sc-fab-inset); bottom: var(--sc-fab-inset);
      display: inline-flex; align-items: center; justify-content: center; width: var(--sc-fab-size); height: var(--sc-fab-size);
      border-radius: 50%; border: 1px solid var(--sc-border); background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1));
      color: var(--sc-accent); cursor: pointer; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45); transition: all 0.18s ease; }
    .fab:hover { border-color: var(--sc-accent); transform: translateY(-1px); }
    .fab:focus-visible { outline: none; border-color: var(--sc-accent); box-shadow: var(--sc-focus-ring); }
    .badge { position: absolute; top: -2px; right: -2px; min-width: 18px; height: 18px; padding: 0 4px; box-sizing: border-box;
      display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; background: var(--sc-warning);
      color: var(--sc-bg-0); font-size: max(0.66rem, var(--sc-fs-floor)); font-weight: 700; box-shadow: 0 0 0 2px var(--sc-bg-1); } /* ds-ok: badge digit inside a 18px pill, same as today's launcher */
    @media (max-width: 720px) {
      .dock, .fab { bottom: calc(var(--sc-fab-inset) + env(safe-area-inset-bottom, 0px) + var(--sc-launcher-lift, 0px)); }
      .dock { right: 8px; max-width: calc(100vw - 16px); padding-left: 8px; gap: 4px; }
      .dt, .sep { display: none; }
      .dc:not(button) { display: none; }
    }
    @media (prefers-reduced-motion: reduce) { .fab { transition: none; } }
  `],
})
export class FeedbackDockComponent {
  readonly gate = inject(FeedbackDockGate);
  readonly dock = inject(FeedbackDockService);
  private readonly roles = inject(RoleService);
  private readonly imp = inject(ImpersonationService);
  private readonly turn = inject(AdminTurnService);

  readonly aiming = computed(() => this.dock.mode() === 'aiming');
  /** Admin surfaces (heartbeat, "Du bist dran", admin pins) — never in a role preview. */
  readonly admin = computed(() => this.gate.active() && this.roles.isAdmin() && !this.imp.activeOrPending());
  readonly turnCount = computed(() => (this.admin() ? this.turn.count() : 0));
  private readonly adminPins = computed(() => adminTurnPins(this.turn.items()));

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

    // Alt+Shift+F starts „Melden“ from anywhere (never in a text field: Alt+Shift is not typing).
    const onKey = (e: KeyboardEvent) => {
      if (!this.gate.active() || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return;
      if (e.code !== 'KeyF') return;
      e.preventDefault();
      this.toggleAim();
    };
    document.addEventListener('keydown', onKey);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('keydown', onKey));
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
