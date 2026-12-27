import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';

/** One choice. `labelKey` is an i18n key — the component translates it itself. */
export interface ScSelectOption {
  readonly value: string;
  readonly labelKey: string;
  /**
   * Ready-made text that WINS over `labelKey`. For the rare caller that has to
   * render a label in a language other than the UI's — e.g. the Codex input
   * actions, where an English-original switch shows the taxonomy the way the
   * game names it. Leave unset for the normal, translated case.
   */
  readonly label?: string;
  /**
   * Interpolation parameters for `labelKey` — e.g. `{ days: 7 }` for a key
   * reading "{{days}} days". Only the translated branch uses them; a ready-made
   * `label` still wins.
   */
  readonly labelParams?: Record<string, unknown>;
  /**
   * Listed but not pickable — the native `<option disabled>`: a choice that
   * exists but has no data behind it yet. The trigger still shows it when it
   * is the current value; clicks, Enter and the arrow keys pass it by.
   */
  readonly disabled?: boolean;
  /**
   * i18n key of the group this option belongs to. Consecutive options with the
   * same key are listed under one group heading (e.g. "Hangar" / "Wish list");
   * options without a key carry no heading.
   */
  readonly groupKey?: string;
}

/** Lower case without accents, for the filter match ("Hurston" finds "hurston", "Orisón" finds "orison"). */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Sentinel for "nothing picked" — `null` on the wire, `''` inside the list. */
const NONE = '';

let uid = 0;

/**
 * Themed single-select — a listbox the app can actually style.
 *
 * A native `<select>` renders its OPEN state through the operating system: the
 * popup is drawn by Windows/macOS/Android, not by the page, so no amount of CSS
 * reaches it. On a dark, uppercase-display-font surface like this one the
 * expanded list therefore arrives as a bright system menu in the platform's own
 * font — which is exactly what admin feedback fd58a5eb called out ("die
 * aufgeklappten Drop-downs sind nicht in theme").
 *
 * So the control is rebuilt from a `button[role=combobox]` plus a
 * `ul[role=listbox]` the page owns and paints. The WAI-ARIA combobox pattern is
 * followed with `aria-activedescendant`: focus never leaves the trigger, the
 * active option is announced from the id the trigger points at, and the list is
 * a pure presentation layer. Keyboard behaviour mirrors a native select —
 * arrows/Home/End move, Enter/Space commit, Escape closes, typing jumps to the
 * first matching label.
 */
