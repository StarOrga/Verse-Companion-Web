import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { GaugeKey, LiveGauge } from '../now/hq-live-game.util';

const ICONS: Readonly<Record<GaugeKey, string>> = {
  shields: 'M12 3l7 2.6v5.2c0 4.6-2.9 8-7 10.2-4.1-2.2-7-5.6-7-10.2V5.6z',
  hull: 'M12 3l3.2 7.4L21 16v2.4L14.6 17 12 21l-2.6-4L3 18.4V16l5.8-5.6z',
  hydrogen: 'M12 3.5c3.4 4.2 5.4 7 5.4 10a5.4 5.4 0 0 1-10.8 0c0-3 2-5.8 5.4-10z',
  quantumFuel: 'M13.5 3L6 13.5h5L10.5 21 18 10.5h-5z',
  health: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  oxygen: 'M9 7.5a4.5 4.5 0 1 0 0 9 4.5 4.5 0 0 0 0-9z M16 12.5c0-1 .8-1.7 1.8-1.7s1.7.7 1.7 1.6c0 1.5-3.5 2-3.5 4.1h3.6',
  hunger: 'M7 3v7a2 2 0 0 0 4 0V3 M9 12v9 M16.5 3c-1.7 1.2-2.5 3.3-2.5 6.2 0 1.8.9 2.8 2.5 2.8zM16.5 12v9',
  thirst: 'M6.5 4h11l-1.4 16.5H7.9z M7.2 11.5h9.7',
};
const SHIP: readonly GaugeKey[] = ['shields', 'hull', 'hydrogen', 'quantumFuel'];

/**
 * The live gauges of ship and pilot as instruments: an arc of 270 degrees per value with its icon and figure, ship
 * first, then the pilot's vitals. A value under its warning share turns to the warning colour ({@link LiveGauge.low}).
 * The meter role and the written name carry the value for assistive tech; a gauge the game does not send is not drawn.
 *
 * ds-new: arc gauge (Now and Start of the HQ).
 */
@Component({
  selector: 'sc-hq-gauges',
  standalone: true,
  imports: [TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ul class="gauges">
      @for (x of shown(); track x.key) {
        @let name = 'hq.now.game.gauge.' + x.key | translate;
        <li [class.low]="x.low" [class.vital]="!x.ship" [attr.data-gauge]="x.key">
          <span class="dial" role="meter" aria-valuemin="0" aria-valuemax="100" [attr.aria-valuenow]="x.pct" [attr.aria-label]="name">
            <svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">
              <path class="rail" [attr.d]="ARC" pathLength="100" />
              <path class="val" [attr.d]="ARC" pathLength="100" [style.stroke-dashoffset]="100 - x.pct" />
              <path class="sym" [attr.d]="x.icon" />
            </svg>
            <span class="g-v">{{ x.pct }}<small>%</small></span>
          </span>
          <span class="g-n">{{ name }}</span>
        </li>
      }
    </ul>
  `,
  styles: [
    `
      :host { display: block; min-width: 0; container-type: inline-size; }
      .gauges { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--sc-space-3, 12px) var(--sc-space-2, 8px); margin: 0; padding: 0; list-style: none; }
      li { display: flex; flex-direction: column; align-items: center; gap: var(--sc-space-1, 4px); min-width: 0; --_g: var(--sc-accent); }
      li.vital { --_g: var(--sc-success); }
      li.low { --_g: var(--sc-warning); }
      .dial { position: relative; display: block; width: min(100%, 72px); aspect-ratio: 1; }
      svg { display: block; width: 100%; height: 100%; overflow: visible; }
      path { fill: none; stroke-linecap: round; }
      .rail { stroke: color-mix(in srgb, var(--_g) 18%, transparent); stroke-width: 3; }
      .val { stroke: var(--_g); stroke-width: 3; stroke-dasharray: 100; transition: stroke-dashoffset 700ms cubic-bezier(0.2, 0.7, 0.2, 1); }
      .sym { stroke: color-mix(in srgb, var(--_g) 75%, var(--sc-fg-2)); stroke-width: 1.6; transform: translate(24px, 38px) scale(0.68); stroke-linejoin: round; }
      .g-v { position: absolute; inset: 0; display: grid; grid-auto-flow: column; place-content: center; align-items: baseline; padding-bottom: 6px; color: var(--sc-fg-0); font: 600 1rem / 1 var(--sc-font-display); font-variant-numeric: tabular-nums; }
      .g-v small { color: var(--sc-fg-2); font: 400 0.8125rem / 1 var(--sc-font-body); font-size: 0.625em; }
      .low .g-v { color: var(--sc-warning); }
      .g-n { max-width: 100%; color: var(--sc-fg-2); font-size: 0.8125rem; line-height: 1.2; text-align: center; overflow-wrap: anywhere; hyphens: auto; }
      @container (min-width: 560px) { .gauges.wide, .gauges { grid-template-columns: repeat(8, minmax(0, 1fr)); } }
      @media (prefers-reduced-motion: reduce) { .val { transition: none; } }
    `,
  ],
})
export class HqGaugesComponent {
  readonly gauges = input.required<readonly LiveGauge[]>();
  /** Only the ship's four (the Start card has room for one row). */
  readonly shipOnly = input(false);

  /** 270 degrees around (32,32), open at the bottom. */
  protected readonly ARC = 'M12.9 51.1A27 27 0 1 1 51.1 51.1';
  protected readonly shown = computed(() =>
    this.gauges()
      .map((g) => ({ ...g, ship: SHIP.includes(g.key), icon: ICONS[g.key] }))
      .filter((g) => !this.shipOnly() || g.ship)
      .sort((a, b) => Number(b.ship) - Number(a.ship) || (a.ship ? SHIP.indexOf(a.key) - SHIP.indexOf(b.key) : 0)),
  );
}
