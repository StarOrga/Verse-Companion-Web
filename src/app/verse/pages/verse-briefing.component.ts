import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  NgZone,
  afterNextRender,
  afterRenderEffect,
  computed,
  effect,
  inject,
  Injector,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { AppNoticeComponent } from '../../desktop/app-notice.component';
import { SCROLL_QUIET_MS, scrollingNow } from '../../core/scroll-activity';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { SceneCameraService } from '../../shell/scene/scene-camera.service';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { claimRootAttr } from '../../core/root-var';
import { AmbientMotionService } from '../../core/ambient-motion.service';
import { AuthService } from '../../auth/auth.service';
import { patchLabel } from '../../core/patch-label';
import { NewsListComponent } from '../../news/news-list.component';
import { NewsService, VerseNewsItem } from '../../news/news.service';
import { PatchStabilityService } from '../../news/patch-stability.service';
import { PatchStabilityVotesService } from '../../news/patch-stability-votes.service';
import { stabilityTrend } from '../../news/patch-stability';
import { NavOriginService } from '../../shared/page-header/nav-origin.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { VerseApiService } from '../data/verse-api.service';
import { VerseDigestItem, VerseDoor } from '../data/verse.models';
import { STARS_PER_PATCH, defaultPatch, hasRankNews, rankNewsItems, readRankSeen } from '../starmap/starmap.model';
import { BriefingMoonComponent, MoonTiming, moonSchedule } from './briefing/briefing-moon.component';
import { BriefingSkyComponent } from './briefing/briefing-sky.component';
import { BriefingBeaconsComponent } from './briefing/briefing-beacons.component';
import { BriefingGalleryFillService } from './briefing/briefing-gallery-fill.service';
import { BriefingHubComponent } from './briefing/briefing-hub.component';
import { toVwRect } from '../../shell/scene/scene.model';
import { BriefingAsteroidComponent } from './briefing/briefing-asteroid.component';
import { BriefingTransmitComponent, TransmitItem } from './briefing/briefing-transmit.component';
import {
  HUB_COLUMNS, HUB_DECODE_CAP_MS, HUB_IDLE_TIMEOUT_MS, VERSE_BUILD_STEPS, VERSE_STAGED_BUILD, afterPaint, decodeImages, readHubHeight,
  rememberHubHeight, whenIdle,
} from './briefing/staged-build';
import {
  BriefingStatus,
  IntroMode,
  VERSE_DOCUMENT_ENTRY,
  briefingStatus,
  claimIntro,
  explorerLit,
  liveStatusKey,
  newestFor,
  nextStatusKey,
  splitChars,
  uniqueStories,
} from './briefing/briefing.model';
import { HUB_NEWS, hubChannel, hubChannels, fillGallery, holoBody, holoTitle, kickerVersion, patchImages } from './briefing/briefing-hub';
import { DockState, wireDock } from './briefing/briefing-dock';
import { channelBuildItems, patchItemUrl, plannedPatchItem, patchTitleParts, withLiveVersion } from './briefing/briefing-patch-title';
import { patchFresh, patchLineState, patchesHook, type MoonCopy, type PatchFresh } from './briefing/briefing-patch-state';
import { PatchTeaserService } from './briefing/briefing-patch-teaser.service';
import { RoadmapService } from '../../news/roadmap.service';
import { VerseItemLink, verseItemLink } from './verse-item-link';
import { ShellChromeService } from '../../shell/fusion-bar/shell-chrome.service';
import { StageSearchDirective } from '../../shell/fusion-bar/stage-search.directive';
import { StageHeroDirective } from '../../shell/fusion-bar/stage-hero.directive';
import { ScActionDirective } from '../../shared/action/sc-action.directive';

export { verseItemLink } from './verse-item-link';
export type { VerseItemLink } from './verse-item-link';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** How many stories the hero rotates through (one story pill each). */
export const HERO_STORIES = 3;

/** β shell: the hero switches to the next story after this long (held while hovered / focused). */
export const HERO_MS = 7000;
/** The hero title never takes a third line: it shrinks down to this scale first. */
export const TITLE_MIN_SCALE = 0.55;

/** Entrance length in seconds: the full "Anflug" on a direct call of the bare domain, a short one otherwise. */
export const INTRO_SECONDS: Readonly<Record<IntroMode, number>> = { full: 3.4, short: 0.8 };

/*
 * β shell entrance ("Kamera-Welt" concept 2026-11-09, rounds/05 d5-pb-main), played on a direct
 * call of the bare domain, once per tab; the page then stands at 5.5 s. Seconds from the start
 * (after the boot splash has handed over - the hub only renders once the app removed it):
 *   0     stars ignite             0.8–3.5  camera dolly from depth (CSS, `.cinema`; the scene
 *                                            camera follows the `data-kw-entrance` hook on <html>)
 *   2.2   title: light-edge scan + afterglow
 *   3.5   search grows out of the title, usable (shell)
 *   4.3   header (shell), Patches, the rest; the planets float in
 *   4.3+  finale: the comet lights the constellation, the app's name hands over to the first story
 *   5.0   "Mehr im Verse" breathes in   5.5  the page stands (the projector cycle's clock starts)
 * The planet slides in from below whenever it is ready - it holds nothing up. Any input hurries
 * everything still on its way to its end within {@link INTRO_SKIP_MS}.
 */
/** Everything but the planet and the finale stands this long after the entrance started. */
export const INTRO_BUILD_MS = 4300;
/** Longest the finale waits for the planet; past it the planet slides in whenever it arrives. */
export const INTRO_PLANET_WAIT_MS = 7000;
/** Into the finale: the comet has landed, the hero switches from the app's name to the first story. */
export const INTRO_SWITCH_MS = 600;
/** A reader's input ends the entrance: everything still on its way arrives within this time. */
export const INTRO_SKIP_MS = 300;
/** A reload shows the stars until the hub's story is there, at most this long. */
export const CALM_WAIT_MS = 400;
/** Length of the hub's fade-in after a reload (verse-briefing-planet.scss, .calm): wait + fade stay within 0.8 s. */
const CALM_FADE_MS = 400;

/** Into the finale: the constellation finished building, the entrance is over (4.3 s + 1.2 s = 5.5 s). */
export const INTRO_FINALE_MS = 1200;

/** Menu switch (rounds/05 d5-pb-nav): the planets' last impulse has faded, the page stands. */
export const NAV_STANDS_MS = 2300;
/** The shell's search ignites at 2.3 s * k; k = 1.05 / 2.3 puts it at 1.05 s on a menu switch. */
export const NAV_SEARCH_K = 0.4565;
/** Menu switch: the search ignites this long after the click (2.3 s * k). */
export const NAV_SEARCH_AT_MS = 1050;
/** Menu switch: the beacons (Patches' sun, the HQ link) and the scene's HQ outpost arrive this long after the click (briefing-beacons, .bstage.nav). */
export const NAV_BEACONS_AT_MS = 1300;
/** A mount later than this after the click is not shifted further (a cold chunk): the build plays from its start. */
export const NAV_LAG_MAX_MS = 700;
/** On the entrance the shell's search ignite runs at this pace (0.75 s * k open); its start is a beat of its own. */
export const ENTRANCE_SEARCH_K = 1.52;
/**
 * The entrance's two shell beats (rounds/05 d5-pb-main), set apart instead of one shared factor:
 * title 2.2 s (the hub's own scan), search usable at 3.5 s, then the header with the rest at 4.3 s.
 */
