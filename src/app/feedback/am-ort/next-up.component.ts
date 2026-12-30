import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AdminTurnService } from '../../admin/feedback/am-ort/admin-turn.service';
import { RoutineHeartbeatService } from '../../admin/feedback/routine-heartbeat.service';
import { AnalyticsService } from '../../core/analytics.service';
import { formatScTime } from '../../core/locale/date-format';
import { LocaleService } from '../../core/locale/locale.service';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { CalendarEvent, googleCalendarUrl, icsFile, outlookCalendarUrl } from './calendar-event';
import { FeedbackDockService } from './feedback-dock.service';
import { lookAgain, nextUp, workSpans } from './next-up';
import { PanelIconComponent } from './panel-icons.component';
import { BOARD_PATH } from './panel-topics';

/** The next topics by title; the numbers above say how many there are. */
const SHOWN = 3;
const EVENT_MINUTES = 15;

/**
 * Under the empty line of „Team ist dran“ (#558): what is on its way there for the group the tab is
 * narrowed to, when a look is worth it again, and that time for the reader's calendar. Admin side
 * only: the finished topics the estimate rests on and the routine's heartbeat are the board's. The
 * dock's heartbeat dot keeps that heartbeat (and the clock here) fresh.
 */
@Component({
  selector: 'sc-next-up',
  imports: [TranslatePipe, ScActionDirective, ScTooltipDirective, PanelIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let up = coming();
    @if (parts().length) {
      <p>{{ 'feedbackDock.panel.nextUp.title' | translate }} @for (p of parts(); track p.key) {<span>{{ 'feedbackDock.panel.nextUp.' + p.key | translate: { count: p.count } }}</span>{{ $last ? '' : ', ' }}}</p>
    } @else {
      <p>{{ 'feedbackDock.panel.nextUp.none' | translate }}</p>
    }
    @if (up.topics.length) {
      <!-- ds-ok: slim one-line rows, quieter than the lists' picture rows: this is the empty state, not a list. -->
      <ul>
        @for (t of up.topics.slice(0, shown); track t.id) {
          <li><button type="button" class="row" (click)="dock.openTopic(t.id)">
            <strong>{{ t.title || ('feedbackDock.pin.untitled' | translate) }}</strong>
            <small>{{ 'feedbackDock.panel.tab.' + t.station | translate }}</small>
            <sc-panel-icon name="next" />
          </button></li>
        }
      </ul>
      @if (look(); as l) {
        <p class="look">{{ 'feedbackDock.panel.nextUp.look' | translate: { when: (l.key | translate: l.params) } }}</p>
        <div class="cal" role="group" [attr.aria-label]="'feedbackDock.panel.nextUp.calendar' | translate">
          <span aria-hidden="true">{{ 'feedbackDock.panel.nextUp.calendar' | translate }}</span>
          <a scAction tier="secondary" target="_blank" rel="noopener noreferrer" [href]="links().google" (click)="added('google')">{{ 'feedbackDock.panel.nextUp.google' | translate }}</a>
          <a scAction tier="secondary" target="_blank" rel="noopener noreferrer" [href]="links().outlook" (click)="added('outlook')">{{ 'feedbackDock.panel.nextUp.outlook' | translate }}</a>
          <button scAction tier="secondary" type="button" (click)="download()" [scTooltip]="'feedbackDock.panel.nextUp.fileHint' | translate" scTooltipTier="info">{{ 'feedbackDock.panel.nextUp.file' | translate }}</button>
        </div>
      } @else {
        <p class="look">{{ 'feedbackDock.panel.nextUp.' + unknown() | translate }}</p>
      }
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; align-items: center; gap: 12px; box-sizing: border-box; width: min(440px, 100%); padding: 0 16px 16px; color: var(--sc-fg-1); text-align: center; }
    p { margin: 0; text-wrap: balance; }
    p span { white-space: nowrap; }
    .look { color: var(--sc-fg-0); }
    ul { align-self: stretch; margin: 0; padding: 0; list-style: none; border: 1px solid color-mix(in srgb, var(--sc-accent) 22%, transparent); border-radius: 8px; overflow: hidden; }
    li + li { border-top: 1px solid color-mix(in srgb, var(--sc-accent) 14%, transparent); }
    .row { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 36px; padding: 4px 12px; border: 0; background: color-mix(in srgb, var(--sc-bg-0) 40%, transparent);
      color: var(--sc-fg-1); font: inherit; text-align: left; cursor: pointer; transition: background 0.16s ease; }
    .row:hover { background: color-mix(in srgb, var(--sc-accent) 12%, transparent); color: var(--sc-fg-0); }
    .row:focus-visible { outline: none; border-radius: 8px; box-shadow: var(--sc-focus-ring-inset); }
    strong { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
    small { flex: none; font-size: max(13px, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .row sc-panel-icon { --icon: 16px; color: var(--sc-fg-2); }
    .cal { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; }
    .cal span { flex-basis: 100%; color: var(--sc-fg-2); font-size: max(13px, var(--sc-fs-floor)); }
    @media (max-width: 720px) { .row { min-height: 48px; } }
    @media (prefers-reduced-motion: reduce) { .row { transition: none; } }
  `],
})
export class NextUpComponent {
  protected readonly dock = inject(FeedbackDockService);
  private readonly board = inject(AdminTurnService);
  private readonly heartbeat = inject(RoutineHeartbeatService);
  private readonly locale = inject(LocaleService);
  private readonly translate = inject(TranslateService);
  private readonly analytics = inject(AnalyticsService);
  private readonly langChange = toSignal(this.translate.onLangChange, { initialValue: null });

  protected readonly shown = SHOWN;
  private readonly now = this.heartbeat.checkedAt;
  private readonly spans = computed(() => workSpans(this.board.boardRows(), this.board.boardThreads(), this.now()));
  protected readonly coming = computed(() =>
    nextUp(this.dock.topics(), this.board.boardThreads(), this.spans(), this.dock.turnGroup()?.key ?? null, this.now()),
  );
  protected readonly parts = computed(() => {
    const { working, queued, asked } = this.coming();
    return [{ key: 'working', count: working }, { key: 'queued', count: queued }, { key: 'asked', count: asked }].filter((p) => p.count > 0);
  });

  /** Why there is no time to say. */
  protected readonly unknown = computed(() => {
    const state = this.heartbeat.state();
    if (state === 'paused') return 'paused';
    return state === 'online' || state === 'running' ? 'noData' : 'unseen';
  });

  private readonly at = computed(() => {
    const left = this.coming().remaining;
    return left === null || this.unknown() !== 'noData' ? null : lookAgain(this.now(), left);
  });
  protected readonly look = computed(() => {
    const l = this.at();
    if (!l) return null;
    const time = formatScTime(l.at, this.locale.language(), this.locale.region());
    const day = new Intl.DateTimeFormat(this.locale.intlLocale(), { weekday: 'long' }).format(l.at);
    return { key: `feedbackDock.panel.nextUp.when.${l.say}${l.say === 'clock' ? '' : `.${l.part}`}`, params: { time, day } };
  });

  /** Nothing about the topics: the event goes to Google or Microsoft. */
  private readonly event = computed<CalendarEvent | null>(() => {
    this.langChange();
    const start = this.at()?.at;
    if (!start) return null;
    const t = (key: string) => this.translate.instant(`feedbackDock.panel.nextUp.${key}`) as string;
    return { title: t('eventTitle'), text: t('eventText'), url: location.origin + BOARD_PATH, start, minutes: EVENT_MINUTES };
  });
  protected readonly links = computed(() => {
    const e = this.event();
    return { google: e && googleCalendarUrl(e), outlook: e && outlookCalendarUrl(e) };
  });

  protected added(target: 'google' | 'outlook' | 'file'): void {
    this.analytics.track('feedback:reminder_add', { target });
  }

  protected download(): void {
    const e = this.event();
    if (!e) return;
    const url = URL.createObjectURL(new Blob([icsFile(e, new Date())], { type: 'text/calendar;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'verse-companion.ics';
    a.click();
    // Safari on iOS reads the file only after its own question.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    this.added('file');
  }
}
