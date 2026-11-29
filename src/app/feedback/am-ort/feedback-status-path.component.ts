import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { UserFeedbackStatus } from '../user-feedback.types';

type StepState = 'done' | 'now' | 'todo';

interface PathStep {
  status: UserFeedbackStatus;
  state: StepState;
}

const PATH: readonly UserFeedbackStatus[] = ['received', 'in_progress', 'waiting', 'live'];

/**
 * The steps of a topic's path, in order. Nicht umgesetzt takes the place of
 * Live as the last step; every step before the current one counts as done.
 */
export function pathSteps(status: UserFeedbackStatus): PathStep[] {
  const steps = status === 'declined' ? [...PATH.slice(0, 3), 'declined' as const] : [...PATH];
  const at = status === 'declined' ? 3 : steps.indexOf(status);
  return steps.map((s, i) => ({ status: s, state: i < at ? 'done' : i === at ? 'now' : 'todo' }));
}

/** Which wait line goes under the path (R4, r2-wait = day). */
export function waitHintKey(status: UserFeedbackStatus): string | null {
  if (status === 'waiting') return 'feedbackDock.path.waitAnswer';
  if (status === 'received' || status === 'in_progress') return 'feedbackDock.path.waitDay';
  return null;
}

/**
 * The user's path Eingegangen → In Arbeit → Wartet auf dich → Live (+ Nicht
 * umgesetzt), R4.
 *
 * ONE component for desktop and phone (round 4 pin on r4-s5: the phone path
 * must look like the desktop one, "hier die kurzform gern"). Both variants draw
 * the same step marks — the pin-drop shape the pins and the sheet's dots use, in
 * the same state colours — and differ only in length: `full` names every step
 * and carries the wait line, `short` keeps the marks and a short label each.
 */
@Component({
  selector: 'sc-feedback-status-path',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="path" [class.short]="variant() === 'short'" [attr.aria-label]="'feedbackDock.path.label' | translate">
      @for (step of steps(); track step.status) {
        <li class="step" [class]="'step is-' + step.state + ' st-' + step.status"
            [attr.aria-current]="step.state === 'now' ? 'step' : null">
          <span class="mark" aria-hidden="true"></span>
          <span class="lbl">{{ (variant() === 'short' ? 'feedbackDock.path.short.' : 'feedbackDock.status.') + step.status | translate }}</span>
          @if (step.state === 'done') { <span class="sc-sr-only">{{ 'feedbackDock.path.done' | translate }}</span> }
        </li>
      }
    </ol>
    @if (hint(); as key) {
      <p class="wait">{{ (variant() === 'short' ? key + 'Short' : key) | translate }}</p>
    }
  `,
  styles: [`
    :host { display: block; }
    .path { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; margin: 0; padding: 0; list-style: none; }
    .step { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0;
      font-size: max(0.76rem, var(--sc-fs-floor)); line-height: 1.25; text-align: center; color: var(--sc-fg-2); }
    /* The connector between two marks: drawn from each step to the previous one. */
    .step + .step::before { content: ''; position: absolute; top: 6px; right: calc(50% + 10px); left: calc(-50% + 10px);
      height: 2px; border-radius: 2px; background: var(--sc-bg-3); }
    .step.is-done + .step::before, .step.is-now:not(:first-child)::before { background: var(--sc-accent); }
    /* ds-new: pin-drop step mark — the same shape as the page pins and the sheet's state dots (StarUI candidate "feedback pin"). */
    .mark { flex: none; width: 14px; height: 14px; box-sizing: border-box; border-radius: 50% 50% 50% 2px;
      border: 2px solid var(--sc-bg-3); background: transparent; }
    .is-done .mark { border-color: var(--sc-accent); background: var(--sc-accent); }
    .is-now .mark { border-color: var(--sc-fg-2); background: var(--sc-fg-2);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--sc-fg-2) 25%, transparent); }
    .is-now.st-waiting .mark { border-color: var(--sc-warning); background: var(--sc-warning);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--sc-warning) 25%, transparent); }
    .is-now.st-live .mark { border-color: var(--sc-accent); background: var(--sc-accent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--sc-accent) 25%, transparent); }
    .is-done .lbl { color: var(--sc-fg-1); }
    .is-now .lbl { color: var(--sc-fg-0); font-weight: 600; }
    .is-now.st-waiting .lbl { color: var(--sc-warning); }
    .lbl { overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
    .wait { margin: 8px 0 0; font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    /* Short form (phones): same marks, one short word each, tighter rhythm. */
    .path.short .step { gap: 4px; }
    .path.short .lbl { white-space: nowrap; }
    .path.short + .wait { margin-top: 6px; }
  `],
})
export class FeedbackStatusPathComponent {
  readonly status = input.required<UserFeedbackStatus>();
  readonly variant = input<'full' | 'short'>('full');

  readonly steps = computed(() => pathSteps(this.status()));
  readonly hint = computed(() => waitHintKey(this.status()));
}
