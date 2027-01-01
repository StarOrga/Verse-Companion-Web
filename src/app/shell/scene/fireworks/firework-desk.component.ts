import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { AnalyticsService } from '../../../core/analytics.service';
import { ViewportModeService } from '../../../core/viewport-mode';
import { ScActionDirective } from '../../../shared/action/sc-action.directive';
import { ScPopupComponent } from '../../../shared/popup/sc-popup.component';
import { ScTooltipDirective } from '../../../shared/tooltip/sc-tooltip.directive';
import { PageCornerService } from '../../corners/page-corner.service';
import { ACTS } from './firework-acts';
import { AMOUNT_MAX, AMOUNT_MIN, FireworkDeskService, TEMPO_MAX, TEMPO_MIN } from './firework-desk.service';
import { FireworkViewService } from './firework-view.service';

const ICON = 'M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.9 2.9M15.5 15.5l2.9 2.9M18.4 5.6l-2.9 2.9M8.5 15.5l-2.9 2.9';

/**
 * The holiday desk: a quiet button at the bottom of the hub while a holiday's show runs. It opens a
 * small panel to send up its four acts (on New Year's towns, rockets, the HQ salute and giants) by
 * hand, as often as one likes, to switch each of them off, to choose how much goes up by itself, and
 * to slow time down. It stays open beside the show until it is closed. Its last button hides the page
 * around the show (firework-view.service). Where the Tools dial is drawn (phone, tablet) the button is
 * one of its entries instead.
 */
