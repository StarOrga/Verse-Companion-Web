import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { humanizeClassName } from '../../codex/codex-format';
import { CodexCategoryIconComponent } from '../../codex/codex-category-icon.component';
import { ShipTileArtComponent } from '../../codex/ship-blueprint/ship-tile-art.component';
import { UpcomingShipsService, heroArtOrder } from '../../codex/upcoming-ships.service';

/**
 * The picture of an own ship in the HQ: the hangar's tile art (blueprint drawing, then the store image) found from the
 * class name alone, so the HQ needs no codex card per ship. Decorative: the ship's name always stands beside it.
 * The box comes from the host (`width` / `height` set by the page, `--sc-img-max-h` = that height).
 */
@Component({
  selector: 'sc-hq-ship-art',
  standalone: true,
  imports: [ShipTileArtComponent, CodexCategoryIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[class.drawn]': 'drawn()' },
  template: `<sc-ship-tile-art [shipId]="shipClass()" [candidates]="candidates()"><sc-codex-icon class="glyph" kind="ship" /></sc-ship-tile-art>`,
  styles: [
    `
      :host { display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center; overflow: hidden; --sc-img-max-h: 100%; }
      .glyph { width: 60%; height: 60%; --sc-icon-max: 40px; opacity: 0.45; }
    `,
  ],
})
export class HqShipArtComponent {
  readonly shipClass = input.required<string>();
  /** A large box: the wide store render first instead of the thumbnail. */
  readonly large = input(false);
  private readonly feed = inject(UpcomingShipsService);
  private readonly art = viewChild(ShipTileArtComponent);
  /** The blueprint drawing stands in (no photo yet, or none at all): a host that bleeds photos gives it room instead. */
  protected readonly drawn = computed(() => !!this.art()?.drawing() && !this.art()?.loaded());
  protected readonly candidates = computed(() => {
    const full = humanizeClassName(this.shipClass());
    // The store names a ship without its maker's code ("RSI Polaris" is "Polaris"), and an edition the store does not
    // sell ("Gladius Dunlevy", "Avenger Stalker Display") shows the ship it is built on.
    const words = full.split(' ');
    const names = [full, ...words.slice(1).map((_, i) => words.slice(1, words.length - i).join(' '))];
    const hit = names.map((n) => this.feed.artFor(n)).find((a) => a.length) ?? [];
    return this.large() ? heroArtOrder(hit) : hit;
  });

  constructor() {
    void this.feed.ensureLoaded();
  }
}
