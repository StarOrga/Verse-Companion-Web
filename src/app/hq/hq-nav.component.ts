import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, NgZone, afterNextRender, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { HqLiveService } from './now/hq-live.service';
import { isGameLive } from './now/hq-live.util';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { hqPageHotkey } from './hq-page-nav.service';
import { wireHqPageHotkeys } from './hq-page-scroll';
import { TranslatePipe } from '@ngx-translate/core';
import { HQ_PAGE_ICONS, HqPageNavService } from './hq-page-nav.service';
import { HQ_PAGES, HqPageId, hqPage } from './hq-routes';
import { NachschubService } from './nachschub/nachschub.service';

/** A page of the HQ tab strip. Jetzt is not a tab: it is the side element beside the strip. */
export type HqNavId = HqPageId;

interface HqNavEntry {
  id: HqNavId;
  link: string;
  labelKey: string;
  icon: string;
  /** Digit that opens the page from anywhere in HQ (1 Lager, 2 Planen, 3 Statistik, 4 Jetzt); Start has none. */
  key: number | null;
}

/**
 * The one HQ tab strip (concept hq-redesign-prototype): every HQ page under the beta shell shows it
 * right under its page header, Start shows it under the hero. Jetzt is not a tab: it is an always-reachable
 * side element (a live pill at the end of the strip, outside the scrolling row so a phone never pushes it away),
 * lit while the game sends live data, quiet otherwise. Real anchors (middle click opens a tab),
 * `aria-current="page"` on the page in view, the number of running Nachschub slots on Planen.
 * On a phone it scrolls sideways inside its own row; it never floats.
 */
@Component({
  selector: 'sc-hq-nav',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScTooltipDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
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
    <a class="now" [routerLink]="nowLink" [class.live]="live()" [attr.aria-current]="active() === 'jetzt' ? 'page' : null"
       [attr.aria-keyshortcuts]="nowKey" [scTooltip]="'hq.hotkey' | translate: { key: nowKey }" [scTooltipDisabled]="nav.noHover">
      <i class="dot" aria-hidden="true"></i>
      <span>{{ 'hq.pages.jetzt' | translate }}</span>
      <span class="sc-sr-only">{{ (live() ? 'hq.nav.nowLive' : 'hq.nav.nowIdle') | translate }}</span>
    </a>
    </div>
  `,
  styles: [
    `
      :host { display: block; min-width: 0; }
      /* ds-new: HQ section tab strip (underline tabs with icon + count); the app has no catalogued tab strip yet (tabs rework pending). */
      .bar { display: flex; align-items: stretch; gap: var(--sc-space-3, 12px); border-bottom: 1px solid var(--sc-border); }
      .strip {
        flex: 1 1 auto;
        min-width: 0;
        display: flex;
        gap: var(--sc-space-1, 4px);
        overflow-x: auto;
        scrollbar-width: none;
      }
      .strip::-webkit-scrollbar { display: none; }
      /* ds-new: Jetzt as the side element of the HQ strip (live pill, not a tab); success colour while the game sends data, as the Start tile marks it. */
      .now {
        flex: none;
        align-self: center;
        display: inline-flex;
        align-items: center;
        gap: var(--sc-space-2, 8px);
        min-height: 32px;
        padding: 0 var(--sc-space-3, 12px);
        border: 1px solid var(--sc-border);
        border-radius: 999px;
        color: var(--sc-fg-2);
        text-decoration: none;
        white-space: nowrap;
        transition: color 0.15s, border-color 0.15s, background-color 0.15s;
      }
      .now:hover { color: var(--sc-fg); }
      .now[aria-current='page'] { color: var(--sc-fg); border-color: var(--sc-accent); }
      .now.live { color: var(--sc-success); border-color: color-mix(in srgb, var(--sc-success) 55%, transparent); background: color-mix(in srgb, var(--sc-success) 10%, transparent); }
      .now:focus-visible { outline: 1px solid transparent; outline-offset: 0; box-shadow: var(--sc-focus-ring); }
      .dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; opacity: 0.45; }
      .now.live .dot { opacity: 1; animation: nowPulse 2s ease-in-out infinite; }
      @keyframes nowPulse { 0%, 100% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--sc-success) 55%, transparent); } 50% { box-shadow: 0 0 0 5px transparent; } }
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
      @media (pointer: coarse) { .tab { min-height: 48px; } .now { min-height: 40px; } }
      /* Phones: the strip scrolls sideways; its right edge fades so the cut-off tab reads as "more". ds-ok: edge fade mask. */
      @media (max-width: 720px) {
        .strip { mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 32px), transparent); padding-inline-end: var(--sc-space-6, 32px); }
        .bar { gap: var(--sc-space-2, 8px); }
      }
      @media (prefers-reduced-motion: reduce) { .tab, .now { transition: none; } .now.live .dot { animation: none; } }
    `,
  ],
})
export class HqNavComponent {
  /** The page this strip stands on. */
  readonly active = input<HqNavId>('start');

  private readonly nachschub = inject(NachschubService);

  protected readonly nav = inject(HqPageNavService);
  private readonly liveSvc = inject(HqLiveService);
  protected readonly nowLink = hqPage('jetzt').commands[0];
  protected readonly nowKey = hqPageHotkey('jetzt');
  private readonly clock = signal(Date.now());
  /** The game sends live data right now (an Einsatz is under way): the pill is lit. */
  protected readonly live = computed(() => isGameLive(this.liveSvc.state(), this.liveSvc.events(), this.clock()));

  constructor() {
    // Hotkeys 1-4 (the digits the Start tiles announce) open a page as a router navigation: one history entry.
    const router = inject(Router);
    const tick = setInterval(() => this.clock.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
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
    ...HQ_PAGES.filter((p) => p !== 'jetzt').map((p) => ({ id: p as HqNavId, link: hqPage(p).commands[0], labelKey: 'hq.pages.' + p, icon: HQ_PAGE_ICONS[p], key: hqPageHotkey(p) })),
  ];
}
