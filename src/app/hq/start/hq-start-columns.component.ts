import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { HQ_PAGE_ICONS } from '../hq-page-nav.service';
import { hqPage, hqProposeLink } from '../hq-routes';
import { placeLabel } from '../now/hq-live.util';
import { HqStartState } from './hq-start-state';
import { HQ_START_BLOCK_STYLES } from './hq-start.styles';

const ICON = {
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4.5l3 2',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z M12 7.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z',
} as const;

/**
 * Storage and Plan on HQ Start as two equal columns with their real figures (HQ redesign round 4, pin on the three
 * columns: "finde ich gut ..."; the third, statistics, became the banner below). Storage is one real anchor to its
 * page (ships · sets · items, the place that holds most, the stale count in the warning colour); Plan shows the
 * Operation in focus with its progress, "Propose Einsätze" as a secondary step while it has none, and the way to
 * planning. Every number comes from the service its page reads; a failed load is an error with retry.
 */
@Component({
  selector: 'sc-hq-start-columns',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (s.stock() === 'error') {
      <section class="col frame" data-col="storage" [attr.aria-label]="'hq.pages.inventar' | translate">
        <span class="kicker"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.inventar" /></svg>{{ 'hq.pages.inventar' | translate }}</span>
        <p class="line err" role="alert">{{ s.stockError()! | translate }}</p>
        <div class="foot">
          <button type="button" class="retry" (click)="s.loadStock()">{{ 'hq.start.retry' | translate }}</button>
          <a class="more" [routerLink]="storage.commands">{{ 'hq.start.bestand.open' | translate }} ›</a>
        </div>
      </section>
    } @else {
      <a class="col frame" data-col="storage" [routerLink]="storage.commands" [attr.aria-label]="'hq.start.bestand.open' | translate">
        <span class="kicker"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.inventar" /></svg>{{ 'hq.pages.inventar' | translate }}</span>
        @if (s.stock() === 'loading') {
          <p class="line" role="status">{{ 'hq.start.loading' | translate }}</p>
        } @else {
          <ul class="figs">
            <li><b>{{ fmt(s.ships()) }}</b><span>{{ (s.ships() === 1 ? 'hq.start.storage.ship' : 'hq.start.storage.ships') | translate }}</span></li>
            <li><b>{{ fmt(s.sets()) }}</b><span>{{ (s.sets() === 1 ? 'hq.start.storage.set' : 'hq.start.storage.sets') | translate }}</span></li>
            <li><b>{{ fmt(s.items()) }}</b><span>{{ (s.items() === 1 ? 'hq.start.storage.item' : 'hq.start.storage.items') | translate }}</span></li>
          </ul>
          @if (topPlace(); as top) {
            <p class="line">
              <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon.pin" /></svg>
              <span>{{ 'hq.start.storage.topPlace' | translate }} <b>{{ top.name }}</b>@if (top.sub) { · {{ top.sub }} }</span>
            </p>
          }
          @if (s.staleDays(); as n) {
            <p class="line warn">
              <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon.clock" /></svg>
              <span>{{ 'hq.start.bestand.stale' | translate: { n } }}</span>
            </p>
          }
        }
        <span class="more end">{{ 'hq.start.bestand.open' | translate }} ›</span>
      </a>
    }

    <section class="col frame" data-col="plan" [attr.aria-label]="'hq.pages.planen' | translate">
      <span class="kicker">
        <svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.planen" /></svg>{{ 'hq.pages.planen' | translate }}
        @if (s.plan() === 'ready' && s.operations() > 0) {
          <b class="n" aria-hidden="true">{{ s.operations() }}</b>
          <span class="sc-sr-only">{{ 'hq.supplies.buttonAria' | translate: { count: s.operations() } }}</span>
        }
      </span>
      @switch (s.plan()) {
        @case ('loading') {
          <p class="line" role="status">{{ 'hq.start.loading' | translate }}</p>
        }
        @case ('error') {
          <p class="line err" role="alert">{{ s.ns.error()! | translate }}</p>
        }
        @default {
          @if (s.operation(); as op) {
            @if (s.operations() > 1) { <p class="op">{{ op.name }}</p> }
            <span class="prog" role="status">
              <span class="track"><i [style.width.%]="op.total ? (op.done / op.total) * 100 : 0"></i></span>
              <span><b>{{ op.done }}/{{ op.total }}</b> {{ 'hq.panel.positions' | translate }}</span>
            </span>
            <p class="line">
              @if (op.einsaetze === 0) {
                {{ 'hq.panel.noEinsaetze' | translate }}
              } @else {
                {{ 'hq.start.plan.einsaetze' | translate: { done: op.einsaetzeDone, total: op.einsaetze } }}
              }
            </p>
          } @else {
            <p class="op">{{ 'hq.start.planen.empty' | translate }}</p>
            <p class="line">{{ 'hq.start.planen.emptyHint' | translate }}</p>
          }
        }
      }
      <div class="foot">
        @if (s.plan() === 'error') {
          <button type="button" class="retry" (click)="s.ns.reload()">{{ 'hq.start.retry' | translate }}</button>
        } @else if (proposeFor(); as id) {
          @let l = propose(id);
          <a scAction tier="secondary" class="act" [routerLink]="l.commands" [queryParams]="l.queryParams">{{ 'hq.panel.proposeEinsaetze' | translate }}</a>
        } @else {
          <span></span>
        }
        <a class="more" [routerLink]="planen.commands">{{ 'hq.start.planen.open' | translate }} ›</a>
      </div>
    </section>
  `,
  styles: [
    HQ_START_BLOCK_STYLES,
    `
      :host { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sc-space-4, 16px); }
      .col { display: flex; flex-direction: column; gap: var(--sc-space-2, 8px); min-width: 0; min-height: 192px; box-sizing: border-box; padding: var(--sc-space-4, 16px) 20px; text-decoration: none; }
      a.col:hover { border-color: color-mix(in srgb, var(--sc-accent) 60%, transparent); }
      a.col:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .col > .kicker { width: 100%; }
      .n { min-width: 1.5em; padding: 0 var(--sc-space-2, 8px); border-radius: 999px; background: color-mix(in srgb, var(--sc-accent) 18%, transparent); color: var(--sc-accent); font: 500 0.8125rem / 1.5 var(--sc-font-body); letter-spacing: 0; text-align: center; }
      .figs { display: flex; gap: var(--sc-space-6, 32px); margin: var(--sc-space-3, 12px) 0 var(--sc-space-2, 8px); padding: 0; list-style: none; }
      .figs b { display: block; color: var(--sc-fg-0); font: 500 1.75rem / 1.1 var(--sc-font-display); }
      .figs span { color: var(--sc-fg-2); font-size: 0.8125rem; }
      .line { display: flex; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; font-size: 0.875rem; overflow-wrap: anywhere; }
      .line .ico { width: 16px; height: 16px; }
      .line b { color: var(--sc-fg-0); font-weight: 600; }
      .op { margin: var(--sc-space-3, 12px) 0 0; color: var(--sc-fg-0); font: 500 1.25rem / 1.25 var(--sc-font-display); letter-spacing: 0.02em; overflow-wrap: anywhere; }
      .prog { display: flex; align-items: center; gap: var(--sc-space-3, 12px); margin: var(--sc-space-1, 4px) 0; font-size: 0.875rem; white-space: nowrap; }
      .kicker + .prog { margin-top: var(--sc-space-4, 16px); }
      .prog b { color: var(--sc-fg-0); }
      .track { flex: 1 1 auto; height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--sc-accent) 20%, transparent); overflow: hidden; }
      .track i { display: block; height: 100%; background: var(--sc-accent); }
      /* Both columns close on one line: the Storage link and the Plan foot take the same row height. */
      .more.end { display: inline-flex; align-items: center; min-height: 36px; margin-top: auto; }
      .foot { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-3, 12px); min-height: 36px; margin-top: auto; }
      @media (max-width: 720px) {
        :host { grid-template-columns: minmax(0, 1fr); gap: var(--sc-space-3, 12px); }
        .col { min-height: 0; padding: var(--sc-space-4, 16px); }
        .more.end, .foot { min-height: 48px; }
        .act { min-height: 48px; }
      }
    `,
  ],
})
export class HqStartColumnsComponent {
  protected readonly s = inject(HqStartState);
  private readonly i18n = inject(TranslateService);
  private readonly lang = translateTick(this.i18n);

  protected readonly icons = HQ_PAGE_ICONS;
  protected readonly icon = ICON;
  protected readonly storage = hqPage('inventar');
  protected readonly planen = hqPage('planen');
  protected readonly propose = hqProposeLink;

  protected readonly topPlace = computed(() => {
    this.lang();
    const top = this.s.topPlace();
    return top ? { name: placeLabel(top.location, this.i18n.getCurrentLang()), sub: top.sub } : null;
  });

  /**
   * The Operation "Propose Einsätze" is offered for, as the column's secondary step; null while the Next-step card
   * already carries that very step as the page's primary action (never the same action twice on one page).
   */
  protected readonly proposeFor = computed(() => {
    const op = this.s.operation();
    if (!op?.proposable) return null;
    const next = this.s.next();
    return next.kind === 'plan' && next.id === op.id ? null : op.id;
  });

  protected fmt(n: number): string {
    return new Intl.NumberFormat(this.i18n.getCurrentLang() || undefined).format(n);
  }
}
