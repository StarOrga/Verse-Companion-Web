import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CommodityPricesService } from '../../codex/commodities/data/commodity-prices.service';
import { terminalRoute } from '../../codex/commodities/data/commodity-prices.util';
import { parseStart, startPlaces, startTerminal } from '../../codex/trade-routes/trade-routes.util';
import { wayStand } from '../../codex/trade-routes/travel.util';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { MATERIALS, materialById } from '../mining/data/work-order-reference';
import { MINING_SECTION_STYLES, MiningNumberPipe } from '../mining/mining.ui';
import { IndustryNotesService } from './data/industry-notes.service';
import { Buyer, findBuyers } from './data/sell';
import { INDUSTRY_STYLES, IndustryFrameComponent, activityOf, typed } from './industry.ui';

const SHOWN = 12;

/** What a terminal buys: refined ore, gems as they are, hull and construction material. Raw structural salvage has no buyer. */
const SELLABLE = MATERIALS.filter((m) => m.id !== 'inert' && !m.refinesInto);

/** HQ > Mining / Salvage > Sell: the best buyer on the way, and what staying on the way costs against the best price anywhere. */
@Component({
  selector: 'sc-industry-sell',
  standalone: true,
  imports: [RouterLink, TranslatePipe, DataAgeComponent, IndustryFrameComponent, MiningNumberPipe, ScActionDirective, ScSelectComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame [activity]="activity()" step="sell">
      <div class="stack">
        <section class="sc-card sec" role="group" [attr.aria-label]="'industry.step.sell.label' | translate" data-block="ask">
          <div class="fields">
            <div class="field"><span class="f-label">{{ 'industry.material' | translate }}</span>
              <sc-select [options]="materials()" [value]="material()" [allowEmpty]="false" [filterable]="true" [ariaLabel]="'industry.material' | translate" (valueChange)="pick($event!)" data-in="material" /></div>
            <label class="field narrow"><span class="f-label">{{ 'industry.sell.scu' | translate }}</span>
              <input class="sc-input" type="number" inputmode="decimal" min="0" [value]="notes().sellScu ?? ''" (input)="store.patch({ sellScu: num($any($event.target).value, 0.01, 1000000) })" data-in="scu" /></label>
            <div class="field"><span class="f-label">{{ 'industry.sell.start' | translate }}</span>
              <sc-select [options]="placeOptions()" [value]="notes().start" placeholderKey="industry.sell.startNone" [filterable]="true" [ariaLabel]="'industry.sell.start' | translate" (valueChange)="store.patch({ start: $event })" data-in="start" /></div>
            <div class="field"><span class="f-label" scTooltipTier="info" [scTooltip]="'industry.sell.targetTip' | translate">{{ 'industry.sell.target' | translate }}</span>
              <sc-select [options]="placeOptions()" [value]="notes().target" placeholderKey="industry.sell.targetNone" [filterable]="true" [ariaLabel]="'industry.sell.target' | translate" (valueChange)="store.patch({ target: $event })" data-in="target" /></div>
          </div>
        </section>

        <section class="sc-card sec" aria-labelledby="is-res" data-block="result">
          <h2 id="is-res" class="sec-h">{{ 'industry.sell.result' | translate: { name: name() } }}</h2>
          @switch (prices.state()) {
            @case ('error') {
              <div class="state error" role="alert" data-state="error">
                <p class="s-title">{{ 'codex.commodities.error' | translate }}</p><p class="hint">{{ (prices.error() ?? 'errors.generic') | translate }}</p>
                <button type="button" scAction tier="secondary" (click)="prices.load(true)" data-action="retry">{{ 'errors.retry' | translate }}</button>
              </div>
            }
            @case ('ready') {
              @let a = answer();
              @if (a.top; as top) {
                <div class="answer" data-verdict="yes" aria-live="polite">
                  @let first = a.onWay ?? top;
                  <p class="verdict">{{ whereOf(first) }}</p>
                  <p class="line">{{ 'industry.sell.pays' | translate: { price: (first.pays | mpNum) } }}@if (notes().sellScu; as n) { · {{ 'industry.sell.total' | translate: { n: (first.pays * n | mpNum), scu: (n | mpNum: 2) } }} }</p>
                  <p class="small">{{ (start() ? (a.onWay ? (target() ? 'industry.sell.onWay' : 'industry.sell.noJump') : 'industry.sell.noneOnWay') : 'industry.sell.noStart') | translate }}</p>
                  @if (a.onWay && a.onWay !== top) {
                    <p class="small">{{ 'industry.sell.better' | translate: { where: whereOf(top), price: (top.pays | mpNum) } }}@if (a.costOfWay) { {{ 'industry.sell.cost' | translate: { n: (a.costOfWay | mpNum) } }} }</p>
                  }
                </div>
                <ul class="list" data-list="buyers">
                  @for (b of a.list.slice(0, shown); track b.price.terminalId) {
                    <li [attr.data-terminal]="b.price.terminalId">
                      <a class="main lnk" [routerLink]="shop(b)">{{ whereOf(b) }}</a>
                      @if (b.onWay) { <span class="tag on">{{ 'industry.sell.tag.onWay' | translate }}</span> }
                      @if (b.outlier) { <span class="tag warn" tabindex="0" [scTooltip]="'codex.commodities.outlier.tip' | translate">{{ 'codex.commodities.outlier.tag' | translate }}</span> }
                      <span class="num">{{ b.pays | mpNum }} aUEC/SCU</span>
                      <p class="full small">
                        @if (b.way) { {{ b.way.jumps ? ((b.way.jumps === 1 ? 'codex.tradeRoutes.jump' : 'codex.tradeRoutes.jumps') | translate: { n: b.way.jumps }) + ' · ' : '' }}{{ b.gm === null ? ('industry.sell.nearby' | translate) : (b.gm ? b.gm + ' Gm' : ('industry.sell.here' | translate)) }} · }
                        @if (b.price.scuSell; as d) { {{ 'industry.sell.demand' | translate: { n: (d | mpNum) } }} · }
                        <sc-data-age [at]="b.price.updatedAt" source="uex" />
                      </p>
                    </li>
                  }
                </ul>
                @if (a.list.length > shown) { <p class="hint">{{ 'industry.sell.shownOf' | translate: { shown: shown, n: a.list.length } }}</p> }
              } @else { <p class="hint" data-state="empty">{{ 'industry.sell.none' | translate }}</p> }
            }
            @default { <p class="hint" role="status" aria-busy="true" data-state="loading">{{ 'codex.commodities.loading' | translate }}</p> }
          }
          <p class="hint">{{ 'industry.sell.qualityNote' | translate }}</p>
        </section>
        <p class="foot">@if (distanceStand(); as s) { {{ 'codex.tradeRoutes.distance' | translate }} <sc-data-age [version]="s.gameVersion" [at]="s.at" source="uex" /> · }{{ 'codex.commodities.source' | translate }} <a href="https://uexcorp.space" target="_blank" rel="noopener noreferrer">uexcorp.space</a></p>
      </div>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES],
})
export class IndustrySellComponent {
  protected readonly store = inject(IndustryNotesService);
  protected readonly prices = inject(CommodityPricesService);
  /** `?for=salvage`: the step row and the materials of salvage. */
  readonly for = input<string | undefined>();

