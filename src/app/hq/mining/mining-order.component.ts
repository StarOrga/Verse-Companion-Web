import { HQ_PLATE_STYLES, HQ_SURFACE_STYLES } from '../ui/hq-material';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { logWarn } from '../../core/log';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { NavOriginService, PageCrumb, originCrumb, withoutRepeats } from '../../shared/page-header/nav-origin.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { codexRefinery, hqEinsatzHref, hqMining, hqMiningEdit } from '../hq-routes';
import { formatDuration, lineRefines, lineValue, nextStatus, payoutTable, refineRemainingMs, refinedScu, statusFlow } from './data/work-order-payout';
import { WorkOrderPricesService } from './data/work-order-prices.service';
import { materialById, methodById, refineryById, salePriceId, unitOf, usesRefinery } from './data/work-order-reference';
import { SharedWorkOrder, WorkOrder, WorkOrderLine, WorkOrderStatus } from './data/work-order.types';
import { SharedWorkOrdersService } from './data/shared-work-orders.service';
import { WorkOrdersService } from './data/work-orders.service';
import { MINING_HQ_CRUMB, MINING_LIST_CRUMB, MINING_PLAN_CRUMB } from './mining-orders.component';
import { MiningPayoutTableComponent } from './mining-payout-table.component';
import { MINING_HOST_STYLES, MINING_SECTION_STYLES, MiningKindIconComponent, MiningNumberPipe, MiningRefNoteComponent, MiningStatusComponent, PriceLabel, priceLabel, wireMiningPage } from './mining.ui';

/** What the haul, refinery and status blocks need: the owner's order and a shared one both have it. */
type HaulShape = Pick<WorkOrder, 'kind' | 'status' | 'lines' | 'refineryId' | 'methodId' | 'refineStartedAt' | 'refineMinutes'>;

/**
 * One crew work order (`/hq/mining/:id`).
 * - The owner's order: status steps, refinery timer, haul, payout table with "paid" ticks, record-sale through the
 *   app's prompt (estimate prefilled), delete with a danger confirm, and "Geteilt mit": which friends in the crew
 *   see the order (a tick each, reversible) and who confirmed "received". Guests are listed as never seeing it.
 * - An order a friend shared with the reader: the same order read-only and the reader's OWN share (role, share,
 *   payout, paid tick) with a "received" toggle once sold; nothing of the other members (the server never sends it).
 */
