import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { PanelIconComponent } from './panel-icons.component';

/**
 * The look of a topic title that leads to its place (#562), one for both feedback panels: no underline, a quiet arrow
 * after the last word, colour and a small nudge on hover and keyboard focus. The anchor itself, its address, click
 * and tooltip stay with the caller.
 */
@Component({
  selector: 'a[scTitleLink]',
  imports: [PanelIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.one-line]': 'oneLine()' },
  template: `@if (oneLine()) {<span class="cut">{{ text() }}</span><sc-panel-icon name="go" />} @else {<span>{{ parts().start }}</span><span class="end">{{ parts().end }}<sc-panel-icon name="go" /></span>}`,
  styles: [`
    /* ds-new: title link — a heading that is a link: text colour at rest, accent arrow, accent and soft glow on hover; StarUI candidate "title link". */
    :host { position: relative; display: inline-block; max-width: 100%; vertical-align: top; border-radius: 4px; color: inherit; text-decoration: none;
      transition: color 0.16s ease, text-shadow 0.16s ease; --icon: 0.95em; --icon-stroke: 2; }
    .end { white-space: nowrap; }
    sc-panel-icon { display: inline-block; margin-left: 4px; vertical-align: -0.14em; color: color-mix(in srgb, var(--sc-accent) 75%, transparent);
      transition: color 0.16s ease, transform 0.16s ease; }
    :host(.one-line) { display: flex; align-items: center; min-width: 0; }
    .cut { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    :host(:is(:hover, :focus-visible)) { color: var(--sc-accent); text-decoration: none; text-shadow: 0 0 16px color-mix(in srgb, var(--sc-accent) 40%, transparent); }
    :host(:is(:hover, :focus-visible)) sc-panel-icon { color: var(--sc-accent); transform: translate(2px, -2px); }
    :host(:focus-visible) { outline: none; box-shadow: var(--sc-focus-ring); }
    /* A finger gets the full target without spreading the lines around the title. */
    @media (pointer: coarse) {
      :host(:not(.one-line)) { min-height: 0; }
      :host(:not(.one-line))::after { content: ''; position: absolute; inset: -12px 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      :host, sc-panel-icon { transition: none; }
      :host(:is(:hover, :focus-visible)) sc-panel-icon { transform: none; }
    }
  `],
})
export class TitleLinkComponent {
  readonly text = input.required<string>();
  /** One line that is cut off with an ellipsis; the arrow stays in view. */
  readonly oneLine = input(false);
  /** The last word (of an endless one its end) keeps the arrow on its line. */
  protected readonly parts = computed(() => {
    const text = this.text().trimEnd();
    const at = text.search(/\S{1,24}$/);
    return at < 0 ? { start: '', end: text } : { start: text.slice(0, at), end: text.slice(at) };
  });
}
