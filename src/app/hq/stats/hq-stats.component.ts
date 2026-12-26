import { EventHqService } from '../events/event-hq.service';
import { HqLiveService } from '../now/hq-live.service';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { ScSegmentedComponent, ScSegmentOption } from '../../shared/segmented-control.component';
import type { HqStats, HqStatsRange } from '../data/hq-db.types';
import { HQ_STATS_RANGES, HqStatsService } from '../data/hq-stats.service';
import { HqAppLaunchComponent } from '../hq-app-launch.component';
import { HqLogbookComponent } from './hq-logbook.component';
import { HqSparkComponent, type HqSparkKind } from './hq-spark.component';
import { HQ_PLATE_STYLES } from '../ui/hq-material';
import { HqStatsPayoutsComponent } from './hq-stats-payouts.component';
import { ScActionDirective } from '../../shared/action/sc-action.directive';

export type HqTileId = 'auec' | 'missions' | 'contracts' | 'deaths' | 'crimestat' | 'refinery' | 'blueprints' | 'fines' | 'fuel';

export interface HqTile {
  id: HqTileId;
  /** i18n key under `hq.stats.tile.<id>`. */
  value: string;
  /** Second line, ready-made (numbers already formatted). */
  sub: string;
  series: number[];
  series2: number[] | null;
  kind: HqSparkKind;
  buckets: string[];
  empty: boolean;
  /** The value is worse than it should be: `--sc-warning`, a comparison is not an error. */
  warn?: boolean;
}

/**
 * HQ page "Statistik" (D40): nine tiles with a mini preview each, a 7/30/90 day switch and a
 * detail dialog per tile. Nothing recorded in the range shows PREVIEW tiles (sample curves, marked
 * as such) under an overlay that leads to the SCC-App - never a wall of zeros (feedback
 * 2026-11-02). A failed load is an error state with retry. Last page: the footer follows it.
 */
