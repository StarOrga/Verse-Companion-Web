import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { BetaService } from '../core/beta.service';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { HqPatchService } from './data/hq-patch.service';
import { HqNavComponent } from './hq-nav.component';
import { HqOverviewComponent } from './hq-overview.component';
import { HqLiveTickerComponent } from './now/hq-live-ticker.component';
import { HqStartFeedService } from './start/hq-start-feed.service';
import { HqStartComponent } from './start/hq-start.component';

/**
 * `/hq` — under the beta shell the cinematic Start page (hero search in the scene, the tiles, the HQ tab
 * strip); every other HQ page is its own route in {@link HqPageFrameComponent} (concept
 * hq-redesign-prototype, 2026-11-29). With the β off today's overview stays exactly as it is
 * ({@link HqOverviewComponent}).
 */
@Component({
  selector: 'sc-hq-landing',
  standalone: true,
  imports: [HqStartComponent, HqNavComponent, HqOverviewComponent, HqLiveTickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shell()) {
      <section class="start sc-stage-a">
        <sc-hq-start [patch]="feed.patchHit()" />
        <sc-hq-nav class="nav" active="start" />
      </section>
      <sc-hq-live-ticker page="start" />
    } @else {
      <sc-hq-overview />
    }
  `,
  styles: [
    `
      :host { display: block; }
      .start { display: flex; flex-direction: column; align-items: center; padding-bottom: calc(var(--sc-space-8, 64px) + var(--sc-fab-clear-block, 0px)); }
      .start sc-hq-start { min-height: 0; padding-bottom: 0; width: 100%; }
      .nav { width: min(100%, 1120px); margin-top: var(--sc-space-6, 32px); }
    `,
  ],
})
export class HqLandingComponent {
  readonly shell = inject(BetaService).isEnabled('shell');
  protected readonly feed = inject(HqStartFeedService);
  /** Loads the newest patch vs the reader's ships/sets and feeds the Start hero's patch hit (P8). */
  private readonly patch = inject(HqPatchService);

  constructor() {
    const chrome = inject(ShellChromeService);
    if (this.shell()) chrome.setHqPage('start');
    inject(DestroyRef).onDestroy(() => chrome.setHqPage(null));
  }
}
