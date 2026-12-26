import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { loadPerAccount } from '../data/hq-account-change';
import { HQ_PAGE_ICONS } from '../hq-page-nav.service';
import { hqPage } from '../hq-routes';
import { HqInsight, HqInsightText, HqInsightValue, INSIGHT_SHOWN } from './hq-insights';
import { durationParts, signedText } from './hq-start-format';
import { HqStartInsightsService, INSIGHT_DAYS } from './hq-start-insights.service';
import { HQ_START_BLOCK_STYLES } from './hq-start.styles';

interface ShownInsight {
  readonly id: string;
  readonly label: string;
  readonly line: string;
  readonly basis: string | null;
  readonly warn: boolean;
}

/**
 * The statistics banner of HQ Start, across the page under the two columns (HQ redesign round 5, on the news banner
 * of variant 2: "kein news, eher statistik! die aber intelligent"). The frame, place and head of that banner, filled
 * with the reader's own statistics as insights ({@link hqInsights}): the most relevant one as the lead in display
 * type, two more beside it, "Stats ›" to the page. Visibly quieter than the Next-step card (round 4: "tertiary
 * sichtbar info"): no action, the column frame, running text in the quiet colour. With no statistics yet it is one
 * quiet line that says so: never invented figures, never the empty frame.
 */
