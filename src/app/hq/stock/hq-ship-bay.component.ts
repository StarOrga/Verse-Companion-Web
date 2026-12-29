import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { BetaService } from '../../core/beta.service';
import { ScDatePipe } from '../../core/locale/sc-date.pipe';
import { HangarService } from '../../hangar/hangar.service';
import type { HangarShip } from '../../hangar/hangar.types';
import { HqInventoryService } from '../data/hq-inventory.service';
import { HqOwnershipService } from '../hq-ownership.service';
import { ownShipLink } from '../hq-routes';
import { HqLiveService } from '../now/hq-live.service';
import { lastDestroyedAt } from '../now/hq-live.util';
import { HQ_PLATE_STYLES } from '../ui/hq-material';
import { HqShipArtComponent } from '../ui/hq-ship-art.component';
import { shipTypeOf } from './hq-ship-text';
import { placeInfo } from './hq-stock-places';

/**
 * One own ship as a picture: its store image fills the bay, name and facts stand on the dark at its foot. The whole
 * card is the link (stretched over it); what the host projects (the Hangar's wish row) stays above that link.
 *
 * ds-new: HQ picture card (HQ plate + ship art to the edges + text on a foot of dark), StarUI candidate with the plate.
 */
@Component({
  selector: 'sc-hq-ship-bay',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScDatePipe, HqShipArtComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.lead]': 'lead()' },
  template: `
    <div class="bay plate" [class.lit]="lit()">
      <sc-hq-ship-art class="art" [shipClass]="ship().shipClassName" [photo]="true" [large]="lead() || wide()" />
      <span class="marks">
        @if (flagship()) {
          <span class="mark flag"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" /></svg>{{ 'hangar.flagship.mark' | translate }}</span>
        }
        @if ((ship().qty ?? 1) > 1) { <span class="mark qty mono">×{{ ship().qty }}</span> }
      </span>
      <div class="foot">
        @if (over(); as o) { <span class="over">{{ o }}</span> }
        <a class="nm" [routerLink]="link().commands" [queryParams]="link().queryParams">{{ name() }}</a>
        <small class="where">
          @if (role(); as r) { <span>{{ 'hq.bestand.deck.role.' + r | translate }}</span> }
          @if (ship().origin; as o) { <span>{{ 'hq.bestand.deck.origin.' + o | translate }}</span> }
          @if (place(); as p) { <span>{{ p }}</span> }
          @if (variants(); as n) { <span>{{ 'hq.bestand.deck.variants' | translate: { n } }}</span> }
          @if (destroyed(); as at) { <span class="gone">{{ 'hq.stock.destroyed' | translate: { at: (at | scDate: 'datetime') } }}</span> }
        </small>
        <ng-content />
      </div>
    </div>
  `,
  styles: [
    HQ_PLATE_STYLES,
    `
      :host { display: block; min-width: 0; min-height: 0; container-type: inline-size; }
      .bay { display: flex; flex-direction: column; justify-content: flex-end; width: 100%; height: 100%; min-height: inherit; overflow: hidden; isolation: isolate; transition: border-color 200ms ease, box-shadow 200ms ease; }
      /* The picture fills the bay; the edges of the store image fade into the plate instead of ending in a frame. */
      .art { position: absolute; inset: 0; z-index: -1; --sc-img-w: 100%; --sc-img-h: 100%; --sc-img-fit: cover; --sc-img-max-h: 100cqh; container-type: size; transform: scale(1.01); transition: transform 900ms cubic-bezier(0.2, 0.7, 0.2, 1); }
      /* A drawing is never cropped: it stands whole above the words. */
      .art.drawn { inset: var(--sc-space-3, 12px) var(--sc-space-4, 16px) 60px; }
      :host(.lead) .art.drawn { inset: var(--sc-space-4, 16px) var(--sc-space-5, 24px) 84px; }
      /* The foot: a slope of dark, so name and facts keep their contrast on a bright picture. */
      .foot { position: relative; display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: var(--sc-space-6, 32px) var(--sc-space-3, 12px) var(--sc-space-2, 8px);
        background: linear-gradient(180deg, transparent, color-mix(in srgb, var(--_deep) 78%, transparent) 42%, color-mix(in srgb, var(--_deep) 94%, transparent)); }
      .over { color: var(--sc-accent); font: 600 0.8125rem / 1.2 var(--sc-font-display); letter-spacing: 0.14em; text-transform: uppercase; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      /* min-height: the whole card is this link, the touch minimum of a bare link would only push the facts away. */
      .nm { min-height: 0; color: var(--sc-fg-0); font: 600 1rem / 1.25 var(--sc-font-display); letter-spacing: 0.01em; text-decoration: none; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
      .nm::after { content: ''; position: absolute; inset: -100cqh 0 0; }
      .where { display: flex; flex-wrap: wrap; gap: 0 var(--sc-space-3, 12px); color: var(--sc-fg-1); font-size: 0.8125rem; line-height: 1.4; }
      .where:empty { display: none; }
      .gone { color: var(--sc-warning); }
      .marks { position: absolute; inset: var(--sc-space-2, 8px) var(--sc-space-2, 8px) auto; display: flex; justify-content: space-between; gap: var(--sc-space-2, 8px); pointer-events: none; }
      .mark { display: inline-flex; align-items: center; gap: 4px; min-height: 24px; padding: 0 var(--sc-space-2, 8px); border-radius: 999px; background: color-mix(in srgb, var(--_deep) 82%, transparent); color: var(--sc-fg-0); font-size: 0.8125rem; }
      .mark svg { width: 14px; height: 14px; fill: currentColor; color: var(--sc-accent); }
      .qty { margin-left: auto; color: var(--sc-accent); font-weight: 600; }
      :host(.lead) .foot { padding: 64px var(--sc-space-4, 16px) var(--sc-space-4, 16px); }
      :host(.lead) .nm { font-size: clamp(1.25rem, 5cqi, 1.75rem); }
      :host(.lead) .where { font-size: 0.875rem; }
      .bay:hover { border-color: color-mix(in srgb, var(--sc-accent) 55%, transparent); box-shadow: inset 0 1px 0 color-mix(in srgb, var(--sc-fg-0) 5%, transparent), 0 16px 32px -20px color-mix(in srgb, var(--sc-accent) 45%, black); }
      .bay:hover .art { transform: scale(1.05); }
      .nm:focus-visible { outline: none; }
      .bay:has(.nm:focus-visible) { box-shadow: var(--sc-focus-ring); }
      .bay.lit { border-color: var(--sc-accent); animation: lit 4s ease-in forwards; }
      @keyframes lit { 0%, 70% { box-shadow: 0 0 0 1px var(--sc-accent), 0 0 20px color-mix(in srgb, var(--sc-accent) 40%, transparent); } }
      @media (prefers-reduced-motion: reduce) { .art, .bay { transition: none; } .bay:hover .art { transform: scale(1.01); } .bay.lit { animation: none; } }
    `,
  ],
})
export class HqShipBayComponent {
  private readonly ownership = inject(HqOwnershipService);
  private readonly inv = inject(HqInventoryService);
  private readonly live = inject(HqLiveService);
  private readonly hangar = inject(HangarService);
  private readonly shellBeta = inject(BetaService).isEnabled('shell');

