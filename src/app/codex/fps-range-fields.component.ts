// The value range fields of the FPS filters (concept round 9, r9-d-filters: "Schaden mindestens",
// "Masse höchstens" next to the existing select filters). ONE component for every site that offers
// them — the equip-mode FPS list, the Codex browse page's toolbar, its phone sheet and the beta
// bar's filter panel — so the sites cannot drift. It holds no state: the page owns the typed text
// (`texts`, `<key>.<min|max>` → raw text) and decides what the text means for its list.
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { FpsRangeDef, FpsRangeKey, parseBound } from './fps-value-ranges';

/** One edited bound. An empty `text` removes the bound. */
export interface FpsRangeTextChange {
  key: FpsRangeKey;
  bound: 'min' | 'max';
  text: string;
}

/** The typed text of every range field, `<key>.<min|max>` → raw text. */
export type FpsRangeTexts = Readonly<Record<string, string>>;

/** The text of one bound. */
export function rangeTextOf(texts: FpsRangeTexts, key: FpsRangeKey, bound: 'min' | 'max'): string {
  return texts[`${key}.${bound}`] ?? '';
}

/** `texts` with one bound changed; an empty text drops the entry. */
export function withRangeText(texts: FpsRangeTexts, change: FpsRangeTextChange): FpsRangeTexts {
  const next: Record<string, string> = { ...texts };
  const id = `${change.key}.${change.bound}`;
  if (change.text === '') delete next[id];
  else next[id] = change.text;
  return next;
}

let rangeFieldsSeq = 0;

