import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { StageSearchDirective } from '../../shell/fusion-bar/stage-search.directive';
import { HqStartBandComponent } from './hq-start-band.component';
import { HqStartColumnsComponent } from './hq-start-columns.component';
import { HqStartNextComponent } from './hq-start-next.component';
import { HqStartState } from './hq-start-state';

/**
 * The Start page of the HQ under the beta shell (HQ redesign rounds 4 and 5, design "Lagebild", variant "News-Band"
 * with the banner as statistics): one page column with
 *
 *  1. the title row: the page's only h1 and, beside it, the slot the bar's own search field stands on
 *  2. the Next-step card (one primary action, Now first)
 *  3. Storage and Plan as two equal columns
 *  4. the statistics banner across the width
 *
 * No eyebrow, no tab row, no Now band, no news, no floating app pill: the way between the HQ pages is the left-edge
 * rail and the phone bottom bar of the HQ frame. The scene behind it is the shell's; this page paints no background.
 */
@Component({
  selector: 'sc-hq-start',
  standalone: true,
  imports: [TranslatePipe, StageSearchDirective, HqStartNextComponent, HqStartColumnsComponent, HqStartBandComponent],
  providers: [HqStartState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <header class="head">
        <h1 class="title">{{ 'hq.start.title' | translate }}</h1>
        <div class="slot" scStageSearch data-stage-inline></div>
      </header>
      <sc-hq-start-next />
      <sc-hq-start-columns />
      <sc-hq-start-band />
    </div>
  `,
  styles: [
    `
      :host { display: flex; justify-content: center; }
      .wrap { width: min(100%, var(--sc-page-max, 1280px)); display: flex; flex-direction: column; gap: var(--sc-space-4, 16px); padding-top: var(--sc-space-5, 24px); text-align: left; }
      /* The title row: the h1 left, the search slot right, both on one line. */
      .head { display: flex; align-items: center; justify-content: space-between; gap: var(--sc-space-5, 24px); min-height: var(--sc-sub-h, 60px); }
      .title { margin: 0; font: 700 2rem / 1.1 var(--sc-font-display); letter-spacing: 0.04em; color: var(--sc-fg-0); }
      /* ds-ok: the stage slot stands in the title row here instead of centred under a hero (approved mock r5-d2-s1):
         its size is this row's, not the global [data-stage-slot] one. */
      .slot[data-stage-slot] { flex: 0 1 560px; width: auto; min-width: 0; height: var(--sc-sub-h, 60px); margin: 0; align-self: center; }
      @media (min-width: 1100px) and (max-height: 1079px) { .wrap { gap: var(--sc-space-3, 12px); padding-top: var(--sc-space-3, 12px); } }
      @media (max-width: 899px) {
        /* No room beside the title: the slot takes its own row under it, the full column wide. */
        .head { flex-direction: column; align-items: stretch; gap: var(--sc-space-1, 4px); }
        .title { display: flex; align-items: center; min-height: 40px; }
        .slot[data-stage-slot] { flex: none; width: 100%; margin: var(--sc-space-1, 4px) 0; }
      }
      @media (max-width: 720px) {
        .wrap { gap: var(--sc-space-3, 12px); padding-top: var(--sc-space-4, 16px); }
        .title { font-size: 1.75rem; }
      }
    `,
  ],
})
export class HqStartComponent {}
