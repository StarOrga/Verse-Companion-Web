import { Location, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, computed, effect, inject, signal, untracked, viewChild, input } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { AnalyticsService } from '../../core/analytics.service';
import { logWarn } from '../../core/log';
import { HangarService } from '../../hangar/hangar.service';
import { MiningNumberPipe } from '../../hq/mining/mining.ui';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { CODEX_ROOT_CRUMB } from '../../shared/page-header/nav-origin.service';
import { PageHeaderComponent } from '../../shared/page-header/page-header.component';
import { ScSelectComponent, ScSelectOption } from '../../shared/sc-select.component';
import { ScSkeletonComponent } from '../../shared/skeleton/skeleton.component';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { CodexService } from '../codex.service';
import { mirrorQueryParams } from '../codex-url-state';
import { CommodityPricesService } from '../commodities/data/commodity-prices.service';
import { FRESH_MS, ageLabel, terminalRoute } from '../commodities/data/commodity-prices.util';
import {
  TRADE_SORTS,
  TradeQuery,
  TradeRoute,
  TradeSort,
  TradeStop,
  findRoutes,
  parseStart,
  positiveNumber,
  returnCargo,
  startPlace,
  startPlaces,
} from './trade-routes.util';

interface ShipChoice {
  readonly classNameSlug: string;
  readonly name: string;
  readonly scu: number;
  /** On the wish list, not owned. */
  readonly wish: boolean;
}

const PAGE = 12;
const TRACK_DEBOUNCE_MS = 1500;

/**
 * Codex > Handelsrouten (`/codex/trade-routes`, concept round 10, design "Routenkarten"): the best buy → sell
 * pairs for a ship's cargo space, an optional start place and a budget. One card per pair, the top three large;
 * each names what capped its load, both price ages and a coarse nearness (no flight time: the app has none).
 * Prices come from the same service and cache as the price table. Inputs live in the query string, so a shared
 * link lands on the same list; every change recalculates (no button).
 */
