import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** 24-grid glyphs of the feedback dock, drawn with the stroke of every `scAction` icon. */
const ICONS = {
  bubble: ['M4 5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-4 4V5z'],
  fold: ['M6 6l6 6-6 6M12 6l6 6-6 6'],
  pin: ['M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z', 'M12 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z'],
  list: ['M9 6h11M9 12h11M9 18h11', 'M4 6h.01M4 12h.01M4 18h.01'],
  pages: ['M4.5 5h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', 'M14.5 5h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z', 'M4.5 14h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z', 'M14.5 14h5a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z'],
  board: ['M5.5 4h13a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z', 'M9.2 4v16M14.8 4v16'],
  received: ['M4 13l2.6-8h10.8L20 13v6H4z', 'M4 13h5a3 3 0 0 0 6 0h5'],
  in_progress: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M12 7.5V12l3 2'],
  turn: ['M12 4.4a3.6 3.6 0 1 0 0 7.2 3.6 3.6 0 0 0 0-7.2z', 'M5 20c.6-4 3.4-6 7-6s6.4 2 7 6'],
  live: ['M12 20V5M6 11l6-6 6 6'],
  grow: ['M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7'],
  shrink: ['M20 10h-6V4M4 14h6v6M14 10l6-6M10 14l-6 6'],
  swap: ['M8 8l-4 4 4 4M16 8l4 4-4 4'],
  check: ['M5 12.5l4.5 4.5L19 7.5'],
  next: ['M9 6l6 6-6 6'],
  prev: ['M15 6l-6 6 6 6'],
  up: ['M6 15l6-6 6 6'],
  go: ['M7 17L17 7M9 7h8v8'],
  done: ['M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z', 'M8 12.3l2.8 2.8L16 9.5'],
} as const;

export type PanelIconName = keyof typeof ICONS;

/** One glyph of the feedback dock; always decorative, its control carries the label. */
@Component({
  selector: 'sc-panel-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 24 24" aria-hidden="true">@for (d of paths(); track d) { <path [attr.d]="d" /> }</svg>`,
  styles: [`
    :host { display: block; flex: none; width: var(--icon, 18px); height: var(--icon, 18px); }
    svg { display: block; width: 100%; height: 100%; fill: none; stroke: currentColor; stroke-width: var(--icon-stroke, 1.8); stroke-linecap: round; stroke-linejoin: round; }
  `],
})
export class PanelIconComponent {
  readonly name = input.required<PanelIconName>();
  readonly paths = computed<readonly string[]>(() => ICONS[this.name()]);
}
