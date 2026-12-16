import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { feedbackErrorKey } from './dock-errors';
import { RoleService } from '../../auth/role.service';
import { isPlainLeftClick } from '../../core/modified-click.util';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScDialogDirective } from '../../shared/dialog/sc-dialog.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { UserFeedbackService } from '../user-feedback.service';
import { FeedbackAdminTurnComponent } from '../../admin/feedback/am-ort/feedback-admin-turn.component';
import { FeedbackHeartbeatDotComponent } from '../../admin/feedback/am-ort/heartbeat-dot.component';
import { BOARD_FOLD_PARAM } from '../../admin/feedback/feedback.types';
import { ImpersonationService } from '../../auth/impersonation.service';
import {
  DockPin,
  OverviewFilter,
  overviewCounts,
  overviewGroups,
  pinTone,
  routeLink,
  routePath,
} from './dock-pins';
import { FeedbackDockService } from './feedback-dock.service';

const FILTERS: readonly OverviewFilter[] = ['all', 'waiting', 'received', 'in_progress', 'live', 'drafts'];

/**
 * „Alle Themen“ (A10): every pin of this person in one sheet — the „Nadeln
 * zeigen“ switch, Diese Seite | Überall, a state filter and the groups Wartet
 * auf dich / Eingegangen / In Arbeit / Live / Entwürfe.
 *
 * Admins get bundle R's „Wartet auf dich“ section (Freigabe / Rückfrage /
 * Abnahme, `sc-feedback-admin-turn`) at the top; admin pins are therefore
 * not repeated in the groups below it.
 */
