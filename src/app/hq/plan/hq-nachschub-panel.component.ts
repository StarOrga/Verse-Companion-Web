import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { HQ_CHART } from '../chart/hq-chart-page';
import { HqChartPlanMapComponent } from '../chart/hq-chart-plan-map.component';
import { toErrorKey } from '../../core/describe-error';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { ScQtyStepperComponent } from '../../shared/qty-stepper/qty-stepper.component';
import { ScSegmentedComponent, type ScSegmentOption } from '../../shared/segmented-control.component';
import { type Einsatz, HqEinsatzService } from '../data/hq-einsatz.service';
import { ScSelectComponent, type ScSelectOption } from '../../shared/sc-select.component';
import { NachschubNamingService } from '../nachschub/nachschub-naming';
import { pickablePlaces } from './map/hq-places';
import { NachschubFocusService } from '../nachschub/nachschub-focus.service';
import { EINSATZ_NAME_MAX, NACHSCHUB_NAME_MAX, type Nachschub, clampName } from '../nachschub/nachschub.model';
import { type NachschubResult, NachschubService } from '../nachschub/nachschub.service';
import { AnalyticsService } from '../../core/analytics.service';
import { NACHSCHUB_ICON_PATHS, STEP_ICON_PATHS, TRANSPORT_WHEELS } from '../nachschub/step-icons';
import { EventHqService } from '../events/event-hq.service';
import { isEventNachschub } from '../events/event-nachschub';
import { HqEventSectionComponent } from '../events/hq-event-section.component';
import { HqNachschubGatherComponent } from './hq-nachschub-gather.component';
import { HqRouteGraphicComponent, type RouteSharedStop } from './route/route-graphic.component';
import { HqEinsatzOrdersComponent } from './hq-einsatz-orders.component';
import { EinsatzSessionsComponent } from '../industry/session/einsatz-sessions.component';
import { routeFilterKey } from './route/route-filter.store';
import type { RouteGraphStep } from './route/route-layout';
import type { StepKind } from '../../shared/step/sc-step.component';

/** The kinds a manual Einsatz can be (one step each). */
type AddKind = Extract<StepKind, 'buy' | 'mission' | 'mine' | 'pickup'>;

/** What a card says about its goods: the steps that bring something in, summed per label. */
export interface EinsatzGood {
  readonly label: string;
  readonly qty: number;
  readonly done: boolean;
}

const GOOD_KINDS: readonly StepKind[] = ['buy', 'mine', 'mission', 'pickup', 'refine'];

/** Goods of an Einsatz as chips (the secondary line of a card): "16x Aluminium", done when all its steps are. */
export function goodsOf(e: Pick<Einsatz, 'steps'>): EinsatzGood[] {
  const out = new Map<string, { label: string; qty: number; done: boolean }>();
  for (const s of e.steps) {
    if (!GOOD_KINDS.includes(s.kind) || s.kind === 'refine') continue;
    const key = (s.className ?? s.label).toLowerCase();
    const cur = out.get(key);
    const q = s.qty ?? 1;
    if (cur) {
      cur.qty += q;
      cur.done = cur.done && s.state === 'done';
    } else {
      out.set(key, { label: s.label, qty: q, done: s.state === 'done' });
    }
  }
  return [...out.values()];
}

/** The summary line under a card title: "4 Schritte · Stanton · ArcCorp". */
export function systemsOf(e: Pick<Einsatz, 'steps'>): string[] {
  return [...new Set(e.steps.map((s) => s.system).filter((x): x is string => !!x))];
}

/**
 * The selected Nachschub in full (round 4, s3): header with in-place rename and the actions (Bearbeiten, Löschen - no
 * "Leeren": an emptied Nachschub is a deleted one; no "In Jetzt ausführen": Jetzt runs the Nachschub picked here on its
 * own), the Einsätze first as cards with what they bring as chips behind them and a guided "Einsatz hinzufügen" inline
 * at their end, and the route of the chosen Einsatz as a zoomable graphic with its hidden legend (the filter is
 * remembered per Nachschub and Einsatz).
 */
