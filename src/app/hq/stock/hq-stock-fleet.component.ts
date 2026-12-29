import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { SHIP_ROLES } from '../../codex/codex-ship-filters';
import type { HangarShip } from '../../hangar/hangar.types';
import { PATH_ICONS } from '../../shared/item-path/path-icons';
import { HqInventoryService } from '../data/hq-inventory.service';
import { hqStockLink } from '../hq-routes';
import { fleetLayout } from './hq-fleet-layout';
import { HqShipBayComponent } from './hq-ship-bay.component';

/** Narrowest card that still shows a ship and not a strip of it. */
const CARD_W = 220;
const GAP = 12;

/**
 * The ships on the Storage overview: the flagship as the large picture, the others around it, the mix of roles as
 * links into the Hangar. The layout ({@link fleetLayout}) follows the width, so the block always ends in a full row.
 */
@Component({
  selector: 'sc-hq-stock-fleet',
  standalone: true,
  imports: [RouterLink, TranslatePipe, HqShipBayComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="lbl">
      <h2><svg viewBox="0 0 24 24" aria-hidden="true">@for (d of icon; track $index) { <path [attr.d]="d" /> }</svg>{{ 'hq.bestand.deck.kind.ships' | translate }}<b class="num">{{ ships().length }}</b></h2>
      @if (mix().length > 1) {
        <nav class="mix" [attr.aria-label]="'hq.bestand.deck.roleAria' | translate">
          @for (m of mix(); track m.role) {
            <a [routerLink]="hangar.commands" [queryParams]="{ bestand: 'hangar', rolle: m.role }">{{ 'hq.bestand.deck.role.' + m.role | translate }}<b class="num">{{ m.n }}</b></a>
          }
        </nav>
      }
    </header>
    <ul class="fleet" [class.tall]="layout().tall" [class.two]="cols() === 2" [style.--cols]="cols()">
      @for (s of shown(); track s.id) {
        <li [style.grid-column-end]="'span ' + (plain() ? 1 : layout().spans[$index])" [class.lead]="!plain() && $first"><sc-hq-ship-bay [ship]="s" [lead]="!plain() && $first" [wide]="!plain() && layout().spans[$index] > 1" /></li>
      }
      @if (!plain()) {
        @switch (layout().tail) {
          @case ('add') {
            <li class="tail"><button type="button" (click)="add.emit()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>{{ 'hq.bestand.addShip' | translate }}</button></li>
          }
          @case ('more') {
            <li class="tail"><a [routerLink]="hangar.commands" [queryParams]="hangar.queryParams"><b class="num">+{{ ships().length - shown().length }}</b>{{ 'hq.bestand.deck.allShips' | translate: { n: ships().length } }}</a></li>
          }
        }
      }
    </ul>
  `,
  styles: [
    `
      :host { display: block; min-width: 0; }
      svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .num { font-variant-numeric: tabular-nums; }
      .lbl { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px var(--sc-space-4, 16px); min-height: 32px; margin-bottom: var(--sc-space-2, 8px); }
      h2 { display: inline-flex; align-items: center; gap: var(--sc-space-2, 8px); margin: 0; color: var(--sc-fg-1); font: 600 0.8125rem / 1.2 var(--sc-font-display); letter-spacing: 0.12em; text-transform: uppercase; }
      h2 svg { color: var(--sc-accent); }
      h2 b { color: var(--sc-fg-2); font-weight: 500; }
      .mix { display: flex; flex-wrap: wrap; gap: 0 var(--sc-space-4, 16px); }
      .mix a { display: inline-flex; align-items: center; gap: 4px; min-height: 32px; color: var(--sc-fg-2); font-size: 0.8125rem; text-decoration: none; }
      .mix a b { color: var(--sc-fg-0); font-weight: 600; }
      .mix a:hover { color: var(--sc-accent); }
      .mix a:focus-visible { outline: 1px solid transparent; border-radius: 4px; box-shadow: var(--sc-focus-ring); }
      .fleet { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); grid-auto-rows: minmax(148px, auto); grid-auto-flow: dense; gap: ${GAP}px; margin: 0; padding: 0; list-style: none; }
      .fleet > li { display: grid; min-width: 0; }
      .fleet > .lead, .fleet.tall > li { grid-row-end: span 2; }
      .tail > * { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sc-space-2, 8px); padding: var(--sc-space-3, 12px); border: 1px dashed color-mix(in srgb, var(--sc-accent) 40%, transparent); border-radius: 8px; background: color-mix(in srgb, var(--sc-accent) 4%, transparent); color: var(--sc-fg-1); font: inherit; font-size: 0.875rem; text-align: center; text-decoration: none; cursor: pointer; transition: border-color 160ms ease, color 160ms ease; }
      .tail svg { width: 24px; height: 24px; color: var(--sc-accent); }
      .tail b { color: var(--sc-accent); font: 600 1.5rem / 1 var(--sc-font-display); }
      .tail > :hover { border-color: var(--sc-accent); color: var(--sc-fg-0); }
      .tail > :focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
      /* Two columns (phones): the lead is one row over the full width. */
      .fleet.two { grid-auto-rows: minmax(144px, auto); gap: var(--sc-space-2, 8px); }
      .fleet.two > .lead { grid-row-end: auto; min-height: 208px; }
      @media (pointer: coarse) { .mix a { min-height: 48px; } }
      @media (prefers-reduced-motion: reduce) { .tail > * { transition: none; } }
    `,
  ],
})
export class HqStockFleetComponent {
  private readonly inv = inject(HqInventoryService);

  readonly ships = input.required<readonly HangarShip[]>();
  /** Rows before the rest folds behind "all ships". */
  readonly rows = input(3);
  /** Search hits: every card the same size, nothing after them. */
  readonly plain = input(false);
  readonly add = output<void>();

  protected readonly icon = PATH_ICONS.hangar;
  protected readonly hangar = hqStockLink({ tab: 'hangar' });
  protected readonly cols = signal(4);
  protected readonly layout = computed(() => fleetLayout(this.ships().length, this.cols(), this.rows() + (this.cols() === 2 ? 1 : 0)));
  protected readonly shown = computed(() => (this.plain() ? this.ships() : this.ships().slice(0, this.layout().shown)));
  protected readonly mix = computed(() => {
    const n = new Map<string, number>();
    for (const s of this.ships()) {
      const r = this.inv.kinds().get(s.shipClassName.toLowerCase())?.role;
      if (r) n.set(r, (n.get(r) ?? 0) + 1);
    }
    return SHIP_ROLES.filter((r) => n.has(r)).map((role) => ({ role, n: n.get(role)! })).sort((a, b) => b.n - a.n);
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const fit = (): void => this.cols.set(Math.min(7, Math.max(2, Math.floor((host.clientWidth + GAP) / (CARD_W + GAP)))));
      fit();
      const ro = new ResizeObserver(fit);
      ro.observe(host);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }
}
