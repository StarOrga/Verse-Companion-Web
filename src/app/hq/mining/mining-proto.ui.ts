import { ChangeDetectionStrategy, Component, Pipe, PipeTransform, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { LocaleService } from '../../core/locale/locale.service';
import { WorkOrderKind, WorkOrderStatus } from './mining-proto.types';

/**
 * PROTOTYPE UI helpers (concept/mining-crew-ops): number format, kind glyph,
 * status chip, sample-data tag. Shared by the work-order pages and the
 * refinery reference.
 */

/** A number in the reader's format (Intl, follows the app language/region). Impure: re-reads the locale signal. */
@Pipe({ name: 'mpNum', standalone: true, pure: false })
export class MiningNumberPipe implements PipeTransform {
  private readonly locale = inject(LocaleService);
  private cache: { loc: string; fmt: Intl.NumberFormat; digits: number } | null = null;

  transform(value: number | null | undefined, digits = 0): string {
    if (value == null || !Number.isFinite(value)) return '–';
    const loc = this.locale.intlLocale();
    if (!this.cache || this.cache.loc !== loc || this.cache.digits !== digits) {
      this.cache = { loc, digits, fmt: new Intl.NumberFormat(loc, { maximumFractionDigits: digits, minimumFractionDigits: 0 }) };
    }
    return this.cache.fmt.format(value);
  }
}

/** One 20px line glyph per work-order kind (ship laser, ROC, hand tool, salvage claw). Decorative. */
@Component({
  selector: 'sc-mining-kind-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      @switch (kind()) {
        @case ('ship') {
          <path d="M3 14l6-3 3-6 3 6 6 3-9 2z" />
          <path d="M12 16v5M9 21h6" />
        }
        @case ('roc') {
          <rect x="4" y="9" width="12" height="7" rx="2" />
          <circle cx="7" cy="18" r="2" /><circle cx="13" cy="18" r="2" />
          <path d="M16 11l5-3" />
        }
        @case ('fps') {
          <path d="M5 19l8-8" /><path d="M11 9l4-4 4 4-4 4z" />
          <path d="M4 20l2-2" />
        }
        @default {
          <path d="M4 7h16l-2 12H6z" /><path d="M9 7V4h6v3" /><path d="M9 12l6 4M15 12l-6 4" />
        }
      }
    </svg>
  `,
  styles: [`
    :host { display: inline-grid; place-items: center; width: 36px; height: 36px; flex: none;
      border: 1px solid var(--sc-border); border-radius: 8px; background: var(--sc-bg-2); color: var(--sc-accent); }
    svg { fill: none; stroke: currentColor; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
  `],
})
export class MiningKindIconComponent {
  readonly kind = input.required<WorkOrderKind>();
}

/** Status pill. Colour follows the step: running = accent, ready/sold = warning (needs you), paid = success. */
@Component({
  selector: 'sc-mining-status',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="pill" [attr.data-status]="status()">{{ 'mining.status.' + status() | translate }}</span>`,
  styles: [`
    .pill { display: inline-flex; align-items: center; gap: 6px; padding: 2px 10px; border-radius: 999px;
      border: 1px solid currentColor; font-size: max(0.8125rem, var(--sc-fs-floor)); line-height: 1.5; white-space: nowrap; color: var(--sc-fg-1); }
    .pill::before { content: ''; width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
    [data-status='refining'], [data-status='collected'] { color: var(--sc-accent); }
    [data-status='ready'], [data-status='sold'] { color: var(--sc-warning); }
    [data-status='paid'] { color: var(--sc-success); }
  `],
})
export class MiningStatusComponent {
  readonly status = input.required<WorkOrderStatus>();
}

/** The visible "sample data" tag on every number that is not real game/live data yet. */
@Component({
  selector: 'sc-sample-tag',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // ds-new: sample-data tag — a dashed warning-tone pill; StarUI has no "provisional data" marker yet.
  template: `<span class="tag">{{ 'mining.sample' | translate }}</span>`,
  styles: [`
    .tag { display: inline-flex; align-items: center; padding: 0 8px; border-radius: 999px; border: 1px dashed var(--sc-warning);
      color: var(--sc-warning); font-size: max(0.8125rem, var(--sc-fs-floor)); line-height: 1.6; letter-spacing: 0.02em; white-space: nowrap; }
  `],
})
export class SampleTagComponent {}
