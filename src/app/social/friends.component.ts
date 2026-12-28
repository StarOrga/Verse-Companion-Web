import { ChangeDetectionStrategy, Component, ElementRef, Injector, OnInit, afterNextRender, inject, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { FriendsService } from './friends.service';
import { SocialService } from './social.service';
import { friendPath } from './social.types';
import {
  FriendEdgeRow,
  REPORT_CATEGORIES,
  REPORT_REASON_MAX,
  ReportCategory,
  daysUntilExpiry,
  edgeInitial,
  edgeLabel,
  isExpiringSoon,
} from './friends.types';
import { ScActionDirective } from '../shared/action/sc-action.directive';

/**
 * The requests / friends / outgoing / blocked sections of the Social page
 * (`/social`; `/friends` redirects there). Actions on a relationship are
 * buttons; every friend name is a real anchor to the friend page.
 */
@Component({
  selector: 'sc-friends',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe, ScDatePipe, ScSelectComponent, RouterLink, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @if (friends.error(); as key) {
        <div class="flash error" role="alert">{{ key | translate }}</div>
      }
      @if (flash(); as key) {
        <div class="flash success" role="status">{{ key | translate }}</div>
      }

      <!-- Incoming requests first: they are the only bucket that needs a
           decision from the user. Incoming, sent and blocked only exist once
           they hold someone: empty, they would push the invite box, the one
           thing a new account needs, far down the page. -->
      @if (graph().incoming.length > 0) {
        <div class="sc-card section">
          <h2>
            {{ 'friends.incoming.title' | translate }}
            <span class="count">{{ graph().incoming.length }}</span>
          </h2>
          <p class="hint">{{ 'friends.incoming.expiryHint' | translate }}</p>
          <ul class="edge-list">
            @for (e of graph().incoming; track e.user_id) {
              <li class="edge">
                <span class="avatar">{{ initialOf(e) }}</span>
                <span class="edge-main">
                  <span class="edge-name">{{ labelOf(e) }}</span>
                  <span class="edge-meta">
                    {{ e.since | scDate }}
                    @if (daysLeft(e); as d) {
                      <span class="expiry" [class.soon]="expiringSoon(e)">
                        {{ 'friends.expiry.left' | translate: { days: d } }}
                      </span>
                    } @else if (hasDeadline(e)) {
                      <span class="expiry soon">{{ 'friends.expiry.today' | translate }}</span>
                    }
                  </span>
                </span>
                <span class="edge-actions">
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="respond(e, true)">
                    {{ 'friends.actions.accept' | translate }}
                  </button>
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="respond(e, false)">
                    {{ 'friends.actions.decline' | translate }}
                  </button>
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="block(e)">
                    {{ 'friends.actions.block' | translate }}
                  </button>
                  <button type="button" scAction tier="secondary" tone="danger"
                          [disabled]="friends.busy()" (click)="openReport(e)">
                    {{ 'friends.actions.report' | translate }}
                  </button>
                </span>
              </li>
            }
          </ul>
        </div>
      }

      <div class="sc-card section">
        <h2>{{ 'friends.list.title' | translate }}</h2>
        @if (friends.loadError(); as key) {
          <div class="flash error load-error" role="alert">
            <span>{{ key | translate }}</span>
            <button type="button" scAction tier="secondary" [busy]="friends.loading()" (click)="friends.load()">{{ 'errors.retry' | translate }}</button>
          </div>
        }
        @if (graph().friends.length === 0) {
          @if (friends.loading()) {
            <p class="empty-inline">{{ 'friends.loading' | translate }}</p>
          } @else if (!friends.loadError()) {
            <div class="empty-state">
              <p class="empty-inline">{{ 'friends.list.empty' | translate }}</p>
              <p class="hint">{{ 'social.page.emptyHint' | translate }}</p>
              <button type="button" scAction tier="secondary" (click)="inviteRequested.emit()">
                {{ 'social.page.emptyCta' | translate }}
              </button>
            </div>
          }
        } @else {
          <ul class="edge-list">
            @for (e of graph().friends; track e.user_id) {
              <li class="edge">
                <span class="avatar">{{ initialOf(e) }}</span>
                <span class="edge-main">
                  <span class="edge-name">
                    <a class="edge-link" [routerLink]="friendLink(e)">{{ labelOf(e) }}</a>
                    @if (isOnline(e)) {
                      <span class="online-dot" role="img"
                            [attr.aria-label]="'social.page.online' | translate"
                            [scTooltip]="'social.page.online' | translate"></span>
                    }
                  </span>
                  <span class="edge-meta">
                    {{ 'friends.list.since' | translate: { date: (e.since | scDate) } }}
                  </span>
                </span>
                <span class="edge-actions">
                  <a scAction tier="secondary" [routerLink]="friendLink(e)">{{ 'social.page.openFriend' | translate }}</a>
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="removeFriend(e)">
                    {{ 'friends.actions.remove' | translate }}
                  </button>
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="block(e)">
                    {{ 'friends.actions.block' | translate }}
                  </button>
                  <button type="button" scAction tier="secondary" tone="danger"
                          [disabled]="friends.busy()" (click)="openReport(e)">
                    {{ 'friends.actions.report' | translate }}
                  </button>
                </span>
              </li>
            }
          </ul>
        }
      </div>

      @if (graph().outgoing.length > 0) {
        <div class="sc-card section">
          <h2>{{ 'friends.outgoing.title' | translate }}</h2>
          <p class="hint">{{ 'friends.outgoing.expiryHint' | translate }}</p>
          <ul class="edge-list">
            @for (e of graph().outgoing; track e.user_id) {
              <li class="edge">
                <span class="avatar">{{ initialOf(e) }}</span>
                <span class="edge-main">
                  <span class="edge-name">{{ labelOf(e) }}</span>
                  <span class="edge-meta">
                    {{ e.since | scDate }}
                    @if (daysLeft(e); as d) {
                      <span class="expiry" [class.soon]="expiringSoon(e)">
                        {{ 'friends.expiry.left' | translate: { days: d } }}
                      </span>
                    } @else if (hasDeadline(e)) {
                      <span class="expiry soon">{{ 'friends.expiry.today' | translate }}</span>
                    }
                  </span>
                </span>
                <span class="edge-actions">
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="withdraw(e)">
                    {{ 'friends.actions.withdraw' | translate }}
                  </button>
                </span>
              </li>
            }
          </ul>
        </div>
      }

      @if (graph().blocked.length > 0) {
        <div class="sc-card section">
          <h2>{{ 'friends.blocked.title' | translate }}</h2>
          <p class="hint">{{ 'friends.blocked.hint' | translate }}</p>
          <ul class="edge-list">
            @for (e of graph().blocked; track e.user_id) {
              <li class="edge">
                <span class="avatar">{{ initialOf(e) }}</span>
                <span class="edge-main">
                  <span class="edge-name">{{ labelOf(e) }}</span>
                  <span class="edge-meta">{{ e.since | scDate }}</span>
                </span>
                <span class="edge-actions">
                  <button type="button" scAction tier="secondary"
                          [disabled]="friends.busy()" (click)="unblock(e)">
                    {{ 'friends.actions.unblock' | translate }}
                  </button>
                </span>
              </li>
            }
          </ul>
        </div>
      }

      <!-- Report form. Inline rather than a modal: it needs a category and a
           free-text reason, and a one-line native confirm() cannot carry
           either. -->
      @if (reportTarget(); as t) {
        <div class="sc-card section report-card">
          <h2>{{ 'friends.report.title' | translate: { name: labelOf(t) } }}</h2>
          <p class="hint">{{ 'friends.report.hint' | translate }}</p>
          <!-- A div, not a label: a label forwards clicks on the list options
               to the trigger and snaps the list shut again. -->
          <div class="report-field">
            <span class="inline-label">{{ 'friends.report.category' | translate }}</span>
            <sc-select
              [options]="categoryOptions"
              [value]="reportCategory()"
              [allowEmpty]="false"
              [ariaLabel]="'friends.report.category' | translate"
              (valueChange)="onCategoryChange($event)"
            />
          </div>
          <label class="report-field">
            <span class="inline-label">{{ 'friends.report.reason' | translate }}</span>
            <textarea
              class="text-input"
              rows="3"
              [value]="reportReason()"
              (input)="onReasonInput($event)"
              [attr.maxlength]="reasonMax"
              [placeholder]="'friends.report.reasonPlaceholder' | translate"></textarea>
          </label>
          <div class="report-actions">
            <button type="button" scAction tier="primary"
                    [disabled]="friends.busy()" (click)="submitReport(t)">
              {{ 'friends.report.submit' | translate }}
            </button>
            <button type="button" scAction tier="secondary" (click)="cancelReport()">
              {{ 'friends.report.cancel' | translate }}
            </button>
          </div>
        </div>
      }
    </section>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 20px; }
    h1 { margin: 0; }
    .hint { color: var(--sc-fg-2); margin: 4px 0 0; }
    .section h2 {
      margin: 0 0 6px;
      font-size: 1rem;
      font-family: var(--sc-font-display);
      letter-spacing: 0.04em;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .load-error { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 8px; }
    .edge-link { color: var(--sc-fg-0); text-decoration: none; }
    .edge-link:hover { color: var(--sc-accent); text-decoration: underline; }
    .online-dot { display: inline-block; width: 8px; height: 8px; margin-left: 8px; border-radius: 50%; background: var(--sc-success); vertical-align: middle; }
    .empty-state { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 10px; }
    .empty-state .empty-inline { margin: 0; }
    .count {
      display: inline-block;
      min-width: 20px;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--sc-accent);
      color: var(--sc-bg-0);
      font-size: max(0.72rem, var(--sc-fs-floor));
      text-align: center;
    }
    .flash {
      padding: 10px 14px;
      border-radius: 4px;
      font-size: 0.9rem;
      &.error { background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger); }
      &.success { background: rgba(74, 222, 128, 0.1); border: 1px solid var(--sc-success); color: var(--sc-success); }
    }
    .empty-inline { color: var(--sc-fg-2); font-style: italic; margin: 10px 0 0; }

    .field-row { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
    .text-input {
      flex: 1 1 200px;
      min-width: 0;
      padding: 9px 12px;
      background: var(--sc-bg-1);
      color: var(--sc-fg-0);
      border: 1px solid var(--sc-border);
      border-radius: 4px;
      font: inherit;
      font-size: max(0.9rem, var(--sc-fs-input));
    }
    .text-input:focus {
      outline: none;
      border-color: var(--sc-accent);
    }

    .found {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
      margin-top: 12px;
      padding: 10px 12px;
      border: 1px solid var(--sc-border);
      border-radius: 4px;
      background: var(--sc-bg-1);
    }
    .found-name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }

    .edge-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; }
    .edge {
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 0;
      border-bottom: 1px solid var(--sc-border);
      flex-wrap: wrap;
    }
    .edge:last-child { border-bottom: 0; }
    .avatar {
      flex: 0 0 auto;
      width: 34px;
      height: 34px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      background: var(--sc-bg-2);
      color: var(--sc-fg-1);
      font-family: var(--sc-font-display);
      font-size: 0.9rem;
    }
    .edge-main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 160px; min-width: 0; }
    .edge-name { color: var(--sc-fg-0); overflow-wrap: anywhere; }
    .edge-meta {
      color: var(--sc-fg-2);
      font-size: max(0.74rem, var(--sc-fs-floor));
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      align-items: baseline;
    }
    /* The deadline is neutral information for six of its seven days; only the
       last one earns a colour, and --sc-warning (caution), never --sc-danger
       (which is reserved for errors and destructive actions). */
    .expiry { color: var(--sc-fg-2); }
    .expiry.soon { color: var(--sc-warning); }
    .edge-actions { display: flex; gap: 6px; flex-wrap: wrap; }

    @media (pointer: coarse) {
      .edge-link { display: inline-block; min-height: 44px; align-content: center; }
      .edge-actions { width: 100%; }
    }
    @media (max-width: 560px) {
      .edge-actions { width: 100%; }
      .edge-actions .sc-action { flex: 1 1 auto; }
    }

    .report-card { border-color: var(--sc-danger); }
    .report-field { display: flex; flex-direction: column; gap: 4px; margin-top: 12px; }
    .inline-label {
      color: var(--sc-fg-2);
      font-family: var(--sc-font-display);
      font-size: max(0.78rem, var(--sc-fs-floor));
      letter-spacing: 0.06em;
      text-transform: uppercase;
    }
    .report-actions { display: flex; gap: 10px; margin-top: 14px; flex-wrap: wrap; }
  `],
})
export class FriendsComponent implements OnInit {
  readonly friends = inject(FriendsService);
  private readonly social = inject(SocialService);
  private readonly confirmSvc = inject(ScConfirmService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** The empty state asks the page to bring the invite box into view. */
  readonly inviteRequested = output<void>();

  readonly categoryOptions: readonly ScSelectOption[] = REPORT_CATEGORIES.map((c) => ({
    value: c,
    labelKey: 'friends.report.categories.' + c,
  }));
  readonly reasonMax = REPORT_REASON_MAX;

  readonly graph = this.friends.graph;

  readonly handleInput = signal('');
  readonly flash = signal<string | null>(null);

  readonly reportTarget = signal<FriendEdgeRow | null>(null);
  readonly reportCategory = signal<ReportCategory>('other');
  readonly reportReason = signal('');

  ngOnInit(): void {
    void this.friends.load();
  }

  friendLink(e: FriendEdgeRow): string[] {
    return friendPath(e);
  }

  isOnline(e: FriendEdgeRow): boolean {
    return this.social.onlineIds().has(e.user_id);
  }

  labelOf(e: { display_name: string | null; username: string | null }): string {
    return edgeLabel(e);
  }

  initialOf(e: { display_name: string | null; username: string | null }): string {
    return edgeInitial(e);
  }

  /**
   * Whole days a pending request has left, or `null` when there is no
   * deadline at all. `0` is deliberately falsy in the template so the last
   * day reads "expires today" instead of "0 d left" — `hasDeadline()` is what
   * tells those two apart from "no deadline".
   */
  daysLeft(e: FriendEdgeRow): number | null {
    return daysUntilExpiry(e);
  }

  hasDeadline(e: FriendEdgeRow): boolean {
    return daysUntilExpiry(e) !== null;
  }

  expiringSoon(e: FriendEdgeRow): boolean {
    return isExpiringSoon(e);
  }

  onCategoryChange(value: string | null): void {
    this.reportCategory.set((value ?? 'other') as ReportCategory);
  }

  onReasonInput(event: Event): void {
    this.reportReason.set((event.target as HTMLTextAreaElement).value);
  }

  async respond(edge: FriendEdgeRow, accept: boolean): Promise<void> {
    if (!edge.request_id) return;
    this.flash.set(null);
    const ok = await this.friends.respond(edge.request_id, accept);
    if (ok) this.flash.set(accept ? 'friends.flash.nowFriends' : 'friends.flash.declined');
  }

  async withdraw(edge: FriendEdgeRow): Promise<void> {
    if (!edge.request_id) return;
    this.flash.set(null);
    if (await this.friends.withdraw(edge.request_id)) this.flash.set('friends.flash.withdrawn');
  }

  /** Both end the friendship and what was shared, so they ask as the friend page does. */
  private confirmEnd(what: 'remove' | 'block', edge: FriendEdgeRow): Promise<boolean> {
    return this.confirmSvc.confirm({
      titleKey: `social.friendPage.${what}Title`,
      messageKey: `social.friendPage.${what}Message`,
      params: { name: edgeLabel(edge) },
      confirmKey: `friends.actions.${what}`,
      tone: 'danger',
    });
  }

  async removeFriend(edge: FriendEdgeRow): Promise<void> {
    this.flash.set(null);
    if (!(await this.confirmEnd('remove', edge))) return;
    if (await this.friends.removeFriend(edge.user_id)) this.flash.set('friends.flash.removed');
  }

  async block(edge: FriendEdgeRow): Promise<void> {
    this.flash.set(null);
    if (edge.kind === 'friend' && !(await this.confirmEnd('block', edge))) return;
    if (await this.friends.block(edge.user_id)) this.flash.set('friends.flash.blocked');
  }

  async unblock(edge: FriendEdgeRow): Promise<void> {
    this.flash.set(null);
    if (await this.friends.unblock(edge.user_id)) this.flash.set('friends.flash.unblocked');
  }

  openReport(edge: FriendEdgeRow): void {
    this.flash.set(null);
    this.reportCategory.set('other');
    this.reportReason.set('');
    this.reportTarget.set(edge);
    // The form opens below every list, often off screen: bring it in and put the focus there.
    afterNextRender(() => {
      const form = this.host.nativeElement.querySelector<HTMLElement>('.report-card');
      form?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      form?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  cancelReport(): void {
    this.reportTarget.set(null);
  }

  async submitReport(target: FriendEdgeRow): Promise<void> {
    const result = await this.friends.report(
      target.user_id,
      this.reportCategory(),
      this.reportReason(),
    );
    if (!result) return;
    this.reportTarget.set(null);
    this.flash.set(
      result === 'duplicate' ? 'friends.flash.reportDuplicate' : 'friends.flash.reported',
    );
  }
}
