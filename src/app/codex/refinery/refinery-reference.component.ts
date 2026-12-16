import { ChangeDetectionStrategy, Component, computed, inject, signal, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { CODEX_ROOT_CRUMB } from '../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScSegmentOption, ScSegmentedComponent } from '../../shared/segmented-control.component';
import { hqMining, hqMiningNew } from '../../hq/hq-routes';
import { refinedScu } from '../../hq/mining/data/work-order-payout';
import { MaterialPrice, WorkOrderPricesService } from '../../hq/mining/data/work-order-prices.service';
import {
  BASE_RECOVERY,
  MATERIALS,
  MaterialGroup,
  MiningMaterial,
  REFERENCE_GROUPS,
  REFINERIES,
  REFINERY_SYSTEMS,
  REFINING_METHODS,
  ReferenceGroupId,
  RefiningMethod,
  YIELD_FACTOR,
  bestRefineryFor,
  isRefinable,
  salePriceId,
  materialById,
} from '../../hq/mining/data/work-order-reference';
import { MiningNumberPipe, MiningRefNoteComponent, priceSource } from '../../hq/mining/mining.ui';
import { materialRoute } from '../materials/material-page.util';

type RefTab = 'materials' | 'methods' | 'refineries' | 'sources';

/** Where the reference's values come from, one row per group (the "Datenquellen" tab). */
const SOURCE_ROWS: readonly ReferenceGroupId[] = ['materialNames', 'materialPrices', 'methodNames', 'methodTiers', 'yieldFormula', 'methodFees', 'stationBonuses', 'roleWeights'];

/**
 * Codex > Raffinerie & Material (`/codex/refinery`, r7-d-ref): the static half of the crew work orders as a Codex
 * tool page. A yield calculator (ore, raw SCU, method, station -> refined SCU with the rounded formula and its sale
 * value at the live price with its age, or the list's fallback price marked as such), then four tabs: materials,
 * the nine methods as tiers, the 20 stations with their yield bonuses, and where every value comes from.
 * The values are the maintained list of `work-order-reference.ts` (each block shows its date and source once); only
 * prices are live. Fees and run times have no reliable source: the page shows the method tiers, never an absolute
 * fee or duration. Orders and reference link to each other (header actions here, "Methoden vergleichen" there).
 */
@Component({
  selector: 'sc-refinery-reference',
  standalone: true,
  imports: [
    RouterLink, TranslatePipe, ScDatePipe, ScActionDirective, PageHeaderComponent, ScSelectComponent, ScSegmentedComponent,
    MiningNumberPipe, MiningRefNoteComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      [level]="headingLevel()"
      [crumbs]="crumbs"
      [eyebrow]="'mining.ref.eyebrow' | translate"
      [title]="'mining.ref.title' | translate"
      [subtitle]="'mining.ref.subtitle' | translate"
      [rememberAs]="'mining.ref.title' | translate">
      <a phActions scAction tier="secondary" [routerLink]="ordersLink" data-link="orders">{{ 'mining.ref.toOrders' | translate }}</a>
      <a phActions scAction tier="secondary" [routerLink]="newLink" data-link="new">{{ 'mining.ref.newOrder' | translate }}</a>
    </sc-page-header>

    @if (prices.state() === 'error') {
      <div class="sc-card perr" role="alert" data-state="price-error">
        <p class="s-title">{{ 'mining.ref.priceError' | translate }}</p>
        <p class="hint">{{ (prices.error() ?? 'errors.generic') | translate }}</p>
        <button type="button" scAction tier="secondary" (click)="prices.load(true)">{{ 'errors.retry' | translate }}</button>
      </div>
    }

    <section class="sc-card calc" aria-labelledby="rf-calc" data-block="calc">
      <h2 id="rf-calc" class="sec-h">{{ 'mining.ref.calc.title' | translate }}</h2>
      <div class="calc-grid">
        <div class="field">
          <span class="f-label">{{ 'mining.edit.material' | translate }}</span>
          <sc-select [options]="oreOptions" [value]="cMat()" [allowEmpty]="false" [ariaLabel]="'mining.edit.material' | translate" (valueChange)="cMat.set($event ?? 'quantanium')" />
        </div>
        <label class="field">
          <span class="f-label">{{ 'mining.ref.calc.raw' | translate }}</span>
          <span class="qty">
            <input class="sc-input" type="number" inputmode="decimal" min="0" max="99999" [value]="cScu()" (input)="cScu.set(num($any($event.target).value))" data-input="raw" />
            <span class="unit">{{ 'mining.unit.scu' | translate }}</span>
          </span>
        </label>
        <div class="field">
          <span class="f-label">{{ 'mining.edit.method' | translate }}</span>
          <sc-select [options]="methodOptions" [value]="cMethod()" [allowEmpty]="false" [ariaLabel]="'mining.edit.method' | translate" (valueChange)="cMethod.set($event ?? 'dinyx')" />
        </div>
        <div class="field">
          <span class="f-label">{{ 'mining.edit.refinery' | translate }}</span>
          <sc-select [options]="refineryOptions" [value]="cRef()" [allowEmpty]="false" [ariaLabel]="'mining.edit.refinery' | translate" (valueChange)="cRef.set($event ?? 'hur-l2')" />
        </div>
      </div>
      @let r = calc();
      <dl class="result">
        <div><dt>{{ 'mining.detail.refined' | translate }}</dt><dd data-out="refined">{{ r.refined | mpNum }} <small>{{ 'mining.unit.scu' | translate }}</small></dd></div>
        <div><dt>{{ 'mining.ref.calc.bonus' | translate }}</dt><dd data-out="bonus" [class.up]="r.bonus > 0" [class.down]="r.bonus < 0">{{ pct(r.bonus) }}</dd></div>
        <div class="net">
          <dt>{{ 'mining.ref.calc.value' | translate }}</dt>
          <dd data-out="value">{{ r.value | mpNum }} <small>aUEC</small></dd>
          @let src = sourceOf(r.price);
          <span class="src" [class.ref]="r.price.source === 'reference'" data-out="price-source">{{ src.key | translate: src.params }} · {{ r.price.price | mpNum }} aUEC / {{ 'mining.unit.scu' | translate }}</span>
        </div>
      </dl>
      <p class="hint">{{ 'mining.ref.calc.formula' | translate: { base: base * 100 } }}</p>
      <sc-mining-ref-note group="yieldFormula" />
    </section>

    <div class="tabs">
      <sc-segmented [options]="tabs" [value]="tab()" [ariaLabel]="'mining.ref.tabsAria' | translate" (valueChange)="tab.set($any($event))" />
    </div>

    @switch (tab()) {
      @case ('materials') {
        <section class="sc-card sec" aria-labelledby="rf-mat" data-tab="materials">
          <div class="sec-top">
            <h2 id="rf-mat" class="sec-h">{{ 'mining.ref.tab.materials' | translate }}</h2>
            <sc-segmented variant="chips" [options]="groups" [value]="group()" [ariaLabel]="'mining.ref.groupAria' | translate" (valueChange)="group.set($any($event))" />
          </div>
          <div class="sc-table-scroll">
            <table>
              <thead><tr>
                <th scope="col">{{ 'mining.edit.material' | translate }}</th>
                <th scope="col">{{ 'mining.ref.from' | translate }}</th>
                <th scope="col" class="num">{{ 'mining.ref.price' | translate }}</th>
                <th scope="col">{{ 'mining.ref.best' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (m of materials(); track m.id) {
                  @let p = prices.priceOf(priceId(m));
                  @let ps = sourceOf(p);
                  <tr [attr.data-material]="m.id">
                    <th scope="row">
                      <a class="mat-link" [routerLink]="materialLink(m.id)" data-out="material-link">{{ m.name }}</a>
                      @if (m.noteKey) { <span class="note">{{ m.noteKey | translate }}</span> }
                    </th>
                    <td><span class="chips">@for (k of m.kinds; track k) { <span class="chip">{{ 'mining.kind.' + k | translate }}</span> }</span></td>
                    <td class="num">
                      {{ p.price | mpNum }}
                      <span class="src" [class.ref]="p.source === 'reference'">{{ ps.key | translate: ps.params }}@if (p.source === 'reference' && m.priceMidpoint) { · {{ 'mining.ref.midpoint' | translate }} }</span>
                    </td>
                    <td>
                      @if (refinable(m)) {
                        @if (best(m); as b) { <span class="best">{{ b.refinery.name }} <b class="up">{{ pct(b.bonus) }}</b></span> }
                        @else { <span class="muted">{{ 'mining.ref.noBonus' | translate }}</span> }
                      } @else {
                        <span class="muted">{{ 'mining.ref.noRefine' | translate }}</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <sc-mining-ref-note group="materialPrices" />
        </section>
      }
      @case ('methods') {
        <section class="sc-card sec" aria-labelledby="rf-met" data-tab="methods">
          <h2 id="rf-met" class="sec-h">{{ 'mining.ref.tab.methods' | translate }}</h2>
          <p class="hint">{{ 'mining.ref.methodsHint' | translate }}</p>
          <div class="sc-table-scroll">
            <table>
              <thead><tr>
                <th scope="col">{{ 'mining.edit.method' | translate }}</th>
                <th scope="col">{{ 'mining.ref.yield' | translate }}</th>
                <th scope="col">{{ 'mining.ref.cost' | translate }}</th>
                <th scope="col">{{ 'mining.ref.speed' | translate }}</th>
                <th scope="col" class="num">{{ 'mining.ref.factor' | translate }}</th>
              </tr></thead>
              <tbody>
                @for (me of methods; track me.id) {
                  <tr [attr.data-method]="me.id">
                    <th scope="row">{{ me.name }}</th>
                    <td><span class="meter" [attr.data-tier]="me.yieldTier">{{ 'mining.tier.' + me.yieldTier | translate }}</span></td>
                    <td>
                      <span class="meter" [attr.data-tier]="me.costTier">{{ 'mining.tierCost.' + me.costTier | translate }}</span>
                      @if (me.costContested) { <span class="contested" data-contested>{{ 'mining.ref.contested' | translate }}</span> }
                    </td>
                    <td><span class="meter" [attr.data-tier]="me.speedTier">{{ 'mining.tierSpeed.' + me.speedTier | translate }}</span></td>
                    <td class="num">× {{ factorOf(me) | mpNum: 2 }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
          <p class="hint">{{ 'mining.ref.noFees' | translate }}</p>
          <sc-mining-ref-note group="methodTiers" />
        </section>
      }
      @case ('refineries') {
        <section class="sc-card sec" aria-labelledby="rf-ref" data-tab="refineries">
          <h2 id="rf-ref" class="sec-h">{{ 'mining.ref.tab.refineries' | translate }} <small>{{ refineries.length }}</small></h2>
          @for (sys of systems; track sys.id) {
            <h3 class="sub-h">{{ 'mining.ref.system.' + sys.id | translate }} <small>{{ sys.stations.length }}</small></h3>
            <ul class="stations">
              @for (s of sys.stations; track s.id) {
                <li class="station" [attr.data-station]="s.id">
                  <span class="st-name">{{ s.name }}</span>
                  <span class="chips">
                    @for (b of bonusesOf(s.bonus); track b.id) {
                      <span class="chip" [class.up]="b.v > 0" [class.down]="b.v < 0">{{ b.name }} {{ pct(b.v) }}</span>
                    }
                  </span>
                </li>
              }
            </ul>
          }
          <sc-mining-ref-note group="stationBonuses" />
        </section>
      }
      @case ('sources') {
        <section class="sc-card sec" aria-labelledby="rf-src" data-tab="sources">
          <h2 id="rf-src" class="sec-h">{{ 'mining.ref.tab.sources' | translate }}</h2>
          <p class="hint">{{ 'mining.ref.sourcesHint' | translate }}</p>
          <ul class="sources">
            <li data-source="livePrices">
              <span class="src-state" data-trust="live">{{ 'mining.ref.trust.live' | translate }}</span>
              <span class="src-topic">{{ 'mining.ref.topic.livePrices' | translate }}</span>
              <span class="src-note">{{ 'miningData.source.livePrices' | translate }}@if (prices.fetchedAt(); as at) { · {{ 'mining.ref.fetchedAt' | translate: { at: (at | scDate: 'datetime') } }} }</span>
            </li>
            @for (g of sourceRows; track g.id) {
              <li [attr.data-source]="g.id">
                <span class="src-state" [attr.data-trust]="g.info.trust">{{ 'mining.ref.trust.' + g.info.trust | translate }}</span>
                <span class="src-topic">{{ 'mining.ref.topic.' + g.id | translate }}</span>
                <span class="src-note">{{ g.info.asOf | scDate }} · {{ g.info.sourceKey | translate }}</span>
              </li>
            }
          </ul>
          <p class="attr">
            {{ 'mining.ref.attr.uex' | translate }} <a href="https://uexcorp.space" target="_blank" rel="noopener noreferrer">uexcorp.space</a>
            · {{ 'mining.ref.attr.wiki' | translate }} <a href="https://starcitizen.tools/Refining" target="_blank" rel="noopener noreferrer">starcitizen.tools</a>
          </p>
        </section>
      }
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    sc-page-header { display: block; }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    .calc, .sec, .perr { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; margin-top: 16px; min-width: 0; }
    .perr { align-items: flex-start; }
    .perr p { margin: 0; }
    .s-title { color: var(--sc-fg-0); font-weight: 600; }
    .sec-h { display: flex; align-items: baseline; gap: 8px; margin: 0; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
    .sec-h small, .sub-h small { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .sub-h { margin: 8px 0 0; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); color: var(--sc-fg-2); text-transform: uppercase; letter-spacing: 0.06em; font-weight: 400; }
    .sec-top { display: flex; align-items: center; gap: 12px 16px; flex-wrap: wrap; min-width: 0; }
    .calc-grid { display: grid; grid-template-columns: 1.2fr 0.8fr 1.2fr 1.4fr; gap: 12px; }
    .field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
    .f-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .qty { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .qty .sc-input { flex: 1; min-width: 0; text-align: right; font-variant-numeric: tabular-nums; }
    .unit { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .result { display: grid; grid-template-columns: 1fr 1fr 2fr; gap: 8px; margin: 0; }
    .result div { display: flex; flex-direction: column; gap: 2px; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 4px; background: var(--sc-bg-1); min-width: 0; }
    .result dt { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .result dd { margin: 0; color: var(--sc-fg-0); font-weight: 600; font-variant-numeric: tabular-nums; }
    .result dd.up { color: var(--sc-success); }
    .result dd.down { color: var(--sc-warning); }
    .result small { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .result .net { border-color: var(--sc-accent); }
    .result .net dd { color: var(--sc-accent); font-size: 1.125rem; }
    .src { display: block; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-weight: 400; white-space: normal; }
    /* ds-ok: the list's fallback price is marked with the dashed "from the list" underline the ref note uses. */
    .src.ref { text-decoration: underline dashed var(--sc-border); text-underline-offset: 3px; }
    .hint { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .tabs { margin-top: 24px; max-width: 100%; overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); white-space: nowrap; vertical-align: middle; }
    thead th { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th { color: var(--sc-fg-0); font-weight: 600; }
    .mat-link { color: var(--sc-accent); text-decoration: none; }
    .mat-link:hover { text-decoration: underline; }
    td { color: var(--sc-fg-1); }
    .num { text-align: right; }
    .note { display: block; font-weight: 400; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); white-space: normal; }
    .chips { display: inline-flex; gap: 4px; flex-wrap: wrap; }
    .chip { padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); color: var(--sc-fg-1); line-height: 1.6; white-space: nowrap; }
    .chip.up { border-color: color-mix(in srgb, var(--sc-success) 60%, transparent); color: var(--sc-success); }
    .chip.down { border-color: color-mix(in srgb, var(--sc-warning) 60%, transparent); color: var(--sc-warning); }
    .best b.up { color: var(--sc-success); font-weight: 600; }
    .muted { color: var(--sc-fg-2); }
    .meter { display: inline-flex; align-items: center; gap: 8px; }
    /* ds-ok: 4px tier bar, a non-text mark beside the tier word. */
    .meter::before { content: ''; width: 48px; height: 4px; border-radius: 999px;
      background: linear-gradient(90deg, var(--sc-accent) var(--w), var(--sc-bg-3) var(--w)); }
    .meter[data-tier='1'] { --w: 100%; }
    .meter[data-tier='2'] { --w: 66%; }
    .meter[data-tier='3'] { --w: 33%; }
    .contested { display: block; color: var(--sc-warning); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); white-space: normal; }
    .stations { list-style: none; margin: 0; padding: 0; display: grid; }
    .station { display: grid; grid-template-columns: minmax(200px, 1fr) minmax(0, 2.4fr); gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--sc-border); min-width: 0; }
    .st-name { color: var(--sc-fg-0); font-weight: 600; overflow-wrap: anywhere; }
    .sources { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
    .sources li { display: grid; grid-template-columns: 150px minmax(0, 1fr) minmax(0, 2fr); gap: 12px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--sc-border); }
    .src-state { justify-self: start; padding: 0 8px; border-radius: 999px; border: 1px solid currentColor; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); line-height: 1.6; color: var(--sc-fg-1); }
    .src-state[data-trust='live'], .src-state[data-trust='names'] { color: var(--sc-accent); }
    .src-state[data-trust='sourced'], .src-state[data-trust='formula'] { color: var(--sc-fg-1); }
    .src-state[data-trust='unverified'] { color: var(--sc-warning); }
    .src-state[data-trust='decision'] { color: var(--sc-fg-2); }
    .src-topic { color: var(--sc-fg-0); }
    .src-note { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); overflow-wrap: anywhere; }
    .attr { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .attr a { color: var(--sc-accent); }
    @media (max-width: 960px) {
      .calc-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 720px) {
      .calc, .sec, .perr { padding: 12px 16px; }
      .calc-grid { grid-template-columns: minmax(0, 1fr); }
      .result { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .result .net { grid-column: 1 / -1; }
      .station { grid-template-columns: minmax(0, 1fr); gap: 4px; }
      .sources li { grid-template-columns: minmax(0, 1fr); gap: 4px; }
    }
  `],
})
export class RefineryReferenceComponent {
  /** 2 when the tool is the lower part of /codex (admin feedback #477): the landing above owns the <h1>. */
  readonly headingLevel = input<1 | 2>(1);
  protected readonly prices = inject(WorkOrderPricesService);

  protected readonly crumbs = [CODEX_ROOT_CRUMB];
  protected readonly ordersLink = hqMining;
  protected readonly newLink = hqMiningNew;
  protected readonly base = BASE_RECOVERY;
  protected readonly methods = REFINING_METHODS;
  protected readonly refineries = REFINERIES;
  protected readonly systems = REFINERY_SYSTEMS.map((id) => ({ id, stations: REFINERIES.filter((r) => r.system === id) }));
  protected readonly sourceRows = SOURCE_ROWS.map((id) => ({ id, info: REFERENCE_GROUPS[id] }));
  protected readonly tabs: readonly ScSegmentOption[] = (['materials', 'methods', 'refineries', 'sources'] as const).map((t) => ({ value: t, labelKey: `mining.ref.tab.${t}` }));
  protected readonly groups: readonly ScSegmentOption[] = (['all', 'ore', 'gem', 'salvage'] as const).map((g) => ({ value: g, labelKey: `mining.ref.group.${g}` }));
  protected readonly oreOptions: readonly ScSelectOption[] = MATERIALS.filter((m) => isRefinable(m) && m.id !== 'inert').map((m) => ({ value: m.id, labelKey: '', label: m.name }));
  protected readonly methodOptions: readonly ScSelectOption[] = REFINING_METHODS.map((m) => ({ value: m.id, labelKey: '', label: m.name }));
  protected readonly refineryOptions: readonly ScSelectOption[] = REFINERIES.map((r) => ({ value: r.id, labelKey: '', label: r.name }));

  protected readonly tab = signal<RefTab>('materials');
  protected readonly group = signal<MaterialGroup | 'all'>('all');
  protected readonly cMat = signal('quantanium');
  protected readonly cScu = signal(32);
  protected readonly cMethod = signal('dinyx');
  protected readonly cRef = signal('hur-l2');

  protected readonly materials = computed(() => MATERIALS.filter((m) => this.group() === 'all' || m.group === this.group()));
  protected readonly calc = computed(() => {
    const materialId = this.cMat();
    // The order pages' own formula (rounded), so the calculator and an order never disagree.
    // Raw structural salvage is refined in a salvage order and sells at the price of its product.
    const kind = materialById(materialId)?.group === 'salvage' ? 'salvage' : 'ship';
    const refined = refinedScu({ kind, refineryId: this.cRef(), methodId: this.cMethod() }, { materialId, qty: this.cScu() });
    const bonus = REFINERIES.find((r) => r.id === this.cRef())?.bonus[materialId] ?? 0;
    const price = this.prices.priceOf(salePriceId(materialId));
    return { refined, bonus, price, value: Math.round(refined * price.price) };
  });

  constructor() {
    void this.prices.load();
  }

  /** The material's own Codex page (r9-d-mining). */
  protected materialLink(id: string): string[] {
    return materialRoute(id);
  }
  protected refinable(m: MiningMaterial) {
    return isRefinable(m);
  }
  protected priceId(m: MiningMaterial) {
    return salePriceId(m.id);
  }
  protected best(m: MiningMaterial) {
    return bestRefineryFor(m.id);
  }
  protected bonusesOf(bonus: Readonly<Record<string, number>>) {
    return Object.entries(bonus).map(([id, v]) => ({ id, v, name: materialById(id)?.name ?? id })).sort((a, b) => b.v - a.v);
  }
  protected factorOf(me: RefiningMethod): number {
    return BASE_RECOVERY * YIELD_FACTOR[me.yieldTier];
  }
  protected sourceOf(p: MaterialPrice) {
    // While the live prices load, a list price says so instead of reading as the final source.
    if (p.source === 'reference' && this.prices.state() === 'loading') return { key: 'mining.price.loading', params: {} };
    return priceSource(p);
  }
  /** A bonus as "+7 %" / "−4 %" / "0 %" (a real minus sign). */
  protected pct(v: number): string {
    const n = Math.round(v * 100);
    return n > 0 ? `+${n} %` : n < 0 ? `−${-n} %` : '0 %';
  }
  protected num(v: string): number {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(99_999, n) : 0;
  }
}
