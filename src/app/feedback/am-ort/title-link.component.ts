import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * The look of a topic title that leads to its place (#562), one for both feedback panels: no underline, a quiet arrow
 * after the last word, colour and a small nudge on hover and keyboard focus. The anchor itself, its address, click
 * and tooltip stay with the caller, who puts the arrow glyph inside it.
 */
@Component({
  // On the native anchor, which stays the caller's: an element of its own could not be the link.
  // eslint-disable-next-line @angular-eslint/component-selector
  selector: 'a[sc-title-link]',
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.one-line]': 'oneLine()' },
  template: `
    @if (oneLine()) {
      <span class="cut">{{ text() }}</span><ng-container [ngTemplateOutlet]="arrow" />
    } @else {
      <span>{{ parts().start }}</span><span class="end">{{ parts().end }}<ng-container [ngTemplateOutlet]="arrow" /></span>
    }
    <ng-template #arrow><span class="arrow"><ng-content /></span></ng-template>
  `,
  styles: [`
    /* ds-new: title link — a heading that is a link: text colour at rest, accent arrow, accent and soft glow on hover; StarUI candidate "title link". */
    :host { position: relative; display: inline-block; max-width: calc(100% + 8px); margin-inline: -4px; padding-inline: 4px; box-sizing: border-box; vertical-align: top; border-radius: 4px; color: inherit; text-decoration: none;
      transition: color 0.16s ease, text-shadow 0.16s ease; --icon: 0.95em; --icon-stroke: 2; }
    .end { white-space: nowrap; }
    .arrow { display: inline-block; margin-left: 4px; vertical-align: -0.14em; color: color-mix(in srgb, var(--sc-accent) 75%, transparent);
      transition: color 0.16s ease, transform 0.16s ease; }
    :host(.one-line) { display: flex; align-items: center; min-width: 0; }
    .cut { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    :host(:is(:hover, :focus-visible)) { color: var(--sc-accent); text-decoration: none; text-shadow: 0 0 16px color-mix(in srgb, var(--sc-accent) 40%, transparent); }
    :host(:is(:hover, :focus-visible)) .arrow { color: var(--sc-accent); transform: translate(2px, -2px); }
    :host(:focus-visible) { outline: none; box-shadow: var(--sc-focus-ring); }
    /* A finger gets the full target without spreading the lines around the title. */
    @media (pointer: coarse) {
      :host(:not(.one-line)) { min-height: 0; }
      :host(:not(.one-line))::after { content: ''; position: absolute; inset: -12px 0; }
    }
    @media (prefers-reduced-motion: reduce) {
      :host, .arrow { transition: none; }
      :host(:is(:hover, :focus-visible)) .arrow { transform: none; }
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
