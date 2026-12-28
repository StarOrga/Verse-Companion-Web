import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { ScSegmentedComponent } from '../../shared/segmented-control.component';
import { HqAppLaunchComponent } from '../hq-app-launch.component';
import { HqLogbookComponent } from '../stats/hq-logbook.component';
import { HqStatsPayoutsComponent } from '../stats/hq-stats-payouts.component';
import { HqStatsComponent, type HqTile } from '../stats/hq-stats.component';
import { type HqBarsKind, HqBarsComponent } from './hq-bars.component';
import { HqChartWindowComponent } from './hq-chart-window.component';
import { CHART_STYLES } from './hq-chart.styles';

/**
 * Statistics in the star chart view: the aUEC result large over the limb of the planet you are at, the eight other
 * figures as one instrument list beside it, and the logbook below. Same data, texts and detail tables as the classic page.
 */
@Component({
  selector: 'sc-hq-chart-stats',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective, ScPopupComponent, ScSegmentedComponent, HqAppLaunchComponent, HqLogbookComponent, HqStatsPayoutsComponent, HqBarsComponent, HqChartWindowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <sc-hq-chart-window class="limb" mode="limb" />
    @if (svc.error() && !svc.stats()) {
      <div class="state" role="alert">
        <p>{{ svc.error()! | translate }}</p>
        <button type="button" scAction tier="secondary" (click)="svc.load()">{{ 'hq.stats.retry' | translate }}</button>
      </div>
    } @else if (!svc.stats()) {
      <p class="state quiet" role="status" aria-busy="true">{{ 'hq.stats.loading' | translate }}</p>
    } @else {
      <div class="top" [class.ghost]="allEmpty()" [attr.aria-busy]="svc.loading()">
        @if (lead(); as t) {
          <button type="button" class="lead" [class.warn]="t.warn" [attr.inert]="allEmpty() ? '' : null" (click)="open(t.id, $event)">
            <span class="t-name">{{ 'hq.stats.tile.' + t.id + '.name' | translate }}</span>
            <span class="big num">{{ t.value }}</span>
            <span class="quiet num">{{ t.sub }}</span>
            <sc-hq-bars class="lead-bars" [values]="t.series" kind="signed" [labels]="days(t)" [format]="format" />
            <span class="ends quiet" aria-hidden="true"><i>{{ days(t)[0] }}</i><i>{{ days(t).at(-1) }}</i></span>
          </button>
        }
        <ul class="plate list" [attr.inert]="allEmpty() ? '' : null">
          @for (t of rest(); track t.id) {
            <li>
              <button type="button" class="row" [class.zero]="t.empty" [class.warn]="t.warn" (click)="open(t.id, $event)">
                <span class="r-name">{{ 'hq.stats.tile.' + t.id + '.name' | translate }}<small>{{ t.sub }}</small></span>
                <sc-hq-bars class="r-bars" [values]="t.series" [values2]="t.series2" [kind]="kind(t)" />
                <b class="r-value num">{{ t.value }}</b>
              </button>
            </li>
          }
        </ul>
        @if (allEmpty()) {
          <section class="plate overlay" aria-labelledby="hq-stats-preview">
            <span class="t-name">{{ 'hq.stats.preview.stamp' | translate }}</span>
            <h2 id="hq-stats-preview">{{ 'hq.stats.preview.title' | translate }}</h2>
            <p>{{ (appReporting() ? 'hq.stats.preview.textLinked' : 'hq.stats.preview.text') | translate }}</p>
            @if (!appReporting()) { <div class="o-actions"><sc-hq-app-launch /></div> }
          </section>
        }
      </div>
      @if (svc.error()) { <p class="warn" role="status">{{ svc.error()! | translate }}</p> }
    }
    <sc-segmented class="range" [options]="rangeOptions" [value]="svc.range()" [ariaLabel]="'hq.stats.range.label' | translate" (valueChange)="setRange($event)" />

    @if (auth.user()) { <sc-hq-logbook /> }
    <sc-hq-stats-payouts [range]="svc.range()" />
    @if (events.doneEvents().length) {
      <section class="evdone" aria-labelledby="hq-stats-events">
        <h2 id="hq-stats-events">{{ 'hq.stats.events.title' | translate }} <small class="quiet">{{ events.doneEvents().length }}</small></h2>
        <ul>
          @for (d of events.doneEvents(); track d.state.eventId) {
            <li><b>{{ d.event?.name ?? d.state.eventId }}</b><small class="quiet">{{ 'hq.stats.events.doneOn' | translate: { date: d.state.updatedAt.slice(0, 10) } }}</small></li>
          }
        </ul>
      </section>
    }

    @if (detail(); as d) {
      <sc-popup [closeBeside]="true" kind="dialog" [eyebrow]="'hq.title' | translate" [title]="'hq.stats.tile.' + d.id + '.name' | translate" (closed)="close()">
        <div class="d-body">
          <p class="num">{{ d.value }} · {{ d.sub }}</p>
          <sc-hq-bars class="d-bars" [values]="d.series" [values2]="d.series2" [kind]="kind(d)" [labels]="days(d)" [format]="format" />
          <p class="quiet">{{ 'hq.stats.tile.' + d.id + '.hint' | translate }}</p>
          @if (d.empty) {
            <p class="quiet">{{ 'hq.stats.zero' | translate }}</p>
          } @else {
            <div class="sc-table-scroll">
              <table>
                <thead><tr>
                  <th scope="col">{{ (svc.stats()?.bucket === 'week' ? 'hq.stats.week' : 'hq.stats.day') | translate }}</th>
                  <th scope="col" class="end">{{ 'hq.stats.tile.' + d.id + '.col' | translate }}</th>
                  @if (d.series2) { <th scope="col" class="end">{{ 'hq.stats.tile.' + d.id + '.col2' | translate }}</th> }
                </tr></thead>
                <tbody>
                  @for (b of d.buckets; track b; let i = $index) {
                    @if (d.series[i] || (d.series2 && d.series2[i])) {
                      <tr><td>{{ b }}</td><td class="end">{{ fmt(d.series[i]) }}</td>@if (d.series2) { <td class="end">{{ fmt(d.series2[i]) }}</td> }</tr>
                    }
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      </sc-popup>
    }
  `,
  styles: [
    CHART_STYLES,
    `
      :host { position: relative; display: flex; flex-direction: column; gap: var(--sc-space-4, 16px); }
      .limb { position: absolute; z-index: -1; inset: -56px 0 auto; height: 480px; }
      .state { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sc-space-2, 8px); }
      .range { position: absolute; top: -52px; right: 0; }
      .top { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, 440px); gap: var(--sc-space-5, 24px); }
      .lead, .row { all: unset; box-sizing: border-box; cursor: pointer; }
      .lead { display: flex; flex-direction: column; min-width: 0; padding: var(--sc-space-3, 12px) 0; border-radius: 8px; text-shadow: 0 1px 6px rgb(0 0 0 / 0.7); }
      .t-name { color: var(--sc-fg-1); font: 500 0.875rem / 1.2 var(--sc-font-display); letter-spacing: 0.12em; text-transform: uppercase; }
      /* ds-new: hero figure of a page (the one number it is about). */
      .big { color: var(--sc-fg-0); font: 600 clamp(2.25rem, 5.2vw, 4.5rem) / 1.1 var(--sc-font-display); letter-spacing: -0.01em; overflow-wrap: anywhere; }
      .lead.warn .big, .row.warn .r-value { color: var(--sc-warning); }
      .lead .quiet { color: var(--sc-fg-1); }
      .lead-bars { flex: 1; min-height: 180px; margin-top: var(--sc-space-4, 16px); }
      .ends { display: flex; justify-content: space-between; margin-top: 4px; }
      .ends i { font-style: normal; font-size: 0.8125rem; }
      .lead:focus-visible, .row:focus-visible { box-shadow: var(--sc-focus-ring); }
      .list { padding: 4px 0; }
      .list li + li { border-top: 1px solid color-mix(in srgb, var(--sc-accent) 10%, transparent); }
      .row { display: grid; grid-template-columns: minmax(0, 1fr) 96px 76px; align-items: center; gap: var(--sc-space-3, 12px); width: 100%; min-height: 50px; padding: 4px 16px; }
      .row:hover { background: color-mix(in srgb, var(--sc-accent) 8%, transparent); }
      .r-name { min-width: 0; color: var(--sc-fg-0); font-size: 0.9375rem; line-height: 1.3; overflow-wrap: anywhere; }
      .r-name small { display: block; color: var(--sc-fg-2); font-size: 0.8125rem; }
      .r-bars { height: 32px; }
      .r-value { justify-self: end; color: var(--sc-fg-0); font: 600 1.25rem / 1 var(--sc-font-display); white-space: nowrap; }
      .row.zero .r-value { color: var(--sc-fg-2); }
      .ghost > :not(.overlay) { opacity: 0.35; filter: saturate(0.4); user-select: none; }
      .overlay { position: absolute; z-index: 1; inset: 50% auto auto 50%; transform: translate(-50%, -50%); box-sizing: border-box; width: min(100% - 24px, 30rem); display: grid; gap: var(--sc-space-3, 12px); padding: var(--sc-space-5, 24px); background: color-mix(in srgb, var(--surface-canvas) 92%, transparent); }
      @media (max-width: 749px) { .o-actions { display: none; } }
      .evdone ul { display: flex; flex-wrap: wrap; gap: var(--sc-space-2, 8px); margin-top: 8px; }
      .evdone li { display: grid; padding: 8px 12px; border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-1); }
      sc-hq-logbook, sc-hq-stats-payouts { margin-top: 0; }
      .d-body { display: grid; gap: var(--sc-space-3, 12px); }
      .d-bars { height: 120px; margin-top: 24px; }
      table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
      th, td { padding: 4px 8px; text-align: start; border-bottom: 1px solid var(--sc-border); }
      .end { text-align: end; }
      @media (max-width: 1023px) {
        .limb { inset: -72px calc(-1 * var(--sc-page-gutter, 16px)) auto; height: 460px; }
        .range { position: static; order: -1; align-self: flex-start; }
        .top { grid-template-columns: minmax(0, 1fr); gap: var(--sc-space-4, 16px); }
        .row { min-height: 56px; }
      }
    `,
  ],
})
export class HqChartStatsComponent extends HqStatsComponent {
  private readonly all = computed<readonly HqTile[]>(() => (this.allEmpty() ? this.previewTiles() : this.tiles()));
  protected readonly lead = computed(() => this.all().find((t) => t.id === 'auec') ?? null);
  protected readonly rest = computed(() => this.all().filter((t) => t.id !== 'auec'));
  protected readonly format = (n: number): string => this.fmt(n);

  protected kind(t: HqTile): HqBarsKind {
    return t.id === 'auec' ? 'signed' : t.series2 ? 'mirror' : 'bars';
  }
  /** The buckets as short dates. */
  protected days(t: HqTile): string[] {
    const f = new Intl.DateTimeFormat(this.lang(), { day: 'numeric', month: 'short' });
    return t.buckets.map((b) => {
      const d = new Date(b.length === 10 ? `${b}T12:00:00` : b);
      return Number.isNaN(d.getTime()) ? b : f.format(d);
    });
  }
}