@Component({
  selector: 'sc-hq-nachschub-panel',
  standalone: true,
  imports: [NgTemplateOutlet, TranslatePipe, FormsModule, ScActionDirective, ScSelectComponent, ScTooltipDirective, ScQtyStepperComponent, ScSegmentedComponent, HqRouteGraphicComponent, HqEventSectionComponent, HqNachschubGatherComponent, HqEinsatzOrdersComponent, EinsatzSessionsComponent, HqChartPlanMapComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="panel" [attr.aria-label]="nachschub().name">
      <header class="head">
        <span class="ic"><svg viewBox="0 0 24 24" aria-hidden="true">@for (p of tray; track p) { <path [attr.d]="p" /> }</svg></span>
        @if (renaming()) {
          <input #nameInput class="rename" type="text" [maxlength]="nameMax" [ngModel]="draft()" (ngModelChange)="draft.set($event)"
                 [attr.aria-label]="'hq.panel.renameAria' | translate" (keydown.enter)="commitRename(true)" (keydown.escape)="cancelRename()" (blur)="commitRename(false)" />
        } @else {
          <h3 class="name">{{ nachschub().name }}
            <button #penBtn type="button" scAction tier="tertiary" class="pen" [attr.aria-label]="'hq.panel.rename' | translate" [scTooltip]="'hq.panel.rename' | translate" scTooltipTier="label" (click)="startRename()">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
            </button>
          </h3>
        }
        <span class="prog" role="status">
          <span class="track"><i [style.width.%]="progressPct()"></i></span>
          <b>{{ progress().done }}/{{ progress().total }}</b> {{ 'hq.panel.positions' | translate }}
        </span>
        <span class="acts">
          <button type="button" scAction tier="secondary" (click)="edit.emit(1)">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg><span>{{ 'hq.panel.edit' | translate }}</span>
          </button>
          <button type="button" scAction tier="tertiary" tone="danger" [attr.aria-label]="'hq.slots.delete' | translate: { name: nachschub().name }"
                  [scTooltip]="'hq.slots.delete' | translate: { name: nachschub().name }" scTooltipTier="label" (click)="remove.emit()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 7V4.5h4V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5" /></svg>
          </button>
        </span>
      </header>

      <sc-hq-nachschub-gather [nachschub]="nachschub()" />

      @if (plainLines().length; as plain) {
        <div class="plain" role="group" [attr.aria-label]="'hq.panel.plain.ask' | translate">
          <span class="plain-ic"><svg viewBox="0 0 24 24" aria-hidden="true">@for (p of tray; track p) { <path [attr.d]="p" /> }</svg></span>
          <p class="plain-txt">
            <b>{{ (plain === 1 ? 'hq.panel.plain.one' : 'hq.panel.plain.other') | translate: { count: plain } }}</b>
            {{ 'hq.panel.plain.ask' | translate }}
          </p>
          <span class="plain-acts">
            <button type="button" scAction tier="secondary" [busy]="plainBusy() === 'adopt'" [disabled]="plainBusy() !== null" (click)="answerPlain('adopt')">{{ 'hq.panel.plain.adopt' | translate }}</button>
            <button type="button" scAction tier="secondary" [busy]="plainBusy() === 'keep'" [disabled]="plainBusy() !== null" (click)="answerPlain('keep')">{{ 'hq.panel.plain.keep' | translate }}</button>
          </span>
        </div>
      }

      @if (isEvent()) {
        <sc-hq-event-section [nachschub]="nachschub()" (abortAsk)="abortEvent()" />
      } @else if (einsaetze().length === 0) {
        <div class="none">
          <p class="n-title">{{ 'hq.panel.noEinsaetze' | translate }}</p>
          <p class="n-hint">{{ 'hq.panel.noEinsaetzeHint' | translate }}</p>
          <button type="button" scAction tier="secondary" (click)="edit.emit(2)">{{ 'hq.panel.proposeEinsaetze' | translate }}</button>
          <div class="add-wrap"><ng-container *ngTemplateOutlet="addTpl" /></div>
        </div>
      } @else {
        <div class="body">
          <div class="elist">
            <h4 class="h4">{{ 'hq.panel.einsaetze' | translate }} <small>{{ einsaetze().length }} · {{ 'hq.panel.stepsTotal' | translate: { n: stepsTotal() } }}</small></h4>
            <div class="cards" role="list">
              @for (e of einsaetze(); track e.id; let i = $index) {
                <article class="ecard" role="listitem" [class.on]="e.id === selectedId()" [class.fin]="e.status === 'done'">
                  <header>
                    <span class="eid">E{{ i + 1 }}</span>
                    @if (renamingE() === e.id) {
                      <input #eInput class="erename" type="text" [maxlength]="einsatzMax" [ngModel]="eDraft()" (ngModelChange)="eDraft.set($event)"
                             [attr.aria-label]="'hq.einsatz.rename.aria' | translate" [attr.aria-invalid]="eError() ? 'true' : null" [attr.aria-describedby]="eError() ? 'eerr-' + e.id : null"
                             (keydown.enter)="commitEinsatzRename(e.id, true)" (keydown.escape)="cancelEinsatzRename(e.id)" (blur)="commitEinsatzRename(e.id, false)" />
                    } @else {
                      <button type="button" class="pick" [attr.aria-pressed]="e.id === selectedId()" (click)="selectedId.set(e.id)">{{ e.title }}</button>
                      <button type="button" scAction tier="tertiary" class="epen" [attr.data-epen]="e.id" [attr.aria-label]="'hq.einsatz.rename.action' | translate: { name: e.title }"
                              [scTooltip]="'hq.einsatz.rename.action' | translate: { name: e.title }" scTooltipTier="label" (click)="startEinsatzRename(e)">
                        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M13.5 6.5l4 4" /></svg>
                      </button>
                    }
                    <span class="kinds">
                      @for (k of kindsOf(e); track k) {
                        <span class="kic"><svg viewBox="0 0 24 24" aria-hidden="true">@for (p of icons[k]; track p) { <path [attr.d]="p" /> }@if (k === 'transport') { @for (w of wheels; track w.cx) { <circle [attr.cx]="w.cx" [attr.cy]="w.cy" [attr.r]="w.r" /> } }</svg></span>
                      }
                    </span>
                  </header>
                  @if (renamingE() === e.id && eError(); as err) { <p class="eerr" role="alert" [id]="'eerr-' + e.id">{{ err | translate }}</p> }
                  <p class="meta">
                    {{ 'hq.panel.steps' | translate: { done: doneOf(e), n: e.steps.length } }}
                    @for (s of systems(e); track s) { · {{ s }} }
                  </p>
                  <p class="goods">
                    <span class="lbl">{{ 'hq.panel.gets' | translate }}</span>
                    @for (g of goods(e); track $index) {
                      <span class="good" [class.done]="g.done">
                        @if (g.done) { <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7" /></svg> }{{ g.qty }}× {{ g.label }}
                      </span>
                    }
                  </p>
                  <sc-hq-einsatz-orders [einsatzId]="e.id" />
                  @if (e.status !== 'done') { <sc-einsatz-sessions [einsatzId]="e.id" own /> }
                </article>
              }
              <ng-container *ngTemplateOutlet="addTpl" />
            </div>
          </div>
          <div class="mapcol">
            <h4 class="h4">{{ 'hq.panel.route' | translate }} @if (selected(); as sel) { <small>{{ sel.title }} · {{ 'hq.panel.places' | translate: { n: placeCount() } }}</small> }</h4>
            @if (chart()) {
              <span class="views" role="group" [attr.aria-label]="'hq.chart.mapView' | translate">
                @for (v of mapViews; track v) { <button type="button" [attr.aria-pressed]="mapView() === v" (click)="mapView.set(v)">{{ 'hq.chart.map.' + v | translate }}</button> }
              </span>
            }
            @if (chart() && mapView() === 'chart') {
              <sc-hq-chart-plan-map class="map" [steps]="selected()?.steps ?? []" />
              @if (sharedStops().length) {
                <p class="shared">
                  @for (s of sharedStops(); track s.location) { <button type="button" class="good" (click)="goShared(s)">{{ s.location }} · {{ s.name }}</button> }
                </p>
              }
            } @else {
            <sc-hq-route-graphic class="map" [steps]="graphSteps()" [current]="currentOrd()" [filterKey]="filterKey()" [openLabel]="'hq.route.open' | translate"
                                 [shared]="sharedStops()" (sharedPick)="goShared($event)" />
            }
          </div>
        </div>
      }
    </section>

    <!-- A manual Einsatz is a fixed thing to do somewhere: what (kind + thing), where, how many - never a bare name. -->
    <ng-template #addTpl>
      @if (addOpen()) {
        <form class="ecard addform" ngNoForm (submit)="$event.preventDefault(); saveAdd()" [attr.aria-label]="'hq.einsatz.add.title' | translate">
          <h5 class="af-title">{{ 'hq.einsatz.add.title' | translate }}</h5>
          <sc-segmented class="seg compact" variant="chips" [options]="addKindOptions" [value]="addKind()" [ariaLabel]="'hq.einsatz.add.kindAria' | translate"
                        (valueChange)="addKind.set($any($event))" />
          <label class="af-field">
            <span>{{ ('hq.einsatz.add.what.' + addKind()) | translate }}</span>
            <input #addWhatInput type="text" class="af-input" [maxlength]="einsatzMax" [ngModel]="addWhat()" (ngModelChange)="addWhat.set($event)" name="what"
                   [placeholder]="('hq.einsatz.add.whatPh.' + addKind()) | translate" />
          </label>
          <div class="af-row">
            <span class="af-field af-where">
              <span>{{ (needsPlace() ? 'hq.einsatz.add.where' : 'hq.einsatz.add.whereOptional') | translate }}</span>
              <sc-select [options]="placeOptions" [value]="addPlace()" placeholderKey="hq.einsatz.add.wherePh"
                         [ariaLabel]="'hq.einsatz.add.where' | translate" (valueChange)="addPlace.set($event)" />
            </span>
            <span class="af-field af-qty">
              <span>{{ 'hq.einsatz.add.qty' | translate }}</span>
              <sc-qty-stepper class="stepper" [value]="addQty()" [groupLabel]="'hq.einsatz.add.qty' | translate"
                              [lessLabel]="'hq.flow.less' | translate" [moreLabel]="'hq.flow.more' | translate" (valueChange)="addQty.set($event)" />
            </span>
          </div>
          @if (addError(); as k) { <p class="eerr" role="alert">{{ k | translate }}</p> }
          <div class="af-acts">
            <button type="button" scAction tier="secondary" (click)="closeAdd()">{{ 'common.dialog.cancel' | translate }}</button>
            <button type="submit" scAction tier="secondary" [busy]="adding()" [disabled]="adding() || !canAdd()">{{ 'hq.einsatz.add.confirm' | translate }}</button>
          </div>
        </form>
      } @else {
        <button #addBtn type="button" class="add-e" (click)="openAdd()">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg><span>{{ 'hq.einsatz.add.action' | translate }}</span>
        </button>
      }
    </ng-template>
  `,
  styles: [
    `
      :host { display: flex; flex-direction: column; min-height: 0; flex: 1; }
      .panel { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: var(--sc-space-3, 12px) var(--sc-space-4, 16px); border: 1px solid var(--sc-border); border-radius: 8px; background: color-mix(in srgb, var(--sc-bg-1) 92%, transparent); }
      .head { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-3, 12px); margin-bottom: var(--sc-space-2, 8px); flex: none; }
      .ic { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; background: color-mix(in srgb, var(--sc-accent) 14%, transparent); color: var(--sc-accent); flex: none; }
      .ic svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .name { display: flex; align-items: center; gap: 4px; margin: 0; font: 700 1.1rem var(--sc-font-display, inherit); letter-spacing: 0.02em; min-width: 0; overflow-wrap: anywhere; }
      .rename { min-height: 36px; width: min(28ch, 100%); padding: 0 10px; border: 1px solid var(--sc-accent); border-radius: 8px; background: var(--sc-bg-0); color: var(--sc-fg-0); font: 700 1.05rem var(--sc-font-display, inherit); }
      .rename:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .pen svg, .acts svg, .good svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .prog { display: inline-flex; align-items: center; gap: 8px; color: var(--sc-fg-2); font-size: 0.82rem; }
      .prog b { color: var(--sc-fg-0); font-family: var(--sc-font-display, inherit); }
      .track { width: 120px; height: 6px; border-radius: 4px; background: color-mix(in srgb, var(--sc-accent) 16%, transparent); overflow: hidden; }
      .track i { display: block; height: 100%; background: var(--sc-accent); border-radius: inherit; transition: width 0.3s; }
      .acts { display: flex; align-items: center; gap: var(--sc-space-2, 8px); margin-left: auto; flex-wrap: wrap; }
      .acts button[scAction] svg { margin-right: 4px; }
      .body { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(300px, 420px) minmax(0, 1fr); gap: var(--sc-space-4, 16px); }
      .elist, .mapcol { display: flex; flex-direction: column; min-height: 0; min-width: 0; }
      .h4 { margin: 0 0 6px; font-size: 0.78rem; letter-spacing: 0.08em; text-transform: uppercase; color: var(--sc-fg-2); flex: none; }
      .h4 small { text-transform: none; letter-spacing: 0; margin-left: 6px; color: var(--sc-fg-2); }
      .cards { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); padding-right: 4px; }
      .ecard { padding: 8px 12px; border: 1px solid color-mix(in srgb, var(--sc-accent) 22%, var(--sc-border)); border-radius: 8px; background: color-mix(in srgb, var(--sc-bg-0) 70%, transparent); flex: none; transition: border-color var(--sc-t-fast) var(--sc-e-out), background var(--sc-t-fast) var(--sc-e-out); }
      .ecard.on { border-color: color-mix(in srgb, var(--sc-accent) 70%, var(--sc-border)); background: color-mix(in srgb, var(--sc-accent) 9%, var(--sc-bg-0)); box-shadow: inset 3px 0 0 var(--sc-accent); }
      .ecard.fin .pick { text-decoration: line-through; color: var(--sc-fg-2); }
      .ecard header { display: flex; align-items: center; gap: 8px; }
      .eid { padding: 0 6px; border-radius: 4px; background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-accent); font: 700 0.72rem var(--sc-font-display, inherit); }
      .pick { flex: 1; min-width: 0; padding: 0; border: 0; background: transparent; color: var(--sc-fg-0); font: 600 0.9rem var(--sc-font-body, inherit); text-align: start; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .erename { flex: 1; min-width: 0; min-height: 36px; padding: 0 8px; border: 1px solid var(--sc-accent); border-radius: 8px; background: var(--sc-bg-0); color: var(--sc-fg-0); font: 600 0.9rem var(--sc-font-body, inherit); }
      .erename[aria-invalid='true'] { border-color: var(--sc-warning); }
      .erename:hover { border-color: var(--sc-accent-hover, var(--sc-accent)); }
      .erename:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .epen svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .eerr { margin: 2px 0 0; color: var(--sc-warning); font-size: max(0.78rem, var(--sc-fs-floor, 0.75rem)); }
      .pick:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); border-radius: 4px; }
      .kinds { display: inline-flex; gap: 3px; }
      .kic { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 4px; background: color-mix(in srgb, var(--sc-accent) 12%, transparent); color: var(--sc-accent); }
      .kic svg { width: 13px; height: 13px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .meta { margin: 2px 0 0; color: var(--sc-fg-2); font-size: 0.78rem; }
      .goods { margin: 4px 0 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
      .lbl { color: var(--sc-fg-2); font-size: 0.72rem; margin-right: 2px; }
      .good { display: inline-flex; align-items: center; gap: 3px; padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; font-size: 0.76rem; color: var(--sc-fg-1); }
      .good svg { width: 12px; height: 12px; stroke-width: 2.4; }
      .good.done { border-color: color-mix(in srgb, var(--sc-success) 55%, var(--sc-border)); color: var(--sc-success); }
      .map { flex: 1; min-height: 0; }
      .none { flex: 1; display: grid; align-content: center; justify-items: center; gap: var(--sc-space-2, 8px); text-align: center; }
      .add-wrap { width: min(100%, 420px); text-align: start; }
      .add-e { flex: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; padding: 0 12px; border: 1px dashed color-mix(in srgb, var(--sc-accent) 40%, var(--sc-border)); border-radius: 8px; background: transparent; color: var(--sc-fg-1); font: inherit; font-size: 0.85rem; cursor: pointer; width: 100%; }
      .add-e:hover { border-color: var(--sc-accent); color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-accent) 6%, transparent); }
      .add-e:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .add-e svg { width: 16px; height: 16px; fill: none; stroke: var(--sc-accent); stroke-width: 2; stroke-linecap: round; }
      .addform { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); border-style: dashed; }
      .af-title { margin: 0; font-size: 0.85rem; font-weight: 600; }
      .af-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
      .af-field > span:first-child { color: var(--sc-fg-2); font-size: max(0.78rem, var(--sc-fs-floor, 0.75rem)); }
      .af-input { min-height: 36px; padding: 0 10px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-0); color: var(--sc-fg-0); font: inherit; }
      .af-input:hover { border-color: var(--sc-accent); }
      .af-input:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .af-row { display: flex; flex-wrap: wrap; gap: var(--sc-space-2, 8px); align-items: flex-end; }
      .af-where { flex: 1 1 12rem; }
      .af-acts { display: flex; justify-content: flex-end; gap: var(--sc-space-2, 8px); flex-wrap: wrap; }
      .seg { align-self: flex-start; }
      @media (pointer: coarse) { .add-e { min-height: 48px; } }
      .plain { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px dashed var(--sc-border); border-radius: 8px; background: var(--sc-bg-0); margin-bottom: var(--sc-space-3, 12px); }
      .plain-ic svg { width: 20px; height: 20px; fill: none; stroke: var(--sc-accent); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; display: block; }
      .plain-txt { margin: 0; flex: 1 1 18rem; min-width: 0; color: var(--sc-fg-2); font-size: 0.85rem; overflow-wrap: anywhere; }
      .plain-txt b { color: var(--sc-fg-2); font-weight: 600; }
      .plain-acts { display: flex; flex-wrap: wrap; gap: var(--sc-space-2, 8px); }
      @media (pointer: coarse) { .plain-acts > button { min-height: 48px; } }
      .n-title { margin: 0; font-weight: 600; }
      .n-hint { margin: 0; color: var(--sc-fg-2); max-width: 52ch; }
      @media (max-width: 1023px) { .body { grid-template-columns: minmax(0, 1fr); grid-template-rows: auto minmax(220px, 1fr); } }
      @media (prefers-reduced-motion: reduce) { .track i, .ecard { transition: none; } }
      /* The star chart view: no box around everything, the chart shows between the list and the window's edge. */
      :host-context(.hq-chart) .panel { padding: 0; border: 0; background: none; }
      :host-context(.hq-chart) .mapcol { position: relative; }
      :host-context(.hq-chart) .ecard { background: color-mix(in srgb, color-mix(in srgb, var(--surface-canvas) 46%, black) 84%, transparent); border-color: var(--sc-border); padding: 12px 16px; }
      :host-context(.hq-chart) .ecard.on { border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); background: linear-gradient(90deg, color-mix(in srgb, var(--sc-accent) 14%, transparent), transparent 60%), color-mix(in srgb, color-mix(in srgb, var(--surface-canvas) 46%, black) 84%, transparent); }
      :host-context(.hq-chart) :is(.h4, .meta, .lbl, .good, .prog, .eid) { font-size: 0.8125rem; }
      @media (max-width: 1023px) {
        :host-context(.hq-chart) .body { grid-template-rows: auto auto; }
        :host-context(.hq-chart) .mapcol { order: -1; }
        :host-context(.hq-chart) .map { min-height: 380px; }
        :host-context(.hq-chart) .prog { order: 1; flex: 1 1 100%; }
        :host-context(.hq-chart) .prog .track { flex: 1; }
      }
      .views { position: absolute; z-index: 1; top: -8px; right: 0; display: flex; gap: 4px; }
      @media (max-width: 1023px) { .views { position: static; } }
      .views button { min-height: 32px; padding: 0 12px; border: 1px solid transparent; border-radius: 999px; background: none; color: var(--sc-fg-2); font: 500 0.875rem / 1 var(--sc-font-display); cursor: pointer; }
      .views button:hover { color: var(--sc-fg-0); }
      .views button[aria-pressed='true'] { border-color: color-mix(in srgb, var(--sc-accent) 45%, transparent); color: var(--sc-accent); }
      .views button:focus-visible, .shared button:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      .shared { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; }
      .shared button { min-height: 32px; background: var(--sc-bg-0); font-family: inherit; cursor: pointer; }
      @media (pointer: coarse) { .views button, .shared button { min-height: 44px; } }
    `,
  ],
})
export class HqNachschubPanelComponent {
  readonly nachschub = input.required<Nachschub>();
  /** Open the flow (step 1 = edit the content, 2 = propose Einsätze). */
  readonly edit = output<1 | 2>();
  /** In the star chart view the route runs over the chart; the drawn plan with its zoom and legend is one tap away. */
  protected readonly chart = inject(HQ_CHART, { optional: true }) ?? signal(false).asReadonly();
  protected readonly mapViews = ['chart', 'plan'] as const;
  protected readonly mapView = signal<'chart' | 'plan'>('chart');
  private readonly eventsSvc = inject(EventHqService);
  private readonly confirmSvc = inject(ScConfirmService);
  protected readonly isEvent = computed(() => isEventNachschub(this.nachschub()));

  /** Old plain item / ship lines of this Operation: the owner says once whether they are wishes (H4). */
  protected readonly plainLines = computed(() => this.svc.plainSearchLinesOf(this.nachschub().id));
  protected readonly plainBusy = signal<'adopt' | 'keep' | null>(null);

  protected async answerPlain(choice: 'adopt' | 'keep'): Promise<void> {
    if (this.plainBusy()) return;
    const id = this.nachschub().id;
    this.plainBusy.set(choice);
    try {
      const res = choice === 'adopt' ? await this.svc.adoptPlainLines(id) : await this.svc.keepPlainLines(id);
      if (res.ok) this.analytics.track('hq:plain_lines_select', { choice, count: Number(res.params?.['count'] ?? 0) });
      this.answered.emit(res);
    } finally {
      this.plainBusy.set(null);
    }
  }

  /** Abort an event Nachschub: the slot frees, progress stays, nothing goes back to the wishlist; resumable from the Archiv. */
  protected async abortEvent(): Promise<void> {
    const n = this.nachschub();
    const ok = await this.confirmSvc.confirm({ titleKey: 'hq.events.abortDialog.title', messageKey: 'hq.events.abortDialog.message', params: { name: n.name }, confirmKey: 'hq.events.abort', tone: 'danger' });
    if (ok) await this.eventsSvc.abort(n);
  }
  readonly remove = output<void>();
  /** The result of an H4 answer (the page shows it as its notice with the undo). */
  readonly answered = output<NachschubResult>();
  private readonly analytics = inject(AnalyticsService);

  protected readonly svc = inject(NachschubService);
  private readonly einsatzSvc = inject(HqEinsatzService);
  protected readonly focus = inject(NachschubFocusService);

  protected readonly tray = NACHSCHUB_ICON_PATHS;
  protected readonly icons = STEP_ICON_PATHS;
  protected readonly wheels = TRANSPORT_WHEELS;
  protected readonly nameMax = NACHSCHUB_NAME_MAX;

  protected readonly renaming = signal(false);
  protected readonly draft = signal('');
  protected readonly selectedId = signal<string | null>(null);

  protected readonly einsaetze = computed(() => this.einsatzSvc.ofPackage(this.nachschub().id));
  protected readonly stepsTotal = computed(() => this.einsaetze().reduce((n, e) => n + e.steps.length, 0));
  protected readonly progress = computed(() => this.svc.evaluation(this.nachschub().id)?.progress ?? { done: 0, total: 0 });
  protected readonly progressPct = computed(() => (this.progress().total ? (100 * this.progress().done) / this.progress().total : 0));

  /** The Einsatz whose route is drawn: the chosen one, else the first with an open step, else the first. */
  protected readonly selected = computed(() => {
    const list = this.einsaetze();
    return list.find((e) => e.id === this.selectedId()) ?? list.find((e) => e.steps.some((s) => s.state === 'todo')) ?? list[0] ?? null;
  });
  protected readonly graphSteps = computed<RouteGraphStep[]>(() =>
    (this.selected()?.steps ?? []).map((s) => ({ ord: s.ord, kind: s.kind, label: s.label, location: s.location, system: s.system, state: s.state })),
  );
  protected readonly currentOrd = computed(() => this.selected()?.steps.find((s) => s.state === 'todo')?.ord ?? null);
  protected readonly placeCount = computed(() => new Set(this.graphSteps().map((s) => `${s.system}|${s.location}`)).size);
  protected readonly filterKey = computed(() => routeFilterKey(this.nachschub().id, this.selected()?.id ?? null));

  /** Places on this route that also serve another active Nachschub (a quiet hint, clickable). */
  protected readonly sharedStops = computed<RouteSharedStop[]>(() => {
    const here = new Set(this.graphSteps().filter((s) => s.state === 'todo' && s.location).map((s) => (s.location as string).toLowerCase()));
    if (!here.size) return [];
    const out: RouteSharedStop[] = [];
    for (const n of this.svc.active()) {
      if (n.id === this.nachschub().id) continue;
      for (const e of this.einsatzSvc.ofPackage(n.id)) {
        for (const s of e.steps) {
          const loc = (s.location ?? '').toLowerCase();
          if (s.state === 'todo' && loc && here.has(loc) && !out.some((o) => o.location.toLowerCase() === loc)) {
            out.push({ location: s.location as string, nachschubId: n.id, name: n.name });
          }
        }
      }
    }
    return out;
  });

  constructor() {
    // A different Nachschub starts on its own first Einsatz.
    effect(() => {
      const id = this.nachschub().id;
      untracked(() => (id ? this.selectedId.set(null) : undefined));
    });
  }

  protected kindsOf(e: Einsatz): StepKind[] {
    return [...new Set(e.steps.map((s) => s.kind))];
  }
  protected doneOf(e: Einsatz): number {
    return e.steps.filter((s) => s.state === 'done').length;
  }
  protected goods = goodsOf;
  protected systems = systemsOf;

  protected goShared(s: RouteSharedStop): void {
    this.focus.select(s.nachschubId);
  }

  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly penBtn = viewChild<ElementRef<HTMLElement>>('penBtn');
  private readonly eInput = viewChild<ElementRef<HTMLInputElement>>('eInput');

  protected readonly einsatzMax = EINSATZ_NAME_MAX;
  /** The Einsatz whose title is being edited in its card, its draft and the error key shown under it. */
  protected readonly renamingE = signal<string | null>(null);
  protected readonly eDraft = signal('');
  protected readonly eError = signal<string | null>(null);
  protected readonly adding = signal(false);

  /** Run after the next render, when the template has created (or removed) the element. */
  private afterRender(fn: () => void): void {
    afterNextRender(fn, { injector: this.injector });
  }

  protected startRename(): void {
    this.draft.set(this.nachschub().name);
    this.renaming.set(true);
    this.afterRender(() => {
      const el = this.nameInput()?.nativeElement;
      el?.focus();
      el?.select();
    });
  }

  /** Enter / blur saves; only Enter hands the focus back to the pen (a blur means the reader went elsewhere). */
  protected commitRename(refocus: boolean): void {
    if (!this.renaming()) return;
    this.renaming.set(false);
    const next = clampName(this.draft(), NACHSCHUB_NAME_MAX);
    if (next && next !== this.nachschub().name) void this.svc.rename(this.nachschub().id, next);
    if (refocus) this.afterRender(() => this.penBtn()?.nativeElement.focus());
  }

  protected cancelRename(): void {
    if (!this.renaming()) return;
    this.renaming.set(false);
    this.afterRender(() => this.penBtn()?.nativeElement.focus());
  }

  protected startEinsatzRename(e: Einsatz): void {
    this.eDraft.set(e.title);
    this.eError.set(null);
    this.renamingE.set(e.id);
    this.afterRender(() => {
      const el = this.eInput()?.nativeElement;
      el?.focus();
      el?.select();
    });
  }

  protected commitEinsatzRename(id: string, refocus: boolean): void {
    if (this.renamingE() !== id) return;
    if (!this.eDraft().trim()) {
      // A blank name is not saved: Enter keeps the field open with the hint, leaving it just drops the edit.
      if (refocus) this.eError.set('hq.einsatz.rename.empty');
      else this.renamingE.set(null);
      return;
    }
    try {
      if (!this.einsatzSvc.rename(id, this.eDraft())) throw new Error('einsatz gone');
    } catch (err) {
      this.eError.set(toErrorKey('hq', 'renameEinsatz', err));
      return;
    }
    this.renamingE.set(null);
    this.eError.set(null);
    if (refocus) this.refocusEpen(id);
  }

  protected cancelEinsatzRename(id: string): void {
    if (this.renamingE() !== id) return;
    this.renamingE.set(null);
    this.eError.set(null);
    this.refocusEpen(id);
  }

  private refocusEpen(id: string): void {
    this.afterRender(() => this.host.nativeElement.querySelector<HTMLElement>(`[data-epen="${CSS.escape(id)}"]`)?.focus());
  }

  // ------------------------------------------------------------------------------------------- guided "Einsatz hinzufügen"

  private readonly naming = inject(NachschubNamingService);
  protected readonly addKindOptions: readonly ScSegmentOption[] = (['buy', 'mission', 'mine', 'pickup'] as const satisfies readonly AddKind[])
    .map((k) => ({ value: k, labelKey: 'hq.step.kind.' + k }));
  protected readonly placeOptions: readonly ScSelectOption[] = pickablePlaces().map((p) => ({ value: p.id, labelKey: '', label: [p.location, p.system].join(' · ') }));
  private readonly places = new Map(pickablePlaces().map((p) => [p.id, p] as const));
  protected readonly addOpen = signal(false);
  protected readonly addKind = signal<AddKind>('buy');
  protected readonly addWhat = signal('');
  protected readonly addPlace = signal<string | null>(null);
  protected readonly addQty = signal(1);
  protected readonly addError = signal<string | null>(null);
  private readonly addWhatInput = viewChild<ElementRef<HTMLInputElement>>('addWhatInput');
  private readonly addBtn = viewChild<ElementRef<HTMLButtonElement>>('addBtn');
  /** Buying and picking up happen at a place; a mission or a mining run may leave it open. */
  protected readonly needsPlace = computed(() => this.addKind() === 'buy' || this.addKind() === 'pickup');
  protected readonly canAdd = computed(() => this.addWhat().trim().length > 0 && (!this.needsPlace() || this.addPlace() !== null));

  protected openAdd(): void {
    this.addKind.set('buy');
    this.addWhat.set('');
    this.addPlace.set(null);
    this.addQty.set(1);
    this.addError.set(null);
    this.addOpen.set(true);
    this.afterRender(() => this.addWhatInput()?.nativeElement.focus());
  }

  protected closeAdd(): void {
    this.addOpen.set(false);
    this.afterRender(() => this.addBtn()?.nativeElement.focus());
  }

  /** One Einsatz with one step: what is done (kind), to what, where and how often; its name is proposed from that. */
  protected async saveAdd(): Promise<void> {
    if (this.adding() || !this.canAdd()) return;
    this.adding.set(true);
    this.addError.set(null);
    try {
      const kind = this.addKind();
      const label = clampName(this.addWhat(), EINSATZ_NAME_MAX);
      const place = this.addPlace() ? (this.places.get(this.addPlace() as string) ?? null) : null;
      const title = clampName(await this.naming.einsatzName([{ kind, label }]), EINSATZ_NAME_MAX) || label;
      const made = this.einsatzSvc.create({
        title,
        packageId: this.nachschub().id,
        startLocation: place?.location ?? null,
        steps: [{ kind, label, location: place?.location ?? null, system: place?.system ?? null, className: null, qty: this.addQty(), supplyId: null, missionRef: null }],
      });
      if (!made) throw new Error('einsatz not created');
      this.selectedId.set(made.id);
      this.closeAdd();
    } catch (err) {
      this.addError.set(toErrorKey('hq', 'addEinsatz', err));
    } finally {
      this.adding.set(false);
    }
  }
}
