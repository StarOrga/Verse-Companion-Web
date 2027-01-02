import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { NavOriginService, PageCrumb, originCrumb } from '../../shared/page-header/nav-origin.service';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { HQ_ROOT, codexRefinery, hqIndustry, hqMining, hqMiningNew, hqPageHref, hqSession } from '../hq-routes';
import { formatDuration, payoutTable, refineRemainingMs } from './data/work-order-payout';
import { SharedWorkOrder, WorkOrder } from './data/work-order.types';
import { SharedWorkOrdersService } from './data/shared-work-orders.service';
import { WORK_ORDER_ERRORS, WorkOrdersService } from './data/work-orders.service';
import { MINING_HOST_STYLES, MINING_SECTION_STYLES, MiningKindIconComponent, MiningNumberPipe, MiningStatusComponent, wireMiningPage } from './mining.ui';

type ListFilter = 'open' | 'done' | 'all';

/** The crumbs every crew work order page starts with: HQ, then Planen (the stop these pages belong to). */
export const MINING_PLAN_CRUMB: PageCrumb = { labelKey: 'hq.pages.planen', link: hqPageHref('planen') };
export const MINING_HQ_CRUMB: PageCrumb = { labelKey: 'hq.title', link: HQ_ROOT };
export const MINING_LIST_CRUMB: PageCrumb = { labelKey: 'mining.list.title', link: hqMining };

/**
 * HQ > Planen > Crew-Auftraege: the reader's own crew work orders (mining and salvage runs with a payout split)
 * and, in a second section, the orders friends shared with them. Real data: `WorkOrdersService` and
 * `SharedWorkOrdersService`; each section has its own loading, error-with-retry and empty state.
 */
