import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../auth/auth.service';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { ScSelectComponent, ScSelectOption } from '../shared/sc-select.component';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import { PageHeaderComponent } from '../shared/page-header/page-header.component';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { ItemPathComponent } from '../shared/item-path/item-path.component';
import { FriendsService } from './friends.service';
import { humanizeClassName } from '../codex/codex-format';
import { REPORT_CATEGORIES, REPORT_REASON_MAX, ReportCategory, edgeLabel, isValidReportReason } from './friends.types';
import { SocialCompareComponent } from './social-compare.component';
import { SocialService } from './social.service';
import { FriendOverview, OverviewShared } from './social.types';
import { ScActionDirective } from '../shared/action/sc-action.directive';

type View = { kind: 'loading' } | { kind: 'missing' } | { kind: 'error'; key: string } | { kind: 'ok'; data: FriendOverview };

/**
 * `/social/<handle or id>` (C19): a friend's page, friends only. It shows what
 * you share in both directions, their hangar when they show it, the
 * comparison, and the actions. Not-a-friend, blocked and unknown look the same
 * (server answer null = "missing"); a failed call is an error with retry.
 */
@Component({
  selector: 'sc-social-friend',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe, ScDatePipe, RouterLink, PageHeaderComponent, SocialCompareComponent, ScTooltipDirective, NgTemplateOutlet, ScSelectComponent, ItemPathComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="page">
      @switch (view().kind) {
        @case ('loading') {
          <sc-page-header [crumbs]="crumbs" [rememberAs]="'social.page.title' | translate" />
          <p class="empty-inline">{{ 'social.friendPage.loading' | translate }}</p>
        }
        @case ('missing') {
          <sc-page-header [crumbs]="crumbs" [title]="'social.friendPage.missingTitle' | translate"
                          [rememberAs]="'social.page.title' | translate" />
          <div class="sc-card"><p class="empty-inline">{{ 'social.friendPage.missing' | translate }}</p></div>
        }
        @case ('error') {
          <sc-page-header [crumbs]="crumbs" [rememberAs]="'social.page.title' | translate" />
          <div class="load-error" role="alert">
            <span>{{ errorKey() | translate }}</span>
            <button type="button" scAction tier="secondary" (click)="load()">{{ 'errors.retry' | translate }}</button>
          </div>
        }
        @case ('ok') {
          @if (data(); as d) {
            <sc-page-header [crumbs]="crumbs" [title]="displayName()"
                            [subtitle]="'social.friendPage.since' | translate: { date: (d.friend.since | scDate) }"
                            [rememberAs]="displayName()">
              <span phTitle>
                @if (d.friend.online) {
                  <span class="online-dot" role="img" [attr.aria-label]="'social.page.online' | translate"
                        [scTooltip]="'social.page.online' | translate"></span>
                }
              </span>
              <div phActions class="actions">
                <a scAction tier="secondary" routerLink="/hq/locker">{{ 'social.friendPage.share' | translate }}</a>
                <button type="button" scAction tier="secondary" [disabled]="friends.busy()" (click)="remove()">{{ 'friends.actions.remove' | translate }}</button>
                <button type="button" scAction tier="secondary" [disabled]="friends.busy()" (click)="block()">{{ 'friends.actions.block' | translate }}</button>
                <button type="button" scAction tier="secondary" tone="danger" [disabled]="friends.busy()" (click)="openReport()">{{ 'friends.actions.report' | translate }}</button>
              </div>
            </sc-page-header>

            @if (friends.error(); as key) {
              <div class="load-error" role="alert">{{ key | translate }}</div>
            }

            @if (flash(); as key) {
              <div class="flash" role="status">{{ key | translate }}</div>
            }

            @if (reportOpen()) {
              <div class="sc-card report-card">
                <h2>{{ 'friends.report.title' | translate: { name: displayName() } }}</h2>
                <p class="hint">{{ 'friends.report.hint' | translate }}</p>
                <div class="report-field">
                  <span class="hint">{{ 'friends.report.category' | translate }}</span>
                  <sc-select
                    [options]="categoryOptions"
                    [value]="reportCategory()"
                    [allowEmpty]="false"
                    [ariaLabel]="'friends.report.category' | translate"
                    (valueChange)="setCategory($event)" />
                </div>
                <label class="report-field">
                  <span class="hint">{{ 'friends.report.reason' | translate }}</span>
                  <textarea class="report-reason" rows="3" [attr.maxlength]="reasonMax"
                            [value]="reportReason()"
                            (input)="reportReason.set($any($event.target).value)"
                            [placeholder]="'friends.report.reasonPlaceholder' | translate"></textarea>
                </label>
                <div class="report-actions">
                  <button type="button" scAction tier="primary" [disabled]="friends.busy()" (click)="submitReport()">{{ 'friends.report.submit' | translate }}</button>
                  <button type="button" scAction tier="secondary" (click)="reportOpen.set(false)">{{ 'friends.report.cancel' | translate }}</button>
                </div>
              </div>
            }

            @if (d.my_groups.length) {
              <p class="hint">
                {{ 'social.friendPage.inGroups' | translate }}
                @for (g of d.my_groups; track g.id; let last = $last) {
                  <span>{{ g.name }}{{ last ? '' : ',' }}</span>
                }
              </p>
            }

            <!-- #505: one dashboard that fits a desktop viewport — duel left, hangar + shares right. -->
            <div class="dash">
              <sc-social-compare class="vs-panel" [fixed]="{ id: d.friend.user_id, me: d.compare.me, friend: d.compare.friend, name: displayName() }" />

              <div class="side">
                <div class="sc-card section">
                  <div class="card-head">
                    <h2>{{ 'social.friendPage.hangar' | translate }}</h2>
                    @if (d.hangar?.length; as n) { <span class="count">{{ n }}</span> }
                  </div>
                  @if (d.friend.flagship_ship_class; as flag) {
                    <a class="flagship" [routerLink]="['/codex', 'ship', flag]">
                      <span class="kind">{{ 'social.friendPage.flagship' | translate }}</span>
                      <strong>{{ pretty(flag) }}</strong>
                    </a>
                  }
                  @if (d.hangar === null) {
                    <p class="empty-inline">{{ 'social.friendPage.hangarHidden' | translate }}</p>
                  } @else if (d.hangar.length === 0) {
                    <p class="empty-inline">{{ 'social.friendPage.hangarEmpty' | translate }}</p>
                  } @else {
                    <ul class="ships">
                      @for (s of d.hangar; track $index) {
                        <li class="ship-chip" [class.wish]="s.status === 'wishlist'">
                          <a class="ship-link" [routerLink]="['/codex', 'ship', s.ship_class_name]">
                            <span class="ship-name">{{ s.custom_name || pretty(s.ship_class_name) }}</span>
                            @if (s.custom_name) { <span class="ship-sub">{{ pretty(s.ship_class_name) }}</span> }
                          </a>
                          @if (s.status === 'wishlist') { <span class="tag">{{ 'social.friendPage.wishlist' | translate }}</span> }
                          <sc-item-path class="path" kind="ship" [className]="s.ship_class_name" [name]="pretty(s.ship_class_name)" />
                        </li>
                      }
                    </ul>
                  }
                </div>

                <div class="sc-card section">
                  <h2>{{ 'social.friendPage.sharedTitle' | translate }}</h2>
                  @if (isEmpty(d.from_friend) && isEmpty(d.from_me)) {
                    <p class="empty-inline">{{ 'social.friendPage.sharedNone' | translate: { name: displayName() } }}</p>
                  } @else {
                    <div class="shared-cols">
                      <div>
                        <h3>{{ 'social.friendPage.fromFriend' | translate: { name: displayName() } }}</h3>
                        @if (isEmpty(d.from_friend)) {
                          <p class="empty-inline">{{ 'social.friendPage.nothingShared' | translate }}</p>
                        } @else {
                          <ng-container [ngTemplateOutlet]="sharedList" [ngTemplateOutletContext]="{ s: d.from_friend }" />
                        }
                      </div>
                      <div>
                        <h3>{{ 'social.friendPage.fromMe' | translate }}</h3>
                        @if (isEmpty(d.from_me)) {
                          <p class="empty-inline">{{ 'social.friendPage.nothingSharedByMe' | translate }}</p>
                        } @else {
                          <ng-container [ngTemplateOutlet]="sharedList" [ngTemplateOutletContext]="{ s: d.from_me }" />
                        }
                      </div>
                    </div>
                  }
                </div>
              </div>
            </div>
          }
        }
      }
    </section>

    <ng-template #sharedList let-s="s">
      <ul class="shared">
        @for (l of s.loadouts; track l.share_id) { <li><span class="kind">{{ 'social.friendPage.kindSet' | translate }}</span> {{ l.name }}</li> }
        @for (c of s.ship_configs; track c.share_id) { <li><span class="kind">{{ 'social.friendPage.kindVariant' | translate }}</span> {{ c.name }}<sc-item-path class="path" kind="ship" [className]="c.ship_class_name" [name]="pretty(c.ship_class_name)" /></li> }
        @for (e of s.einsaetze; track e.einsatz_id) { <li><span class="kind">{{ 'social.friendPage.kindEinsatz' | translate }}</span> {{ e.title }}</li> }
      </ul>
    </ng-template>
  `,
  styles: [`
    .page { display: flex; flex-direction: column; gap: 16px; }
    .flash { padding: 8px 12px; border-radius: 4px; background: rgba(74, 222, 128, 0.1); border: 1px solid var(--sc-success); color: var(--sc-success); }
    .report-card { border-color: var(--sc-danger); display: grid; gap: 12px; }
    .report-field { display: grid; gap: 4px; }
    .report-reason { width: 100%; box-sizing: border-box; padding: 8px 10px; font: inherit; font-size: max(16px, 1em); color: var(--sc-fg-0); background: var(--sc-bg-1); border: 1px solid var(--sc-border); border-radius: var(--sc-radius, 6px); }
    .report-actions { display: flex; flex-wrap: wrap; gap: 10px; }
    h2 { margin: 0 0 8px; font-size: 1rem; font-family: var(--sc-font-display); letter-spacing: 0.04em; }
    .hint { color: var(--sc-fg-2); margin: 0; font-size: max(0.8rem, var(--sc-fs-floor)); }
    .empty-inline { color: var(--sc-fg-2); font-style: italic; margin: 6px 0 0; }
    .load-error {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      padding: 10px 14px; border-radius: 4px; background: rgba(248, 113, 113, 0.1); border: 1px solid var(--sc-danger); color: var(--sc-danger);
    }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .online-dot { display: inline-block; width: 10px; height: 10px; margin-left: 10px; border-radius: 50%; background: var(--sc-success); }
    /* #505: desktop fits the viewport — two columns, each card compact; phones stack and scroll. */
    .dash { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: 16px; align-items: start; }
    .side { display: flex; flex-direction: column; gap: 16px; min-inline-size: 0; }
    @media (max-width: 960px) { .dash { grid-template-columns: minmax(0, 1fr); } }
    .card-head { display: flex; align-items: baseline; gap: 8px; }
    .count {
      color: var(--sc-accent); font-family: var(--sc-font-display); font-variant-numeric: tabular-nums;
      font-size: max(0.85rem, var(--sc-fs-floor));
    }
    h3 {
      margin: 0 0 4px; color: var(--sc-fg-2); font-family: var(--sc-font-display); font-weight: 400;
      font-size: max(0.8rem, var(--sc-fs-floor)); letter-spacing: 0.06em; text-transform: uppercase; overflow-wrap: anywhere;
    }
    .shared-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
    @media (max-width: 560px) { .shared-cols { grid-template-columns: minmax(0, 1fr); } }
    .shared { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
    .shared li { padding: 4px 0; border-bottom: 1px solid var(--sc-border); display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; overflow-wrap: anywhere; }
    .shared li:last-child { border-bottom: 0; }
    .kind, .tag {
      color: var(--sc-fg-2); font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0.06em; text-transform: uppercase; font-family: var(--sc-font-display);
    }
    .tag { color: var(--sc-warning); }
    .path { margin-inline-start: auto; }
    .flagship {
      display: inline-flex; align-items: baseline; gap: 8px; margin: 0 0 8px; color: var(--sc-fg-0); text-decoration: none;
    }
    .flagship:hover strong { color: var(--sc-accent); }
    /* A long hangar scrolls inside its card on desktop, so the page itself stays still (#505). */
    .ships {
      list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px;
      max-block-size: 232px; overflow-y: auto;
    }
    @media (max-width: 960px) { .ships { max-block-size: none; } }
    .ship-chip {
      display: inline-flex; align-items: center; gap: 8px; min-inline-size: 0; max-inline-size: 100%;
      padding: 4px 4px 4px 12px; border: 1px solid var(--sc-border); border-radius: 999px; background: var(--sc-bg-1);
    }
    .ship-chip.wish { border-style: dashed; }
    .ship-chip:hover { border-color: var(--sc-accent); }
    .ship-link { display: inline-flex; align-items: baseline; gap: 8px; min-inline-size: 0; color: var(--sc-fg-0); text-decoration: none; }
    .ship-name { font-weight: 600; overflow-wrap: anywhere; }
    .ship-sub { color: var(--sc-fg-2); font-size: max(0.8rem, var(--sc-fs-floor)); }
    .ship-chip .path { margin-inline-start: 0; }
  `],
})
export class SocialFriendComponent {
  readonly social = inject(SocialService);
  readonly friends = inject(FriendsService);
  private readonly confirmSvc = inject(ScConfirmService);
  private readonly router = inject(Router);

  private readonly route = inject(ActivatedRoute);
  private readonly params = toSignal(this.route.paramMap, { initialValue: this.route.snapshot.paramMap });
  private readonly who = computed(() => this.params().get('who') ?? '');
  private readonly auth = inject(AuthService);
  private readonly userId = computed(() => this.auth.user()?.id ?? null);
  readonly view = signal<View>({ kind: 'loading' });
  readonly crumbs = [{ labelKey: 'social.page.title', link: '/social' }];

  readonly data = computed(() => {
    const v = this.view();
    return v.kind === 'ok' ? v.data : null;
  });
  readonly errorKey = computed(() => {
    const v = this.view();
    return v.kind === 'error' ? v.key : 'errors.generic';
  });
  readonly displayName = computed(() => {
    const d = this.data();
    return d ? edgeLabel(d.friend) : this.who();
  });

  constructor() {
    // Another friend, or another account on the same page: nothing of the last view stays.
    effect(() => {
      this.who();
      this.userId();
      untracked(() => {
        this.reportOpen.set(false);
        this.reportReason.set('');
        this.flash.set(null);
        void this.load();
      });
    });
  }

  private request = 0;

  async load(): Promise<void> {
    const request = ++this.request;
    this.view.set({ kind: 'loading' });
    const r = await this.social.friendOverview(this.who());
    if (request !== this.request) return; // an older friend or account
    this.view.set(r.kind === 'ok' ? { kind: 'ok', data: r.data } : r);
  }

  isEmpty(s: OverviewShared): boolean {
    return s.loadouts.length + s.einsaetze.length + s.ship_configs.length === 0;
  }

  pretty(cls: string): string {
    return humanizeClassName(cls);
  }

  private id(): string | null {
    return this.data()?.friend.user_id ?? null;
  }

  async remove(): Promise<void> {
    const id = this.id();
    if (!id) return;
    const ok = await this.confirmSvc.confirm({
      titleKey: 'social.friendPage.removeTitle',
      messageKey: 'social.friendPage.removeMessage',
      params: { name: this.displayName() },
      confirmKey: 'friends.actions.remove',
      tone: 'danger',
    });
    if (ok && (await this.friends.removeFriend(id))) await this.router.navigate(['/social']);
  }

  async block(): Promise<void> {
    const id = this.id();
    if (!id) return;
    const ok = await this.confirmSvc.confirm({
      titleKey: 'social.friendPage.blockTitle',
      messageKey: 'social.friendPage.blockMessage',
      params: { name: this.displayName() },
      confirmKey: 'friends.actions.block',
      tone: 'danger',
    });
    if (ok && (await this.friends.block(id))) await this.router.navigate(['/social']);
  }

  /** Same category and reason as the list on /social: an admin triages by category. */
  readonly categoryOptions: readonly ScSelectOption[] = REPORT_CATEGORIES.map((c) => ({
    value: c,
    labelKey: 'friends.report.categories.' + c,
  }));
  readonly reasonMax = REPORT_REASON_MAX;
  readonly reportOpen = signal(false);
  readonly reportCategory = signal<ReportCategory>('other');
  readonly reportReason = signal('');

  /** What became of the report: sent, or this account was reported before. */
  readonly flash = signal<string | null>(null);

  openReport(): void {
    this.flash.set(null);
    this.reportOpen.set(true);
  }

  setCategory(value: string | null): void {
    this.reportCategory.set((value ?? 'other') as ReportCategory);
  }

  async submitReport(): Promise<void> {
    const id = this.id();
    const reason = this.reportReason();
    if (!id || !isValidReportReason(reason)) return;
    const outcome = await this.friends.report(id, this.reportCategory(), reason.trim());
    if (outcome === null || id !== this.id()) return;
    this.reportOpen.set(false);
    this.reportReason.set('');
    this.flash.set(outcome === 'duplicate' ? 'friends.flash.reportDuplicate' : 'friends.flash.reported');
  }
}
