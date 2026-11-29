import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { HQ_ROOT, codexRefinery, hqMining } from '../hq-routes';
import { estimate, formatDuration, refineRemainingMs } from './mining-proto.calc';
import { MiningProtoStore } from './mining-proto.store';
import { WorkOrder } from './mining-proto.types';
import { MiningKindIconComponent, MiningNumberPipe, MiningStatusComponent, SampleTagComponent } from './mining-proto.ui';

type ListFilter = 'open' | 'done' | 'all';

/** PROTOTYPE (concept/mining-crew-ops): HQ ▸ Crew-Aufträge — every mining/salvage work order of the reader. */
@Component({
  selector: 'sc-mining-orders',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, PageHeaderComponent, ScSegmentedComponent,
    MiningKindIconComponent, MiningStatusComponent, MiningNumberPipe, SampleTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      [crumbs]="crumbs"
      [eyebrow]="'hq.title' | translate"
      [title]="'mining.list.title' | translate"
      [subtitle]="'mining.list.subtitle' | translate">
      <a phActions scAction tier="secondary" [routerLink]="refineryLink">{{ 'mining.list.reference' | translate }}</a>
      <a phActions scAction tier="primary" [routerLink]="newLink">{{ 'mining.list.new' | translate }}</a>
    </sc-page-header>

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
      <sc-sample-tag />
    </div>

    @if (shown().length === 0) {
      <div class="sc-card empty" role="status">
        <p class="e-title">{{ (filter() === 'done' ? 'mining.list.emptyDone' : 'mining.list.empty') | translate }}</p>
        <p class="e-body">{{ 'mining.list.emptyBody' | translate }}</p>
        <a scAction tier="secondary" [routerLink]="newLink">{{ 'mining.list.new' | translate }}</a>
      </div>
    } @else {
      <ul class="list">
        @for (o of shown(); track o.id) {
          @let est = estimateOf(o);
          <li>
            <a class="sc-card row" [routerLink]="[base, o.id]">
              <sc-mining-kind-icon [kind]="o.kind" />
              <span class="main">
                <span class="name">{{ o.name }}</span>
                <span class="meta">
                  {{ 'mining.kind.' + o.kind | translate }} · {{ 'mining.list.crewCount' | translate: { n: o.crew.length } }} · {{ o.createdAt | scDate }}
                </span>
              </span>
              <span class="state">
                <sc-mining-status [status]="o.status" />
                @if (remaining(o); as r) {
                  <span class="timer">{{ 'mining.timer.left' | translate: { h: r.h, m: r.m } }}</span>
                }
              </span>
              <span class="money">
                <span class="m-value">{{ est.net | mpNum }} <small>aUEC</small></span>
                <span class="m-label">{{ (o.soldFor === null ? 'mining.list.netEstimate' : 'mining.list.net') | translate }}</span>
              </span>
            </a>
          </li>
        }
      </ul>
    }

    <p class="foot">
      <span>{{ 'mining.list.protoNote' | translate }}</span>
      <button type="button" scAction tier="secondary" (click)="reset()">{{ 'mining.list.resetDemo' | translate }}</button>
    </p>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .kpis { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 16px; }
    .kpi { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; }
    .k-label { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    .k-value { font-family: var(--sc-font-display); font-size: 1.5rem; color: var(--sc-fg-0); font-variant-numeric: tabular-nums; }
    .k-value small, .m-value small { font-size: max(0.8125rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .k-hint { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 24px 0 12px; flex-wrap: wrap; }
    .list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto minmax(140px, auto); align-items: center; gap: 16px;
      padding: 12px 16px; color: inherit; text-decoration: none; transition: border-color 160ms ease, transform 160ms ease; }
    .row:hover { border-color: var(--sc-accent); }
    .row:focus-visible { outline: none; box-shadow: var(--sc-focus-ring); }
    .main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .name { color: var(--sc-fg-0); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .meta { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .state { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
    .timer { color: var(--sc-fg-1); font-size: max(0.8125rem, var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
    .money { display: flex; flex-direction: column; align-items: flex-end; }
    .m-value { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; font-weight: 600; }
    .m-label { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .empty { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 24px; }
    .empty p { margin: 0; }
    .e-title { color: var(--sc-fg-0); font-weight: 600; }
    .e-body { color: var(--sc-fg-2); max-width: var(--sc-measure); }
    .foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin: 24px 0 0;
      color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    @media (max-width: 720px) {
      .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .kpis .kpi:last-child { grid-column: 1 / -1; }
      .row { grid-template-columns: auto minmax(0, 1fr) auto; grid-template-areas: 'icon main state' 'icon main money'; row-gap: 4px; }
      .row > sc-mining-kind-icon { grid-area: icon; align-self: start; }
      .main { grid-area: main; }
      .state { grid-area: state; }
      .money { grid-area: money; }
      .name { white-space: normal; }
    }
  `],
})
export class MiningOrdersComponent {
  private readonly store = inject(MiningProtoStore);
  private readonly confirm = inject(ScConfirmService);

  protected readonly base = hqMining;
  protected readonly newLink = `${hqMining}/new`;
  protected readonly refineryLink = codexRefinery;
  protected readonly crumbs = [{ labelKey: 'hq.title', link: HQ_ROOT }];
  protected readonly filters: readonly ScSegmentOption[] = [
    { value: 'open', labelKey: 'mining.list.filter.open' },
    { value: 'done', labelKey: 'mining.list.filter.done' },
    { value: 'all', labelKey: 'mining.list.filter.all' },
  ];
  protected readonly filter = signal<ListFilter>('open');

  /** Minute tick for the refinery countdowns. */
  private readonly now = signal(Date.now());

  protected readonly shown = computed(() => {
    const f = this.filter();
    return this.store.orders().filter((o) => f === 'all' || (f === 'done') === (o.status === 'paid'));
  });
  protected readonly openCount = computed(() => this.store.orders().filter((o) => o.status !== 'paid').length);
  protected readonly refiningCount = computed(() => this.store.orders().filter((o) => o.status === 'refining').length);
  protected readonly nextReady = computed(() => {
    const ms = this.store.orders().map((o) => refineRemainingMs(o, this.now())).filter((x): x is number => x != null && x > 0);
    return ms.length ? formatDuration(Math.min(...ms)) : null;
  });
  /** What the reader still owes the crew: unpaid members' totals on orders that are sold. */
  protected readonly owed = computed(() =>
    this.store.orders().filter((o) => o.status === 'sold').reduce(
      (s, o) => s + estimate(o).payouts.filter((p) => !p.member.isOwner && !p.member.paid).reduce((t, p) => t + p.total, 0), 0),
  );

  constructor() {
    const t = setInterval(() => this.now.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  protected estimateOf(o: WorkOrder) {
    return estimate(o);
  }

  protected remaining(o: WorkOrder) {
    const ms = refineRemainingMs(o, this.now());
    return ms != null && ms > 0 ? formatDuration(ms) : null;
  }

  protected async reset(): Promise<void> {
    const ok = await this.confirm.confirm({ titleKey: 'mining.list.resetTitle', messageKey: 'mining.list.resetBody', confirmKey: 'mining.list.resetDemo', tone: 'danger' });
    if (ok) this.store.resetDemo();
  }
}