@Component({
  selector: 'sc-mining-order',
  standalone: true,
  imports: [
    NgTemplateOutlet, RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, PageHeaderComponent, ScTooltipDirective,
    MiningPayoutTableComponent, MiningKindIconComponent, MiningNumberPipe, MiningStatusComponent, MiningRefNoteComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (own(); as o) {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [eyebrow]="'mining.kind.' + o.kind | translate" [title]="o.name" [rememberAs]="o.name"
        [subtitle]="'mining.detail.subtitle' | translate: { n: o.crew.length, date: (o.createdAt | scDate) }">
        <div phAside class="aside"><sc-mining-kind-icon [kind]="o.kind" /><sc-mining-status [status]="o.status" /></div>
        <button phActions type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'mining.detail.delete' | translate"
          [scTooltip]="'mining.detail.delete' | translate" scTooltipTier="label" [disabled]="busy()" (click)="remove(o)" data-action="delete">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </button>
        <a phActions scAction tier="secondary" [routerLink]="editLink(o)">{{ 'mining.detail.edit' | translate }}</a>
        <button phActions type="button" scAction tier="secondary" (click)="copy(o)">{{ (copied() ? 'mining.detail.copied' : 'mining.detail.copy') | translate }}</button>
        @if (o.status === 'sold') {
          <button phActions type="button" scAction tier="secondary" [disabled]="busy()" (click)="editSale(o)" data-action="edit-sale">{{ 'mining.detail.editSale' | translate }}</button>
        }
        @if (next(o); as n) {
          <button phActions type="button" scAction tier="primary" [busy]="busy()" [disabled]="n === 'ready' && !timerDone(o)" data-action="advance"
            [scTooltip]="n === 'ready' && !timerDone(o) ? ('mining.detail.waitTimer' | translate) : ''" scTooltipTier="label" (click)="advance(o, n)">{{ 'mining.advance.' + n | translate }}</button>
        }
      </sc-page-header>

      @if (orders.saveError(); as err) { <p class="err" role="alert">{{ err | translate }}</p> }
      <ng-container *ngTemplateOutlet="steps; context: { $implicit: o }" />

      <div class="cols">
        <div class="col">
          <ng-container *ngTemplateOutlet="refinery; context: { $implicit: o }" />
          <ng-container *ngTemplateOutlet="haul; context: { $implicit: o }" />
          @if (einsatzTitle(o); as t) {
            <p class="hint">{{ 'mining.detail.einsatz' | translate }} <a class="ref-link" [routerLink]="einsatzLink()">{{ t }}</a></p>
          }
        </div>

        <div class="col">
          <section class="sc-card plate sec payout" aria-labelledby="od-pay">
            <h2 id="od-pay" class="sec-h">{{ 'mining.detail.payout' | translate }}</h2>
            <p class="hint">{{ 'mining.split.hint.' + o.shareMode | translate }}</p>
            <p class="hint">{{ 'mining.shortfall.ruleIs' | translate: { rule: ('mining.shortfall.' + o.shortfallRule | translate) } }}</p>
            <sc-mining-payout-table [order]="o" [busy]="busy()" [payable]="o.status === 'sold' || o.status === 'paid'" (paidChange)="setPaid(o, $event.id, $event.paid)" />
            @if (o.expenses.length) {
              <h3 class="sub-h">{{ 'mining.edit.expenses' | translate }}</h3>
              <ul class="exp">
                @for (e of o.expenses; track $index) {
                  <li><span>{{ e.label }}</span><span class="who">{{ 'mining.edit.paidBy' | translate: { name: claimant(o, e.claimantId) ?? ('mining.crew.you' | translate) } }}</span><b>{{ e.amount | mpNum }} aUEC</b></li>
                }
              </ul>
            }
            @if (o.status === 'sold' && openPayouts(o) > 0) {
              <p class="owed" role="status" data-open="out">{{ 'mining.detail.owed' | translate: { n: openPayouts(o) } }}</p>
            }
            @if (o.status === 'sold' && openPayIns(o) > 0) {
              <p class="owed" role="status" data-open="in">{{ 'mining.detail.owedIn' | translate: { n: openPayIns(o) } }}</p>
            }
          </section>

          <!-- Sharing: explicit per friend (no automatic share when a friend joins the crew), reversible. -->
          <section class="sc-card plate sec" aria-labelledby="od-share" data-section="share">
            <h2 id="od-share" class="sec-h">{{ 'mining.share.title' | translate }}</h2>
            <p class="hint">{{ 'mining.share.hint' | translate }}</p>
            @if (friendsInCrew(o).length === 0) {
              <p class="hint" data-share-empty>{{ 'mining.share.noFriends' | translate }}</p>
            }
            <ul class="share-list">
              @for (m of friendsInCrew(o); track m.id) {
                @let s = shareOf(o, m.userId!);
                <li class="share-row" [attr.data-friend]="m.userId">
                  <label class="tick">
                    <input type="checkbox" [checked]="!!s" [disabled]="busy()" (change)="toggleShare(o, m.userId!, $any($event.target).checked)" />
                    <span class="who-name">{{ m.name }}</span>
                  </label>
                  <span class="share-state">
                    @if (!s) {
                      {{ 'mining.share.notShared' | translate }}
                    } @else if (s.receivedAt) {
                      <span class="ok">{{ 'mining.share.received' | translate: { date: (s.receivedAt | scDate) } }}</span>
                    } @else if (o.status === 'sold' || o.status === 'paid') {
                      {{ 'mining.share.notReceived' | translate }}
                    } @else {
                      {{ 'mining.share.sees' | translate }}
                    }
                  </span>
                </li>
              }
              @for (m of guestsInCrew(o); track m.id) {
                <li class="share-row guest" data-guest>
                  <span class="who-name">{{ m.name }}</span>
                  <span class="share-state">{{ 'mining.share.guest' | translate }}</span>
                </li>
              }
            </ul>
          </section>
        </div>
      </div>
    } @else if (sharedOrder(); as o) {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [eyebrow]="'mining.kind.' + o.kind | translate" [title]="o.name" [rememberAs]="o.name"
        [subtitle]="'mining.shared.subtitle' | translate: { name: ownerOf(o), n: o.crewCount }">
        <div phAside class="aside"><sc-mining-kind-icon [kind]="o.kind" /><sc-mining-status [status]="o.status" /></div>
      </sc-page-header>

      @if (shared.actionError(); as err) { <p class="err" role="alert">{{ err | translate }}</p> }
      <ng-container *ngTemplateOutlet="steps; context: { $implicit: o }" />

      <div class="cols">
        <div class="col">
          <ng-container *ngTemplateOutlet="refinery; context: { $implicit: o }" />
          <ng-container *ngTemplateOutlet="haul; context: { $implicit: o }" />
        </div>
        <section class="sc-card plate sec" aria-labelledby="od-mine" data-section="my-share">
          <h2 id="od-mine" class="sec-h">{{ 'mining.shared.myShare' | translate }}</h2>
          <dl class="sum">
            <div><dt>{{ (o.soldFor === null ? 'mining.payout.grossEstimate' : 'mining.payout.gross') | translate }}</dt><dd>{{ (o.soldFor ?? o.saleEstimate) | mpNum }} <small>aUEC</small></dd></div>
            <div><dt>{{ 'mining.shared.costs' | translate }}</dt><dd>−{{ o.refineFee + o.expensesTotal | mpNum }}</dd></div>
          </dl>
          <dl class="facts">
            <div><dt>{{ 'mining.payout.col.role' | translate }}</dt><dd>{{ 'mining.role.' + o.myRole | translate }}</dd></div>
            <div><dt>{{ 'mining.edit.splitMode' | translate }}</dt><dd>
              {{ 'mining.split.' + o.shareMode | translate }}@if (o.shareMode === 'custom') { · {{ 'mining.shared.units' | translate: { n: (o.myShares | mpNum: 2) } }} }
            </dd></div>
            <div><dt>{{ 'mining.shortfall.title' | translate }}</dt><dd>{{ 'mining.shortfall.' + o.shortfallRule | translate }}</dd></div>
          </dl>
          <div class="mine" [class.owes]="o.myPayout < 0" data-my-payout>
            <span class="m-label">{{ 'mining.shared.yourPayout' | translate }}</span>
            @if (o.myPayout < 0) {
              <span class="m-value">{{ 'mining.shared.youPayIn' | translate: { amount: (-o.myPayout | mpNum) } }}</span>
              <span class="hint">{{ 'mining.shared.payInHint' | translate: { name: ownerOf(o) } }}</span>
            } @else {
              <span class="m-value">{{ o.myPayout | mpNum }} <small>aUEC</small></span>
            }
            <span class="paid" [class.ok]="o.myPaid" data-my-paid>{{ ('mining.shared.' + (o.myPayout < 0 ? 'paidIn' : 'paid') + (o.myPaid ? 'Yes' : 'No')) | translate }}</span>
          </div>
          <p class="hint">{{ 'mining.shared.asOf' | translate: { name: ownerOf(o), date: (o.updatedAt | scDate: 'datetime') } }}</p>
          @if (o.status === 'sold' || o.status === 'paid') {
            <button type="button" scAction tier="secondary" [attr.aria-pressed]="!!o.myReceivedAt" [busy]="busy()" (click)="toggleReceived(o)" data-action="received">
              {{ (o.myReceivedAt ? 'mining.shared.receivedUndo' : 'mining.shared.receivedConfirm') | translate }}
            </button>
            @if (o.myReceivedAt) {
              <p class="hint ok">{{ 'mining.shared.receivedAt' | translate: { date: (o.myReceivedAt | scDate) } }}</p>
            }
          } @else {
            <p class="hint">{{ 'mining.shared.receivedLater' | translate }}</p>
          }
        </section>
      </div>
    } @else if (failed()) {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [title]="'mining.list.title' | translate" />
      <div class="sc-card plate state error" role="alert" data-state="error">
        <p class="s-title">{{ 'mining.list.loadError' | translate }}</p>
        <p class="hint">{{ (orders.error() ?? shared.error() ?? 'errors.generic') | translate }}</p>
        <button type="button" scAction tier="secondary" (click)="retry()">{{ 'errors.retry' | translate }}</button>
      </div>
    } @else if (settled()) {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [title]="'mining.detail.missingTitle' | translate" />
      <div class="sc-card plate state" role="status" data-state="missing">
        <p class="hint">{{ 'mining.detail.missingBody' | translate }}</p>
        <a scAction tier="secondary" [routerLink]="listLink">{{ 'mining.detail.backToList' | translate }}</a>
      </div>
    } @else {
      <sc-page-header data-phone-crumb [crumbs]="crumbs" [title]="'mining.list.title' | translate" />
      <div class="sc-card plate state" role="status" aria-busy="true" data-state="loading"><p class="hint">{{ 'mining.list.loading' | translate }}</p></div>
    }

    <ng-template #steps let-o>
      <ol class="steps" [attr.aria-label]="'mining.detail.stepsAria' | translate">
        @for (s of flow(o); track s; let i = $index) {
          <li [class.done]="stepIndex(o) > i" [class.now]="stepIndex(o) === i" [attr.aria-current]="stepIndex(o) === i ? 'step' : null">
            <span class="dot" aria-hidden="true">{{ stepIndex(o) > i ? '✓' : i + 1 }}</span>
            <span class="s-label">{{ 'mining.status.' + s | translate }}</span>
          </li>
        }
      </ol>
    </ng-template>

    <ng-template #refinery let-o>
      @if (refines(o)) {
        <section class="sc-card plate sec" aria-labelledby="od-ref">
          <h2 id="od-ref" class="sec-h">{{ 'mining.edit.sec.refinery' | translate }}</h2>
          <dl class="facts">
            <div><dt>{{ 'mining.edit.refinery' | translate }}</dt><dd>{{ refineryName(o) }}</dd></div>
            <div><dt>{{ 'mining.edit.method' | translate }}</dt><dd>{{ methodName(o) }}</dd></div>
            <div><dt>{{ 'mining.detail.started' | translate }}</dt><dd>{{ o.refineStartedAt ? (o.refineStartedAt | scDate: 'datetime') : '–' }}</dd></div>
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
    </ng-template>

    <ng-template #haul let-o>
      <section class="sc-card plate sec" aria-labelledby="od-haul">
        <h2 id="od-haul" class="sec-h">{{ 'mining.edit.sec.lines' | translate }}</h2>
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
                  <td class="num" [class.opt]="refines(o)">{{ l.qty | mpNum: 2 }} {{ 'mining.unit.' + unit(o) | translate }}</td>
                  @if (refines(o)) { <td class="num" [attr.data-passes]="refinesLine(o, l) ? null : ''">{{ refinedOf(o, l) | mpNum: (refinesLine(o, l) ? 0 : 2) }} {{ 'mining.unit.scu' | translate }}</td> }
                  <td class="num">
                    {{ valueOf(o, l) | mpNum }}
                    @let src = sourceOf(l);
                    <span class="src" [class.live]="src.kind === 'live'" [attr.data-price]="src.kind">{{ src.key | translate: src.params }}</span>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <!-- The list note only where a value is calculated with a list price; a live price names itself in its row. -->
        @if (hasUnsoldRaw(o)) { <p class="owed raw-note" data-raw-unsold>{{ 'mining.edit.rawNeedsRefinery' | translate }}</p> }
        @if (usesListPrice(o)) { <sc-mining-ref-note group="materialPrices" /> }
        <a class="ref-link" [routerLink]="refineryLink">{{ 'mining.detail.prices' | translate }}</a>
      </section>
    </ng-template>
  `,
  styles: [
    HQ_SURFACE_STYLES,
    HQ_PLATE_STYLES,
    MINING_HOST_STYLES,
    MINING_SECTION_STYLES,
    `
    sc-page-header { display: block; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .aside { display: flex; align-items: center; gap: 8px; }
    .steps { list-style: none; display: flex; gap: 0; margin: 16px 0; padding: 0; }
    .steps li { flex: 1 1 0; display: flex; align-items: center; gap: 8px; color: var(--sc-fg-2); position: relative; padding-right: 12px; min-width: 0; }
    .steps li:not(:last-child)::after { content: ''; flex: 1; height: 1px; background: var(--sc-border); }
    .steps li.done:not(:last-child)::after { background: var(--sc-accent); }
    .dot { display: inline-grid; place-items: center; width: 28px; height: 28px; flex: none; border-radius: 999px; border: 1px solid var(--sc-border);
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); background: var(--sc-bg-1); }
    .done .dot { border-color: var(--sc-accent); color: var(--sc-accent); }
    .now .dot { border-color: var(--sc-accent); background: var(--sc-accent); color: var(--sc-bg-0); }
    .now .s-label { color: var(--sc-fg-0); font-weight: 600; }
    .s-label { white-space: nowrap; }
    /* The payout column is the wider one: its table has seven columns and must fit without scrolling at 1280px. */
    .cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr); gap: 16px; align-items: start; }
    .col { display: grid; gap: 16px; min-width: 0; }
    .facts { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(160px, 100%), 1fr)); gap: 8px 16px; margin: 0; }
    .facts dt { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .facts dd { margin: 0; color: var(--sc-fg-0); overflow-wrap: anywhere; }
    .sum { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(140px, 40%), 1fr)); gap: 8px; margin: 0; }
    .sum div { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); }
    .sum dt { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .sum dd { margin: 0; color: var(--sc-fg-0); font-variant-numeric: tabular-nums; font-weight: 600; }
    .sum dd small { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .timer { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); }
    .t-top { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
    .t-left { font-family: var(--sc-font-display); font-size: 1.25rem; color: var(--sc-accent); font-variant-numeric: tabular-nums; }
    .t-total { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .bar { height: 4px; border-radius: 999px; background: var(--sc-bg-3); overflow: hidden; }
    .bar span { display: block; height: 100%; background: var(--sc-accent); transition: width 400ms ease; }
    .done-note { margin: 0; color: var(--sc-success); }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); white-space: nowrap; }
    thead th { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th { color: var(--sc-fg-0); font-weight: 600; }
    td { color: var(--sc-fg-1); }
    .num { text-align: right; }
    td .src { display: block; white-space: normal; }
    /* A long material name ("Construction Material Rubble") wraps, so the value column stays in view. */
    .haul tbody th { white-space: normal; }
    .exp { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .exp li { display: flex; gap: 12px; align-items: baseline; flex-wrap: wrap; color: var(--sc-fg-1); }
    .exp li span:first-child { flex: 1; }
    .exp .who { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .exp b { font-variant-numeric: tabular-nums; color: var(--sc-fg-0); font-weight: 600; }
    .owed { margin: 0; padding: 8px 12px; border-left: 2px solid var(--sc-warning); color: var(--sc-fg-1); background: var(--sc-bg-1); }
    .raw-note { margin-top: 8px; }
    .share-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .share-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 4px 0; border-bottom: 1px solid var(--sc-border); }
    .share-row.guest { color: var(--sc-fg-2); }
    .tick { display: inline-flex; align-items: center; gap: 8px; min-height: 32px; cursor: pointer; color: var(--sc-fg-0); }
    /* ds-ok: native checkbox tinted with the accent token; StarUI has no styled checkbox yet (as in the payout table). */
    .tick input { width: 18px; height: 18px; accent-color: var(--sc-accent); cursor: pointer; }
    .share-state { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .ok { color: var(--sc-success); }
    .mine { display: flex; flex-direction: column; gap: 4px; padding: 12px; border: 1px solid var(--sc-accent); border-radius: 4px; background: var(--sc-bg-1); }
    .mine .m-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .mine .m-value { font-family: var(--sc-font-display); font-size: 1.25rem; color: var(--sc-accent); font-variant-numeric: tabular-nums; }
    .mine .m-value small { font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .mine.owes { border-color: var(--sc-warning); }
    .mine.owes .m-value { color: var(--sc-warning); }
    .paid { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .err { margin: 16px 0 0; }
    @media (max-width: 1120px) { .cols { grid-template-columns: minmax(0, 1fr); } }
    @media (pointer: coarse) { .tick { min-height: 48px; } }
    @media (max-width: 720px) {
      .steps li { flex-direction: column; align-items: flex-start; gap: 4px; padding-right: 4px; }
      .steps li:not(:last-child)::after { display: none; }
      .s-label { font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); white-space: normal; }
      .haul .opt { display: none; }
      th, td { padding: 8px; white-space: normal; }
      .num { white-space: nowrap; }
    }
  `,
  ],
})
export class MiningOrderComponent {
  protected readonly orders = inject(WorkOrdersService);
  protected readonly shared = inject(SharedWorkOrdersService);
  private readonly prices = inject(WorkOrderPricesService);
  private readonly einsaetze = inject(HqEinsatzService);
  private readonly confirm = inject(ScConfirmService);
  private readonly router = inject(Router);
  private readonly translate = inject(TranslateService);

  /** Route param (component input binding). */
  readonly id = input<string>('');

  protected readonly listLink = hqMining;
  protected readonly refineryLink = codexRefinery;
  protected readonly crumbs: readonly PageCrumb[] = withoutRepeats([MINING_HQ_CRUMB, MINING_PLAN_CRUMB, originCrumb(inject(NavOriginService), MINING_LIST_CRUMB) ?? MINING_LIST_CRUMB]);
  protected readonly own = computed(() => this.orders.byId(this.id()));
  protected readonly sharedOrder = computed(() => (this.own() ? undefined : this.shared.byId(this.id())));
  /** Both lists answered (so "not found" is true). */
  protected readonly settled = computed(() => this.orders.state() === 'ready' && this.shared.state() !== 'loading' && this.shared.state() !== 'idle');
  protected readonly failed = computed(() => this.orders.state() === 'error' || (this.orders.state() === 'ready' && this.shared.state() === 'error'));
  protected readonly copied = signal(false);
  protected readonly busy = signal(false);
  private readonly now = signal(Date.now());

  constructor() {
    wireMiningPage();
    if (this.orders.state() === 'idle' || this.orders.state() === 'error') void this.orders.load();
    if (this.shared.state() !== 'loading') void this.shared.load();
    void this.prices.load();
    this.orders.saveError.set(null);
    this.shared.actionError.set(null);
    const t = setInterval(() => this.now.set(Date.now()), 15_000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  protected retry(): void {
    void this.orders.load();
    void this.shared.load();
  }

  protected flow(o: HaulShape) { return statusFlow(o); }
  protected stepIndex(o: HaulShape) { return statusFlow(o).indexOf(o.status); }
  protected next(o: WorkOrder) { return nextStatus(o); }
  protected refines(o: HaulShape) { return usesRefinery(o); }
  protected refinesLine(o: HaulShape, l: WorkOrderLine) { return lineRefines(o, l); }
  /** Raw structural salvage in an order without a refinery step: it counts 0, and the page says why. */
  protected hasUnsoldRaw(o: HaulShape) { return !usesRefinery(o) && o.lines.some((l) => !!materialById(l.materialId)?.refinesInto); }
  protected unit(o: HaulShape) { return unitOf(o.kind); }
  protected refineryName(o: HaulShape) { return refineryById(o.refineryId)?.name ?? '—'; }
  protected methodName(o: HaulShape) { return methodById(o.methodId)?.name ?? '—'; }
  protected materialName(id: string) { return materialById(id)?.name ?? id; }
  protected refinedOf(o: HaulShape, l: WorkOrderLine) { return refinedScu(o, l); }
  protected valueOf(o: HaulShape, l: WorkOrderLine) { return Math.round(lineValue(o, l, (id) => this.prices.priceOf(id).price)); }
  protected editLink(o: WorkOrder) { return hqMiningEdit(o.id); }
  protected claimant(o: WorkOrder, id: string | null): string | null {
    const m = id ? o.crew.find((x) => x.id === id) : undefined;
    return m && !m.isOwner ? m.name : null;
  }
  protected sourceOf(l: WorkOrderLine): PriceLabel { return priceLabel(this.prices, salePriceId(l.materialId)); }
  protected usesListPrice(o: HaulShape) { return o.lines.some((l) => this.sourceOf(l).kind === 'reference'); }
  /** Members who still get money: only a positive payout waits to be paid out. */
  protected openPayouts(o: WorkOrder) { return this.openRows(o).filter((p) => p.total > 0).length; }
  /** Members who still pay in (negative payout under the shortfall rule `split`). */
  protected openPayIns(o: WorkOrder) { return this.openRows(o).filter((p) => p.total < 0).length; }
  private openRows(o: WorkOrder) { return payoutTable(o).rows.filter((p) => !p.member.isOwner && !p.member.paid); }
  protected friendsInCrew(o: WorkOrder) { return o.crew.filter((m) => !m.isOwner && !!m.userId); }
  protected guestsInCrew(o: WorkOrder) { return o.crew.filter((m) => !m.isOwner && !m.userId); }
  protected shareOf(o: WorkOrder, friendId: string) { return (this.orders.shares().get(o.id) ?? []).find((s) => s.friendId === friendId) ?? null; }
  /** The linked Einsatz's title; an id the Einsatz service does not know (deleted) reads as none. */
  protected einsatzTitle(o: WorkOrder): string | null {
    return o.einsatzId ? (this.einsaetze.items().find((e) => e.id === o.einsatzId)?.title ?? null) : null;
  }
  /** The Einsatz on Planen as an in-app link (a plain href would reload the whole app). */
  protected readonly einsatzLink = computed(() => {
    const id = this.own()?.einsatzId;
    return id ? this.router.parseUrl(hqEinsatzHref(id)) : null;
  });
  protected ownerOf(o: SharedWorkOrder): string {
    return o.ownerName || (o.ownerHandle ? `@${o.ownerHandle}` : '—');
  }

  protected remaining(o: HaulShape) {
    const ms = refineRemainingMs(o, this.now());
    return ms != null && ms > 0 ? formatDuration(ms) : null;
  }
  protected timerDone(o: HaulShape) {
    const ms = refineRemainingMs(o, this.now());
    return ms == null || ms <= 0;
  }
  protected progress(o: HaulShape) {
    const ms = refineRemainingMs(o, this.now());
    if (ms == null || o.refineMinutes <= 0) return 100;
    return Math.min(100, Math.max(0, 100 - (ms / (o.refineMinutes * 60_000)) * 100));
  }

  private async run(job: () => Promise<unknown>): Promise<void> {
    this.busy.set(true);
    try {
      await job();
    } finally {
      this.busy.set(false);
    }
  }

  /** Correct a typo in the recorded sale; the payouts follow the new total. */
  protected async editSale(o: WorkOrder): Promise<void> {
    const n = await this.askSale(String(o.soldFor ?? payoutTable(o).gross), 'common.dialog.confirm');
    if (n !== null && n !== o.soldFor) await this.run(() => this.orders.update(o.id, { soldFor: n }));
  }

  /**
   * Ask for the sale total in whole aUEC. Only digits and group separators count ("12.000.000", "12 000 000");
   * anything else ("1.5m", "12k", letters) asks again with a hint instead of being read as a different number.
   * 0 is a valid sale (an empty haul). Null = cancelled.
   */
  private async askSale(initialValue: string, confirmKey: string): Promise<number | null> {
    let value = initialValue;
    let messageKey = 'mining.detail.soldBody';
    for (;;) {
      const v = await this.confirm.prompt({ titleKey: 'mining.detail.soldTitle', messageKey, inputLabelKey: 'mining.detail.soldInput', initialValue: value, confirmKey });
      if (v == null) return null;
      const n = parseSaleAmount(v);
      if (n !== null) return n;
      value = v;
      messageKey = 'mining.detail.soldInvalid';
    }
  }

  protected async advance(o: WorkOrder, to: WorkOrderStatus): Promise<void> {
    if (to === 'sold') {
      const n = await this.askSale(String(payoutTable(o).gross), 'mining.advance.sold');
      if (n !== null) await this.run(() => this.orders.markSold(o.id, n));
      return;
    }
    if (to === 'paid') {
      await this.run(() => this.orders.update(o.id, { status: 'paid', paidAt: new Date().toISOString(), crew: o.crew.map((m) => ({ ...m, paid: true })) }));
      return;
    }
    await this.run(() => this.orders.update(o.id, { status: to }));
  }

  /**
   * Tick "paid out" for one member. The owner never pays themselves, so their row counts as paid with the first tick:
   * the order turns `paid` once every other member is ticked (the service's rule is "every crew row paid").
   */
  protected async setPaid(o: WorkOrder, id: string, paid: boolean): Promise<void> {
    const crew = o.crew.map((m) => (m.id === id ? { ...m, paid } : m.isOwner ? { ...m, paid: true } : m));
    const all = crew.every((m) => m.paid);
    const patch = all && o.status === 'sold'
      ? { crew, status: 'paid' as const, paidAt: new Date().toISOString() }
      : !all && o.status === 'paid' ? { crew, status: 'sold' as const, paidAt: null } : { crew };
    await this.run(() => this.orders.update(o.id, patch));
  }

  protected async toggleShare(o: WorkOrder, friendId: string, on: boolean): Promise<void> {
    const current = (this.orders.shares().get(o.id) ?? []).map((s) => s.friendId);
    const next = on ? [...current, friendId] : current.filter((f) => f !== friendId);
    await this.run(() => this.orders.share(o.id, next));
  }

  protected async toggleReceived(o: SharedWorkOrder): Promise<void> {
    await this.run(() => this.shared.setReceived(o.id, !o.myReceivedAt));
  }

  protected async copy(o: WorkOrder): Promise<void> {
    const t = payoutTable(o);
    const you = this.translate.instant('mining.crew.you') as string;
    const lines = [
      `${o.name} — ${this.translate.instant('mining.payout.net')}: ${t.net} aUEC`,
      ...t.rows.map((p) => {
        const who = p.member.isOwner ? you : p.member.name;
        if (p.total >= 0) return `${who}: ${p.total} aUEC`;
        return `${who}: ${this.translate.instant(p.member.isOwner ? 'mining.payout.carries' : 'mining.payout.paysIn', { amount: -p.total })}`;
      }),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    } catch (err) {
      logWarn('hq', 'work order clipboard write failed', { error: err });
    }
  }

  protected async remove(o: WorkOrder): Promise<void> {
    const ok = await this.confirm.confirm({ titleKey: 'mining.detail.deleteTitle', messageKey: 'mining.detail.deleteBody', params: { name: o.name }, confirmKey: 'mining.detail.delete', tone: 'danger' });
    if (!ok) return;
    this.busy.set(true);
    const done = await this.orders.remove(o.id);
    this.busy.set(false);
    if (done) void this.router.navigateByUrl(hqMining);
  }
}

/** A whole aUEC amount typed by hand: digits with optional group separators (space, dot, comma, apostrophe). Null when it is anything else. */
export function parseSaleAmount(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d[\d\s.,'’]*$/.test(t)) return null;
  const n = Number(t.replace(/\D/g, ''));
  return Number.isSafeInteger(n) ? n : null;
}