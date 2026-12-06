import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { toErrorKey } from '../../core/describe-error';
import { MiningNumberPipe } from '../../hq/mining/mining.ui';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { CODEX_ROOT_CRUMB, NavOriginService, PageCrumb, originCrumb, withoutRepeats } from '../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { CommodityPricesService } from '../commodities/data/commodity-prices.service';
import { ageLabel, isFresh, pricesAtTerminal } from '../commodities/data/commodity-prices.util';
import { ShopCatalogService } from './data/shop-catalog.service';
import { ShopOffer, ShopTerminal, commodityTableLink, parseTerminalId, placeLine } from './data/shop.util';

type MetaState = 'loading' | 'ready' | 'error';

/** The parent crumb when the reader did not come from the price table (a direct link, an item page's shop). */
const PRICES_CRUMB: PageCrumb = { labelKey: 'codex.commodities.title', link: '/codex/commodities' };

/**
 * Codex > Warenpreise > a shop or terminal (`/codex/shops/:terminalId`, concept round 9 r9-d-shops): everything it
 * buys and sells according to UEX, each price with its age. Commodities come from the shared price list
 * (`CommodityPricesService`), items and ships from `ShopCatalogService`; stock figures appear only where a UEX
 * report names them (C-07), never estimated. Linked from every terminal of the commodity table and from the shops
 * an item's buy view names.
 */
