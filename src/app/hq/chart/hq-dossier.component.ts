import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HQ_STOCK_PLACE_PARAM, HQ_STOCK_TAB_PARAM, hqMiningOrder, hqPage } from '../hq-routes';
import { formatDuration } from '../mining/data/work-order-payout';
import { placeLabel } from '../now/hq-live.util';
import { agoText } from '../start/hq-start-format';
import { worldAir, worldPoster } from '../world/hq-world.model';
import { HqChartService } from './hq-chart.service';
import { CHART_STYLES } from './hq-chart.styles';
import type { ChartPlace, StockRow } from './hq-chart-places';
import { HqPlacesService } from './hq-places.service';

/** Rows of a place before "+n more". */
const ITEMS = 12;

/**
 * The panel beside the star chart. Nothing selected: every place of the reader, what matters first. A place selected:
 * all the HQ knows about it at once - what lies there and how old that count is, what is to do there, what is being
 * refined - with the way into Storage already filtered to it.
 */
@Component({
  selector: 'sc-hq-dossier',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (places.selected(); as p) {
      <header class="top" [attr.data-dossier]="p.key">
        <i class="orb big" aria-hidden="true" [style.background]="poster(look(p))" [style.--_air]="air(look(p))"></i>
        <div class="who">
          <h2>{{ title(p) }}</h2>
          <p class="quiet">
            {{ p.sub }}@if (p.system && p.system !== p.sub) { · {{ p.system }} }
          </p>
        </div>
        <button type="button" scAction tier="tertiary" class="x" [attr.aria-label]="'hq.chart.all' | translate" (click)="backToList(p.key)">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </header>
      <div class="body scroll" tabindex="-1">
        @if (p.here) { <p class="tag live"><i></i>{{ (p.here === 'live' ? 'hq.now.anchor.label' : 'hq.now.anchor.lastSeen') | translate }}</p> }
        @if (!p.body && !p.site) { <p class="quiet">{{ 'hq.chart.off' | translate }}</p> }
        @if (p.stops.length) {
          <section>
            <h3>{{ 'hq.chart.todo' | translate }}</h3>
            <ol class="steps">
              @for (st of stepsOf(p); track $index) { <li><b class="step">{{ st.n }}</b><span><span class="quiet">{{ 'hq.step.kind.' + st.kind | translate }}</span> {{ st.label }}@if (st.qty !== null) { ×{{ st.qty }} }</span></li> }
            </ol>
          </section>
        }
        @if (p.refinery.length) {
          <section>
            <h3>{{ 'hq.chart.refining' | translate }}</h3>
            <ul class="rows">
              @for (r of p.refinery; track r.order.id) {
                <li><a class="row" [routerLink]="orderLink(r.order.id)"><span class="nm">{{ r.order.name }}</span><span class="num" [class.warn]="r.ready">{{ left(r) }}</span></a></li>
              }
            </ul>
          </section>
        }
        @if (p.items.length) {
          <section>
            <h3>{{ 'hq.chart.stored' | translate }} <span class="num">{{ p.items.length }}</span></h3>
            <ul class="rows">
              @for (r of p.items.slice(0, ITEMS); track $index) { <li class="row"><span class="nm">{{ r.name }}</span><span class="num">{{ qty(r) }}</span></li> }
            </ul>
            @if (p.items.length > ITEMS) { <p class="quiet">{{ 'hq.start.next.now.more' | translate: { n: p.items.length - ITEMS } }}</p> }
          </section>
        } @else if (!p.stops.length && !p.refinery.length) {
          <p class="quiet">{{ 'hq.chart.nothing' | translate }}</p>
        }
      </div>
      <footer>
        @if (p.takenAt) { <span class="quiet" [class.warn]="p.stale">{{ 'hq.chart.counted' | translate: { ago: ago(p.takenAt) } }}</span> }
        @if (p.location) { <a class="link" [routerLink]="storage.commands" [queryParams]="inStock(p.location)">{{ 'hq.chart.openStock' | translate }} ›</a> }
      </footer>
    } @else {
      <header class="top"><h2>{{ 'hq.chart.places' | translate }}</h2><span class="quiet num">{{ places.places().length || '' }}</span></header>
      @if (places.places().length || loose()) {
        <ul class="list scroll">
          @for (p of places.places(); track p.key) {
            <li>
              <button type="button" class="pick" [attr.data-pick]="p.key" (click)="openPlace(p.key)">
                <i class="orb" aria-hidden="true" [style.background]="poster(look(p))" [style.--_air]="air(look(p))"></i>
                <span class="who"><b>{{ title(p) }}</b><span class="quiet">{{ p.sub }}</span></span>
                <span class="facts">
                  @if (p.here) { <i class="dot" [class.live]="p.here === 'live'"></i><span class="sc-sr-only">{{ (p.here === 'live' ? 'hq.now.anchor.label' : 'hq.now.anchor.lastSeen') | translate }}</span> }
                  @if (p.stops.length) { <b class="step">{{ p.stops[0].n }}</b><span class="sc-sr-only">{{ 'hq.chart.stop' | translate: { n: p.stops[0].n } }}</span> }
                  @if (p.refinery.length) { <i class="ref" [class.done]="p.refinery[0].ready"></i><span class="sc-sr-only">{{ 'hq.chart.refining' | translate }}</span> }
                  <span class="num" [class.warn]="p.stale">{{ p.items.length || '' }}</span>
                </span>
              </button>
            </li>
          }
          @if (loose(); as n) {
            <li><a class="pick" data-unplaced [routerLink]="storage.commands" [queryParams]="inventory"><i class="orb none" aria-hidden="true"></i><span class="who"><b>{{ 'hq.chart.unplaced' | translate }}</b></span><span class="facts num">{{ n }}</span></a></li>
          }
        </ul>
      } @else if (inv.error(); as key) {
        <p class="quiet pad" role="status">{{ key | translate }}</p>
      } @else if (inv.loading()) {
        <p class="quiet pad" role="status">{{ 'hq.start.loading' | translate }}</p>
      } @else {
        <p class="quiet pad">{{ 'hq.chart.noPlaces' | translate }}</p>
      }
    }
  `,
  styles: [
    CHART_STYLES,
    `
      :host { display: flex; flex-direction: column; min-height: 0; }
      .top { display: flex; align-items: center; gap: var(--sc-space-3, 12px); padding: var(--sc-space-4, 16px) var(--sc-space-4, 16px) var(--sc-space-2, 8px); }
      .top > .quiet { margin-left: auto; }
      .who { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
      .who b, .who .quiet { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.9375rem; }
      .who .quiet { font-size: 0.8125rem; }
      .big { width: 44px; height: 44px; }
      .body { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; gap: var(--sc-space-4, 16px); padding: var(--sc-space-2, 8px) var(--sc-space-4, 16px) var(--sc-space-4, 16px); }
      .body section { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); }
      .tag { display: flex; align-items: center; gap: var(--sc-space-2, 8px); color: var(--sc-fg-1); font-size: 0.875rem; }
      .tag i, .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--sc-fg-2); }
      .tag.live i, .dot.live { background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }
      .steps li { display: flex; align-items: center; gap: var(--sc-space-2, 8px); padding: 4px 0; font-size: 0.9375rem; overflow-wrap: anywhere; }
      .row { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sc-space-3, 12px); padding: 6px 0; border-top: 1px solid color-mix(in srgb, var(--sc-accent) 9%, transparent); color: var(--sc-fg-1); font-size: 0.9375rem; text-decoration: none; }
      li:first-child > .row, li.row:first-child { border-top: 0; }
      a.row:hover .nm { color: var(--sc-accent); }
      .row .nm { min-width: 0; overflow-wrap: anywhere; }
      .row .num { flex: none; color: var(--sc-fg-0); }
      .row .num.warn { color: var(--sc-warning); }
      footer { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-3, 12px); min-height: 44px; padding: 0 var(--sc-space-4, 16px); border-top: 1px solid color-mix(in srgb, var(--sc-accent) 12%, transparent); }
      footer .link { margin-left: auto; }
      footer:empty { display: none; }
      .list { flex: 1 1 auto; min-height: 0; padding: 0 var(--sc-space-2, 8px) var(--sc-space-2, 8px); }
      .pick { display: flex; align-items: center; gap: var(--sc-space-3, 12px); width: 100%; min-height: 48px; box-sizing: border-box; padding: 4px var(--sc-space-2, 8px); border: 0; border-radius: 4px; background: none; color: var(--sc-fg-0); font: inherit; text-align: left; text-decoration: none; cursor: pointer; transition: background-color 140ms ease; }
      .pick:hover { background: color-mix(in srgb, var(--sc-accent) 10%, transparent); }
      .pick:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring-inset); }
      .none { box-sizing: border-box; border: 1px dashed var(--sc-fg-2); }
      .facts { display: flex; align-items: center; gap: var(--sc-space-2, 8px); color: var(--sc-fg-1); }
      .facts .num { min-width: 1.5em; text-align: right; }
      .step { display: grid; place-items: center; min-width: 20px; height: 20px; border-radius: 999px; background: var(--sc-accent); color: var(--surface-canvas); font: 700 0.8125rem / 1 var(--sc-font-display); }
      .ref { width: 8px; height: 8px; border: 1px solid var(--sc-warning); border-radius: 2px; transform: rotate(45deg); }
      .ref.done { background: var(--sc-warning); }
      .pad { padding: 0 var(--sc-space-4, 16px) var(--sc-space-4, 16px); }
      @media (max-width: 1023px) { .list, .body { overflow: visible; } }
    `,
  ],
})
export class HqDossierComponent {
  protected readonly places = inject(HqPlacesService);
  protected readonly chart = inject(HqChartService);
  protected readonly inv = inject(HqInventoryService);
  private readonly i18n = inject(TranslateService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly lang = translateTick(this.i18n);
  /** Where "open in Storage" leads on the Storage page itself. */
  readonly tab = input('inventar');

  protected readonly ITEMS = ITEMS;
  protected readonly storage = hqPage('inventar');
  protected readonly inventory = { [HQ_STOCK_TAB_PARAM]: 'inventar' };
  protected readonly orderLink = hqMiningOrder;
  protected readonly poster = worldPoster;
  protected readonly air = worldAir;
  /** Entries without a place. */
  protected readonly loose = computed(() => this.inv.items().filter((i) => !i.location.trim()).length);

  /** List and dossier replace each other, and with them the focused button: the keyboard goes on where the reader is. */
  protected openPlace(key: string): void {
    this.chart.show(key);
    this.focusNext(() => this.host.querySelector<HTMLElement>('.x'));
  }
  protected backToList(key: string): void {
    this.chart.show(null);
    this.focusNext(() => [...this.host.querySelectorAll<HTMLElement>('[data-pick]')].find((b) => b.dataset['pick'] === key));
  }
  private focusNext(find: () => HTMLElement | null | undefined): void {
    afterNextRender(() => find()?.focus({ preventScroll: true }), { injector: this.injector });
  }

  protected look(p: ChartPlace): string {
    return p.body?.look ?? 'deep';
  }
  protected title(p: ChartPlace): string {
    this.lang();
    return p.location ? placeLabel(p.location, this.i18n.getCurrentLang()) : p.name;
  }
  protected stepsOf(p: ChartPlace) {
    return p.stops.flatMap((stop) => stop.steps.map(({ kind, label, qty }) => ({ n: stop.n, kind, label, qty })));
  }
  protected inStock(location: string): Record<string, string> {
    return { [HQ_STOCK_TAB_PARAM]: this.tab(), [HQ_STOCK_PLACE_PARAM]: location };
  }
  protected qty(r: StockRow): string {
    const n = new Intl.NumberFormat(this.i18n.getCurrentLang() || undefined, { maximumFractionDigits: 2 }).format(r.qty);
    return r.unit === 'scu' ? `${n} SCU` : `× ${n}`;
  }
  protected ago(iso: string): string {
    return agoText(iso, this.i18n.getCurrentLang() || undefined, this.places.clock());
  }
  protected left(r: ChartPlace['refinery'][number]): string {
    this.lang();
    if (r.ready) return this.i18n.instant('mining.timer.done') as string;
    const d = formatDuration(r.leftMs);
    return this.i18n.instant('mining.timer.left', { h: d.h, m: d.m }) as string;
  }
}
