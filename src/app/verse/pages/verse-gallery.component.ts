import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ScActionDirective } from '../../shared/action/sc-action.directive';
import { OverlayOriginService } from '../../shared/overlay-frame/overlay-origin.service';
import { ChildRouteService } from '../../shared/overlay-frame/child-route.service';
import { TranslatePipe } from '@ngx-translate/core';
import { DesktopConnectionService } from '../../desktop/desktop-connection.service';
import { StarscapeComponent } from '../../starscape/starscape.component';
import { StarscapeFilterSegmentComponent } from '../../starscape/starscape-filter-segment.component';
import { BetaService } from '../../core/beta.service';
import { VerseHeaderComponent } from '../shared/verse-header.component';
import { DOCK_HOST_CLASS, DOCK_WIDTH_STYLE } from '../shared/dock-width';

/**
 * `/verse/gallery` — the Starscape gallery under the shared subpage head (the
 * page actions in it, the four views in a tool row above the grid). The
 * app download lives in the header apps menu only (no notice or promo here).
 * Every image carries a share button. β off:
 * the bare legacy gallery.
 */
@Component({
  selector: 'sc-verse-gallery',
  // Subpages sit in the page frame; only the hub runs edge to edge (concept 2026-10-28).
  host: { class: DOCK_HOST_CLASS },
  standalone: true,
  imports: [RouterLink, RouterOutlet, TranslatePipe, ScActionDirective, VerseHeaderComponent, StarscapeComponent, StarscapeFilterSegmentComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [hidden]="hideList()">
    @if (enabled()) {
      <!-- The Verse head as on News and Patches; only the page actions sit in it, each behind the
           head's fine divider. Nothing wraps (admin feedback #491). -->
      <sc-verse-header planet="gallery" [title]="'verse.area.gallery' | translate" [subtitle]="'starscape.subtitle' | translate">
        <span vhSub> {{ 'starscape.subtitleAppPre' | translate }}<a class="app-link" routerLink="/apps/starscape">{{ 'starscape.subtitleAppLink' | translate }}</a>{{ 'starscape.subtitleAppPost' | translate }}</span>
        @if (connected()) {
          <span vhActions class="conn"><span class="dot" aria-hidden="true"></span>{{ 'verse.gallery.connected' | translate }}</span>
          <span vhActions class="share">
            <button type="button" scAction tier="secondary" (click)="shareGallery()">
              <svg class="sc-action-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
              </svg>
              <span>{{ 'verse.gallery.share' | translate }}</span>
            </button>
          </span>
        }
      </sc-verse-header>

      <!-- The four views pick what the grid shows, so they sit with the grid, in a tool row of their
           own above it, at the segment's standard size (admin feedback #491: crammed into the head
           next to the actions they squeezed the subtitle, the status and the share label onto two lines). -->
      <div class="tools sc-enter" style="--sc-enter-i: 1">
        <sc-starscape-filter-segment />
        @if (hint(); as h) { <p class="hint" role="status">{{ h | translate }}</p> }
      </div>

      <sc-starscape class="sc-enter" style="--sc-enter-i: 2" [embedded]="true" />
    } @else {
      <sc-starscape />
    }
    </div>
    <router-outlet />
  `,
  styles: [`
    /* Reserved height: the late grid cannot push the footer up into view (layout shift). */
    :host { display: block; min-height: 100vh; min-height: 100dvh; }
    /* The connection status: one quiet line, a dot and the words, never broken. */
    .conn {
      display: inline-flex; align-items: center; gap: 8px; white-space: nowrap;
      font-size: max(0.82rem, var(--sc-fs-floor)); color: var(--sc-fg-1);
    }
    .dot { flex: none; width: 8px; height: 8px; border-radius: 999px; background: var(--sc-success); }
    .share { display: inline-flex; }
    .app-link { color: var(--sc-accent); }
    .tools { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; }
    .hint { margin: 0; color: var(--sc-fg-2); font-size: max(0.82rem, var(--sc-fs-floor)); }
  `, DOCK_WIDTH_STYLE],
})
export class VerseGalleryComponent {
  private readonly connections = inject(DesktopConnectionService);
  readonly enabled = inject(BetaService).isEnabled('verse');
  private readonly shell = inject(BetaService).isEnabled('shell');
  private readonly origin = inject(OverlayOriginService);
  private readonly child = inject(ChildRouteService).track();
  /** Shell beta: a direct load of /verse/gallery/:imageId is a full page - the grid stays only under an overlay. */
  readonly hideList = computed(() => this.shell() && this.child.active() && !this.origin.overlaid());
  
  readonly connected = computed(() => {
    this.connections.connections();
    return this.connections.stateFor('starscape') === 'connected';
  });
  readonly hint = signal<string | null>(null);

  constructor() {
    void this.connections.refresh();
  }

  async shareGallery(): Promise<void> {
    const url = `${location.origin}/verse/gallery`;
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    if (nav?.share) {
      try {
        await nav.share({ title: 'Starscape', url });
      } catch {
        /* dismissed */
      }
      return;
    }
    try {
      await nav!.clipboard.writeText(url);
      this.hint.set('starscape.share.copied');
    } catch {
      this.hint.set('starscape.share.failed');
    }
  }
}
