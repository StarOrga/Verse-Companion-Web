import { worldOf, worldStops } from '../world/hq-world.model';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { HQ_PAGE_ICONS } from '../hq-page-nav.service';
import { hqMiningOrder, hqPage, hqProposeLink } from '../hq-routes';
import { formatDuration } from '../mining/data/work-order-payout';
import { STEP_ICON_PATHS } from '../nachschub/step-icons';
import { placeLabel } from '../now/hq-live.util';
import { HqShipArtComponent } from '../ui/hq-ship-art.component';
import { HqStartState } from './hq-start-state';
import { HQ_START_BLOCK_STYLES } from './hq-start.styles';

const ICON = {
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4.5l3 2',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z M12 7.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z',
} as const;

/**
 * Storage and Plan on HQ Start as two equal columns with their real figures (HQ redesign round 4, pin on the three
 * columns: "finde ich gut ..."; the third, statistics, became the banner below). Storage is one real anchor to its
 * page (the fleet, ships · sets · items, where the stock lies, the stale count in the warning colour); Plan shows the
 * Operation in focus with its progress and next steps, the other Operations, running refinery jobs, "Propose Einsätze" as a secondary step while it has none, and the way to
 * planning. Every number comes from the service its page reads; a failed load is an error with retry.
 */
@Component({
  selector: 'sc-hq-start-columns',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, HqShipArtComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (s.stock() === 'error') {
      <section class="col plate" data-col="storage" [attr.aria-label]="'hq.pages.inventar' | translate">
        <span class="kicker"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.inventar" /></svg>{{ 'hq.pages.inventar' | translate }}</span>
        <p class="line err" role="alert">{{ s.stockError()! | translate }}</p>
        <div class="foot">
          <button type="button" scAction tier="secondary" data-retry (click)="s.loadStock()">{{ 'hq.start.retry' | translate }}</button>
          <a class="more" [routerLink]="storage.commands">{{ 'hq.start.bestand.open' | translate }} ›</a>
        </div>
      </section>
    } @else {
      <a class="col plate" data-col="storage" [routerLink]="storage.commands" [attr.aria-label]="'hq.start.bestand.open' | translate">
        <span class="kicker"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.inventar" /></svg>{{ 'hq.pages.inventar' | translate }}</span>
        @if (s.stock() === 'loading') {
          <p class="line" role="status">{{ 'hq.start.loading' | translate }}</p>
        } @else {
          <div class="own">
          <ul class="figs">
            <li><b>{{ fmt(s.ships()) }}</b><span>{{ (s.ships() === 1 ? 'hq.start.storage.ship' : 'hq.start.storage.ships') | translate }}</span></li>
            <li><b>{{ fmt(s.sets()) }}</b><span>{{ (s.sets() === 1 ? 'hq.start.storage.set' : 'hq.start.storage.sets') | translate }}</span></li>
            <li><b>{{ fmt(s.items()) }}</b><span>{{ (s.items() === 1 ? 'hq.start.storage.item' : 'hq.start.storage.items') | translate }}</span></li>
          </ul>
          @if (s.fleet().length) {
            <div class="fleet" aria-hidden="true">
              @for (f of s.fleet(); track f.id) { <sc-hq-ship-art [shipClass]="f.className" /> }
            </div>
          }
          </div>
          @if (places().length) {
            <div class="lies">
              <span class="cap">{{ 'hq.start.storage.where' | translate }}</span>
              <ul class="places">
                @for (p of places(); track p.location) {
                  <li>
                    <i class="orb" aria-hidden="true" [style]="p.orb"></i>
                    <span class="p-n"><b>{{ p.name }}</b>@if (p.sub) { <small>{{ p.sub }}</small> }</span>
                    <span class="p-b" aria-hidden="true"><i [style.transform]="'scaleX(' + p.share + ')'"></i></span>
                    <span class="p-c">{{ fmt(p.count) }}</span>
                  </li>
                }
              </ul>
            </div>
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

    <section class="col plate" data-col="plan" [attr.aria-label]="'hq.pages.planen' | translate">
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
            <b class="op" data-op-name>{{ op.name }}</b>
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
            @if (s.steps().length) {
              <ol class="steps">
                @for (st of s.steps(); track $index; let first = $first) {
                  <li [class.first]="first">
                    <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">@for (d of stepIcon[st.kind]; track d) { <path [attr.d]="d" /> }</svg>
                    <span class="s-n">{{ 'hq.step.kind.' + st.kind | translate }}: {{ st.label }}@if (st.qty !== null) { ×{{ st.qty }} }</span>
                    @if (st.location) { <small>{{ st.location }}</small> }
                  </li>
                }
              </ol>
            }
            @if (s.others().length) {
              <ul class="others">
                @for (o of s.others(); track o.id) {
                  <li><span>{{ o.name }}</span><small>{{ o.done }}/{{ o.total }}</small></li>
                }
              </ul>
            }
          } @else {
            <b class="op">{{ 'hq.start.planen.empty' | translate }}</b>
            <p class="line">{{ 'hq.start.planen.emptyHint' | translate }}</p>
          }
        }
      }
      @for (t of s.refinery(); track t.order.id) {
        <a class="ref" [routerLink]="orderLink(t.order.id)" [class.ready]="t.ready">
          <svg class="ico" viewBox="0 0 24 24" aria-hidden="true">@for (d of stepIcon.refine; track d) { <path [attr.d]="d" /> }</svg>
          <span class="s-n">{{ t.order.name }}</span>
          <b>@if (t.ready) { {{ 'mining.timer.done' | translate }} } @else { @let d = dur(t.leftMs); {{ 'mining.timer.left' | translate: { h: d.h, m: d.m } }} }</b>
        </a>
      }
      <div class="foot">
        @if (s.plan() === 'error') {
          <button type="button" scAction tier="secondary" data-retry (click)="s.ns.reload()">{{ 'hq.start.retry' | translate }}</button>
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
      /* The fleet as a row of ships standing in the hangar light, over the figures. */
      .own { display: flex; align-items: flex-end; gap: var(--sc-space-5, 24px); margin: var(--sc-space-2, 8px) 0; }
      .fleet { flex: 1 1 0; min-width: 0; display: flex; gap: var(--sc-space-1, 4px); height: 72px; overflow: hidden; border-bottom: 1px solid color-mix(in srgb, var(--sc-accent) 25%, transparent); background: radial-gradient(60% 100% at 50% 100%, color-mix(in srgb, var(--sc-accent) 16%, transparent), transparent); }
      .fleet > * { flex: 1 1 0; min-width: 0; height: 64px; --sc-img-max-h: 64px; }
      .cap { color: var(--sc-fg-2); font-size: 0.8125rem; }
      .lies { display: grid; gap: var(--sc-space-2, 8px); }
      .places, .steps, .others { display: grid; gap: var(--sc-space-1, 4px); margin: 0; padding: 0; list-style: none; }
      .orb { width: 24px; height: 24px; border-radius: 50%; box-shadow: inset -5px -3px 7px rgb(0 0 0 / 0.7), 0 0 8px color-mix(in srgb, var(--orb) 45%, transparent); background: radial-gradient(circle at 32% 28%, var(--orb-hi), var(--orb) 48%, var(--orb-lo)); }
      .places li { display: grid; grid-template-columns: 24px minmax(0, 5fr) minmax(0, 4fr) 2.5ch; align-items: center; gap: var(--sc-space-3, 12px); min-height: 32px; font-size: 0.875rem; }
      .p-n { display: flex; align-items: baseline; gap: var(--sc-space-2, 8px); min-width: 0; }
      .p-n b { color: var(--sc-fg-0); font-weight: 600; white-space: nowrap; }
      small { color: var(--sc-fg-2); font-size: 0.8125rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .p-b { height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--sc-accent) 14%, transparent); overflow: hidden; }
      .p-b i { display: block; height: 100%; background: linear-gradient(90deg, color-mix(in srgb, var(--sc-accent) 45%, transparent), var(--sc-accent)); transform-origin: 0 50%; }
      .p-c { color: var(--sc-fg-0); font-variant-numeric: tabular-nums; text-align: right; }
      .steps li, .ref { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: var(--sc-space-3, 12px); min-height: 32px; font-size: 0.875rem; color: var(--sc-fg-1); }
      .steps .ico, .ref .ico { color: color-mix(in srgb, var(--sc-accent) 70%, var(--sc-fg-2)); }
      .steps .first { color: var(--sc-fg-0); }
      .steps .first .ico { color: var(--sc-accent); }
      .s-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .others { padding-top: var(--sc-space-2, 8px); border-top: 1px solid var(--sc-border); }
      .others li { display: flex; justify-content: space-between; gap: var(--sc-space-3, 12px); font-size: 0.875rem; line-height: 1.5; }
      .others span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .ref { margin-top: var(--sc-space-1, 4px); padding: 0 var(--sc-space-3, 12px); border-radius: 4px; background: color-mix(in srgb, var(--sc-accent) 7%, transparent); text-decoration: none; }
      .ref:hover { background: color-mix(in srgb, var(--sc-accent) 14%, transparent); }
      .ref:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .ref b { color: var(--sc-fg-0); font-weight: 600; font-variant-numeric: tabular-nums; }
      .ref.ready b, .ref.ready .ico { color: var(--sc-warning); }
      @media (pointer: coarse) { .ref { min-height: 48px; } }
      .n { min-width: 1.5em; padding: 0 var(--sc-space-2, 8px); border-radius: 999px; background: color-mix(in srgb, var(--sc-accent) 18%, transparent); color: var(--sc-accent); font: 500 0.8125rem / 1.5 var(--sc-font-body); letter-spacing: 0; text-align: center; }
      .figs { display: flex; gap: var(--sc-space-6, 32px); margin: 0; padding: 0; list-style: none; }
      .figs b { display: block; color: var(--sc-fg-0); font: 500 1.75rem / 1.1 var(--sc-font-display); }
      .figs span { color: var(--sc-fg-2); font-size: 0.8125rem; }
      .line { display: flex; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; font-size: 0.875rem; overflow-wrap: anywhere; }
      .line .ico { width: 16px; height: 16px; }
      .line b { color: var(--sc-fg-0); font-weight: 600; }
      .op { display: block; margin: var(--sc-space-3, 12px) 0 0; color: var(--sc-fg-0); font: 500 1.25rem / 1.25 var(--sc-font-display); letter-spacing: 0.02em; overflow-wrap: anywhere; }
      .prog { display: flex; align-items: center; gap: var(--sc-space-3, 12px); margin: var(--sc-space-1, 4px) 0; font-size: 0.875rem; white-space: nowrap; }
      .prog b { color: var(--sc-fg-0); }
      .track { flex: 1 1 auto; height: 4px; border-radius: 2px; background: color-mix(in srgb, var(--sc-accent) 20%, transparent); overflow: hidden; }
      .track i { display: block; height: 100%; background: var(--sc-accent); }
      /* Both columns close on one line: the Storage link and the Plan foot take the same row height. */
      .more.end { display: inline-flex; align-items: center; min-height: 36px; margin-top: auto; }
      .foot { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-3, 12px); min-height: 36px; margin-top: auto; }
      @media (max-width: 720px) {
        :host { grid-template-columns: minmax(0, 1fr); gap: var(--sc-space-3, 12px); }
        .own { flex-direction: column-reverse; align-items: stretch; gap: var(--sc-space-3, 12px); }
        .fleet { flex: none; }
        .col { min-height: 0; padding: var(--sc-space-4, 16px); }
        .more.end, .foot { min-height: 48px; }
        .act { min-height: 48px; }
      }
      /* One page, one window: the lists show their first rows, the count chip and the links lead to the rest. */
      @media (min-width: 1100px) and (max-height: 1079px) {
        .col { position: relative; gap: var(--sc-space-1, 4px); padding-block: var(--sc-space-3, 12px); }
        .cap, .others, .places li:nth-child(n + 4) { display: none; }
        .places li, .steps li { min-height: 28px; }
        .own { margin: 0 0 var(--sc-space-1, 4px); }
        .op { margin-top: var(--sc-space-1, 4px); }
        a.col > .line.warn { position: absolute; left: 20px; bottom: var(--sc-space-3, 12px); min-height: 36px; }
        a.col > .more.end { align-self: flex-end; }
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
  protected readonly stepIcon = STEP_ICON_PATHS;
  protected readonly orderLink = hqMiningOrder;
  protected readonly dur = formatDuration;

  protected readonly places = computed(() => {
    this.lang();
    return this.s.places().map((p) => {
      const c = worldStops(worldOf(p.sub, p.location));
      return { ...p, name: placeLabel(p.location, this.i18n.getCurrentLang()), orb: { '--orb-hi': c.high, '--orb': c.mid, '--orb-lo': c.low } };
    });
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
