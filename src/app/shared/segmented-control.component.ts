import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { QueryParamsHandling, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ScTooltipDirective } from './tooltip/sc-tooltip.directive';

/**
 * Router target for a segment whose state lives in the URL. When present the
 * segment renders as a real `<a>` instead of a `<button>` — middle click,
 * Ctrl/Cmd+click and "open in new tab" are browser features that only work on
 * an anchor, so a bookmarkable filter must never be a click handler.
 */
export interface ScSegmentLink {
  /** `routerLink` commands — `[]` keeps the current route and only swaps params. */
  readonly commands: unknown[];
  readonly queryParams?: Record<string, string | number>;
  readonly queryParamsHandling?: QueryParamsHandling;
}

/** One segment. `label` is ready-made text and WINS over the i18n `labelKey`. */
export interface ScSegmentOption {
  /**
   * Stable identity of this choice. It is what the control emits and what the
   * caller compares against, so it should read as a name ('all', 'release'),
   * not as a display string — a label may be translated, an id may not.
   */
  readonly value: string;
  /** Ready-made text, for labels that come from data (an RSI series name). */
  readonly label?: string;
  /** i18n key, translated by the control. Ignored when `label` is set. */
  readonly labelKey?: string;
  /** Optional i18n key for the app tooltip (`[scTooltip]`, label tier) — use for abbreviated labels. */
  readonly titleKey?: string;
  /** Turns this segment into a link. Set it on ALL options or on none. */
  readonly link?: ScSegmentLink;
  /**
   * Visible but not pickable (button mode only). Rendered with
   * `aria-disabled`, not `disabled`: a disabled button swallows the pointer,
   * so its `titleKey` tooltip — the place to say WHY — would never show.
   */
  readonly disabled?: boolean;
}

/**
 * Segmented control — one row of mutually exclusive choices in a single pill.
 *
 * Extracted from the telemetry time-range picker (`sc-telemetry-stats`) so the
 * app has ONE look for "pick exactly one of these", instead of a second
 * chip-bar dialect per page (admin feedback 1f78e57f).
 *
 * Two modes, chosen per option:
 *
 * - **Buttons** (default) — a WAI-ARIA radio group. Picking is a client-side
 *   action, so it is a real `<button>`; the group carries a roving tabindex and
 *   arrow/Home/End keys move the selection, which is what a screen reader and a
 *   keyboard user expect from a radio group.
 * - **Links** (`option.link`) — for state that lives in the URL. Then it is a
 *   plain labelled group of anchors: `aria-current` marks the active one and
 *   the browser owns focus order, because a roving tabindex on links would
 *   remove them from the tab sequence for no gain.
 *
 * Geometry is deliberately stable: segments never wrap, so the control's height
 * cannot change when a label does, and the row it sits in cannot reflow around
 * it. Where the labels are wider than the viewport the pill scrolls sideways
 * rather than pushing anything off screen.
 */
