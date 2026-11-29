import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { logWarn } from '../../core/log';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { HQ_ROOT, codexRefinery, hqMining } from '../hq-routes';
import { estimate, formatDuration, grossEstimate, nextStatus, refineRemainingMs, refinedScu, statusFlow } from './mining-proto.calc';
import { materialById, methodById, refineryById, unitOf, usesRefinery } from './mining-proto.data';
import { MiningPayoutTableComponent } from './mining-payout-table.component';
import { MiningProtoStore } from './mining-proto.store';
import { WorkOrder, WorkOrderStatus } from './mining-proto.types';
import { MiningKindIconComponent, MiningNumberPipe, MiningStatusComponent, SampleTagComponent } from './mining-proto.ui';

/** PROTOTYPE (concept/mining-crew-ops): one work order — status, refinery timer, haul, payout table. */
@Component({
  selector: 'sc-mining-order',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, PageHeaderComponent, ScTooltipDirective,
    MiningPayoutTableComponent, MiningKindIconComponent, MiningNumberPipe, MiningStatusComponent, SampleTagComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (order(); as o) {
      @let est = estimateOf(o);
      <sc-page-header [crumbs]="crumbs" [eyebrow]="'mining.kind.' + o.kind | translate" [title]="o.name"
        [subtitle]="'mining.detail.subtitle' | translate: { n: o.crew.length, date: (o.createdAt | scDate) }">
        <div phAside class="aside"><sc-mining-kind-icon [kind]="o.kind" /><sc-mining-status [status]="o.status" /></div>
        <button phActions type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'mining.detail.delete' | translate"
          [scTooltip]="'mining.detail.delete' | translate" scTooltipTier="label" (click)="remove(o)">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <button phActions type="button" scAction tier="secondary" (click)="copy(o)">{{ (copied() ? 'mining.detail.copied' : 'mining.detail.copy') | translate }}</button>
        @if (next(o); as n) {
          <button phActions type="button" scAction tier="primary" [disabled]="n === 'ready' && !timerDone(o)"
            [scTooltip]="n === 'ready' && !timerDone(o) ? ('mining.detail.waitTimer' | translate) : ''" scTooltipTier="label" (click)="advance(o, n)">{{ 'mining.advance.' + n | translate }}</button>
        }
      </sc-page-header>

      <ol class="steps" [attr.aria-label]="'mining.detail.stepsAria' | translate">
        @for (s of flow(o); track s; let i = $index) {
          <li [class.done]="stepIndex(o) > i" [class.now]="stepIndex(o) === i" [attr.aria-current]="stepIndex(o) === i ? 'step' : null">
            <span class="dot" aria-hidden="true">{{ stepIndex(o) > i ? '✓' : i + 1 }}</span>
            <span class="s-label">{{ 'mining.status.' + s | translate }}</span>
          </li>
        }
      </ol>

      <div class="cols">
        <div class="col">
          @if (refines(o)) {
            <section class="sc-card sec" aria-labelledby="od-ref">
              <h2 id="od-ref" class="sec-h">{{ 'mining.edit.sec.refinery' | translate }} <sc-sample-tag /></h2>
              <dl class="facts">
                <div><dt>{{ 'mining.edit.refinery' | translate }}</dt><dd>{{ refineryName(o) }}</dd></div>
                <div><dt>{{ 'mining.edit.method' | translate }}</dt><dd>{{ methodName(o) }}</dd></div>
                <div><dt>{{ 'mining.detail.started' | translate }}</dt><dd>{{ o.refineStartedAt | scDate: 'datetime' }}</dd></div>
              </dl>
              @if (o.status === 'refining') {
                @let r = remaining(o);
                <div class="timer" role="timer" [attr.aria-label]="'mining.detail.timerAria' | translate">
                  <div class="t-top">
                    <span class="t-left">
                      @if (r) { {{ 'mining.timer.left' | translate: { h: r.h, m: r.m } }} } @else { {{ 'mining.timer.done' | translate }} }
                    </span>
                    <span class="t-total">{{ 'mining.detail.ofTotal' | translate: { min: o.refineMinutes } }}</span>
                  </div>
                  <div class="bar"><span [style.width.%]="progress(o)"></span></div>
                </div>
              } @else {
                <p class="done-note">{{ 'mining.detail.refineDone' | translate }}</p>
              }
            </section>
          }

          <section class="sc-card sec" aria-labelledby="od-haul">
            <h2 id="od-haul" class="sec-h">{{ 'mining.edit.sec.lines' | translate }} <sc-sample-tag /></h2>
            <div class="sc-table-scroll">
              <table class="haul">
                <thead>
                  <tr>
                    <th scope="col">{{ 'mining.edit.material' | translate }}</th>
                    <th scope="col" class="num" [class.opt]="refines(o)">{{ 'mining.detail.raw' | translate }}</th>
                    @if (refines(o)) { <th scope="col" class="num">{{ 'mining.detail.refined' | translate }}</th> }
                    <th scope="col" class="num">{{ 'mining.detail.value' | translate }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (l of o.lines; track $index) {
                    <tr>
                      <th scope="row">{{ materialName(l.materialId) }}</th>
                      <td class="num" [class.opt]="refines(o)">{{ l.scu | mpNum }} {{ 'mining.unit.' + unit(o) | translate }}</td>
                      @if (refines(o)) { <td class="num">{{ refinedOf(o, l) | mpNum }} {{ 'mining.unit.scu' | translate }}</td> }
                      <td class="num">{{ valueOf(o, l) | mpNum }}</td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row">{{ 'mining.detail.sum' | translate }}</th>
                    <td [class.opt]="refines(o)"></td>
                    @if (refines(o)) { <td class="num">{{ est.refinedScu | mpNum }} {{ 'mining.unit.scu' | translate }}</td> }
                    <td class="num">{{ estimateValue(o) | mpNum }}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <a class="ref-link" [routerLink]="refineryLink">{{ 'mining.detail.prices' | translate }}</a>
          </section>
        </div>

        <section class="sc-card sec payout" aria-labelledby="od-pay">
          <h2 id="od-pay" class="sec-h">{{ 'mining.detail.payout' | translate }}</h2>
          <p class="hint">{{ 'mining.split.hint.' + o.shareMode | translate }}</p>
          <sc-mining-payout-table [order]="o" [est]="est" [payable]="o.status === 'sold' || o.status === 'paid'" (paidChange)="setPaid(o, $event.id, $event.paid)" />
          @if (o.expenses.length) {
            <h3 class="sub-h">{{ 'mining.edit.expenses' | translate }}</h3>
            <ul class="exp">
              @for (e of o.expenses; track e.id) {
                <li><span>{{ e.label }}</span><span class="who">{{ 'mining.edit.paidBy' | translate: { name: claimant(o, e.claimantId) ?? ('mining.crew.you' | translate) } }}</span><b>{{ e.amount | mpNum }} aUEC</b></li>
              }
            </ul>
          }
          @if (o.status === 'sold' && openPayouts(o) > 0) {
            <p class="owed" role="status">{{ 'mining.detail.owed' | translate: { n: openPayouts(o) } }}</p>
          }
        </section>
      </div>
    } @else {
      <sc-page-header [crumbs]="crumbs" [eyebrow]="'mining.list.title' | translate" [title]="'mining.detail.missingTitle' | translate" />
      <div class="sc-card sec" role="status">
        <p class="hint">{{ 'mining.detail.missingBody' | translate }}</p>
        <a scAction tier="secondary" [routerLink]="listLink">{{ 'mining.detail.backToList' | translate }}</a>
      </div>
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .aside { display: flex; align-items: center; gap: 8px; }
    .steps { list-style: none; display: flex; gap: 0; margin: 16px 0; padding: 0; counter-reset: s; }
    .steps li { flex: 1 1 0; display: flex; align-items: center; gap: 8px; color: var(--sc-fg-2); position: relative; padding-right: 12px; }
    .steps li:not(:last-child)::after { content: ''; flex: 1; height: 1px; background: var(--sc-border); }
    .steps li.done:not(:last-child)::after { background: var(--sc-accent); }
    .dot { display: inline-grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 999px; border: 1px solid var(--sc-border);
      font-size: max(0.8125rem, var(--sc-fs-floor)); background: var(--sc-bg-1); }
    .done .dot { border-color: var(--sc-accent); color: var(--sc-accent); }
    .now .dot { border-color: var(--sc-accent); background: var(--sc-accent); color: var(--sc-bg-0); }
    .now .s-label { color: var(--sc-fg-0); font-weight: 600; }
    .s-label { white-space: nowrap; }
    .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 16px; align-items: start; }
    .col { display: grid; gap: 16px; min-width: 0; }
    .payout { min-width: 0; }
    .sec { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; min-width: 0; }
    .sec-h { display: flex; align-items: center; gap: 12px; margin: 0; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
    .sec-h sc-sample-tag { margin-left: auto; }
    .sub-h { margin: 8px 0 0; font-size: max(0.8125rem, var(--sc-fs-floor)); color: var(--sc-fg-2); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 400; }
    .hint { margin: 0; color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 8px 16px; margin: 0; }
    .facts dt { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .facts dd { margin: 0; color: var(--sc-fg-0); }
    .timer { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); }
    .t-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; }
    .t-left { font-family: var(--sc-font-display); font-size: 1.25rem; color: var(--sc-accent); font-variant-numeric: tabular-nums; }
    .t-total { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .bar { height: 4px; border-radius: 999px; background: var(--sc-bg-3); overflow: hidden; }
    .bar span { display: block; height: 100%; background: var(--sc-accent); transition: width 400ms ease; }
    .done-note { margin: 0; color: var(--sc-success); }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); white-space: nowrap; }
    thead th { color: var(--sc-fg-2); font-weight: 400; font-size: max(0.8125rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th, tfoot th { color: var(--sc-fg-0); font-weight: 600; }
    td { color: var(--sc-fg-1); }
    tfoot td { color: var(--sc-fg-0); font-weight: 600; border-bottom: 0; }
    .num { text-align: right; }
    .ref-link { color: var(--sc-accent); font-size: max(0.8125rem, var(--sc-fs-floor)); align-self: flex-start; }
    .exp { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .exp li { display: flex; gap: 12px; align-items: baseline; color: var(--sc-fg-1); }
    .exp li span:first-child { flex: 1; }
    .exp .who { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .exp b { font-variant-numeric: tabular-nums; color: var(--sc-fg-0); font-weight: 600; }
    .owed { margin: 0; padding: 8px 12px; border-left: 2px solid var(--sc-warning); color: var(--sc-fg-1); background: var(--sc-bg-1); }
    @media (max-width: 1120px) { .cols { grid-template-columns: minmax(0, 1fr); } }
    @media (max-width: 720px) {
      .sec { padding: 12px 16px; }
      .steps li { flex-direction: column; align-items: flex-start; gap: 4px; padding-right: 4px; }
      .steps li:not(:last-child)::after { display: none; }
      .s-label { font-size: max(0.8125rem, var(--sc-fs-floor)); white-space: normal; }
      .haul .opt { display: none; }
      th, td { padding: 8px; white-space: normal; }
      .num { white-space: nowrap; }
    }
  `],
})
export class MiningOrderComponent {
  private readonly store = inject(MiningProtoStore);
  private readonly confirm = inject(ScConfirmService);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);

  /** Route param (component input binding). */
  readonly id = input<string>('');

  protected readonly listLink = hqMining;
  protected readonly refineryLink = codexRefinery;
  protected readonly crumbs = [
    { labelKey: 'hq.title', link: HQ_ROOT },
    { labelKey: 'mining.list.title', link: hqMining },
  ];
  protected readonly order = computed(() => this.store.byId(this.id()));
  protected readonly copied = signal(false);
  private readonly now = signal(Date.now());

  constructor() {
    const t = setInterval(() => this.now.set(Date.now()), 15_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  protected estimateOf(o: WorkOrder) { return estimate(o); }
  protected flow(o: WorkOrder) { return statusFlow(o.kind); }
  protected stepIndex(o: WorkOrder) { return statusFlow(o.kind).indexOf(o.status); }
  protected next(o: WorkOrder) { return nextStatus(o); }
  protected refines(o: WorkOrder) { return usesRefinery(o.kind); }
  protected unit(o: WorkOrder) { return unitOf(o.kind); }
  protected refineryName(o: WorkOrder) { return refineryById(o.refineryId)?.name ?? '—'; }
  protected methodName(o: WorkOrder) { return methodById(o.methodId)?.name ?? '—'; }
  protected materialName(id: string) { return materialById(id)?.name ?? id; }
  protected refinedOf(o: WorkOrder, l: WorkOrder['lines'][number]) { return refinedScu(o, l); }
  protected valueOf(o: WorkOrder, l: WorkOrder['lines'][number]) { return Math.round(refinedScu(o, l) * (materialById(l.materialId)?.price ?? 0)); }
  protected estimateValue(o: WorkOrder) { return grossEstimate(o); }
  protected claimant(o: WorkOrder, id: string): string | null {
    const m = o.crew.find((x) => x.id === id);
    return m && !m.isOwner ? m.name : null;
  }
  protected openPayouts(o: WorkOrder) { return o.crew.filter((m) => !m.isOwner && !m.paid).length; }

  protected remaining(o: WorkOrder) {
    const ms = refineRemainingMs(o, this.now());
    return ms != null && ms > 0 ? formatDuration(ms) : null;
  }
  protected timerDone(o: WorkOrder) {
    const ms = refineRemainingMs(o, this.now());
    return ms == null || ms <= 0;
  }
  protected progress(o: WorkOrder) {
    const ms = refineRemainingMs(o, this.now());
    if (ms == null || o.refineMinutes <= 0) return 100;
    return Math.min(100, Math.max(0, 100 - (ms / (o.refineMinutes * 60_000)) * 100));
  }

  protected async advance(o: WorkOrder, to: WorkOrderStatus): Promise<void> {
    if (to === 'sold') {
      const v = await this.confirm.prompt({
        titleKey: 'mining.detail.soldTitle',
        messageKey: 'mining.detail.soldBody',
        inputLabelKey: 'mining.detail.soldInput',
        initialValue: String(grossEstimate(o)),
        confirmKey: 'mining.advance.sold',
      });
      if (v == null) return;
      const n = Math.round(Number(v.replace(/[^\d]/g, '')));
      if (!Number.isFinite(n) || n <= 0) return;
      this.store.update(o.id, { status: 'sold', soldFor: n });
      return;
    }
    if (to === 'paid') {
      this.store.update(o.id, { status: 'paid', crew: o.crew.map((m) => ({ ...m, paid: true })) });
      return;
    }
    this.store.update(o.id, { status: to });
  }

  protected setPaid(o: WorkOrder, id: string, paid: boolean): void {
    const crew = o.crew.map((m) => (m.id === id ? { ...m, paid } : m));
    const all = crew.every((m) => m.isOwner || m.paid);
    this.store.update(o.id, { crew, status: all ? 'paid' : o.status === 'paid' ? 'sold' : o.status });
  }

  protected async copy(o: WorkOrder): Promise<void> {
    const est = estimate(o);
    const you = this.translate.instant('mining.crew.you') as string;
    const lines = [
      `${o.name} — ${this.translate.instant('mining.payout.net')}: ${est.net} aUEC`,
      ...est.payouts.map((p) => `${p.member.isOwner ? you : p.member.name}: ${p.total} aUEC`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch (err) {
      logWarn('mining-proto', 'clipboard write failed', err);
    }
  }

  protected async remove(o: WorkOrder): Promise<void> {
    const ok = await this.confirm.confirm({ titleKey: 'mining.detail.deleteTitle', messageKey: 'mining.detail.deleteBody', params: { name: o.name }, confirmKey: 'mining.detail.delete', tone: 'danger' });
    if (!ok) return;
    this.store.remove(o.id);
    void this.router.navigateByUrl(hqMining);
  }
}
