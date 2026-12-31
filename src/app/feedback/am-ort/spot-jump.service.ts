import {
  ApplicationRef, ChangeDetectionStrategy, Component, ComponentRef, DestroyRef, EnvironmentInjector, Injectable, computed, createComponent, inject, signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { AnalyticsService } from '../../core/analytics.service';
import { FeedbackComposerSeedService } from '../feedback-composer-seed.service';
import { PanelNavigationService } from '../panel-navigation.service';
import { routePath } from './dock-pins';
import { BOARD_PATH, PanelTopic, TopicLink, boardPlace, placeLink, placeOf } from './panel-topics';
import { SpotFlashComponent, followSpot, pageTick } from './spot-follow';
import { SpotJump, jumpAfter, startJump } from './spot-jump';

export type TopicPlace = Pick<PanelTopic, 'id' | 'route' | 'shipRoute' | 'view' | 'spot' | 'panel'>;

/** A topic's place with the link that leads there; `route` names the page. */
export interface TopicWay extends TopicLink {
  place: TopicPlace;
  route: string | null;
}

/**
 * „Hingehen“ of the classic feedback board (#549), in the corner panel and on /admin/feedback: the page is opened by
 * the link itself, this service follows it there, has the spot pointed out and keeps the topic for the way back. The
 * dock has its own jump (`FeedbackDockService`), with pins and a bubble; what happens on the page is the same code
 * (`spot-follow.ts`). Reached only from the lazy board, so none of it is in the shell.
 */
@Injectable({ providedIn: 'root' })
export class SpotJumpService {
  private readonly router = inject(Router);
  private readonly analytics = inject(AnalyticsService);
  private readonly panelNav = inject(PanelNavigationService);
  private readonly seeds = inject(FeedbackComposerSeedService);
  private readonly app = inject(ApplicationRef);
  private readonly env = inject(EnvironmentInjector);

  private readonly url = toSignal(
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)),
    { initialValue: null },
  );
  private readonly jump = signal<SpotJump | null>(null);
  /** The jump once the router shows its page. */
  readonly arrivedJump = computed(() => (this.jump()?.page != null ? this.jump() : null));
  /** The topic whose spot the last jump did not find on its page. */
  readonly lostSpot = signal<string | null>(null);
  /** The jump started in the corner panel, which keeps its topic itself. */
  private fromPanel = false;
  /** Outlives the board: /admin/feedback is gone once the topic's page is there. */
  private layer: ComponentRef<SpotLayerComponent> | null = null;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      const jump = this.jump();
      if (!jump) return;
      const next = jumpAfter(jump, e);
      this.jump.set(next);
      if (jump.page !== null) return;
      if (next?.page != null) {
        // From the full page: the corner panel opens on this topic next, and so does the board itself.
        if (!this.fromPanel && next.page !== BOARD_PATH) this.seeds.parkTopic(jump.topicId);
      } else if (!next && !(e instanceof NavigationEnd) && this.fromPanel) {
        // The page did not open (refused, failed): the topic comes back.
        this.seeds.requestTopic(jump.topicId);
      }
    });
    inject(DestroyRef).onDestroy(() => this.layer?.destroy());
  }

  /** Where a topic's link leads. One about the feedback panel itself (#561) has none: the reader is in it. */
  linkOf(place: TopicPlace): TopicLink | null {
    return place.panel ? null : placeLink(place, this.url()?.urlAfterRedirects ?? this.router.url);
  }

  /** The way to every board topic's place; a topic without a reachable one is not in it. */
  waysOf(rows: readonly FeedbackRow[], threads: ReadonlyMap<string, readonly FeedbackMessage[]>): Map<string, TopicWay> {
    const ways = new Map<string, TopicWay>();
    for (const row of rows) {
      const place = boardPlace(row, threads.get(row.id));
      const link = this.linkOf(place);
      if (link) ways.set(row.id, { ...link, place, route: placeOf(place) });
    }
    return ways;
  }

  /** A plain click on a topic's link: the panel steps aside, the spot is pointed out once its page is there. */
  go(place: TopicPlace, fromPanel: boolean): void {
    const link = this.linkOf(place);
    const route = placeOf(place);
    if (!link || !route) return;
    this.layer ??= this.mountLayer();
    this.fromPanel = fromPanel;
    this.lostSpot.set(null);
    this.jump.set(startJump(this.router, link, { topicId: place.id, route, spot: place.spot, bubble: false }));
    if (fromPanel) this.panelNav.notifySpotJump();
    this.analytics.track('feedback:spot_open', { has_spot: !!place.spot });
  }

  /** The spot was pointed out. */
  end(): void {
    this.jump.set(null);
  }

  /** True when the topic's place is on the full board page itself. */
  onBoard(place: TopicPlace): boolean {
    return routePath(placeOf(place)) === BOARD_PATH;
  }

  private mountLayer(): ComponentRef<SpotLayerComponent> {
    const layer = createComponent(SpotLayerComponent, { environmentInjector: this.env });
    document.body.append(layer.location.nativeElement);
    this.app.attachView(layer.hostView);
    return layer;
  }
}

/** Draws the frame of a jump that has no dock around it. */
@Component({
  selector: 'sc-spot-layer',
  imports: [SpotFlashComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'data-sc-capture-hide': '' },
  template: `<sc-spot-flash [box]="follow.flash()" />`,
})
export class SpotLayerComponent {
  private readonly spots = inject(SpotJumpService);
  protected readonly follow = followSpot({
    jump: this.spots.arrivedJump,
    tick: pageTick(computed(() => !!this.spots.arrivedJump())),
    lost: (id) => this.spots.lostSpot.set(id),
    end: () => this.spots.end(),
  });
}