@Component({
  selector: 'sc-trade-routes',
  standalone: true,
  imports: [NgTemplateOutlet, RouterLink, TranslatePipe, MiningNumberPipe, ScActionDirective, PageHeaderComponent, ScSelectComponent, ScSkeletonComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-page-header
      [level]="headingLevel()"
      [crumbs]="crumbs"
      [eyebrow]="'codex.tradeRoutes.eyebrow' | translate"
      [title]="'codex.tradeRoutes.title' | translate"
      [subtitle]="'codex.tradeRoutes.subtitle' | translate"
      [rememberAs]="'codex.tradeRoutes.title' | translate">
      <a phAside class="lnk" routerLink="/codex/commodities" data-link="commodities">{{ 'codex.tradeRoutes.toTable' | translate }} ›</a>
    </sc-page-header>

    <section class="sc-card sec ask" role="group" [attr.aria-label]="'codex.tradeRoutes.inputsAria' | translate" data-block="inputs">
      <div class="fields">
        @if (ships().length) {
          <div class="field">
            <span class="f-label">{{ 'codex.tradeRoutes.ship' | translate }}</span>
            <sc-select [options]="shipOptions()" [value]="ship()" placeholderKey="codex.tradeRoutes.scu"
                       [ariaLabel]="'codex.tradeRoutes.ship' | translate" (valueChange)="pickShip($event)" data-in="ship" />
          </div>
        }
        <label class="field narrow">
          <span class="f-label">{{ 'codex.tradeRoutes.scu' | translate }}</span>
          <input #scuIn class="sc-input" type="number" inputmode="numeric" min="1" step="1" [value]="scu() ?? ''"
                 (input)="setScu($any($event.target).value)" [attr.placeholder]="'codex.tradeRoutes.scuPlaceholder' | translate" data-in="scu" />
        </label>
        <div class="field">
          <span class="f-label" [scTooltip]="'codex.tradeRoutes.placeTip' | translate">{{ 'codex.tradeRoutes.start' | translate }}</span>
          <sc-select [options]="startOptions()" [value]="startKey()" placeholderKey="codex.tradeRoutes.startAny" [filterable]="true"
                     [disabled]="prices.coverage() === 'partial'"
                     [ariaLabel]="'codex.tradeRoutes.start' | translate" (valueChange)="setStart($event)" data-in="start" />
        </div>
        <label class="field narrow">
          <span class="f-label">{{ 'codex.tradeRoutes.budget' | translate }}</span>
          <input #budgetIn class="sc-input" type="number" inputmode="numeric" min="1" step="1000" [value]="budget() ?? ''"
                 (input)="setBudget($any($event.target).value)" [attr.placeholder]="'codex.tradeRoutes.budgetPlaceholder' | translate" data-in="budget" />
        </label>
        <div class="field">
          <span class="f-label">{{ 'codex.tradeRoutes.sortBy' | translate }}</span>
          <sc-select [options]="sortOptions" [value]="sort()" [allowEmpty]="false"
                     [ariaLabel]="'codex.tradeRoutes.sortBy' | translate" (valueChange)="setSort($event)" data-in="sort" />
        </div>
      </div>
      @if (signedIn() && hangarLoaded() && !ships().length) {
        <p class="hint" data-state="no-ships">{{ 'codex.tradeRoutes.noShips' | translate }}</p>
      }
      <div class="switches">
        <label class="check"><input type="checkbox" role="switch" [checked]="fresh()" (change)="setFresh($any($event.target).checked)" data-in="fresh" />
          <span>{{ 'codex.tradeRoutes.freshOnly' | translate: { h: freshHours } }}</span></label>
        <label class="check"><input type="checkbox" role="switch" [checked]="same()" [disabled]="prices.coverage() === 'partial'" (change)="setSame($any($event.target).checked)" data-in="same" />
          <span>{{ 'codex.tradeRoutes.sameSystem' | translate }}</span></label>
        <label class="check"><input type="checkbox" role="switch" [checked]="back()" [disabled]="prices.coverage() === 'partial'" (change)="setBack($any($event.target).checked)" data-in="back" />
          <span>{{ 'codex.tradeRoutes.returnCargo' | translate }}</span></label>
      </div>
      @if (prices.coverage() === 'partial' && prices.state() === 'ready') {
        <p class="hint" data-state="partial">{{ 'codex.tradeRoutes.partial' | translate }}</p>
      }
    </section>

    <section class="sec res" aria-labelledby="tr-res" data-block="results">
      <h2 id="tr-res" class="sc-sr-only">{{ 'codex.tradeRoutes.title' | translate }}</h2>
      @switch (prices.state()) {
        @case ('error') {
          <div class="sc-card state" role="alert" data-state="error">
            <p class="s-title">{{ 'codex.commodities.error' | translate }}</p>
            <p class="hint">{{ (prices.error() ?? 'errors.generic') | translate }}</p>
            <button type="button" scAction tier="secondary" (click)="retry()" data-action="retry">{{ 'errors.retry' | translate }}</button>
          </div>
        }
        @case ('ready') {
          @if (!query()) {
            <div class="sc-card state" data-state="start"><p class="hint">{{ 'codex.tradeRoutes.startHint' | translate }}</p></div>
          } @else if (result(); as res) {
            @if (res.empty) {
              <div class="sc-card state" data-state="empty" [attr.data-reason]="res.empty">
                <p class="s-title">{{ 'codex.tradeRoutes.empty.title' | translate }}</p>
                <p class="hint">{{ 'codex.tradeRoutes.empty.' + res.empty | translate }}</p>
                @switch (res.empty) {
                  @case ('budget') { <button type="button" scAction tier="secondary" (click)="focusBudget()" data-action="budget">{{ 'codex.tradeRoutes.action.budget' | translate }}</button> }
                  @case ('fresh') { <button type="button" scAction tier="secondary" (click)="setFresh(false)" data-action="fresh">{{ 'codex.tradeRoutes.action.fresh' | translate }}</button> }
                  @case ('system') { <button type="button" scAction tier="secondary" (click)="setSame(false)" data-action="system">{{ 'codex.tradeRoutes.action.system' | translate }}</button> }
                  @case ('start') { <button type="button" scAction tier="secondary" (click)="setStart(null)" data-action="start">{{ 'codex.tradeRoutes.action.start' | translate }}</button> }
                }
              </div>
            } @else {
              <p class="count" aria-live="polite" data-out="count">{{ 'codex.tradeRoutes.count' | translate: { shown: shown().length, n: res.routes.length, sort: ('codex.tradeRoutes.sort.' + sort() | translate) } }}</p>
              <div class="top">
                @for (r of shown().slice(0, 3); track key(r); let i = $index) {
                  <ng-container *ngTemplateOutlet="card; context: { $implicit: r, rank: i + 1, big: true }" />
                }
              </div>
              @if (shown().length > 3) {
                <ol class="rows">
                  @for (r of shown().slice(3); track key(r); let i = $index) {
                    <li><ng-container *ngTemplateOutlet="card; context: { $implicit: r, rank: i + 4, big: false }" /></li>
                  }
                </ol>
              }
              @if (res.routes.length > shown().length) {
                <button type="button" scAction tier="secondary" class="more" (click)="limit.set(limit() + page)" data-action="more">
                  {{ 'codex.tradeRoutes.more' | translate: { n: min(page, res.routes.length - shown().length) } }}
                </button>
              }
            }
          }
        }
        @default {
          <div class="sc-card state" aria-busy="true" data-state="loading">
            <p class="hint">
              @if (prices.progress(); as p) { {{ 'codex.commodities.loadingN' | translate: { done: p.done, of: p.of } }} }
              @else { {{ 'codex.commodities.loading' | translate }} }
            </p>
            <sc-skeleton h="96px" [lines]="3" gap="8px" />
          </div>
        }
      }
      <p class="attr">{{ 'codex.commodities.source' | translate }} <a href="https://uexcorp.space" target="_blank" rel="noopener noreferrer">uexcorp.space</a></p>
    </section>

    <ng-template #card let-r let-rank="rank" let-big="big">
      <article class="sc-card card" [class.big]="big" [attr.data-route]="key(r)" [attr.data-cap]="r.cap" [attr.data-fresh]="r.fresh">
        <header class="c-head">
          <span class="rank" aria-hidden="true">{{ rank }}</span>
          <h3 class="ware">{{ r.commodity }}</h3>
          @if (r.outlier) {
            <span class="outlier" tabindex="0" [scTooltip]="'codex.commodities.outlier.tip' | translate" data-out="outlier">{{ 'codex.commodities.outlier.tag' | translate }}</span>
          }
          @if (prices.coverage() !== 'partial') {
            <span class="near" [attr.data-near]="r.near" [scTooltip]="'codex.tradeRoutes.nearHint' | translate">{{ 'codex.tradeRoutes.near.' + r.near | translate }}</span>
          }
        </header>
        <p class="sentence">
          {{ 'codex.tradeRoutes.buyAt' | translate }} <b>{{ where(r.buy) }}</b> {{ 'codex.tradeRoutes.for' | translate }} {{ r.buy.price | mpNum }}
          → {{ 'codex.tradeRoutes.sellAt' | translate }} <b>{{ where(r.sell) }}</b> {{ 'codex.tradeRoutes.for' | translate }} {{ r.sell.price | mpNum }}
          {{ 'codex.tradeRoutes.perScu' | translate }}
        </p>
        <p class="figure"><span class="plus">+{{ r.profit | mpNum }}</span>&nbsp;<small>{{ 'codex.tradeRoutes.perRun' | translate }}</small></p>
        <p class="line">
          {{ 'codex.tradeRoutes.load' | translate: { n: r.load, cap: ('codex.tradeRoutes.cap.' + r.cap | translate) } }}
          · {{ 'codex.tradeRoutes.investment' | translate: { n: (r.investment | mpNum) } }}
          · {{ 'codex.tradeRoutes.margin' | translate: { n: (r.marginPct | mpNum) } }}
          @if (r.fromStart) { · {{ 'codex.tradeRoutes.fromStart' | translate: { near: ('codex.tradeRoutes.near.' + r.fromStart | translate) } }} }
        </p>
        <p class="line">
          {{ 'codex.tradeRoutes.buyAge' | translate }} <ng-container *ngTemplateOutlet="age; context: { $implicit: r.buy }" />
          · {{ 'codex.tradeRoutes.sellAge' | translate }} <ng-container *ngTemplateOutlet="age; context: { $implicit: r.sell }" />
        </p>
        <p class="line check">{{ 'codex.tradeRoutes.check' | translate }}
          <a class="lnk" [routerLink]="shop(r.buy)" data-link="shop-buy">{{ r.buy.terminal }} ›</a>
          <a class="lnk" [routerLink]="shop(r.sell)" data-link="shop-sell">{{ r.sell.terminal }} ›</a>
        </p>
        @if (showBack()) {
          @let b = backOf(r);
          <div class="back" data-out="return">
            <span class="b-title">{{ 'codex.tradeRoutes.back.title' | translate }}</span>
            @if (b) {
              <p class="line">
                <b>{{ b.commodity }}</b> · {{ 'codex.tradeRoutes.buyAt' | translate }} {{ where(b.buy) }} → {{ 'codex.tradeRoutes.sellAt' | translate }} {{ where(b.sell) }}
                · <span class="plus">+{{ b.profit | mpNum }}</span> {{ 'codex.tradeRoutes.perRun' | translate }}
                · {{ 'codex.tradeRoutes.load' | translate: { n: b.load, cap: ('codex.tradeRoutes.cap.' + b.cap | translate) } }}
              </p>
              <p class="line">
                <ng-container *ngTemplateOutlet="age; context: { $implicit: b.buy }" /> · <ng-container *ngTemplateOutlet="age; context: { $implicit: b.sell }" />
                · <a class="lnk" [routerLink]="shop(b.buy)">{{ b.buy.terminal }} ›</a>&nbsp;<a class="lnk" [routerLink]="shop(b.sell)">{{ b.sell.terminal }} ›</a>
              </p>
            } @else {
              <p class="line">{{ 'codex.tradeRoutes.back.none' | translate }}</p>
            }
          </div>
        }
      </article>
    </ng-template>

    <ng-template #age let-s>
      @let a = ageOf(s);
      <span class="age" [class.stale]="!s.fresh" data-out="age">{{ a.key | translate: a.params }}@if (!s.fresh) { · {{ 'codex.tradeRoutes.stale' | translate }} }</span>
    </ng-template>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    sc-page-header { display: block; }
    .sec { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; min-width: 0; }
    .ask { padding: 16px 20px; }
    .fields { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; min-width: 0; }
    .field { display: flex; flex-direction: column; gap: 4px; min-width: 180px; flex: 1 1 180px; }
    .field.narrow { min-width: 120px; flex: 0 1 160px; }
    .f-label { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .switches { display: flex; flex-wrap: wrap; gap: 8px 20px; }
    .check { display: inline-flex; align-items: center; gap: 8px; min-height: 36px; cursor: pointer; color: var(--sc-fg-1); }
    .state { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 20px; }
    .state p { margin: 0; }
    .state sc-skeleton { align-self: stretch; }
    .s-title { color: var(--sc-fg-0); font-weight: 600; }
    .hint, .count, .attr { margin: 0; color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); max-width: var(--sc-measure); }
    .attr a, .lnk { color: var(--sc-accent); text-decoration: none; }
    .attr a:hover, .lnk:hover { text-decoration: underline; }
    .lnk:focus-visible { outline: 1px solid transparent; border-radius: 2px; box-shadow: var(--sc-focus-ring); }
    .top { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); gap: 12px; }
    .rows { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
    .card { display: flex; flex-direction: column; gap: 4px; padding: 12px 16px; min-width: 0; }
    .card.big { padding: 16px 20px; gap: 8px; }
    .card p { margin: 0; }
    .c-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    /* ds-ok: rank badge of a route card, a 24px round number mark (pill radius) like the mock's. */
    .rank {
      display: inline-grid; place-items: center; min-width: 24px; height: 24px; padding: 0 4px; border-radius: 999px;
      background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-accent); font-weight: 600;
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); font-variant-numeric: tabular-nums;
    }
    .ware { margin: 0; font-size: 1rem; color: var(--sc-fg-0); flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
    .card.big .ware { font-size: 1.125rem; }
    /* ds-new: nearness tag (same place / planet / star system / jump), a pill on the app's border token; StarUI has no tag yet. */
    .near {
      padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; color: var(--sc-fg-2);
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); line-height: 22px; white-space: nowrap;
    }
    .near[data-near='far'], .near[data-near='unknown'] { color: var(--sc-warning); border-color: color-mix(in srgb, var(--sc-warning) 50%, transparent); }
    /* ds-new: possible-outlier tag of a UEX price (r11-oq-uex-outliers), the nearness pill in the warning tone; same look in the price table. */
    .outlier {
      padding: 0 8px; border: 1px solid color-mix(in srgb, var(--sc-warning) 50%, transparent); border-radius: 999px;
      color: var(--sc-warning); background: color-mix(in srgb, var(--sc-warning) 10%, transparent);
      font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); line-height: 22px; white-space: nowrap; cursor: help;
    }
    .outlier:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .sentence { color: var(--sc-fg-1); overflow-wrap: anywhere; }
    .sentence b { color: var(--sc-fg-0); }
    .figure { font-variant-numeric: tabular-nums; }
    .plus { color: var(--sc-success, var(--sc-accent)); font-weight: 600; }
    .card.big .figure .plus { font-size: 1.5rem; }
    .figure small { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .line { color: var(--sc-fg-2); font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); overflow-wrap: anywhere; }
    .check { display: flex; flex-wrap: wrap; gap: 4px 12px; }
    .age.stale { color: var(--sc-warning); }
    .back { display: flex; flex-direction: column; gap: 4px; margin-top: 4px; padding-top: 8px; border-top: 1px dashed var(--sc-border); }
    .b-title { color: var(--sc-fg-1); font-weight: 600; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor)); }
    .more { align-self: flex-start; }
    @media (max-width: 720px) {
      .ask, .state { padding: 12px; }
      .field, .field.narrow { min-width: 0; flex: 1 1 140px; }
      .card, .card.big { padding: 12px; }
      .count, .attr { padding-inline: 4px; }
      /* The last line keeps the feedback launcher's corner free. */
      .attr { padding-inline-end: var(--sc-fab-clear-inline, 0px); }
    }
  `],
})
export class TradeRoutesComponent {
  /** 2 when the tool is the lower part of /codex (admin feedback #477): the landing above owns the <h1>. */
  readonly headingLevel = input<1 | 2>(1);
  protected readonly prices = inject(CommodityPricesService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthService);
  private readonly hangar = inject(HangarService);
  private readonly codex = inject(CodexService);
  private readonly analytics = inject(AnalyticsService);
  private readonly budgetIn = viewChild<ElementRef<HTMLInputElement>>('budgetIn');

  protected readonly crumbs = [CODEX_ROOT_CRUMB];
  protected readonly freshHours = Math.round(FRESH_MS / 3_600_000);
  protected readonly page = PAGE;
  protected readonly sortOptions: readonly ScSelectOption[] = TRADE_SORTS.map((s) => ({ value: s, labelKey: `codex.tradeRoutes.sort.${s}` }));

  protected readonly scu = signal<number | null>(null);
  protected readonly budget = signal<number | null>(null);
  protected readonly ship = signal<string | null>(null);
  protected readonly startKey = signal<string | null>(null);
  protected readonly fresh = signal(false);
  protected readonly same = signal(false);
  protected readonly back = signal(false);
  protected readonly sort = signal<TradeSort>('profit');
  protected readonly limit = signal(PAGE);
  protected readonly ships = signal<readonly ShipChoice[]>([]);
  protected readonly hangarLoaded = signal(false);
  protected readonly signedIn = computed(() => !!this.auth.user());
  /** Re-read once a minute so the ages and the fresh filter follow the clock. */
  private readonly now = signal(Date.now());
  /** True once the reader changed an input on this page (the analytics event is for changes, not for a link). */
  private changed = false;

  /**
   * Hangar ships, then wish list ships (r11-oq-wish-ships) under their own heading. The hangar group carries a
   * heading only when a wish list group follows; a list of owned ships alone needs none.
   */
  protected readonly shipOptions = computed<ScSelectOption[]>(() => {
    const ships = this.ships();
    const grouped = ships.some((s) => s.wish);
    return ships.map((s) => ({
      value: s.classNameSlug,
      labelKey: 'codex.tradeRoutes.shipOption',
      label: `${s.name} · ${s.scu} SCU`,
      groupKey: s.wish ? 'codex.tradeRoutes.shipGroup.wish' : grouped ? 'codex.tradeRoutes.shipGroup.hangar' : undefined,
    }));
  });
  protected readonly startOptions = computed<ScSelectOption[]>(() => {
    const list = startPlaces(this.prices.prices()).map((p) => ({ value: `${p.system}|${p.name}`, labelKey: '', label: `${p.name} · ${p.system}` }));
    const chosen = this.startKey();
    // A start from a shared link that the current data does not name stays selectable.
    if (chosen && !list.some((o) => o.value === chosen)) {
      const s = parseStart(chosen);
      if (s) list.push({ value: chosen, labelKey: '', label: `${s.name} · ${s.system}` });
    }
    return list;
  });

  protected readonly query = computed<TradeQuery | null>(() => {
    const scu = this.scu();
    const budget = this.budget();
    if (!scu || !budget) return null;
    const partial = this.prices.coverage() === 'partial';
    return {
      scu,
      budget,
      start: partial ? null : startPlace(parseStart(this.startKey())),
      freshOnly: this.fresh(),
      sameSystem: partial ? false : this.same(),
      sort: this.sort(),
      now: this.now(),
    };
  });
  protected readonly result = computed(() => {
    const q = this.query();
    return q && this.prices.state() === 'ready' ? findRoutes(this.prices.prices(), q) : null;
  });
  protected readonly shown = computed(() => (this.result()?.routes ?? []).slice(0, this.limit()));
  /**
   * The return cargo block: only with the switch on AND prices that carry places. The fallback prices have none,
   * so every card would read "no return cargo" although the data simply cannot tell (its switch is disabled too).
   */
  protected readonly showBack = computed(() => this.back() && this.prices.coverage() !== 'partial');
  /** Return cargo per shown card, only while the switch is on (one reversed search per card). */
  private readonly backs = computed(() => {
    const q = this.query();
    if (!this.showBack() || !q) return null;
    const prices = this.prices.prices();
    return new Map(this.shown().map((r) => [this.key(r), returnCargo(prices, r, q)]));
  });

  constructor() {
    this.readUrl();
    void this.prices.load();
    const destroy = inject(DestroyRef);
    const timer = setInterval(() => this.now.set(Date.now()), 60_000);
    destroy.onDestroy(() => clearInterval(timer));

    // Ships from the reader's hangar with a known cargo space; signed out or none → typed SCU only.
    effect(() => {
      if (!this.auth.user()) return;
      untracked(() => void this.loadShips());
    });

    // One debounced event per result set computed from changed inputs; no places, no amounts.
    let pending: ReturnType<typeof setTimeout> | null = null;
    destroy.onDestroy(() => pending && clearTimeout(pending));
    effect(() => {
      const res = this.result();
      if (!res) return;
      untracked(() => {
        if (!this.changed) return;
        if (pending) clearTimeout(pending);
        pending = setTimeout(() => {
          pending = null;
          this.analytics.track('codex:trade_route_search', {
            sort: this.sort(),
            fresh_only: this.fresh(),
            same_system: this.same(),
            return_cargo: this.back(),
            has_start: !!this.startKey(),
            has_ship: !!this.ship(),
            results: res.routes.length,
          });
        }, TRACK_DEBOUNCE_MS);
      });
    });
  }

  protected key(r: TradeRoute): string {
    return `${r.commodityId}:${r.buy.terminalId}:${r.sell.terminalId}`;
  }
  protected backOf(r: TradeRoute): TradeRoute | null {
    return this.backs()?.get(this.key(r)) ?? null;
  }
  protected where(s: TradeStop): string {
    return s.place && !s.terminal.includes(s.place) ? `${s.terminal} · ${s.place}` : s.terminal;
  }
  protected shop(s: TradeStop): string[] {
    return terminalRoute(s.terminalId);
  }
  protected ageOf(s: TradeStop) {
    return ageLabel(s.updatedAt, this.now());
  }
  protected min(a: number, b: number): number {
    return Math.min(a, b);
  }

  protected pickShip(v: string | null): void {
    const hit = this.ships().find((s) => s.classNameSlug === v) ?? null;
    this.ship.set(hit?.classNameSlug ?? null);
    if (hit) this.scu.set(hit.scu);
    this.touch();
  }
  protected setScu(raw: string): void {
    this.scu.set(positiveNumber(raw, 1e6));
    // A typed SCU is no longer the picked ship's.
    const ship = this.ships().find((s) => s.classNameSlug === this.ship());
    if (ship && ship.scu !== this.scu()) this.ship.set(null);
    this.touch();
  }
  protected setBudget(raw: string): void {
    this.budget.set(positiveNumber(raw));
    this.touch();
  }
  protected setStart(v: string | null): void {
    this.startKey.set(parseStart(v) ? v : null);
    this.touch();
  }
  protected setSort(v: string | null): void {
    if (!v || !(TRADE_SORTS as readonly string[]).includes(v)) return;
    this.sort.set(v as TradeSort);
    this.touch();
  }
  protected setFresh(on: boolean): void {
    this.fresh.set(on);
    this.touch();
  }
  protected setSame(on: boolean): void {
    this.same.set(on);
    this.touch();
  }
  protected setBack(on: boolean): void {
    this.back.set(on);
    this.analytics.track('codex:trade_route_return_toggle', { on });
    this.touch();
  }
  protected focusBudget(): void {
    const el = this.budgetIn()?.nativeElement;
    el?.focus();
    el?.select();
  }
  protected retry(): void {
    void this.prices.load(true);
  }

  private touch(): void {
    this.changed = true;
    this.limit.set(PAGE);
    this.writeUrl();
  }

  private async loadShips(): Promise<void> {
    try {
      await this.hangar.loadAll();
      // Owned ships first, so a ship that is both owned and wished is listed once, in the hangar group.
      // A wished ship the reader does not own is the hangar's own row with status 'wishlist' (search-wishlist.service).
      const all = [...this.hangar.ships()].sort((a, b) => Number(a.status === 'wishlist') - Number(b.status === 'wishlist'));
      const rows = await this.codex.getShipsByClassNames(all.map((s) => s.shipClassName), ['name', 'cargoScu']);
      const out: ShipChoice[] = [];
      for (const s of all) {
        const row = rows.get(s.shipClassName) ?? [...rows.values()].find((r) => r.classNameSlug.toLowerCase() === s.shipClassName.toLowerCase());
        const payload = (row?.payload ?? null) as { cargoScu?: unknown; name?: unknown } | null;
        const scu = typeof payload?.cargoScu === 'number' && payload.cargoScu > 0 ? Math.floor(payload.cargoScu) : null;
        if (!row || !scu || out.some((o) => o.classNameSlug === row.classNameSlug)) continue;
        const name = s.customName || row.nameLocalized || (typeof payload?.name === 'string' ? payload.name : row.classNameSlug);
        out.push({ classNameSlug: row.classNameSlug, name, scu, wish: s.status === 'wishlist' });
      }
      out.sort((a, b) => Number(a.wish) - Number(b.wish) || b.scu - a.scu || a.name.localeCompare(b.name));
      this.ships.set(out);
      // A ship from a shared link without a typed SCU fills it in.
      const picked = out.find((o) => o.classNameSlug === this.ship());
      if (picked && this.scu() === null) this.scu.set(picked.scu);
      if (this.ship() && !picked) this.ship.set(null);
    } catch (err) {
      // The hangar is a convenience here: without it the typed SCU still works.
      logWarn('codex', 'trade routes: hangar ships could not be read', { err });
    } finally {
      this.hangarLoaded.set(true);
    }
  }

  private readUrl(): void {
    const q = this.route.snapshot.queryParamMap;
    this.scu.set(positiveNumber(q.get('scu'), 1e6));
    this.budget.set(positiveNumber(q.get('budget')));
    this.ship.set(q.get('ship') || null);
    const from = q.get('from');
    this.startKey.set(parseStart(from) ? from : null);
    this.fresh.set(q.get('fresh') === '1');
    this.same.set(q.get('near') === '1');
    this.back.set(q.get('back') === '1');
    const s = q.get('sort');
    if (s && (TRADE_SORTS as readonly string[]).includes(s)) this.sort.set(s as TradeSort);
  }

  /** Only what differs from the default is written, so the plain page keeps a plain URL. */
  private writeUrl(): void {
    mirrorQueryParams(this.router, this.route, this.location, {
      ship: this.ship(),
      scu: this.scu() ? String(this.scu()) : null,
      budget: this.budget() ? String(this.budget()) : null,
      from: this.startKey(),
      fresh: this.fresh() ? '1' : null,
      near: this.same() ? '1' : null,
      back: this.back() ? '1' : null,
      sort: this.sort() === 'profit' ? null : this.sort(),
    });
  }
}
