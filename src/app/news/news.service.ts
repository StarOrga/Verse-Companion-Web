import { toErrorKey } from '../core/describe-error';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../environments/environment';
import { AuthService } from '../auth/auth.service';
import { NEWS_FAVORITES_STORAGE_KEY } from '../hq/nachschub/sammlung.model';
import { SammlungService } from '../hq/nachschub/sammlung.service';
import { PatchLineGroup, groupPatchNotes } from './patch-notes';
import { BuildVerdict, buildSaved, buildStream, buildVerdict, pickStage } from './news-stage';
import { toNewsImageUrl } from './news-image-variants';

export type NewsChannel = 'comm-link' | 'spectrum' | 'status' | 'patch' | 'youtube';
export type StatusLevel = 'operational' | 'degraded' | 'partial_outage' | 'major_outage' | 'maintenance' | 'unknown';

export interface VerseNewsItem {
  id: string;
  title: string;
  url: string;
  publishedAt: string;
  channel: NewsChannel;
  summary?: string;
  thumbnail?: string;
  images?: string[];
  category?: string;
  source: 'comm-link' | 'patch-notes' | 'spectrum' | 'youtube' | 'status';
  /** Free items the post hands out (fetch-verse-news reward-signal.ts, feedback #461); absent = none named. */
  reward?: 'ingame' | 'account' | 'both';
  /** First and last day (`YYYY-MM-DD`, UTC) the reward can be collected, when the post names them (reward-window.ts, feedback #535). */
  rewardWindow?: { readonly start: string; readonly end: string };
}

export interface VerseStatusComponent {
  name: string;
  status: StatusLevel;
}

export interface VerseStatus {
  overall: StatusLevel;
  label: string;
  components: VerseStatusComponent[];
  updatedAt: string;
}

/** Severity order for comparing two status levels (higher = worse). */
const STATUS_PRIORITY: Record<StatusLevel, number> = {
  unknown: -1,
  operational: 0,
  maintenance: 1,
  degraded: 2,
  partial_outage: 3,
  major_outage: 4,
};

/**
 * Playability-aware headline status. RSI's Statuspage overall indicator only
 * reflects declared incidents and stays "operational" during a scheduled
 * Persistent Universe maintenance — which would wrongly read as "Playable"
 * (feedback 740d31cb). The headline chip is about whether the game can be
 * played, so escalate it to at least the Persistent Universe component's level.
 * Other services' maintenance (website, platform) does not flip the headline;
 * it stays visible in the per-service drill-down.
 */
export function effectivePlayability(st: VerseStatus): StatusLevel {
  const pu = st.components.find((c) => /persistent universe/i.test(c.name));
  if (!pu) return st.overall;
  return STATUS_PRIORITY[pu.status] > STATUS_PRIORITY[st.overall] ? pu.status : st.overall;
}

/** A LIVE deployment RSI has scheduled on its status site (fetch-verse-news, feedback #317). */
export interface ScheduledDeployment {
  title: string;
  /** Planned start of the window (ISO). */
  at: string;
  /** The status-site page announcing it. */
  url: string;
}

export interface VerseFeed {
  status: VerseStatus | null;
  /** Absent on a feed from before the function carried it. */
  deployment?: ScheduledDeployment | null;
  news: VerseNewsItem[];
  fetchedAt: string;
}

/** Background refresh cadence for the feed. */
const POLL_INTERVAL_MS = 5 * 60 * 1000;
export { NEWS_FAVORITES_STORAGE_KEY };

/**
 * Retention window for VIDEOS in Verse News (feedback e7082310): only today,
 * this week and this month are kept. The rule is enforced server-side — the
 * ingest neither serves nor caches older clips and deletes their cached
 * thumbnails — and re-applied here on every payload, because the service
 * worker serves the feed from cache when offline and that copy can be far
 * older than the window (its thumbnails are already gone from storage).
 *
 * Rolling 31 days, mirroring supabase/functions/fetch-verse-news/video-retention.ts
 * — keep the two in sync.
 */
