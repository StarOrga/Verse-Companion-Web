import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { map } from 'rxjs';
import { BetaService } from '../../core/beta.service';
import { toErrorKey } from '../../core/describe-error';
import { MaterialPrice, WorkOrderPricesService } from '../../hq/mining/data/work-order-prices.service';
import { REFINERIES, bestRefineryFor, materialById, salePriceId } from '../../hq/mining/data/work-order-reference';
import { MiningNumberPipe, MiningRefNoteComponent, priceSource } from '../../hq/mining/mining.ui';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { CODEX_ROOT_CRUMB, NavOriginService, PageCrumb, originCrumb, withoutRepeats } from '../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { humanizeBlueprintName } from '../codex-format';
import { terminalRoute } from '../commodities/data/commodity-prices.util';
import { MaterialBlueprintsService } from './material-blueprints.service';
import { MaterialBlueprint, bonusLabel, materialOfParam, refinesAtAll, valueMeaningOf } from './material-page.util';

/** The parent crumb when the reader did not come from a page that counts as a parent (a direct link, a reload). */
export const REFINERY_CRUMB: PageCrumb = { labelKey: 'mining.ref.title', link: '/codex/refinery' };
/** How many blueprints the list shows before "show all" (an ore like Aslarite sits in 800+). */
export const BLUEPRINTS_SHOWN = 48;

type BpState = 'loading' | 'ready' | 'error';

/**
 * Codex > Raffinerie & Material > a material (`/codex/materials/:materialId`, concept round 9 r9-d-mining,
 * "Materialseiten ohne Fundorte bauen"): one page per material of the refinery reference with its value (the same
 * price the reference shows: live through the price proxy with its age, else the list price marked as such), its
 * best refinery (`bestRefineryFor`, the reference's own rule, with the bonus it rests on) and the blueprints of the
 * current Codex build that need it, each a real anchor to the blueprint page. No find location and no probability:
 * there is no source for them, and one line says so.
 */
