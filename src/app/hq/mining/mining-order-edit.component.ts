import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { NavOriginService, PageCrumb, originCrumb } from '../../shared/page-header/nav-origin.service';
import { ScQtyStepperComponent } from '../../shared/qty-stepper/qty-stepper.component';
import { ScLaneDirective } from '../../shell/lane/phone-lane';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FriendsService } from '../../social/friends.service';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { newClientId } from '../data/hq-supplies-sync';
import { codexRefinery, hqMining, hqMiningOrder } from '../hq-routes';
import { estimateRefinery, estimateSale, lineRefines, lineValue, refinedScu, statusFlow } from './data/work-order-payout';
import { PREFILL_PARAMS, WorkOrderPrefill, readPrefill } from './data/work-order-prefill';
import { MaterialPrice, WorkOrderPricesService } from './data/work-order-prices.service';
import { CREW_ROLES, REFINERIES, REFINING_METHODS, bestRefineryFor, canRefine, materialById, materialsOf, methodById, salePriceId, unitOf, usesRefinery } from './data/work-order-reference';
import {
  CrewRole,
  ShareMode,
  ShortfallRule,
  WorkOrder,
  WorkOrderCrewMember,
  WorkOrderDraft,
  WorkOrderExpense,
  WorkOrderKind,
  WorkOrderLine,
} from './data/work-order.types';
import { WORK_ORDER_ERRORS, WORK_ORDER_LABEL_MAX, WORK_ORDER_MEMBER_NAME_MAX, WORK_ORDER_NAME_MAX, WorkOrdersService } from './data/work-orders.service';
import { MINING_HQ_CRUMB, MINING_LIST_CRUMB, MINING_PLAN_CRUMB } from './mining-orders.component';
import { MiningPayoutTableComponent } from './mining-payout-table.component';
import { MINING_HOST_STYLES, MINING_SECTION_STYLES, MiningNumberPipe, MiningPriceAgeComponent, MiningRefNoteComponent, wireMiningPage } from './mining.ui';

const KINDS: readonly WorkOrderKind[] = ['ship', 'roc', 'fps', 'salvage'];

/**
 * New crew work order (`/hq/mining/new`) and the form of a saved one (`/hq/mining/:id/edit`): one page, numbered
 * sections top to bottom (Art -> Crew -> Ausbeute -> Raffinerie -> Kosten & Aufteilung), the payout table live
 * at the end so every input shows its effect.
 *
 * Refinery fee and run time are two typed fields prefilled with `estimateRefinery()`. They follow the estimate
 * (haul, method) until the user types into them; from then on they keep the typed value, and "Schaetzung
 * uebernehmen" next to the field makes it follow the estimate again. The estimate is the median of the owner's own
 * earlier orders with the same method once two of them carry a typed value (`estimateRefinery()`); the form says
 * which of the two it shows, and a saved order remembers per field whether its value was typed.
 *
 * A salvage order has the refinery section too, behind a switch ("Direkt verkaufen" / "Ueber eine Raffinerie"):
 * off = the order works as before (collected, sold, paid), on = station, method, fee and timer like a mining order.
 *
 * A new order can come filled: the app and the mining and salvage pages put the values into the address
 * (`work-order-prefill.ts`). They are read once and dropped from the address, so a reload keeps what was changed since.
 * Nothing is saved by itself.
 *
 * An edit is sent on the version the form was filled from. When that is no longer the stored one (another tab
 * or device saved in between), the save is refused and the form is filled again from the reloaded order: the
 * unsaved edit is dropped, so the next save can only send what the form shows.
 */
