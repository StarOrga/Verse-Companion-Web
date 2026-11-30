import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { payoutTable } from './data/work-order-payout';
import { WorkOrder } from './data/work-order.types';
import { MiningNumberPipe } from './mining.ui';

/** What the table needs of an order (a saved order or the form's draft). */
export type PayoutTableInput = Pick<WorkOrder, 'crew' | 'expenses' | 'refineFee' | 'shareMode' | 'shortfallRule' | 'saleEstimate' | 'soldFor'>;

/**
 * The payout table of a crew work order: "who gets how much, and who is still owed". Sale -> costs -> profit on
 * top, one row per member below; the rows sum to the sale exactly (rounding goes to the owner). It follows the
 * order's shortfall rule live: when the sale does not cover the costs, one plain sentence says what the rule does,
 * and a negative payout (rule `split`) reads as words ("zahlt 1.200 ein"), never as a bare minus.
 */
@Component({
  selector: 'sc-mining-payout-table',
  standalone: true,
  imports: [TranslatePipe, MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let e = table();
    <dl class="sum">
      <div><dt>{{ (order().soldFor === null ? 'mining.payout.grossEstimate' : 'mining.payout.gross') | translate }}</dt><dd>{{ e.gross | mpNum }} <small>aUEC</small></dd></div>
      @if (e.refineFee > 0) {
        <div><dt>{{ 'mining.payout.fee' | translate }}</dt><dd class="minus">−{{ e.refineFee | mpNum }}</dd></div>
      }
      @if (e.expenses > 0) {
        <div><dt>{{ 'mining.payout.expenses' | translate }}</dt><dd class="minus">−{{ e.expenses | mpNum }}</dd></div>
      }
      @if (e.shortfall > 0) {
        <div class="net short"><dt>{{ 'mining.payout.shortfall' | translate }}</dt><dd>{{ e.shortfall | mpNum }} <small>aUEC</small></dd></div>
      } @else {
        <div class="net"><dt>{{ 'mining.payout.net' | translate }}</dt><dd>{{ e.net | mpNum }} <small>aUEC</small></dd></div>
      }
    </dl>

    @if (e.shortfall > 0) {
      <p class="short-note" role="status" data-shortfall-note>
        {{ 'mining.shortfall.applied.' + order().shortfallRule | translate: { amount: (e.shortfall | mpNum) } }}
      </p>
    }

    <div class="sc-table-scroll">
      <table>
        <caption class="sc-sr-only">{{ 'mining.payout.caption' | translate }}</caption>
        <thead>
          <tr>
            <th scope="col">{{ 'mining.payout.col.member' | translate }}</th>
            <th scope="col" class="opt">{{ 'mining.payout.col.role' | translate }}</th>
            <th scope="col" class="num opt">{{ 'mining.payout.col.share' | translate }}</th>
            <th scope="col" class="num opt">{{ 'mining.payout.col.amount' | translate }}</th>
            <th scope="col" class="num">{{ 'mining.payout.col.reimburse' | translate }}</th>
            <th scope="col" class="num">{{ 'mining.payout.col.total' | translate }}</th>
            @if (payable()) { <th scope="col" class="paid-col">{{ 'mining.payout.col.paid' | translate }}</th> }
          </tr>
        </thead>
        <tbody>
          @for (p of e.rows; track p.member.id) {
            <tr [class.is-paid]="p.member.paid" [attr.data-member]="p.member.id">
              <th scope="row">{{ p.member.isOwner ? ('mining.crew.you' | translate) : p.member.name }}</th>
              <td class="opt">{{ 'mining.role.' + p.member.role | translate }}</td>
              <td class="num opt">{{ p.fraction * 100 | mpNum: 1 }} %</td>
              @if (p.share < 0) {
                <td class="num opt loss">{{ 'mining.payout.lossPart' | translate: { amount: (-p.share | mpNum) } }}</td>
              } @else {
                <td class="num opt">{{ p.share | mpNum }}</td>
              }
              <td class="num">{{ p.reimburse ? (p.reimburse | mpNum) : '–' }}</td>
              @if (p.total < 0) {
                <!-- A negative payout (shortfall rule "split"): this member pays in; the owner carries it. -->
                <td class="num total owes" data-owes>
                  {{ (p.member.isOwner ? 'mining.payout.carries' : 'mining.payout.paysIn') | translate: { amount: (-p.total | mpNum) } }}
                </td>
              } @else {
                <td class="num total">{{ p.total | mpNum }}</td>
              }
              @if (payable()) {
                <td class="paid-col">
                  @if (p.member.isOwner) {
                    <span class="self">{{ 'mining.payout.self' | translate }}</span>
                  } @else {
                    <!-- A member who pays in (negative payout) is not paid out: the tick means "paid in". -->
                    <label class="tick" [attr.data-tick]="p.total < 0 ? 'in' : 'out'">
                      <input type="checkbox" [checked]="p.member.paid" [disabled]="busy()"
                        (change)="paidChange.emit({ id: p.member.id, paid: $any($event.target).checked })" />
                      @if (p.total < 0) {
                        <span class="tick-word" aria-hidden="true">{{ 'mining.payout.paidIn' | translate }}</span>
                        <span class="sc-sr-only">{{ 'mining.payout.markPaidIn' | translate: { name: p.member.name } }}</span>
                      } @else {
                        <span class="sc-sr-only">{{ 'mining.payout.markPaid' | translate: { name: p.member.name } }}</span>
                      }
                    </label>
                  }
                </td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .sum { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(140px, 40%), 1fr)); gap: 8px; margin: 0 0 12px; }
    .sum div { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); }
    .sum dt { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .sum dd { margin: 0; color: var(--sc-fg-0); font-variant-numeric: tabular-nums; font-weight: 600; }
    .sum dd small { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .sum .minus { color: var(--sc-fg-1); }
    .sum .net { border-color: var(--sc-accent); }
    .sum .net dd { color: var(--sc-accent); font-size: 1.125rem; }
    .sum .net.short { border-color: var(--sc-warning); }
    .sum .net.short dd { color: var(--sc-warning); }
    .short-note { margin: 0 0 12px; padding: 8px 12px; border-left: 2px solid var(--sc-warning); color: var(--sc-fg-1); background: var(--sc-bg-1); max-width: var(--sc-measure); }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); white-space: nowrap; }
    thead th { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th { color: var(--sc-fg-0); font-weight: 600; }
    td { color: var(--sc-fg-1); }
    .num { text-align: right; }
    .total { color: var(--sc-fg-0); font-weight: 600; }
    .total.owes, .loss { color: var(--sc-warning); }
    /* No pinned column: a pinned tick covered the payout figures wherever the table was wider than its box.
       The table is made to fit instead (compact rules below); the scroll box stays as the last resort. */
    .paid-col { text-align: center; }
    /* The order page shows the table in one of two columns: tighter cells, and the long "pays in" wording may wrap. */
    :host { container-type: inline-size; }
    @container (max-width: 760px) {
      th, td { padding: 8px; }
      thead th { letter-spacing: 0; }
      tbody th { white-space: normal; overflow-wrap: anywhere; }
      .total.owes, .loss { white-space: normal; }
    }
    tr.is-paid td, tr.is-paid th { color: var(--sc-fg-2); }
    tr.is-paid .total { color: var(--sc-success); }
    .self { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .tick { display: inline-grid; place-items: center; min-width: 32px; min-height: 32px; cursor: pointer; }
    .tick-word { color: var(--sc-warning); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    tr.is-paid .tick-word { color: var(--sc-fg-2); }
    /* ds-ok: native checkbox tinted with the accent token; StarUI has no styled checkbox yet. */
    .tick input { width: 18px; height: 18px; accent-color: var(--sc-accent); cursor: pointer; }
    /* Phone: crew, reimbursement, payout and the paid tick fit 358px; role and shares stay in the hint above. */
    @media (max-width: 720px) {
      .opt { display: none; }
      th, td { padding: 8px 4px; }
      thead th { letter-spacing: 0; }
      tbody th { white-space: normal; overflow-wrap: anywhere; }
      .total.owes { white-space: normal; }
    }
    @media (pointer: coarse) { .tick { min-width: 48px; min-height: 48px; } }
  `],
})
export class MiningPayoutTableComponent {
  readonly order = input.required<PayoutTableInput>();
  /** Shows the "paid" column (once the haul is sold). */
  readonly payable = input(false);
  /** A save is running: the ticks wait. */
  readonly busy = input(false);
  readonly paidChange = output<{ id: string; paid: boolean }>();

  protected readonly table = computed(() => payoutTable(this.order()));
}
