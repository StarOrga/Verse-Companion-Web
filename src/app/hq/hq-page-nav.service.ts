import { Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { isPlainLeftClick } from '../core/modified-click.util';
import { ShellChromeService } from '../shell/fusion-bar/shell-chrome.service';
import { HQ_EINSATZ_PARAM, HQ_PAGES, HqPageId, hqPageHref } from './hq-routes';
import { PATH_ICONS } from '../shared/item-path/path-icons';

/** Icon paths (24×24 box, stroke) of the five pages: rail and phone bottom bar. */
export const HQ_PAGE_ICONS: Readonly<Record<HqPageId, string>> = {
  start: 'M3 11.5L12 4l9 7.5M6 10v9h12v-9',
  planen: 'M4 6h16M4 12h10M4 18h6M17 14l3 3-3 3',
  jetzt: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 9a3 3 0 100 6 3 3 0 000-6z',
  inventar: PATH_ICONS.inventar.join(' '),
  statistik: 'M5 20V11M12 20V5M19 20v-7',
};

/** The digit that jumps to a page: its place after Start (Storage 1, Now 2, Plan 3, Stats 4). Start has none. */
export function hqPageHotkey(page: HqPageId): number | null {
  const i = HQ_PAGES.indexOf(page);
  return i > 0 ? i : null;
}

/**
 * The glue between the HQ navigation surfaces (the left-edge rail, the phone bottom bar, links on Start) and the
 * router: every one of them is a real `<a href="/hq/plan">`; a PLAIN left click becomes a router navigation (one
 * history entry, no page load), every modified click (new tab) keeps the browser's own behaviour.
 */
@Injectable({ providedIn: 'root' })
export class HqPageNavService {
  private readonly chrome = inject(ShellChromeService);
  private readonly router = inject(Router);

  readonly pages = HQ_PAGES;
  /** No hover and no hardware keyboard to speak of: hotkey hints stay away. */
  readonly noHover = typeof matchMedia === 'function' && matchMedia('(hover: none), (pointer: coarse)').matches;
  /** The saved Einsatz whose route Planen should open (from the URL or a plain click on "Route öffnen"). */
  readonly routeFocus = signal<{ id: string } | null>(routeFromUrl());
  /** The Lager tab the stock page shows (Alles, Inventar, Hangar, Sammlungen); null while it is not built. */
  readonly stockTab = signal<string | null>(null);
  /** The page in view, from the route (Start while no HQ page has reported one yet). */
  readonly active = computed<HqPageId>(() => this.chrome.hqPage() ?? 'start');

  constructor() {
    // A link inside the app, back or forward: the address names the Einsatz then too, not only on the first load.
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd), takeUntilDestroyed()).subscribe((e) => {
      const id = this.router.parseUrl(e.urlAfterRedirects).queryParamMap.get(HQ_EINSATZ_PARAM);
      if (id && id !== this.routeFocus()?.id) this.routeFocus.set({ id });
    });
  }

  href(page: HqPageId): string {
    return hqPageHref(page);
  }

  /** Go to a page from code: a router navigation; Planen opens on the Einsatz in focus. */
  open(page: HqPageId): void {
    const focus = this.routeFocus();
    const queryParams = page === 'planen' && focus ? { [HQ_EINSATZ_PARAM]: focus.id } : {};
    void this.router.navigate([hqPageHref(page)], { queryParams });
  }

  /** `(click)` of an anchor that opens exactly one route; a modified click follows its href. */
  openRoute(ev: MouseEvent, id: string): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.routeFocus.set({ id });
    this.open('planen');
  }

  /** `(click)` of every page anchor. */
  go(ev: MouseEvent, page: HqPageId): void {
    if (!isPlainLeftClick(ev)) return;
    ev.preventDefault();
    this.open(page);
  }
}

function routeFromUrl(): { id: string } | null {
  if (typeof window === 'undefined') return null;
  const id = new URLSearchParams(window.location.search).get(HQ_EINSATZ_PARAM);
  return id ? { id } : null;
}