export const ENTRANCE_BEATS = { searchAtMs: 3500, headerAtMs: 4300 } as const;

interface Gate {
  door: VerseDoor;
  link: string;
  count: number;
  total: number | null;
}

/** Stable reorder: the first item of each kind leads (one story per theme), the rest keeps its order. */
export function themesFirst<T extends { kind: string }>(items: readonly T[]): T[] {
  const kinds = new Set<string>();
  const lead: T[] = [];
  const tail: T[] = [];
  for (const it of items) {
    if (kinds.has(it.kind)) tail.push(it);
    else {
      kinds.add(it.kind);
      lead.push(it);
    }
  }
  return [...lead, ...tail];
}

/** Identity of a resolved link for the hero dedupe. */
export function linkKey(link: VerseItemLink): string {
  return `${link.internal ? 'in' : 'ex'}:${link.path}?${link.query ? JSON.stringify(link.query) : ''}`;
}

interface HeroStory {
  item: VerseDigestItem;
  link: VerseItemLink;
  unseen: boolean;
}

/** From this many characters the hero title starts to shrink (in steps), before the line fit does the rest. */
export const TITLE_SHRINK_FROM = 40;

/** Start scale for a title of `len` characters: 1 up to {@link TITLE_SHRINK_FROM}, then one step per 12 characters. */
export function titleStartScale(len: number): number {
  if (len <= TITLE_SHRINK_FROM) return 1;
  const steps = Math.ceil((len - TITLE_SHRINK_FROM) / 12);
  return Math.max(TITLE_MIN_SCALE, 1 - steps * 0.1);
}

/**
 * Keeps the hero title at two lines at most: starts smaller for long titles
 * ({@link titleStartScale}), shrinks the font (down to {@link TITLE_MIN_SCALE})
 * before a third line would appear, then sizes the heading to its longest line
 * so the chevrons hang at the text, not the box. Only a title that still needs
 * more than two lines at the smallest size is cut (CSS ellipsis); returns true
 * then, so the full title can go into a tooltip.
 */
export function fitTitle(h: HTMLElement): boolean {
  const a = h.querySelector<HTMLElement>('.tl');
  if (!a) return false;
  h.style.width = '';
  let scale = titleStartScale((a.textContent ?? '').trim().length);
  h.style.setProperty('--fit', scale.toFixed(2));
  const lines = (): number => {
    const lh = parseFloat(getComputedStyle(a).lineHeight) || a.getBoundingClientRect().height || 1;
    return Math.round(a.getBoundingClientRect().height / lh);
  };
  while (lines() > 2 && scale > TITLE_MIN_SCALE) {
    scale = Math.max(TITLE_MIN_SCALE, scale - 0.06);
    h.style.setProperty('--fit', scale.toFixed(2));
  }
  const clipped = lines() > 2;
  // One line (the normal case): the heading already hugs its text — a fixed
  // width would only freeze a measurement taken before the display font loaded.
  if (lines() <= 1) return false;
  const w = Array.from(a.getClientRects()).reduce((m, r) => Math.max(m, r.width), 0);
  if (w > 0) h.style.width = `${Math.ceil(w) + 1}px`;
  return clipped;
}

/**
 * `/verse` — the briefing.
 *
 * β "shell" (concept "Funkfeuer 2"): one cinematic stage on its own big
 * planet (the bottom third). Top right the beacons — the sun (patch status)
 * and the current patch's constellation (star map). The hero stands centred
 * in the upper two thirds: area kicker, the story title as the link (two lines
 * at most, chevrons at the text on hover/focus, auto switch every 7 s held
 * while hovered) and the search capsule. Above the rim, Crusader (News),
 * ArcCorp (Patches) and microTech (Galerie) take turns transmitting their
 * newest item to the holo in the planet. Below, the hub columns on the
 * planet's night side.
 *
 * Without the shell β: the "Anflug" stage (nebula, horizon, story pills,
 * moon gates). β "verse" off: the legacy landing (the Verse News list).
 */

/** The hub, and the header and search that build with it: not a toast or dialog elsewhere on the page. */
function inEntrance(a: Animation): boolean {
  const target = a.effect instanceof KeyframeEffect ? a.effect.target : null;
  return !!target?.closest('sc-verse-briefing, sc-main-header, sc-fusion-bar, .sc-shell-scene .hqst');
}

/** Lets a finite animation that has not ended reach its end within `ms`. Endless ones run on. */
export function hurry(a: Animation, ms: number): void {
  const t = a.effect?.getComputedTiming();
  if (!t || t.iterations === Infinity || a.playState === 'finished') return;
  const left = Number(t.endTime) - Number(a.currentTime ?? 0);
  if (left > ms) a.playbackRate = left / ms;
}