export const VIDEO_RETENTION_DAYS = 31;

@Injectable({ providedIn: 'root' })
export class NewsService {
  private readonly http = inject(HttpClient);
  private readonly sammlung = inject(SammlungService);
  private readonly auth = inject(AuthService);
  private readonly endpoint = `${environment.supabase.url}/functions/v1/fetch-verse-news`;

  constructor() {
    // The Sammlung loads with the first signed-in user; it also copies the old local bookmarks once (W1.4).
    effect(() => {
      if (this.auth.user()) void this.sammlung.load();
    });
  }

  readonly feed = signal<VerseFeed | null>(null);
  readonly loading = signal(false);
  /** i18n key, never raw text. */
  readonly error = signal<string | null>(null);

  // Collected ("gesammelt") article ids: the account's Sammlung (user_news_collected). The old localStorage bookmarks
  // are copied into it once on the next visit (SammlungService.copyLocalNewsBookmarks).
  readonly favoriteIds = computed<ReadonlySet<string>>(() => this.sammlung.news());
  // When true, the stream shows only saved items (overrides channel filters).
  readonly favoritesOnly = signal(false);

  /**
   * Patch notes grouped by main patch line, newest line first (44e90e30).
   * Derived from the titles, so a brand-new line (4.10, 5.0, …) groups itself.
   */
  readonly patchLines = computed<PatchLineGroup[]>(() => groupPatchNotes(this.feed()?.news ?? []));

  /** How many patch notes the feed carries — the count on the patch board. */
  readonly patchCount = computed(
    () => this.feed()?.news.filter((n) => n.channel === 'patch').length ?? 0,
  );

  /**
   * The one item on the stage (2026-08-20 rethink, design Ⓐ).
   *
   * Scored over the WHOLE editorial pool rather than taken from a time bucket:
   * the old page defined its hero as "first item of Today" and therefore had no
   * hero at all on any day without a fresh article — which, measured in
   * production, was the normal case. See `news-stage.ts`.
   */
  readonly stage = computed<VerseNewsItem | null>(
    () => pickStage(this.feed()?.news ?? [], Date.now()),
  );

  /**
   * The unfiltered half of the toggle: everything editorial except the item
   * already on the stage (which is on screen right above, in full bleed) and
   * except the patch notes, which have their own page.
   */
  private readonly streamAll = computed<VerseNewsItem[]>(
    () => buildStream(this.feed()?.news ?? [], this.stage()),
  );

  /**
   * The saved half of the toggle — every saved editorial item, the staged one
   * included (feedback eda0e19b).
   *
   * Each half is counted against the list that half actually renders, which is
   * the invariant that matters: a badge never promises an item its list cannot
   * show. Scoping the saved half by the stage instead was what made "Gemerkt"
   * read 0 while the hero's star was lit.
   */
  private readonly savedAll = computed<VerseNewsItem[]>(
    () => buildSaved(this.feed()?.news ?? [], this.favoriteIds()),
  );

  /** Everything in the stream — the left half of the toggle. */
  readonly streamCount = computed(() => this.streamAll().length);

  /** How many items are saved — the right half of the toggle. */
  readonly favoriteCount = computed(() => this.savedAll().length);

  /**
   * What the list below the toggle renders: the flat, reverse-chronological
   * stream, or the saved slice when the saved half is active.
   */
  readonly stream = computed<VerseNewsItem[]>(
    () => (this.favoritesOnly() ? this.savedAll() : this.streamAll()),
  );

  /** Which build is live, and when the next one is due — the verdict card. */
  readonly verdict = computed<BuildVerdict>(() => buildVerdict(this.patchLines(), Date.now()));

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private visibilityListener: (() => void) | null = null;
  private refreshSeq = 0;
  private inFlight: Promise<void> | null = null;

