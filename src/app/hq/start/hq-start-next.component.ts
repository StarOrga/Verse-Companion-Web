import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { translateTick } from '../../shared/section-rail/translate-tick';
import { HqAppLaunchComponent } from '../hq-app-launch.component';
import { HQ_PAGE_ICONS } from '../hq-page-nav.service';
import { hqHangar, hqPage, hqProposeLink, hqStockLink } from '../hq-routes';
import { agoText, clockText } from './hq-start-format';
import { HqStartState } from './hq-start-state';
import { HQ_START_BLOCK_STYLES } from './hq-start.styles';

/** Icon paths (24x24, stroked) of the card's states. */
const ICON = {
  clock: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z M12 8v4.5l3 2',
  pin: 'M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z M12 7.7a2.3 2.3 0 1 0 0 4.6 2.3 2.3 0 0 0 0-4.6z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
} as const;

/**
 * The Next-step card of HQ Start (HQ redesign round 4, design "Lagebild"): ONE card with exactly one primary action,
 * its source picked in the fixed order Now, Storage, Plan ({@link hqNextStep}); with nothing to do a calm state
 * without a primary. A quiet status line beside the kicker says why: the desktop app's state and its last life sign
 * ("App off · last seen …" / "Live · as of …"), the message of the retired "App off … Start now" pill.
 * A navigation is a real anchor; only starting / downloading the app is an action (`sc-hq-app-launch`).
 */