@Component({
  selector: 'sc-segmented',
  standalone: true,
  imports: [TranslatePipe, RouterLink, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'sc-segmented', '[class.chips]': "variant() === 'chips'" },
  template: `
    <div
      class="seg"
      [attr.role]="linkMode() ? 'group' : 'radiogroup'"
      [attr.aria-label]="ariaLabel() || null"
      (keydown)="onKeydown($event)"
    >
      @for (o of options(); track o.value; let i = $index) {
        @if (o.link; as link) {
          <a
            class="seg-btn"
            [class.active]="o.value === value()"
            [attr.aria-current]="o.value === value() ? 'true' : null"
            [scTooltip]="o.titleKey ? (o.titleKey | translate) : null" scTooltipTier="label"
            [routerLink]="link.commands"
            [queryParams]="link.queryParams ?? null"
            [queryParamsHandling]="link.queryParamsHandling ?? ''"
            >{{ o.label ?? (o.labelKey ?? '' | translate) }}</a
          >
        } @else {
          <button
            type="button"
            class="seg-btn"
            role="radio"
            [class.active]="o.value === value()"
            [class.disabled]="o.disabled"
            [attr.aria-checked]="o.value === value()"
            [attr.aria-disabled]="o.disabled ? 'true' : null"
            [scTooltip]="o.titleKey ? (o.titleKey | translate) : null" scTooltipTier="label"
            [attr.tabindex]="i === activeIndex() ? 0 : -1"
            (click)="pick(o.value)"
            >{{ o.label ?? (o.labelKey ?? '' | translate) }}</button
          >
        }
      }
    </div>
  `,
  styles: [`
    /* Shrink-to-fit by default, so the pill is exactly as wide as its segments.
       A caller that wants it to span its slot (a phone row) sets
       display:block / a width on the element from its own stylesheet — the
       segments then share the space via flex: 1 0 auto below. */
    :host { display: inline-block; max-width: 100%; min-width: 0; vertical-align: top; }

    .seg {
      display: flex; width: 100%;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: var(--sc-bg-1);
      /* Sideways scroll, not overflow: when the labels are wider than the slot
         the pill scrolls inside its own bounds instead of pushing whatever
         shares the row off screen. overflow-y:hidden keeps the rounded
         corners clipping the segments. */
      overflow-x: auto; overflow-y: hidden; scrollbar-width: none;
    }
    .seg::-webkit-scrollbar { display: none; }
    .seg-btn {
      display: inline-flex; align-items: center; justify-content: center;
      /* 48px, not the 44px minimum: the app-wide reveal/press animations scale
         interactive elements by 0.994, which measures a 44px control as 43px. */
      min-height: 48px; padding: 0 1rem;
      /* Grow into a wide slot, but never shrink a label into an ellipsis. */
      flex: 1 0 auto;
      font: inherit; font-size: max(0.82rem, var(--sc-fs-label-min, var(--sc-fs-ui-min)), var(--sc-fs-floor));
      white-space: nowrap; text-decoration: none; cursor: pointer;
      background: transparent; color: var(--sc-fg-2);
      border: 0; border-right: 1px solid var(--sc-border);
    }
    .seg-btn:last-child { border-right: 0; }
    .seg-btn:hover { color: var(--sc-fg-0); background: color-mix(in srgb, var(--sc-fg-0) 6%, transparent); }
    .seg-btn:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); }
    .seg-btn.active { background: var(--sc-accent); color: var(--sc-bg-0); font-weight: 600; }
    .seg-btn.active:hover { background: var(--sc-accent); color: var(--sc-bg-0); }
    .seg-btn.disabled, .seg-btn.disabled:hover { color: color-mix(in srgb, var(--sc-fg-2) 45%, transparent); background: transparent; cursor: not-allowed; }
    /* Compact: for a control that sits inside a dense panel (the Einordnung
       head). Touch keeps the 48px row — compact is a pointer-only density. */
    :host(.compact) .seg-btn { min-height: 30px; padding: 0 0.75rem; font-size: max(0.74rem, var(--sc-fs-label-min, var(--sc-fs-ui-min)), var(--sc-fs-floor)); }
    @media (pointer: coarse) { :host(.compact) .seg-btn { min-height: 48px; } }

    @media (max-width: 560px) { .seg-btn { padding: 0 0.75rem; } }

    /* Chips: the same radio group drawn as separate pills that WRAP - for choices whose count or
       label length comes from data ("An Nachschub X anhängen"), where one scrolling bar would hide
       options. Replaces the hand-rolled pill groups in the HQ dialogs (popup-aufbau polish #26). */
    :host(.chips) .seg { flex-wrap: wrap; gap: 6px; border: 0; border-radius: 0; background: none; overflow: visible; }
    :host(.chips) .seg-btn { flex: 0 1 auto; min-height: 36px; padding: 0 12px; white-space: normal; text-align: start;
      border: 1px solid var(--sc-border); border-radius: 999px; background: var(--sc-bg-0); color: var(--sc-fg-1); }
    :host(.chips) .seg-btn:hover { border-color: var(--sc-accent); color: var(--sc-fg-0); background: var(--sc-bg-0); }
    :host(.chips) .seg-btn:focus-visible { box-shadow: var(--sc-focus-ring); }
    :host(.chips) .seg-btn.active, :host(.chips) .seg-btn.active:hover {
      border-color: var(--sc-accent); background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-fg-0); font-weight: 600; }
    :host(.chips) .seg-btn.disabled, :host(.chips) .seg-btn.disabled:hover { border-color: var(--sc-border); background: var(--sc-bg-0); }
    :host(.chips.compact) .seg-btn { min-height: 28px; padding: 0 10px; font-size: max(0.78rem, var(--sc-fs-label-min, var(--sc-fs-ui-min)), var(--sc-fs-floor)); }
    @media (pointer: coarse) { :host(.chips) .seg-btn, :host(.chips.compact) .seg-btn { min-height: 48px; } }
  `],
})
export class ScSegmentedComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly options = input.required<readonly ScSegmentOption[]>();
  /** The selected option's `value`. Anything unknown selects nothing. */
  readonly value = input<string | null>(null);
  /** Accessible name of the group — already translated by the caller. */
  readonly ariaLabel = input<string>('');

  /**
   * `bar` (default): one pill that scrolls sideways. `chips`: separate pills that wrap, for a
   * data-driven number of options or long labels.
   */
  readonly variant = input<'bar' | 'chips'>('bar');

  /** Emitted on a pick in button mode. Link mode navigates instead. */
  readonly valueChange = output<string>();

  /** Any option carrying a router target puts the whole control in link mode. */
  readonly linkMode = computed(() => this.options().some((o) => !!o.link));

  /**
   * Which segment holds the group's single tab stop. Falls back to the first
   * one when the current value matches nothing, so the control can never drop
   * out of the tab order entirely.
   */
  readonly activeIndex = computed(() => {
    const i = this.options().findIndex((o) => o.value === this.value());
    return i >= 0 ? i : 0;
  });

  pick(value: string): void {
    if (this.options().find((o) => o.value === value)?.disabled) return;
    if (value !== this.value()) this.valueChange.emit(value);
  }

  /** Radio-group keyboard model: arrows/Home/End move the selection AND focus. */
  onKeydown(ev: KeyboardEvent): void {
    if (this.linkMode()) return; // links keep the browser's own tab order
    const options = this.options();
    if (options.length === 0) return;
    const current = this.activeIndex();
    // Disabled segments are stepped over, never landed on.
    const step = (from: number, dir: 1 | -1): number => {
      let i = from;
      for (let tries = options.length; tries > 0; tries--) {
        i = (i + dir + options.length) % options.length;
        if (!options[i].disabled) return i;
      }
      return from;
    };
    let next: number;
    switch (ev.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = step(current, 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = step(current, -1);
        break;
      case 'Home':
        next = step(options.length - 1, 1);
        break;
      case 'End':
        next = step(0, -1);
        break;
      default:
        return;
    }
    ev.preventDefault();
    this.pick(options[next].value);
    // Index, not identity: the option order is fixed, so the nth button is
    // still the nth button after the caller writes the new value back.
    this.host.nativeElement.querySelectorAll<HTMLElement>('.seg-btn')[next]?.focus();
  }
}