  readonly ship = input.required<HangarShip>();
  /** The large card: more picture, the wide store render, a bigger name. */
  readonly lead = input(false);
  /** A card two columns wide takes the wide render too. */
  readonly wide = input(false);
  /** Lit because a link named it (`?focus=`). */
  readonly lit = input(false);

  private readonly configs = computed(() => this.ownership.configsForShip(this.ship().id));
  private readonly type = computed(() => shipTypeOf(this.ship().shipClassName));
  protected readonly name = computed(() => this.ship().customName || this.type().type);
  /** Above the name: the maker's code, and the type once the ship has a name of its own. */
  protected readonly over = computed(() => {
    const t = this.type();
    return [t.maker, this.ship().customName ? t.type : null].filter(Boolean).join(' ');
  });
  protected readonly flagship = computed(() => this.hangar.isFlagship(this.ship().shipClassName));
  protected readonly variants = computed(() => this.configs().length);
  protected readonly link = computed(() => ownShipLink(this.ship(), this.configs(), this.shellBeta()));
  protected readonly role = computed(() => this.inv.kinds().get(this.ship().shipClassName.toLowerCase())?.role ?? null);
  protected readonly place = computed(() => {
    const s = this.ship();
    const at = this.inv.shipStorage().find((x) => x.ship_ref === s.id || x.ship_ref === s.shipClassName)?.location;
    return at ? placeInfo(at).name : null;
  });
  protected readonly destroyed = computed(() => lastDestroyedAt(this.live.events(), this.ship().shipClassName, Date.now()));
}
