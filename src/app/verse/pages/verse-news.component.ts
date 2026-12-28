import { ChangeDetectionStrategy, Component, effect, inject, untracked } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { OverlayOriginService } from '../../shared/overlay-frame/overlay-origin.service';
import { ChildRouteService } from '../../shared/overlay-frame/child-route.service';
import { TranslatePipe } from '@ngx-translate/core';
import { NewsListComponent } from '../../news/news-list.component';
import { BetaService } from '../../core/beta.service';
import { VerseHeaderComponent } from '../shared/verse-header.component';
import { DOCK_HOST_CLASS, DOCK_WIDTH_STYLE } from '../shared/dock-width';
import { NewsService } from '../../news/news.service';
import { STREAM_CHANNELS } from '../../news/news-stage';
import { NewRevealComponent } from '../../shared/new-reveal/new-reveal.component';
import { pageReveal } from '../../shared/new-reveal/page-reveal';

/**
 * `/verse/news` — the Verse News stream under the uniform Verse subheader.
 * The stream's stage headline stays the page's `<h1>`, so the header carries
 * only crumbs, eyebrow and the status instrument. β off: the bare legacy list.
 */
@Component({
  selector: 'sc-verse-news',
  // Subpages sit in the page frame; only the hub runs edge to edge (concept 2026-10-28).
  host: { class: DOCK_HOST_CLASS },
  standalone: true,
  imports: [TranslatePipe, RouterOutlet, VerseHeaderComponent, NewsListComponent, NewRevealComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (enabled()) {
      <sc-verse-header planet="news" [title]="'verse.area.news' | translate" [subtitle]="'verse.frame.newsSub' | translate" />
    } @else if (!child.active()) {
      <h1 class="sc-sr-only">{{ 'verse.area.news' | translate }}</h1>
    }
    <!-- Shell beta: a direct load of /verse/news/:id is a full page, so the stream
         only stays underneath while the item is an overlay. -->
    @if (!enabledShell() || !child.active() || origin.overlaid()) {
      <!-- #508: the shared "what's new" reveal plays over the stream once per new batch. -->
      <div class="nr-zone">
        <sc-new-reveal [plan]="reveal.plan()" />
        <sc-news-list />
      </div>
    }
    <router-outlet />
  `,
  styles: [`:host { display: block; min-height: 100vh; min-height: 100dvh; } .nr-zone { position: relative; }`, DOCK_WIDTH_STYLE],
})
export class VerseNewsComponent {
  readonly enabled = inject(BetaService).isEnabled('verse');
  readonly enabledShell = inject(BetaService).isEnabled('shell');
  readonly origin = inject(OverlayOriginService);
  readonly child = inject(ChildRouteService).track();
  private readonly news = inject(NewsService);
  /** #508: "Neu in den News" over the stream when editorial items arrived since the last visit. */
  readonly reveal = pageReveal('news', 'verse.reveal.news');

  constructor() {
    // A direct load of one item is not a visit of the stream: no reveal, no mark.
    if (this.child.active() || !this.enabled()) this.reveal.skip();
    effect(() => {
      const items = (this.news.feed()?.news ?? []).filter((n) => STREAM_CHANNELS.includes(n.channel));
      if (items.length === 0) return;
      untracked(() => this.reveal.consider(items));
    });
  }
}
