import { ChangeDetectionStrategy, Component, computed, inject, input, viewChild } from '@angular/core';
import { humanizeClassName } from '../../codex/codex-format';
import { CodexCategoryIconComponent } from '../../codex/codex-category-icon.component';
import { ShipTileArtComponent } from '../../codex/ship-blueprint/ship-tile-art.component';
import { UpcomingShipsService, heroArtOrder, normalizeShipName } from '../../codex/upcoming-ships.service';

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
  /** The store photo wherever there is one, not only for a ship the feed lists under its bare name. */
  readonly photo = input(false);
  /** A large box: the wide store render first instead of the thumbnail. */
  readonly large = input(false);
  private readonly feed = inject(UpcomingShipsService);
  private readonly art = viewChild(ShipTileArtComponent);
  /** The blueprint drawing stands in (no photo yet, or none at all): a host that bleeds photos gives it room instead. */
  protected readonly drawn = computed(() => !!this.art()?.drawing() && !this.art()?.loaded());
  protected readonly candidates = computed(() => {
    const full = humanizeClassName(this.shipClass());
    // The store names a ship without its maker's code ("RSI Polaris" is "Polaris").
    const bare = full.replace(/^\S+\s+/, '');
    const direct = this.feed.artFor(full);
    const hit = direct.length ? direct : this.feed.artFor(bare);
    const art = hit.length || !this.photo() ? hit : this.byEnding(bare);
    return this.large() ? heroArtOrder(art) : art;
  });

  /**
   * The feed's keys carry the maker's full name ("aegisavengertitan"), the class name only its code: the key that ends
   * in the ship's name is the ship, the shortest one the plain model. An edition the store does not sell ("Avenger
   * Stalker Display") drops its last word until one fits, and shows the ship it is built on.
   */
  private byEnding(bare: string): string[] {
    const map = this.feed.feed()?.gameShipArt ?? {};
    const keys = Object.keys(map);
    for (let words = bare.split(' '); words.length; words = words.slice(0, -1)) {
      const end = normalizeShipName(words.join(' '));
      if (end.length < 3) break;
      const key = keys.filter((k) => k.endsWith(end)).sort((a, b) => a.length - b.length)[0];
      if (key && map[key].thumbnails?.length) return map[key].thumbnails;
    }
    return [];
  }

  constructor() {
    void this.feed.ensureLoaded();
  }
}
