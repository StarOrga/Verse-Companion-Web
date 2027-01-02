import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { legacyStorageKey } from './storage-keys';

/**
 * Browser-storage consent (issue #130, extended for analytics in #139).
 *
 * The app sets no cookies — it uses localStorage in three categories:
 *  - `essential`: required for the app to function. Auth session (`sc.auth`),
 *    language and region (`sc.lang`, `sc.region`, each with its `.former` marker), the composer's Enter-key mapping
 *    (`sc.composer.sendOnEnter`, see `ComposerPrefsService`), the
 *    β choices (`sc.beta`, see `BetaService` — a deliberate UI
 *    preference, no tracking), and the consent decision itself (`sc.consent`).
 *    Not configurable — without these, login, language selection and a
 *    deliberately chosen keyboard mapping or UI version break.
 *  - `preferences`: convenience state (news channel filter, saved articles,
 *    favorited upcoming ships and their seen-baseline, admin UI defaults, the
 *    recently opened pages of the search, the "what's new" reveal's last-seen
 *    mark per area).
 *    Opt-in: nothing in this category is written until the user allows it;
 *    declining purges what exists. Composer drafts used to live here and no
 *    longer do — unsent text is the user's own content, so it is stored on the
 *    account instead (`FeedbackDraftService`) and never gated.
 *  - `statistics`: anonymous product analytics (PostHog, EU region). Opt-in:
 *    no analytics library is loaded and no event is sent until the user
 *    allows it; declining purges PostHog's own localStorage state.
 *
 * The decision is stored in localStorage itself — persisting the consent
 * choice is universally treated as strictly necessary.
 */
export type ConsentCategory = 'essential' | 'preferences' | 'statistics';

interface ConsentState {
  preferences: boolean;
  statistics: boolean;
  decidedAt: string;
}

const CONSENT_KEY = 'sc.consent';

// Keys purged when preference storage is declined. Every key written behind the preferences consent
// belongs here; scripts/consent-keys.test.mjs reads the write sites and fails on a missing one.
//
// The two `*.draft` keys are legacy: composer drafts moved onto the account
// (`public.feedback_drafts`, migration 20260729120000) and are no longer written
// here at all. `FeedbackDraftService` imports and removes them on first load;
// they stay listed so a decline also clears the copy of anyone who has not
// opened the feedback panel since.
// The product-prefixed keys are listed by their new name; `legacyStorageKey` adds the pre-rename
// `sc-companion.*` twin so a decline clears both, whether or not the key was migrated yet.
const PREFIXED_PREFERENCE_KEYS = [
  'verse-companion.news.channels',
  'verse-companion.news.favorites',
  'verse-companion.news.watched',
  'verse-companion.upcoming.favorites',
  'verse-companion.upcoming.baseline',
  'verse-companion.patch-ships.seen',
  'verse-companion.events-notice.dismissed',
] as const;

const PREFERENCE_KEYS = [
  ...PREFIXED_PREFERENCE_KEYS,
  ...PREFIXED_PREFERENCE_KEYS.map((k) => legacyStorageKey(k) as string),
  'sc-telemetry-product',
  'sc.adminFeedback.draft',
  'sc.adminFeedback.lastSeenDelivered',
  // Retired by the 2026-09-04 rethink and no longer written: the view
  // switch, the run's tick-off map and its two lenses. Listed so a decline
  // clears them for anyone who never opens the panel again;
  // `AdminFeedbackComponent` also drops them on load.
  'sc.adminFeedback.view',
  'sc.adminFeedback.handled',
  'sc.adminFeedback.workflowScope',
  'sc.adminFeedback.workflowKind',
  'sc.userFeedback.draft',
  // What the reader searched for.
  'sc.codex.recentSearches',
  // Which ships the reader opened (codex/recent-ships.ts).
  'sc.codex.recentShips',
  // What the reader opened: search ranking and "Zuletzt geöffnet" (search-signals, search-recent-rows).
  'sc.search.recentOpened',
  'sc.search.recentRows',
  // The "what's new" reveal's last-seen mark per area (shared/new-reveal/new-seen.store.ts, #508).
  'sc.reveal.seen.gallery',
  'sc.reveal.seen.patches',
  'sc.reveal.seen.news',
  // News opened from the Merkliste and the page kinds whose slow first entry has played.
  'sc.merkliste.newsRead',
  'sc.entry.seen',
  // The signed-out start page: which benefits it has shown, and that somebody signed in here before.
  'sc.landing.perksSeen',
  'sc.landing.member',
] as const;