@Component({
  selector: 'sc-feedback-overview',
  standalone: true,
  imports: [TranslatePipe, RouterLink, ScActionDirective, ScDialogDirective, ScSegmentedComponent, FeedbackAdminTurnComponent, FeedbackHeartbeatDotComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (dock.overviewOpen()) {
      <aside class="sheet" animate.enter="sheet-in" animate.leave="sheet-out" role="dialog" aria-modal="false" [attr.aria-label]="'feedbackDock.overview.title' | translate"
             scDialog [scDialogModal]="false" (scDialogEscape)="dock.closeOverview()">
        <header class="sh">
          <h2 class="sht">{{ 'feedbackDock.overview.title' | translate }} <span class="bc">{{ counts().all }}</span></h2>
          <button type="button" scAction tier="tertiary" (click)="dock.closeOverview()"
                  [attr.aria-label]="'feedbackDock.overview.close' | translate">
            <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </button>
        </header>
        <div class="ctl">
          <button type="button" role="switch" class="sw" [attr.aria-checked]="dock.pinsShown()" (click)="dock.pinsShown.set(!dock.pinsShown())">
            {{ 'feedbackDock.overview.showPins' | translate }}
            <span class="kt" aria-hidden="true"><span class="knob"></span></span>
          </button>
          <sc-segmented [options]="scopeOptions" [value]="dock.overviewScope()"
                        [ariaLabel]="'feedbackDock.overview.scope' | translate"
                        (valueChange)="dock.setOverviewScope($any($event))" />
        </div>
        <sc-segmented class="compact" variant="chips" [options]="filterOptions()" [value]="dock.overviewFilter()"
                      [ariaLabel]="'feedbackDock.overview.filter' | translate"
                      (valueChange)="dock.overviewFilter.set($any($event))" />

        <div class="sb">
          @if (showAdminTurn()) {
            <!-- Bundle R: Freigabe / Rückfrage / Abnahme for an admin (slot-admin.md §1). -->
            <h3 class="band"><span>{{ 'feedbackDock.group.waiting' | translate }}</span><span class="bc is-q">{{ adminWaiting() }}</span></h3>
            <sc-feedback-admin-turn [route]="dock.overviewScope() === 'page' ? dock.route() : null" />
          }
          @if (feedback.error(); as err) {
            <p class="err" role="alert">{{ errorKey(err) | translate }}
              <button type="button" scAction tier="secondary" (click)="feedback.refresh()">{{ 'feedbackDock.overview.retry' | translate }}</button>
            </p>
          } @else if (!feedback.loaded() && feedback.busy()) {
            <p class="empty" role="status">{{ 'userFeedback.loading' | translate }}</p>
          } @else if (groups().length === 0 && !(showAdminTurn() && adminWaiting() > 0)) {
            <p class="empty">{{ (dock.overviewScope() === 'page' ? 'feedbackDock.overview.emptyPage' : 'feedbackDock.overview.empty') | translate }}</p>
          }
          @for (g of groups(); track g.group) {
            <h3 class="band"><span>{{ 'feedbackDock.group.' + g.group | translate }}</span><span class="bc" [class.is-q]="g.group === 'waiting'">{{ g.pins.length }}</span></h3>
            @for (p of g.pins; track p.id) {
              <div class="card" [class.is-draft]="p.kind === 'draft'" [class.is-done]="g.group === 'live'">
                <div class="tl">
                  @if (p.kind !== 'draft') { <span class="pd" [class]="'pd t-' + tone(p)" aria-hidden="true"></span> }
                  <span class="tt">{{ p.title || ('feedbackDock.pin.untitled' | translate) }}</span>
                  @if (p.kind === 'topic' && p.canDelete) {
                    <button type="button" class="quiet" (click)="withdraw(p)">{{ 'feedbackDock.overview.withdraw' | translate }}</button>
                  }
                  @if (p.kind === 'draft') {
                    <button type="button" class="quiet" (click)="discard(p)">{{ 'feedbackDock.overview.discard' | translate }}</button>
                  }
                  @if (link(p); as l) {
                    <a class="lnk" [routerLink]="l.path" [queryParams]="l.query" (click)="goTo($event, p)">
                      {{ (p.kind === 'draft' ? 'feedbackDock.overview.continue' : 'feedbackDock.overview.goTo') | translate }} ↗
                    </a>
                  }
                </div>
                <div class="meta">
                  <span class="baton" [class.is-q]="p.state === 'waiting'" [class.is-no]="p.state === 'declined'">{{ 'feedbackDock.status.' + p.state | translate }}</span>
                  @if (p.route) { <span class="chip">{{ path(p) }}</span> } @else { <span>{{ 'feedbackDock.overview.noSpot' | translate }}</span> }
                  @if (p.kind === 'draft') { <span>{{ 'feedbackDock.overview.draftWhere' | translate }}</span> }
                </div>
              </div>
            }
          }
        </div>
        @if (admin()) {
          <footer class="sf">
            <sc-feedback-heartbeat-dot />
            <a scAction tier="secondary" tone="hot" routerLink="/admin/feedback" [queryParams]="boardQuery()" (click)="dock.closeOverview()">
              {{ 'adminFeedback.title' | translate }} ↗<span class="sc-sr-only"> {{ 'feedbackDock.adminOnly' | translate }}</span>
            </a>
          </footer>
        }
      </aside>
    }
  `,
  styles: [`
    /* ds-new: right-hand sheet over the page ("Alle Themen"), StarUI candidate "side sheet". */
    .sheet { position: fixed; z-index: 1380; top: var(--sc-chrome-top, 24px); right: var(--sc-fab-inset, 24px);
      bottom: calc(var(--sc-fab-inset, 24px) + var(--sc-fab-size, 56px) + 12px); width: min(460px, calc(100vw - 32px));
      display: flex; flex-direction: column; box-sizing: border-box; overflow: hidden;
      background: linear-gradient(180deg, var(--sc-bg-2), var(--sc-bg-1)); border: 1px solid var(--sc-border); border-radius: 8px;
      box-shadow: -18px 0 48px rgba(0, 0, 0, 0.55); transform-origin: 100% 100%; }
    /* The sheet lifts out of the dock pill below it (same right edge, 12px above it). */
    .sheet-in { animation: sheet-in 300ms cubic-bezier(0.22, 1, 0.36, 1); }
    .sheet-out { animation: sheet-out 170ms ease-in forwards; pointer-events: none; }
    @keyframes sheet-in { from { opacity: 0; transform: translateY(16px) scale(0.97); } }
    @keyframes sheet-out { to { opacity: 0; transform: translateY(12px) scale(0.98); } }
    .sheet:focus-visible { outline: none; box-shadow: -18px 0 48px rgba(0, 0, 0, 0.55), var(--sc-focus-ring); }
    .sh { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--sc-border); }
    .sht { margin: 0; display: inline-flex; align-items: center; gap: 8px; font-family: var(--sc-font-display);
      font-size: max(0.86rem, var(--sc-fs-floor)); letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-0); }
    .bc { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 6px; box-sizing: border-box;
      border-radius: 999px; background: var(--sc-bg-3); color: var(--sc-fg-1); font: 700 max(0.74rem, var(--sc-fs-floor)) / 1 var(--sc-font-body); letter-spacing: 0; }
    .bc.is-q { background: color-mix(in srgb, var(--sc-warning) 25%, transparent); color: var(--sc-warning); }
    .ctl { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; padding: 12px 16px 8px; }
    sc-segmented.compact { display: block; padding: 0 16px 12px; }
    .sw { display: inline-flex; align-items: center; gap: 12px; min-height: 36px; padding: 0 8px; border: 0; border-radius: 8px;
      background: transparent; color: var(--sc-fg-0); font: inherit; font-size: max(0.84rem, var(--sc-fs-floor)); cursor: pointer; }
    .sw:hover { background: color-mix(in srgb, var(--sc-accent) 10%, transparent); }
    .sw:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .kt { position: relative; flex: none; width: 38px; height: 22px; box-sizing: border-box; border-radius: 999px;
      border: 1px solid var(--sc-border); background: var(--sc-bg-0); transition: all 0.16s ease; }
    .knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--sc-fg-2); transition: all 0.16s ease; }
    .sw[aria-checked='true'] .kt { background: color-mix(in srgb, var(--sc-accent) 35%, transparent); border-color: var(--sc-accent); }
    .sw[aria-checked='true'] .knob { transform: translateX(16px); background: var(--sc-accent); }
    .sb { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 4px 16px 16px; }
    .band { display: flex; align-items: center; gap: 8px; margin: 12px 0 0; font-size: max(0.76rem, var(--sc-fs-floor));
      font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: var(--sc-fg-2); }
    .card { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-0); }
    .card.is-draft { border-style: dashed; border-color: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); }
    .card.is-done .tt { color: var(--sc-fg-1); }
    .tl { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .pd { flex: none; width: 10px; height: 10px; border-radius: 50% 50% 50% 2px; background: var(--sc-accent); }
    .pd.t-warning { background: var(--sc-warning); }
    .pd.t-muted { background: var(--sc-fg-2); }
    .pd.t-hot { background: var(--sc-accent-hot); }
    .tt { flex: 1 1 auto; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-weight: 600; font-size: max(0.88rem, var(--sc-fs-floor)); }
    .lnk { flex: none; color: var(--sc-accent); font-size: max(0.8rem, var(--sc-fs-floor)); text-decoration: none; white-space: nowrap; border-radius: 4px; }
    .lnk:hover { text-decoration: underline; }
    .lnk:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .quiet { flex: none; padding: 4px; border: 0; border-radius: 4px; background: none; font: inherit; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-2); cursor: pointer; }
    .quiet:hover { color: var(--sc-fg-0); }
    .quiet:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: max(0.76rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .baton { font-weight: 600; color: var(--sc-fg-1); }
    .baton.is-q { color: var(--sc-warning); }
    .baton.is-no { color: var(--sc-fg-2); }
    .chip { padding: 1px 8px; border: 1px dashed var(--sc-border); border-radius: 999px; font-weight: 600; white-space: nowrap; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    .empty { margin: 12px 0; color: var(--sc-fg-2); }
    .sf { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 16px; border-top: 1px solid var(--sc-border); }
    .err { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 8px 0; color: var(--sc-danger); }
    @media (max-width: 720px) {
      .sheet { z-index: 1402; top: auto; left: 0; right: 0; bottom: 0; width: 100%; height: 85vh; height: 85dvh; border-radius: 8px 8px 0 0;
        border-width: 1px 0 0; padding-bottom: env(safe-area-inset-bottom, 0px); box-shadow: 0 -18px 40px rgba(0, 0, 0, 0.5); }
    }
    @media (prefers-reduced-motion: reduce) { .kt, .knob { transition: none; } .sheet-in, .sheet-out { animation: none; } }
  `],
})
export class FeedbackOverviewComponent {
  readonly dock = inject(FeedbackDockService);
  readonly feedback = inject(UserFeedbackService);
  private readonly roles = inject(RoleService);
  private readonly confirm = inject(ScConfirmService);
  private readonly imp = inject(ImpersonationService);
  private readonly translate = inject(TranslateService);
  private readonly lang = toSignal(this.translate.onLangChange, { initialValue: null });
  readonly errorKey = feedbackErrorKey;

  readonly scopeOptions: readonly ScSegmentOption[] = [
    { value: 'page', labelKey: 'feedbackDock.overview.thisPage' },
    { value: 'all', labelKey: 'feedbackDock.overview.everywhere' },
  ];

  /**
   * The board link (#474): every band folded, plus the topic the dock showed
   * last. A null `topic` drops out of the URL.
   */
  readonly boardQuery = computed(() => ({ [BOARD_FOLD_PARAM]: 1, topic: this.dock.lastTopicId() }));

  /** Own pins only: admin rows are bundle R's section above the groups. */
  private readonly ownPins = computed(() => this.dock.pins().filter((p) => p.kind !== 'admin'));
  /**
   * The admin pins the sheet lists (bundle R's section), empty outside an admin view. They come
   * from the same AdminTurnService items as the dock's "Du bist dran N" and the section itself.
   */
  private readonly adminPins = computed(() => (this.admin() ? this.dock.pins().filter((p) => p.kind === 'admin') : []));
  /**
   * Every counter of the sheet (title, filter chips, band) counts what the sheet lists: own pins
   * AND the admin section, in the same Diese Seite | Überall scope. Counting own pins only read
   * "Alle 0" above a list of admin rows.
   */
  readonly counts = computed(() =>
    overviewCounts([...this.ownPins(), ...this.adminPins()], this.dock.overviewScope(), this.dock.route()),
  );
  /** The admin section's own count, scoped like the list it heads. */
  readonly adminWaiting = computed(() => overviewCounts(this.adminPins(), this.dock.overviewScope(), this.dock.route()).all);
  readonly groups = computed(() =>
    overviewGroups(this.ownPins(), this.dock.overviewScope(), this.dock.route(), this.dock.overviewFilter()),
  );
  readonly filterOptions = computed<ScSegmentOption[]>(() => {
    const c = this.counts();
    this.lang();
    return FILTERS.map((f) => ({
      value: f,
      label: this.translate.instant(`feedbackDock.filter.${f}`, { count: c[f] }) as string,
    }));
  });

  /** Admin surfaces of bundle R — admins only, never in a role preview. */
  readonly admin = computed(() => this.roles.isAdmin() && !this.imp.activeOrPending());
  readonly showAdminTurn = computed(() => {
    const f = this.dock.overviewFilter();
    return this.admin() && (f === 'all' || f === 'waiting');
  });

  tone(p: DockPin) {
    return pinTone(p.state);
  }

  link(p: DockPin) {
    return routeLink(p.route);
  }

  path(p: DockPin): string {
    return routePath(p.route);
  }

  /** A real anchor; a plain left click additionally opens the pin once the page shows it. */
  goTo(ev: MouseEvent, p: DockPin): void {
    if (!isPlainLeftClick(ev)) return;
    this.dock.pendingOpen.set(p.id);
    this.dock.pinsShown.set(true);
    this.dock.closeOverview();
  }

  async withdraw(p: DockPin): Promise<void> {
    if (!p.topicId) return;
    const ok = await this.confirm.confirm({
      titleKey: 'feedbackDock.overview.withdraw',
      messageKey: 'userFeedback.withdraw.question',
      confirmKey: 'userFeedback.withdraw.confirm',
      tone: 'danger',
    });
    if (ok) await this.feedback.withdraw(p.topicId);
  }

  async discard(p: DockPin): Promise<void> {
    if (!p.scope) return;
    const ok = await this.confirm.confirm({
      titleKey: 'feedbackDock.overview.discard',
      messageKey: 'feedbackDock.overview.discardQuestion',
      confirmKey: 'feedbackDock.overview.discardConfirm',
      tone: 'danger',
    });
    if (ok) await this.dock.discard(p.scope);
  }
}
