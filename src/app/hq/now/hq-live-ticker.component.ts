import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { DesktopCapabilityService } from '../../core/desktop-capability.service';
import { ScPopoverDismissDirective } from '../../shared/popover/sc-popover-dismiss.directive';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { ScPopupComponent } from '../../shared/popup/sc-popup.component';
import { HqAppLaunchComponent } from '../hq-app-launch.component';
import type { HqPageId } from '../hq-routes';
import { HqAppConnectionService } from './hq-app-connection.service';
import { AUSSICHT_SEEN_KEY, appStatusVisible, aussichtAutoOpen, hqAppAction, readAussichtSeen } from './hq-app-status.util';
import { HqLiveService } from './hq-live.service';
import { eventLabel } from './hq-live.util';
import { lastRelevantEvent, tickerAge } from './hq-live-ticker.util';

const TICK_MS = 30_000;

/**
 * The desktop app's status chip ("App-Status", concept 20261108-2135-hq-bestand round 1, "Klare Reiter"): bottom left
 * on every HQ page including Start, right of the hand-off launcher on its centre line, also before the app was ever
 * connected. Four states with their own mark (dashed ring / grey ring / green ring / glowing dot), the action the
 * state needs (download, start, none) and, on the chip itself, the page's "Aussicht": what the app does on this page.
 * While the app is missing the Aussicht opens by itself once per page; closing it is remembered.
 */
