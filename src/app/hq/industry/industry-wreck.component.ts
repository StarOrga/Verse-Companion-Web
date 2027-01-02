import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HangarService } from '../../hangar/hangar.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { hqIndustry } from '../hq-routes';
import { materialById } from '../mining/data/work-order-reference';
import { MINING_SECTION_STYLES, MiningNumberPipe } from '../mining/mining.ui';
import { IndustryGearService } from './data/industry-gear.service';
import { IndustryNotesService } from './data/industry-notes.service';
import { ORDER_STAND, SALVAGE_STAND, WRECK_STEPS, WreckStep } from './data/industry-tables';
import { FitVerdict, canFracture, estimateRmc, rawMaterialOf, wreckStats } from './data/salvage';
import { SalvageRunsService } from './data/salvage-runs.service';
import { INDUSTRY_STYLES, IndustryFrameComponent } from './industry.ui';

const RANK: Readonly<Record<FitVerdict, number>> = { yes: 0, tight: 1, no: 2 };

/**
 * HQ > Salvage > Wreck: which ship takes the wreck apart, roughly what comes out (own runs first, else what players
 * measured), and the order of the work. Taking the frame apart destroys every part still inside, so it comes last.
 */
@Component({
  selector: 'sc-industry-wreck',
  standalone: true,
  imports: [RouterLink, TranslatePipe, DataAgeComponent, IndustryFrameComponent, MiningNumberPipe, ScActionDirective, ScSelectComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame activity="salvage" step="wreck">
      <div class="cols">
        <section class="sc-card sec" aria-labelledby="ik-w" data-block="wreck">
          <h2 id="ik-w" class="sec-h">{{ 'industry.wreck.title' | translate }}</h2>
          @switch (gearSvc.state()) {
            @case ('error') {
              <div class="state error" role="alert" data-state="error">
                <p class="s-title">{{ 'industry.crack.gearError' | translate }}</p><p class="hint">{{ (gearSvc.error() ?? 'errors.generic') | translate }}</p>
                <button type="button" scAction tier="secondary" (click)="gearSvc.load()" data-action="retry">{{ 'errors.retry' | translate }}</button>
              </div>
            }
            @case ('ready') {
              <div class="fields">
                <div class="field"><span class="f-label">{{ 'industry.wreck.wreck' | translate }}</span>
                  <sc-select [options]="wreckOptions()" [value]="notes().wreck" placeholderKey="industry.wreck.none" [filterable]="true" [ariaLabel]="'industry.wreck.wreck' | translate" (valueChange)="store.patch({ wreck: $event, stepsDone: [] })" data-in="wreck" /></div>
                <div class="field"><span class="f-label">{{ 'industry.wreck.salvager' | translate }}</span>
                  <sc-select [options]="salvagerOptions()" [value]="notes().salvager" placeholderKey="industry.wreck.salvagerAny" [ariaLabel]="'industry.wreck.salvager' | translate" (valueChange)="store.patch({ salvager: $event })" data-in="salvager" /></div>
              </div>
              @if (wreck(); as w) {
                <div aria-live="polite">
                  @if (salvager(); as s) {
                    @let v = verdict();
                    <div class="answer" [attr.data-verdict]="v">
                      <p class="verdict">{{ (v ? 'industry.wreck.verdict.' + v : 'industry.wreck.verdict.unknown') | translate }}</p>
                      @if (w.radiusM !== null) { <p class="small">{{ 'industry.wreck.radius' | translate: { wreck: (w.radiusM | mpNum: 1), limit: (s.maxRadiusM | mpNum: 1) } }}</p> }
                    </div>
                  }
                </div>
                <h3 class="sub-h">{{ 'industry.wreck.who' | translate }}</h3>
                <ul class="list" data-list="salvagers">
                  @for (s of salvagers(); track s.className) {
                    <li [attr.data-verdict]="s.verdict"><span class="main">{{ s.name }}</span>
                      @if (s.owned) { <span class="tag on">{{ 'industry.ships.owned' | translate }}</span> }
                      <span class="tag" [class.warn]="s.verdict !== 'yes'">{{ (s.verdict ? 'industry.wreck.short.' + s.verdict : 'industry.wreck.verdict.unknown') | translate }}</span>
                      <span class="small">{{ 'industry.wreck.limit' | translate: { n: (s.maxRadiusM | mpNum: 1) } }}</span></li>
                  }
                </ul>
                <h3 class="sub-h">{{ 'industry.wreck.yield' | translate }}</h3>
                <ul class="list" data-list="yield">
                  @if (own(); as o) {
                    <li data-basis="own"><span class="main">{{ 'industry.wreck.ownRuns' | translate: { n: o.count } }}</span><span class="num">{{ o.rmc | mpNum: 1 }} SCU RMC</span><span class="num">{{ o.cm | mpNum: 1 }} SCU CM</span></li>
                  }
                  <li [attr.data-basis]="rmc()?.basis ?? 'none'"><span class="main">{{ nameOf('rmc') }}</span>
                    <span class="num">@if (rmc(); as r) { {{ r.min === r.max ? (r.min | mpNum: 1) : (r.min | mpNum: 1) + '–' + (r.max | mpNum: 1) }} SCU } @else { – }</span>
                    <p class="full small">{{ 'industry.wreck.basis.' + (rmc()?.basis ?? 'none') | translate }} <sc-data-age [version]="measured.gameVersion" [at]="measured.at" source="community" /></p></li>
                  <li data-basis="cm"><span class="main">{{ raw() ? nameOf(raw()!) : nameOf('cmat') }}</span><span class="num">–</span>
                    <p class="full small">{{ (raw() ? 'industry.wreck.cmRaw' : 'industry.wreck.cmAny') | translate }}</p></li>
                </ul>
              } @else { <p class="hint" data-state="start">{{ 'industry.wreck.hint' | translate }}</p> }
              <p class="foot">{{ 'industry.wreck.radiusNote' | translate }} <sc-data-age [version]="gearSvc.stand().version" [at]="gearSvc.stand().at" source="scc-web" /></p>
            }
            @default { <p class="hint" role="status" aria-busy="true" data-state="loading">{{ 'industry.wreck.loading' | translate }}</p> }
          }
        </section>

        <section class="sc-card sec" aria-labelledby="ik-o" data-block="order">
          <h2 id="ik-o" class="sec-h">{{ 'industry.wreck.order' | translate }}</h2>
          <ol class="steps">
            @for (s of steps; track s; let i = $index) {
              <li [class.done]="isDone(s)">
                <label class="check"><input type="checkbox" [checked]="isDone(s)" (change)="toggle(s, $any($event.target).checked)" [attr.data-step]="s" />
                  <span><b>{{ i + 1 }}. {{ 'industry.wreck.step.' + s + '.label' | translate }}</b><span class="small block">{{ 'industry.wreck.step.' + s + '.body' | translate }}</span></span></label>
              </li>
            }
          </ol>
          @if (isDone('frame') && !isDone('parts')) { <p class="small warn" role="status">{{ 'industry.wreck.partsLost' | translate }}</p> }
          <div class="acts">
            <button type="button" scAction tier="secondary" [disabled]="!notes().stepsDone.length" (click)="store.patch({ stepsDone: [] })" data-action="reset">{{ 'industry.wreck.reset' | translate }}</button>
            <a scAction tier="secondary" [routerLink]="runsLink">{{ 'industry.wreck.toRuns' | translate }}</a>
          </div>
          <p class="foot">{{ 'industry.wreck.orderNote' | translate }} <sc-data-age [version]="orderStand.gameVersion" [at]="orderStand.at" source="community" /></p>
        </section>
      </div>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    .steps { display: flex; flex-direction: column; gap: 4px; margin: 0; padding: 0; list-style: none; }
    .check { display: flex; align-items: flex-start; gap: 12px; min-height: 44px; padding: 8px 0; cursor: pointer; color: var(--sc-fg-1); }
    .check input { margin-top: 4px; }
    .check b { color: var(--sc-fg-0); font-weight: 600; }
    .block { display: block; }
    .done b { color: var(--sc-success); }
  `],
})
export class IndustryWreckComponent {
  protected readonly store = inject(IndustryNotesService);
  protected readonly gearSvc = inject(IndustryGearService);
  private readonly hangar = inject(HangarService);
  private readonly runs = inject(SalvageRunsService);

  protected readonly notes = this.store.notes;
  protected readonly steps = WRECK_STEPS;
  protected readonly measured = SALVAGE_STAND;
  protected readonly orderStand = ORDER_STAND;
  protected readonly runsLink = hqIndustry('runs');

  private readonly owned = computed(() => new Set(this.hangar.ships().filter((s) => s.status === 'owned').map((s) => s.shipClassName)));
  protected readonly wreckOptions = computed<readonly ScSelectOption[]>(() => (this.gearSvc.gear()?.wrecks ?? []).map((w) => ({ value: w.className, labelKey: '', label: w.name })));
  protected readonly wreck = computed(() => this.gearSvc.gear()?.wrecks.find((w) => w.className === this.notes().wreck) ?? null);
  protected readonly salvager = computed(() => this.gearSvc.gear()?.salvagers.find((s) => s.className === this.notes().salvager) ?? null);
  protected readonly verdict = computed(() => canFracture(this.wreck()?.radiusM ?? null, this.salvager()?.maxRadiusM ?? null));
  /** Own ships first, then who can, then the largest limit. A paint or reward variant with the same limit is the same answer. */
  protected readonly salvagers = computed(() =>
    (this.gearSvc.gear()?.salvagers ?? [])
      .filter((s, _, all) => this.owned().has(s.className) || s.className === this.notes().salvager || !all.some((o) => o.maxRadiusM === s.maxRadiusM && s.name.startsWith(`${o.name} `)))
      .map((s) => ({ ...s, owned: this.owned().has(s.className), verdict: canFracture(this.wreck()?.radiusM ?? null, s.maxRadiusM) }))
      .sort((a, b) => Number(b.owned) - Number(a.owned) || (a.verdict ? RANK[a.verdict] : 3) - (b.verdict ? RANK[b.verdict] : 3) || b.maxRadiusM - a.maxRadiusM || a.name.localeCompare(b.name)),
  );
  protected readonly salvagerOptions = computed<readonly ScSelectOption[]>(() => {
    const list = this.gearSvc.gear()?.salvagers ?? [];
    const entry = (group: 'own' | 'all') => (s: (typeof list)[number]): ScSelectOption => ({ value: s.className, labelKey: '', label: s.name, groupKey: `industry.ships.${group}` });
    return [...list.filter((s) => this.owned().has(s.className)).map(entry('own')), ...list.filter((s) => !this.owned().has(s.className)).map(entry('all'))];
  });
  protected readonly rmc = computed(() => (this.wreck() ? estimateRmc(this.wreck()!) : null));
  protected readonly raw = computed(() => rawMaterialOf(this.notes().salvager));
  /** What the reader's own runs brought per wreck of this type. */
  protected readonly own = computed(() => wreckStats(this.runs.runs()).find((s) => s.shipClass === this.notes().wreck) ?? null);

  constructor() {
    void this.gearSvc.load();
    void this.hangar.loadAll({ reuse: true });
    void this.runs.load();
  }

  protected nameOf(id: string): string {
    return materialById(id)?.name ?? id;
  }
  protected isDone(s: WreckStep): boolean {
    return this.notes().stepsDone.includes(s);
  }
  protected toggle(s: WreckStep, on: boolean): void {
    this.store.patch({ stepsDone: WRECK_STEPS.filter((x) => (x === s ? on : this.isDone(x))) });
  }
}
