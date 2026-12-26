import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../core/analytics.service';
import { LocaleService } from '../core/locale/locale.service';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScConfirmService } from '../shared/dialog/sc-confirm.service';
import {
  DuelCategoryKey,
  DuelMetric,
  FriendDuel,
  FriendDuelResult,
  duelBars,
  duelHeadline,
  formatDuelValue,
  hasHiddenValues,
  leadOf,
  metricTotal,
  unscoredReason,
} from './social-duel.types';
import { SocialVisibilityDialogComponent } from './social-visibility-dialog.component';
import { SocialService } from './social.service';

type View = { kind: 'loading' } | FriendDuelResult;

/**
 * The scored duel with one friend (#1414): headline, five categories that fold
 * out to their metrics, and what I share. Projected content (the plain numbers
 * without points) stands below the categories in every state.
 *
 * Reads again when the friend changes and when a visibility switch was saved,
 * wherever that happened.
 */
@Component({
  selector: 'sc-social-duel',
  standalone: true,
  imports: [ScActionDirective, TranslatePipe, RouterLink, SocialVisibilityDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="duel" [class.wide]="duel()" [attr.aria-busy]="view().kind === 'loading'">
      <div class="head">
        @switch (view().kind) {
          @case ('loading') { <p class="empty-inline">{{ 'social.comparePanel.loading' | translate }}</p> }
          @case ('missing') { <p class="empty-inline">{{ 'social.duel.missing' | translate }}</p> }
          @case ('error') {
            <div class="load-error" role="alert">
              <span>{{ errorKey() | translate }}</span>
              <button type="button" scAction tier="secondary" (click)="retry()">{{ 'errors.retry' | translate }}</button>
            </div>
          }
        }

        @if (off(); as o) {
          <p class="note">{{ (o.off_by_me ? 'social.duel.off.byMe' : 'social.duel.off.byFriend') | translate: { name: name() } }}</p>
          @if (o.off_by_me) {
            <div><button type="button" scAction tier="secondary" (click)="visibilityOpen.set(true)">{{ 'social.page.visibilityButton' | translate }}</button></div>
          }
        }

        @if (duel(); as d) {
          @if (headline(); as h) {
            <p class="tally">
              <span class="who me">{{ 'social.comparePanel.me' | translate }}</span>
              <span class="score" [class.lead]="h.lead === 'me'" [class.behind]="h.lead === 'friend'">{{ h.me }}</span>
              <span class="colon">:</span>
              <span class="score" [class.lead]="h.lead === 'friend'" [class.behind]="h.lead === 'me'">{{ h.friend }}</span>
              <span class="who fr">{{ name() }}</span>
            </p>
          }
          <p #verdict class="verdict" tabindex="-1">
            <strong>{{ (headline() ? 'social.duel.lead.' + headline()?.lead : 'social.duel.few') | translate: { name: name() } }}</strong>
            <span>{{ 'social.duel.compared' | translate: { scored: d.scored, total: total(), days: d.window_days } }}</span>
          </p>

          @if (hidden()) {
            <p class="note">{{ (d.friend_shares_play ? 'social.duel.hidden.shareBack' : 'social.duel.hidden.friend') | translate: { name: name() } }}</p>
          }
          @if (!d.me_shares_play) {
            <div><button type="button" class="share" scAction tier="secondary" [busy]="sharing()" (click)="sharePlay()">{{ 'social.duel.share.button' | translate: { name: name() } }}</button></div>
          }
          @if (shareError(); as key) { <p class="load-error" role="alert">{{ key | translate }}</p> }

          @if (!d.me_live) {
            <p class="note">{{ 'social.duel.connect.hint' | translate }}</p>
            <div><a scAction tier="secondary" routerLink="/apps">{{ 'social.duel.connect.button' | translate }}</a></div>
          } @else if (d.me_recent) {
            <p class="note">{{ 'social.duel.recent' | translate }}</p>
          }
        }
      </div>

      @if (duel(); as d) {
        <!-- ds-new: duel board, a category row that folds out to mirrored value bars -->
        <ul class="cats">
          @for (c of d.categories; track c.key) {
            <li>
              <h3>
                <button type="button" class="cat" [attr.aria-expanded]="open().has(c.key)"
                        [attr.aria-controls]="open().has(c.key) ? 'duel-' + c.key : null" (click)="toggle(c.key)">
                  <span class="cat-name">{{ 'social.duel.category.' + c.key | translate }}</span>
                  @if (c.scored > 0) {
                    <span class="pts" aria-hidden="true">
                      <b [class.behind]="lead(c.me, c.friend) === 'friend'">{{ c.me }}</b> : <b [class.behind]="lead(c.me, c.friend) === 'me'">{{ c.friend }}</b>
                    </span>
                    <span class="sc-sr-only">{{ 'social.duel.points' | translate: { me: c.me, friend: c.friend, name: name() } }}</span>
                  } @else {
                    <span class="status">{{ 'social.duel.status.not_comparable' | translate }}</span>
                  }
                  <svg class="chev" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" /></svg>
                </button>
              </h3>
              @if (open().has(c.key)) {
                <ul class="metrics" [id]="'duel-' + c.key">
                  @for (r of rows(c.metrics); track r.key) {
                    <li>
                      <span class="sc-sr-only">{{ r.spoken }}</span>
                      <div class="metric" aria-hidden="true">
                        <span class="label">{{ r.label }}@if (r.fewer) {&ngsp;<small>{{ 'social.duel.fewer' | translate }}</small> }</span>
                        @if (r.reason) {
                          <span class="status">{{ 'social.duel.status.' + r.reason | translate }}</span>
                        } @else {
                          <span class="pts"><b [class.behind]="r.lead === 'friend'">{{ r.mePoints }}</b> : <b [class.behind]="r.lead === 'me'">{{ r.friendPoints }}</b></span>
                        }
                        <span class="val me" [class.behind]="r.lead === 'friend'">{{ r.me }}</span>
                        @if (r.bars; as b) {
                          <span class="bar me"><i [class.ahead]="r.lead === 'me'" [class.behind]="r.lead === 'friend'" [style.inline-size.%]="b.me"></i></span>
                          <span class="bar fr"><i [class.ahead]="r.lead === 'friend'" [class.behind]="r.lead === 'me'" [style.inline-size.%]="b.friend"></i></span>
                        }
                        <span class="val fr" [class.behind]="r.lead === 'me' && !r.hidden" [class.hidden-val]="r.hidden">{{ r.friend }}</span>
                      </div>
                    </li>
                  }
                </ul>
              }
            </li>
          }
        </ul>
      }

      <div class="info"><ng-content /></div>

      @if (duel(); as d) {
        <div class="rules">
          <button type="button" scAction tier="secondary" [attr.aria-expanded]="rulesOpen()" (click)="rulesOpen.set(!rulesOpen())">{{ 'social.duel.rules.title' | translate }}</button>
          @if (rulesOpen()) {
            <ul>
              @for (k of ruleKeys; track k) { <li>{{ 'social.duel.rules.' + k | translate: { days: d.window_days } }}</li> }
            </ul>
          }
        </div>
      }
    </div>

    @if (visibilityOpen()) {
      <sc-social-visibility-dialog [friend]="friendId()" (closed)="visibilityOpen.set(false)" />
    }
  `,
  styles: [`
    :host { display: block; container-type: inline-size; }
    ul { list-style: none; margin: 0; padding: 0; }
    p { margin: 0; }
    .duel { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; margin-top: 12px; }
    .head { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-content: start; overflow-wrap: anywhere; }
    /* The button carries the friend's name, which may be long. */
    .share { max-inline-size: 100%; block-size: auto; white-space: normal; text-align: start; }
    .info:empty { display: none; }
    /* A wide card: result and explanations left, the categories beside them instead of page-wide bars. */
    @container (min-width: 900px) {
      .duel.wide { grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); grid-template-rows: auto auto 1fr; column-gap: 32px; }
      .wide .head, .wide .info, .wide .rules { grid-column: 1; }
      .wide .cats { grid-column: 2; grid-row: 1 / -1; align-self: start; }
    }
    .empty-inline { color: var(--sc-fg-2); font-style: italic; }
    .note { color: var(--sc-fg-1); max-inline-size: var(--sc-measure); }
    .load-error {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      padding: 12px 16px; border-radius: 4px; border: 1px solid var(--sc-danger); color: var(--sc-danger);
      background: color-mix(in srgb, var(--sc-danger) 10%, transparent);
    }
    .tally {
      display: grid; grid-template-columns: minmax(0, 1fr) auto auto auto minmax(0, 1fr); align-items: baseline; gap: 12px;
      font-family: var(--sc-font-display); font-variant-numeric: tabular-nums;
    }
    .who { color: var(--sc-fg-1); font-size: max(0.85rem, var(--sc-fs-floor)); letter-spacing: 0.04em; overflow-wrap: anywhere; }
    .who.me { text-align: end; }
    /* ds-ok: the result is the board's headline number, display size above the text scale on purpose */
    .score { font-size: 2.5rem; line-height: 1; color: var(--sc-fg-0); }
    .score.lead { color: var(--sc-accent); }
    .colon { color: var(--sc-fg-2); font-size: 1.5rem; line-height: 1; }
    .verdict { display: grid; gap: 4px; justify-items: center; text-align: center; color: var(--sc-fg-2); font-size: max(0.85rem, var(--sc-fs-floor)); border-radius: 4px; }
    .verdict strong { color: var(--sc-fg-0); font-size: 1rem; font-weight: 600; }
    .verdict:focus { outline: none; }
    .behind { color: var(--sc-warning); }
    .cats { border-top: 1px solid var(--sc-border); }
    .cats > li { border-bottom: 1px solid var(--sc-border); }
    h3 { margin: 0; font: inherit; }
    .cat {
      display: flex; align-items: center; gap: 12px; inline-size: 100%; min-block-size: 44px; padding: 8px 4px;
      border: 0; border-radius: 4px; background: none; color: var(--sc-fg-0); font: inherit; text-align: start; cursor: pointer;
    }
    .cat:hover { background: color-mix(in srgb, var(--sc-accent) 7%, transparent); }
    .cat:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    @media (pointer: coarse) { .cat { min-block-size: 48px; } }
    .cat-name { flex: 1 1 auto; min-inline-size: 0; }
    .pts { white-space: nowrap; font-variant-numeric: tabular-nums; }
    .pts b { font-weight: 600; }
    .status { color: var(--sc-fg-2); font-size: max(0.85rem, var(--sc-fs-floor)); text-align: end; }
    .chev { flex: 0 0 auto; color: var(--sc-fg-2); transition: transform 0.15s ease; }
    .cat[aria-expanded='true'] .chev { transform: rotate(180deg); }
    .metrics { padding: 0 4px 12px; display: grid; gap: 16px; }
    .metric { display: grid; grid-template-columns: minmax(6rem, auto) minmax(0, 1fr) minmax(0, 1fr) minmax(6rem, auto); gap: 4px 8px; align-items: center; }
    .label { grid-column: 1 / 4; color: var(--sc-fg-1); font-size: max(0.9rem, var(--sc-fs-floor)); }
    .label small { color: var(--sc-fg-2); font-size: max(0.8125rem, var(--sc-fs-floor)); display: inline-block; }
    .metric > .pts, .metric > .status { grid-column: 4; justify-self: end; }
    .val { font-variant-numeric: tabular-nums; font-weight: 600; }
    .val.me { grid-column: 1; }
    .val.fr { grid-column: 4; text-align: end; }
    .hidden-val { color: var(--sc-fg-2); font-style: italic; font-weight: 400; }
    .bar { display: block; }
    .bar.me i { margin-inline-start: auto; }
    .bar i { display: block; block-size: 8px; border-radius: 2px; background: var(--sc-fg-2); transition: inline-size 240ms ease; }
    .bar i.ahead { background: var(--sc-success); }
    .bar i.behind { background: var(--sc-warning); }
    @media (prefers-reduced-motion: reduce) { .bar i, .chev { transition: none; } }
    .rules ul { list-style: disc; display: grid; gap: 8px; margin-top: 12px; padding-inline-start: 20px; color: var(--sc-fg-1); max-inline-size: var(--sc-measure); }
  `],
})
export class SocialDuelComponent {
  private readonly social = inject(SocialService);
  private readonly confirmSvc = inject(ScConfirmService);
  private readonly analytics = inject(AnalyticsService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LocaleService);

  readonly friendId = input.required<string>();
  readonly name = input.required<string>();
  /** Where the duel stands, for the statistics only. */
  readonly surface = input<'social' | 'friend'>('social');

  readonly view = signal<View>({ kind: 'loading' });
  readonly open = signal<ReadonlySet<DuelCategoryKey>>(new Set());
  readonly rulesOpen = signal(false);
  readonly visibilityOpen = signal(false);
  readonly sharing = signal(false);
  readonly shareError = signal<string | null>(null);
  readonly ruleKeys = ['points', 'window', 'fewer', 'missing', 'minimum', 'hidden', 'info'] as const;

  private readonly verdict = viewChild<ElementRef<HTMLElement>>('verdict');

  private readonly data = computed<FriendDuel | null>(() => {
    const v = this.view();
    return v.kind === 'ok' ? v.data : null;
  });
  readonly duel = computed(() => {
    const d = this.data();
    return d?.status === 'ok' ? d : null;
  });
  readonly off = computed(() => {
    const d = this.data();
    return d?.status === 'off' ? d : null;
  });
  readonly errorKey = computed(() => {
    const v = this.view();
    return v.kind === 'error' ? v.key : 'errors.generic';
  });
  readonly headline = computed(() => {
    const d = this.duel();
    return d && duelHeadline(d);
  });
  readonly total = computed(() => {
    const d = this.duel();
    return d ? metricTotal(d) : 0;
  });
  readonly hidden = computed(() => {
    const d = this.duel();
    return !!d && hasHiddenValues(d);
  });

  /** Only the newest request may answer: a slow answer for the friend picked before is dropped. */
  private request = 0;
  private shown: string | null = null;
  private readonly tracked = new Set<string>();

  readonly lead = leadOf;

  constructor() {
    effect(() => {
      const id = this.friendId();
      this.social.visibilitySaves();
      untracked(() => void this.load(id));
    });
  }

  async load(id: string): Promise<void> {
    const request = ++this.request;
    // The same friend again (a switch was saved): the board stays until the new numbers are here.
    if (this.shown !== id) {
      this.shown = id;
      this.shareError.set(null);
      this.view.set({ kind: 'loading' });
    }
    const result = await this.social.friendDuel(id);
    if (request !== this.request) return;
    this.view.set(result);
    if (result.kind === 'ok' && !this.tracked.has(id)) {
      this.tracked.add(id);
      const state = result.data.status === 'off' ? 'off' : duelHeadline(result.data) ? 'scored' : 'few';
      this.analytics.track('social:duel_view', { surface: this.surface(), state });
    }
  }

  retry(): void {
    this.view.set({ kind: 'loading' });
    void this.load(this.friendId());
  }

  toggle(key: DuelCategoryKey): void {
    this.open.update((s) => {
      const next = new Set(s);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  /** Turns my play values on for this friend only; the general setting stays. */
  async sharePlay(): Promise<void> {
    const id = this.friendId();
    this.shareError.set(null);
    const yes = await this.confirmSvc.confirm({
      titleKey: 'social.duel.share.title',
      messageKey: 'social.duel.share.message',
      params: { name: this.name() },
      confirmKey: 'social.duel.share.confirm',
    });
    if (!yes) return;
    this.sharing.set(true);
    const ok = await this.social.setFriendVisibility(id, 'play', true);
    this.sharing.set(false);
    if (this.friendId() !== id) return;
    if (!ok) this.shareError.set(this.social.error() ?? 'errors.generic');
    // The button is about to leave the page; the focus must not go with it.
    else this.verdict()?.nativeElement.focus();
  }

  rows(metrics: readonly DuelMetric[]) {
    const t = (key: string, params?: Record<string, unknown>) => this.translate.instant(key, params) as string;
    const locale = this.locale.intlLocale();
    return metrics.map((m) => {
      const reason = unscoredReason(m);
      const label = t('social.duel.metric.' + m.key);
      // An unknown value is read out with the reason the server gave, never a more precise one.
      const unknown = t('social.duel.status.' + (reason ?? 'no_data'));
      const me = m.me === null ? null : formatDuelValue(m.key, m.me, locale);
      const friend = m.friend_hidden ? t('social.comparePanel.hidden') : m.friend === null ? null : formatDuelValue(m.key, m.friend, locale);
      const result = reason
        ? t('social.duel.status.' + reason)
        : t('social.duel.points', { me: m.me_points, friend: m.friend_points, name: this.name() });
      return {
        key: m.key,
        label,
        fewer: m.better === 'fewer',
        reason,
        me: me ?? '–',
        friend: friend ?? '–',
        hidden: m.friend_hidden,
        mePoints: m.me_points,
        friendPoints: m.friend_points,
        lead: reason ? 'level' : leadOf(m.me_points, m.friend_points),
        bars: duelBars(m),
        spoken: t('social.duel.spoken', { metric: label, me: me ?? unknown, friend: friend ?? unknown, name: this.name(), result }),
      };
    });
  }
}
