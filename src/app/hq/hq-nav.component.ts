import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { HQ_PAGE_ICONS } from './hq-page-nav.service';
import { HQ_PAGES, HqPageId, hqPage, hqSpots } from './hq-routes';
import { NachschubService } from './nachschub/nachschub.service';

/** A page of the HQ tab strip: the five pages plus Spots (a sub route without a landing page of its own). */
export type HqNavId = HqPageId | 'spots';

interface HqNavEntry {
  id: HqNavId;
  link: string;
  labelKey: string;
  icon: string;
}

/** Spots: a pin. */
const SPOTS_ICON = 'M12 21s-6-5.6-6-10.5a6 6 0 0112 0C18 15.4 12 21 12 21zM12 8.5a2 2 0 100 4 2 2 0 000-4z';

/**
 * The one HQ tab strip (concept hq-redesign-prototype): every HQ page under the beta shell shows it
 * right under its page header, Start shows it under the hero. Real anchors (middle click opens a tab),
 * `aria-current="page"` on the page in view, the number of running Nachschub slots on Planen.
 * On a phone it scrolls sideways inside its own row; it never floats.
 */
@Component({
  selector: 'sc-hq-nav',
  standalone: true,
  imports: [RouterLink, TranslatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="strip" [attr.aria-label]="'hq.tabsAria' | translate">
      @for (e of entries; track e.id) {
        <a class="tab" [routerLink]="e.link" [attr.aria-current]="active() === e.id ? 'page' : null">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path [attr.d]="e.icon" /></svg>
          <span>{{ e.labelKey | translate }}</span>
          @if (e.id === 'planen' && running() > 0) {
            <b class="n mono" aria-hidden="true">{{ running() }}</b>
            <span class="sc-sr-only">{{ 'hq.supplies.buttonAria' | translate: { count: running() } }}</span>
          }
        </a>
      }
    </nav>
  `,
  styles: [
    `
      :host { display: block; min-width: 0; }
      /* ds-new: HQ section tab strip (underline tabs with icon + count); the app has no catalogued tab strip yet (tabs rework pending). */
      .strip {
        display: flex;
        gap: var(--sc-space-1, 4px);
        overflow-x: auto;
        scrollbar-width: none;
        border-bottom: 1px solid var(--sc-border);
      }
      .strip::-webkit-scrollbar { display: none; }
      .tab {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: var(--sc-space-2, 8px);
        flex: none;
        min-height: 44px;
        padding: 0 var(--sc-space-3, 12px);
        color: var(--sc-fg-2);
        text-decoration: none;
        white-space: nowrap;
        border-bottom: 2px solid transparent;
        margin-bottom: -1px;
        transition: color 0.15s, border-color 0.15s;
      }
      .tab svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
      .tab:hover { color: var(--sc-fg); }
      .tab[aria-current='page'] { color: var(--sc-fg); border-bottom-color: var(--sc-accent); }
      .tab[aria-current='page'] svg { color: var(--sc-accent); }
      .tab:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring-inset); border-radius: 4px; }
      .n {
        min-width: 1.5em;
        padding: 0 6px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--sc-accent) 18%, transparent);
        color: var(--sc-accent);
        font-size: 0.8125rem;
        text-align: center;
      }
      @media (pointer: coarse) { .tab { min-height: 48px; } }
      @media (prefers-reduced-motion: reduce) { .tab { transition: none; } }
    `,
  ],
})
export class HqNavComponent {
  /** The page this strip stands on. */
  readonly active = input<HqNavId>('start');

  private readonly nachschub = inject(NachschubService);
  /** Running Nachschub slots: the count beside Planen. */
  protected readonly running = computed(() => this.nachschub.active().length);

  protected readonly entries: readonly HqNavEntry[] = [
    ...HQ_PAGES.map((p) => ({ id: p as HqNavId, link: hqPage(p).commands[0], labelKey: 'hq.pages.' + p, icon: HQ_PAGE_ICONS[p] })),
    { id: 'spots', link: hqSpots, labelKey: 'hq.tabs.spots', icon: SPOTS_ICON },
  ];
}