@Component({
  selector: 'sc-hq-start-band',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shown().length; as n) {
      <section class="band frame" [class.solo]="n === 1" [attr.aria-label]="'hq.pages.statistik' | translate">
        <div class="lead">
          <span class="kicker"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon" /></svg>{{ 'hq.pages.statistik' | translate }}</span>
          @let lead = shown()[0];
          <div class="top" [attr.data-insight]="lead.id">
            <span class="label">{{ lead.label }} · {{ 'hq.start.insights.period' | translate: { days: days } }}</span>
            <p class="lead-line" [class.warn]="lead.warn">{{ lead.line }}</p>
            @if (lead.basis) { <p class="basis">{{ lead.basis }}</p> }
          </div>
        </div>
        @if (n > 1) {
          <ul class="rest">
            @for (x of shown().slice(1); track x.id) {
              <li [attr.data-insight]="x.id">
                <span class="label">{{ x.label }}</span>
                <p class="line" [class.warn]="x.warn">{{ x.line }}</p>
                @if (x.basis) { <p class="basis">{{ x.basis }}</p> }
              </li>
            }
          </ul>
        }
        <a class="more" [routerLink]="stats.commands">{{ 'hq.pages.statistik' | translate }} ›</a>
      </section>
    } @else {
      <!-- No frame without content: loading, a failed read or "nothing yet" is one quiet line. -->
      <p class="quiet" [attr.aria-label]="'hq.pages.statistik' | translate">
        @if (svc.error()) {
          <span class="warn" role="alert">{{ svc.error()! | translate }}</span>
          <button type="button" scAction tier="secondary" data-retry (click)="svc.load()">{{ 'hq.start.retry' | translate }}</button>
        } @else if (!svc.loaded()) {
          <span role="status">{{ 'hq.start.loading' | translate }}</span>
        } @else {
          <span data-empty>{{ 'hq.start.insights.empty' | translate: { days: days } }}</span>
        }
        <a class="more" [routerLink]="stats.commands">{{ 'hq.pages.statistik' | translate }} ›</a>
      </p>
    }
  `,
  styles: [
    HQ_START_BLOCK_STYLES,
    `
      :host { display: block; }
      /* ds-new: statistics banner of HQ Start (the lead insight in display type, two more side by side); the frame is the
         columns' quiet one, so it never competes with the Next-step card. */
      .band { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 9fr) auto; column-gap: var(--sc-space-5, 24px); align-items: stretch; padding: var(--sc-space-4, 16px) 20px; }
      .band.solo { grid-template-columns: minmax(0, 1fr) auto; }
      .lead { display: flex; flex-direction: column; gap: var(--sc-space-1, 4px); min-width: 0; }
      .top { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); margin-top: var(--sc-space-3, 12px); }
      .label { color: var(--sc-fg-2); font: 400 0.8125rem / 1.2 var(--sc-font-body); letter-spacing: 0.12em; text-transform: uppercase; }
      .lead-line { margin: 0; color: var(--sc-fg-0); font: 500 1.125rem / 1.35 var(--sc-font-display); letter-spacing: 0.02em; overflow-wrap: anywhere; }
      .basis { margin: 0; color: var(--sc-fg-2); font-size: 0.8125rem; line-height: 1.4; overflow-wrap: anywhere; }
      .rest { display: flex; margin: 0; padding: 0; list-style: none; min-width: 0; }
      .rest > li { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); padding: var(--sc-space-1, 4px) var(--sc-space-4, 16px); border-left: 1px solid var(--sc-border); }
      /* Running text in the quiet colour: only the lead speaks up. */
      .line { margin: 0; color: var(--sc-fg-2); font-size: 0.875rem; line-height: 1.35; overflow-wrap: anywhere; }
      .lead-line.warn, .line.warn { color: var(--sc-warning); }
      .band > .more { align-self: flex-end; padding-bottom: var(--sc-space-1, 4px); }
      /* ds-new: the banner's empty state: one tertiary line, no card. */
      .quiet { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-1, 4px) var(--sc-space-3, 12px); margin: 0; color: var(--sc-fg-2); font: 400 0.8125rem / 1.4 var(--sc-font-body); }
      .quiet .more { font-size: inherit; }
      /* On the star chart: one quiet line, the lead insight and the way to the page. */
      :host-context(.hq-chart) .band { display: flex; align-items: baseline; justify-content: flex-end; gap: var(--sc-space-3, 12px); padding: 0; border: 0; background: none; }
      :host-context(.hq-chart) :is(.rest, .kicker, .label, .basis) { display: none; }
      :host-context(.hq-chart) .top { margin: 0; }
      :host-context(.hq-chart) .lead-line { color: var(--sc-fg-1); font: 400 0.875rem / 1.4 var(--sc-font-body); letter-spacing: 0; }
      :host-context(.hq-chart) .band > .more { align-self: auto; padding: 0; }
      @media (max-width: 720px) {
        :host-context(.hq-chart) .band { justify-content: space-between; }
        .band, .band.solo { grid-template-columns: minmax(0, 1fr); row-gap: var(--sc-space-3, 12px); padding: var(--sc-space-4, 16px); }
        .rest { flex-direction: column; }
        .rest > li { gap: var(--sc-space-1, 4px); padding: var(--sc-space-2, 8px) 0; border-left: 0; border-top: 1px solid var(--sc-border); }
        .band > .more { align-self: flex-start; padding: 0; display: inline-flex; align-items: center; min-height: 48px; }
        .quiet { display: grid; grid-template-columns: minmax(0, 1fr) auto; }
        .quiet .more { display: inline-flex; align-items: center; min-height: 48px; }
      }
    `,
  ],
})
export class HqStartBandComponent {
  protected readonly svc = inject(HqStartInsightsService);
  private readonly i18n = inject(TranslateService);
  private readonly lang = translateTick(this.i18n);

  protected readonly icon = HQ_PAGE_ICONS.statistik;
  protected readonly stats = hqPage('statistik');
  protected readonly days = INSIGHT_DAYS;

  /** The top three, their sentences ready in the reader's language. */
  protected readonly shown = computed<ShownInsight[]>(() => {
    this.lang();
    return this.svc.insights().slice(0, INSIGHT_SHOWN).map((x) => this.render(x));
  });

  constructor() {
    loadPerAccount(() => void this.svc.load());
  }

  private render(x: HqInsight): ShownInsight {
    return {
      id: x.id,
      label: this.i18n.instant('hq.start.insights.label.' + x.label) as string,
      line: this.say(x.line),
      basis: x.basis ? this.say(x.basis) : null,
      warn: x.warn,
    };
  }

  private say(t: HqInsightText): string {
    const params: Record<string, string> = {};
    for (const [k, v] of Object.entries(t.params)) params[k] = this.format(v);
    return this.i18n.instant(t.key, params) as string;
  }

  private format(v: HqInsightValue): string {
    const lang = this.i18n.getCurrentLang() || undefined;
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return new Intl.NumberFormat(lang).format(v);
    if ('signed' in v) return signedText(v.signed, lang);
    if ('date' in v) return new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'long', timeZone: v.date.length === 10 ? 'UTC' : undefined }).format(new Date(v.date));
    const { h, m } = durationParts(v.ms);
    return this.i18n.instant(h > 0 ? 'hq.logbook.durH' : 'hq.logbook.durM', { h, m }) as string;
  }
}