@Component({
  selector: 'sc-fps-range-fields',
  imports: [TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- Text fields with a decimal keypad, not type=number: a half-typed "1," must not be wiped
         by the binding, and the native spinner is no app look. -->
    @for (d of defs(); track d.key) {
      <div class="facet range" [attr.data-range]="d.key">
        <span class="range-label" [id]="uid + '-' + d.key">{{ d.labelKey | translate }}@if (d.unit) {<span class="range-unit"> · {{ d.unit }}</span>}</span>
        <div class="range-fields" role="group" [attr.aria-labelledby]="uid + '-' + d.key"
             [class.bad]="inverted(d)">
          <input class="range-input" type="text" autocomplete="off"
                 [attr.inputmode]="d.allowNegative ? 'text' : 'decimal'"
                 data-bound="min"
                 [value]="text(d.key, 'min')"
                 (input)="emit(d.key, 'min', $any($event.target).value)"
                 [attr.placeholder]="'fps.ranges.min' | translate"
                 [attr.aria-label]="'fps.ranges.minAria' | translate: { label: (d.labelKey | translate) }" />
          <span class="range-dash" aria-hidden="true">–</span>
          <input class="range-input" type="text" autocomplete="off"
                 [attr.inputmode]="d.allowNegative ? 'text' : 'decimal'"
                 data-bound="max"
                 [value]="text(d.key, 'max')"
                 (input)="emit(d.key, 'max', $any($event.target).value)"
                 [attr.placeholder]="'fps.ranges.max' | translate"
                 [attr.aria-label]="'fps.ranges.maxAria' | translate: { label: (d.labelKey | translate) }" />
          @if (hasText(d.key)) {
            <button type="button" class="range-clear"
                    (click)="clear(d.key)"
                    [attr.aria-label]="'fps.ranges.clear' | translate: { label: (d.labelKey | translate) }"
                    [scTooltip]="'fps.ranges.clear' | translate: { label: (d.labelKey | translate) }"
                    scTooltipTier="label">×</button>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    /* The host leaves no box of its own: each range is a facet of the page's facet row. */
    :host { display: contents; }
    /* The label line and the field line of the neighbouring select facet: the host page names its
       label look and the gap under it (--sc-range-label-*); the field is as tall as the select
       trigger beside it (sc-select: 48px, radius 8), so both lines meet in one row. */
    .facet.range { display: flex; flex-direction: column; gap: var(--sc-range-label-gap, 4px); min-width: 0; }
    .range-label {
      font-size: var(--sc-range-label-fs, max(0.66rem, var(--sc-fs-floor)));
      letter-spacing: var(--sc-range-label-ls, 0.08em);
      text-transform: uppercase; color: var(--sc-fg-2); line-height: var(--sc-range-label-lh, normal);
    }
    .range-unit { text-transform: none; letter-spacing: 0; }
    /* min, dash, max, clear: the fields share what the row leaves (min-width 0), so the pair never
       runs past its panel; the clear track is empty (0 wide) until a bound is typed. */
    .range-fields {
      display: grid; grid-template-columns: minmax(64px, 80px) auto minmax(64px, 80px) auto;
      align-items: center; gap: 4px; min-width: 0;
    }
    .range-input {
      width: 100%; min-width: 0; box-sizing: border-box; padding: 8px 12px; border-radius: 8px;
      background: var(--sc-bg-0); border: 1px solid var(--sc-border); color: var(--sc-fg-0);
      font-family: inherit; font-size: max(0.88rem, var(--sc-fs-input)); font-variant-numeric: tabular-nums;
      min-height: max(48px, var(--sc-tap-min));
    }
    .range-input:focus { outline: none; border-color: var(--sc-accent); }
    .range-input:focus-visible { box-shadow: var(--sc-focus-ring); }
    .range-input::placeholder { color: var(--sc-fg-2); }
    /* min > max names no row: the pair is ignored, and the frame says why. A hint, not an error. */
    .range-fields.bad .range-input { border-color: var(--sc-warning); }
    .range-dash { color: var(--sc-fg-2); }
    .range-clear {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: max(32px, var(--sc-tap-min)); min-height: max(32px, var(--sc-tap-min));
      border: none; border-radius: 4px; background: transparent; color: var(--sc-fg-2); font-size: 1.2rem; cursor: pointer;
    }
    .range-clear:hover { color: var(--sc-accent); }
    .range-clear:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    /* Phones: one range per row, the two fields share the row (two pairs side by side would leave
       each field under 64px on a 390px panel). */
    @media (max-width: 640px) {
      .facet.range { flex: 1 1 100%; }
      .range-fields { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr) auto; }
    }
  `],
})
export class FpsRangeFieldsComponent {
  /** The ranges to offer, in order (only the ones the loaded data has values for). */
  readonly defs = input.required<readonly FpsRangeDef[]>();
  /** The typed text, `<key>.<min|max>` → raw text. */
  readonly texts = input<FpsRangeTexts>({});
  /** Label ids unique per instance: one page can render the set twice (toolbar and bar panel). */
  protected readonly uid = 'fps-range-' + ++rangeFieldsSeq;
  /** One bound was typed or cleared. */
  readonly textChange = output<FpsRangeTextChange>();

  text(key: FpsRangeKey, bound: 'min' | 'max'): string {
    return rangeTextOf(this.texts(), key, bound);
  }

  /** Whether either field holds text: its clear button shows. */
  hasText(key: FpsRangeKey): boolean {
    return !!this.text(key, 'min').trim() || !!this.text(key, 'max').trim();
  }

  /** Both bounds valid but min > max: the pair is ignored, the frame turns to the warning colour. */
  inverted(d: FpsRangeDef): boolean {
    const min = parseBound(this.text(d.key, 'min'), d.allowNegative);
    const max = parseBound(this.text(d.key, 'max'), d.allowNegative);
    return min !== null && max !== null && min > max;
  }

  emit(key: FpsRangeKey, bound: 'min' | 'max', text: string): void {
    this.textChange.emit({ key, bound, text });
  }

  clear(key: FpsRangeKey): void {
    this.textChange.emit({ key, bound: 'min', text: '' });
    this.textChange.emit({ key, bound: 'max', text: '' });
  }
}
