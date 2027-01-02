import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { materialRoute } from '../../codex/materials/material-page.util';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { DataAgeComponent } from '../../shared/data-age/data-age.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { hqIndustry } from '../hq-routes';
import { MATERIALS, materialById } from '../mining/data/work-order-reference';
import { MINING_SECTION_STYLES, MiningNumberPipe } from '../mining/mining.ui';
import { RatedPlace, rankPlaces, sharesAt } from './data/find';
import { IndustryNotesService } from './data/industry-notes.service';
import { ORE_FACTS, oreFacts } from './data/industry-tables';
import { MiningPlacesService } from './data/mining-places.service';
import { INDUSTRY_STYLES, IndustryFrameComponent, typed } from './industry.ui';

const FIRST = 6;

/** The ores and gems that can be mined, as select entries under their kind. */
export const ORE_OPTIONS: readonly ScSelectOption[] = (['ship', 'roc', 'fps'] as const).flatMap((kind) =>
  MATERIALS.filter((m) => oreFacts(m.id)?.kind === kind).map((m) => ({ value: m.id, labelKey: '', label: m.name, groupKey: `mining.kind.${kind}` })),
);

/**
 * HQ > Mining > Find: where the wanted material stands, best chance first, and the question turned round: what stands
 * at the place the reader is at. Game data of the current patch, published by the Star Citizen Wiki API.
 */