@Component({
  selector: 'sc-codex-shop',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, MiningNumberPipe, ScActionDirective, PageHeaderComponent, ScSkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      [crumbs]="crumbs"
      [eyebrow]="'codex.shops.eyebrow' | translate"
      [title]="name() || ('codex.shops.unnamed' | translate)"
      [subtitle]="subtitle()"
      [rememberAs]="name()" />

    @switch (pageState()) {
      @case ('loading') {
        <section class="sc-card sec state" aria-busy="true" data-state="loading">
          <p class="hint">{{ 'codex.shops.loading' | translate }}</p>
          <sc-skeleton h="36px" [lines]="6" gap="4px" />
        </section>
      }
      @case ('error') {
        <section class="sc-card sec state" role="alert" data-state="error">
          <p class="s-title">{{ 'codex.shops.error' | translate }}</p>
          <p class="hint">{{ metaError() ?? 'errors.generic' | translate }}</p>
          <button type="button" scAction tier="secondary" (click)="retry()" data-action="retry">{{ 'errors.retry' | translate }}</button>
        </section>
      }
      @case ('notfound') {
        <section class="sc-card sec state" data-state="notfound">
          <p class="s-title">{{ 'codex.shops.notFoundTitle' | translate }}</p>
          <p class="hint">{{ 'codex.shops.notFoundBody' | translate }}</p>
          <a class="back" routerLink="/codex/commodities" data-out="to-table">{{ 'codex.shops.toTable' | translate }}</a>
        </section>
      }
      @default {
        <ng-container *ngTemplateOutlet="offers" />
        @if (prices.state() === 'loading' || prices.state() === 'idle') {
          <section class="sc-card sec state" aria-busy="true" data-state="commodities-loading">
            <p class="hint">
              @if (prices.progress(); as p) { {{ 'codex.commodities.loadingN' | translate: { done: p.done, of: p.of } }} }
              @else { {{ 'codex.commodities.loading' | translate }} }
            </p>
            <sc-skeleton h="36px" [lines]="3" gap="4px" />
          </section>
        } @else if (prices.state() === 'error') {
          <section class="sc-card sec state" role="alert" data-state="commodities-error">
            <p class="s-title">{{ 'codex.shops.commoditiesError' | translate }}</p>
            <p class="hint">{{ prices.error() ?? 'errors.generic' | translate }}</p>
            <button type="button" scAction tier="secondary" (click)="retryCommodities()" data-action="retry-commodities">{{ 'errors.retry' | translate }}</button>
          </section>
        } @else if (commodities().length) {
          <section class="sc-card sec" aria-labelledby="shop-commodities" data-block="commodities">
            <h2 id="shop-commodities">{{ 'codex.shops.secCommodities' | translate }} <span class="n">{{ commodities().length }}</span></h2>
            <div class="sc-table-scroll">
              <table data-out="commodities">
                <thead><tr>
                  <th scope="col">{{ 'codex.shops.colCommodity' | translate }}</th>
                  <th scope="col" class="num">{{ 'codex.shops.colBuy' | translate }}</th>
                  <th scope="col" class="num">{{ 'codex.shops.colSell' | translate }}</th>
                </tr></thead>
                <tbody>
                  @for (c of commodities(); track c.commodityId) {
                    @let to = tableLink(c.commodity);
                    <tr [attr.data-commodity]="c.commodityId">
                      <th scope="row">
                        <a class="name" [routerLink]="to.link" [queryParams]="to.queryParams" data-out="commodity-link">{{ c.commodity }}</a>
                        <ng-container *ngTemplateOutlet="age; context: { $implicit: c.updatedAt }" />
                      </th>
                      <td class="num" data-side="buy">
                        @if (c.buy !== null) {
                          <b class="price">{{ c.buy | mpNum }} <small>aUEC</small></b>
                          @if (c.scuBuy !== null) { <span class="stock" data-out="stock-buy">{{ 'codex.shops.stockBuy' | translate: { n: (c.scuBuy | mpNum) } }}</span> }
                        } @else { <span class="muted">{{ 'codex.shops.notSold' | translate }}</span> }
                      </td>
                      <td class="num" data-side="sell">
                        @if (c.sell !== null) {
                          <b class="price">{{ c.sell | mpNum }} <small>aUEC</small></b>
                          @if (c.scuSell !== null) { <span class="stock" data-out="stock-sell">{{ 'codex.shops.stockSell' | translate: { n: (c.scuSell | mpNum) } }}</span> }
                        } @else { <span class="muted">{{ 'codex.shops.notBought' | translate }}</span> }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }

        <!-- Items and ships come before the commodities: they arrive in one request, the commodity prices (per
             commodity against the proxy deployed today) can take long and only fill commodity terminals. -->
        <ng-template #offers>
        @if (metaState() === 'error') {
          <section class="sc-card sec state" role="alert" data-state="offers-error">
            <p class="s-title">{{ 'codex.shops.offersError' | translate }}</p>
            <p class="hint">{{ metaError() ?? 'errors.generic' | translate }}</p>
            <button type="button" scAction tier="secondary" (click)="retryOffers()" data-action="retry-offers">{{ 'errors.retry' | translate }}</button>
          </section>
        }
        @for (g of offerGroups(); track g.kind) {
          <section class="sc-card sec" [attr.aria-labelledby]="'shop-' + g.kind" [attr.data-block]="g.kind">
            <h2 [id]="'shop-' + g.kind">{{ g.titleKey | translate }} <span class="n">{{ g.rows.length }}</span></h2>
            <div class="sc-table-scroll">
              <table [attr.data-out]="g.kind">
                <thead><tr>
                  <th scope="col">{{ g.colKey | translate }}</th>
                  <th scope="col" class="num">{{ 'codex.shops.colBuy' | translate }}</th>
                  @if (g.kind === 'item') { <th scope="col" class="num">{{ 'codex.shops.colSell' | translate }}</th> }
                </tr></thead>
                <tbody>
                  @for (o of g.rows; track o.id) {
                    <tr>
                      <th scope="row">
                        <span class="name">{{ o.name }}</span>
                        <ng-container *ngTemplateOutlet="age; context: { $implicit: o.updatedAt }" />
                      </th>
                      <td class="num">
                        @if (o.buy !== null) { <b class="price">{{ o.buy | mpNum }} <small>aUEC</small></b> }
                        @else { <span class="muted">{{ 'codex.shops.notSold' | translate }}</span> }
                      </td>
                      @if (g.kind === 'item') {
                        <td class="num">
                          @if (o.sell !== null) { <b class="price">{{ o.sell | mpNum }} <small>aUEC</small></b> }
                          @else { <span class="muted">{{ 'codex.shops.notBought' | translate }}</span> }
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>
        }
        </ng-template>

        @if (isEmpty()) {
          <section class="sc-card sec state" data-state="empty">
            <p class="s-title">{{ 'codex.shops.emptyTitle' | translate }}</p>
            <p class="hint">{{ 'codex.shops.emptyBody' | translate }}</p>
          </section>
        }
        <p class="attr">{{ 'codex.shops.source' | translate }} <a href="https://uexcorp.space" target="_blank" rel="noopener noreferrer">uexcorp.space</a></p>
      }
    }

    <ng-template #age let-at>
      @let a = ageOf(at);
      <span class="age" [class.stale]="!fresh(at)" data-out="age">{{ a.key | translate: a.params }}</span>
    </ng-template>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    sc-page-header { display: block; }
    .sec { display: flex; flex-direction: column; gap: 12px; padding: 16px 20px; margin-top: 16px; min-width: 0; }
    .sec h2 { margin: 0; font-size: 16px; color: var(--sc-fg-0); }
    .n { color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .state { align-items: flex-start; gap: 8px; }
    .state p { margin: 0; }
    .state sc-skeleton { align-self: stretch; }
    .s-title { color: var(--sc-fg-0); font-weight: 600; }
    .hint, .attr { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .attr { margin-top: 16px; }
    .attr a, .back, a.name { color: var(--sc-accent); }
    .sc-table-scroll { max-width: 100%; min-width: 0; }
    table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
    th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--sc-border); vertical-align: top; }
    thead th { white-space: nowrap; color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); text-transform: uppercase; letter-spacing: 0.06em; }
    tbody th { font-weight: 600; min-width: 140px; }
    tbody th .name { display: block; hyphens: auto; overflow-wrap: break-word; }
    a.name { text-decoration: none; }
    a.name:hover { text-decoration: underline; }
    td { color: var(--sc-fg-1); min-width: 112px; }
    .num { text-align: right; }
    .price { display: block; color: var(--sc-fg-0); font-weight: 600; }
    .price small, .stock, .age, .muted { font-weight: 400; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .stock, .age { display: block; }
    .age.stale { color: var(--sc-warning); }
    @media (max-width: 720px) {
      .sec { padding: 12px 8px; }
      .sec h2, .hint, .attr, .state { padding-inline: 8px; }
      th, td { padding: 8px 4px; }
      td { min-width: 88px; }
      tbody th { min-width: 96px; }
      thead th { letter-spacing: 0.02em; }
    }
    /* Three columns fit a 360px phone; at 320px the table scrolls inside its box (.sc-table-scroll). */
    @media (max-width: 400px) {
      td { min-width: 80px; }
      tbody th { min-width: 88px; }
    }
  `],
})
export class ShopComponent {
  protected readonly prices = inject(CommodityPricesService);
  private readonly catalog = inject(ShopCatalogService);

  protected readonly terminalId = parseTerminalId(inject(ActivatedRoute).snapshot.paramMap.get('terminalId'));
  /** Codex › the price table the reader came from (with its filters) or the plain table › this shop (the title). */
  protected readonly crumbs = withoutRepeats([CODEX_ROOT_CRUMB, originCrumb(inject(NavOriginService), PRICES_CRUMB) ?? PRICES_CRUMB]);

  protected readonly metaState = signal<MetaState>('loading');
  protected readonly metaError = signal<string | null>(null);
  private readonly terminal = signal<ShopTerminal | null>(null);
  private readonly offers = signal<readonly ShopOffer[]>([]);
  /** Re-read once a minute so the ages follow the clock. */
  private readonly now = signal(Date.now());

  protected readonly commodities = computed(() => (this.terminalId === null ? [] : pricesAtTerminal(this.prices.prices(), this.terminalId)));
  protected readonly name = computed(() => this.terminal()?.name || this.commodities()[0]?.terminal || '');
  protected readonly subtitle = computed(() => {
    const t = this.terminal();
    const c = this.commodities()[0];
    return placeLine(this.name(), t?.place ?? c?.place ?? null, t?.system ?? c?.system ?? null);
  });
  protected readonly offerGroups = computed(() => {
    const all = this.offers();
    return [
      { kind: 'item' as const, titleKey: 'codex.shops.secItems', colKey: 'codex.shops.colItem', rows: all.filter((o) => o.kind === 'item') },
      { kind: 'vehicle' as const, titleKey: 'codex.shops.secVehicles', colKey: 'codex.shops.colVehicle', rows: all.filter((o) => o.kind === 'vehicle') },
    ].filter((g) => g.rows.length > 0);
  });
  private readonly commoditiesSettled = computed(() => this.prices.state() === 'ready' || this.prices.state() === 'error');

  protected readonly pageState = computed<'loading' | 'error' | 'notfound' | 'ready'>(() => {
    if (this.terminalId === null) return 'notfound';
    const meta = this.metaState();
    const known = !!this.terminal() || this.commodities().length > 0;
    if (meta === 'error' && this.prices.state() === 'error') return 'error';
    if (known) return 'ready';
    if (meta === 'loading' || !this.commoditiesSettled()) return 'loading';
    // UEX's terminal list does not name it and no commodity price does either.
    return meta === 'ready' ? 'notfound' : 'ready';
  });
  protected readonly isEmpty = computed(
    () => this.metaState() === 'ready' && this.prices.state() === 'ready' && this.commodities().length === 0 && this.offers().length === 0,
  );

  constructor() {
    if (this.terminalId !== null) {
      void this.prices.load();
      void this.loadMeta();
    }
    const timer = setInterval(() => this.now.set(Date.now()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected retry(): void {
    this.retryCommodities();
    this.retryOffers();
  }
  protected retryCommodities(): void {
    void this.prices.load(true);
  }
  protected retryOffers(): void {
    void this.loadMeta();
  }

  protected tableLink(commodity: string) {
    return commodityTableLink(commodity);
  }
  protected ageOf(at: string | null) {
    return ageLabel(at, this.now());
  }
  protected fresh(at: string | null): boolean {
    return isFresh(at, this.now());
  }

  private async loadMeta(): Promise<void> {
    const id = this.terminalId;
    if (id === null) return;
    this.metaState.set('loading');
    this.metaError.set(null);
    try {
      const [terminal, offers] = await Promise.all([this.catalog.terminal(id), this.catalog.offers(id)]);
      this.terminal.set(terminal);
      this.offers.set(offers);
      this.metaState.set('ready');
    } catch (err) {
      this.metaError.set(toErrorKey('codex', 'loadShop', err));
      this.metaState.set('error');
    }
  }
}
