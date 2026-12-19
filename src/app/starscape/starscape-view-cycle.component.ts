import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from '../auth/auth.service';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { STARSCAPE_FILTERS, StarscapeFilterId, StarscapeService } from './starscape.service';

/** Quiet time after the last press before the picked view loads (tapping through never loads every step). */
export const VIEW_CYCLE_COMMIT_MS = 400;

/**
 * The gallery's four views as ONE compact button in the Verse head's action
 * area (admin feedback #491, round 2: the four-option segment took a row of
 * its own, "vllt. ein hübscher aussehender button den man durchtogglen kann
 * ohne dass man die anderen optionen sieht"). It shows only the current view
 * plus one step dot per view; a press moves to the next view (wraps), Shift +
 * press or ArrowLeft/ArrowUp to the previous one, ArrowRight/ArrowDown to the next.
 *
 * The label changes at once; the grid loads only after {@link VIEW_CYCLE_COMMIT_MS}
 * without a further press, so tapping from Alle to Sammlung costs one load and
 * one analytics event, not three. Signed out, the Sammlung (= `mine`, needs an
 * account) is left out of the cycle and the tooltip says why.
 *
 * Not `scAction`: it is a filter, not an action (root CLAUDE.md). The legacy
 * gallery keeps `<sc-starscape-filter-segment>`; both write the one root-scoped
 * `StarscapeService.filter`.
 */
@Component({
  selector: 'sc-starscape-view-cycle',
  standalone: true,
  imports: [TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="cycle"
      [attr.aria-label]="'starscape.cycle.aria' | translate: { current: (currentLabelKey() | translate), next: (nextLabelKey() | translate) }"
      [scTooltip]="(signedIn() ? 'starscape.cycle.tip' : 'starscape.cycle.tipSignedOut') | translate"
      scTooltipTier="info"
      (click)="step($event.shiftKey ? -1 : 1)"
      (keydown)="onKey($event)"
    >
      <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7" /><path d="M20 4v4.7h-4.7" />
        <path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3" /><path d="M4 20v-4.7h4.7" />
      </svg>
      <span class="label">{{ currentLabelKey() | translate }}</span>
      <span class="dots" aria-hidden="true">
        @for (v of views(); track v.id) { <span class="dot" [class.on]="v.id === shown()"></span> }
      </span>
    </button>
    <span class="sc-sr-only" aria-live="polite">{{ currentLabelKey() | translate }}</span>
  `,
  styles: [`
    :host { display: inline-flex; }
    /* ds-new: a cycle button - one pill that steps through a short set of views and shows only the current one
       (a candidate next to StarUI components.tabs / the segmented control). Pill radius, 36px like the secondary
       scAction beside it (48px on touch), spacing on --sc-space-*. */
    .cycle {
      display: inline-flex; align-items: center; gap: var(--sc-space-2);
      min-height: 36px; padding: var(--sc-space-1) var(--sc-space-3) var(--sc-space-1) var(--sc-space-2);
      border: 1px solid var(--sc-border); border-radius: 999px;
      background: color-mix(in srgb, var(--sc-bg-1) 70%, transparent); color: var(--sc-fg-0);
      font: inherit; font-size: max(0.82rem, var(--sc-fs-label-min, var(--sc-fs-ui-min)), var(--sc-fs-floor)); font-weight: 500;
      white-space: nowrap; cursor: pointer;
      transition: border-color var(--sc-t-fast, 0.15s) ease, color var(--sc-t-fast, 0.15s) ease;
    }
    .cycle:hover { border-color: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); }
    .cycle:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .icon {
      flex: none; width: 16px; height: 16px; fill: none; stroke: var(--sc-accent);
      stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round;
      transition: transform var(--sc-t-base, 0.25s) ease;
    }
    .cycle:active .icon { transform: rotate(90deg); }
    .label { min-width: 0; }
    /* One step dot per view: the current one stretches into an accent bar (where am I, how many are there). */
    .dots { display: inline-flex; align-items: center; gap: var(--sc-space-1); }
    .dot {
      width: 4px; height: 4px; border-radius: 999px; background: color-mix(in srgb, var(--sc-fg-2) 60%, transparent);
      transition: width var(--sc-t-fast, 0.15s) ease, background-color var(--sc-t-fast, 0.15s) ease;
    }
    .dot.on { width: 12px; background: var(--sc-accent); }
    @media (pointer: coarse) {
      .cycle { min-height: max(36px, var(--sc-tap-min)); }
      .cycle:active { transform: scale(0.97); }
    }
    @media (prefers-reduced-motion: reduce) { .cycle, .icon, .dot { transition: none; } }
  `],
})
export class StarscapeViewCycleComponent {
  private readonly svc = inject(StarscapeService);
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);

  readonly signedIn = computed(() => this.auth.isAuthenticated());
  /** The views the cycle steps through: all four, without the Sammlung while signed out. */
  readonly views = computed(() => STARSCAPE_FILTERS.filter((f) => f.id !== 'mine' || this.signedIn()));
  /** A press not yet committed to the service (the label shows it at once). */
  private readonly pending = signal<StarscapeFilterId | null>(null);
  readonly shown = computed<StarscapeFilterId>(() => this.pending() ?? this.svc.filter());

  private readonly index = computed(() => Math.max(0, this.views().findIndex((v) => v.id === this.shown())));
  readonly currentLabelKey = computed(
    () => STARSCAPE_FILTERS.find((f) => f.id === this.shown())?.labelKey ?? STARSCAPE_FILTERS[0].labelKey,
  );
  readonly nextLabelKey = computed(() => {
    const v = this.views();
    return v[(this.index() + 1) % v.length].labelKey;
  });

  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.flush());
  }

  /** Move `dir` views on (wrapping) and commit after the quiet time. */
  step(dir: 1 | -1): void {
    const v = this.views();
    if (v.length < 2) return;
    const next = v[(this.index() + dir + v.length) % v.length].id;
    this.pending.set(next);
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), VIEW_CYCLE_COMMIT_MS);
  }

  onKey(ev: KeyboardEvent): void {
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      this.step(-1);
    } else if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
      ev.preventDefault();
      this.step(1);
    }
  }

  /** Hand the pending view to the service (one load, one event). */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const id = this.pending();
    this.pending.set(null);
    if (!id || id === this.svc.filter()) return;
    if (id === 'mine' && !this.auth.isAuthenticated()) return;
    this.analytics.track('verse:gallery_filter_select', { filter: id });
    void this.svc.setFilter(id);
  }
}
