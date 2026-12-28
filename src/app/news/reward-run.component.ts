import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { daysUntil } from './news-events';
import { rewardRun } from './news-rewards';
import type { VerseNewsItem } from './news.service';

/**
 * When a reward post can be collected: "Läuft · bis 2. Jan.", "Beendet · 22. Dez." or "Ab 10. Dez.".
 * Without it a finished gift calendar looks the same as a running one. Renders nothing for a post
 * that hands out nothing or names no dates.
 *
 * ds-new: reward run line, the reward tag's time half: `--sc-success` while it runs, quiet text otherwise.
 */
@Component({
  selector: 'sc-reward-run',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (line(); as l) { <span class="run" [attr.data-phase]="l.phase">{{ l.key | translate: { date: l.date } }}</span> }`,
  styles: [`
    :host(:empty) { display: none; } /* no line, no flex gap */
    .run { font-size: max(0.74rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .run[data-phase='running'] { color: var(--sc-success); }
  `],
})
export class RewardRunComponent {
  readonly item = input.required<VerseNewsItem>();
  /** The host's ticking clock, so an open tab turns to "Beendet" by itself. */
  readonly now = input<number>(Date.now());

  private readonly translate = inject(TranslateService);
  private readonly lang = toSignal(this.translate.onLangChange, { initialValue: null });

  protected readonly line = computed(() => {
    this.lang();
    const run = rewardRun(this.item(), this.now());
    if (!run) return null;
    const key = run.phase === 'past' ? 'news.events.endedOn'
      : run.phase === 'upcoming' ? 'news.events.startsOn'
        : daysUntil(run.end, this.now()) <= 0 ? 'news.events.endsToday' : 'news.events.runningUntil';
    return { phase: run.phase, key, date: this.day(run.phase === 'upcoming' ? run.start : run.end) };
  });

  private day(iso: string): string {
    const t = Date.parse(`${iso}T00:00:00Z`);
    if (!Number.isFinite(t)) return iso;
    return new Intl.DateTimeFormat(this.translate.getCurrentLang() || 'en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(t);
  }
}