@Component({
  selector: 'sc-firework-desk',
  standalone: true,
  imports: [TranslatePipe, ScActionDirective, ScPopupComponent, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (desk.live()) {
      <aside class="wrap" [class.idle]="view.idle() && !open()" [attr.aria-label]="key('title') | translate">
        @if (!inDial() || view.on()) {
          <button #fab type="button" class="fab" aria-haspopup="dialog" [attr.aria-expanded]="open()"
                  [attr.aria-label]="key('open') | translate" [scTooltip]="key('open') | translate" scTooltipTier="label"
                  (click)="toggle()">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="icon" /></svg>
          </button>
        }
        @if (open()) {
          <div class="panel">
            <sc-popup kind="panel" size="menu" [float]="true" [backClose]="false" initialFocus="container"
                      [title]="key('title') | translate" (closed)="close()">
              <div class="body">
                <p class="auto" aria-hidden="true">{{ 'fireworks.auto' | translate }}</p>
                @for (act of acts; track act) {
                  <div class="act">
                    <button scAction type="button" class="go" (click)="desk.launch(act)">{{ key('launch.' + act) | translate }}</button>
                    <button type="button" role="switch" class="sw" [attr.aria-checked]="desk.on()[act]"
                            [attr.aria-label]="'fireworks.autoAria' | translate: { name: key('name.' + act) | translate }" (click)="desk.toggle(act)">
                      <span class="track" aria-hidden="true"><span class="knob"></span></span>
                    </button>
                  </div>
                }
                <label class="slide">
                  <span class="name">{{ 'fireworks.amount' | translate }}</span>
                  <input type="range" [min]="amountMin" [max]="amountMax" step="0.1" [value]="desk.amount()"
                         [attr.aria-valuetext]="amountPercent()" (input)="desk.setAmount(+$any($event.target).value)" />
                  <span class="value">{{ amountPercent() }}</span>
                </label>
                <label class="slide">
                  <span class="name">{{ 'fireworks.tempo' | translate }}</span>
                  <input type="range" [min]="min" [max]="max" step="0.1" [value]="desk.tempo()"
                         [attr.aria-valuetext]="percent()" (input)="desk.setTempo(+$any($event.target).value)" />
                  <span class="value">{{ percent() }}</span>
                </label>
                <button scAction type="button" class="only" (click)="toggleView()">{{ (view.on() ? 'fireworks.all' : desk.holiday() === 'newYear' ? 'fireworks.only' : 'fireworks.onlyShow') | translate }}</button>
              </div>
            </sc-popup>
          </div>
        }
      </aside>
    }
  `,
  styles: `
    :host { display: contents; }
    /* Beside the hand-off button in the bottom left corner, on its centre line; the panel opens upward. */
    .wrap {
      --_d: max(44px, var(--sc-tap-min, 44px));
      position: fixed; z-index: 59; /* with the other corner buttons, below every modal band layer */
      inset-inline-start: calc(max(var(--sc-fab-inset, 24px), env(safe-area-inset-left, 0px)) + var(--sc-fab-size, 56px) + var(--sc-space-2));
      bottom: calc(var(--sc-fab-inset, 24px) + (var(--sc-fab-size, 56px) - var(--_d)) / 2);
      display: flex; flex-direction: column-reverse; align-items: flex-start; gap: var(--sc-space-2);
    }
    .fab {
      display: inline-grid; place-items: center; width: var(--_d); height: var(--_d); padding: 0; cursor: pointer;
      border: 1px solid transparent; border-radius: 50%; background: none; color: var(--sc-fg-2);
      transition: color var(--sc-t-fast), border-color var(--sc-t-fast), background var(--sc-t-fast), opacity var(--sc-t-slow, 420ms);
    }
    /* Only the fireworks, and nobody has touched anything for a while. */
    .wrap.idle .fab { opacity: 0.25; }
    @media (prefers-reduced-motion: reduce) { .fab { transition: none; } }
    .fab:hover, .fab[aria-expanded='true'] { color: var(--sc-accent); border-color: var(--sc-border); background: var(--sc-bg-1); }
    .fab:focus-visible, .sw:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
    svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; }
    .panel { display: block; inline-size: min(var(--sc-ov-menu), calc(100vw - 32px)); }
    .body { display: flex; flex-direction: column; gap: var(--sc-space-1); }
    .auto { margin: 0; text-align: end; color: var(--sc-fg-2); font-size: max(13px, var(--sc-fs-floor)); }
    .act { display: flex; align-items: center; gap: var(--sc-space-2); }
    /* Made for hammering on it: no double-tap zoom, no text selection. */
    .go { flex: 1; min-width: 0; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
    .go:active { background: color-mix(in srgb, var(--sc-accent) 28%, transparent); }
    .sw { flex: none; display: grid; place-items: center; width: 54px; height: var(--_d); padding: 0; border: 0; border-radius: 8px; background: none; cursor: pointer; }
    .track { position: relative; width: 38px; height: 22px; border-radius: 999px; background: var(--sc-bg-2); border: 1px solid var(--sc-border); }
    .knob { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--sc-fg-2); transition: transform 0.16s; }
    .sw[aria-checked='true'] .track { background: color-mix(in srgb, var(--sc-accent) 35%, transparent); border-color: var(--sc-accent); }
    .sw[aria-checked='true'] .knob { transform: translateX(16px); background: var(--sc-accent); }
    .slide { display: flex; align-items: center; gap: var(--sc-space-2); min-height: var(--_d); color: var(--sc-fg-1); font-size: max(13px, var(--sc-fs-floor)); }
    .name { flex: none; min-width: 7ch; }
    .slide input { flex: 1; min-width: 0; height: var(--_d); accent-color: var(--sc-accent); }
    .value { width: 6ch; text-align: end; white-space: nowrap; font-variant-numeric: tabular-nums; }
    /* Phone: the panel is a bar of the transient row, beside the launcher's lane. */
    :host-context(html[data-sc-phone]) .wrap, :host-context(html[data-sc-compact]) .wrap {
      inset-inline: 12px var(--sc-fab-clear-inline); bottom: var(--sc-lane-transient-bottom);
    }
    :host-context(html[data-sc-phone]) .panel { inline-size: 100%; }
    :host-context(html.sc-popup-large-open) .wrap { visibility: hidden; }
  `,
})
export class FireworkDeskComponent {
  protected readonly desk = inject(FireworkDeskService);
  protected readonly view = inject(FireworkViewService);
  private readonly injector = inject(Injector);
  private readonly fab = viewChild<ElementRef<HTMLButtonElement>>('fab');
  private readonly corner = inject(PageCornerService);
  private readonly mode = inject(ViewportModeService);
  private readonly analytics = inject(AnalyticsService);
  protected readonly acts = ACTS;
  protected readonly icon = ICON;
  protected readonly min = TEMPO_MIN;
  protected readonly max = TEMPO_MAX;
  protected readonly amountMin = AMOUNT_MIN;
  protected readonly amountMax = AMOUNT_MAX;
  protected readonly open = signal(false);
  /** The Tools dial takes the button in (the same condition as FabDialComponent.shown). */
  protected readonly inDial = computed(() => this.mode.phone() || this.mode.compact() || this.mode.tablet());
  protected readonly percent = computed(() => `${Math.round(this.desk.tempo() * 100)} %`);
  protected readonly amountPercent = computed(() => `${Math.round(this.desk.amount() * 100)} %`);

  constructor() {
    effect((onCleanup) => {
      if (!this.desk.live() || !this.inDial()) return;
      const open = this.key('open');
      untracked(() => onCleanup(this.corner.register('fireworks', { icon: ICON, labelKey: open, run: () => this.toggle(), order: 40 })));
    });
  }

  /** The holiday's own words. */
  protected key(name: string): string {
    return `fireworks.${this.desk.holiday()}.${name}`;
  }

  protected toggle(): void {
    this.open.update((o) => !o);
    if (this.open()) this.analytics.track('app:fireworks_desk_open', { holiday: this.desk.holiday() });
  }

  protected close(): void {
    this.open.set(false);
    // What opened the desk may be hidden now (the Tools dial): focus goes to the desk's own button.
    if (this.view.on()) afterNextRender(() => this.fab()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
  }

  /** Only the fireworks, or the whole page again (#576). */
  protected toggleView(): void {
    if (this.view.on()) this.view.end();
    else this.view.start(() => this.onEscape());
    this.analytics.track('app:fireworks_view_toggle', { only_fireworks: this.view.on() });
  }

  /** In the fireworks-only view: the first Escape closes the desk, the next one brings the page back. */
  private onEscape(): boolean {
    if (this.open()) this.close();
    else this.toggleView();
    return true;
  }
}
