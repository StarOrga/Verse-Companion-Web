import { Injectable, TemplateRef, computed, signal } from '@angular/core';
import type { HqPageId } from '../../hq/hq-routes';
import type { PageCrumb } from '../../shared/page-header/nav-origin.service';
import { onScrollTick } from '../../core/scroll-tick';

/**
 * Where the stage's own search line stands relative to the bar (cinematic hubs):
 * - `none`    not a main page — the bar is the docked subheader;
 * - `stage`   main page at its top — the bar's search field stands in the scene;
 * - `docked`  scrolled past the threshold — the same field widened into the subheader.
 * Set by the bar itself (its scroll state machine); the main header reads it to compress.
 */
export type StageSearchState = 'none' | 'stage' | 'docked';

/** How long an eased (route-driven) condense glides. */
export const DOCK_EASE_MS = 1100;

/**
 * The hub's title sequence as the shell sees it: `k` scales every second of
 * the sequence (1 on the first Verse visit of a session, ~0.18 afterwards),
 * `full` is that first visit. The staged search field is revealed at 3.4 s * k
 * and, on the full intro only, the main header appears at 4.85 s * k.
 */
export interface HeroIntro {
  k: number;
  full: boolean;
  /**
   * The entrance is announced but has not started: header and search field
   * stand at their first frame (hidden) until the hub starts it. Set by the
   * shell at boot, before the hub's lazy chunk has arrived.
   */
  hold?: boolean;
  /** Start of the search field's ignite in ms; default 2.3 s * k. */
  searchAtMs?: number;
  /** Start of the main header's entrance in ms; default 1.9 s * k. */
  headerAtMs?: number;
  /**
   * Menu switch: start of the scene's HQ outpost fade in ms, with the hub's beacons and
   * Patches (#371). Unset = the outpost does not wait (the full entrance times it in CSS).
   */
  outpostAtMs?: number;
}

/**
 * The two start beats of an entrance, set apart instead of one shared factor: the full
 * entrance (rounds/05 d5-pb-main) puts the search at 3.5 s and the header after it at 4.3 s.
 */
export type HeroIntroBeats = Pick<HeroIntro, 'searchAtMs' | 'headerAtMs' | 'outpostAtMs'>;

/** CSS value of a beat, or null when the stylesheet's `k`-scaled default applies. */
export function introBeatCss(ms: number | undefined): string | null {
  return typeof ms === 'number' ? `${Math.round(ms)}ms` : null;
}

/**
 * Seconds at k = 1 after the entrance starts: the main header appears, then
 * the staged search field ignites (owner brief 2026-11-04 — stars and the
 * app's name first, then the chrome builds up; the comet comes last).
 */
export const HERO_INTRO_HEADER_S = 1.9;
export const HERO_INTRO_FIELD_S = 2.3;
/** A hold the hub never took over (its chunk failed to load) is dropped after this long. */
export const HERO_INTRO_HOLD_MAX_MS = 8000;

/** What a page publishes about its own header for the bar (crumbs + title). */
export interface ChromeCrumbs {
  crumbs: readonly PageCrumb[];
  title: string | null;
}

/** One active filter of a tool page, shown as a removable token inside the bar's search field. */
export interface BarFilterToken {
  id: string;
  /** i18n key of the facet ("Hersteller"). */
  labelKey: string;
  /** The picked value as shown ("Aegis"); null for a plain switch (variants on). */
  value: string | null;
  remove: () => void;
}

/** One facet of the bar's filter panel: a column of checkboxes, at most one picked. */
export interface BarFacet {
  id: string;
  /** i18n key of the column head ("Hersteller"). */
  labelKey: string;
  options: readonly { value: string; label?: string; labelKey?: string }[];
  selected: string | null;
  set: (value: string | null) => void;
}

/** What a tool page tells the bar about its filters (Codex index). */
export interface BarFilters {
  /** Hits after filtering; null while unknown. */
  count: number | null;
  /** Unfiltered size of the current kind, for the kind switch ("Schiffe 368"); null when unknown. */
  kindTotal: number | null;
  tokens: readonly BarFilterToken[];
  /** The panel's checkbox columns; absent → the page's own toolbar fills the panel. */
  facets?: readonly BarFacet[];
  /** Fields the checkbox columns cannot carry (the FPS value ranges), rendered under them; null = none. */
  extra?: TemplateRef<unknown> | null;
  reset: () => void;
}

