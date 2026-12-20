import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { CountUp } from '../codex/holo/count-up';
import { LocaleService } from '../core/locale/locale.service';
import { ScDatePipe } from '../core/locale/sc-date.pipe';
import { Cadence, Interval, ReleaseStats, interval } from './release-stats';

/** A touch longer than the codex strip's count: the tally is the page's opening beat. */
const STATS_COUNT_MS = 1400;

type Kind = 'major' | 'minor' | 'patch';

const EVERY_KEY: Readonly<Record<Interval['unit'], string>> = { hour: 'everyHour', hours: 'everyHours', day: 'everyDay', days: 'everyDays' };

/**
 * The release tally above the "What's New" timeline (#524): releases so far
 * across every app, the web app's release rhythm, and the record day
 * (release-stats.ts). On page load the three tiles rise in one after another,
 * a light line draws along each top edge and the numbers count up; under
 * reduced motion everything stands at its final value at once.
 */
@Component({
  selector: 'sc-release-stats',
  standalone: true,
  imports: [TranslatePipe, ScDatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let s = stats();
    <section class="stats" [attr.aria-label]="'releaseNotes.stats.aria' | translate">
      <ul class="tiles sc-enter-stagger">
        <li class="tile tile-total">
          <span class="label">{{ 'releaseNotes.stats.total' | translate }}</span>
          <span class="big">{{ num('total', s.total) }}</span>
          <span class="note apps">
            @for (a of s.apps; track a.app; let last = $last) {
              <span class="app">{{ (a.app === 'web' ? 'releaseNotes.stats.web' : 'releaseNotes.area.' + a.app) | translate }} {{ num('app-' + a.app, a.count) }}</span>
              @if (!last) { <span class="sep" aria-hidden="true">·</span> }
            }
          </span>
        </li>
        <li class="tile tile-rhythm">
          <span class="label">{{ 'releaseNotes.stats.cadence' | translate }}</span>
          <dl class="rhythm">
            @for (k of kinds; track k) {
              <div class="row">
                <dt>{{ 'releaseNotes.stats.' + k | translate }}</dt>
                <dd>
                  @if (s[k]; as c) {
                    @let i = span(c);
                    {{ 'releaseNotes.stats.' + i.key | translate: { value: num('every-' + k, i.value, i.digits) } }}
                  } @else if (k === 'major') {
                    <span class="none">{{ 'releaseNotes.stats.noMajor' | translate: { major: s.currentMajor } }}</span>
                  } @else {
                    <span class="none">{{ 'releaseNotes.stats.none' | translate }}</span>
                  }
                </dd>
              </div>
            }
          </dl>
          <span class="note">{{ 'releaseNotes.stats.cadenceNote' | translate: { date: (day(s.since) | scDate) } }}</span>
        </li>
        @if (s.record; as r) {
          <li class="tile tile-record">
            <span class="label">{{ 'releaseNotes.stats.record' | translate }}</span>
            <span class="big">{{ num('record', r.count) }}</span>
            <span class="note">{{ 'releaseNotes.stats.recordNote' | translate: { date: (day(r.date) | scDate) } }}</span>
          </li>
        }
      </ul>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .tiles {
      list-style: none; margin: 0; padding: 0;
      display: grid; grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr)); gap: var(--sc-space-4) var(--sc-space-5);
    }
    /* ds-new: stat tile of a tally strip (label, counted number, note) under a drawn top line — no catalog entry yet */
    .tile {
      position: relative; min-width: 0;
      display: flex; flex-direction: column; gap: var(--sc-space-1);
      padding-top: var(--sc-space-3);
      border-top: 1px solid var(--sc-border);
    }
    .tile::before {
      content: ''; position: absolute; left: 0; right: 0; top: -1px; height: 1px;
      background: linear-gradient(90deg, var(--sc-accent), transparent);
      transform-origin: left center;
      animation: rs-draw 900ms var(--sc-e-out, cubic-bezier(0.2, 0.7, 0.2, 1)) backwards;
      animation-delay: calc(var(--sc-enter-i, 0) * 80ms + 120ms);
    }
    @keyframes rs-draw { from { transform: scaleX(0); opacity: 0; } }
    .label {
      color: var(--sc-accent); font-family: var(--sc-font-display);
      font-size: 0.8125rem; letter-spacing: 0.09em; text-transform: uppercase;
    }
    .big {
      color: var(--sc-fg-1); font-family: var(--sc-font-display); font-size: 2rem; line-height: 1.15;
      letter-spacing: 0.02em; font-variant-numeric: tabular-nums;
    }
    .note { color: var(--sc-fg-2); font-size: 0.8125rem; line-height: 1.5; }
    .apps { display: flex; flex-wrap: wrap; gap: 0 var(--sc-space-1); }
    .app { white-space: nowrap; font-variant-numeric: tabular-nums; }
    /* Label column sized by the longest kind, values start in one line beside it. */
    .rhythm { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: var(--sc-space-1) var(--sc-space-4); align-items: baseline; }
    .row { display: contents; }
    .row dt { color: var(--sc-fg-2); font-size: 0.875rem; }
    .row dd {
      margin: 0; color: var(--sc-fg-1); font-family: var(--sc-font-display); font-size: 1.05rem;
      letter-spacing: 0.02em; font-variant-numeric: tabular-nums;
    }
    .row .none { color: var(--sc-fg-2); font-family: var(--sc-font-body); font-size: 0.8125rem; letter-spacing: 0; }

    /* Phones: the two single numbers share a row, the rhythm runs below them. */
    @media (max-width: 560px) {
      .tiles { grid-template-columns: 1fr 1fr; gap: var(--sc-space-4); }
      .tile-rhythm { grid-column: 1 / -1; order: 1; }
      .big { font-size: 1.75rem; }
    }
    @media (prefers-reduced-motion: reduce) {
      .tiles.sc-enter-stagger > *, .tile::before { animation: none; }
    }
  `],
})
export class ReleaseStatsComponent implements OnDestroy {
  readonly stats = input.required<ReleaseStats>();

  private readonly locale = inject(LocaleService);
  private readonly still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  protected readonly counter = new CountUp(this.still, STATS_COUNT_MS);
  protected readonly kinds: readonly Kind[] = ['major', 'minor', 'patch'];

  private readonly formats = computed(() => {
    const locale = this.locale.intlLocale();
    return [0, 1].map((d) => new Intl.NumberFormat(locale, { minimumFractionDigits: d, maximumFractionDigits: d }));
  });

  /** A counted number, formatted for the locale. */
  num(key: string, target: number, digits: 0 | 1 = 0): string {
    return this.formats()[digits].format(this.counter.value(key, target));
  }

  /** The i18n key and value of an average interval ("every 17 h", "daily"). */
  span(c: Cadence): Interval & { key: string } {
    const i = interval(c.days);
    return { ...i, key: EVERY_KEY[i.unit] };
  }

  /** `YYYY-MM-DD` as a local calendar date for the ScDatePipe. */
  day(ymd: string): Date {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  ngOnDestroy(): void {
    this.counter.dispose();
  }
}