@Component({
  selector: 'sc-hq-stats',
  standalone: true,
  imports: [TranslatePipe, ScSegmentedComponent, HqSparkComponent, ScPopupComponent, HqAppLaunchComponent, ScActionDirective, HqLogbookComponent, HqStatsPayoutsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="head">
      @if (!headless()) { <h2 class="page-title" id="hq-stats-title">{{ 'hq.pages.statistik' | translate }}</h2> }
      <sc-segmented
        [options]="rangeOptions"
        [value]="svc.range()"
        [ariaLabel]="'hq.stats.range.label' | translate"
        (valueChange)="setRange($event)" />
    </div>

    @if (svc.error() && !svc.stats()) {
      <div class="state" role="alert">
        <p>{{ svc.error()! | translate }}</p>
        <button type="button" scAction tier="secondary" (click)="svc.load()">{{ 'hq.stats.retry' | translate }}</button>
      </div>
    } @else if (!svc.stats()) {
      <p class="state muted" role="status" aria-busy="true">{{ 'hq.stats.loading' | translate }}</p>
    } @else {
      @if (allEmpty()) {
        <div class="preview">
          <ul class="tiles ghost" inert aria-hidden="true">
            @for (t of previewTiles(); track t.id) {
              <li>
                <div class="tile plate" [class.hero]="$first">
                  <span class="t-name">{{ 'hq.stats.tile.' + t.id + '.name' | translate }}</span>
                  <span class="t-value">{{ t.value }}</span>
                  <span class="t-sub">{{ t.sub }}</span>
                  <sc-hq-spark class="t-spark" [values]="t.series" [values2]="t.series2" [kind]="t.kind" />
                  <span class="stamp">{{ 'hq.stats.preview.stamp' | translate }}</span>
                </div>
              </li>
            }
          </ul>
          <section class="overlay" aria-labelledby="hq-stats-preview">
            <span class="o-tag">{{ 'hq.stats.preview.stamp' | translate }}</span>
            <h3 id="hq-stats-preview" class="o-title">{{ 'hq.stats.preview.title' | translate }}</h3>
            <p class="o-text">{{ (appReporting() ? 'hq.stats.preview.textLinked' : 'hq.stats.preview.text') | translate }}</p>
            @if (!appReporting()) {
              <div class="o-actions">
                <sc-hq-app-launch />
              </div>
            }
          </section>
        </div>
      } @else {
        <ul class="tiles" [attr.aria-busy]="svc.loading()">
          @for (t of tiles(); track t.id) {
            <li>
              <button type="button" class="tile plate" [class.hero]="$first" [class.zero]="t.empty" [class.warn]="t.warn" (click)="open(t.id, $event)">
                <span class="t-name">{{ 'hq.stats.tile.' + t.id + '.name' | translate }}</span>
                <span class="t-value">{{ t.value }}</span>
                @if ($first && facts().length) {
                  <span class="facts">
                    @for (f of facts(); track f.key) { <span class="fact"><span>{{ 'hq.stats.fact.' + f.key | translate }}</span><b [class.warn]="f.warn">{{ f.value }}</b>@if (f.day) { <small>{{ f.day }}</small> }</span> }
                  </span>
                } @else {
                  <span class="t-sub">
                    @if (t.id === 'deaths') { <i class="dot"></i>{{ 'hq.stats.tile.deaths.col' | translate }} <i class="dot two"></i>{{ 'hq.stats.tile.deaths.col2' | translate }} }
                    @else { @if (t.id === 'contracts' && t.series2) { <i class="dot two"></i> } {{ t.sub }} }
                  </span>
                }
                <sc-hq-spark class="t-spark" [values]="t.series" [values2]="t.series2" [kind]="t.kind" [labels]="$first ? labels(t) : null" [format]="$first ? signedFmt : fmtFn" />
                @if ($first && t.buckets.length > 1) { <span class="axis" aria-hidden="true"><span>{{ day(t.buckets[0]) }}</span><span>{{ day(t.buckets[t.buckets.length - 1]) }}</span></span> }
                <span class="t-more"><span class="t-more-word">{{ 'hq.stats.details' | translate }}</span> ›</span>
              </button>
            </li>
          }
        </ul>
      }
      @if (svc.error()) {
        <p class="note warn" role="status">{{ svc.error()! | translate }}</p>
      }
    }

    <!-- Crew-Auftraege: paid-out totals over the same range (concept round 7). -->
    <sc-hq-stats-payouts [range]="svc.range()" />

    @if (events.doneEvents().length) {
      <section class="evdone plate" aria-labelledby="hq-stats-events">
        <h3 id="hq-stats-events">{{ 'hq.stats.events.title' | translate }} <small>{{ events.doneEvents().length }}</small></h3>
        <ul>
          @for (d of events.doneEvents(); track d.state.eventId) {
            <li>
              <b>{{ d.event?.name ?? d.state.eventId }}</b>
              <small>{{ 'hq.stats.events.doneOn' | translate: { date: d.state.updatedAt.slice(0, 10) } }}</small>
            </li>
          }
        </ul>
      </section>
    }

    @if (auth.user()) {
      <sc-hq-logbook />
    }

    @if (detail(); as d) {
      <sc-popup [closeBeside]="true" kind="dialog" [eyebrow]="'hq.title' | translate" [title]="'hq.stats.tile.' + d.id + '.name' | translate" (closed)="close()">
      <div class="d-body">
        <p class="d-sum">{{ d.value }} · {{ d.sub }}</p>
        <sc-hq-spark class="d-spark" [values]="d.series" [values2]="d.series2" [kind]="d.kind" [labels]="labels(d)" [format]="d.id === 'auec' ? signedFmt : fmtFn" />
        @if (d.series2) {
          <p class="legend"><i></i>{{ 'hq.stats.tile.' + d.id + '.col' | translate }} <i class="two"></i>{{ 'hq.stats.tile.' + d.id + '.col2' | translate }}</p>
        }
        <p class="d-hint">{{ 'hq.stats.tile.' + d.id + '.hint' | translate }}</p>
        @if (d.empty) {
          <p class="muted">{{ 'hq.stats.zero' | translate }}</p>
        } @else {
          <div class="sc-table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">{{ (svc.stats()?.bucket === 'week' ? 'hq.stats.week' : 'hq.stats.day') | translate }}</th>
                  <th scope="col" class="num">{{ 'hq.stats.tile.' + d.id + '.col' | translate }}</th>
                  @if (d.series2) {
                    <th scope="col" class="num">{{ 'hq.stats.tile.' + d.id + '.col2' | translate }}</th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (b of d.buckets; track b; let i = $index) {
                  @if (d.series[i] !== 0 || (d.series2 && d.series2[i] > 0)) {
                    <tr>
                      <td>{{ day(b) }}</td>
                      <td class="num">{{ fmt(d.series[i]) }}</td>
                      @if (d.series2) {
                        <td class="num">{{ fmt(d.series2[i]) }}</td>
                      }
                    </tr>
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
    HQ_PLATE_STYLES,
    `
      :host { display: block; }
      .head { min-height: var(--hq-head-h, 48px); display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sc-space-3, 12px); margin-bottom: var(--sc-space-4, 16px); }
      .page-title { margin: 0; font: 600 1.6rem / 1.2 var(--sc-font-display); }
      .state { margin: 0; display: flex; flex-direction: column; align-items: flex-start; gap: var(--sc-space-2, 8px); }
      .muted { color: var(--sc-fg-2); }
      .note { margin: 0 0 var(--sc-space-3, 12px); color: var(--sc-fg-2); }
      .note.warn { color: var(--sc-warning); margin-top: var(--sc-space-3, 12px); }
      /* The balance is the one large picture (two rows, two columns); the eight counts stand beside and below it. */
      .tiles { list-style: none; margin: 0; padding: 0; display: grid; gap: var(--sc-space-3, 12px); grid-template-columns: repeat(4, minmax(0, 1fr)); }
      .tiles > li { min-width: 0; }
      .tiles > li:first-child { grid-column: span 2; grid-row: span 2; }
      .tile {
        appearance: none; font: inherit; text-align: start; cursor: pointer; width: 100%; height: 100%;
        display: grid; grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto auto minmax(32px, 1fr); gap: var(--sc-space-1, 4px) var(--sc-space-2, 8px); padding: var(--sc-space-3, 12px) var(--sc-space-4, 16px);
        color: var(--sc-fg-0); transition: border-color 160ms ease;
      }
      .tile > * { grid-column: 1 / -1; }
      .tile:hover { border-color: color-mix(in srgb, var(--sc-accent) 55%, transparent); }
      .tile:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .tile > .t-name { grid-column: 1; grid-row: 1; }
      .tile > .t-more { grid-column: 2; grid-row: 1; }
      .t-name { color: var(--sc-fg-2); font: 600 0.8125rem / 1.3 var(--sc-font-display); text-transform: uppercase; letter-spacing: 0.08em; hyphens: auto; }
      .t-value { font: 600 1.75rem / 1.1 var(--sc-font-display); font-variant-numeric: tabular-nums; }
      .t-sub { color: var(--sc-fg-2); font-size: 0.8125rem; min-height: 1.2em; }
      .dot { display: inline-block; width: 8px; height: 8px; margin-right: 4px; border-radius: 2px; background: var(--sc-accent); }
      .dot.two { background: var(--sc-warning); }
      .t-sub .dot.two:not(:first-child) { margin-left: var(--sc-space-2, 8px); }
      .t-spark { height: 100%; min-height: 40px; margin-top: var(--sc-space-1, 4px); }
      .hero { grid-template-rows: auto auto auto minmax(96px, 1fr) auto; padding: var(--sc-space-4, 16px) var(--sc-space-5, 24px); }
      .hero .t-value { font-size: clamp(2rem, 4.4vw, 3.25rem); text-shadow: 0 0 32px color-mix(in srgb, var(--sc-accent) 45%, transparent); }
      .hero .t-spark { height: 100%; margin-top: var(--sc-space-3, 12px); }
      .facts { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sc-space-2, 8px) var(--sc-space-3, 12px); margin-top: var(--sc-space-2, 8px); }
      .fact { display: flex; flex-direction: column; gap: 2px; min-width: 0; color: var(--sc-fg-2); font-size: 0.8125rem; }
      .fact b { color: var(--sc-fg-0); font: 600 1rem / 1.2 var(--sc-font-display); font-variant-numeric: tabular-nums; }
      .fact b.warn { color: var(--sc-warning); }
      .fact small { font-size: 0.8125rem; }
      .axis { display: flex; justify-content: space-between; color: var(--sc-fg-2); font-size: 0.8125rem; font-variant-numeric: tabular-nums; }
      .tile.zero .t-value { color: var(--sc-fg-2); }
      .tile.warn .t-value { color: var(--sc-warning); }
      .t-more { color: var(--sc-accent); font-size: 0.8125rem; line-height: 1.3; }
      .tile:not(.hero) .t-more-word { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
      .legend { display: flex; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; color: var(--sc-fg-2); font-size: 0.8125rem; }
      .legend i { width: 8px; height: 8px; border-radius: 2px; background: var(--sc-accent); }
      .legend i.two { margin-left: var(--sc-space-2, 8px); background: var(--sc-warning); }
      @media (max-width: 899px) {
        .tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sc-space-2, 8px); }
        .tile { padding: var(--sc-space-3, 12px); }
        .t-value { font-size: 1.5rem; }
        .t-name { letter-spacing: 0.02em; }
        .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      }
      /* Preview: sample tiles, plainly marked, under the overlay that says how they fill. */
      .preview { position: relative; display: grid; }
      .preview > * { grid-area: 1 / 1; }
      .ghost { opacity: 0.38; filter: saturate(0.4); pointer-events: none; user-select: none; }
      .ghost .tile { cursor: default; border-style: dashed; }
      .stamp {
        position: absolute; top: var(--sc-space-2, 8px); right: var(--sc-space-2, 8px);
        padding: 1px 8px; border: 1px solid var(--sc-fg-2); border-radius: 999px;
        font-size: max(0.7rem, var(--sc-fs-floor)); letter-spacing: 0.12em; text-transform: uppercase; color: var(--sc-fg-2);
      }
      .overlay {
        align-self: center; justify-self: center; z-index: 1; box-sizing: border-box;
        width: min(100% - 2 * var(--sc-space-3, 12px), 30rem); margin-block: var(--sc-space-4, 16px);
        display: flex; flex-direction: column; align-items: flex-start; gap: var(--sc-space-3, 12px);
        padding: var(--sc-space-5, 24px); border: 1px solid var(--sc-accent); border-radius: var(--sc-radius);
        background: color-mix(in srgb, var(--sc-bg-1) 92%, transparent); box-shadow: 0 12px 40px rgb(0 0 0 / 0.45);
      }
      .o-tag {
        padding: 1px 10px; border: 1px solid var(--sc-accent); border-radius: 999px; color: var(--sc-accent);
        font-size: max(0.72rem, var(--sc-fs-floor)); letter-spacing: 0.14em; text-transform: uppercase;
      }
      .o-title { margin: 0; font: 600 1.2rem / 1.3 var(--sc-font-display); }
      .o-text { margin: 0; color: var(--sc-fg-1); }
      @media (max-width: 749px) { .o-actions { display: none; } }
      .o-actions { display: flex; flex-wrap: wrap; gap: var(--sc-space-2, 8px); }
      .d-body { display: grid; gap: var(--sc-space-3, 12px); }
      .evdone { margin-top: var(--sc-space-3, 12px); padding: var(--sc-space-3, 12px) var(--sc-space-4, 16px); } .evdone h3 { margin: 0 0 var(--sc-space-2, 8px); font: 600 1rem var(--sc-font-display); } .evdone ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--sc-space-2, 8px); } .evdone li { display: flex; flex-direction: column; padding: var(--sc-space-2, 8px) var(--sc-space-3, 12px); border: 1px solid var(--sc-border); border-radius: 4px; background: color-mix(in srgb, var(--sc-accent) 6%, transparent); } .evdone small { color: var(--sc-fg-2); }
      .d-sum { margin: 0; font-variant-numeric: tabular-nums; }
      .d-spark { height: 128px; margin-top: var(--sc-space-5, 24px); }
      .d-hint { margin: 0; color: var(--sc-fg-2); font-size: max(0.8rem, var(--sc-fs-floor)); }
      table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
      th, td { padding: var(--sc-space-1, 4px) var(--sc-space-2, 8px); text-align: start; border-bottom: 1px solid var(--sc-border); }
      .num { text-align: end; }
    `,
  ],
})
export class HqStatsComponent implements OnInit {
  /** Under the HQ page frame (beta, concept hq-redesign-prototype) the frame's page header carries the title. */
  readonly headless = input(false);
  readonly svc = inject(HqStatsService);
  readonly auth = inject(AuthService);
  private readonly live = inject(HqLiveService);
  /** The SCC app already reports game data: only playing is missing, not the app. */
  readonly appReporting = computed(() => this.live.state() !== null);
  private readonly i18n = inject(TranslateService);

  readonly rangeOptions: readonly ScSegmentOption[] = HQ_STATS_RANGES.map((r) => ({
    value: r,
    labelKey: `hq.stats.range.${r}`,
  }));

  private readonly detailId = signal<HqTileId | null>(null);
  private opener: HTMLElement | null = null;

  readonly tiles = computed<HqTile[]>(() => this.buildTiles(this.svc.stats()));
  readonly allEmpty = computed(() => this.tiles().every((t) => t.empty));
  /** Sample tiles for the preview (fixed numbers, plainly marked "Vorschau"). */
  readonly previewTiles = computed<HqTile[]>(() => (this.allEmpty() ? this.buildPreview() : []));
  readonly detail = computed(() => this.tiles().find((t) => t.id === this.detailId()) ?? null);

  protected readonly events = inject(EventHqService);

  ngOnInit(): void {
    this.events.ensure();
    if (this.auth.user()) void this.svc.load();
  }

  setRange(v: string): void {
    if ((HQ_STATS_RANGES as readonly string[]).includes(v)) void this.svc.load(v as HqStatsRange);
  }

  open(id: HqTileId, ev: Event): void {
    this.opener = ev.currentTarget as HTMLElement;
    this.detailId.set(id);
  }

  close(): void {
    this.detailId.set(null);
    this.opener?.focus();
  }

  fmt(n: number): string {
    return new Intl.NumberFormat(this.i18n.currentLang() || 'de').format(n);
  }

  protected readonly fmtFn = (n: number): string => this.fmt(n);
  protected readonly signedFmt = (n: number): string => (n > 0 ? '+' : n < 0 ? '−' : '') + this.fmt(Math.abs(n));

  /** A bucket key (`YYYY-MM-DD`) as a short local date; anything else stays as it came. */
  protected day(bucket: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(bucket);
    return m ? new Intl.DateTimeFormat(this.i18n.currentLang() || 'de', { day: '2-digit', month: '2-digit' }).format(new Date(+m[1], +m[2] - 1, +m[3])) : bucket;
  }

  protected labels(t: HqTile): string[] {
    return t.buckets.map((b) => this.day(b));
  }

  /** What the balance is made of, and its best and worst bucket (only where there is one). */
  protected readonly facts = computed(() => {
    const a = this.svc.stats()?.auec;
    if (!a || (!a.earned && !a.spent)) return [];
    const out: { key: string; value: string; day?: string; warn?: boolean }[] = [
      { key: 'earned', value: this.fmt(a.earned) },
      { key: 'spent', value: this.fmt(a.spent) },
    ];
    const week = this.svc.stats()!.bucket === 'week' ? 'Week' : '';
    const sorted = [...a.series].sort((x, y) => y.value - x.value);
    const best = sorted[0];
    const worst = sorted[sorted.length - 1];
    if (best?.value > 0) out.push({ key: 'best' + week, value: this.signedFmt(best.value), day: this.day(best.bucket) });
    if (worst?.value < 0) out.push({ key: 'worst' + week, value: this.signedFmt(worst.value), day: this.day(worst.bucket), warn: true });
    return out;
  });

  private buildPreview(): HqTile[] {
    const wave = (n: number, base: number, amp: number, phase = 0) =>
      Array.from({ length: n }, (_, i) => Math.max(0, Math.round(base + amp * Math.sin((i + phase) / 2.2))));
    const t = (id: HqTileId, value: string, sub: string, series: number[], extra: Partial<HqTile> = {}): HqTile => ({
      id, value, sub, series, series2: null, kind: 'bars', buckets: [], empty: false, ...extra,
    });
    return [
      t('auec', '+' + this.fmt(184250), this.i18n.instant('hq.stats.tile.auec.sub', { earned: this.fmt(412000), spent: this.fmt(227750) }), wave(14, 40, 30), { kind: 'signed' }),
      t('missions', this.fmt(23), this.i18n.instant('hq.stats.tile.missions.sub', { n: this.fmt(5.4) }), wave(14, 2, 2, 1)),
      t('contracts', '82 %', this.i18n.instant('hq.stats.tile.contracts.sub', { failed: this.fmt(3), abandoned: this.fmt(2) }), wave(14, 2, 2, 1), { series2: wave(14, 0, 1, 5), kind: 'mirror' }),
      t('deaths', `${this.fmt(4)} / ${this.fmt(2)}`, this.i18n.instant('hq.stats.tile.deaths.sub'), wave(14, 1, 1, 3), { series2: wave(14, 1, 1, 6), kind: 'mirror' }),
      t('crimestat', this.fmt(1), this.i18n.instant('hq.stats.tile.crimestat.sub'), wave(14, 0, 1, 4)),
      t('refinery', this.fmt(3), this.i18n.instant('hq.stats.tile.refinery.sub'), wave(14, 1, 1, 2)),
      t('blueprints', this.fmt(7), this.i18n.instant('hq.stats.tile.blueprints.sub'), wave(14, 1, 1.5, 5)),
      t('fines', this.fmt(2), this.i18n.instant('hq.stats.tile.fines.sub', { amount: this.fmt(4500) }), wave(14, 0, 1, 2)),
      t('fuel', this.fmt(5), this.i18n.instant('hq.stats.tile.fuel.sub'), wave(14, 0, 1.2, 6)),
    ];
  }

  private buildTiles(s: HqStats | null): HqTile[] {
    if (!s) return [];
    const days = s.range === '7d' ? 7 : s.range === '30d' ? 30 : 90;
    const vals = (p: { value: number }[]) => p.map((x) => x.value);
    const keys = (p: { bucket: string }[]) => p.map((x) => x.bucket);
    const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + this.fmt(Math.abs(n));
    const perWeek = this.fmt(Math.round(((s.missions.total / days) * 7) * 10) / 10);
    const t = (id: HqTileId, v: string, sub: string, p: { bucket: string }[], series: number[], zero: boolean, extra: Partial<HqTile> = {}): HqTile => ({
      id, value: v, sub, series, series2: null, kind: 'bars', buckets: keys(p), empty: zero, ...extra,
    });
    const dc = s.deaths_claims;
    const ct = s.contracts;
    const lost = ct.failed + ct.abandoned;
    const finished = s.missions.total + lost;
    return [
      t('auec', sign(s.auec.net), this.i18n.instant('hq.stats.tile.auec.sub', { earned: this.fmt(s.auec.earned), spent: this.fmt(s.auec.spent) }), s.auec.series, vals(s.auec.series), s.auec.earned === 0 && s.auec.spent === 0, { kind: 'signed' }),
      t('missions', this.fmt(s.missions.total), this.i18n.instant('hq.stats.tile.missions.sub', { n: perWeek }), s.missions.series, vals(s.missions.series), s.missions.total === 0),
      t('contracts', finished ? `${Math.round((s.missions.total / finished) * 100)} %` : '–', this.i18n.instant('hq.stats.tile.contracts.sub', { failed: this.fmt(ct.failed), abandoned: this.fmt(ct.abandoned) }), s.missions.series, vals(s.missions.series), finished === 0, { series2: vals(ct.series), kind: 'mirror', warn: lost > s.missions.total }),
      t('deaths', `${this.fmt(dc.deaths)} / ${this.fmt(dc.claims)}`, this.i18n.instant('hq.stats.tile.deaths.sub'), dc.series, dc.series.map((x) => x.deaths), dc.deaths === 0 && dc.claims === 0, { series2: dc.series.map((x) => x.claims), kind: 'mirror' }),
      t('crimestat', this.fmt(s.crimestat.total), this.i18n.instant('hq.stats.tile.crimestat.sub'), s.crimestat.series, vals(s.crimestat.series), s.crimestat.total === 0),
      t('refinery', this.fmt(s.refinery.total), this.i18n.instant('hq.stats.tile.refinery.sub'), s.refinery.series, vals(s.refinery.series), s.refinery.total === 0),
      t('blueprints', this.fmt(s.blueprints.total), this.i18n.instant('hq.stats.tile.blueprints.sub'), s.blueprints.series, vals(s.blueprints.series), s.blueprints.total === 0),
      t('fines', this.fmt(s.fines.total), s.fines.amount > 0 ? this.i18n.instant('hq.stats.tile.fines.sub', { amount: this.fmt(s.fines.amount) }) : this.i18n.instant('hq.stats.tile.fines.subNoAmount'), s.fines.series, vals(s.fines.series), s.fines.total === 0),
      t('fuel', this.fmt(s.fuel.total), this.i18n.instant('hq.stats.tile.fuel.sub'), s.fuel.series, vals(s.fuel.series), s.fuel.total === 0),
    ];
  }
}
