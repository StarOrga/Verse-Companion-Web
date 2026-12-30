import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { NewsService, type VerseNewsItem } from '../../../news/news.service';
import { relativeTime } from '../../../news/relative-time';
import type { VerseDigestItem, VerseDoor } from '../../data/verse.models';
import { verseItemLink } from '../verse-item-link';
import { AccordionIntent } from './briefing-accordion';
import { StabilityChipComponent } from '../../../news/stability-chip.component';
import { HUB_NEWS, HubChannel, HubEntry, commLinkId, hubEntries } from './briefing-hub';
import { ScActionDirective } from '../../../shared/action/sc-action.directive';
import { eventTags, newsTags, type NewsTag } from '../../../news/news-tags';
import { daysUntil, type VerseEvent } from '../../../news/news-events';
import { VerseEventsService } from '../../../news/verse-events.service';
import { AuthService } from '../../../auth/auth.service';
import { AnalyticsService } from '../../../core/analytics.service';
import { ScPatchPipe } from '../../../core/patch-label';
import { RewardBadgeComponent } from '../../../news/reward-badge.component';

/** The mosaic's six slots under the gallery feature: one 2×2, one 2×1, four small; newer = bigger. */
export const MOSAIC_SLOTS = ['m1', 'm2', 's1', 's2', 's3', 's4'] as const;

/**
 * The hub below the stage, "one cinematic picture": the big stage planet
 * scrolled down behind three box-less columns — News | Patches | Galerie.
 * Every column opens with a real-anchor head (mini planet + area word +
 * chevron) and one feature of identical size, followed by three fixed rows,
 * so all three columns end on one line:
 *
 * - News: an accordion, the newest entry open, hover intent in TS
 *   ({@link AccordionIntent}); leaving the list keeps the open entry. The
 *   running and next events and the reward posts still in their run are sorted
 *   in among the posts ({@link hubEntries}, feedback #466, #535).
 * - Patches: the LIVE patch's RSI image with its stability chip, then the fixed
 *   Hotfix / PTU / Evocati slots, each with its own chip (Evocati none) and the
 *   same wording ("gerade keiner im Lauf" when quiet).
 * - Galerie: the newest image, then a dense mosaic of up to six (only filled tiles).
 */
@Component({
  selector: 'sc-briefing-hub',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScPatchPipe, NgTemplateOutlet, StabilityChipComponent, ScActionDirective, RewardBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './briefing-hub.component.html',
  styleUrl: './briefing-hub.component.scss',
  host: { '[class.incoming]': 'incoming()' },
})
export class BriefingHubComponent {
  readonly news = input<readonly VerseNewsItem[]>([]);
  readonly newsLoading = input(false);
  readonly newsError = input<string | null>(null);
  readonly live = input<HubChannel | null>(null);
  readonly liveDays = input<number | null>(null);
  /** The Patches feature image's fallback chain, best first (briefing-hub.ts `patchImages`, feedback #501). */
  readonly patchImages = input<readonly string[]>([]);
  readonly channels = input<readonly HubChannel[]>([]);
  readonly gallery = input<readonly VerseDigestItem[]>([]);
  /** The stage planets are still on their way into the heads (briefing-dock): the heads' own planet and word wait. */
  readonly incoming = input(false);

  readonly retryNews = output<void>();
  readonly openItem = output<VerseDigestItem>();
  readonly openDoor = output<VerseDoor>();

  readonly acc = new AccordionIntent(0);
  readonly slots = MOSAIC_SLOTS;
  private readonly translate = inject(TranslateService);

  /** Image URLs that failed to load: the next candidate takes their place. */
  private readonly broken = signal<ReadonlySet<string>>(new Set());
  /** More candidates than slots (see HUB_GALLERY): every shown tile is a real, linkable, loading picture. */
  private readonly candidates = computed(() => this.gallery().filter((g) => !this.broken().has(g.image ?? '') && !!verseItemLink(g.url)));
  /** The first candidate that has not failed to load: a broken link hands over to the next one. */
  readonly patchImage = computed(() => this.patchImages().find((u) => !this.broken().has(u)) ?? null);
  readonly galleryMain = computed(() => this.candidates()[0] ?? null);
  /** Only filled slots; fewer pictures → fewer tiles (the grid adapts via data-n), never an empty one. */
  readonly mosaic = computed(() =>
    this.candidates().slice(1, 1 + MOSAIC_SLOTS.length).map((item, i) => ({ slot: MOSAIC_SLOTS[i], item })));