@Component({
  selector: 'sc-hq-start-next',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, HqAppLaunchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let step = s.next();
    <section class="next" [attr.data-step]="step.kind" [attr.aria-label]="'hq.start.next.kicker' | translate">
      <div class="main">
        <div class="top">
          <span class="kicker">{{ 'hq.start.next.kicker' | translate }}</span>
          @if (why(); as w) {
            <span class="why" [attr.data-app]="w.mark"><i class="mark" aria-hidden="true"></i>{{ w.text }}</span>
          }
        </div>
        @switch (step.kind) {
          @case ('loading') {
            <p class="sub" role="status">{{ 'hq.start.loading' | translate }}</p>
          }
          @case ('now') {
            <h2 class="title">
              <svg class="ico acc" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.jetzt" /></svg>
              <span>
                @if (step.place && step.system) {
                  {{ 'hq.start.next.now.at' | translate: { place: step.place, system: step.system } }}
                } @else if (step.place) {
                  {{ 'hq.start.next.now.atPlace' | translate: { place: step.place } }}
                } @else {
                  {{ 'hq.start.next.now.running' | translate }}
                }
              </span>
            </h2>
            @if (step.ship || step.contract) {
              <p class="sub">
                @if (step.ship) { <span>{{ 'hq.start.next.now.ship' | translate: { ship: step.ship } }}</span> }
                @if (step.contract) { <span>{{ 'hq.start.next.now.contract' | translate: { name: step.contract } }}</span> }
                @if (step.contracts > 1) { <span>{{ 'hq.start.next.now.more' | translate: { n: step.contracts - 1 } }}</span> }
              </p>
            }
          }
          @case ('empty') {
            <h2 class="title">
              <svg class="ico acc" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.inventar" /></svg>
              <span>{{ 'hq.start.next.empty.title' | translate }}</span>
            </h2>
            <p class="sub">{{ 'hq.start.next.empty.sub' | translate }}</p>
          }
          @case ('stale') {
            <h2 class="title">
              <svg class="ico warn" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon.clock" /></svg>
              <span>{{ 'hq.start.next.stale.title' | translate }} <span class="warn">{{ 'hq.start.next.stale.age' | translate: { n: step.days } }}</span></span>
            </h2>
            <p class="sub">{{ staleSub() | translate }}</p>
          }
          @case ('unplaced') {
            <h2 class="title">
              <svg class="ico warn" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon.pin" /></svg>
              <span>{{ (step.count === 1 ? 'hq.start.next.unplaced.titleOne' : 'hq.start.next.unplaced.title') | translate: { n: step.count } }}</span>
            </h2>
            <p class="sub">{{ 'hq.start.next.unplaced.sub' | translate }}</p>
          }
          @case ('plan') {
            <h2 class="title">
              <svg class="ico acc" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.planen" /></svg>
              <span>{{ 'hq.start.next.plan.title' | translate: { name: step.name } }}</span>
            </h2>
            <p class="sub">{{ 'hq.panel.noEinsaetzeHint' | translate }}</p>
          }
          @case ('failed') {
            <h2 class="title">
              <svg class="ico warn" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icons.inventar" /></svg>
              <span>{{ 'hq.start.next.failed.title' | translate }}</span>
            </h2>
            <p class="sub">{{ 'hq.start.next.failed.sub' | translate }}</p>
          }
          @case ('clear') {
            <h2 class="title">
              <svg class="ico ok" viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon.check" /></svg>
              <span>{{ 'hq.start.next.clear.title' | translate }}</span>
            </h2>
            <p class="sub">{{ 'hq.start.next.clear.sub' | translate }}</p>
          }
        }
      </div>
      @switch (step.kind) {
        @case ('now') {
          <a scAction tier="primary" class="go" [routerLink]="now.commands" (click)="track('now', 'open')">{{ 'hq.start.next.now.go' | translate }}</a>
        }
        @case ('empty') {
          <a scAction tier="primary" class="go" [routerLink]="hangarLink" (click)="track('empty', 'open')">{{ 'hq.start.bestand.import' | translate }}</a>
        }
        @case ('stale') {
          @if (s.recount() === 'manual') {
            <a scAction tier="primary" class="go" [routerLink]="storage.commands" [queryParams]="storage.queryParams" (click)="track('stale', 'manual')">{{ 'hq.start.next.stale.manual' | translate }}</a>
          } @else {
            <sc-hq-app-launch class="go" look="primary" [mode]="s.recount() === 'download' ? 'download' : 'launch'"
                              [labelKey]="s.recount() === 'launch' ? 'hq.start.next.stale.launch' : null" [tipped]="true" (used)="track('stale', $event)" />
          }
        }
        @case ('unplaced') {
          <a scAction tier="primary" class="go" [routerLink]="storage.commands" [queryParams]="storage.queryParams" (click)="track('unplaced', 'open')">{{ 'hq.start.next.unplaced.go' | translate }}</a>
        }
        @case ('plan') {
          @let l = propose(step.id);
          <a scAction tier="primary" class="go" [routerLink]="l.commands" [queryParams]="l.queryParams" (click)="track('plan', 'propose')">{{ 'hq.panel.proposeEinsaetze' | translate }}</a>
        }
      }
    </section>
  `,
  styles: [
    HQ_START_BLOCK_STYLES,
    `
      :host { display: block; }
      /* ds-new: Next-step card of HQ Start: one card, one primary action, source in the fixed order Now, Storage, Plan. */
      .next {
        display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: var(--sc-space-5, 24px); align-items: center;
        padding: 20px var(--sc-space-5, 24px);
        border: 1px solid color-mix(in srgb, var(--sc-accent) 45%, transparent); border-radius: 8px;
        background: linear-gradient(180deg, color-mix(in srgb, var(--sc-accent) 10%, transparent), transparent 70%), color-mix(in srgb, var(--sc-bg-0) 80%, transparent);
        box-shadow: var(--sc-glow);
      }
      /* Nothing to do: the card steps back to the columns' quiet frame. */
      .next[data-step='clear'], .next[data-step='loading'] { border-color: var(--sc-border); box-shadow: none; }
      .main { min-width: 0; }
      .top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sc-space-2, 8px) var(--sc-space-4, 16px); }
      /* The quiet line that says why this is the next step (the message of the retired app pill). */
      .why { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); color: var(--sc-fg-2); font: 400 0.8125rem / 1.2 var(--sc-font-body); }
      /* State marks as the app status draws them: dashed ring (missing), grey ring (off), green ring (ready), filled dot (live). */
      .mark { flex: 0 0 auto; box-sizing: border-box; width: 12px; height: 12px; border: 2px solid var(--sc-fg-2); border-radius: 50%; }
      [data-app='missing'] .mark { border-style: dashed; }
      [data-app='ready'] .mark { border-color: var(--sc-success); }
      [data-app='live'] .mark { width: 8px; height: 8px; margin: 2px; border: 0; background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }
      .title { display: flex; align-items: center; gap: var(--sc-space-3, 12px); margin: var(--sc-space-3, 12px) 0 var(--sc-space-1, 4px); color: var(--sc-fg-0); font: 500 1.5rem / 1.25 var(--sc-font-display); letter-spacing: 0.02em; overflow-wrap: anywhere; }
      .title .ico { width: 24px; height: 24px; }
      .ico.acc { color: var(--sc-accent); }
      .ico.ok { color: var(--sc-success); }
      .sub { display: flex; flex-wrap: wrap; gap: 0 var(--sc-space-2, 8px); margin: 0; color: var(--sc-fg-1); font-size: 0.875rem; line-height: 1.4; }
      .sub > span:not(:last-child)::after { content: '·'; margin-left: var(--sc-space-2, 8px); color: var(--sc-fg-2); }
      .go.sc-action, .go ::ng-deep .sc-action { min-height: 44px; padding: var(--sc-space-2, 8px) 20px; }
      /* On the star chart the step stands on the picture itself: no card, a dark veil under the words. */
      :host-context(.hq-chart) .next { padding: var(--sc-space-3, 12px) 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
      :host-context(.hq-chart) .title { margin-top: var(--sc-space-2, 8px); font-size: 1.625rem; text-shadow: 0 0 16px #000; }
      @media (min-width: 1024px) and (max-height: 819px) { :host-context(.hq-chart) .title { margin-top: 4px; font-size: 1.25rem; } }
      @media (max-width: 720px) {
        .next { grid-template-columns: minmax(0, 1fr); row-gap: var(--sc-space-4, 16px); padding: var(--sc-space-4, 16px); }
        .title { align-items: flex-start; font-size: 1.25rem; }
        .go.sc-action, .go ::ng-deep .sc-action { min-height: 48px; width: 100%; justify-content: center; }
        sc-hq-app-launch.go { display: flex; }
      }
    `,
  ],
})
export class HqStartNextComponent {
  protected readonly s = inject(HqStartState);
  private readonly i18n = inject(TranslateService);
  private readonly analytics = inject(AnalyticsService);
  private readonly lang = translateTick(this.i18n);

  protected readonly icons = HQ_PAGE_ICONS;
  protected readonly icon = ICON;
  protected readonly now = hqPage('jetzt');
  protected readonly storage = hqStockLink({ tab: 'inventar' });
  protected readonly hangarLink = hqHangar;
  protected readonly propose = hqProposeLink;

  /** The status line: the app's state mark and words; null until the live data has answered. */
  protected readonly why = computed<{ mark: 'missing' | 'off' | 'ready' | 'live'; text: string } | null>(() => {
    this.lang();
    const lang = this.i18n.getCurrentLang() || undefined;
    const t = (key: string, params?: Record<string, unknown>) => this.i18n.instant('hq.start.next.why.' + key, params) as string;
    if (this.s.gameLive()) {
      const at = this.s.liveAt();
      return { mark: 'live', text: at ? t('live', { time: clockText(at, lang) }) : t('livePlain') };
    }
    if (!this.s.appSettled()) return null;
    const status = this.s.appStatus();
    if (status === 'ready') return { mark: 'ready', text: t('ready') };
    if (status === 'missing') return { mark: 'missing', text: t('missing') };
    const last = this.s.lastSignAt();
    return { mark: 'off', text: last ? t('off', { ago: agoText(last, lang, this.s.clock()) }) : t('offPlain') };
  });

  /** Why the count is old and what helps, by what the device can do about it. */
  protected readonly staleSub = computed(() => {
    const how = this.s.recount();
    if (how !== 'manual') return 'hq.start.next.stale.sub.' + how;
    return this.s.appStatus() === 'ready' ? 'hq.start.next.stale.sub.ready' : 'hq.start.next.stale.sub.manual';
  });

  protected track(step: 'now' | 'empty' | 'stale' | 'unplaced' | 'plan', action: 'open' | 'launch' | 'download' | 'manual' | 'propose'): void {
    this.analytics.track('hq:next_step_select', { step, action });
  }
}