@Component({
  selector: 'sc-codex-material',
  standalone: true,
  imports: [RouterLink, TranslatePipe, MiningNumberPipe, MiningRefNoteComponent, ScActionDirective, PageHeaderComponent, ScSkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let m = material();
    <sc-page-header
      [crumbs]="crumbs"
      [eyebrow]="'codex.materials.eyebrow' | translate"
      [title]="m ? m.name : ('codex.materials.notFoundTitle' | translate)"
      [subtitle]="m ? ('codex.materials.subtitle' | translate: { group: ('mining.ref.group.' + m.group | translate) }) : null"
      [rememberAs]="m?.name ?? null" />

    @if (!m) {
      <section class="sc-card sec" data-state="notfound">
        <p class="s-title">{{ 'codex.materials.notFoundTitle' | translate }}</p>
        <p class="hint">{{ 'codex.materials.notFoundBody' | translate }}</p>
        <a class="back" routerLink="/codex/refinery" data-out="to-reference">{{ 'codex.materials.toReference' | translate }}</a>
      </section>
    } @else {
      <div class="grid">
        <section class="sc-card sec" aria-labelledby="mat-value" data-block="value">
          <h2 id="mat-value" class="sec-h">{{ 'codex.materials.valueTitle' | translate }}</h2>
          @let p = price()!;
          @let ps = sourceOf(p);
          <p class="big" data-out="value">{{ p.price | mpNum }} <small>aUEC / {{ 'mining.unit.scu' | translate }}</small></p>
          <p class="line" data-out="meaning">
            @switch (meaning()) {
              @case ('refined') { {{ 'codex.materials.meaningRefined' | translate }} }
              @case ('raw') { {{ 'codex.materials.meaningRaw' | translate }} }
              @case ('product') { {{ 'codex.materials.meaningProduct' | translate: { product: productName() } }} }
            }
          </p>
          <p class="src" [class.ref]="p.source === 'reference'" data-out="price-source">
            {{ ps.key | translate: ps.params }}@if (p.source === 'reference' && m.priceMidpoint) { · {{ 'mining.ref.midpoint' | translate }} }
          </p>
          @if (p.source === 'live' && p.terminal) {
            @if (shell() && p.terminalId != null) {
              <!-- Beta shell only (r11-oq-material-links): the best sell place links to that terminal's shop page. -->
              <p class="line" data-out="terminal">{{ 'codex.materials.bestSellAt' | translate }} <a [routerLink]="shopRoute(p.terminalId)" data-out="shop-link">{{ p.terminal }}</a></p>
            } @else {
              <p class="line" data-out="terminal">{{ 'codex.materials.bestSell' | translate: { terminal: p.terminal } }}</p>
            }
          }
          @if (prices.state() === 'error') {
            <div class="perr" role="alert" data-state="price-error">
              <p class="hint">{{ 'codex.materials.priceError' | translate }} {{ (prices.error() ?? 'errors.generic') | translate }}</p>
              <button type="button" scAction tier="secondary" (click)="prices.load(true)" data-action="retry-prices">{{ 'errors.retry' | translate }}</button>
            </div>
          }
          <sc-mining-ref-note group="materialPrices" />
        </section>

        <section class="sc-card sec" aria-labelledby="mat-best" data-block="best">
          <h2 id="mat-best" class="sec-h">{{ 'codex.materials.bestTitle' | translate }}</h2>
          @if (!refinable()) {
            <p class="line muted" data-out="no-refine">{{ 'codex.materials.noRefine' | translate }}</p>
          } @else if (best(); as b) {
            <p class="big" data-out="best">{{ b.refinery.name }}</p>
            <p class="line">
              {{ 'codex.materials.bonus' | translate }} <b class="up" data-out="bonus">{{ bonus(b.bonus) }}</b>
              · {{ 'mining.ref.system.' + b.refinery.system | translate }}
            </p>
            <p class="hint">{{ 'codex.materials.bestRule' | translate: { n: refineryCount } }}</p>
          } @else {
            <p class="line muted" data-out="no-bonus">{{ 'codex.materials.noBonus' | translate }}</p>
          }
          <sc-mining-ref-note group="stationBonuses" />
        </section>
      </div>

      <section class="sc-card sec" aria-labelledby="mat-bp" data-block="blueprints">
        <h2 id="mat-bp" class="sec-h">
          {{ 'codex.materials.bpTitle' | translate }}
          @if (bpState() === 'ready' && blueprints().length) { <small>{{ blueprints().length }}</small> }
        </h2>
        @switch (bpState()) {
          @case ('loading') {
            <div aria-busy="true" data-state="bp-loading">
              <p class="hint">{{ 'codex.materials.bpLoading' | translate }}</p>
              <sc-skeleton h="28px" [lines]="4" gap="4px" />
            </div>
          }
          @case ('error') {
            <div class="perr" role="alert" data-state="bp-error">
              <p class="s-title">{{ 'codex.materials.bpError' | translate }}</p>
              <p class="hint">{{ (bpError() ?? 'errors.generic') | translate }}</p>
              <button type="button" scAction tier="secondary" (click)="loadBlueprints()" data-action="retry-blueprints">{{ 'errors.retry' | translate }}</button>
            </div>
          }
          @default {
            @if (blueprints().length === 0) {
              <p class="line muted" data-state="bp-none">{{ 'codex.materials.bpNone' | translate }}</p>
            } @else {
              <ul class="bps" data-out="blueprints">
                @for (b of shownBlueprints(); track b.className) {
                  <li><a class="bp" [routerLink]="['/codex', 'blueprint', b.className]" data-out="blueprint-link">{{ b.name || humanize(b.className) }}</a></li>
                }
              </ul>
              @if (blueprints().length > shownBlueprints().length) {
                <button type="button" scAction tier="secondary" class="more" (click)="showAll.set(true)" data-action="show-all">
                  {{ 'codex.materials.bpShowAll' | translate: { n: blueprints().length } }}
                </button>
              }
            }
          }
        }
      </section>

      <p class="hint loc" data-out="no-locations">{{ 'codex.materials.noLocations' | translate }}</p>
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    sc-page-header { display: block; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-top: 16px; }
    .sec { display: flex; flex-direction: column; gap: 8px; padding: 16px 20px; min-width: 0; }
    .grid + .sec { margin-top: 16px; }
    .sec-h { display: flex; align-items: baseline; gap: 8px; margin: 0 0 4px; font-family: var(--sc-font-display); font-size: 1.0625rem; color: var(--sc-fg-0); font-weight: 600; }
    .sec-h small { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    p { margin: 0; }
    .big { color: var(--sc-fg-0); font-size: 1.125rem; font-weight: 600; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
    .big small { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .line { color: var(--sc-fg-1); }
    .line a { color: var(--sc-accent); }
    .s-title { color: var(--sc-fg-0); font-weight: 600; }
    .src { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    /* ds-ok: the list's fallback price carries the same dashed "from the list" underline as on the refinery reference. */
    .src.ref { text-decoration: underline dashed var(--sc-border); text-underline-offset: 3px; }
    .hint { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .muted { color: var(--sc-fg-2); }
    .up { color: var(--sc-success); font-weight: 600; }
    .perr { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; }
    .back { color: var(--sc-accent); }
    .bps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 4px 16px; }
    .bps li { min-width: 0; }
    .bp { display: block; padding: 4px 0; color: var(--sc-accent); text-decoration: none; overflow-wrap: anywhere; }
    .bp:hover { text-decoration: underline; }
    .more { align-self: flex-start; margin-top: 4px; }
    .loc { margin-top: 16px; }
    @media (max-width: 720px) {
      .grid { grid-template-columns: minmax(0, 1fr); gap: 12px; margin-top: 12px; }
      .sec { padding: 12px 16px; }
      .grid + .sec { margin-top: 12px; }
      .bps { grid-template-columns: minmax(0, 1fr); }
      .bp { padding: 8px 0; }
    }
  `],
})
export class MaterialPageComponent {
  protected readonly prices = inject(WorkOrderPricesService);
  private readonly bpService = inject(MaterialBlueprintsService);
  /** The beta shell: the shop link of the best sell place is a beta-view addition (r11-oq-material-links). */
  protected readonly shell = inject(BetaService).isEnabled('shell');
  protected readonly shopRoute = terminalRoute;

  /** Codex › where the reader came from (the refinery reference by default) › this material (the title). */
  protected readonly crumbs = withoutRepeats([CODEX_ROOT_CRUMB, originCrumb(inject(NavOriginService), REFINERY_CRUMB) ?? REFINERY_CRUMB]);
  protected readonly refineryCount = REFINERIES.length;

  protected readonly material = toSignal(inject(ActivatedRoute).paramMap.pipe(map((p) => materialOfParam(p.get('materialId')))), {
    initialValue: null,
  });
  protected readonly price = computed<MaterialPrice | null>(() => {
    const m = this.material();
    return m ? this.prices.priceOf(salePriceId(m.id)) : null;
  });
  protected readonly meaning = computed(() => {
    const m = this.material();
    return m ? valueMeaningOf(m) : 'raw';
  });
  protected readonly productName = computed(() => {
    const into = this.material()?.refinesInto;
    return (into && materialById(into)?.name) || '';
  });
  protected readonly refinable = computed(() => {
    const m = this.material();
    return !!m && refinesAtAll(m);
  });
  protected readonly best = computed(() => {
    const m = this.material();
    return m ? bestRefineryFor(m.id) : null;
  });

  protected readonly bpState = signal<BpState>('loading');
  protected readonly bpError = signal<string | null>(null);
  protected readonly blueprints = signal<readonly MaterialBlueprint[]>([]);
  protected readonly showAll = signal(false);
  protected readonly shownBlueprints = computed(() => (this.showAll() ? this.blueprints() : this.blueprints().slice(0, BLUEPRINTS_SHOWN)));

  constructor() {
    void this.prices.load();
    effect(() => {
      const m = this.material();
      if (m) untracked(() => void this.loadBlueprints());
    });
  }

  protected async loadBlueprints(): Promise<void> {
    const m = this.material();
    if (!m) return;
    this.bpState.set('loading');
    this.bpError.set(null);
    this.showAll.set(false);
    try {
      const rows = await this.bpService.blueprintsNeeding(m.id);
      if (this.material()?.id !== m.id) return;
      this.blueprints.set(rows);
      this.bpState.set('ready');
    } catch (err) {
      if (this.material()?.id !== m.id) return;
      this.bpError.set(toErrorKey('codex', 'loadMaterialBlueprints', err, { material: m.id }));
      this.bpState.set('error');
    }
  }

  protected sourceOf(p: MaterialPrice) {
    // While the live prices load, a list price says so instead of reading as the final source (as on the reference).
    if (p.source === 'reference' && this.prices.state() === 'loading') return { key: 'mining.price.loading', params: {} };
    return priceSource(p);
  }
  protected bonus(v: number): string {
    return bonusLabel(v);
  }
  protected humanize(className: string): string {
    return humanizeBlueprintName(className);
  }
}