  private readonly eventsSvc = inject(VerseEventsService);
  private readonly newsSvc = inject(NewsService);
  /** The whole feed: `news` holds only the newest few, a running reward or an event's own post may be weeks old. */
  private readonly pool = computed<readonly VerseNewsItem[]>(() => this.newsSvc.feed()?.news ?? this.news());
  private readonly auth = inject(AuthService);
  private readonly analytics = inject(AnalyticsService);

  /** The news rows with the in-game events sorted in (feedback #466); `Date.now()` is read again whenever either list changes. */
  readonly entries = computed<HubEntry[]>(() => {
    const now = Date.now();
    return hubEntries(this.news(), this.eventsSvc.teaser(now), now, HUB_NEWS, this.pool());
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.acc.destroy());
    // The event timeline is readable for signed-in readers only (RLS); signed out the list stays news only.
    effect(() => {
      if (this.auth.user()) void this.eventsSvc.load();
    });
  }

  /** "Ingame" and / or "Belohnung" of an event, joined with the posts of the feed that name it (feedback #535). */
  tagsOfEvent(e: VerseEvent): readonly NewsTag[] {
    return eventTags(e, this.pool());
  }

  /** An event's picture: the timeline's, else (none known, or it failed to load) the one of its post in the feed. */
  eventImage(e: VerseEvent): string | null {
    const id = commLinkId(e.url);
    const post = id ? this.pool().find((n) => commLinkId(n.url ?? '') === id) : undefined;
    return [e.image?.url, post?.thumbnail].find((u) => !!u && !this.broken().has(u)) ?? null;
  }

  /** "Läuft · bis 2. Jan." / "Ab 4. Feb. · in 53 Tagen" — the same wording as the events teaser. */
  eventWhen(e: Extract<HubEntry, { kind: 'event' }>): string {
    const t = (k: string, p?: object): string => this.translate.instant(k, p);
    const now = Date.now();
    if (e.phase === 'running') return this.runsUntil(e.event.end);
    const n = daysUntil(e.event.start, now);
    return t(n === 1 ? 'news.events.startsTomorrow' : 'news.events.startsIn', { date: this.day(e.event.start), n });
  }

  /** "Läuft · bis 2. Jan." / "Läuft · endet heute" — a running event, or a reward post still in its run (feedback #535). */
  runsUntil(end: string): string {
    return daysUntil(end, Date.now()) <= 0
      ? this.translate.instant('news.events.endsToday')
      : this.translate.instant('news.events.runningUntil', { date: this.day(end) });
  }

  eventOpened(phase: 'running' | 'upcoming'): void {
    this.analytics.track('news:event_open', { surface: 'hub', phase, target: 'post' });
  }

  private day(iso: string): string {
    const t = Date.parse(`${iso}T00:00:00Z`);
    if (!Number.isFinite(t)) return iso;
    return new Intl.DateTimeFormat(this.translate.getCurrentLang() || 'en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(t);
  }

  ago(iso: string): string {
    return relativeTime(iso, Date.now(), (k, p) => this.translate.instant(k, p));
  }

  /** A gallery picture failed to load: drop it so the next candidate fills its tile. */
  imgFailed(url: string | null): void {
    if (!url) return;
    this.broken.update((b) => new Set(b).add(url));
  }

  /** The tags of a news row — the one helper every news surface uses (feedback #462, #535). */
  readonly tagsOf = newsTags;

  link(item: VerseDigestItem): ReturnType<typeof verseItemLink> {
    return verseItemLink(item.url);
  }

  sinceKey(days: number): string {
    return days <= 0 ? 'verse.hub.liveSinceToday' : days === 1 ? 'verse.hub.liveSinceOne' : 'verse.hub.liveSince';
  }

  /** Focus left the accordion: like the pointer leaving, the open entry stays. */
  accFocusOut(ev: FocusEvent): void {
    const next = ev.relatedTarget as Node | null;
    if (!next || !(ev.currentTarget as HTMLElement).contains(next)) this.acc.leave();
  }
}