/**
 * Cross-component state of the Fusion bar (beta `shell`). The bar reads it;
 * pages (and the shared page header) feed it. Nothing here changes behaviour
 * while the β is off — every producer only publishes, and only the bar consumes.
 *
 * Producers:
 * - `sc-page-header` publishes its crumbs + title (`publishCrumbs`);
 * - a hub stage marks its search line with `[scStageSearch]` (StageSearchDirective),
 *   or drives `setStageSearch()` itself;
 * - a tool page hands its filter toolbar over with `*scBarToolbar`
 *   (BarToolbarDirective) — the bar renders it as the drawer under the search;
 * - a long page names the section in view with `setSection()`.
 */
@Injectable({ providedIn: 'root' })
export class ShellChromeService {
  /**
   * `performance.now()` of the latest navigation start (the menu click), or null. A routed page
   * that mounts after its chunk and the switch-out times its build from here, so a menu switch's
   * beats (title 0.75 s, search 1.05 s ...) count from the click, not from the late mount (QA E4).
   */
  navStartedAt: number | null = null;
  /** `performance.now()` when the running title sequence started: its beats count from here. */
  introStartedAt: number | null = null;

  /**
   * The running title sequence's real clock (`document.timeline` ms), once the hub knows it: its
   * build animations start in the frame after its first render, which can lie well after the
   * `startHeroIntro` call. The bar re-aligns its field to it.
   */
  readonly introClock = signal<number | null>(null);

  /** The hub reports when its sequence really started (the shell's beats follow it). */
  setIntroClock(at: number): void {
    this.introStartedAt = at;
    this.introClock.set(at);
  }

