import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { LocaleService } from '../../core/locale/locale.service';
import { MinuteClockService } from '../../core/minute-clock.service';
import { ScTooltipDirective } from '../tooltip/sc-tooltip.directive';
import { DataSource, dataAgeLevel, gameVersionAt, gameVersionLabel, isUnverified, relativeAge, relativeAgeText } from './data-age';
import { PatchTimelineService } from './patch-timeline.service';

/**
 * How old a value is, the same line everywhere: "Spiel 5.0 · vor 3 Std. · UEX", always these three, always in this
 * order; an unknown part reads "–" and is never left out. Behind them, as words and never by colour alone: "älter"
 * from one day, "alt" from seven, "ungeprüft" once a newer patch is live (docs/features/data-age.md).
 *
 * ```html
 * <sc-data-age [at]="p.updatedAt" source="uex" />                          <!-- the patch follows from the date -->
 * <sc-data-age [version]="build.patchVersion" [at]="checkedAt" source="scc-web" explain />
 * ```
 *
 * `at` is when the SOURCE last confirmed the value, never when this browser loaded it. Leave `version` out where
 * the source names none (UEX commodity prices): it is then the patch that was live at `at`, as far as the dates
 * settle it. Which patch is live is not an input, so no place can forget it.
 */
@Component({
  selector: 'sc-data-age',
  standalone: true,
  imports: [TranslatePipe, ScDatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="line" [attr.tabindex]="explain() ? 0 : null" [attr.role]="explain() ? 'note' : null" scTooltipTier="info"
          [scTooltip]="('dataAge.tip.' + source() | translate: { date: at() ? (at() | scDate: 'datetime') : '–' }) + (unverified() ? ' ' + ('dataAge.tip.unverified' | translate: { v: live() }) : '')">
      <span data-part="version">{{ 'dataAge.game' | translate: { v: label() ?? '–' } }}</span>
      <span class="dot" aria-hidden="true">·</span>
      <span data-part="age">{{ age() }}</span>
      <span class="dot" aria-hidden="true">·</span>
      <span data-part="source">{{ 'dataAge.source.' + source() | translate }}</span>
      @if (level() === 'older') { <span class="word" data-word="older">{{ 'dataAge.older' | translate }}</span> }
      @if (level() === 'old') { <span class="word warn" data-word="old">{{ 'dataAge.old' | translate }}</span> }
      @if (unverified()) { <span class="word warn" data-word="unverified">{{ 'dataAge.unverified' | translate }}</span> }
    </span>
  `,
  styles: [`
    :host { display: inline-block; max-width: 100%; min-width: 0; }
    .line {
      display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 0 4px; border-radius: 2px;
      color: var(--sc-fg-2); font-weight: 400; font-size: max(var(--sc-fs-ui-min), var(--sc-fs-floor));
      font-variant-numeric: tabular-nums; line-height: 1.5; text-transform: none; letter-spacing: normal;
    }
    .line:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .dot { opacity: 0.7; }
    /* ds-new: stand words of the data-age line (older / old / unverified), a hairline pill on the text's own colour. */
    .word { padding: 0 8px; border: 1px solid var(--sc-border); border-radius: 999px; color: var(--sc-fg-1); line-height: 18px; white-space: nowrap; }
    .word.warn { color: var(--sc-warning); border-color: color-mix(in srgb, var(--sc-warning) 50%, transparent); }
  `],
})
export class DataAgeComponent {
  private readonly patches = inject(PatchTimelineService);
  private readonly clock = inject(MinuteClockService);
  private readonly locale = inject(LocaleService);

  /** The patch the value was seen in. `undefined` = work it out from `at`; null = unknown. */
  readonly version = input<string | null | undefined>(undefined);
  readonly at = input<string | null | undefined>(null);
  readonly source = input.required<DataSource>();
  /** A single line (a header, a detail) is a tab stop, so the keyboard reaches its explanation; never a table row's. */
  readonly explain = input(false, { transform: (v: unknown) => v === '' || v === true });

  protected readonly live = this.patches.live;
  protected readonly label = computed(() => {
    const v = this.version();
    return v === undefined ? gameVersionAt(this.at(), this.patches.timeline()) : gameVersionLabel(v);
  });
  protected readonly age = computed(() => relativeAgeText(relativeAge(this.at(), this.clock.now()), this.locale.intlLocale()));
  protected readonly level = computed(() => dataAgeLevel(this.at(), this.clock.now()));
  protected readonly unverified = computed(() => isUnverified(this.label(), this.live()));

  constructor() {
    this.patches.ensureLoaded();
  }
}