@Component({
  selector: 'sc-mining-order-edit',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, PageHeaderComponent, ScQtyStepperComponent, ScSelectComponent,
    ScSegmentedComponent, ScTooltipDirective, ScLaneDirective, MiningPayoutTableComponent, MiningNumberPipe, MiningPriceAgeComponent, MiningRefNoteComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      data-phone-crumb
      [crumbs]="crumbs()"
      [title]="(id() ? 'mining.edit.titleEdit' : 'mining.edit.title') | translate"
      [subtitle]="'mining.edit.subtitle' | translate"
      [rememberAs]="(id() ? 'mining.edit.titleEdit' : 'mining.edit.title') | translate" />

    @if (id() && !loaded()) {
      @if (orders.state() === 'error') {
        <div class="sc-card state error" role="alert" data-state="error">
          <p class="s-title">{{ 'mining.list.loadError' | translate }}</p>
          <p class="hint">{{ (orders.error() ?? 'errors.generic') | translate }}</p>
          <button type="button" scAction tier="secondary" (click)="orders.load()">{{ 'errors.retry' | translate }}</button>
        </div>
      } @else if (orders.state() === 'ready') {
        <div class="sc-card state" role="status" data-state="missing">
          <p class="s-title">{{ 'mining.detail.missingTitle' | translate }}</p>
          <p class="hint">{{ 'mining.detail.missingBody' | translate }}</p>
          <a scAction tier="secondary" [routerLink]="listLink">{{ 'mining.detail.backToList' | translate }}</a>
        </div>
      } @else {
        <div class="sc-card state" role="status" aria-busy="true" data-state="loading"><p class="hint">{{ 'mining.list.loading' | translate }}</p></div>
      }
    } @else {
    <form class="form" (submit)="$event.preventDefault(); save()">
      <!-- 1 · Art -->
      <section class="sc-card sec" aria-labelledby="mo-kind">
        <h2 id="mo-kind" class="sec-h"><span class="n">1</span>{{ 'mining.edit.sec.kind' | translate }}</h2>
        <sc-segmented variant="chips" [options]="kinds" [value]="kind()" [ariaLabel]="'mining.edit.sec.kind' | translate" (valueChange)="setKind($any($event))" />
        <p class="hint">{{ 'mining.edit.kindHint.' + kind() | translate }}</p>
        <div class="grid2">
          <label class="field">
            <span class="f-label">{{ 'mining.edit.name' | translate }}</span>
            <input class="sc-input" type="text" [attr.maxlength]="nameMax" [value]="name()" (input)="name.set($any($event.target).value)"
              [placeholder]="'mining.edit.namePlaceholder' | translate" />
          </label>
          <div class="field">
            <span class="f-label">{{ 'mining.edit.einsatz' | translate }}</span>
            <!-- The link is the order's own value: it stays while the Einsaetze load (field locked) and when the
                 linked Einsatz is not in the list (one extra entry); only a choice of the user changes it. -->
            <sc-select data-field="einsatz" [options]="einsatzOptions()" [value]="einsatzId()" [disabled]="einsatzLoading()"
              [attr.aria-busy]="einsatzLoading() ? 'true' : null"
              [placeholderKey]="einsatzLoading() ? 'mining.edit.einsatzLoading' : 'mining.edit.einsatzNone'"
              [ariaLabel]="'mining.edit.einsatz' | translate" (valueChange)="einsatzId.set($event)" />
            <span class="hint">{{ 'mining.edit.einsatzHint' | translate }}</span>
          </div>
        </div>
      </section>

      <!-- 2 · Crew -->
      <section class="sc-card sec" aria-labelledby="mo-crew">
        <h2 id="mo-crew" class="sec-h"><span class="n">2</span>{{ 'mining.edit.sec.crew' | translate }}</h2>
        <ul class="crew">
          @for (m of crew(); track m.id) {
            <li class="crew-row" [attr.data-member]="m.isOwner ? 'owner' : m.userId ? 'friend' : 'guest'">
              <span class="who">
                <span class="avatar" aria-hidden="true">{{ initial(m) }}</span>
                <span class="who-name">{{ m.isOwner ? ('mining.crew.you' | translate) : m.name }}</span>
                @if (!m.isOwner) {
                  <span class="tag">{{ (m.userId ? 'mining.crew.friend' : 'mining.crew.guest') | translate }}</span>
                }
              </span>
              <sc-select class="role" [options]="roleOptions" [value]="m.role" [allowEmpty]="false"
                [ariaLabel]="'mining.crew.roleOf' | translate: { name: m.isOwner ? ('mining.crew.you' | translate) : m.name }"
                (valueChange)="patchMember(m.id, { role: $any($event) })" />
              @if (shareMode() === 'custom') {
                <sc-qty-stepper [value]="m.shares" [min]="0" [max]="20"
                  [lessLabel]="'mining.crew.sharesLess' | translate" [moreLabel]="'mining.crew.sharesMore' | translate"
                  [groupLabel]="'mining.crew.shares' | translate" (valueChange)="patchMember(m.id, { shares: $event })" />
              }
              @if (!m.isOwner) {
                <button type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'mining.crew.remove' | translate: { name: m.name }"
                  [scTooltip]="'mining.crew.remove' | translate: { name: m.name }" scTooltipTier="label" (click)="removeMember(m.id)">
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                </button>
              }
            </li>
          }
        </ul>
        <div class="add-row">
          <sc-select class="grow" data-field="friend" [options]="friendOptions()" [value]="pickedFriend()"
            [placeholderKey]="friendOptions().length ? 'mining.crew.pickFriend' : 'mining.crew.noFriends'"
            [disabled]="!friendOptions().length" [ariaLabel]="'mining.crew.pickFriend' | translate" (valueChange)="pickedFriend.set($event)" />
          <button type="button" scAction tier="secondary" [disabled]="!pickedFriend()" (click)="addFriend()">{{ 'mining.crew.addFriend' | translate }}</button>
        </div>
        <div class="add-row">
          <input class="sc-input grow" type="text" [attr.maxlength]="memberMax" [value]="guestName()" (input)="guestName.set($any($event.target).value)"
            (keydown.enter)="$event.preventDefault(); addGuest()" [placeholder]="'mining.crew.guestPlaceholder' | translate"
            [attr.aria-label]="'mining.crew.guestPlaceholder' | translate" />
          <button type="button" scAction tier="secondary" [disabled]="!guestName().trim()" (click)="addGuest()">{{ 'mining.crew.addGuest' | translate }}</button>
        </div>
        <p class="hint">{{ 'mining.crew.guestHint' | translate }}</p>
      </section>

      <!-- 3 · Ausbeute -->
      <section class="sc-card sec" aria-labelledby="mo-lines">
        <h2 id="mo-lines" class="sec-h"><span class="n">3</span>{{ 'mining.edit.sec.lines' | translate }}</h2>
        <ul class="lines">
          @for (l of lines(); track $index; let i = $index) {
            <li class="line-row">
              <sc-select class="grow" [options]="materialOptions()" [value]="l.materialId" [allowEmpty]="false"
                [ariaLabel]="'mining.edit.material' | translate" (valueChange)="patchLine(i, { materialId: $event ?? l.materialId })" />
              <label class="qty">
                <input class="sc-input" type="number" inputmode="decimal" min="0" [value]="l.qty || ''" placeholder="0"
                  (input)="patchLine(i, { qty: toNum($any($event.target).value) })" [attr.aria-label]="'mining.edit.qty' | translate" />
                <span class="unit">{{ 'mining.unit.' + unit() | translate }}</span>
              </label>
              <span class="yield">
                @if (refinesLine(l)) {
                  <span>→ {{ refinedOf(l) | mpNum }} {{ 'mining.unit.scu' | translate }}</span>
                }
                <span class="worth">{{ worthOf(l) | mpNum }} aUEC</span>
                <sc-mining-price-age class="src" [price]="priceOf(l)" />
              </span>
              <button type="button" scAction tier="tertiary" tone="danger" [disabled]="lines().length === 1"
                [attr.aria-label]="'mining.edit.removeLine' | translate" [scTooltip]="'mining.edit.removeLine' | translate" scTooltipTier="label" (click)="removeLine(i)">
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
              </button>
              @if (noteOf(l); as note) { <p class="hint line-note">{{ note | translate }}</p> }
              @if (needsRefinery(l)) { <p class="hint line-note warn" data-raw-unsold>{{ 'mining.edit.rawNeedsRefinery' | translate }}</p> }
            </li>
          }
        </ul>
        <button type="button" scAction tier="secondary" (click)="addLine()">{{ 'mining.edit.addLine' | translate }}</button>
        <sc-mining-ref-note group="materialPrices" />
      </section>

      <!-- 4 · Raffinerie (ship: always; salvage: behind the switch) -->
      @if (canRefine()) {
        <section class="sc-card sec" aria-labelledby="mo-ref" [attr.data-refines]="refines()">
          <h2 id="mo-ref" class="sec-h"><span class="n">4</span>{{ 'mining.edit.sec.refinery' | translate }}</h2>
          @if (kind() === 'salvage') {
            <sc-segmented variant="chips" data-field="refine-step" [options]="refineSteps" [value]="salvageRefines() ? 'on' : 'off'"
              [ariaLabel]="'mining.edit.refineStep.label' | translate" (valueChange)="setSalvageRefines($event === 'on')" />
            <p class="hint" data-refine-step-hint>{{ 'mining.edit.refineStep.hint.' + (salvageRefines() ? 'on' : 'off') | translate }}</p>
            @if (nothingRefines()) { <p class="hint line-note warn" role="status" data-refine-step-empty>{{ 'mining.edit.refineStep.empty' | translate }}</p> }
          }
          @if (refines()) {
          <div class="grid2">
            <div class="field">
              <span class="f-label">{{ 'mining.edit.refinery' | translate }}</span>
              <sc-select [options]="refineryOptions" [value]="refineryId()" [allowEmpty]="false" [ariaLabel]="'mining.edit.refinery' | translate" (valueChange)="refineryId.set($event)" />
            </div>
            <div class="field">
              <span class="f-label">{{ 'mining.edit.method' | translate }}</span>
              <sc-select [options]="methodOptions" [value]="methodId()" [allowEmpty]="false" [ariaLabel]="'mining.edit.method' | translate" (valueChange)="methodId.set($event)" />
            </div>
          </div>
          @if (method(); as me) {
            <p class="method-facts">
              <span>{{ 'mining.ref.yield' | translate }} <b>{{ 'mining.tier.' + me.yieldTier | translate }}</b></span>
              <span>{{ 'mining.ref.cost' | translate }} <b>{{ 'mining.tierCost.' + me.costTier | translate }}</b></span>
              <span>{{ 'mining.ref.speed' | translate }} <b>{{ 'mining.tierSpeed.' + me.speedTier | translate }}</b></span>
              <a class="ref-link" [routerLink]="refineryLink">{{ 'mining.edit.compareMethods' | translate }}</a>
            </p>
          }
          <div class="grid2">
            <div class="field" data-field="fee">
              <label class="f-label" for="mo-fee">{{ 'mining.edit.fee' | translate }}</label>
              <span class="qty">
                <input id="mo-fee" class="sc-input" type="number" inputmode="numeric" min="0" [value]="fee()" (input)="typeFee($any($event.target).value)" />
                <span class="unit">aUEC</span>
              </span>
              @if (feeTyped() !== null && feeTyped() !== estimate().fee) {
                <button type="button" class="to-est" scAction tier="secondary" data-reset="fee" [attr.data-samples]="estimate().feeSamples" (click)="feeTyped.set(null)">
                  {{ (estimate().feeSamples ? 'mining.edit.useOwnEstimate' : 'mining.edit.useEstimate') | translate: { value: (estimate().fee | mpNum), unit: 'aUEC', n: estimate().feeSamples } }}
                </button>
              } @else {
                <span class="hint" data-follows="fee" [attr.data-samples]="estimate().feeSamples">{{ (estimate().feeSamples ? 'mining.edit.followsOwn' : 'mining.edit.followsEstimate') | translate: { n: estimate().feeSamples } }}</span>
              }
            </div>
            <div class="field" data-field="minutes">
              <label class="f-label" for="mo-min">{{ 'mining.edit.timer' | translate }}</label>
              <span class="qty">
                <input id="mo-min" class="sc-input" type="number" inputmode="numeric" min="0" [value]="minutes()" (input)="typeMinutes($any($event.target).value)" />
                <span class="unit">{{ 'mining.unit.min' | translate }}</span>
              </span>
              @if (minutesTyped() !== null && minutesTyped() !== estimate().minutes) {
                <button type="button" class="to-est" scAction tier="secondary" data-reset="minutes" [attr.data-samples]="estimate().minutesSamples" (click)="minutesTyped.set(null)">
                  {{ (estimate().minutesSamples ? 'mining.edit.useOwnEstimate' : 'mining.edit.useEstimate') | translate: { value: estimate().minutes, unit: ('mining.unit.min' | translate), n: estimate().minutesSamples } }}
                </button>
              } @else {
                <span class="hint" data-follows="minutes" [attr.data-samples]="estimate().minutesSamples">{{ (estimate().minutesSamples ? 'mining.edit.followsOwn' : 'mining.edit.followsEstimate') | translate: { n: estimate().minutesSamples } }}</span>
              }
            </div>
          </div>
          @if (startedAt(); as at) {
            <p class="hint" data-out="started">{{ 'mining.edit.startedAt' | translate: { at: (at | scDate: 'datetime') } }}
              <button type="button" class="to-est" scAction tier="secondary" data-reset="started" (click)="startedAt.set(null)">{{ 'mining.edit.startNow' | translate }}</button></p>
          } @else {
            <p class="hint">{{ 'mining.edit.timerHint' | translate }}</p>
          }
          <!-- The "no reliable source" note belongs to the rough guide: it goes once both fields follow own orders. -->
          @if (!estimate().feeSamples) { <sc-mining-ref-note group="methodFees" /> }
          @else if (!estimate().minutesSamples) { <sc-mining-ref-note group="methodTimes" /> }
          }
        </section>
      }

      <!-- 5 · Kosten & Aufteilung -->
      <section class="sc-card sec" aria-labelledby="mo-split">
        <h2 id="mo-split" class="sec-h"><span class="n">{{ canRefine() ? 5 : 4 }}</span>{{ 'mining.edit.sec.split' | translate }}</h2>
        <h3 class="sub-h">{{ 'mining.edit.expenses' | translate }}</h3>
        @if (expenses().length) {
          <ul class="lines">
            @for (e of expenses(); track $index; let i = $index) {
              <li class="line-row exp">
                <span class="grow">{{ e.label }}</span>
                <span class="worth">{{ e.amount | mpNum }} aUEC</span>
                <span class="claim">{{ 'mining.edit.paidBy' | translate: { name: memberName(e.claimantId) ?? ('mining.crew.you' | translate) } }}</span>
                <button type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'mining.edit.removeExpense' | translate"
                  [scTooltip]="'mining.edit.removeExpense' | translate" scTooltipTier="label" (click)="removeExpense(i)">
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none" /></svg>
                </button>
              </li>
            }
          </ul>
        }
        <div class="add-row exp-add">
          <input class="sc-input grow" type="text" [attr.maxlength]="labelMax" [value]="expLabel()" (input)="expLabel.set($any($event.target).value)"
            [placeholder]="'mining.edit.expenseLabel' | translate" [attr.aria-label]="'mining.edit.expenseLabel' | translate" />
          <span class="qty">
            <input class="sc-input" type="number" inputmode="numeric" min="0" [value]="expAmount() || ''" (input)="expAmount.set(toNum($any($event.target).value))"
              [attr.aria-label]="'mining.edit.expenseAmount' | translate" placeholder="0" />
            <span class="unit">aUEC</span>
          </span>
          <sc-select class="claimant" [options]="claimantOptions()" [value]="expClaimant() ?? ownerId()" [allowEmpty]="false" [ariaLabel]="'mining.edit.claimant' | translate" (valueChange)="expClaimant.set($event)" />
          <button type="button" scAction tier="secondary" [disabled]="!expLabel().trim() || !expAmount()" (click)="addExpense()">{{ 'mining.edit.addExpense' | translate }}</button>
        </div>

        <h3 class="sub-h">{{ 'mining.edit.splitMode' | translate }}</h3>
        <sc-segmented variant="chips" data-field="split" [options]="splitModes" [value]="shareMode()" [ariaLabel]="'mining.edit.splitMode' | translate" (valueChange)="shareMode.set($any($event))" />
        <p class="hint">{{ 'mining.split.hint.' + shareMode() | translate }}</p>

        <h3 class="sub-h">{{ 'mining.shortfall.title' | translate }}</h3>
        <sc-segmented variant="chips" data-field="shortfall" [options]="shortfallRules" [value]="shortfallRule()" [ariaLabel]="'mining.shortfall.title' | translate"
          (valueChange)="shortfallRule.set($any($event))" />
        <p class="hint" data-shortfall-explain>{{ 'mining.shortfall.explain.' + shortfallRule() | translate }}</p>

        @if (pricesLoading()) {
          <p class="hint" role="status" data-price-note>{{ 'mining.edit.pricesLoading' | translate }}</p>
        }
        <sc-mining-payout-table [order]="draft()" />
      </section>

      @if (orders.saveError(); as err) {
        <p class="err" role="alert">{{ err | translate }}</p>
      }

      <div class="actions sc-dock-phone" scLane="transient">
        <a scAction tier="secondary" [routerLink]="cancelLink()">{{ 'mining.edit.cancel' | translate }}</a>
        <!-- Phone: the short label, so both actions fit the transient row beside the launcher. -->
        <button type="submit" scAction tier="primary" [disabled]="!canSave()" [busy]="saving()">
          <span class="l-full">{{ (id() ? 'mining.edit.saveEdit' : 'mining.edit.save') | translate }}</span>
          <span class="l-short">{{ (id() ? 'mining.edit.saveEditShort' : 'mining.edit.saveShort') | translate }}</span>
        </button>
      </div>
    </form>
    }
  `,
  styles: [
    MINING_HOST_STYLES,
    MINING_SECTION_STYLES,
    `
    sc-page-header { display: block; margin-bottom: var(--sc-space-5, 24px); }
    .form { display: grid; gap: 16px; min-width: 0; }
    .n { display: inline-grid; place-items: center; width: 24px; height: 24px; flex: none; border-radius: 999px; border: 1px solid var(--sc-accent); color: var(--sc-accent); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .field { display: flex; flex-direction: column; gap: 4px; min-width: 0; align-items: flex-start; }
    .field > sc-select, .field > input { align-self: stretch; }
    .f-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .grid2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .crew, .lines { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .crew-row, .line-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--sc-border); min-width: 0; }
    .who { display: flex; align-items: center; gap: 8px; flex: 1 1 180px; min-width: 0; }
    .avatar { display: inline-grid; place-items: center; width: 32px; height: 32px; flex: none; border-radius: 999px; background: var(--sc-bg-3); color: var(--sc-accent); font-weight: 600; }
    .who-name { color: var(--sc-fg-0); overflow-wrap: anywhere; min-width: 0; }
    .tag { padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .role { width: 180px; max-width: 100%; }
    .sec > button[scAction] { align-self: flex-start; }
    .add-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; min-width: 0; }
    .grow { flex: 1 1 200px; min-width: 0; }
    .claimant { flex: 0 1 180px; min-width: 0; }
    .qty { display: inline-flex; align-items: center; gap: 8px; min-width: 0; }
    .qty .sc-input { width: 128px; max-width: 100%; text-align: right; font-variant-numeric: tabular-nums; }
    .unit { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); min-width: 3ch; }
    .yield { display: flex; flex-direction: column; align-items: flex-end; min-width: 140px; color: var(--sc-fg-1); font-variant-numeric: tabular-nums; }
    .worth { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums; }
    .line-note { flex-basis: 100%; }
    /* The label names its source ("aus deinen letzten n Auftraegen ..."): it wraps inside the field instead of running off a phone. */
    .to-est { max-width: 100%; white-space: normal; text-align: start; }
    .line-note.warn { padding-left: 8px; border-left: 2px solid var(--sc-warning); color: var(--sc-fg-1); }
    .claim { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .method-facts { display: flex; gap: 16px; flex-wrap: wrap; margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .method-facts b { color: var(--sc-fg-0); font-weight: 600; }
    .method-facts .ref-link { margin-left: auto; }
    .actions { display: flex; justify-content: flex-end; gap: 8px; padding: 8px 0; background: var(--sc-bg-0); }
    .l-short { display: none; }
    @media (max-width: 720px) {
      .grid2 { grid-template-columns: minmax(0, 1fr); }
      .role { width: auto; flex: 1 1 140px; }
      .yield { min-width: 0; align-items: flex-start; }
      .method-facts .ref-link { margin-left: 0; }
      .claimant { flex: 1 1 140px; }
      /* The bar never runs out of the viewport: its actions share the row, shrink and wrap (a label may break). */
      .actions { padding: 8px; border: 1px solid var(--sc-border); border-radius: 8px; flex-wrap: wrap; min-width: 0; }
      .actions > [scAction] { flex: 1 1 auto; min-width: 0; max-width: 100%; justify-content: center; text-align: center; white-space: normal; }
      .l-full { display: none; }
      .l-short { display: inline; }
    }
  `,
  ],
})
export class MiningOrderEditComponent {
  protected readonly orders = inject(WorkOrdersService);
  private readonly prices = inject(WorkOrderPricesService);
  private readonly router = inject(Router);
  private readonly friends = inject(FriendsService);
  private readonly einsaetze = inject(HqEinsatzService);
  private readonly origin = inject(NavOriginService);

  /** Route param of `/hq/mining/:id/edit` (component input binding); empty on `/hq/mining/new`. */
  readonly id = input<string>('');

  protected readonly listLink = hqMining;
  protected readonly refineryLink = codexRefinery;
  protected readonly nameMax = WORK_ORDER_NAME_MAX;
  protected readonly memberMax = WORK_ORDER_MEMBER_NAME_MAX;
  protected readonly labelMax = WORK_ORDER_LABEL_MAX;
  protected readonly crumbs = computed<readonly PageCrumb[]>(() => {
    // The form's parent: the order it edits, else where the reader came from (the list by default).
    const name = this.id() ? this.editing()?.name : null;
    if (name) return [MINING_HQ_CRUMB, MINING_PLAN_CRUMB, MINING_LIST_CRUMB, { label: name, link: hqMiningOrder(this.id()) }];
    return [MINING_HQ_CRUMB, MINING_PLAN_CRUMB, originCrumb(this.origin, MINING_LIST_CRUMB) ?? MINING_LIST_CRUMB];
  });
  protected readonly cancelLink = computed(() => (this.id() ? hqMiningOrder(this.id()) : [hqMining]));
  protected readonly kinds: readonly ScSegmentOption[] = KINDS.map((k) => ({ value: k, labelKey: `mining.kind.${k}` }));
  protected readonly splitModes: readonly ScSegmentOption[] = (['equal', 'role', 'custom'] as const).map((k) => ({ value: k, labelKey: `mining.split.${k}` }));
  protected readonly shortfallRules: readonly ScSegmentOption[] = (['reimburse', 'split'] as const).map((k) => ({ value: k, labelKey: `mining.shortfall.${k}` }));
  protected readonly roleOptions: readonly ScSelectOption[] = CREW_ROLES.map((r) => ({ value: r, labelKey: `mining.role.${r}` }));
  protected readonly refineryOptions: readonly ScSelectOption[] = REFINERIES.map((r) => ({ value: r.id, labelKey: '', label: r.name }));
  protected readonly methodOptions: readonly ScSelectOption[] = REFINING_METHODS.map((m) => ({ value: m.id, labelKey: '', label: m.name }));

  private readonly start = this.orders.draft('ship');
  protected readonly kind = signal<WorkOrderKind>(this.start.kind);
  protected readonly name = signal('');
  protected readonly einsatzId = signal<string | null>(null);
  /** Edit mode: the Einsatz the saved order is linked to. */
  private readonly linkedEinsatz = signal<string | null>(null);
  /** Edit mode: `updatedAt` of the version the form was filled from (the base of the save). */
  private filledFrom: string | null = null;
  protected readonly crew = signal<readonly WorkOrderCrewMember[]>(this.start.crew);
  protected readonly lines = signal<readonly WorkOrderLine[]>([{ materialId: materialsOf('ship')[0]?.id ?? '', qty: 0 }]);
  protected readonly refineryId = signal<string | null>(REFINERIES[0]?.id ?? null);
  protected readonly methodId = signal<string | null>(REFINING_METHODS[0]?.id ?? null);
  /** New order out of a filled address: when the job was handed in. Null = it starts on save. */
  protected readonly startedAt = signal<string | null>(null);
  /** Salvage only: the order has a refinery step (the switch of section 4). A ship order always has one. */
  protected readonly salvageRefines = signal(false);
  protected readonly refineSteps: readonly ScSegmentOption[] = (['off', 'on'] as const).map((k) => ({ value: k, labelKey: `mining.edit.refineStep.${k}` }));
  /** The value held in the two refinery fields; null = the field follows the estimate. */
  protected readonly feeTyped = signal<number | null>(null);
  protected readonly minutesTyped = signal<number | null>(null);
  /**
   * The held value was typed by the user (now, or in the saved order). False for a value an edit merely keeps:
   * a saved fee that followed an estimate which has moved since stays in the field, but is never a sample.
   */
  private readonly feeByUser = signal(false);
  private readonly minutesByUser = signal(false);
  protected readonly expenses = signal<readonly WorkOrderExpense[]>([]);
  protected readonly shareMode = signal<ShareMode>(this.start.shareMode);
  protected readonly shortfallRule = signal<ShortfallRule>(this.start.shortfallRule);

  protected readonly pickedFriend = signal<string | null>(null);
  protected readonly guestName = signal('');
  protected readonly expLabel = signal('');
  protected readonly expAmount = signal(0);
  protected readonly expClaimant = signal<string | null>(null);
  protected readonly saving = signal(false);
  /** Edit mode: the saved order was copied into the form. */
  protected readonly loaded = signal(false);
  protected readonly editing = computed(() => (this.id() ? this.orders.byId(this.id()) : undefined));

  protected readonly canRefine = computed(() => canRefine(this.kind()));
  protected readonly refines = computed(() => this.kind() === 'ship' || (this.kind() === 'salvage' && this.salvageRefines()));
  protected readonly unit = computed(() => unitOf(this.kind()));
  protected readonly method = computed(() => methodById(this.methodId()));
  protected readonly ownerId = computed(() => this.crew().find((m) => m.isOwner)?.id ?? null);
  protected readonly materialOptions = computed<readonly ScSelectOption[]>(() =>
    materialsOf(this.kind()).map((m) => ({ value: m.id, labelKey: '', label: m.name })),
  );
  /** The Einsaetze of this account are still being read: the field shows that and cannot be changed yet. */
  protected readonly einsatzLoading = computed(() => !this.einsaetze.ready() && !this.einsaetze.syncError());
  protected readonly einsatzOptions = computed<readonly ScSelectOption[]>(() => {
    const options: ScSelectOption[] = this.einsaetze.items().map((e) => ({ value: e.id, labelKey: '', label: e.title || '—' }));
    const linked = this.linkedEinsatz();
    // The order's Einsatz is not in the list (not loaded on this device, or gone): it keeps an entry of its own.
    if (linked && !this.einsatzLoading() && !options.some((o) => o.value === linked)) options.push({ value: linked, labelKey: 'mining.edit.einsatzLinked' });
    return options;
  });
  protected readonly pricesLoading = computed(() => this.prices.state() === 'loading');
  protected readonly friendOptions = computed<readonly ScSelectOption[]>(() => {
    const taken = new Set(this.crew().map((m) => m.userId).filter(Boolean));
    return this.friends.graph().friends
      .filter((f) => !taken.has(f.user_id))
      .map((f) => ({ value: f.user_id, labelKey: '', label: f.display_name || (f.username ? `@${f.username}` : '—') }));
  });
  protected readonly claimantOptions = computed<readonly ScSelectOption[]>(() =>
    this.crew().map((m) => (m.isOwner ? { value: m.id, labelKey: 'mining.crew.you' } : { value: m.id, labelKey: '', label: m.name })),
  );

  /** The owner's other orders: what the estimate learns from (never the order in the form, never a friend's). */
  private readonly history = computed(() => this.orders.orders().filter((o) => o.id !== this.id()));
  /** The estimate that prefills fee and run time (follows haul and method, and the owner's own typed values). */
  protected readonly estimate = computed(() =>
    estimateRefinery({ kind: this.kind(), lines: this.lines(), methodId: this.refines() ? this.methodId() : null }, this.history()),
  );
  protected readonly fee = computed(() => (this.refines() ? (this.feeTyped() ?? this.estimate().fee) : 0));
  protected readonly minutes = computed(() => (this.refines() ? (this.minutesTyped() ?? this.estimate().minutes) : 0));

  protected readonly draft = computed<WorkOrderDraft>(() => {
    const refines = this.refines();
    const base = this.editing();
    const kind = this.kind();
    const lines = this.lines().filter((l) => l.qty > 0);
    const shape = { kind, refineryId: refines ? this.refineryId() : null, methodId: refines ? this.methodId() : null, lines };
    const flow = statusFlow(shape);
    const status = base && flow.includes(base.status) ? base.status : flow[0];
    return {
      ...shape,
      name: this.name().trim() || this.defaultName(),
      status,
      einsatzId: this.einsatzId(),
      crew: this.crew(),
      expenses: this.expenses(),
      refineStartedAt: refines ? (base ? (usesRefinery(base) ? base.refineStartedAt : null) : this.startedAt()) : null,
      refineMinutes: this.minutes(),
      refineFee: this.fee(),
      // Typed = the user's own value AND not what the estimate says anyway (that would teach the estimate itself).
      refineFeeTyped: refines && this.feeByUser() && this.feeTyped() !== null && this.feeTyped() !== this.estimate().fee,
      refineMinutesTyped: refines && this.minutesByUser() && this.minutesTyped() !== null && this.minutesTyped() !== this.estimate().minutes,
      shareMode: this.shareMode(),
      shortfallRule: this.shortfallRule(),
      saleEstimate: estimateSale(shape, (id) => this.prices.priceOf(id).price),
      soldFor: base ? base.soldFor : null,
    };
  });
  /** Salvage with the refinery step on, but no line that a refinery takes: the order would wait in a refinery with nothing in it. */
  protected readonly nothingRefines = computed(() => {
    const d = this.draft();
    return d.kind === 'salvage' && this.salvageRefines() && d.lines.length > 0 && !d.lines.some((l) => lineRefines(d, l));
  });
  protected readonly canSave = computed(() => this.draft().lines.length > 0 && !this.nothingRefines() && !this.saving());

  constructor() {
    wireMiningPage();
    if (!this.friends.graph().friends.length) void this.friends.load();
    void this.prices.load();
    this.orders.saveError.set(null);
    this.fillFromAddress();
    // Edit mode: copy the saved order into the form once it is there (the list may still be loading).
    effect(() => {
      const o = this.editing();
      if (!o || untracked(this.loaded)) return;
      untracked(() => this.fill(o));
    });
  }

  /** Reads the filled address of a new order once, then drops the values from it. */
  private fillFromAddress(): void {
    const route = inject(ActivatedRoute, { optional: true });
    const params = route?.snapshot?.queryParamMap;
    const fill = params && !route.snapshot.paramMap.has('id') ? readPrefill(params) : null;
    if (!fill) return;
    this.prefill(fill);
    void this.router.navigate([], { relativeTo: route, queryParams: Object.fromEntries(PREFILL_PARAMS.map((p) => [p, null])), queryParamsHandling: 'merge', replaceUrl: true });
    // The operation has to be one of this account: known only once they are read.
    const einsatz = fill.einsatzId;
    if (!einsatz) return;
    const wait = effect(() => {
      if (!this.einsaetze.ready()) return;
      if (this.einsaetze.items().some((e) => e.id === einsatz)) this.einsatzId.set(einsatz);
      wait.destroy();
    });
  }

  private prefill(f: WorkOrderPrefill): void {
    this.setKind(f.kind);
    this.salvageRefines.set(f.kind === 'salvage' && f.methodId !== null);
    if (f.refineryId) this.refineryId.set(f.refineryId);
    if (f.methodId) this.methodId.set(f.methodId);
    if (f.lines.length) this.lines.set(f.lines);
    this.startedAt.set(f.startedAt);
    if (f.minutes !== null) {
      this.minutesTyped.set(f.minutes);
      this.minutesByUser.set(true);
    }
    if (f.fee !== null) {
      this.feeTyped.set(f.fee);
      this.feeByUser.set(true);
    }
  }

  private fill(o: WorkOrder): void {
    this.kind.set(o.kind);
    this.name.set(o.name);
    this.filledFrom = o.updatedAt;
    // The link as stored, whatever the Einsatz list holds right now: a save must not unlink by accident.
    this.einsatzId.set(o.einsatzId);
    this.linkedEinsatz.set(o.einsatzId);
    this.crew.set(o.crew);
    this.lines.set(o.lines.length ? o.lines : [{ materialId: materialsOf(o.kind)[0]?.id ?? '', qty: 0 }]);
    this.salvageRefines.set(o.kind === 'salvage' && usesRefinery(o));
    if (usesRefinery(o)) {
      this.refineryId.set(o.refineryId);
      this.methodId.set(o.methodId);
      // A stored value equal to today's estimate keeps following it; anything else stays in the field, typed or
      // not (the fee of a job that is already running must not move because the estimate learned since).
      const est = estimateRefinery(o, this.orders.orders().filter((x) => x.id !== o.id));
      this.feeTyped.set(o.refineFee === est.fee ? null : o.refineFee);
      this.minutesTyped.set(o.refineMinutes === est.minutes ? null : o.refineMinutes);
      this.feeByUser.set(o.refineFeeTyped);
      this.minutesByUser.set(o.refineMinutesTyped);
    } else {
      this.feeTyped.set(null);
      this.minutesTyped.set(null);
      this.feeByUser.set(false);
      this.minutesByUser.set(false);
    }
    this.expClaimant.set(null);
    this.expenses.set(o.expenses);
    this.shareMode.set(o.shareMode);
    this.shortfallRule.set(o.shortfallRule);
    this.loaded.set(true);
  }

  protected setKind(k: WorkOrderKind): void {
    if (k === this.kind()) return;
    this.kind.set(k);
    this.salvageRefines.set(false);
    // Salvage: the one station with a bonus for raw structural salvage is the start value of the optional step.
    if (k === 'salvage') this.refineryId.set(bestRefineryFor('cm-rubble')?.refinery.id ?? this.refineryId());
    this.lines.set([{ materialId: materialsOf(k)[0]?.id ?? '', qty: 0 }]);
    const defaultRole: CrewRole = k === 'salvage' ? 'salvager' : k === 'ship' ? 'pilot' : 'miner';
    this.crew.update((c) => c.map((m) => (m.isOwner ? { ...m, role: defaultRole } : m)));
  }

  protected setSalvageRefines(on: boolean): void {
    this.salvageRefines.set(on);
    // An order saved without the step has no station of its own yet: start at the one with a bonus for raw salvage.
    const best = bestRefineryFor('cm-rubble')?.refinery.id;
    if (on && best && !this.editing()?.refineryId) this.refineryId.set(best);
  }
  protected typeFee(v: string): void {
    this.feeTyped.set(this.toNum(v));
    this.feeByUser.set(true);
  }
  protected typeMinutes(v: string): void {
    this.minutesTyped.set(this.toNum(v));
    this.minutesByUser.set(true);
  }

  protected initial(m: WorkOrderCrewMember): string {
    return (m.isOwner ? '★' : m.name.trim().charAt(0) || '?').toUpperCase();
  }

  protected patchMember(id: string, patch: Partial<WorkOrderCrewMember>): void {
    this.crew.update((c) => c.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }
  protected removeMember(id: string): void {
    this.crew.update((c) => c.filter((m) => m.id !== id));
    // An expense of a member who left goes back to the owner (the payout math does the same).
    this.expenses.update((e) => e.map((x) => (x.claimantId === id ? { ...x, claimantId: null } : x)));
    if (this.expClaimant() === id) this.expClaimant.set(null);
  }
  protected addFriend(): void {
    const f = this.friends.graph().friends.find((x) => x.user_id === this.pickedFriend());
    if (!f) return;
    const name = (f.display_name || (f.username ? `@${f.username}` : '—')).slice(0, WORK_ORDER_MEMBER_NAME_MAX);
    this.crew.update((c) => [...c, this.member(name, f.user_id)]);
    this.pickedFriend.set(null);
  }
  protected addGuest(): void {
    const n = this.guestName().trim();
    if (!n) return;
    this.crew.update((c) => [...c, this.member(n, null)]);
    this.guestName.set('');
  }
  private member(name: string, userId: string | null): WorkOrderCrewMember {
    return { id: newClientId(), name, userId, isOwner: false, role: this.defaultRole(), shares: 1, paid: false, payout: 0 };
  }

  protected patchLine(i: number, patch: Partial<WorkOrderLine>): void {
    this.lines.update((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }
  protected addLine(): void {
    const used = new Set(this.lines().map((l) => l.materialId));
    const next = materialsOf(this.kind()).find((m) => !used.has(m.id));
    this.lines.update((ls) => [...ls, { materialId: next?.id ?? ls[0].materialId, qty: 0 }]);
  }
  protected removeLine(i: number): void {
    this.lines.update((ls) => ls.filter((_, j) => j !== i));
  }
  protected refinedOf(l: WorkOrderLine): number {
    return refinedScu(this.draft(), l);
  }
  protected refinesLine(l: WorkOrderLine): boolean {
    return lineRefines(this.draft(), l);
  }
  /** Raw structural salvage in an order without a refinery step: nobody buys it raw, it counts 0. */
  protected needsRefinery(l: WorkOrderLine): boolean {
    return !!materialById(l.materialId)?.refinesInto && !this.refines();
  }
  protected worthOf(l: WorkOrderLine): number {
    return Math.round(lineValue(this.draft(), l, (id) => this.prices.priceOf(id).price));
  }
  protected priceOf(l: WorkOrderLine): MaterialPrice {
    return this.prices.priceOf(salePriceId(l.materialId));
  }
  protected noteOf(l: WorkOrderLine): string | null {
    return materialById(l.materialId)?.noteKey ?? null;
  }

  protected addExpense(): void {
    if (!this.expLabel().trim() || !this.expAmount()) return;
    const claimant = this.expClaimant();
    this.expenses.update((e) => [...e, { label: this.expLabel().trim(), amount: Math.round(this.expAmount()), claimantId: claimant && claimant !== this.ownerId() ? claimant : null }]);
    this.expLabel.set('');
    this.expAmount.set(0);
  }
  protected removeExpense(i: number): void {
    this.expenses.update((e) => e.filter((_, j) => j !== i));
  }
  protected memberName(id: string | null): string | null {
    const m = id ? this.crew().find((x) => x.id === id) : undefined;
    return m && !m.isOwner ? m.name : null;
  }

  protected toNum(v: string): number {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  protected async save(): Promise<void> {
    if (!this.canSave()) return;
    this.saving.set(true);
    try {
      const d = this.draft();
      const id = this.id();
      if (id) {
        // The refinery step is new on this order (another kind before, or a salvage order that sold raw): the job starts now.
        const base = this.editing();
        const stepAdded = usesRefinery(d) && !(base && base.kind === d.kind && usesRefinery(base));
        const startedAt = d.refineStartedAt ?? (stepAdded ? new Date().toISOString() : null);
        if (await this.orders.update(id, { ...d, refineStartedAt: startedAt }, this.filledFrom ?? undefined)) void this.router.navigate(hqMiningOrder(id));
        else this.afterRefusedEdit(id);
        return;
      }
      // The refinery timer starts on save: the job was just handed in at the terminal.
      const saved = await this.orders.create({ ...d, refineStartedAt: usesRefinery(d) ? (d.refineStartedAt ?? new Date().toISOString()) : null });
      if (saved) void this.router.navigate(hqMiningOrder(saved.id));
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * A save of an edit came back false. When the stored order is another version than the one in the form
   * (changed elsewhere), the form shows that version from now on and says so; the unsaved edit is gone. An
   * order that no longer exists sends the reader to the list. Any other refusal (a missing field, the network)
   * leaves the form as it is, under the service's message.
   */
  private afterRefusedEdit(id: string): void {
    const stored = this.orders.byId(id);
    if (!stored) {
      if (this.orders.state() !== 'ready') return;
      this.orders.saveError.set(WORK_ORDER_ERRORS.gone);
      void this.router.navigateByUrl(hqMining);
      return;
    }
    if (stored.updatedAt === this.filledFrom) return;
    this.fill(stored);
    this.orders.saveError.set(WORK_ORDER_ERRORS.stale);
  }

  private defaultRole(): CrewRole {
    return this.kind() === 'salvage' ? 'salvager' : this.kind() === 'ship' ? 'turret' : 'miner';
  }
  private defaultName(): string {
    const top = [...this.lines()].sort((a, b) => b.qty - a.qty)[0];
    return materialById(top?.materialId ?? '')?.name ?? '';
  }
}
