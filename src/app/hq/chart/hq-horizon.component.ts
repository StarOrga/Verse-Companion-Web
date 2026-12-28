import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { HqEinsatzService } from '../data/hq-einsatz.service';
import { HQ_EINSATZ_PARAM, hqMiningOrder, hqPage } from '../hq-routes';
import { formatDuration } from '../mining/data/work-order-payout';
import { CHART_STYLES } from './hq-chart.styles';
import { HqPlacesService } from './hq-places.service';

export interface HorizonEvent {
  readonly id: string;
  readonly at: number;
  readonly kind: 'quantum' | 'contract' | 'refinery' | 'einsatz';
  /** What it is about: a place, a mission, an order, an Einsatz. */
  readonly name: string;
  readonly link: string[] | null;
  readonly params?: Record<string, string>;
}

const SHOWN = 5;
const HOUR = 3_600_000;

/** Soonest first; what is over for more than an hour is no horizon any more (a ready refinery order stays: it waits). */
export function horizonOf(events: readonly HorizonEvent[], now: number): HorizonEvent[] {
  return events.filter((e) => Number.isFinite(e.at) && (e.kind === 'refinery' || e.at > now - (e.kind === 'einsatz' ? HOUR : 0))).sort((a, b) => a.at - b.at).slice(0, SHOWN);
}

/**
 * What is coming, on one line across the page: the running quantum jump, the end of the mission, refinery orders and
 * planned Einsätze, in the order they happen. Nothing ahead: the strip is not there.
 */
@Component({
  selector: 'sc-hq-horizon',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (events().length) {
      <section class="line" [attr.aria-label]="'hq.chart.horizon.title' | translate">
        <h3>{{ 'hq.chart.horizon.title' | translate }}</h3>
        <ol>
          @for (e of events(); track e.id) {
            <li [attr.data-kind]="e.kind" [class.due]="e.at <= places.clock()">
              <a [routerLink]="e.link" [queryParams]="e.params ?? null">
                <b class="num">{{ when(e) }}</b>
                <span class="what">{{ 'hq.chart.horizon.' + e.kind | translate }}</span>
                <span class="nm">{{ e.name }}</span>
              </a>
            </li>
          }
        </ol>
      </section>
    }
  `,
  styles: [
    CHART_STYLES,
    `
      :host { display: block; }
      /* ds-new: horizon: events as beats on one line, time in display type. */
      .line { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: start; gap: var(--sc-space-4, 16px); }
      h3 { padding-top: 14px; }
      ol { display: flex; border-top: 1px solid color-mix(in srgb, var(--sc-accent) 35%, transparent); overflow-x: auto; scrollbar-width: none; }
      li { position: relative; flex: 1 1 0; min-width: 132px; max-width: 280px; }
      li::before { content: ''; position: absolute; top: -4px; left: 0; width: 7px; height: 7px; border-radius: 50%; background: var(--sc-accent); }
      li.due::before { background: var(--sc-warning); box-shadow: 0 0 10px var(--sc-warning); }
      a { display: grid; gap: 2px; padding: 12px 16px 4px 0; color: var(--sc-fg-1); text-decoration: none; }
      a:hover .nm { color: var(--sc-accent); }
      a:focus-visible { outline: 1px solid transparent; border-radius: 4px; box-shadow: var(--sc-focus-ring); }
      b { color: var(--sc-fg-0); font: 600 1.0625rem / 1.2 var(--sc-font-display); }
      .due b { color: var(--sc-warning); }
      .what { color: var(--sc-fg-2); font-size: 0.8125rem; }
      .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.875rem; }
      @media (min-width: 1024px) and (max-height: 819px) { a { padding-top: 8px; } h3 { padding-top: 8px; } .what { display: none; } }
      @media (max-width: 1023px) { .line { grid-template-columns: minmax(0, 1fr); gap: 12px; } h3 { padding: 0; } li { flex: 0 0 156px; } ol { overflow-y: hidden; padding-top: 4px; margin-top: -4px; border-top: 0; background: linear-gradient(color-mix(in srgb, var(--sc-accent) 35%, transparent) 0 0) 0 4px / 100% 1px no-repeat; } li::before { top: -3px; } }
    `,
  ],
})
export class HqHorizonComponent {
  protected readonly places = inject(HqPlacesService);
  private readonly einsaetze = inject(HqEinsatzService);
  private readonly i18n = inject(TranslateService);
  private readonly lang = translateTick(this.i18n);

  protected readonly events = computed<HorizonEvent[]>(() => {
    const now = this.places.clock();
    const g = this.places.game();
    const live = hqPage('jetzt').commands as string[];
    const out: HorizonEvent[] = [];
    if (g?.quantum?.etaSeconds != null) out.push({ id: 'q', at: this.places.heardAt() + g.quantum.etaSeconds * 1000, kind: 'quantum', name: g.quantum.destination ?? '', link: live });
    if (g?.contract?.endsAt) out.push({ id: 'c', at: Date.parse(g.contract.endsAt), kind: 'contract', name: g.contract.title, link: live });
    for (const p of this.places.places()) {
      for (const r of p.refinery) out.push({ id: r.order.id, at: r.ready ? now - 1 : now + r.leftMs, kind: 'refinery', name: `${r.order.name} · ${p.name}`, link: hqMiningOrder(r.order.id) });
    }
    for (const e of this.einsaetze.upcoming()) {
      if (e.plannedAt) out.push({ id: e.id, at: Date.parse(e.plannedAt), kind: 'einsatz', name: e.title, link: hqPage('planen').commands as string[], params: { [HQ_EINSATZ_PARAM]: e.id } });
    }
    return horizonOf(out, now);
  });

  protected when(e: HorizonEvent): string {
    this.lang();
    const lang = this.i18n.getCurrentLang() || undefined;
    const left = e.at - this.places.clock();
    if (left <= 0) return this.i18n.instant('hq.chart.horizon.now') as string;
    if (left < 12 * HOUR) {
      const { h, m } = formatDuration(left);
      return this.i18n.instant(h ? 'hq.logbook.durH' : 'hq.logbook.durM', { h, m }) as string;
    }
    return new Intl.DateTimeFormat(lang, { weekday: 'short', hour: '2-digit', minute: '2-digit', ...(left > 6 * 24 * HOUR ? { weekday: undefined, day: 'numeric', month: 'short' } : {}) }).format(e.at);
  }
}