@Component({
  selector: 'sc-select',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'sc-select',
    '(document:pointerdown)': 'onDocumentPointerDown($event)',
    '(focusout)': 'onFocusOut($event)',
  },
  template: `
    <button
      type="button"
      class="trigger"
      role="combobox"
      [class.open]="open()"
      [disabled]="disabled()"
      [attr.aria-expanded]="open()"
      aria-haspopup="listbox"
      [attr.aria-controls]="listId"
      [attr.aria-label]="ariaLabel() || null"
      [attr.aria-activedescendant]="open() ? optionId(activeIndex()) : null"
      (click)="toggle()"
      (keydown)="onKeydown($event)"
    >
      <span class="value" [class.none]="value() === null">{{
        valueLabel() ?? (valueLabelKey() | translate: valueLabelParams())
      }}</span>
      <span class="chevron" aria-hidden="true"></span>
    </button>

    @if (open()) {
      <div class="panel" [class.up]="dropUp()">
      @if (filterable()) {
        <input
          class="filter sc-input"
          type="text"
          role="combobox"
          autocomplete="off"
          spellcheck="false"
          aria-autocomplete="list"
          aria-expanded="true"
          [attr.aria-controls]="listId"
          [attr.aria-label]="filterPlaceholderKey() | translate"
          [attr.placeholder]="filterPlaceholderKey() | translate"
          [attr.aria-activedescendant]="shown().length ? optionId(activeIndex()) : null"
          [value]="query()"
          (input)="setQuery($any($event.target).value)"
          (keydown)="onKeydown($event)"
          data-in="filter"
        />
      }
      <ul class="list" [id]="listId" role="listbox" [attr.aria-label]="ariaLabel() || null">
        @for (o of shown(); track o.value; let i = $index) {
          @if (o.groupKey && o.groupKey !== shown()[i - 1]?.groupKey) {
            <li class="group" role="presentation" data-out="group">{{ o.groupKey | translate }}</li>
          }
          <li
            [id]="optionId(i)"
            class="option"
            role="option"
            [class.active]="i === activeIndex()"
            [class.selected]="o.value === currentValue()"
            [class.disabled]="o.disabled"
            [attr.aria-selected]="o.value === currentValue()"
            [attr.aria-disabled]="o.disabled || null"
            (pointerdown)="$event.preventDefault()"
            (click)="choose(i)"
          >
            <span class="tick" aria-hidden="true"></span>
            <span class="label">{{ o.label ?? (o.labelKey | translate: o.labelParams) }}</span>
          </li>
        } @empty {
          <li class="empty" role="presentation" data-state="no-match">{{ 'common.select.noMatch' | translate }}</li>
        }
      </ul>
      </div>
    }
  `,
  styles: [`
    :host { position: relative; display: block; min-width: 0; }

    .trigger {
      display: flex; align-items: center; gap: 8px; width: 100%;
      padding: 10px 12px; border-radius: 8px; min-height: 48px; cursor: pointer;
      background: var(--sc-bg-0); border: 1px solid var(--sc-border); color: var(--sc-fg-0);
      font-family: inherit; font-size: 0.88rem; text-align: start;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .trigger:hover:not(:disabled) { border-color: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); }
    .trigger.open { border-color: var(--sc-accent); }
    /* Compact (the segmented control's density, pointer only): 32px, the height of a compact segment row beside it. */
    :host(.compact) .trigger { min-height: 32px; padding: 4px 10px; font-size: max(0.8rem, var(--sc-fs-floor)); }
    @media (pointer: coarse) { :host(.compact) .trigger { min-height: 48px; } }
    /* quiet: a subtle in-scene switcher (no fill, no frame until hover / open / focus). */
    :host(.quiet) .trigger { background: transparent; border-color: transparent; color: var(--sc-fg-1); }
    :host(.quiet) .trigger:hover:not(:disabled), :host(.quiet) .trigger.open, :host(.quiet) .trigger:focus-visible {
      background: color-mix(in srgb, var(--sc-bg-0) 70%, transparent); border-color: var(--sc-border); color: var(--sc-fg-0); }
    .trigger:disabled { opacity: 0.45; cursor: not-allowed; }

    .value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .value.none { color: var(--sc-fg-2); }

    /* Chevron drawn from a rotated square so it inherits the text colour and
       needs no asset. Flips when the list is open. */
    .chevron {
      flex: 0 0 auto; inline-size: 7px; block-size: 7px; margin-inline-start: auto;
      border-inline-end: 2px solid var(--sc-fg-2); border-block-end: 2px solid var(--sc-fg-2);
      transform: translateY(-2px) rotate(45deg); transition: transform 0.18s ease;
    }
    .trigger.open .chevron { transform: translateY(1px) rotate(-135deg); border-color: var(--sc-accent); }

    .panel {
      position: absolute; z-index: 30; inset-inline: 0; top: calc(100% + 4px);
      display: flex; flex-direction: column; gap: 4px; padding: 4px;
      background: var(--sc-bg-1); border: 1px solid var(--sc-accent); border-radius: 10px;
      box-shadow: var(--sc-glow), 0 12px 30px rgb(0 0 0 / 45%);
    }
    .panel.up { top: auto; bottom: calc(100% + 4px); }
    .list {
      margin: 0; padding: 0; list-style: none;
      max-height: 260px; overflow-y: auto; overscroll-behavior: contain;
    }
    /* Filter box of a filterable list: the app's text field, one 40px row above the options. */
    .filter { width: 100%; min-height: 40px; box-sizing: border-box; }
    /* ds-new: group heading inside a listbox (a small caption row); StarUI's select has no groups yet. */
    .group, .empty {
      padding: 8px 10px 4px; color: var(--sc-fg-2);
      font-size: max(var(--sc-fs-ui-min, 13px), var(--sc-fs-floor, 13px));
    }
    .group { font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; }
    .group:not(:first-child) { margin-top: 4px; border-top: 1px solid var(--sc-border); }
    .empty { padding-block: 8px; }

    .option {
      display: flex; align-items: center; gap: 8px; cursor: pointer;
      padding: 9px 10px; border-radius: 6px; min-height: 40px;
      color: var(--sc-fg-1); font-size: 0.86rem;
    }
    .option.active { background: color-mix(in srgb, var(--sc-accent) 16%, transparent); color: var(--sc-fg-0); }
    .option.selected { color: var(--sc-accent); }
    .option.disabled { opacity: 0.45; cursor: not-allowed; }
    .option.disabled.active { background: transparent; }
    .option .label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Checkmark for the committed value — the active row is carried by the
       highlight, the selected row by this tick, so the two never collide. */
    .tick {
      flex: 0 0 auto; inline-size: 11px; block-size: 11px; background: var(--sc-accent);
      clip-path: polygon(14% 44%, 0 60%, 40% 100%, 100% 18%, 84% 0, 38% 68%);
      opacity: 0; transition: opacity 0.12s ease;
    }
    .option.selected .tick { opacity: 1; }

    @media (prefers-reduced-motion: reduce) {
      .chevron, .tick, .trigger { transition: none; }
    }
  `],
})
export class ScSelectComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly i18n = inject(TranslateService);
  private readonly injector = inject(Injector);

  /** Choices WITHOUT the empty one — that is prepended from `placeholderKey`. */
  readonly options = input.required<readonly ScSelectOption[]>();
  readonly value = input<string | null>(null);
  readonly disabled = input(false);
  /**
   * Whether the list carries a "nothing picked" row at all. Filters default to
   * `true` (clearing a facet is a real choice); a REQUIRED picker — a role, a
   * channel — sets it to `false`, because an empty row there offers a value the
   * caller cannot accept and would have to translate back into a default.
   */
  readonly allowEmpty = input(true);
  /** i18n key for the "nothing picked" row (and the trigger's empty label). */
  readonly placeholderKey = input('common.select.none');
  /** Ready-made text for that row, overriding `placeholderKey` — see `label`. */
  readonly placeholderLabel = input<string | null>(null);
  readonly ariaLabel = input('');
  /**
   * Opt-in type-to-filter box at the top of the open list, for long lists
   * (100+ places). Focus moves into the box while the list is open; arrows,
   * Enter and Escape work there as on the trigger. A key typed on the closed
   * trigger opens the list with that key as the filter.
   */
  readonly filterable = input(false);
  /** i18n key of the filter box's placeholder and accessible name. */
  readonly filterPlaceholderKey = input('common.select.filter');

  readonly valueChange = output<string | null>();

  readonly listId = `sc-select-${++uid}`;
  readonly open = signal(false);
  readonly dropUp = signal(false);
  readonly activeIndex = signal(0);
  /** Text in the filter box; reset whenever the list opens. */
  readonly query = signal('');

  /**
   * Placeholder first, then the caller's options — so index 0 is "none"
   * whenever `allowEmpty` is on. With it off the caller's options ARE the
   * list; the placeholder label still backs the trigger for a null value that
   * has not been resolved to a default yet.
   */
  readonly choices = computed<readonly ScSelectOption[]>(() =>
    this.allowEmpty()
      ? [
          { value: NONE, labelKey: this.placeholderKey(), label: this.placeholderLabel() ?? undefined },
          ...this.options(),
        ]
      : [...this.options()],
  );

  /**
   * The rows actually listed: every choice, or with a filter text the choices
   * whose label contains it (case- and accent-insensitive). The empty row only
   * shows with no filter text. All keyboard indices point into this list.
   */
  readonly shown = computed<readonly ScSelectOption[]>(() => {
    const all = this.choices();
    const q = fold(this.query());
    if (!this.filterable() || !q) return all;
    return all.filter((o) => o.value !== NONE && fold(this.labelOf(o)).includes(q));
  });

  readonly currentValue = computed(() => this.value() ?? NONE);

  private readonly currentChoice = computed(() =>
    this.choices().find((o) => o.value === this.currentValue()),
  );

  readonly valueLabelKey = computed(() => this.currentChoice()?.labelKey ?? this.placeholderKey());

  /** Interpolation parameters for the picked option's `labelKey`. */
  readonly valueLabelParams = computed(() => this.currentChoice()?.labelParams);

  /** Pre-translated text for the picked option, when the caller supplied one. */
  readonly valueLabel = computed(() => this.currentChoice()?.label ?? null);

  optionId(i: number): string {
    return `${this.listId}-o${i}`;
  }

  toggle(): void {
    if (this.open()) this.close();
    else this.openList();
  }

  close(): void {
    if (this.open()) this.open.set(false);
  }

  choose(i: number): void {
    const picked = this.shown()[i];
    if (!picked || picked.disabled) return;
    this.close();
    this.triggerEl()?.focus();
    const next = picked.value === NONE ? null : picked.value;
    if (next !== this.value()) this.valueChange.emit(next);
  }

  onKeydown(ev: KeyboardEvent): void {
    if (this.disabled()) return;
    // Enter, arrows and Escape belong to an open IME (ja/ko/zh): they pick or drop its candidate.
    if (ev.isComposing) return;
    const last = this.shown().length - 1;
    const inFilter = ev.target instanceof HTMLInputElement;

    switch (ev.key) {
      case 'ArrowDown':
        ev.preventDefault();
        if (!this.open()) this.openList();
        else if (!ev.altKey) this.moveTo(this.activeIndex() + 1, last, 1);
        return;
      case 'ArrowUp':
        ev.preventDefault();
        if (!this.open()) this.openList();
        else if (ev.altKey) this.close();
        else this.moveTo(this.activeIndex() - 1, last, -1);
        return;
      case 'Home':
        if (inFilter) return;
        ev.preventDefault();
        if (!this.open()) this.openList();
        else this.moveTo(0, last, 1);
        return;
      case 'End':
        if (inFilter) return;
        ev.preventDefault();
        if (!this.open()) this.openList();
        else this.moveTo(last, last, -1);
        return;
      case 'Enter':
      case ' ':
        if (inFilter && ev.key === ' ') return;
        ev.preventDefault();
        if (this.open()) this.choose(this.activeIndex());
        else this.openList();
        return;
      case 'Escape':
        if (this.open()) {
          ev.preventDefault();
          ev.stopPropagation();
          this.close();
          if (inFilter) this.triggerEl()?.focus();
        }
        return;
      case 'Tab':
        this.close();
        return;
      default:
        if (inFilter || ev.key.length !== 1 || ev.ctrlKey || ev.metaKey || ev.altKey) return;
        if (this.filterable()) {
          // The typed key seeds the filter box of the list it opens.
          ev.preventDefault();
          if (!this.open()) this.openList();
          this.setQuery(this.query() + ev.key);
        } else this.typeahead(ev);
    }
  }

  onDocumentPointerDown(ev: Event): void {
    if (this.open() && !this.host.nativeElement.contains(ev.target as Node)) this.close();
  }

  onFocusOut(ev: FocusEvent): void {
    const next = ev.relatedTarget as Node | null;
    if (this.open() && (!next || !this.host.nativeElement.contains(next))) this.close();
  }

  setQuery(q: string): void {
    this.query.set(q);
    const i = this.shown().findIndex((o) => !o.disabled);
    this.activeIndex.set(i < 0 ? 0 : i);
    this.scrollActiveIntoView();
  }

  private labelOf(o: ScSelectOption): string {
    return o.label ?? String(this.i18n.instant(o.labelKey, o.labelParams) ?? '');
  }

  private openList(): void {
    if (this.disabled()) return;
    this.query.set('');
    const i = this.choices().findIndex((o) => o.value === this.currentValue());
    this.activeIndex.set(i < 0 ? 0 : i);
    // Open upward when the panel would otherwise run off the bottom — the
    // pickers sit in a sticky bar that can end up anywhere on screen.
    const rect = this.triggerEl()?.getBoundingClientRect();
    const room = rect ? window.innerHeight - rect.bottom : Number.POSITIVE_INFINITY;
    this.dropUp.set(room < 280 && (rect?.top ?? 0) > 280);
    this.open.set(true);
    this.scrollActiveIntoView();
    if (this.filterable()) {
      // The box exists only once the open list has rendered.
      afterNextRender(() => (this.host.nativeElement.querySelector('.filter') as HTMLInputElement | null)?.focus(), {
        injector: this.injector,
      });
    }
  }

  /** Move the highlight to `to`, stepping on in `dir` past disabled options; stays put when none is left. */
  private moveTo(to: number, last: number, dir: 1 | -1): void {
    const items = this.shown();
    let i = Math.min(last, Math.max(0, to));
    while (i >= 0 && i <= last && items[i]?.disabled) i += dir;
    if (i < 0 || i > last) return;
    this.activeIndex.set(i);
    this.scrollActiveIntoView();
  }

  /** Jump to the first label starting with the typed character, native-style. */
  private typeahead(ev: KeyboardEvent): void {
    const needle = ev.key.toLowerCase();
    const items = this.choices();
    const from = this.open() ? this.activeIndex() + 1 : 0;
    for (let n = 0; n < items.length; n++) {
      const i = (from + n) % items.length;
      if (items[i].disabled) continue;
      const label = this.labelOf(items[i]);
      if (label.toLowerCase().startsWith(needle)) {
        ev.preventDefault();
        if (!this.open()) this.openList();
        this.activeIndex.set(i);
        this.scrollActiveIntoView();
        return;
      }
    }
  }

  private triggerEl(): HTMLButtonElement | null {
    return this.host.nativeElement.querySelector('.trigger');
  }

  private scrollActiveIntoView(): void {
    queueMicrotask(() => {
      const el = this.host.nativeElement.querySelector(`[id="${this.optionId(this.activeIndex())}"]`);
      el?.scrollIntoView({ block: 'nearest' });
    });
  }
}