// PostHog namespaces its localStorage entries `ph_<projectKey>_*`, so the exact
// key depends on the project key. Purge by prefix instead of an exact list.
const STATISTICS_KEY_PREFIX = 'ph_';

/**
 * localStorage for a `preferences` write, null without that consent. For code that must not inject
 * a service; a pure list helper handed null keeps its list for this session only.
 */
export function preferenceStorage(): Storage | null {
  if (readState()?.preferences !== true) return null;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

@Injectable({ providedIn: 'root' })
export class ConsentService {
  private readonly state = signal<ConsentState | null>(readState());

  /** True once the user made an explicit choice (banner answered / settings). */
  readonly decided = computed(() => this.state() !== null);

  /**
   * May preference-category state be written? Opt-in: false until the user
   * explicitly allows it (an undecided first visit does not persist filters
   * or favorites — the session still works, the state is just not saved).
   */
  readonly preferencesAllowed = computed(() => this.state()?.preferences ?? false);

  /**
   * May anonymous analytics be collected? Opt-in and independent of
   * `preferences`: false until explicitly allowed, and false for anyone who
   * decided before this category existed (their stored state has no
   * `statistics` field — see `readState`).
   */
  readonly statisticsAllowed = computed(() => this.state()?.statistics ?? false);

  constructor() {
    if (typeof window === 'undefined') return;
    // The decision holds for the browser, not for the tab it was made in. A tab that never hears of a decline
    // keeps sending and writes back what the other one purged. `key` is null when the whole storage was cleared.
    const onStorage = (e: StorageEvent) => {
      if (e.storageArea !== null && e.storageArea !== localStorage) return;
      if (e.key !== CONSENT_KEY && e.key !== null) return;
      this.state.set(readState());
      this.purgeDeclined();
    };
    window.addEventListener('storage', onStorage);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('storage', onStorage));
  }

  /** Banner: accept all categories. */
  acceptAll(): void {
    this.set({ preferences: true, statistics: true });
  }

  /** Banner: essential only. */
  essentialOnly(): void {
    this.set({ preferences: false, statistics: false });
  }

  /** Settings toggle. Declining purges already-stored preference keys. */
  setPreferences(allowed: boolean): void {
    this.set({ preferences: allowed });
  }

  /** Settings toggle. Declining purges PostHog's stored analytics state. */
  setStatistics(allowed: boolean): void {
    this.set({ statistics: allowed });
  }

  /**
   * Applies a partial decision on top of the current one. An undecided visitor
   * toggling a single category implicitly declines the categories they did not
   * touch — opt-in means absence of consent is a "no".
   */
  private set(patch: Partial<Omit<ConsentState, 'decidedAt'>>): void {
    const current = this.state();
    const next: ConsentState = {
      preferences: patch.preferences ?? current?.preferences ?? false,
      statistics: patch.statistics ?? current?.statistics ?? false,
      decidedAt: new Date().toISOString(),
    };
    this.state.set(next);
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(next));
    } catch {
      /* private mode / quota — the in-memory signal still applies this session */
    }
    this.purgeDeclined();
  }

  private purgeDeclined(): void {
    if (!this.preferencesAllowed()) purgePreferenceKeys();
    if (!this.statisticsAllowed()) purgeStatisticsKeys();
  }
}

function readState(): ConsentState | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ConsentState>;
    if (typeof parsed?.preferences !== 'boolean') return null;
    return {
      preferences: parsed.preferences,
      // Absent for anyone who decided before the statistics category existed.
      // Re-asking would be more correct than assuming, but assuming "no" is the
      // safe direction: they simply stay opted out until they opt in.
      statistics: typeof parsed.statistics === 'boolean' ? parsed.statistics : false,
      decidedAt: parsed.decidedAt ?? '',
    };
  } catch {
    return null;
  }
}

function purgePreferenceKeys(): void {
  if (typeof localStorage === 'undefined') return;
  for (const key of PREFERENCE_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

/** Removes everything PostHog stored in this browser (its own opt-out flag, `__ph_opt_in_out_*`, stays). */
export function purgeStatisticsKeys(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const stale = Object.keys(localStorage).filter((k) => k.startsWith(STATISTICS_KEY_PREFIX));
    for (const key of stale) localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}