@Component({
  selector: 'sc-mining-orders',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, PageHeaderComponent, ScSegmentedComponent,
    MiningKindIconComponent, MiningStatusComponent, MiningNumberPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      data-phone-crumb
      [crumbs]="crumbs"
      [title]="'mining.list.title' | translate"
      [subtitle]="'mining.list.subtitle' | translate"
      [rememberAs]="'mining.list.title' | translate">
      <a phActions scAction tier="secondary" [routerLink]="refineryLink">{{ 'mining.list.reference' | translate }}</a>
      <a phActions scAction tier="primary" [routerLink]="newLink">{{ 'mining.list.new' | translate }}</a>
    </sc-page-header>

    <nav class="tools" [attr.aria-label]="'mining.list.tools' | translate">
      @for (t of tools; track t.key) { <a scAction tier="secondary" [routerLink]="t.link">{{ t.key | translate }}</a> }
    </nav>

    @if (orders.saveError() === goneKey) {
      <p class="err gone" role="alert" data-notice="gone">{{ goneKey | translate }}</p>
    }

    @switch (orders.state()) {
      @case ('error') {
        <div class="sc-card state error" role="alert" data-state="error">
          <p class="s-title">{{ 'mining.list.loadError' | translate }}</p>
          <p class="hint">{{ (orders.error() ?? 'errors.generic') | translate }}</p>
          <button type="button" scAction tier="secondary" (click)="orders.load()">{{ 'errors.retry' | translate }}</button>
        </div>
      }
      @case ('ready') {
        <section class="kpis" [attr.aria-label]="'mining.list.kpiAria' | translate">
          <div class="sc-card kpi">
            <span class="k-label">{{ 'mining.list.kpi.open' | translate }}</span>
            <span class="k-value">{{ openCount() }}</span>
          </div>
          <div class="sc-card kpi">
            <span class="k-label">{{ 'mining.list.kpi.refining' | translate }}</span>
            <span class="k-value">{{ refiningCount() }}</span>
            @if (nextReady(); as n) {
              <span class="k-hint">{{ 'mining.list.kpi.nextReady' | translate: { h: n.h, m: n.m } }}</span>
            }
          </div>
          <div class="sc-card kpi">
            <span class="k-label">{{ 'mining.list.kpi.owed' | translate }}</span>
            <span class="k-value">{{ owed() | mpNum }} <small>aUEC</small></span>
            <span class="k-hint">{{ 'mining.list.kpi.owedHint' | translate }}</span>
          </div>
        </section>

        <div class="bar">
          <sc-segmented variant="chips" [options]="filters" [value]="filter()" [ariaLabel]="'mining.list.filterAria' | translate"
            (valueChange)="filter.set($any($event))" />
        </div>

        @if (shown().length === 0) {
          <div class="sc-card state" role="status" data-state="empty">
            <p class="s-title">{{ (filter() === 'done' ? 'mining.list.emptyDone' : 'mining.list.empty') | translate }}</p>
            <p class="hint">{{ 'mining.list.emptyBody' | translate }}</p>
          </div>
        } @else {
          <ul class="list" data-list="own">
            @for (o of shown(); track o.id) {
              <li>
                <a class="sc-card row" [routerLink]="[base, o.id]">
                  <sc-mining-kind-icon [kind]="o.kind" />
                  <span class="main">
                    <span class="name">{{ o.name }}</span>
                    <span class="meta">
                      {{ 'mining.kind.' + o.kind | translate }} · {{ 'mining.list.crewCount' | translate: { n: o.crew.length } }} · {{ o.createdAt | scDate }}
                    </span>
                  </span>
                  <span class="st">
                    <sc-mining-status [status]="o.status" />
                    @if (remaining(o); as r) {
                      <span class="timer">{{ 'mining.timer.left' | translate: { h: r.h, m: r.m } }}</span>
                    }
                  </span>
                  <span class="money">
                    @let net = netOf(o);
                    @if (net < 0) {
                      <!-- The sale did not cover the costs: the amount missing, named, never a bare minus. -->
                      <span class="m-value short">{{ -net | mpNum }} <small>aUEC</small></span>
                      <span class="m-label">{{ 'mining.payout.shortfall' | translate }}</span>
                    } @else {
                      <span class="m-value">{{ net | mpNum }} <small>aUEC</small></span>
                      <span class="m-label">{{ (o.soldFor === null ? 'mining.list.netEstimate' : 'mining.list.net') | translate }}</span>
                    }
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      }
      @default {
        <div class="sc-card state" role="status" aria-busy="true" data-state="loading">
          <p class="hint">{{ 'mining.list.loading' | translate }}</p>
        </div>
      }
    }

    <!-- Orders friends shared with the reader: a second section on the same page (not a filter), because they
         are read-only and have another shape (the reader's own payout instead of the profit). Hidden while empty. -->
    @if (shared.state() === 'error' || shared.orders().length > 0) {
      <section class="shared" aria-labelledby="mo-shared" data-section="shared">
        <h2 id="mo-shared" class="sec-title">{{ 'mining.shared.title' | translate }}</h2>
        <p class="hint">{{ 'mining.shared.hint' | translate }}</p>
        @if (shared.state() === 'error') {
          <div class="sc-card state error" role="alert">
            <p class="s-title">{{ 'mining.shared.loadError' | translate }}</p>
            <p class="hint">{{ (shared.error() ?? 'errors.generic') | translate }}</p>
            <button type="button" scAction tier="secondary" (click)="shared.load()">{{ 'errors.retry' | translate }}</button>
          </div>
        } @else {
          <ul class="list" data-list="shared">
            @for (o of shared.orders(); track o.id) {
              <li>
                <a class="sc-card row" [routerLink]="[base, o.id]">
                  <sc-mining-kind-icon [kind]="o.kind" />
                  <span class="main">
                    <span class="name">{{ o.name }}</span>
                    <span class="meta">{{ 'mining.shared.from' | translate: { name: ownerOf(o) } }} · {{ o.sharedAt | scDate }}</span>
                  </span>
                  <span class="st"><sc-mining-status [status]="o.status" /></span>
                  <span class="money">
                    @if (o.myPayout < 0) {
                      <span class="m-value short">{{ 'mining.shared.youPayIn' | translate: { amount: (-o.myPayout | mpNum) } }}</span>
                    } @else {
                      <span class="m-value">{{ o.myPayout | mpNum }} <small>aUEC</small></span>
                    }
                    <span class="m-label">{{ 'mining.shared.yourPayout' | translate }}</span>
                  </span>
                </a>
              </li>
            }
          </ul>
        }
      </section>
    }
  `,
  styles: [
    MINING_HOST_STYLES,
    MINING_SECTION_STYLES,
    `
    .gone { margin-bottom: 16px; }
    .tools { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    sc-page-header { display: block; margin-bottom: var(--sc-space-5, 24px); }
    .kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
    .kpi { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; }
    .k-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    .k-value { font-family: var(--sc-font-display); font-size: 1.5rem; color: var(--sc-fg-0); font-variant-numeric: tabular-nums; }
    .k-value small, .m-value small { font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .k-hint { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .bar { display: flex; align-items: center; gap: 12px; margin: 24px 0 12px; flex-wrap: wrap; }
    .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(140px, auto); align-items: center; gap: 16px;
      padding: 12px 16px; color: inherit; text-decoration: none; transition: border-color 160ms ease; }
    .row:hover { border-color: var(--sc-accent); }
    .row:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .name { color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
    .meta { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .st { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
    .timer { color: var(--sc-fg-1); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
    .money { display: flex; flex-direction: column; align-items: flex-end; text-align: right; }
    .m-value { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; font-weight: 600; }
    .m-value.short { color: var(--sc-warning); }
    .m-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .shared { display: flex; flex-direction: column; gap: 8px; margin-top: 32px; }
    .sec-title { margin: 0; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
    @media (max-width: 720px) {
      .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .kpis .kpi:last-child { grid-column: 1 / -1; }
      .row { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: 'icon main st' 'icon main money'; row-gap: 4px; gap: 12px; }
      .row > sc-mining-kind-icon { grid-area: icon; align-self: start; }
      .main { grid-area: main; }
      .st { grid-area: st; }
      .money { grid-area: money; }
    }
  `,
  ],
})
export class MiningOrdersComponent {
  protected readonly orders = inject(WorkOrdersService);
  protected readonly shared = inject(SharedWorkOrdersService);

  protected readonly base = hqMining;
  protected readonly newLink = hqMiningNew;
  protected readonly refineryLink = codexRefinery;
  /** What helps before and after an order: the steps of mining and salvage, and a session with the crew. */
  protected readonly tools = [
    { key: 'industry.title.mining', link: hqIndustry('find') },
    { key: 'industry.title.salvage', link: hqIndustry('wreck') },
    { key: 'industry.session.title', link: hqSession },
  ];
  protected readonly crumbs: readonly PageCrumb[] = [MINING_HQ_CRUMB, originCrumb(inject(NavOriginService), MINING_PLAN_CRUMB) ?? MINING_PLAN_CRUMB];
  protected readonly filters: readonly ScSegmentOption[] = [
    { value: 'open', labelKey: 'mining.list.filter.open' },
    { value: 'done', labelKey: 'mining.list.filter.done' },
    { value: 'all', labelKey: 'mining.list.filter.all' },
  ];
  protected readonly filter = signal<ListFilter>('open');

  /** Tick for the refinery countdowns. */
  private readonly now = signal(Date.now());

  protected readonly shown = computed(() => {
    const f = this.filter();
    return this.orders.orders().filter((o) => f === 'all' || (f === 'done') === (o.status === 'paid'));
  });
  protected readonly openCount = computed(() => this.orders.orders().filter((o) => o.status !== 'paid').length);
  protected readonly refiningCount = computed(() => this.orders.orders().filter((o) => o.status === 'refining').length);
  protected readonly nextReady = computed(() => {
    const ms = this.orders.orders().map((o) => refineRemainingMs(o, this.now())).filter((x): x is number => x != null && x > 0);
    return ms.length ? formatDuration(Math.min(...ms)) : null;
  });
  /** What the reader still owes the crew: unpaid members' positive payouts on sold orders. */
  protected readonly owed = computed(() =>
    this.orders.orders().filter((o) => o.status === 'sold').reduce(
      (s, o) => s + payoutTable(o).rows.filter((p) => !p.member.isOwner && !p.member.paid && p.total > 0).reduce((t, p) => t + p.total, 0), 0),
  );

  /** The form left for this list because the order it edited is gone: the list says so once. */
  protected readonly goneKey = WORK_ORDER_ERRORS.gone;

  constructor() {
    wireMiningPage();
    // Each visit reads the current state (another device, a friend's new share); the services do not refresh alone.
    if (this.orders.state() !== 'loading') void this.orders.load();
    if (this.shared.state() !== 'loading') void this.shared.load();
    const t = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(t);
      if (this.orders.saveError() === this.goneKey) this.orders.saveError.set(null);
    });
  }

  protected netOf(o: WorkOrder): number {
    return payoutTable(o).net;
  }

  protected remaining(o: WorkOrder) {
    const ms = refineRemainingMs(o, this.now());
    return ms != null && ms > 0 ? formatDuration(ms) : null;
  }

  protected ownerOf(o: SharedWorkOrder): string {
    return o.ownerName || (o.ownerHandle ? `@${o.ownerHandle}` : '—');
  }
}