  /** A navigation started (the shell's bar reports every NavigationStart). */
  markNavStart(): void {
    this.navStartedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  /** Milliseconds since the latest navigation started, capped at `max` (0 without one). */
  sinceNavStart(max: number): number {
    if (this.navStartedAt === null || typeof performance === 'undefined') return 0;
    return Math.max(0, Math.min(max, performance.now() - this.navStartedAt));
  }

  private readonly crumbOwners = signal<readonly { owner: object; value: ChromeCrumbs }[]>([]);
  private readonly toolbars = signal<readonly TemplateRef<unknown>[]>([]);
  private readonly stage = signal<StageSearchState>('none');
  private readonly sectionLabel = signal<string | null>(null);
  private readonly hiddenState = signal(false);
  private readonly pinCount = signal(0);
  private readonly snapState = signal(false);
  private readonly fullState = signal(false);
  private readonly dockTargets = new Set<HTMLElement>();
  private dockP: number | null = null;
  private easeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly introState = signal<HeroIntro | null>(null);
  private readonly anchors = signal<readonly HTMLElement[]>([]);
  private readonly filterOwners = signal<readonly { owner: object; read: () => BarFilters }[]>([]);
  private readonly hqPageState = signal<HqPageId | null>(null);
  private readonly codexKindState = signal<string | null>(null);
  private readonly pageSearchOwners = signal<readonly { owner: object; apply: (term: string) => void }[]>([]);

  /** The newest page that filters itself by the bar's typed term, or null (the bar then only searches the Codex). */
  readonly pageSearch = computed<((term: string) => void) | null>(() => this.pageSearchOwners().at(-1)?.apply ?? null);

  /**
   * The HQ page in view under the beta shell (start · inventar · jetzt · planen · statistik), or null off
   * those pages. Each page is a route: `HqLandingComponent` publishes `start` on `/hq`,
   * `HqPageFrameComponent` the page of `/hq/storage`, `/hq/now`, `/hq/plan`, `/hq/stats`. This signal drives
   * what depends on the PAGE: the search context (exclusion per page), the chip label, and the HQ frame's
   * rail and phone bar.
   */
  readonly hqPage = this.hqPageState.asReadonly();

  /**
   * "Leg etwas in den Nachschub": the search is open for that one purpose, so it says so and marks
   * the rows' Nachschub icon. Ends when the search closes.
   */
  readonly supplySearch = signal(false);
  /** Counts the requests: the search focuses itself on every new one. */
  readonly supplySearchRequest = signal(0);

  startSupplySearch(): void {
    this.supplySearch.set(true);
    this.supplySearchRequest.update((n) => n + 1);
  }

  /** The hub's running title sequence, or null (set by the hub, read by the bar and the main header). */
  readonly heroIntro = this.introState.asReadonly();

  /**
   * A reload of the hub (#371): it shows the stars first and fades in as one ('wait', then 'in').
   * The scene's HQ outpost waits for it instead of standing there with the world. Announced by
   * the shell at boot (the hub's chunk is still loading), mirrored by the hub once it runs.
   */
  readonly hubCalm = signal<'wait' | 'in' | null>(null);

  /** A hub reload is ahead: the outpost waits; dropped by itself if no hub takes it over. */
  holdHubCalm(): void {
    this.hubCalm.set('wait');
    setTimeout(() => {
      if (this.hubCalm() === 'wait') this.hubCalm.set(null);
    }, HERO_INTRO_HOLD_MAX_MS);
  }

  /** The newest page header's crumbs + title, or null. */
  readonly crumbs = computed<ChromeCrumbs | null>(() => {
    const list = this.crumbOwners();
    return list[list.length - 1]?.value ?? null;
  });
  /** The tool toolbar the bar shows as its filter drawer (newest registration wins). */
  readonly toolbar = computed<TemplateRef<unknown> | null>(() => {
    const list = this.toolbars();
    return list[list.length - 1] ?? null;
  });
  /** Cinematic morph state of the stage search line. */
  readonly stageSearch = this.stage.asReadonly();
  /** Label of the section in view (shown left next to the crumbs), or null. */
  readonly section = this.sectionLabel.asReadonly();
  /** The element the staged search stands on (newest `[scStageSearch]` slot), or null. */
  readonly stageAnchor = computed<HTMLElement | null>(() => {
    const list = this.anchors();
    return list[list.length - 1] ?? null;
  });
  /** The tool page's filter state for the bar (kind switch, tokens, count, panel footer), or null. */
  readonly filters = computed<BarFilters | null>(() => {
    const list = this.filterOwners();
    return list[list.length - 1]?.read() ?? null;
  });
  /**
   * True for the frames in which the bar and the main header jump to a new
   * state without their transitions (a route change or a programmatic scroll
   * reset — never the user's own scroll).
   */
  readonly snap = this.snapState.asReadonly();
  /**
   * The condense is complete (progress 1 on a main page, or any page that is
   * not one): the header is inert and gone, the bar carries logo and account.
   * Turning true after an eased route change waits for the glide to land.
   */
  readonly dockFull = this.fullState.asReadonly();
  /** True while the bar is slid away (content pages, scrolling down). */
  readonly barHidden = this.hiddenState.asReadonly();
  /**
   * A page asked the bar to stay put on scroll (the codex ship page's classic
   * view, which hangs its sticky KPI strip under the bar). Ref-counted, so two
   * owners never release each other's request.
   */
  readonly barPinned = computed(() => this.pinCount() > 0);

  /** Keeps the bar from sliding away until the returned release is called. */
  pinBar(): () => void {
    this.pinCount.update((n) => n + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.pinCount.update((n) => Math.max(0, n - 1));
    };
  }

  /**
   * The kind of the Codex list in view ('weapon', 'upcoming' …), or null. Not in the router's URL: the list
   * is the lower part of /codex, and scrolling there or switching its kind is no navigation.
   */
  readonly codexKind = this.codexKindState.asReadonly();

  /** The Codex list reports its kind while the reader is in it (null when he leaves). */
  setCodexKind(kind: string | null): void {
    this.codexKindState.set(kind);
  }

  /** The HQ landing reports the page in view (null when it leaves). */
  setHqPage(page: HqPageId | null): void {
    this.hqPageState.set(page);
  }

  /** The hub's title sequence starts (never call it under reduced motion). */
  startHeroIntro(k: number, full: boolean, beats?: HeroIntroBeats): void {
    this.introStartedAt = typeof performance !== 'undefined' ? performance.now() : null;
    this.introClock.set(null);
    this.introState.set(beats ? { k, full, ...beats } : { k, full });
  }

  /**
   * A full entrance is ahead (the shell knows at boot, the hub's chunk is still
   * loading): header and search field stay at their hidden first frame until
   * `startHeroIntro` plays them. Dropped by itself if no hub takes it over.
   */
  holdHeroIntro(): void {
    this.introState.set({ k: 1, full: true, hold: true });
    setTimeout(() => {
      if (this.introState()?.hold) this.introState.set(null);
    }, HERO_INTRO_HOLD_MAX_MS);
  }

  /** The hub's title sequence is over or the hub left. */
  endHeroIntro(): void {
    this.introState.set(null);
  }

  /** Publish a page header's crumbs + title; returns the unpublish function. */
  publishCrumbs(owner: object, value: ChromeCrumbs): () => void {
    this.crumbOwners.update((list) => [...list.filter((e) => e.owner !== owner), { owner, value }]);
    return () => this.crumbOwners.update((list) => list.filter((e) => e.owner !== owner));
  }

  /** Hand a toolbar template to the bar; returns the unregister function. */
  registerToolbar(tpl: TemplateRef<unknown>): () => void {
    this.toolbars.update((list) => [...list.filter((t) => t !== tpl), tpl]);
    return () => this.toolbars.update((list) => list.filter((t) => t !== tpl));
  }

  /** Mark the stage slot of a main page; returns the unregister function. */
  registerStageAnchor(el: HTMLElement): () => void {
    this.anchors.update((list) => [...list.filter((e) => e !== el), el]);
    return () => this.anchors.update((list) => list.filter((e) => e !== el));
  }

  /** A tool page hands its filter state to the bar (`read` is reactive — call signals inside); returns the unregister function. */
  registerFilters(owner: object, read: () => BarFilters): () => void {
    this.filterOwners.update((list) => [...list.filter((e) => e.owner !== owner), { owner, read }]);
    return () => this.filterOwners.update((list) => list.filter((e) => e.owner !== owner));
  }

  /** A page with its own list (News feed, patch board) follows the bar's typed term; returns the unregister function. */
  registerPageSearch(owner: object, apply: (term: string) => void): () => void {
    this.pageSearchOwners.update((list) => [...list.filter((e) => e.owner !== owner), { owner, apply }]);
    return () => this.pageSearchOwners.update((list) => list.filter((e) => e.owner !== owner));
  }

  private readonly searchFocusers: { owner: object; focus: () => boolean }[] = [];

  /**
   * A page with a search field of its own (admin feedback) takes Ctrl/⌘+K while it is on screen:
   * `focus` returns true when it took the key. Returns the unregister function.
   */
  registerSearchFocus(owner: object, focus: () => boolean): () => void {
    this.searchFocusers.push({ owner, focus });
    return () => {
      const i = this.searchFocusers.findIndex((e) => e.owner === owner);
      if (i >= 0) this.searchFocusers.splice(i, 1);
    };
  }

  /** Ctrl/⌘+K: the newest page search that takes it (true), else the subheader search handles it. */
  focusPageSearch(): boolean {
    for (let i = this.searchFocusers.length - 1; i >= 0; i--) if (this.searchFocusers[i].focus()) return true;
    return false;
  }

  /** A hub page reports where its stage search line is (`'none'` when it leaves). */
  setStageSearch(state: StageSearchState): void {
    this.stage.set(state);
    // Off the main pages the header is condensed; arriving on one the bar drives it from the scroll.
    if (state === 'none') this.setDockProgress(1, true);
    else if (state === 'stage' && this.dockP !== 0) this.setDockProgress(0, this.dockP !== null);
  }

  /** The current condense progress (0 … 1), or null before the first one. */
  get dockProgress(): number | null {
    return this.dockP;
  }

  /**
   * Paint the condense progress `p` (0 = header expanded, 1 = docked) as
   * `--sc-dock-p` on the header, the bar and the β chip. `eased` (route
   * changes) lets the registered property glide for a moment; scrolling sets it
   * directly. The first value never glides.
   */
  setDockProgress(p: number, eased = false): void {
    const next = Math.min(1, Math.max(0, p));
    const first = this.dockP === null;
    this.dockP = next;
    const glide = eased && !first;
    if (this.easeTimer) clearTimeout(this.easeTimer);
    this.easeTimer = null;
    for (const el of this.dockTargets) this.paint(el, next, glide);
    if (next < 1) {
      this.fullState.set(false);
    } else if (glide) {
      this.easeTimer = setTimeout(() => {
        this.easeTimer = null;
        for (const el of this.dockTargets) el.removeAttribute('data-ease');
        this.fullState.set(this.dockP === 1);
      }, DOCK_EASE_MS);
    } else {
      this.fullState.set(true);
    }
  }

  /** Header / bar register their host to receive the progress; returns the unregister function. */
  registerDockTarget(el: HTMLElement): () => void {
    this.dockTargets.add(el);
    if (this.dockP !== null) this.paint(el, this.dockP, false);
    return () => this.dockTargets.delete(el);
  }

  private paint(el: HTMLElement, p: number, glide: boolean): void {
    if (glide) el.setAttribute('data-ease', '');
    else el.removeAttribute('data-ease');
    el.style.setProperty('--sc-dock-p', String(p));
  }

  /** The section in view on a long page (null = none). */
  setSection(label: string | null): void {
    this.sectionLabel.set(label);
  }

  /** Bar-internal: switch the transitions off for a silent state jump. */
  setSnap(on: boolean): void {
    this.snapState.set(on);
  }

  /** Bar-internal: the hide/reveal state, published for pages with their own sticky bars. */
  setBarHidden(hidden: boolean): void {
    this.hiddenState.set(hidden);
  }

  // ---- compact chrome: hide on scroll-down, reveal on scroll-up --------------------------------

  private readonly chromeHiddenState = signal(false);
  /** The header is scrolled away (compact only). Mirrored on <html> as `data-sc-chrome='hidden'`. */
  readonly chromeHidden = this.chromeHiddenState.asReadonly();

  setChromeHidden(hidden: boolean): void {
    if (this.chromeHiddenState() === hidden) return;
    this.chromeHiddenState.set(hidden);
    if (typeof document === 'undefined') return;
    if (hidden) document.documentElement.setAttribute('data-sc-chrome', 'hidden');
    else document.documentElement.removeAttribute('data-sc-chrome');
  }

  /**
   * One passive scroll listener (a frame per update, no layout read besides the cached header height).
   * Down: after 24px of travel past the header's height the chrome goes; up: 8px bring it back. Always
   * shown at the top, at the page end, while a menu / large popup is open or focus is inside the header.
   * Only active in compact (`html[data-sc-compact]`) and never while a stage is immersive.
   */
  startChromeAutoHide(header: HTMLElement): () => void {
    if (typeof window === 'undefined') return () => undefined;
    const root = document.documentElement;
    let lastY = window.scrollY;
    let acc = 0;
    const active = (): boolean => root.hasAttribute('data-sc-compact') && !root.classList.contains('sc-immersive');
    const pinned = (): boolean =>
      root.classList.contains('sc-popup-large-open') || header.classList.contains('menu-open') || header.contains(document.activeElement);
    const update = (): void => {
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;
      if (!active() || pinned() || y <= 8 || y + window.innerHeight >= document.documentElement.scrollHeight - 4) {
        acc = 0;
        this.setChromeHidden(false);
        return;
      }
      if (dy > 0) {
        acc = Math.max(0, acc) + dy;
        if (acc > 24 && y > header.offsetHeight) this.setChromeHidden(true);
      } else if (dy < 0) {
        acc = Math.min(0, acc) + dy;
        if (-acc > 8) this.setChromeHidden(false);
      }
    };
    const onFocusIn = (): void => this.setChromeHidden(false);
    // The app's shared scroll tick: outside the zone (a zone listener ran a whole-app change detection
    // on every scroll event, compact or not) and in the same frame as every other scroll reader.
    const offScroll = onScrollTick(update);
    header.addEventListener('focusin', onFocusIn);
    return () => {
      offScroll();
      header.removeEventListener('focusin', onFocusIn);
      this.setChromeHidden(false);
    };
  }
}
