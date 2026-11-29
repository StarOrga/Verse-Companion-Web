import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { LocaleService } from '../../../core/locale/locale.service';
import { ScTooltipDirective } from '../../../shared/tooltip/sc-tooltip.directive';
import {
  HEARTBEAT_POLL_MS,
  HeartbeatState,
  RoutineHeartbeatService,
  noteKey,
  relativeFromNow,
} from '../routine-heartbeat.service';

/** State -> dot colour token. `unknown` stays neutral: a missing row says nothing about the dev PC. */
export const HEARTBEAT_DOT_COLOR: Record<HeartbeatState, string> = {
  online: 'var(--sc-success)',
  running: 'var(--sc-accent)',
  paused: 'var(--sc-warning)',
  offline: 'var(--sc-danger)',
  unknown: 'var(--sc-fg-3, var(--sc-border))',
};

/**
 * The routine's heartbeat as a single dot - what the Feedback am Ort dock shows instead of the old
 * panel title tint (selector `sc-feedback-heartbeat-dot`, no inputs). It polls the same
 * `RoutineHeartbeatService` row as the Feedback-Board page while it is mounted; the tooltip carries
 * the full wording (state, last stamp, last run's note), the `role="img"` aria-label the state.
 * The colour never stands alone: state words sit in the label and the tooltip.
 */
@Component({
  selector: 'sc-feedback-heartbeat-dot',
  imports: [ScTooltipDirective, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="sc-hb-dot" role="img" [class.is-running]="state() === 'running'"
      [style.background]="color()" [attr.data-state]="state()"
      [attr.aria-label]="('adminFeedback.amOrt.heartbeatLabel' | translate: { state: wording() })"
      [scTooltip]="detail()"></span>
  `,
  styles: [
    `
      :host { display: inline-flex; align-items: center; }
      /* ds-new: routine heartbeat dot (8px status dot, colour from state), StarUI candidate "status dot". */
      .sc-hb-dot { display: inline-block; width: 8px; height: 8px; border-radius: 999px; transition: background 0.4s ease; }
      .sc-hb-dot.is-running { animation: sc-hb-pulse 1.6s ease-in-out infinite; }
      @keyframes sc-hb-pulse { 50% { opacity: 0.45; } }
      @media (prefers-reduced-motion: reduce) { .sc-hb-dot.is-running { animation: none; } }
    `,
  ],
})
export class FeedbackHeartbeatDotComponent {
  private readonly heartbeat = inject(RoutineHeartbeatService);
  private readonly translate = inject(TranslateService);
  private readonly locale = inject(LocaleService);
  private readonly langChange = toSignal(this.translate.onLangChange, { initialValue: null });

  readonly state = this.heartbeat.state;
  readonly color = computed(() => HEARTBEAT_DOT_COLOR[this.state()]);

  readonly wording = computed(() => {
    this.langChange();
    return this.translate.instant(`adminFeedback.heartbeat.${this.state()}`);
  });

  readonly detail = computed(() => {
    this.langChange();
    const state = this.state();
    const when = relativeFromNow(this.heartbeat.lastSeen(), this.heartbeat.checkedAt(), this.locale.intlLocale());
    const headline =
      state === 'unknown' || !when
        ? this.translate.instant('adminFeedback.heartbeat.unknownTitle')
        : this.translate.instant(`adminFeedback.heartbeat.${state}Title`, { time: when });
    const raw = this.heartbeat.note();
    const mapped = noteKey(raw);
    const note = mapped ? this.translate.instant(mapped.key, mapped.params) : (raw ?? '');
    const availability =
      state === 'online' || state === 'running' ? '' : this.translate.instant('adminFeedback.heartbeat.availability');
    return [headline, note, availability].filter((s) => !!s).join(' · ');
  });

  constructor() {
    void this.heartbeat.refresh();
    if (typeof window !== 'undefined') {
      const id = window.setInterval(() => void this.heartbeat.refresh(), HEARTBEAT_POLL_MS);
      inject(DestroyRef).onDestroy(() => window.clearInterval(id));
    }
  }
}
