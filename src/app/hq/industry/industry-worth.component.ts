import { ChangeDetectionStrategy, Component, computed, effect, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { CommodityPricesService } from '../../codex/commodities/data/commodity-prices.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { oldestStand } from '../../shared/data-age/data-age';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { HqInventoryService } from '../data/hq-inventory.service';
import { hqIndustry, hqMiningNew } from '../hq-routes';
import { HqSuppliesService, lineAmount } from '../hq-supplies.service';
import { prefillParams } from '../mining/data/work-order-prefill';
import { MATERIALS, REFINERIES, REFINING_METHODS, isRefinable, materialById, refineryById } from '../mining/data/work-order-reference';
import { MAX_AUEC } from '../mining/data/work-order.types';
import { MINING_SECTION_STYLES, MiningNumberPipe, MiningRefNoteComponent } from '../mining/mining.ui';
import { SammlungService } from '../nachschub/sammlung.service';
import { IndustryNotesService } from './data/industry-notes.service';
import { MaterialUsesService } from './data/material-uses.service';
import { Buyer, findBuyers } from './data/sell';
import { HaulLine, needsOf, rankRefineries, worthOf } from './data/worth';
import { INDUSTRY_STYLES, IndustryFrameComponent, typed } from './industry.ui';

const MAX_LINES = 20;
const TOP_REFINERIES = 3;

/**
 * HQ > Mining > Worth it?: what a haul brings after refining, and whether the reader needs it himself (build list,
 * storage, own blueprints). Quality changes what is crafted from a material, never what a terminal pays for it.
 */
@Component({
  selector: 'sc-industry-worth',
  standalone: true,
  imports: [RouterLink, TranslatePipe, DataAgeComponent, IndustryFrameComponent, MiningNumberPipe, MiningRefNoteComponent, ScActionDirective, ScSelectComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame activity="mining" step="worth">
      <div class="stack">
        <section class="sc-card sec" aria-labelledby="iw-haul" data-block="haul">
          <h2 id="iw-haul" class="sec-h">{{ 'industry.worth.haul' | translate }}</h2>
          @for (l of lines(); track $index; let i = $index) {
            <div class="fields" [attr.data-line]="i">
              <div class="field"><span class="f-label">{{ 'industry.material' | translate }}</span>
                <sc-select [options]="materials" [value]="l.materialId" [allowEmpty]="false" [filterable]="true" [ariaLabel]="'industry.material' | translate" (valueChange)="patch(i, { materialId: $event! })" /></div>
              <label class="field narrow"><span class="f-label">{{ 'industry.worth.raw' | translate }}</span>
                <input class="sc-input" type="number" inputmode="decimal" min="0" step="1" [value]="l.scu || ''" (input)="patch(i, { scu: num($any($event.target).value, 0, 1000000) ?? 0 })" [attr.data-in]="'scu-' + i" /></label>
              <label class="field narrow"><span class="f-label" scTooltipTier="info" [scTooltip]="'industry.worth.qualityTip' | translate">{{ 'industry.worth.quality' | translate }}</span>
                <input class="sc-input" type="number" inputmode="numeric" min="1" max="1000" [value]="l.quality ?? ''" (input)="patch(i, { quality: num($any($event.target).value, 1, 1000) })" [attr.data-in]="'quality-' + i" /></label>
              @if (lines().length > 1) { <button type="button" scAction tier="secondary" (click)="remove(i)">{{ 'industry.worth.remove' | translate }}</button> }
            </div>
          }
          <div class="acts"><button type="button" scAction tier="secondary" [disabled]="lines().length >= maxLines" (click)="add()" data-action="add">{{ 'industry.worth.add' | translate }}</button></div>
          <div class="fields">
            <div class="field"><span class="f-label">{{ 'mining.edit.refinery' | translate }}</span>
              <sc-select [options]="refineries" [value]="notes().refinery" placeholderKey="industry.worth.noRefinery" [filterable]="true" [ariaLabel]="'mining.edit.refinery' | translate" (valueChange)="store.patch({ refinery: $event })" data-in="refinery" /></div>
            <div class="field"><span class="f-label">{{ 'mining.edit.method' | translate }}</span>
              <sc-select [options]="methods" [value]="notes().method" [allowEmpty]="false" [ariaLabel]="'mining.edit.method' | translate" (valueChange)="store.patch({ method: $event })" data-in="method" /></div>
            <label class="field narrow"><span class="f-label" scTooltipTier="info" [scTooltip]="'industry.worth.feeTip' | translate">{{ 'industry.worth.fee' | translate }}</span>
              <input class="sc-input" type="number" inputmode="numeric" min="0" [value]="notes().fee ?? ''" (input)="store.patch({ fee: num($any($event.target).value, 0, maxAuec) })" data-in="fee" /></label>
          </div>
        </section>

        @if (answer(); as a) {
          <section class="sc-card sec" aria-labelledby="iw-res" data-block="result" aria-live="polite">
            <h2 id="iw-res" class="sec-h">{{ 'industry.worth.result' | translate }}</h2>
            <div class="answer" [attr.data-verdict]="a.gross > a.fee ? 'yes' : 'tight'">
              <p class="verdict">{{ a.gross ? (a.net | mpNum) + ' aUEC' : '–' }}</p>
              <p class="line">{{ 'industry.worth.sum' | translate: { scu: (a.scu | mpNum: 2), gross: (a.gross | mpNum), fee: (a.fee | mpNum) } }}</p>
              @if (notes().fee === null && refines()) { <p class="small">{{ 'industry.worth.feeMissing' | translate }}</p> }
              @if (a.unpriced) { <p class="small warn">{{ 'industry.worth.unpriced' | translate: { n: a.unpriced } }}</p> }
            </div>
            <ul class="list" data-list="rows">
              @for (r of a.rows; track $index) {
                <li [attr.data-advice]="r.advice">
                  <span class="main">{{ nameOf(r.productId) }}</span>
                  <span class="num">{{ r.scu | mpNum: 2 }} SCU</span>
                  <span class="num">{{ r.value | mpNum }} aUEC</span>
                  <span class="tag" [class.on]="r.advice === 'keep' || r.advice === 'split'">{{ 'industry.worth.advice.' + r.advice | translate }}</span>
                  <p class="full small">
                    @if (r.refined) { {{ 'industry.worth.refined' | translate: { raw: (r.rawScu | mpNum: 2) } }} · }
                    @if (r.wanted === null) { {{ 'industry.worth.needsUnknown' | translate }} }
                    @else if (r.wanted) { {{ 'industry.worth.needs' | translate: { wanted: (r.wanted | mpNum: 2), stored: (r.stored | mpNum: 2), missing: (r.missing | mpNum: 2) } }} }
                    @else { {{ 'industry.worth.noNeed' | translate }} }
                    @if (r.blueprints; as b) {
                      · {{ (b.mine === null ? 'industry.worth.blueprints' : 'industry.worth.blueprintsMine') | translate: { n: b.total, mine: b.mine } }}
                      @if (b.tooLow) { <span class="warn">{{ 'industry.worth.tooLow' | translate: { n: b.tooLow } }}</span> }
                    }
                    @if (r.crafting !== null) { · {{ 'industry.worth.crafting.' + (r.crafting > 0 ? 'better' : r.crafting < 0 ? 'worse' : 'same') | translate }} }
                  </p>
                  @if (best(r.productId); as b) {
                    <p class="full small">{{ 'industry.worth.bestBuyer' | translate: { where: whereOf(b), price: (b.pays | mpNum) } }} <sc-data-age [at]="b.price.updatedAt" source="uex" />
                      <a class="lnk" [routerLink]="sellLink" (click)="sellOf(r.productId, r.scu)">{{ 'industry.worth.toSell' | translate }} ›</a></p>
                  }
                </li>
              }
            </ul>
            <div class="acts">
              <a scAction tier="primary" [routerLink]="newOrder" [queryParams]="orderParams()" data-link="order">{{ 'industry.worth.toOrder' | translate }}</a>
            </div>
          </section>

          @if (stations().length) {
            <section class="sc-card sec" aria-labelledby="iw-st" data-block="stations">
              <h2 id="iw-st" class="sec-h">{{ 'industry.worth.stations' | translate }}</h2>
              <ul class="list">
                @for (s of stations(); track s.refineryId) {
                  <li><span class="main">{{ stationName(s.refineryId) }}</span><span class="num">{{ s.scu | mpNum }} SCU</span><span class="num">{{ s.value | mpNum }} aUEC</span>
                    @if (notes().refinery === s.refineryId) { <span class="tag on">{{ 'industry.worth.chosen' | translate }}</span> }
                    @else { <button type="button" scAction tier="secondary" (click)="store.patch({ refinery: s.refineryId })">{{ 'industry.worth.choose' | translate }}</button> }</li>
                }
              </ul>
              <sc-mining-ref-note group="stationBonuses" />
            </section>
          }
        } @else { <p class="hint" data-state="start">{{ 'industry.worth.hint' | translate }}</p> }
        @if (prices.state() === 'error') { <p class="err" role="alert">{{ (prices.error() ?? 'errors.generic') | translate }} <button type="button" scAction tier="secondary" (click)="prices.load(true)">{{ 'errors.retry' | translate }}</button></p> }
        <p class="foot">@if (priceStand(); as at) { {{ 'industry.oldestPrice' | translate }} <sc-data-age [at]="at" source="uex" /> · }{{ 'codex.commodities.source' | translate }} <a href="https://uexcorp.space" target="_blank" rel="noopener noreferrer">uexcorp.space</a></p>
      </div>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES],
})
export class IndustryWorthComponent {
  protected readonly store = inject(IndustryNotesService);
  protected readonly prices = inject(CommodityPricesService);
  private readonly uses = inject(MaterialUsesService);
  private readonly supplies = inject(HqSuppliesService);
  private readonly inventory = inject(HqInventoryService);
  private readonly collection = inject(SammlungService);

  protected readonly notes = this.store.notes;
  protected readonly num = typed;
  protected readonly maxLines = MAX_LINES;
  protected readonly maxAuec = MAX_AUEC;
  protected readonly newOrder = hqMiningNew;
  protected readonly sellLink = hqIndustry('sell');
  protected readonly materials: readonly ScSelectOption[] = MATERIALS.filter((m) => m.id !== 'inert' && m.id !== 'cmat').map((m) => ({
    value: m.id, labelKey: '', label: m.name, groupKey: `industry.group.${m.group}`,
  }));
  protected readonly refineries: readonly ScSelectOption[] = REFINERIES.map((r) => ({ value: r.id, labelKey: '', label: r.name }));
  protected readonly methods: readonly ScSelectOption[] = REFINING_METHODS.map((m) => ({ value: m.id, labelKey: '', label: m.name }));

  /** At least one line to type into; a fresh one names the material of the find step. */
  protected readonly lines = computed<readonly HaulLine[]>(() => (this.notes().haul.length ? this.notes().haul : [{ materialId: this.notes().material, scu: 0, quality: null }]));
  private readonly filled = computed(() => this.lines().filter((l) => l.scu > 0));
  protected readonly refines = computed(() => this.filled().some((l) => isRefinable(materialById(l.materialId)!)));

  /** The best sound buyer per material of the haul. */
  private readonly buyers = computed(() => {
    const ids = new Set(this.lines().flatMap((l) => [l.materialId, materialById(l.materialId)?.refinesInto ?? l.materialId]));
    return new Map([...ids].map((id) => [id, findBuyers(this.prices.prices(), id, { start: null, target: null, scu: 0 }, this.prices.terminals(), null).top] as const));
  });
  private readonly needs = computed(() => (this.inventory.loaded()
    ? needsOf(this.supplies.items().map((s) => ({ name: s.name, amount: lineAmount(s), done: s.done })), this.inventory.items())
    : null));
  /** The blueprints noted as the reader's own. None noted is "not known", never "none of them is yours". */
  private readonly owned = computed(() => {
    const ids = this.collection.blueprints().map((b) => String(b.id).toLowerCase());
    return ids.length ? new Set(ids) : null;
  });

  protected readonly answer = computed(() => (this.filled().length
    ? worthOf(this.filled(), {
        refineryId: this.notes().refinery,
        methodId: this.notes().method,
        fee: this.notes().fee,
        priceOf: (id) => this.best(id)?.pays ?? null,
        needs: this.needs(),
        usesOf: (id) => this.uses.usesOf(id),
        ownedBlueprints: this.owned(),
      })
    : null));
  protected readonly stations = computed(() => rankRefineries(this.filled(), REFINERIES.map((r) => r.id), this.notes().method, (id) => this.best(id)?.pays ?? null).slice(0, TOP_REFINERIES));
  protected readonly priceStand = computed(() => oldestStand((this.answer()?.rows ?? []).map((r) => this.best(r.productId)).filter((b) => !!b).map((b) => ({ at: b!.price.updatedAt })))?.at ?? null);
  protected readonly orderParams = computed(() => {
    const salvage = this.filled().every((l) => materialById(l.materialId)?.group === 'salvage');
    const gem = this.filled().every((l) => materialById(l.materialId)?.group === 'gem');
    const kind = salvage ? 'salvage' as const : gem ? materialById(this.filled()[0].materialId)!.kinds[0] : 'ship' as const;
    return prefillParams({
      kind,
      refineryId: this.refines() ? this.notes().refinery : null,
      methodId: this.refines() ? this.notes().method : null,
      fee: this.refines() ? this.notes().fee : null,
      lines: this.filled(),
    });
  });

  constructor() {
    void this.prices.load();
    void this.inventory.load({ reuse: true });
    effect(() => this.uses.load([...new Set(this.filled().map((l) => materialById(l.materialId)?.refinesInto ?? l.materialId))]));
  }

  protected best(id: string): Buyer | null {
    return this.buyers().get(id) ?? null;
  }
  protected nameOf(id: string): string {
    return materialById(id)?.name ?? id;
  }
  protected stationName(id: string): string {
    return refineryById(id)?.name ?? id;
  }
  protected whereOf(b: Buyer): string {
    return [b.price.place ?? b.price.terminal, b.price.system].filter(Boolean).join(', ');
  }
  protected sellOf(material: string, scu: number): void {
    this.store.patch({ material, sellScu: scu > 0 ? scu : null });
  }

  protected patch(i: number, change: Partial<HaulLine>): void {
    this.store.patch({ haul: this.lines().map((l, j) => (j === i ? { ...l, ...change } : l)) });
  }
  protected add(): void {
    const used = new Set(this.lines().map((l) => l.materialId));
    this.store.patch({ haul: [...this.lines(), { materialId: this.materials.find((m) => !used.has(m.value))?.value ?? this.lines()[0].materialId, scu: 0, quality: null }] });
  }
  protected remove(i: number): void {
    this.store.patch({ haul: this.lines().filter((_, j) => j !== i) });
  }
}
