import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { OrderEstimate, WorkOrder } from './mining-proto.types';
import { MiningNumberPipe } from './mining-proto.ui';

/**
 * PROTOTYPE (concept/mining-crew-ops): the payout table — the one answer a crew
 * wants after a run: "who gets how much, and who is still owed". Gross → costs →
 * net on top, one row per member below, totals sum exactly (rounding to the owner).
 */
@Component({
  selector: 'sc-mining-payout-table',
  standalone: true,
  imports: [TranslatePipe, MiningNumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let e = est();
    <dl class="sum">
      <div><dt>{{ (order().soldFor === null ? 'mining.payout.grossEstimate' : 'mining.payout.gross') | translate }}</dt><dd>{{ e.gross | mpNum }} <small>aUEC</small></dd></div>
      @if (e.refineFee > 0) {
        <div><dt>{{ 'mining.payout.fee' | translate }}</dt><dd class="minus">−{{ e.refineFee | mpNum }}</dd></div>
      }
      @if (e.expenses > 0) {
        <div><dt>{{ 'mining.payout.expenses' | translate }}</dt><dd class="minus">−{{ e.expenses | mpNum }}</dd></div>
      }
      <div class="net"><dt>{{ 'mining.payout.net' | translate }}</dt><dd>{{ e.net | mpNum }} <small>aUEC</small></dd></div>
    </dl>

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
          @for (p of e.payouts; track p.member.id) {
            <tr [class.is-paid]="p.member.paid">
              <th scope="row">{{ p.member.isOwner ? ('mining.crew.you' | translate) : p.member.name }}</th>
              <td class="opt">{{ 'mining.role.' + p.member.role | translate }}</td>
              <td class="num opt">{{ p.fraction * 100 | mpNum: 1 }} %</td>
              <td class="num opt">{{ p.share | mpNum }}</td>
              <td class="num">{{ p.reimburse ? (p.reimburse | mpNum) : '–' }}</td>
              <td class="num total">{{ p.total | mpNum }}</td>
              @if (payable()) {
                <td class="paid-col">
                  @if (p.member.isOwner) {
                    <span class="self">{{ 'mining.payout.self' | translate }}</span>
                  } @else {
                    <label class="tick">
                      <input type="checkbox" [checked]="p.member.paid" (change)="paidChange.emit({ id: p.member.id, paid: $any($event.target).checked })" />
                      <span class="sc-sr-only">{{ 'mining.payout.markPaid' | translate: { name: p.member.name } }}</span>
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
    .sum div { display: flex; flex-direction: column; gap: 2px; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); }
    .sum dt { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .sum dd { margin: 0; color: var(--sc-fg-0); font-variant-numeric: tabular-nums; font-weight: 600; }
    .sum dd small { color: var(--sc-fg-2); font-weight: 400; }
    .sum .minus { color: var(--sc-fg-1); }
    .sum .net { border-color: var(--sc-accent); }
    .sum .net dd { color: var(--sc-accent); font-size: 1.125rem; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); white-space: nowrap; }
    thead th { color: var(--sc-fg-2); font-weight: 400; font-size: max(0.8125rem, var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th { color: var(--sc-fg-0); font-weight: 600; }
    td { color: var(--sc-fg-1); }
    .num { text-align: right; }
    .total { color: var(--sc-fg-0); font-weight: 600; }
    .paid-col { text-align: center; }
    tr.is-paid td, tr.is-paid th { color: var(--sc-fg-2); }
    tr.is-paid .total { color: var(--sc-success); }
    .self { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); }
    .tick { display: inline-grid; place-items: center; min-width: 32px; min-height: 32px; cursor: pointer; }
    /* ds-ok: native checkbox tinted with the accent token; StarUI has no styled checkbox yet. */
    .tick input { width: 18px; height: 18px; accent-color: var(--sc-accent); cursor: pointer; }
    /* Phone: crew, reimbursement, payout and the paid tick fit 358px; role and shares are in the hint above. */
    @media (max-width: 720px) { .opt { display: none; } th, td { padding: 8px; } }
    @media (pointer: coarse) { .tick { min-width: 48px; min-height: 48px; } }
  `],
})
export class MiningPayoutTableComponent {
  readonly order = input.required<WorkOrder>();
  readonly est = input.required<OrderEstimate>();
  /** Shows the "paid" column (once the haul is sold). */
  readonly payable = input(false);
  readonly paidChange = output<{ id: string; paid: boolean }>();
}
