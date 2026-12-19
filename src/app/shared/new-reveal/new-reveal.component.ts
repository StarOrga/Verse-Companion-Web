import { ChangeDetectionStrategy, Component, Directive, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { RevealPlan } from './new-reveal';

/**
 * The announcement overlay of the "what's new" reveal (#508): per announced
 * phase one veil that darkens the top of its zone, two light rails that open
 * from the centre, a scan beam that sweeps across, the word that condenses out
 * of a blur and a count beneath it. Decoration only: `aria-hidden`, no pointer
 * events, so the items underneath stay clickable throughout. Place it as the
 * first child of a `position: relative` zone; it renders nothing without a plan.
 * Reduced motion: never planned by the callers, and hidden here as a backstop.
 */
@Component({
  selector: 'sc-new-reveal',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
  template: `
    @if (plan(); as p) {
      @for (wd of p.words; track wd.key) {
        <div class="sc-nr-veil" [style.--nr-at.ms]="wd.at">
          <span class="nr-rail nr-rail-top"></span>
          <span class="nr-beam"></span>
          <span class="nr-copy">
            <span class="sc-nr-word">{{ wd.key | translate }}</span>
            <span class="nr-count">{{ 'verse.reveal.count' | translate: { count: wd.count } }}</span>
          </span>
          <span class="nr-rail nr-rail-bottom"></span>
        </div>
      }
    }
  `,
  styles: [`
    :host { display: contents; }
    .sc-nr-veil {
      position: absolute; z-index: 5; left: 0; right: 0; top: 0; height: min(100%, 70vh); min-height: 160px;
      display: grid; place-items: center; pointer-events: none; overflow: hidden;
      border-radius: var(--sc-radius-md, 8px);
      background: radial-gradient(ellipse at 50% 45%, rgba(2, 7, 13, 0.72), rgba(2, 7, 13, 0.3) 60%, transparent 88%);
      opacity: 0; animation: nr-veil 1300ms linear both; animation-delay: var(--nr-at, 0ms);
    }
    .nr-rail {
      position: absolute; left: 6%; right: 6%; height: 1px; transform-origin: 50% 50%;
      background: linear-gradient(90deg, transparent, var(--sc-accent), transparent);
      animation: nr-rail 1300ms cubic-bezier(0.2, 0.7, 0.2, 1) both; animation-delay: var(--nr-at, 0ms);
    }
    .nr-rail-top { top: 34%; }
    .nr-rail-bottom { top: 66%; }
    /* ds-ok: the scan beam is a one-shot light effect of the reveal, no token for it */
    .nr-beam {
      position: absolute; top: 0; bottom: 0; left: 0; width: 22%;
      background: linear-gradient(90deg, transparent, color-mix(in srgb, var(--sc-accent) 18%, transparent), transparent);
      transform: translateX(-120%); animation: nr-beam 1300ms cubic-bezier(0.45, 0, 0.25, 1) both;
      animation-delay: var(--nr-at, 0ms);
    }
    .nr-copy { position: relative; display: grid; justify-items: center; gap: var(--sc-space-2, 8px); text-align: center; padding: 0 var(--sc-space-4, 16px); }
    /* ds-ok: display-size announcement word, deliberately above the type scale (cinematic reveal) */
    .sc-nr-word {
      font-family: var(--sc-font-display); text-transform: uppercase; color: var(--sc-accent);
      font-size: clamp(1.6rem, 5vw, 3.4rem); letter-spacing: 0.3em; padding-left: 0.3em; line-height: 1.1;
      text-shadow: 0 0 28px color-mix(in srgb, var(--sc-accent) 60%, transparent);
      animation: nr-word 1300ms cubic-bezier(0.2, 0.7, 0.2, 1) both; animation-delay: var(--nr-at, 0ms);
    }
    .nr-count {
      font-size: max(0.82rem, var(--sc-fs-ui-min, 13px), var(--sc-fs-floor)); letter-spacing: 0.24em; padding-left: 0.24em;
      text-transform: uppercase; color: var(--sc-fg-1);
      animation: nr-count 1300ms ease-out both; animation-delay: var(--nr-at, 0ms);
    }
    @keyframes nr-veil { 0% { opacity: 0; } 15% { opacity: 1; } 78% { opacity: 1; } 100% { opacity: 0; } }
    @keyframes nr-rail {
      0% { opacity: 0; transform: scaleX(0); }
      25% { opacity: 0.9; transform: scaleX(1); }
      75% { opacity: 0.9; transform: scaleX(1); }
      100% { opacity: 0; transform: scaleX(1.08); }
    }
    @keyframes nr-beam { 0% { transform: translateX(-120%); } 60% { transform: translateX(560%); } 100% { transform: translateX(560%); } }
    @keyframes nr-word {
      0% { opacity: 0; letter-spacing: 0.9em; filter: blur(12px); transform: translateY(10px) scale(0.96); }
      26% { opacity: 1; letter-spacing: 0.3em; filter: none; transform: none; }
      34% { text-shadow: 0 0 44px color-mix(in srgb, var(--sc-accent) 85%, transparent); }
      76% { opacity: 1; letter-spacing: 0.3em; filter: none; transform: none; }
      100% { opacity: 0; letter-spacing: 0.34em; filter: blur(4px); transform: scale(1.04); }
    }
    @keyframes nr-count {
      0%, 22% { opacity: 0; transform: translateY(6px); }
      38% { opacity: 1; transform: none; }
      76% { opacity: 1; }
      100% { opacity: 0; }
    }
    /* Phones and tablets: no blur filters (costly on mobile GPUs), same timeline. */
    @media (pointer: coarse) {
      .sc-nr-word { animation-name: nr-word-flat; }
    }
    @keyframes nr-word-flat {
      0% { opacity: 0; letter-spacing: 0.9em; transform: translateY(10px) scale(0.96); }
      26% { opacity: 1; letter-spacing: 0.3em; transform: none; }
      76% { opacity: 1; letter-spacing: 0.3em; transform: none; }
      100% { opacity: 0; letter-spacing: 0.34em; transform: scale(1.04); }
    }
    @media (prefers-reduced-motion: reduce) { .sc-nr-veil { display: none; } }
  `],
})
export class NewRevealComponent {
  readonly plan = input<RevealPlan | null>(null);
}

/**
 * One item of a reveal: while the plan plays, the item gets its entrance delay
 * (`--sc-nr-d`) and `sc-nr-item`, an announced item also `sc-nr-mark`. The
 * animations are global (`src/styles.scss`, "NEW REVEAL"); a caller that wants
 * the accent glow on a child (a framed tile) points `sc-nr-glow` at it from its
 * own styles.
 */
@Directive({
  selector: '[scRevealItem]',
  standalone: true,
  host: {
    '[class.sc-nr-item]': 'delay() !== null',
    '[class.sc-nr-mark]': 'marked()',
    '[style.--sc-nr-d.ms]': 'delay()',
  },
})
export class RevealItemDirective {
  /** The item's id in the plan. */
  readonly scRevealItem = input.required<string>();
  readonly revealPlan = input<RevealPlan | null>(null);

  delay(): number | null {
    return this.revealPlan()?.delays.get(this.scRevealItem()) ?? null;
  }

  marked(): boolean {
    return this.revealPlan()?.marked.has(this.scRevealItem()) ?? false;
  }
}