  /**
   * Load the feed. Concurrent callers share one request: since the playability
   * chip moved into the app header (feedback #79) there are two independent
   * consumers of this feed, and on a cold start of /news both ask for it in the
   * same tick. Coalescing keeps that a single fetch — the second caller still
   * gets a promise that resolves when the data is in.
   */
  refresh(silent = false): Promise<void> {
    if (this.inFlight) return this.inFlight;
    const run = this.fetchFeed(silent);
    this.inFlight = run;
    return run.finally(() => {
      if (this.inFlight === run) this.inFlight = null;
    });
  }

  private async fetchFeed(silent: boolean): Promise<void> {
    const seq = ++this.refreshSeq;
    if (!silent) this.loading.set(true);
    this.error.set(null);
    try {
      const data = await firstValueFrom(this.http.get<VerseFeed>(this.endpoint).pipe(timeout(20_000)));
      if (seq !== this.refreshSeq) return;
      // Drop videos that fell out of the retention window before anything sees
      // them, so counts, buckets, the rail and deep-links all agree (e7082310).
      this.feed.set({ ...data, news: pruneExpiredVideos(data?.news ?? []).map(withWorkerImages) });
    } catch (err) {
      if (seq !== this.refreshSeq) return;
      this.error.set(toErrorKey('news', 'feed', err));
    } finally {
      if (seq === this.refreshSeq) this.loading.set(false);
    }
  }

  /** Look up a feed item by id (deep-link / share target). */
  itemById(id: string): VerseNewsItem | undefined {
    return this.feed()?.news.find((n) => n.id === id);
  }

  isFavorite(id: string): boolean {
    return this.favoriteIds().has(id);
  }

  /** Toggle "Sammeln" for an article; it lives in the account's Sammlung. */
  toggleFavorite(id: string): void {
    // The Sammlung updates its set at once and reverts when the write fails.
    void (this.favoriteIds().has(id) ? this.sammlung.uncollectNews(id) : this.sammlung.collectNews(id));
    // Leaving the collected view empty would strand the user on a blank stream.
    if (this.favoritesOnly() && this.favoriteIds().size === 0) this.favoritesOnly.set(false);
  }

  /**
   * Switch the stream between "everything" and "saved only".
   *
   * Set, not toggled: the stream header is a segmented control that STATES
   * which half is active, so pressing the active half again must be a no-op —
   * a toggle there would flip it and contradict its own `aria-pressed`.
   */
  setFavoritesOnly(only: boolean): void {
    this.favoritesOnly.set(only);
  }

  startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        this.refresh(true);
      }
    }, POLL_INTERVAL_MS);
    if (typeof document !== 'undefined') {
      this.visibilityListener = () => {
        if (document.visibilityState === 'visible') this.refresh(true);
      };
      document.addEventListener('visibilitychange', this.visibilityListener);
    }
  }

  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.visibilityListener && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
  }
}

/**
 * Remove videos older than the retention window (e7082310). Non-video news is
 * deliberately untouched — the window is a video-storage rule, not a feed rule.
 * A video with an unparseable date is dropped: it is undatable, so the server
 * cannot have kept its thumbnail either.
 */
/**
 * Legacy Supabase `news-images` urls (rows cached before the R2 move, or an
 * old feed replayed by the service worker) read through the assets Worker
 * instead, so no thumbnail view costs Supabase egress any more.
 */
export function withWorkerImages(item: VerseNewsItem): VerseNewsItem {
  if (!item.images?.length && !item.thumbnail) return item;
  return {
    ...item,
    images: item.images?.map(toNewsImageUrl),
    thumbnail: item.thumbnail ? toNewsImageUrl(item.thumbnail) : item.thumbnail,
  };
}

export function pruneExpiredVideos(news: VerseNewsItem[], now = Date.now()): VerseNewsItem[] {
  const cutoff = now - VIDEO_RETENTION_DAYS * 24 * 60 * 60 * 1000;
  return news.filter((n) => {
    if (n.channel !== 'youtube') return true;
    const t = Date.parse(n.publishedAt);
    return Number.isFinite(t) && t >= cutoff;
  });
}

