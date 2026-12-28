import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { BetaService } from '../core/beta.service';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { HqOverviewComponent } from './hq-overview.component';
import { HqChartStartComponent } from './chart/hq-chart-start.component';
import { HqViewService } from './chart/hq-view.service';
import { HqStartComponent } from './start/hq-start.component';

/**
 * `/hq` - under the beta shell the Start page of the HQ redesign (title row with the search, Next-step card, Storage
 * and Plan, statistics banner); every other HQ page is its own route in {@link HqPageFrameComponent}, and the way
 * between them is the HQ frame's rail and phone bar (`HqShellComponent`). With the β off today's overview stays
 * exactly as it is ({@link HqOverviewComponent}).
 */
@Component({
  selector: 'sc-hq-landing',
  standalone: true,
  imports: [HqStartComponent, HqChartStartComponent, HqOverviewComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shell()) {
      @if (view.view() === 'chart') {
        <section class="chart sc-stage-a"><sc-hq-chart-start /></section>
      } @else {
        <section class="start sc-stage-a">
          <sc-hq-start />
        </section>
      }
    } @else {
      <sc-hq-overview />
    }
  `,
  styles: [
    `
      :host { display: block; }
      /* The chart view takes the shell's page frame: the stage spans the whole track here. */
      .chart { box-sizing: border-box; width: min(100%, var(--sc-page-max, 1280px)); margin-inline: auto; padding-inline: var(--sc-page-gutter, 16px); }
      /* The page column ends above the footer line; the launchers sit outside the column. */
      .start { padding-bottom: calc(var(--sc-footer-h, 80px) + var(--sc-space-4, 16px)); }
      /* The rail hangs on the left screen edge (24px inset, 36px stops, 12px to the page): a window too narrow to
         centre the column clear of it narrows the stage on both sides, so the column stays on the page axis. */
      @media (min-width: 1024px) { .start { padding-inline: max(0px, 72px - var(--sc-rand, 24px)); } }
      /* Phones: the bottom bar is the last element and closes the page. */
      @media (max-width: 1023px) { .start { padding-bottom: var(--sc-space-6, 32px); min-height: calc(100vh - 240px); min-height: calc(100dvh - 240px); } }
    `,
  ],
})
export class HqLandingComponent {
  readonly shell = inject(BetaService).isEnabled('shell');
  protected readonly view = inject(HqViewService);

  constructor() {
    const chrome = inject(ShellChromeService);
    if (this.shell()) chrome.setHqPage('start');
    this.view.adopt(inject(ActivatedRoute));
    inject(DestroyRef).onDestroy(() => chrome.setHqPage(null));
  }
}
