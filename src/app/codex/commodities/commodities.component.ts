import { Location, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal, input } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { MiningNumberPipe } from '../../hq/mining/mining.ui';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { CODEX_ROOT_CRUMB } from '../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScSkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { mirrorQueryParams } from '../codex-url-state';
import { CommodityTerminalComponent } from './commodity-terminal.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { CommodityPricesService } from './data/commodity-prices.service';
import { priceOutliers } from './data/price-outliers';
import {
  BestOffer,
  COMMODITY_SORTS,
  CommoditySort,
  FRESH_MS,
  SortDir,
  ageLabel,
  bestOffers,
  defaultDir,
  isFresh,
  normName,
  sortRows,
  systemsOf,
} from './data/commodity-prices.util';

/**
 * Codex > Warenpreise (`/codex/commodities`, concept round 9 r9-d-table): every tradeable commodity with its
 * cheapest place to buy and its best-paying place to sell, each price with its age. Filters (system, only fresh
 * prices, name) and the sort live in the query string like the other Codex lists (`mirrorQueryParams`), so a
 * shared link, a reload or Back lands on the same table. Prices: UEX community data through our price proxy.
 */
@Component({
  selector: 'sc-commodities',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, MiningNumberPipe, ScActionDirective, PageHeaderComponent, ScSelectComponent, ScSkeletonComponent, ScTooltipDirective, CommodityTerminalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      [level]="headingLevel()"
      [crumbs]="crumbs"
      [eyebrow]="'codex.commodities.eyebrow' | translate"
      [title]="'codex.commodities.title' | translate"
      [subtitle]="'codex.commodities.subtitle' | translate"
      [rememberAs]="'codex.commodities.title' | translate">
      <a phAside class="to-routes" routerLink="/codex/trade-routes" data-link="trade-routes">{{ 'codex.commodities.toRoutes' | translate }} ›</a>
    </sc-page-header>

    <section class="sc-card sec" aria-labelledby="cm-table" data-block="table">
      <h2 id="cm-table" class="sc-sr-only">{{ 'codex.commodities.title' | translate }}</h2>
      <div class="filters" role="group" [attr.aria-label]="'codex.commodities.filtersAria' | translate">
        <label class="field grow">
          <span class="f-label">{{ 'codex.commodities.search' | translate }}</span>
          <input class="sc-input" type="search" [value]="q()" (input)="setQuery($any($event.target).value)"
                 [attr.placeholder]="'codex.commodities.searchPlaceholder' | translate" data-filter="q" />
        </label>
        <div class="field">
          <span class="f-label">{{ 'codex.commodities.system' | translate }}</span>
          <sc-select [options]="systemOptions()" [value]="system()" placeholderKey="codex.commodities.allSystems"
                     [disabled]="prices.coverage() === 'partial'"
                     [ariaLabel]="'codex.commodities.system' | translate" (valueChange)="setSystem($event)" data-filter="system" />
        </div>
        <div class="field">
          <span class="f-label">{{ 'codex.commodities.sortBy' | translate }}</span>
          <div class="sort-row">
            <sc-select [options]="sortOptions" [value]="sort()" [allowEmpty]="false"
                       [ariaLabel]="'codex.commodities.sortBy' | translate" (valueChange)="setSort($any($event ?? 'name'))" data-filter="sort" />
            <!-- The direction next to the picker: on phones the column headers (which flip it) are hidden. -->
            @let dirKey = dir() === 'asc' ? 'codex.commodities.dirToDesc' : 'codex.commodities.dirToAsc';
            <button type="button" scAction tier="tertiary" data-filter="dir" [attr.data-dir]="dir()" (click)="flipDir()"
                    [attr.aria-label]="dirKey | translate" [scTooltip]="dirKey | translate" scTooltipTier="label">
              @if (dir() === 'asc') {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
              } @else {
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6" /></svg>
              }
            </button>
          </div>
        </div>
        <label class="field check">
          <input type="checkbox" [checked]="fresh()" (change)="setFresh($any($event.target).checked)" data-filter="fresh" />
          <span>{{ 'codex.commodities.freshOnly' | translate: { h: freshHours } }}</span>
        </label>
      </div>
      @if (prices.coverage() === 'partial' && prices.state() === 'ready') {
        <p class="hint" data-state="partial">{{ 'codex.commodities.partial' | translate }}</p>
        @if (prices.missing() > 0) {
          <div class="miss" role="status" data-state="missing">
            <p class="hint">{{ 'codex.commodities.missingSome' | translate: { n: prices.missing() } }}</p>
            <button type="button" scAction tier="secondary" (click)="retry()" data-action="retry-missing">{{ 'errors.retry' | translate }}</button>
          </div>
        }
      }

      @switch (prices.state()) {
        @case ('error') {
          <div class="state" role="alert" data-state="error">
            <p class="s-title">{{ 'codex.commodities.error' | translate }}</p>
            <p class="hint">{{ (prices.error() ?? 'errors.generic') | translate }}</p>
            <button type="button" scAction tier="secondary" (click)="retry()" data-action="retry">{{ 'errors.retry' | translate }}</button>
          </div>
        }
        @case ('ready') {
          @if (rows().length === 0) {
            <div class="state" data-state="empty">
              <p class="s-title">{{ 'codex.commodities.emptyTitle' | translate }}</p>
              <p class="hint">{{ 'codex.commodities.emptyBody' | translate }}</p>
              @if (hasFilters()) {
                <button type="button" scAction tier="secondary" (click)="resetFilters()" data-action="reset">{{ 'codex.commodities.reset' | translate }}</button>
              }
            </div>
          } @else {
            <p class="count" aria-live="polite" data-out="count">{{ 'codex.commodities.count' | translate: { n: rows().length } }}</p>
            <div class="sc-table-scroll">
              <table data-out="table">
                <thead><tr>
                  @for (c of columns; track c.sort) {
                    <th scope="col" [class.num]="c.sort !== 'name'" [attr.aria-sort]="sort() === c.sort ? (dir() === 'asc' ? 'ascending' : 'descending') : null">
                      <button type="button" class="sort" [class.on]="sort() === c.sort" (click)="toggleSort(c.sort)" [attr.data-sort]="c.sort">
                        {{ c.labelKey | translate }}
                        <span class="arrow" aria-hidden="true">{{ sort() === c.sort ? (dir() === 'asc' ? '▲' : '▼') : '' }}</span>
                      </button>
                    </th>
                  }
                </tr></thead>
                <tbody>
                  @for (r of rows(); track r.commodityId) {
                    <tr [attr.data-commodity]="r.commodityId">
                      <th scope="row">{{ r.commodity }}</th>
                      <td class="num">
                        <span class="cell-label" data-out="cell-label">{{ 'codex.commodities.col.buy' | translate }}</span>
                        <ng-container *ngTemplateOutlet="offer; context: { $implicit: r.buy, side: 'buy', id: r.commodityId }" />
                      </td>
                      <td class="num">
                        <span class="cell-label" data-out="cell-label">{{ 'codex.commodities.col.sell' | translate }}</span>
                        <ng-container *ngTemplateOutlet="offer; context: { $implicit: r.sell, side: 'sell', id: r.commodityId }" />
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
        @default {
          <div class="state" aria-busy="true" data-state="loading">
            <p class="hint">
              @if (prices.progress(); as p) { {{ 'codex.commodities.loadingN' | translate: { done: p.done, of: p.of } }} }
              @else { {{ 'codex.commodities.loading' | translate }} }
            </p>
            <sc-skeleton h="36px" [lines]="6" gap="4px" />
          </div>
        }
      }
      <p class="attr">{{ 'codex.commodities.source' | translate }} <a href="https://uexcorp.space" target="_blank" rel="noopener noreferrer">uexcorp.space</a></p>
    </section>

    <ng-template #offer let-o let-side="side" let-id="id">
      @if (o) {
        <span class="offer" [attr.data-side]="side">
          <span class="price-row">
            @if (outliers().has(side, id, o.terminalId)) {
              <span class="outlier" tabindex="0" [scTooltip]="'codex.commodities.outlier.tip' | translate" data-out="outlier">{{ 'codex.commodities.outlier.tag' | translate }}</span>
            }
            <b class="price">{{ o.price | mpNum }} <small>aUEC</small></b>
          </span>
          <span class="where"><sc-commodity-terminal [terminalId]="o.terminalId" [name]="o.terminal" />@if (placeOf(o); as pl) { <span class="pl"> · {{ pl }}</span> }</span>
          @let a = age(o);
          <span class="age" [class.stale]="!isFreshOffer(o)" data-out="age">{{ a.key | translate: a.params }}</span>
        </span>
      } @else {
        <!-- With "nur frische Preise" on, an empty cell only means no FRESH price: an old one may exist. -->
        <span class="muted" [attr.data-side]="side">{{ (fresh()
          ? (side === 'buy' ? 'codex.commodities.noFreshBuy' : 'codex.commodities.noFreshSell')
          : (side === 'buy' ? 'codex.commodities.noBuy' : 'codex.commodities.noSell')) | translate }}</span>
      }
    </ng-template>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    sc-page-header { display: block; }
    .to-routes { color: var(--sc-accent); text-decoration: none; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .to-routes:hover { text-decoration: underline; }
    .to-routes:focus-visible { outline: 1px solid transparent; border-radius: 2px; box-shadow: var(--sc-focus-ring); }
    .sec { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; margin-top: 16px; min-width: 0; }
    .filters { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; min-width: 0; }
    .field { display: flex; flex-direction: column; gap: 4px; min-width: 160px; }
    .field.grow { flex: 1 1 220px; }
    .field.check { flex-direction: row; align-items: center; gap: 8px; min-height: 36px; min-width: 0; cursor: pointer; color: var(--sc-fg-1); }
    .sort-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .sort-row sc-select { flex: 1 1 auto; min-width: 0; }
    .f-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .state { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 12px 0; }
    .state p { margin: 0; }
    .miss { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
    .state sc-skeleton { align-self: stretch; }
    .s-title { color: var(--sc-fg-0); font-weight: 600; }
    .hint, .count, .attr { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .attr a { color: var(--sc-accent); }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); vertical-align: top; }
    thead th { white-space: nowrap; padding-top: 4px; padding-bottom: 4px; }
    tbody th { color: var(--sc-fg-0); font-weight: 600; min-width: 120px; }
    td { color: var(--sc-fg-1); min-width: 160px; }
    .num { text-align: right; }
    /* ds-ok: column sort control, a bare header button (not an action, like a tab); keyboard ring from the token. */
    .sort {
      display: inline-flex; align-items: center; gap: 4px; min-height: 32px; padding: 0 4px; border: 0; border-radius: 2px;
      background: none; cursor: pointer; color: var(--sc-fg-2); font: inherit; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor));
      text-transform: uppercase; letter-spacing: 0.06em;
    }
    .sort:hover, .sort.on { color: var(--sc-fg-0); }
    .sort:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .arrow { display: inline-block; width: 12px; color: var(--sc-accent); }
    .offer { display: inline-flex; flex-direction: column; align-items: flex-end; gap: 2px; max-width: 280px; }
    .price { color: var(--sc-fg-0); font-weight: 600; }
    .price-row { display: inline-flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px 8px; }
    /* ds-new: possible-outlier tag of a UEX price (r11-oq-uex-outliers), a warning-tone pill; same look on the route cards. */
    .outlier {
      padding: 0 8px; border: 1px solid color-mix(in srgb, var(--sc-warning) 50%, transparent); border-radius: 999px;
      color: var(--sc-warning); background: color-mix(in srgb, var(--sc-warning) 10%, transparent);
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-weight: 400; line-height: 22px; white-space: nowrap; cursor: help;
    }
    .outlier:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .price small, .where, .age, .muted { font-weight: 400; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .where { text-align: right; overflow-wrap: anywhere; }
    .age.stale { color: var(--sc-warning); }
    @media (max-width: 720px) {
      .sec { padding: 12px 8px; }
      .filters, .hint, .count, .attr { padding-inline: 8px; }
      .field { min-width: 0; flex: 1 1 140px; }
    }
    .cell-label { display: none; }
    /*
     * Phones (r11-oq-phone-table): one stacked block per commodity instead of three columns, like the route
     * cards: the name, then buy price, place and age, then sell price, place and age. The column headers are
     * visually hidden (the "Sortieren nach" picker above sorts), each cell names its side. From 768px (tablet)
     * up the table stays.
     */
    @media (max-width: 767px) {
      table, tbody, tr, tbody th, td { display: block; }
      thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      tr { display: flex; flex-direction: column; gap: 8px; padding: 12px 8px; border-bottom: 1px solid var(--sc-border); }
      tbody th, td { min-width: 0; padding: 0; border: 0; text-align: left; overflow-wrap: anywhere; }
      .num { text-align: left; }
      .cell-label {
        display: block; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor));
        text-transform: uppercase; letter-spacing: 0.04em;
      }
      .offer { display: flex; align-items: flex-start; max-width: none; }
      .price-row { justify-content: flex-start; }
      .where { text-align: left; }
    }
  `],
})
export class CommoditiesComponent {
  /** 2 when the tool is the lower part of /codex (admin feedback #477): the landing above owns the <h1>. */
  readonly headingLevel = input<1 | 2>(1);
  protected readonly prices = inject(CommodityPricesService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);

  protected readonly crumbs = [CODEX_ROOT_CRUMB];
  protected readonly freshHours = Math.round(FRESH_MS / 3_600_000);
  protected readonly columns: readonly { sort: CommoditySort; labelKey: string }[] = [
    { sort: 'name', labelKey: 'codex.commodities.col.name' },
    { sort: 'buy', labelKey: 'codex.commodities.col.buy' },
    { sort: 'sell', labelKey: 'codex.commodities.col.sell' },
  ];
  protected readonly sortOptions: readonly ScSelectOption[] = COMMODITY_SORTS.map((s) => ({ value: s, labelKey: `codex.commodities.sort.${s}` }));

  protected readonly q = signal('');
  protected readonly system = signal<string | null>(null);
  protected readonly fresh = signal(false);
  protected readonly sort = signal<CommoditySort>('name');
  protected readonly dir = signal<SortDir>('asc');
  /** Re-read once a minute so the ages and the fresh filter follow the clock. */
  private readonly now = signal(Date.now());

  protected readonly systemOptions = computed<ScSelectOption[]>(() => {
    const names = systemsOf(this.prices.prices());
    const chosen = this.system();
    // A system from a shared link that the current data does not name stays selectable (the table is then empty).
    if (chosen && !names.includes(chosen)) names.push(chosen);
    return names.map((s) => ({ value: s, labelKey: '', label: s }));
  });
  /** Possible outliers over every reported price (not the filtered view), so the median sees all reports. */
  protected readonly outliers = computed(() => priceOutliers(this.prices.prices()));
  protected readonly hasFilters = computed(() => !!this.q().trim() || !!this.system() || this.fresh());
  protected readonly rows = computed(() => {
    const now = this.now();
    const partial = this.prices.coverage() === 'partial';
    const term = normName(this.q());
    const all = bestOffers(this.prices.prices(), { system: partial ? null : this.system(), freshOnly: this.fresh(), now });
    const hit = term ? all.filter((r) => normName(r.commodity).includes(term)) : all;
    return sortRows(hit, this.sort(), this.dir(), now);
  });

  constructor() {
    this.readUrl();
    void this.prices.load();
    const timer = setInterval(() => this.now.set(Date.now()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected setQuery(v: string): void {
    this.q.set(v);
    this.writeUrl();
  }
  protected setSystem(v: string | null): void {
    this.system.set(v || null);
    this.writeUrl();
  }
  protected setFresh(on: boolean): void {
    this.fresh.set(on);
    this.writeUrl();
  }
  protected setSort(s: CommoditySort): void {
    if (!COMMODITY_SORTS.includes(s)) return;
    this.sort.set(s);
    this.dir.set(defaultDir(s));
    this.writeUrl();
  }
  /** The direction button next to the sort picker: flips the current sort, kept in the URL like a header click. */
  protected flipDir(): void {
    this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    this.writeUrl();
  }
  /** A header click: a new column starts in its natural direction, the same column flips. */
  protected toggleSort(s: CommoditySort): void {
    if (this.sort() === s) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(s);
      this.dir.set(defaultDir(s));
    }
    this.writeUrl();
  }
  protected resetFilters(): void {
    this.q.set('');
    this.system.set(null);
    this.fresh.set(false);
    this.writeUrl();
  }
  protected retry(): void {
    void this.prices.load(true);
  }

  protected placeOf(o: BestOffer): string | null {
    const parts = [o.place, o.system].filter((p): p is string => !!p && !o.terminal.includes(p));
    return parts.length ? parts.join(' · ') : null;
  }
  protected age(o: BestOffer) {
    return ageLabel(o.updatedAt, this.now());
  }
  protected isFreshOffer(o: BestOffer): boolean {
    return isFresh(o.updatedAt, this.now());
  }

  private readUrl(): void {
    const q = this.route.snapshot.queryParamMap;
    this.q.set(q.get('q') ?? '');
    this.system.set(q.get('system') || null);
    this.fresh.set(q.get('fresh') === '1');
    const s = q.get('sort') as CommoditySort | null;
    if (s && COMMODITY_SORTS.includes(s)) this.sort.set(s);
    const d = q.get('dir');
    this.dir.set(d === 'asc' || d === 'desc' ? d : defaultDir(this.sort()));
  }

  /** Only what differs from the default is written, so the plain page keeps a plain URL. */
  private writeUrl(): void {
    const sort = this.sort();
    mirrorQueryParams(this.router, this.route, this.location, {
      q: this.q().trim() || null,
      system: this.system(),
      fresh: this.fresh() ? '1' : null,
      sort: sort === 'name' ? null : sort,
      dir: this.dir() === defaultDir(sort) ? null : this.dir(),
    });
  }
}