@Component({
  selector: 'sc-hq-live-ticker',
  standalone: true,
  imports: [TranslatePipe, ScPopoverDismissDirective, ScTooltipDirective, ScPopupComponent, HqAppLaunchComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (visible()) {
      @let st = status();
      @let pg = page()!;
      <div class="dock" [class.above-footer]="pg === 'statistik'" [attr.data-state]="st" [scPopoverDismiss]="shown()" (dismissed)="close()">
        @if (shown()) {
          <sc-popup class="aussicht" id="hq-app-aussicht" kind="panel" [backdrop]="false" [title]="'hq.appStatus.aussicht.title' | translate" (closed)="close()">
            <p class="a-text">{{ 'hq.appStatus.aussicht.' + pg | translate }}</p>
            @if (pg === 'jetzt') {
              <ul class="a-list">
                <li>{{ 'hq.appStatus.aussicht.jetztList.e1' | translate }}</li>
                <li>{{ 'hq.appStatus.aussicht.jetztList.e2' | translate }}</li>
                <li>{{ 'hq.appStatus.aussicht.jetztList.e3' | translate }}</li>
              </ul>
            }
          </sc-popup>
        }
        <div class="chip">
          <button type="button" class="face" [attr.aria-controls]="shown() ? 'hq-app-aussicht' : null" [attr.aria-expanded]="shown()" [scTooltip]="'hq.appStatus.aussicht.toggle' | translate" (click)="toggle()">
            <i class="mark" aria-hidden="true"></i>
            <b class="state">{{ 'hq.appStatus.state.' + st | translate }}</b>
            @switch (st) {
              @case ('tracking') {
                @if (event(); as ev) {
                  <em>{{ label(ev).key | translate: label(ev).params }}</em>
                  <small>{{ 'hq.ticker.ago.' + age(ev.at).unit | translate: { n: age(ev.at).n } }}</small>
                } @else {
                  <em>{{ 'hq.ticker.none' | translate }}</em>
                }
              }
              @case ('ready') {
                <em>{{ 'hq.appStatus.waiting' | translate }}</em>
              }
              @case ('off') {
                @if (lastSign(); as at) {
                  <small>{{ 'hq.appStatus.last' | translate }} {{ 'hq.ticker.ago.' + age(at).unit | translate: { n: age(at).n } }}</small>
                }
              }
            }
          </button>
          @if (action(); as a) {
            <sc-hq-app-launch class="go" look="chip" [mode]="a" [tipped]="true" />
          }
        </div>
        <span class="sc-sr-only" role="status">{{ 'hq.appStatus.state.' + st | translate }}</span>
      </div>
    }
  `,
  styles: [
    `
      :host { display: contents; }
      /* Right of the hand-off launcher (the feedback launcher's twin, bottom left) and centred on its line; where the
         page frame starts further in, on the page content's left edge. Nothing of it ever lies under a launcher. */
      .dock {
        --_h: 32px;
        --_lane: calc(max(var(--sc-fab-inset, 24px), env(safe-area-inset-left, 0px)) + var(--sc-fab-size, 56px) + var(--sc-fab-gutter, 12px));
        --_left: max(var(--_lane), calc((100vw - var(--sc-page-max, 1280px)) / 2 + var(--sc-page-gutter, 28px)));
        position: fixed; z-index: 4; left: var(--_left);
        bottom: calc(var(--sc-float-bottom, 24px) + (var(--sc-fab-size, 56px) - var(--_h)) / 2);
        max-width: min(36rem, calc(100vw - var(--_left) - var(--sc-fab-clear-inline, 92px)));
      }
      /* The last page ends in the shell footer (badge and hand-off launcher in its row): the chip stands above it. */
      @media (min-width: 1024px) {
        .dock.above-footer { bottom: calc(var(--sc-float-bottom, 24px) + var(--sc-fab-size, 56px) + var(--sc-space-6, 32px)); }
        /* The way-on cue stands centred on the same line: the chip ends before the middle. */
        .dock:not(.above-footer) { max-width: min(36rem, calc(50vw - var(--_left) - 5rem)); }
      }
      /* Bottom lane (concept hq-redesign D4, iteration 2): HQ has no page bar any more. Tablet width: the chip keeps the
         launcher's line. Phone width: row 1 is the fused search capsule + feedback launcher, row 2 holds this chip on the
         left and the Tools dial on the right (--sc-dial-bottom), so nothing floats on top of anything else. */
      @media (max-width: 1023px) {
        .dock.above-footer { bottom: calc(var(--sc-float-bottom, 24px) + var(--sc-fab-size, 56px) + var(--sc-space-6, 32px)); }
      }
      @media (max-width: 720px) {
        .dock, .dock.above-footer {
          --_left: var(--sc-space-3, 12px);
          bottom: calc(var(--sc-float-bottom, 16px) + var(--sc-bar-h, 56px) + var(--sc-space-2, 8px));
          max-width: calc(100vw - var(--_left) - var(--sc-fab-clear-inline, 92px));
        }
      }

      .chip {
        display: inline-flex; align-items: center; gap: 2px; box-sizing: border-box; height: var(--_h); max-width: 100%; padding: 0 3px 0 0;
        border: 1px solid var(--_ring); border-radius: 999px; background: color-mix(in srgb, var(--sc-bg-0) 93%, transparent);
      }
      .face {
        display: inline-flex; align-items: center; gap: 8px; min-width: 0; height: 100%; padding: 0 10px; margin: 0;
        border: 0; border-radius: 999px; background: none; cursor: pointer;
        font: inherit; font-size: max(0.8rem, var(--sc-fs-floor)); color: var(--sc-fg-1); white-space: nowrap;
      }
      .face:hover .state { text-decoration: underline; text-underline-offset: 3px; }
      .face:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .mark { flex: none; box-sizing: border-box; width: 12px; height: 12px; border-radius: 50%; }
      .state { flex: none; font-weight: 600; color: var(--_tone); }
      em { font-style: normal; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
      small { flex: none; color: var(--sc-fg-2); font-size: inherit; }
      .go { flex: none; }

      /* The four shapes: a dashed ring (missing), a grey ring (off), a green ring (ready), a filled dot that glows. */
      [data-state='missing'] { --_tone: var(--sc-accent); --_ring: color-mix(in srgb, var(--sc-accent) 55%, transparent); }
      [data-state='missing'] .chip { border-style: dashed; }
      [data-state='missing'] .mark { border: 2px dashed var(--sc-accent); }
      [data-state='off'] { --_tone: var(--sc-fg-2); --_ring: color-mix(in srgb, var(--sc-fg-2) 35%, transparent); }
      [data-state='off'] .mark { border: 2px solid var(--sc-fg-2); }
      [data-state='ready'] { --_tone: var(--sc-success); --_ring: color-mix(in srgb, var(--sc-success) 38%, transparent); }
      [data-state='ready'] .mark { border: 2px solid var(--sc-success); }
      [data-state='tracking'] { --_tone: var(--sc-success); --_ring: color-mix(in srgb, var(--sc-success) 38%, transparent); }
      [data-state='tracking'] .mark { width: 10px; height: 10px; margin: 1px; background: var(--sc-success); box-shadow: 0 0 8px var(--sc-success); }

      /* The host is shrink-wrapped by the chip it is positioned against (a 200px chip made a 200px card that
         broke its title into three lines), so it states the s tier itself. */
      .aussicht {
        position: absolute; left: 0; bottom: calc(100% + var(--sc-space-2, 8px)); text-align: start;
        inline-size: min(var(--sc-ov-s), calc(100vw - var(--_left) - var(--sc-rand, 16px))); max-inline-size: none;
      }
      .a-text { margin: 0; color: var(--sc-fg-1); line-height: 1.45; }
      .a-list { margin: var(--sc-space-2, 8px) 0 0; padding-left: 1.1em; color: var(--sc-fg-2); }
      .a-list li + li { margin-top: 2px; }

      /* Touch: every target gets the 48px the touch audit measures. */
      @media (pointer: coarse) { .dock { --_h: 48px; } }
      /* Phones: no "app on / off", no launch, no Aussicht - only live info from a tracking app stays. */
      @media (max-width: 749px) {
        .dock:not([data-state='tracking']) { display: none; }
        .dock .state, .dock .mark, .dock .go, .dock .aussicht { display: none; }
      }
    `,
  ],
})
export class HqLiveTickerComponent {
  readonly page = input<HqPageId | null>(null);

  private readonly live = inject(HqLiveService);
  private readonly conn = inject(HqAppConnectionService);
  private readonly canInstall = inject(DesktopCapabilityService).canInstall;
  private readonly clock = signal(Date.now());

  protected readonly status = this.conn.status;
  protected readonly visible = computed(() => appStatusVisible(this.page(), this.canInstall(), this.conn.settled()));
  protected readonly action = computed(() => hqAppAction(this.status()));
  protected readonly lastSign = this.conn.lastSignAt;
  protected readonly event = computed(() => lastRelevantEvent(this.live.events(), this.page()));
  protected readonly label = eventLabel;

  /** The page's Aussicht is open (by the reader, or by itself while the app is missing). */
  protected readonly open = signal(false);
  /** Below 750 px the Aussicht is hidden by CSS: it must not be mounted either (a hidden panel would take a history entry). */
  private readonly narrow = signal(typeof matchMedia === 'function' && matchMedia('(max-width: 749px)').matches);
  /** The Aussicht is open and actually on screen. */
  protected readonly shown = computed(() => this.open() && !this.narrow());
  /** Pages on which the reader closed the Aussicht while the app was missing. */
  private readonly seen = signal(readAussichtSeen(this.readStorage()));

  constructor() {
    const t = setInterval(() => this.clock.set(Date.now()), TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
    if (typeof matchMedia === 'function') {
      const mq = matchMedia('(max-width: 749px)');
      const onMq = () => this.narrow.set(mq.matches);
      mq.addEventListener('change', onMq);
      inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', onMq));
    }
    // A new page or a new state decides afresh: open by itself only while the app is missing and only once per page.
    effect(() => {
      const page = this.page();
      const status = this.status();
      const ready = this.visible();
      untracked(() => this.open.set(ready && aussichtAutoOpen(status, page, this.seen())));
    });
  }

  protected toggle(): void {
    if (this.open()) this.close();
    else this.open.set(true);
  }

  protected close(): void {
    if (!this.open()) return;
    this.open.set(false);
    const page = this.page();
    if (this.status() !== 'missing' || !page || this.seen().has(page)) return;
    const next = new Set(this.seen()).add(page);
    this.seen.set(next);
    try {
      localStorage.setItem(AUSSICHT_SEEN_KEY, JSON.stringify([...next]));
    } catch {
      /* Private window or blocked storage: the Aussicht just opens once more next time. */
    }
  }

  protected age(iso: string) {
    return tickerAge(iso, this.clock());
  }

  private readStorage(): string | null {
    try {
      return localStorage.getItem(AUSSICHT_SEEN_KEY);
    } catch {
      return null;
    }
  }
}