@Component({
  selector: 'sc-verse-briefing',
  standalone: true,
  imports: [
    ScActionDirective,
    StageSearchDirective,
    StageHeroDirective,
    RouterLink, TranslatePipe, ScTooltipDirective, AppNoticeComponent, NewsListComponent, BriefingMoonComponent, BriefingSkyComponent,
    BriefingBeaconsComponent, BriefingTransmitComponent, BriefingHubComponent, BriefingAsteroidComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  // The camera leaves the hub (NavigationStart): the doors hand over to the scene's pieces at once (G1).
  host: { '[class.kw-leaving]': "shell() && camera.target() !== 'verse'" },
  templateUrl: './briefing/verse-briefing.component.html',
  styleUrls: ['./briefing/verse-briefing.component.scss', './briefing/verse-briefing-planet.scss'],
})
export class VerseBriefingComponent {
  protected readonly api = inject(VerseApiService);
  protected readonly news = inject(NewsService);
  private readonly analytics = inject(AnalyticsService);
  private readonly auth = inject(AuthService);
  private readonly beta = inject(BetaService);
  private readonly stability = inject(PatchStabilityService);
  private readonly votes = inject(PatchStabilityVotesService);
  private readonly translate = inject(TranslateService);
  private readonly chrome = inject(ShellChromeService);
  private readonly motion = inject(AmbientMotionService);
  private readonly router = inject(Router);
  protected readonly camera = inject(SceneCameraService);
  readonly enabled = this.beta.isEnabled('verse');
  /** β "shell": the "Funkfeuer 2" stage and the hub columns below it. */
  readonly shell = this.beta.isEnabled('shell');
  readonly total = STARS_PER_PATCH;
  /** How far the hub has built: 0 stage and hero, 1 doors and beacons, 2 the columns below (staged-build). */
  readonly buildStep = signal(inject(VERSE_STAGED_BUILD) ? 0 : VERSE_BUILD_STEPS);
  /**
   * How many hub columns are painted (0 to HUB_COLUMNS): mounted, they stay unpainted until their images are decoded (staged-build
   * `decodeImages`): their first raster is no longer one of the switch's frames.
   */
  readonly hubShown = signal(this.buildStep() >= VERSE_BUILD_STEPS ? HUB_COLUMNS : 0);
  private readonly hubEl = viewChild(BriefingHubComponent, { read: ElementRef });
  /** The placeholder's height while the hub is on its way: the hub's last measured height at this width (null = the CSS estimate). */
  readonly holdHeight = signal(typeof window === 'undefined' ? null : readHubHeight(window.innerWidth));

  readonly top = this.api.topItems;

  /**
   * Claimed only when the cinematic actually renders: the first visit of the
   * day plays the full entrance, whichever way the reader came. Opened on the hub,
   * the shell announced it at boot and header and search are part of it; through
   * the menu they already stand and only the scene builds.
   */
  readonly intro: IntroMode = this.enabled() ? this.decideIntro() : 'short';
  readonly introSeconds = INTRO_SECONDS[this.intro];

  /**
   * The newest editorial news from the live feed as a digest item. The digest
   * reads news_cache, which fetch-verse-news fills on every fresh build and a
   * 30-minute pg_cron job keeps current (20261203110000_news_cache_writer.sql);
   * this stays as the fallback while the table is empty or lags the feed.
   */
  private readonly feedNews = computed<VerseDigestItem[]>(() => {
    const newest = (this.news.feed()?.news ?? [])
      .filter((n) => n.source !== 'patch-notes' && n.source !== 'status')
      .reduce<VerseNewsItem | null>((a, n) => (!a || n.publishedAt > a.publishedAt ? n : a), null);
    if (!newest) return [];
    return [{
      key: `news:${newest.source}:${newest.id}`,
      kind: 'news',
      title: newest.title,
      url: newest.url,
      summary: newest.summary ?? null,
      image: newest.thumbnail ?? null,
      at: newest.publishedAt,
      pinned: false,
      score: 0,
      rank: Number.MAX_SAFE_INTEGER,
    }];
  });

  /** The rotating stories: up to {@link HERO_STORIES} distinct top items with a usable link (see `uniqueStories`), one per theme first. */
  readonly stories = computed<HeroStory[]>(() => {
    const seen = this.api.seen();
    // The top list first; the rest of the digest (rank order) fills what the dedupe removed.
    const rest = [...(this.api.digest()?.items ?? [])].sort((x, y) => x.rank - y.rank);
    const channels = withLiveVersion(this.api.digest()?.patch?.channels, this.roadmap.roadmap()?.liveVersion, this.teasers.liveVersion());
    const planned = plannedPatchItem(this.roadmap.roadmap()?.next, channels, this.patchState().live);
    const have = new Set(rest.map((i) => i.key));
    const builds = channelBuildItems(this.api.digest()?.patch?.channelInfo, have);
    const candidates = themesFirst([...this.top(), ...rest, ...builds, ...(planned ? [planned] : []), ...this.feedNews()]);
    return uniqueStories(candidates, (i) => verseItemLink(patchItemUrl(i)), linkKey, HERO_STORIES).map(({ item, link }) => ({
      item: this.withPatchTitle(item, channels),
      link,
      unseen: !seen.has(item.key),
    }));
  });

  /**
   * A patch story's headline names its channel and the full version
   * ("LIVE · Neues in 4.10.3"); an AI teaser replaces "Neues in …" where one
   * exists. Only the title text changes, the hero's layout stays.
   */
  private withPatchTitle(item: VerseDigestItem, channels: Readonly<Record<string, string>> | null): VerseDigestItem {
    this.lang();
    const lang = this.translate.getCurrentLang() || 'de';
    const parts = patchTitleParts(item, channels, this.teasers.teasers(), lang);
    if (!parts) return item;
    const channel = this.translate.instant(`verse.briefing.patchChannel.${parts.channel}`);
    const key = parts.teaser ? 'verse.briefing.patchTeaser' : parts.channel === 'planned' ? 'verse.briefing.patchNewPlanned' : 'verse.briefing.patchNew';
    return { ...item, title: this.translate.instant(key, { channel, version: parts.version, teaser: parts.teaser }) };
  }

  /** All auto motion on the stage (hero rotation, moon relay, glows) holds while true. */
  readonly paused = signal(false);

  private readonly _index = signal(0);
  /** True until the first story bar ran out: its fill waits for the entrance. */
  readonly firstRun = signal(true);
  readonly index = computed(() => {
    const n = this.stories().length;
    return n ? this._index() % n : 0;
  });
  readonly current = computed<HeroStory | null>(() => this.stories()[this.index()] ?? null);
  /** One-element list so the headline re-enters (and the old one leaves) on every switch. */
  readonly currentList = computed(() => {
    const c = this.current();
    return c ? [c] : [];
  });

  /** The call to action follows the story on screen. */
  readonly cta = computed(() => {
    const c = this.current();
    return c ? { item: c.item, link: c.link } : null;
  });

  /**
   * LIVE and next line from every source the hub holds (feed, digest, roadmap,
   * LIVE notes slug, LIVE release-notes titles), so no surface presents a line
   * that is already live as the coming one (#503).
   */
  readonly patchState = computed(() =>
    patchLineState({
      groups: this.news.patchLines(),
      digest: this.api.digest()?.patch ?? null,
      liveHints: [this.roadmap.roadmap()?.liveVersion, this.teasers.liveVersion()],
      titles: [...(this.api.digest()?.items ?? []), ...this.top()].map((i) => i.title).concat((this.news.feed()?.news ?? []).map((n) => n.title)),
    }),
  );

  readonly status = computed<BriefingStatus | null>(() =>
    briefingStatus(this.news.patchLines(), this.api.digest()?.patch ?? null, Date.now(), this.patchState().live),
  );

  /** The current patch (the map's default), never a tipped line still in testing. */
  private readonly patch = computed(() => {
    const st = this.api.explorer();
    return st ? defaultPatch(st) : null;
  });
  /**
   * The constellation renders only for a loaded patch: before that (and signed
   * out, where nothing loads) there is no figure at all, so the reader never
   * sees a stand-in that then jumps to the real one.
   */
  readonly skyReady = computed(() => this.patch() !== null);
  /**
   * Something new on the rank page (a tier, a rank reward, a series stop) the reader has not opened yet:
   * the star-map beacon shows the same dot as the star map's crest. Reads the explorer state the hub
   * already loads for the constellation - no extra fetch; the seen set is read from localStorage when the state changes.
   */
  readonly rankNews = computed(() => {
    const st = this.api.explorer();
    return !!st && hasRankNews(rankNewsItems(st), readRankSeen());
  });
  readonly points = computed(() => this.patch()?.constellation?.points ?? null);
  readonly lit = computed(() => Math.min(STARS_PER_PATCH, this.patch()?.starCount ?? 0));
  /** The star map's placement of the lit stars, so both pages light the same ones. */
  readonly litSet = computed(() => explorerLit(this.patch()));
  /** The constellation's patch, in the star map's wording ("Sternbild von Patch 4.4"). */
  readonly starPatch = computed(() => this.patch()?.patchLine ?? null);
  /** The next line for the Patches hook ("Wann 4.11 kommt …"); never a line that is already live. */
  readonly nextLine = computed(() => this.patchState().next);
  /** The Patches hook: the next line, else what the live line changed, else the generic line. */
  readonly patchHook = computed<MoonCopy>(() => patchesHook(this.patchState()));
  /** The Patches moon's item as live or as a coming test build; null = no item, or a stale build. */
  readonly patchMoonFresh = computed<PatchFresh | null>(() => {
    const ch = withLiveVersion(this.api.digest()?.patch?.channels, this.roadmap.roadmap()?.liveVersion, this.teasers.liveVersion());
    return patchFresh(this.moonItems().patches, this.patchState(), ch['live']);
  });

  /** News count from the digest; the live feed fills in while news_cache is empty or behind. */
  readonly gates = computed<Gate[]>(() => {
    const counts = this.api.digest()?.counts;
    const now = Date.now();
    const feedRecent = this.news
      .stream()
      .filter((i) => now - Date.parse(i.publishedAt) <= WEEK_MS).length;
    const newsRecent = counts?.news.recent || feedRecent;
    const newsTotal = counts?.news.total ?? (this.news.streamCount() || null);
    return [
      { door: 'news', link: '/verse/news', count: newsRecent, total: newsTotal },
      {
        door: 'patches',
        link: '/verse/patches',
        count: counts?.patches.recent ?? 0,
        total: counts?.patches.total ?? (this.news.patchLines().filter((g) => g.line).length || null),
      },
      { door: 'gallery', link: '/verse/gallery', count: counts?.gallery.recent ?? 0, total: counts?.gallery.total ?? null },
    ];
  });

  /** The moons' relay clock, one entry per gate in render order. */
  readonly timings = computed<MoonTiming[]>(() => {
    const n = this.gates().length;
    return this.gates().map((_, i) => moonSchedule(i, n, this.introSeconds));
  });

  /** Per moon: the newest unseen top item of its kind, else null (the count line takes over). */
  readonly moonItems = computed<Record<VerseDoor, VerseDigestItem | null>>(() => {
    const items = this.top();
    const seen = this.api.seen();
    return {
      news: newestFor('news', items, seen),
      patches: newestFor('patches', items, seen),
      gallery: newestFor('gallery', items, seen),
    };
  });

  /** The LIVE build and its stability, for the sun's hover line ("LIVE 4.3.1 · Stabilität 50 %"). */
  readonly kicker = computed(() => {
    const patch = this.api.digest()?.patch ?? null;
    const line = this.status()?.live.line ?? patch?.line ?? null;
    const version = kickerVersion(patch?.channels, line);
    if (!version) return null;
    const v = line ? this.stability.verdictFor(line) : null;
    const base = v && !v.insufficient && v.stability !== null ? v.stability : null;
    if (base === null || !v) return { version, stability: null, trend: null };
    // The same number the LIVE chip shows: computed stability plus the community correction (once the votes are loaded).
    const corr = this.votes.line() === v.line ? (this.votes.correctionFor(base)?.correction ?? 0) : 0;
    const shown = Math.min(100, Math.max(0, Math.round(base + corr)));
    const prev = this.stability.previousOf(v.line);
    return { version, stability: shown, trend: v.early ? null : stabilityTrend(shown, prev?.percent ?? null) };
  });

  // ── β shell: hub data ────────────────────────────────────────────────
  readonly hubNews = computed<VerseNewsItem[]>(() => {
    const st = this.news.stage();
    // Newest first, whatever order the stage item and the stream arrive in.
    return [...(st ? [st] : []), ...this.news.stream()]
      .filter((n, i, all) => all.findIndex((m) => m.id === n.id) === i)
      .sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0))
      .slice(0, HUB_NEWS);
  });
  /** Known patch lines (feed + stability table) for "the line before". */
  private readonly knownLines = computed(() => [
    ...new Set([...this.news.patchLines().map((g) => g.line).filter(Boolean), ...(this.stability.allTime?.() ?? []).map((v) => v.line)]),
  ]);
  private readonly channelMap = computed<Readonly<Record<string, string>> | null>(() => {
    const ch = this.api.digest()?.patch?.channels ?? null;
    const line = this.status()?.live.line ?? null;
    return ch?.['live'] || !line ? ch : { ...(ch ?? {}), live: line };
  });
  /** The LIVE feature (null until a LIVE build is known). */
  readonly hubLive = computed(() => {
    const c = hubChannel('live', this.channelMap(), this.knownLines(), (l) => this.stability.verdictFor(l));
    return c.version ? c : null;
  });
  /** Hotfix / PTU / Evocati — always three slots. */
  readonly hubChannels = computed(() =>
    hubChannels(this.channelMap(), this.knownLines(), (l) => this.stability.verdictFor(l), this.api.digest()?.patch?.channelInfo ?? null),
  );
  /** The LIVE patch's own art first, then a post naming it, then the earlier lines' (feedback #501). */
  readonly hubPatchImages = computed(() => patchImages(this.news.patchLines(), this.news.feed()?.news ?? [], this.hubLive()?.line ?? null));
  private readonly galleryFill = inject(BriefingGalleryFillService);
  private readonly teasers = inject(PatchTeaserService);
  private readonly roadmap = inject(RoadmapService);
  readonly hubGallery = computed(() => fillGallery(this.api.digest()?.items ?? [], this.galleryFill.items()));
  readonly liveDays = computed(() => this.status()?.live.days ?? null);
  /** The sun leads to the LIVE patch's status. */
  readonly sunLink = computed<string | string[]>(() => {
    const line = this.hubLive()?.line ?? this.status()?.live.line ?? null;
    return line ? ['/verse/patches', line] : '/verse/patches';
  });

  /** Bumped on a language switch: the holo types plain strings. */
  private readonly lang = signal(0);

  /** The holo's messages, News → Patches → Galerie: each area's newest item. */
  readonly transmit = computed<TransmitItem[]>(() => {
    this.lang();
    const t = (k: string, p?: object): string => this.translate.instant(k, p);
    const digest = [...this.top(), ...(this.api.digest()?.items ?? [])];
    const none = new Set<string>();
    const out: TransmitItem[] = [];
    const n = this.hubNews()[0];
    const dn = newestFor('news', digest, none);
    if (n) {
      out.push({
        key: `news:${n.id}`, door: 'news', title: holoTitle(n.title), body: holoBody(n.summary || t('verse.gates.news.hook')),
        internal: true, path: '/verse/news', query: { item: n.id }, at: Date.parse(n.publishedAt) || 0,
      });
    } else if (dn) {
      out.push(this.txItem(dn, 'news', t('verse.gates.news.hook')));
    }
    const hook = this.patchHook();
    const pHook = t(hook.key, hook.params);
    const p = newestFor('patches', digest, none);
    const lv = this.hubLive();
    if (p) {
      const pf = patchFresh(p, this.patchState(), withLiveVersion(this.api.digest()?.patch?.channels, this.roadmap.roadmap()?.liveVersion, this.teasers.liveVersion())['live']);
      const title = pf?.kind === 'live' ? t('verse.gates.patches.freshLive', { version: pf.version })
        : pf ? t('verse.gates.patches.freshBuild', { channel: t(`verse.briefing.patchChannel.${pf.channel}`), version: pf.version })
        : p.title;
      out.push(this.txItem({ ...p, title }, 'patches', pHook));
    }
    else if (lv) {
      out.push({
        key: `patch:${lv.version}`, door: 'patches', title: holoTitle(t('verse.hub.patchTitle', { v: patchLabel(lv.version) })), body: holoBody(pHook),
        internal: true, path: `/verse/patches/${lv.line}`, query: null,
      });
    }
    const g = newestFor('gallery', digest, none);
    if (g) out.push(this.txItem(g, 'gallery', t('verse.gates.gallery.hook')));
    return out;
  });

  /** The scroll flight stage → hub (briefing-dock): where the page stands, and whether the planets fly. */
  readonly dock = signal<DockState>('top');
  readonly dockFlying = signal(false);

  /** Pointer / focus on the hero title: the auto switch holds. */
  readonly heroHold = signal(false);
  private readonly titleEl = viewChild<ElementRef<HTMLElement>>('titleEl');
  /** The asteroid's closest pass: stage and planet shake once. */
  readonly quake = signal(false);
  private quakeTimer: ReturnType<typeof setTimeout> | undefined;

  shake(): void {
    clearTimeout(this.quakeTimer);
    this.quake.set(true);
    this.quakeTimer = setTimeout(() => this.quake.set(false), 600);
  }

  private stopTracking: (() => void) | null = null;
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly ngZone = inject(NgZone);

  constructor() {
    // The hub's planet runs on past the page end: html[data-sc-brief-world] lets the body clip it.
    effect(() => claimRootAttr('data-sc-brief-world', this, this.enabled() && this.shell() ? '' : null));
    inject(DestroyRef).onDestroy(() => claimRootAttr('data-sc-brief-world', this, null));
    if (this.api.digestState() === 'idle') void this.api.loadDigest();
    // The hub is public: on a cold load the stored session is read after it is built, and another account can follow.
    const account = computed(() => this.auth.user()?.id ?? null);
    effect(() => {
      account();
      untracked(() => void this.api.loadSeen());
    });
    if (this.shell()) void this.galleryFill.load();
    void this.teasers.load();
    void this.teasers.loadLive();
    void this.roadmap.loadRoadmap();
    if (!this.news.feed() && !this.news.loading()) void this.news.refresh(true);

    effect(() => {
      if (this.enabled() && this.auth.isAuthenticated() && this.api.explorerState() === 'idle') void this.api.loadExplorer();
    });

    if (this.shell()) this.wireStage();
    if (this.shell()) this.startTitleIntro();

    // "Gesehen": a story counts as shown once it stood in the hero for 5 s of
    // focused time; the clock restarts with every switch.
    effect(() => {
      // The app's name in the hero during the entrance is no story: nothing is counted then.
      const key = this.enabled() && !this.brand() ? (this.current()?.item.key ?? null) : null;
      untracked(() => {
        this.stopTracking?.();
        this.stopTracking = key ? this.api.trackShown([key]) : null;
      });
    });
    inject(DestroyRef).onDestroy(() => this.stopTracking?.());

    this.startCalm();
    this.mirrorCalm();
    this.startNavIn();
    this.armStands();
    this.destroyRef.onDestroy(() => this.introTimers.forEach(clearTimeout));
    afterNextRender(() => this.stageBuild());

    // One viewport: the stage is 100dvh minus whatever chrome sits above it
    // (topbar height differs per width, banners come and go), measured here
    // and published as --brief-chrome on the host.
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const measure = (): void => {
      // Layout offsets, not getBoundingClientRect: the route reveal moves the
      // page with a transform while it enters.
      let top = 0;
      for (let el: HTMLElement | null = host; el; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
      host.style.setProperty('--brief-chrome', `${Math.ceil(top)}px`);
    };
    afterNextRender(() => {
      measure();
      // One frame later: the custom property resizes the page, i.e. the observed body
      // (a synchronous write here is a ResizeObserver loop on phones).
      let frame = 0;
      const later = () => {
        if (!frame) frame = requestAnimationFrame(() => ((frame = 0), measure()));
      };
      const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
      ro?.observe(document.body);
      window.addEventListener('resize', measure);
      this.destroyRef.onDestroy(() => {
        ro?.disconnect();
        window.removeEventListener('resize', measure);
      });
    });

    // The briefing carries no page header, so it names itself for the
    // detail pages' origin crumb here.
    const origin = inject(NavOriginService, { optional: true });
    if (origin) {
      const sub = this.translate.stream('verse.crumb').subscribe((t: string) => origin.rememberTitle('/verse', t));
      inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    }
  }

  /**
   * The staged build (staged-build.ts): doors and beacons one painted frame after the stage; the
   * hub columns below the fold only once the camera stands (`SceneCameraService.flying()`
   * false), in an idle slot, and painted only after their images decoded. Every beat stays where it
   * was: the beats run on CSS clocks counted from the click (`alignNavBuild`), not on these steps.
   */
  private stageBuild(): void {
    if (this.buildStep() >= VERSE_BUILD_STEPS) return;
    const cancels: (() => void)[] = [];
    let gone = false;
    this.destroyRef.onDestroy(() => {
      gone = true;
      cancels.forEach((c) => c());
    });
    // One column per painted frame and idle slot, each after its own images decoded: the GPU
    // takes the hub's first raster (shaders, textures) in three small bites, not one long frame.
    const show = (): void => {
      const n = this.hubShown();
      if (gone || n >= HUB_COLUMNS) return;
      const col = (this.hubEl()?.nativeElement as HTMLElement | undefined)?.querySelectorAll('.col')[n];
      void (col ? decodeImages(col, HUB_DECODE_CAP_MS) : Promise.resolve()).then(() => {
        if (gone) return;
        this.hubShown.set(n + 1);
        if (n + 1 === HUB_COLUMNS) {
          // Remember the built hub's height for the next visit's placeholder (twice: images and late news may still settle).
          const remember = (): void => {
            const el = this.hubEl()?.nativeElement as HTMLElement | undefined;
            if (!gone && el) rememberHubHeight(window.innerWidth, el.getBoundingClientRect().height);
          };
          cancels.push(afterPaint(remember));
          const late = setTimeout(remember, 3000);
          cancels.push(() => clearTimeout(late));
        }
        cancels.push(afterPaint(() => cancels.push(whenIdle(show, HUB_IDLE_TIMEOUT_MS))));
      });
    };
    cancels.push(afterPaint(() => {
      this.buildStep.set(1);
      let armed = false;
      const landed = effect(() => {
        if (armed || this.camera.flying()) return;
        armed = true;
        untracked(() => cancels.push(whenIdle(() => {
          landed.destroy();
          this.buildStep.set(VERSE_BUILD_STEPS);
          cancels.push(afterPaint(show));
        }, HUB_IDLE_TIMEOUT_MS)));
      }, { injector: this.injector });
      cancels.push(() => landed.destroy());
    }));
  }

  /** β shell: stability load, the hero's auto switch, the title fit, language bumps. */
  private wireStage(): void {
    const on = (): boolean => this.enabled() && this.shell();
    effect(() => {
      if (on()) void this.stability.load();
    });
    effect(() => {
      const line = this.hubLive()?.line;
      void this.auth.user()?.id; // a change of account empties the votes: ask again
      if (on() && line) untracked(() => this.votes.ensure(line));
    });
    // Auto switch every HERO_MS; any switch (chevron or auto) restarts the clock. While the
    // background may not run (AmbientMotionService) it stands still with it, and gets a full turn after.
    // Under reduced motion the headline never changes by itself (it has no pause button): the chevrons switch it.
    const reduce = this.reducedMotion();
    effect((onCleanup) => {
      const n = this.stories().length;
      this.index();
      // The first story gets its full turn once it takes over from the app's name.
      if (reduce || !on() || !this.motion.running() || this.heroHold() || this.brand() || n < 2) return;
      const id = setTimeout(() => this.advance(), HERO_MS);
      onCleanup(() => clearTimeout(id));
    });
    const sub = this.translate.onLangChange.subscribe(() => this.lang.update((v) => v + 1));
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    afterRenderEffect(() => {
      this.current();
      // The app's name (letters) and the story (plain text) measure differently: fit again
      // when one hands over to the other, or the story keeps the name's width and is cut.
      this.brand();
      const el = this.titleEl()?.nativeElement;
      if (el) this.titleClipped.set(fitTitle(el));
    });
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const zone = inject(NgZone);
    if (this.shell()) this.lendLayout(host, zone);
    afterNextRender(() => {
      const d = wireDock(host, zone);
      this.glide = d.glide;
      effect(() => {
        this.dock.set(d.state());
        this.dockFlying.set(d.flying());
      }, { injector: this.injector });
      this.destroyRef.onDestroy(d.destroy);
    });
    afterNextRender(() => {
      const refit = (): void => {
        const el = this.titleEl()?.nativeElement;
        if (el) this.titleClipped.set(fitTitle(el));
      };
      window.addEventListener('resize', refit);
      // The display font arrives after the first fit: measure again with it.
      document.fonts?.ready.then(refit).catch(() => undefined);
      this.destroyRef.onDestroy(() => window.removeEventListener('resize', refit));
    });
  }

  private txItem(item: VerseDigestItem, door: VerseDoor, fallback: string): TransmitItem {
    const l = verseItemLink(patchItemUrl(item));
    return {
      key: item.key, door, title: holoTitle(item.title), body: holoBody(item.summary || fallback),
      internal: l?.internal ?? true, path: l?.path ?? `/verse/${door}`, query: (l?.query as Record<string, string> | null) ?? null, at: Date.parse(item.at ?? '') || 0,
    };
  }

  holdHero(hold: boolean): void {
    this.heroHold.set(hold);
  }

  heroFocusOut(ev: FocusEvent): void {
    const next = ev.relatedTarget as Node | null;
    if (!next || !(ev.currentTarget as HTMLElement).contains(next)) this.heroHold.set(false);
  }

  /** Chevron: previous / next story (restarts the auto clock, does not stop it). */
  step(dir: 1 | -1): void {
    const n = this.stories().length;
    if (n < 2) return;
    this.firstRun.set(false);
    this._index.set((this.index() + dir + n) % n);
  }

  /** The entrance plays (first visit / reload on the β stage, motion allowed). */
  readonly titleIntro = signal(false);
  /** The app's name stands in the hero while the entrance builds up; the first story takes over in the finale. */
  readonly brand = signal(false);
  /**
   * The page stands (entrance over, menu-switch build done, reload shown): the projector cycle
   * (briefing-transmit) starts its 5 s clock from here, whichever way the reader came.
   */
  readonly stands = signal(false);
  /** A menu switch into the hub (rounds/05 d5-pb-nav): title, search, Patches, planets build one after another. */
  readonly navIn = signal(false);
  /** A reload's hub: waiting behind the stars, then fading in; null once it stands. */
  readonly calm = signal<'wait' | 'in' | null>(null);
  /** The entrance's last beat: the comet flies in and lights the constellation. */
  readonly finale = signal(false);
  /** The hero title needed more than two lines even at the smallest size: it is cut with an ellipsis. */
  readonly titleClipped = signal(false);
  private introTimers: ReturnType<typeof setTimeout>[] = [];
  /**
   * Menu switch, camera still panning: the hub's heavy layer (the
   * planets' WebGL bodies - measured as the whole cost - and the hub below) stays out of the paint. Their first raster on a cold
   * /verse held the GPU for ~0.9 s and the pan showed an almost black screen (QA D12); the planets'
   * own beat (1.55 s) comes after the 1.1 s pan anyway.
   */
  readonly held = computed(() => this.navIn() && this.camera.flying());
  /** Menu switch: how late the hub mounted after the click (ms). */
  private navLag = 0;
  private builtUp = false;
  private planetSettled = false;

  private decideIntro(): IntroMode {
    return claimIntro(undefined, inject(VERSE_DOCUMENT_ENTRY));
  }

  /**
   * Arriving through the menu (from Codex / HQ ...): the header stands, the stage builds like the
   * first visit, only faster - title scan 0.75 s, search 1.05 s, Patches 1.3 s, the planets send
   * their impulses one after another from 1.55 s (CSS `.bstage.nav`).
   */
  private startNavIn(): void {
    if (!this.shell() || !this.enabled() || this.intro !== 'short' || !this.router.navigated || this.reducedMotion()) return;
    // The beats count from the menu click: the hub mounts only after its chunk and the switch-out
    // (~0.45 s late, QA E4), so everything that would start later starts that much further in.
    const lag = this.navLag = Math.round(this.chrome.sinceNavStart(NAV_LAG_MAX_MS));
    this.navIn.set(true);
    this.chrome.startHeroIntro(NAV_SEARCH_K, false, { searchAtMs: Math.max(0, NAV_SEARCH_AT_MS - lag), outpostAtMs: Math.max(0, NAV_BEACONS_AT_MS - lag) });
    if (lag > 0) this.alignNavBuild(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement, lag);
    this.introTimers.push(setTimeout(() => {
      this.navIn.set(false);
      this.chrome.endHeroIntro();
    }, NAV_STANDS_MS - lag));
    this.destroyRef.onDestroy(() => this.chrome.endHeroIntro());
  }

  /**
   * Menu switch: every CSS animation of the build counts its delay from the click, also the
   * parts that mount in later steps. One rAF loop outside the zone over the build's span; an
   * element that mounts after its beat starts at once instead of jumping into the middle.
   */
  private alignNavBuild(host: HTMLElement, lag: number): void {
    if (typeof requestAnimationFrame !== 'function' || typeof host.getAnimations !== 'function') return;
    const aligned = new WeakSet<Animation>();
    const clickAt = (typeof performance !== 'undefined' ? performance.now() : 0) - lag;
    let raf = 0;
    const step = (): void => {
      const now = typeof performance !== 'undefined' ? performance.now() : 0;
      for (const a of host.getAnimations({ subtree: true })) {
        if (aligned.has(a) || a.startTime === null) continue;
        aligned.add(a);
        if (typeof CSSAnimation !== 'undefined' && !(a instanceof CSSAnimation)) continue;
        const delay = Number(a.effect?.getTiming().delay ?? 0);
        const start = Math.max(clickAt, now - delay);
        if (start < Number(a.startTime)) a.startTime = start;
      }
      raf = now - clickAt < NAV_STANDS_MS ? requestAnimationFrame(step) : 0;
    };
    this.ngZone.runOutsideAngular(() => (raf = requestAnimationFrame(step)));
    this.destroyRef.onDestroy(() => raf && cancelAnimationFrame(raf));
  }

  /**
   * Entrance: the title scan's start is the sequence's real t = 0 (its delay is the 2.2 s beat).
   * It starts in the frame after the stage's first render, ~0.2 s after startHeroIntro; the shell
   * times the search (3.5 s) from the same moment (QA E2). One rAF watch outside the zone, ~1 s.
   */
  private reportEntranceClock(host: HTMLElement): void {
    if (typeof requestAnimationFrame !== 'function' || typeof host.getAnimations !== 'function') return;
    let raf = 0;
    let tries = 0;
    const step = (): void => {
      raf = 0;
      const scan = host.getAnimations({ subtree: true }).find(
        (a) => typeof CSSAnimation !== 'undefined' && a instanceof CSSAnimation && /(^|_)kw-scan$/.test(a.animationName) && a.startTime !== null,
      );
      if (scan) {
        const at = Number(scan.startTime);
        this.ngZone.run(() => this.chrome.setIntroClock(at));
        return;
      }
      if (++tries < 90) raf = requestAnimationFrame(step);
    };
    this.ngZone.runOutsideAngular(() => (raf = requestAnimationFrame(step)));
    this.destroyRef.onDestroy(() => raf && cancelAnimationFrame(raf));
  }

  private reducedMotion(): boolean {
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  /** When the page stands: the entrance ends it itself (endIntro); every other way is timed here. */
  private armStands(): void {
    if (this.titleIntro()) return;
    const wait = this.navIn() ? NAV_STANDS_MS - this.navLag : this.calm() === 'wait' ? CALM_WAIT_MS + CALM_FADE_MS : 0;
    if (!wait) return this.stands.set(true);
    this.introTimers.push(setTimeout(() => this.stands.set(true), wait));
  }

  /**
   * A reload (the page opened here, the day's entrance already seen): stars first, then
   * the hub fades in as one once its story is there, or after {@link CALM_WAIT_MS}.
   * Inside the app the stage has its own menu switch.
   */
  private startCalm(): void {
    if (!this.shell() || !this.enabled() || this.intro !== 'short' || this.router.navigated) return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    this.calm.set('wait');
    const timers: ReturnType<typeof setTimeout>[] = [];
    this.destroyRef.onDestroy(() => timers.forEach(clearTimeout));
    const show = (): void => {
      if (this.calm() !== 'wait') return;
      this.calm.set('in');
      timers.push(setTimeout(() => this.calm.set(null), CALM_FADE_MS));
    };
    timers.push(setTimeout(show, CALM_WAIT_MS));
    effect(() => {
      const state = this.api.digestState();
      if (this.api.digest() || state === 'ready' || state === 'error') untracked(show);
    }, { injector: this.injector });
  }

  /**
   * The scene's HQ outpost fades in with the hub after a reload (#371): the shell announced the
   * wait at boot, the hub's own calm takes it over - or drops it when this visit does not wait.
   */
  private mirrorCalm(): void {
    effect(() => {
      const calm = this.calm();
      untracked(() => this.chrome.hubCalm.set(calm));
    }, { injector: this.injector });
    this.destroyRef.onDestroy(() => this.chrome.hubCalm.set(null));
  }

  /** Starts the entrance on a full visit (never under reduced motion); otherwise the final state shows at once. */
  private startTitleIntro(): void {
    const reduce = this.reducedMotion();
    if (reduce || !this.enabled() || this.intro !== 'full') {
      // An announced entrance that will not play must not keep the header hidden.
      if (this.chrome.heroIntro()?.hold) this.chrome.endHeroIntro();
      return;
    }
    this.titleIntro.set(true);
    this.brand.set(true);
    // Opened on the hub: the shell reveals its search field (3.5 s) and only then its main header (4.3 s), in step with it.
    if (this.chrome.heroIntro()?.hold) {
      this.chrome.startHeroIntro(ENTRANCE_SEARCH_K, true, ENTRANCE_BEATS);
      this.reportEntranceClock(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    }
    // Hook for the scene camera: it dollies from depth while this attribute stands (see the handoff note).
    document.documentElement.dataset['kwEntrance'] = 'dolly';
    // The scene's camera dollies from depth (0.8 s, 2.7 s) - started after the first NavigationEnd, or the router's own move retargets it.
    const dolly = (): void => {
      this.introTimers.push(setTimeout(() => void this.camera.flyTo('verse', { from: 'entrance', durationMs: 2700 }), 800));
    };
    if (this.router.navigated) dolly();
    else {
      const sub = this.router.events.subscribe((e) => {
        if (e instanceof NavigationEnd) {
          sub.unsubscribe();
          dolly();
        }
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
    this.armIntroSkip();
    this.introTimers.push(
      setTimeout(() => {
        this.builtUp = true;
        this.maybeFinale();
      }, INTRO_BUILD_MS),
      setTimeout(() => this.startFinale(), INTRO_PLANET_WAIT_MS),
    );
    this.destroyRef.onDestroy(() => {
      this.introTimers.forEach(clearTimeout);
      this.disarmIntroSkip();
      this.chrome.endHeroIntro();
      delete document.documentElement.dataset['kwEntrance'];
    });
  }

  private disarmIntroSkip: () => void = () => undefined;

  /** Any input ends the entrance. It is not consumed: the click or scroll still does what it does. */
  private armIntroSkip(): void {
    const onInput = (e: Event): void => {
      if (e instanceof KeyboardEvent && ['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      this.skipIntro();
    };
    const events = ['pointerdown', 'wheel', 'keydown'];
    const options = { capture: true, passive: true };
    events.forEach((n) => window.addEventListener(n, onInput, options));
    this.disarmIntroSkip = () => events.forEach((n) => window.removeEventListener(n, onInput, options));
  }

  /** Whatever is still on its way (delays included) hurries to its end, then the entrance is over. */
  private skipIntro(): void {
    this.disarmIntroSkip();
    this.introTimers.forEach(clearTimeout);
    this.introTimers = [];
    document.getAnimations().filter(inEntrance).forEach((a) => hurry(a, INTRO_SKIP_MS));
    this.introTimers.push(setTimeout(() => this.endIntro(), INTRO_SKIP_MS));
  }

  private endIntro(): void {
    this.disarmIntroSkip();
    this.brand.set(false);
    this.finale.set(false);
    this.titleIntro.set(false);
    this.chrome.endHeroIntro();
    delete document.documentElement.dataset['kwEntrance'];
    // The page stands: the projector cycle's 5 s clock starts here.
    this.stands.set(true);
  }

  /**
   * G1: the hub draws no planet of its own. It lends the scene its layout — the planet geometry
   * (.brief-world), its three doors and its star map link, measured at the top of the page — so the world's one
   * planet stands exactly here and its pieces under the doors. Measured again when the page
   * stands, on resize and when the font or the doors move; never mid-scroll (the dock flight
   * moves the doors). The scene's live planet reports when it is drawn, which the finale waits for.
   */
  private lendLayout(host: HTMLElement, zone: NgZone): void {
    const measure = (): void => {
      if (this.dock() !== 'top' || window.scrollY > 2) return;
      const world = host.querySelector<HTMLElement>('.brief-world');
      if (!world) return;
      const w = window.innerWidth, y = window.scrollY;
      const doors: Partial<Record<'news' | 'patches' | 'gallery', readonly [number, number, number, number]>> = {};
      for (const d of ['news', 'patches', 'gallery'] as const) {
        const el = host.querySelector<HTMLElement>(`sc-briefing-transmit .pl[data-door="${d}"]`);
        if (el && !el.style.transform) doors[d] = toVwRect(el.getBoundingClientRect(), y, w);
      }
      const map = host.querySelector<HTMLElement>('sc-briefing-beacons .const-l');
      this.camera.setVerseAnchors({ planet: toVwRect(world.getBoundingClientRect(), y, w), doors, ...(map ? { starmap: toVwRect(map.getBoundingClientRect(), y, w) } : {}) });
    };
    afterRenderEffect(() => {
      this.stands();
      this.buildStep();
      // The dock state is read untracked: back at the top its change lands in the scroll's last
      // frame, and measuring there forced a layout of that frame (`scrollY`, the rects). It is
      // measured once the scroll has come to rest instead (below).
      untracked(measure);
    });
    let rest: ReturnType<typeof setTimeout> | null = null;
    const measureAtRest = (): void => {
      if (rest) clearTimeout(rest);
      rest = zone.runOutsideAngular(() =>
        setTimeout(() => {
          rest = null;
          if (scrollingNow()) measureAtRest();
          else measure();
        }, SCROLL_QUIET_MS),
      );
    };
    effect(() => {
      if (this.dock() === 'top') untracked(measureAtRest);
    });
    this.destroyRef.onDestroy(() => {
      if (rest) clearTimeout(rest);
    });
    afterNextRender(() => {
      const timers = [600, 2400, 6000].map((ms) => zone.runOutsideAngular(() => setTimeout(measure, ms)));
      window.addEventListener('resize', measure, { passive: true });
      this.destroyRef.onDestroy(() => {
        timers.forEach(clearTimeout);
        window.removeEventListener('resize', measure);
      });
    });
    effect(() => {
      const s = this.camera.planetState();
      if (s !== 'pending') untracked(() => this.onPlanetSettled());
    });
  }

  /** Planet output: it stands (drawn) or will not come (no WebGL) — the finale may follow. */
  onPlanetSettled(): void {
    this.planetSettled = true;
    this.maybeFinale();
  }

  private maybeFinale(): void {
    if (this.builtUp && this.planetSettled) this.startFinale();
  }

  /** The comet, the constellation, then the first story takes over from the app's name. */
  private startFinale(): void {
    if (this.finale() || !this.titleIntro()) return;
    this.finale.set(true);
    this.introTimers.push(
      setTimeout(() => this.brand.set(false), INTRO_SWITCH_MS),
      setTimeout(() => this.endIntro(), INTRO_FINALE_MS),
    );
  }

  /** Letters of a (translated) title for the cascade. */
  chars(text: string): readonly { readonly c: string; readonly i: number }[] {
    return splitChars(text);
  }

  /** The dock's glide (briefing-dock), set once the stage rendered. */
  private glide: ((dir: number) => boolean) | null = null;

  /** "Mehr im Verse": all the way down — the hub and the footer fill the last viewport. */
  toHub(): void {
    if (this.glide?.(1)) return;
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduce ? 'auto' : 'smooth' });
  }

  openTransmit(item: TransmitItem): void {
    const d = [...this.top(), ...(this.api.digest()?.items ?? [])].find((i) => i.key === item.key);
    if (d) this.openItem(d);
    else this.openDoor(item.door);
  }

  /** The stage search line opens the app search (same path as Ctrl+K). */
  openSearch(): void {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
  }

  /** The active story pill ran out: next story. */
  advance(): void {
    const n = this.stories().length;
    if (n < 2) return;
    this.firstRun.set(false);
    this._index.update((i) => (i + 1) % n);
  }

  /** A pill was pressed: show that story (no navigation) and restart its clock. */
  select(i: number): void {
    if (i < 0 || i >= this.stories().length || i === this.index()) return;
    this.firstRun.set(false);
    this._index.set(i);
  }

  togglePause(): void {
    this.paused.update((p) => !p);
  }

  /** Pill fill finished — only the active pill's fill counts. */
  barEnded(i: number, ev: AnimationEvent): void {
    if (ev.target !== ev.currentTarget || i !== this.index()) return;
    this.advance();
  }

  liveKey(days: number | null): string {
    return liveStatusKey(days);
  }

  nextKey(next: NonNullable<BriefingStatus['next']>): string {
    return nextStatusKey(next);
  }

  retryNews(): void {
    void this.news.refresh(true);
  }

  itemLink(item: VerseDigestItem): VerseItemLink | null {
    return verseItemLink(patchItemUrl(item));
  }

  reload(): void {
    void this.api.loadDigest();
  }

  openItem(item: VerseDigestItem): void {
    void this.api.markSeen([item.key]);
    this.analytics.track('verse:top_open', {
      key: item.key,
      kind: item.kind,
      rank: item.rank,
      pinned: item.pinned,
    });
  }

  openDoor(door: VerseDoor): void {
    this.analytics.track('verse:door_open', { door });
  }
}
