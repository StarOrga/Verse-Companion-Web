import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { hqPageHotkey } from './hq-page-nav.service';
import { wireHqPageHotkeys } from './hq-page-scroll';
import { TranslatePipe } from '@ngx-translate/core';
import { HQ_PAGE_ICONS, HqPageNavService } from './hq-page-nav.service';
import { HQ_PAGES, HqPageId, hqPage, hqSpots } from './hq-routes';
import { NachschubService } from './nachschub/nachschub.service';

/** A page of the HQ tab strip: the five pages plus Spots (a sub route without a landing page of its own). */
export type HqNavId = HqPageId | 'spots';

interface HqNavEntry {
  id: HqNavId;
  link: string;
  labelKey: string;
  icon: string;
  /** Digit that opens the page from anywhere in HQ (1 Lager ... 4 Statistik); Start and Spots have none. */
  key: number | null;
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
  imports: [RouterLink, TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="strip" [attr.aria-label]="'hq.tabsAria' | translate">
      @for (e of entries; track e.id) {
        <a class="tab" [routerLink]="e.link" [attr.aria-current]="active() === e.id ? 'page' : null"
           [attr.aria-keyshortcuts]="e.key" [scTooltip]="e.key ? ('hq.hotkey' | translate: { key: e.key }) : ''"
           [scTooltipDisabled]="!e.key || nav.noHover">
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
      /* Phones: the strip scrolls sideways; its right edge fades so the cut-off tab reads as "more". ds-ok: edge fade mask. */
      @media (max-width: 720px) {
        .strip { mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 32px), transparent); padding-inline-end: var(--sc-space-6, 32px); }
      }
      @media (prefers-reduced-motion: reduce) { .tab { transition: none; } }
    `,
  ],
})
export class HqNavComponent {
  /** The page this strip stands on. */
  readonly active = input<HqNavId>('start');

  private readonly nachschub = inject(NachschubService);

  protected readonly nav = inject(HqPageNavService);

  constructor() {
    // Hotkeys 1-4 (the digits the Start tiles announce) open a page as a router navigation: one history entry.
    const router = inject(Router);
    const off = wireHqPageHotkeys((p) => void router.navigateByUrl(hqPage(p).commands[0]), inject(NgZone));
    inject(DestroyRef).onDestroy(off);
    // A phone shows only part of the strip: the page in view scrolls into it (never the page itself).
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => {
      const strip = host.nativeElement.querySelector<HTMLElement>('.strip');
      const cur = strip?.querySelector<HTMLElement>('[aria-current="page"]');
      if (!strip || !cur || strip.scrollWidth <= strip.clientWidth) return;
      strip.scrollLeft = Math.max(0, cur.offsetLeft - (strip.clientWidth - cur.offsetWidth) / 2);
    });
  }
  /** Running Nachschub slots: the count beside Planen. */
  protected readonly running = computed(() => this.nachschub.active().length);

  protected readonly entries: readonly HqNavEntry[] = [
    ...HQ_PAGES.map((p) => ({ id: p as HqNavId, link: hqPage(p).commands[0], labelKey: 'hq.pages.' + p, icon: HQ_PAGE_ICONS[p], key: hqPageHotkey(p) })),
    { id: 'spots', link: hqSpots, labelKey: 'hq.tabs.spots', icon: SPOTS_ICON, key: null },
  ];
}
