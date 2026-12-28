import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { humanizeClassName } from '../../codex/codex-format';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { StageSearchDirective } from '../../shell/fusion-bar/stage-search.directive';
import { hqPage, hqProposeLink, hqShipLink } from '../hq-routes';
import { HqStartBandComponent } from '../start/hq-start-band.component';
import { HqStartNextComponent } from '../start/hq-start-next.component';
import { HqStartState } from '../start/hq-start-state';
import { HqShipArtComponent } from '../ui/hq-ship-art.component';
import { HqChartWindowComponent } from './hq-chart-window.component';
import { CHART_STYLES, HQ_SURFACE_STYLES } from './hq-chart.styles';
import { HqDossierComponent } from './hq-dossier.component';
import { HqHorizonComponent } from './hq-horizon.component';
import { wireChartPage } from './hq-chart-page';

/**
 * Start of the star chart view: the reader's whole operation as one chart. The system with every place that holds,
 * needs or refines something, the route of the running Einsatz through it, the one next step on top of it, everything
 * about a place beside it and what is coming below. The figures are the classic Start's ({@link HqStartState}).
 */
@Component({
  selector: 'sc-hq-chart-start',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, StageSearchDirective, HqStartNextComponent, HqStartBandComponent, HqShipArtComponent, HqChartWindowComponent, HqDossierComponent, HqHorizonComponent],
  providers: [HqStartState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'hq-chart' },
  template: `
    <header class="head">
      <h1 class="title">{{ 'hq.start.title' | translate }}</h1>
      <div class="slot" scStageSearch data-stage-inline></div>
    </header>
    <sc-hq-chart-window class="win" mode="overview" />
    <div class="next">
      <sc-hq-start-next />
    </div>
    <aside class="side">
      <section class="stock" [attr.aria-label]="'hq.pages.inventar' | translate" data-col="storage">
        @if (s.stock() === 'error') {
          <p class="err" role="alert">{{ s.stockError()! | translate }}</p>
          <button type="button" scAction tier="secondary" data-retry (click)="s.loadStock()">{{ 'hq.start.retry' | translate }}</button>
        } @else if (s.stock() === 'loading') {
          <p class="quiet" role="status">{{ 'hq.start.loading' | translate }}</p>
        } @else {
          <a class="figs" [routerLink]="storage.commands" [attr.aria-label]="'hq.start.bestand.open' | translate">
            <span><b>{{ s.ships() }}</b> {{ (s.ships() === 1 ? 'hq.start.storage.ship' : 'hq.start.storage.ships') | translate }}</span>
            <span><b>{{ s.sets() }}</b> {{ (s.sets() === 1 ? 'hq.start.storage.set' : 'hq.start.storage.sets') | translate }}</span>
            <span><b>{{ s.items() }}</b> {{ (s.items() === 1 ? 'hq.start.storage.item' : 'hq.start.storage.items') | translate }}</span>
          </a>
          @if (s.staleDays(); as n) { <p class="quiet warn stale">{{ 'hq.start.bestand.stale' | translate: { n } }}</p> }
        }
      </section>
      <sc-hq-dossier class="plate places" />
      <section class="plate op" [attr.aria-label]="'hq.pages.planen' | translate" data-col="plan">
        @switch (s.plan()) {
          @case ('loading') { <p class="quiet" role="status">{{ 'hq.start.loading' | translate }}</p> }
          @case ('error') {
            <p class="err" role="alert">{{ s.ns.error()! | translate }}</p>
            <button type="button" scAction tier="secondary" data-retry (click)="s.ns.reload()">{{ 'hq.start.retry' | translate }}</button>
          }
          @default {
            @if (s.operation(); as op) {
              <div class="op-top">
                <svg class="dial" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="20" /><circle class="v" cx="24" cy="24" r="20" pathLength="100" [style.stroke-dashoffset]="100 - share(op)" /></svg>
                <div class="op-n">
                  <h2 data-op-name>{{ op.name }}</h2>
                  <p class="quiet"><b class="num">{{ op.done }}/{{ op.total }}</b> {{ 'hq.panel.positions' | translate }}</p>
                </div>
              </div>
              <p class="quiet">
                @if (op.einsaetze === 0) { {{ 'hq.panel.noEinsaetze' | translate }} } @else { {{ 'hq.start.plan.einsaetze' | translate: { done: op.einsaetzeDone, total: op.einsaetze } }} }
              </p>
              @for (o of s.others().slice(0, 2); track o.id) { <p class="other"><span>{{ o.name }}</span><b class="num">{{ o.done }}/{{ o.total }}</b></p> }
            } @else {
              <h2>{{ 'hq.start.planen.empty' | translate }}</h2>
              <p class="quiet">{{ 'hq.start.planen.emptyHint' | translate }}</p>
            }
            <div class="op-foot">
              @if (proposeFor(); as id) {
                @let l = propose(id);
                <a scAction tier="secondary" [routerLink]="l.commands" [queryParams]="l.queryParams">{{ 'hq.panel.proposeEinsaetze' | translate }}</a>
              }
              <a class="link" [routerLink]="planen.commands">{{ 'hq.start.planen.open' | translate }} ›</a>
            </div>
          }
        }
      </section>
    </aside>
    <div class="low">
      <sc-hq-horizon />
      <div class="base">
        @if (s.fleet().length) {
          <ul class="fleet" [attr.aria-label]="'hq.start.storage.ships' | translate">
            @for (f of s.fleet(); track f.id) {
              <li><a [routerLink]="ship(f.id).commands"><sc-hq-ship-art [shipClass]="f.className" /><span>{{ shipName(f.className) }}</span></a></li>
            }
          </ul>
        }
        <sc-hq-start-band />
      </div>
    </div>
  `,
  styles: [
    HQ_SURFACE_STYLES,
    CHART_STYLES,
    `
      :host { position: relative; z-index: 1; display: grid; grid-template: auto minmax(0, 1fr) auto auto / minmax(0, 1fr) minmax(320px, 384px); gap: 0 var(--sc-space-6, 32px); box-sizing: border-box; text-align: left; }
      .head { grid-area: 1 / 1 / 2 / 3; display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-5, 24px); min-height: var(--sc-sub-h, 60px); padding-top: var(--sc-space-3, 12px); }
      .title { margin: 0; color: var(--sc-fg-0); font: 700 2rem / 1.1 var(--sc-font-display); letter-spacing: 0.04em; }
      /* ds-ok: the stage slot stands in the title row, as on the classic Start. */
      .slot[data-stage-slot] { flex: 0 1 560px; width: auto; min-width: 0; height: var(--sc-sub-h, 60px); margin: 0; align-self: center; }
      .win { grid-area: 2 / 1 / 3 / 2; margin-bottom: calc(-1 * var(--sc-space-5, 24px)); }
      .next { grid-area: 3 / 1 / 4 / 2; position: relative; }
      .side { grid-area: 2 / 2 / 5 / 3; display: flex; flex-direction: column; gap: var(--sc-space-3, 12px); min-height: 0; padding-top: var(--sc-space-2, 8px); }
      .low { grid-area: 4 / 1 / 5 / 2; display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); min-width: 0; padding-top: var(--sc-space-4, 16px); }
      .places { flex: 0 1 auto; min-height: 160px; }
      .figs { display: flex; justify-content: space-between; align-items: baseline; gap: var(--sc-space-3, 12px); padding: 4px 2px; color: var(--sc-fg-2); font-size: 0.875rem; text-decoration: none; }
      .figs b { margin-right: 2px; color: var(--sc-fg-0); font: 500 1.625rem / 1.1 var(--sc-font-display); font-variant-numeric: tabular-nums; }
      .figs:hover b { color: var(--sc-accent); }
      .figs:focus-visible { outline: 1px solid transparent; border-radius: 4px; box-shadow: var(--sc-focus-ring); }
      .stale { padding: 0 2px; }
      .op { flex: none; display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); padding: var(--sc-space-4, 16px); }
      .op-top { display: flex; align-items: center; gap: var(--sc-space-3, 12px); }
      .op-n { min-width: 0; }
      .op-n b { color: var(--sc-fg-0); }
      .dial { flex: none; width: 48px; height: 48px; transform: rotate(-90deg); fill: none; stroke: color-mix(in srgb, var(--sc-accent) 20%, transparent); stroke-width: 4; }
      .dial .v { stroke: var(--sc-accent); stroke-linecap: round; stroke-dasharray: 100; }
      .other { display: flex; justify-content: space-between; gap: var(--sc-space-3, 12px); color: var(--sc-fg-1); font-size: 0.875rem; }
      .op-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 var(--sc-space-3, 12px); }
      .op-foot .link { margin-left: auto; }
      .base { display: grid; grid-template-columns: auto minmax(200px, 1fr); align-items: center; gap: var(--sc-space-5, 24px); min-height: 48px; }
      .base sc-hq-start-band { grid-column: 2; min-width: 0; }
      .fleet { display: flex; gap: var(--sc-space-2, 8px); min-width: 0; }
      .fleet a { display: grid; justify-items: center; gap: 2px; width: 92px; color: var(--sc-fg-2); font-size: 0.8125rem; text-decoration: none; }
      .fleet a:hover { color: var(--sc-accent); }
      .fleet a:focus-visible { outline: 1px solid transparent; border-radius: 4px; box-shadow: var(--sc-focus-ring); }
      .fleet sc-hq-ship-art { width: 72px; height: 40px; --sc-img-max-h: 40px; }
      .fleet span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      @media (min-width: 1024px) and (min-height: 640px) { :host { height: max(34rem, calc(100vh - var(--_hq-reserve, 224px))); height: max(34rem, calc(100dvh - var(--_hq-reserve, 224px))); } }
      @media (min-width: 1024px) { :host { padding-inline-start: var(--_rail-pad, 0px); } }
      @media (min-width: 1024px) and (max-width: 1399px) { .fleet li:nth-child(n + 5) { display: none; } }
      /* A low window: the chart keeps its room, everything around it steps closer. */
      @media (min-width: 1024px) and (max-height: 819px) { .win { margin-bottom: 0; } .low { padding-top: 8px; gap: 4px; } .fleet sc-hq-ship-art { height: 28px; --sc-img-max-h: 28px; } .base { min-height: 0; } .op { padding: 12px 16px; gap: 4px; } .op-foot { padding-inline-end: 32px; } }
      @media (max-width: 1023px) {
        :host { display: flex; flex-direction: column; gap: var(--sc-space-4, 16px); }
        .head { flex-direction: column; align-items: stretch; gap: 4px; padding-top: 0; }
        .title { display: flex; align-items: center; min-height: 40px; font-size: 1.75rem; }
        .slot[data-stage-slot] { flex: none; width: 100%; margin: 4px 0; }
        .win { height: 38svh; min-height: 280px; margin-bottom: 0; margin-inline: calc(-1 * var(--sc-page-gutter, 16px)); }
        .next { max-width: none; }
        .low { order: 3; padding: 0; gap: var(--sc-space-5, 24px); }
        .side { order: 4; padding: 0; }
        .places { flex: none; }
        .base { grid-template-columns: minmax(0, 1fr); gap: var(--sc-space-4, 16px); }
        .base sc-hq-start-band { grid-column: 1; }
        .fleet { overflow-x: auto; scrollbar-width: none; }
        .fleet li { flex: none; }
      }
      @media (min-width: 700px) and (max-width: 1023px) { .side { display: grid; grid-template-columns: 1fr 1fr; align-items: start; } .stock { grid-column: 1 / -1; } }
    `,
  ],
})
export class HqChartStartComponent {
  protected readonly s = inject(HqStartState);
  protected readonly storage = hqPage('inventar');
  protected readonly planen = hqPage('planen');
  protected readonly propose = hqProposeLink;
  protected readonly ship = hqShipLink;
  protected readonly shipName = (c: string): string => humanizeClassName(c).replace(/^\S+\s+/, '');
  protected readonly share = (op: { done: number; total: number }): number => (op.total ? (op.done / op.total) * 100 : 0);
  /** Never the same action twice on one page: the next step may already carry it. */
  protected readonly proposeFor = computed(() => {
    const op = this.s.operation();
    const next = this.s.next();
    return op?.proposable && !(next.kind === 'plan' && next.id === op.id) ? op.id : null;
  });

  constructor() {
    wireChartPage();
  }
}