  protected readonly notes = this.store.notes;
  protected readonly num = typed;
  protected readonly shown = SHOWN;
  protected readonly activity = computed(() => activityOf(this.for()));
  protected readonly materials = computed<readonly ScSelectOption[]>(() =>
    SELLABLE.filter((m) => (m.group === 'salvage') === (this.activity() === 'salvage')).map((m) => ({ value: m.id, labelKey: '', label: m.name, groupKey: this.activity() === 'mining' ? `industry.group.${m.group}` : undefined })),
  );
  protected readonly material = computed(() => (this.activity() === 'salvage' ? this.notes().salvageMaterial : this.notes().material));
  protected readonly name = computed(() => materialById(this.material())?.name ?? '');
  protected readonly placeOptions = computed<readonly ScSelectOption[]>(() => startPlaces(this.prices.prices()).map((p) => ({ value: `${p.system}|${p.name}`, labelKey: '', label: `${p.name} · ${p.system}` })));
  protected readonly start = computed(() => startTerminal(parseStart(this.notes().start), this.prices.terminals()));
  protected readonly target = computed(() => startTerminal(parseStart(this.notes().target), this.prices.terminals()));
  protected readonly answer = computed(() =>
    findBuyers(this.prices.prices(), this.material(), { start: this.start(), target: this.target(), scu: this.notes().sellScu ?? 0 }, this.prices.terminals(), this.prices.distances()),
  );
  protected readonly distanceStand = computed(() => {
    const way = this.answer().list.find((b) => b.way?.legs.some((l) => l.gm !== null))?.way;
    return way ? wayStand(way) : null;
  });

  constructor() {
    void this.prices.load();
    void this.prices.loadDistances();
  }

  protected pick(id: string): void {
    this.store.patch(this.activity() === 'salvage' ? { salvageMaterial: id } : { material: id });
  }
  protected whereOf(b: Buyer): string {
    const { place, terminal, system } = b.price;
    // "TDD Area 18" names its place already, and "ARC-L1" is only the short form of "ARC-L1 Wide Forest Station".
    const name = !place || terminal.includes(place) ? terminal : place.includes(terminal) ? place : `${terminal} (${place})`;
    return [name, system].filter(Boolean).join(', ');
  }
  protected shop(b: Buyer): string[] {
    return terminalRoute(b.price.terminalId);
  }
}