@Component({
  selector: 'sc-industry-find',
  standalone: true,
  imports: [RouterLink, TranslatePipe, DataAgeComponent, IndustryFrameComponent, MiningNumberPipe, ScActionDirective, ScSelectComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-industry-frame activity="mining" step="find">
      <div class="stack">
        <section class="sc-card sec" aria-labelledby="if-what" data-block="ask">
          <h2 id="if-what" class="sec-h">{{ 'industry.find.title' | translate }}</h2>
          <div class="fields">
            <div class="field">
              <span class="f-label">{{ 'industry.material' | translate }}</span>
              <sc-select [options]="ores" [value]="notes().material" [allowEmpty]="false" [filterable]="true" [ariaLabel]="'industry.material' | translate"
                (valueChange)="store.patch({ material: $event! })" data-in="material" />
            </div>
            <label class="field narrow">
              <span class="f-label" scTooltipTier="info" [scTooltip]="'industry.find.qualityTip' | translate">{{ 'industry.find.quality' | translate }}</span>
              <input class="sc-input" type="number" inputmode="numeric" min="1" max="1000" step="50" [value]="notes().minQuality ?? ''"
                [attr.placeholder]="'industry.find.qualityAny' | translate" (input)="store.patch({ minQuality: num($any($event.target).value, 1, 1000) })" data-in="quality" />
            </label>
            <div class="field narrow">
              <span class="f-label">{{ 'industry.find.system' | translate }}</span>
              <sc-select [options]="systemOptions()" [value]="notes().system" placeholderKey="industry.find.systemAny" [ariaLabel]="'industry.find.system' | translate"
                (valueChange)="store.patch({ system: $event })" data-in="system" />
            </div>
          </div>
          @if (facts(); as f) {
            <p class="line small" data-out="facts">
              {{ 'industry.find.signal' | translate: { n: (f.signal | mpNum) } }} · {{ 'industry.find.cluster' | translate: { min: f.cluster[0], max: f.cluster[1] } }}
              · {{ 'industry.find.resistance' | translate: { n: (f.resistance | mpNum) } }}
              · <a class="lnk" [routerLink]="materialLink()">{{ 'industry.find.toCodex' | translate }} ›</a>
            </p>
          }
        </section>

        <section class="sc-card sec" aria-labelledby="if-where" data-block="places">
          <h2 id="if-where" class="sec-h">{{ 'industry.find.where' | translate: { name: name() } }}</h2>
          @switch (places.state()) {
            @case ('error') {
              <div class="state error" role="alert" data-state="error">
                <p class="s-title">{{ 'industry.find.error' | translate }}</p>
                <p class="hint">{{ (places.error() ?? 'errors.generic') | translate }}</p>
                <button type="button" scAction tier="secondary" (click)="places.load()" data-action="retry">{{ 'errors.retry' | translate }}</button>
              </div>
            }
            @case ('ready') {
              @if (ranked().length) {
                <p class="hint">{{ 'industry.find.rule' | translate }}</p>
                <ol class="list" data-list="places">
                  @for (p of shown(); track p.names[0] + p.system + p.setting; let i = $index) {
                    <li [attr.data-place]="p.names[0]">
                      <span class="rank" aria-hidden="true">{{ i + 1 }}</span>
                      <span class="main">{{ p.names.join(', ') }}</span>
                      <span class="tag">{{ p.parent ? p.parent + ' · ' + p.system : p.system }}</span>
                      <span class="tag">{{ 'industry.setting.' + p.setting | translate }}</span>
                      <span class="full bar" aria-hidden="true"><i [style.inline-size.%]="p.rel * 100"></i></span>
                      <p class="full small">
                        {{ 'industry.find.share' | translate: { n: (p.share * 100 | mpNum: 1) } }}
                        · {{ 'industry.find.content' | translate: { min: (p.rocks[0].content.min | mpNum), max: (p.rocks[0].content.max | mpNum) } }}
                        @if (p.rocks[0].content.bestQuality; as q) { · {{ 'industry.find.best' | translate: { n: q } }} }
                        @if (!p.rocks[0].main) { · {{ 'industry.find.inside' | translate: { name: nameOf(p.rocks[0].of) } }} }
                        @if (p.areas.length) { · {{ 'industry.find.areas' | translate: { names: p.areas.join(', ') } }} }
                      </p>
                    </li>
                  }
                </ol>
                @if (ranked().length > shown().length) {
                  <button type="button" scAction tier="secondary" (click)="all.set(true)" data-action="more">{{ 'industry.find.more' | translate: { n: ranked().length - shown().length } }}</button>
                }
              } @else {
                <p class="hint" data-state="empty">{{ (notes().minQuality || notes().system ? 'industry.find.noneFiltered' : 'industry.find.none') | translate }}</p>
              }
            }
            @default { <p class="hint" role="status" aria-busy="true" data-state="loading">{{ 'industry.find.loading' | translate }}</p> }
          }
        </section>

        @if (places.state() === 'ready') {
          <section class="sc-card sec" aria-labelledby="if-here" data-block="here">
            <h2 id="if-here" class="sec-h">{{ 'industry.here.title' | translate }}</h2>
            <div class="fields">
              <div class="field">
                <span class="f-label">{{ 'industry.here.place' | translate }}</span>
                <sc-select [options]="placeSelect()" [value]="notes().place" placeholderKey="industry.here.any" [filterable]="true" [ariaLabel]="'industry.here.place' | translate"
                  (valueChange)="store.patch({ place: $event })" data-in="place" />
              </div>
            </div>
            @if (here(); as rows) {
              <ul class="list" data-list="here">
                @for (r of rows; track r.id) {
                  <li><span class="main">{{ r.name }}</span><span class="num">{{ 'industry.find.share' | translate: { n: (r.share * 100 | mpNum: 1) } }}</span></li>
                } @empty { <li class="hint">{{ 'industry.here.none' | translate }}</li> }
              </ul>
            } @else { <p class="hint">{{ 'industry.here.hint' | translate }}</p> }
            <div class="acts"><a scAction tier="secondary" [routerLink]="rockLink">{{ 'industry.find.toRock' | translate }}</a></div>
          </section>
          @if (places.stand(); as s) { <p class="foot"><sc-data-age [version]="s.gameVersion" [at]="s.at" source="sc-wiki" explain /></p> }
        }
        <p class="foot">{{ 'industry.wikiCredit' | translate }} <a href="https://api.star-citizen.wiki" target="_blank" rel="noopener noreferrer">api.star-citizen.wiki</a></p>
      </div>
    </sc-industry-frame>
  `,
  styles: [MINING_SECTION_STYLES, INDUSTRY_STYLES, `
    /* ds-ok: rank badge like the one of the trade routes, a 24px round number mark. */
    .rank { display: inline-grid; place-items: center; min-width: 24px; height: 24px; border-radius: 999px; color: var(--sc-accent); font-weight: 600;
      background: color-mix(in srgb, var(--sc-accent) 16%, transparent); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    /* ds-ok: 4px bar, a non-text mark of the chance against the best place. */
    .bar { height: 4px; border-radius: 2px; background: var(--sc-bg-2); overflow: hidden; }
    .bar i { display: block; height: 100%; background: var(--sc-accent); }
  `],
})
export class IndustryFindComponent {
  protected readonly store = inject(IndustryNotesService);
  protected readonly places = inject(MiningPlacesService);
  protected readonly notes = this.store.notes;
  protected readonly ores = ORE_OPTIONS;
  protected readonly rockLink = hqIndustry('rock');
  protected readonly num = typed;
  protected readonly all = signal(false);

  protected readonly name = computed(() => this.nameOf(this.notes().material));
  protected readonly materialLink = computed(() => materialRoute(this.notes().material));
  protected readonly facts = computed(() => {
    const f = oreFacts(this.notes().material);
    const live = this.places.signals()?.[this.notes().material];
    return f ? { signal: live?.signal ?? f.signal, cluster: live?.cluster ?? f.cluster, resistance: (this.places.materials()[f.id]?.resistance ?? f.resistance) * 100 } : null;
  });
  protected readonly systemOptions = computed<ScSelectOption[]>(() => this.places.systems().map((s) => ({ value: s, labelKey: '', label: s })));
  protected readonly placeSelect = computed<ScSelectOption[]>(() =>
    this.places.options().map((o) => ({ value: o.key, labelKey: '', label: `${o.name} · ${o.parent && o.parent !== o.name ? `${o.parent}, ` : ''}${o.system}` })),
  );
  protected readonly ranked = computed<readonly RatedPlace[]>(() => {
    const n = this.notes();
    return rankPlaces(this.places.materials()[n.material], { minQuality: n.minQuality, system: n.system });
  });
  protected readonly shown = computed(() => (this.all() ? this.ranked() : this.ranked().slice(0, FIRST)));
  /** What stands at the chosen place, most frequent first; null without a place. */
  protected readonly here = computed(() => {
    const shares = sharesAt(this.places.materials(), this.notes().place);
    return shares ? ORE_FACTS.filter((o) => shares[o.id]).map((o) => ({ id: o.id, name: this.nameOf(o.id), share: shares[o.id] })).sort((a, b) => b.share - a.share) : null;
  });

  constructor() {
    void this.places.load();
  }

  protected nameOf(id: string): string {
    return materialById(id)?.name ?? id;
  }
}
