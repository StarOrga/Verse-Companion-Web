import { ChangeDetectionStrategy, Component, DestroyRef, NgZone, computed, effect, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from '../auth/auth.service';
import { ScActionDirective } from '../shared/action/sc-action.directive';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { daysUntil, eventPhase, type VerseEvent } from './news-events';
import { VerseEventsService } from './verse-events.service';
import type { VerseNewsItem } from './news.service';
import { eventReward, type RewardKind } from './news-rewards';
import { RewardBadgeComponent } from './reward-badge.component';

/** Where the teaser stands — also the analytics `surface`. */
export type EventsTeaserVariant = 'news_top' | 'news_bottom' | 'hub';

interface TeaserRow {
  readonly event: VerseEvent;
  readonly phase: 'running' | 'upcoming';
  /** i18n key + params of the "when" line. */
  readonly whenKey: string;
  readonly whenParams: Record<string, string | number>;
  readonly kindKey: string;
  /** Upcoming: whole days until the start (the card's countdown), null while running. */
  readonly days: number | null;
  /** Free items the event hands out (feedback #461), null when none is known. */
  readonly reward: RewardKind | null;
}

/**
 * In-game events teaser (feedback #389), one component for three places:
 *
 * - `news_top`    above the Verse News stream: what runs now, plus the next one;
 * - `news_bottom` below the stream: the upcoming calendar;
 * - `hub`         in the Verse hub under the three columns: now + next.
 *
 * Data: the event timeline `sc_events` ({@link VerseEventsService}). The head
 * is a real anchor to the stream's Events category (`/verse/news?filter=events`);
 * an event row is a real anchor to its RSI comm-link, or plain text while the
 * timeline knows none. Nothing to show → the teaser renders nothing; a failed
 * load shows its error with a retry.
 */
@Component({
  selector: 'sc-events-teaser',
  standalone: true,
  imports: [RouterLink, TranslatePipe, ScActionDirective, ScTooltipDirective, NgTemplateOutlet, RewardBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[attr.data-variant]': 'variant()', '[class.empty]': '!visible()' },
  template: `
    @if (svc.error() && !svc.loaded() && auth.user()) {
      <div class="ev-state" role="alert">
        <span>{{ 'news.events.error' | translate }}</span>
        <button type="button" scAction tier="secondary" [busy]="svc.loading()" (click)="retry()">{{ 'errors.retry' | translate }}</button>
      </div>
    } @else if (rows().length) {
      <section class="ev" [attr.aria-label]="'news.events.aria' | translate">
        <h2 class="ev-h">
          <a class="ev-head" routerLink="/verse/news" [queryParams]="{ filter: 'events' }">
            <span class="ev-dot" aria-hidden="true"></span>
            <span>{{ (variant() === 'news_bottom' ? 'news.events.upcomingTitle' : 'news.events.title') | translate }}</span>
            <span class="ev-all">{{ 'news.events.allPosts' | translate }} →</span>
          </a>
        </h2>
        <ul class="ev-list">
          @for (r of rows(); track r.event.id) {
            <li class="ev-i" [attr.data-phase]="r.phase" [class.reward]="!!r.reward" [class.with-img]="!!r.event.image" [class.with-media]="!!r.event.image || r.phase === 'upcoming'" [attr.data-img]="r.event.image?.kind ?? null">
              @if (r.phase === 'upcoming') {
                <!-- ds-new: "coming soon" marker for an event that has not started; the running card has its pulsing dot. -->
                <span class="ev-soon" aria-hidden="true"><i class="ev-soon-ico"></i>{{ 'news.events.soon' | translate }}</span>
              }
              @if (r.event.image; as img) {
                <!-- The official RSI picture opens full size in its own tab: a schedule is read up close, not in a tile. -->
                <a class="ev-img" [href]="img.url" target="_blank" rel="noopener noreferrer"
                   [attr.aria-label]="'news.events.imageOpen' | translate: { name: r.event.name }"
                   [scTooltip]="'news.events.imageOpen' | translate: { name: r.event.name }" scTooltipTier="label"
                   (click)="opened(r, 'image')" (auxclick)="opened(r, 'image')">
                  <img [src]="img.url" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                </a>
              } @else if (r.phase === 'upcoming' && r.days !== null) {
                <!-- ds-new: placeholder art for an upcoming event without an official picture: a countdown over an orbit, the same 16:9 as a picture so the row stays even. -->
                <div class="ev-art" role="img"
                     [attr.aria-label]="(r.days === 1 ? 'news.events.startsTomorrow' : 'news.events.countdownAria') | translate: { n: r.days, date: r.whenParams['date'] }">
                  <span class="ev-art-orbit" aria-hidden="true"></span>
                  <span class="ev-count" aria-hidden="true">
                    <b class="ev-count-n">{{ r.days }}</b>
                    <span class="ev-count-u">{{ (r.days === 1 ? 'news.events.countdownDay' : 'news.events.countdownDays') | translate }}</span>
                  </span>
                </div>
              }
              @if (r.event.url) {
                <a class="ev-a" [href]="r.event.url" target="_blank" rel="noopener noreferrer"
                   (click)="opened(r, 'post')" (auxclick)="opened(r, 'post')">
                  <ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: r }" />
                </a>
              } @else {
                <div class="ev-a static">
                  <ng-container [ngTemplateOutlet]="body" [ngTemplateOutletContext]="{ $implicit: r }" />
                </div>
              }
            </li>
          }
        </ul>
      </section>
    }

    <ng-template #body let-r>
      <span class="ev-when">
        @if (r.phase === 'running') { <i class="ev-live" aria-hidden="true"></i> }
        {{ r.whenKey | translate: r.whenParams }}
        @if (r.event.dateStatus === 'estimated') { <span class="ev-est">· {{ 'news.events.estimated' | translate }}</span> }
      </span>
      <span class="ev-name">{{ r.event.name }}</span>
      @if (r.reward) { <span class="ev-reward"><sc-reward-badge [kind]="r.reward" [focusable]="false" /></span> }
      <span class="ev-kind">
        {{ r.kindKey | translate }}
        @if (r.event.freeFly && r.event.kind !== 'free-fly') { · {{ 'news.events.kind.free-fly' | translate }} }
      </span>
      @if (variant() === 'news_bottom' && summaryOf(r.event); as s) { <span class="ev-sum">{{ s }}</span> }
    </ng-template>
  `,
  styles: [`
    :host { display: block; }
    :host(.empty) { display: none; }
    .ev { display: flex; flex-direction: column; gap: 10px; }
    .ev-h { margin: 0; font: inherit; }
    .ev-head {
      display: inline-flex; align-items: center; gap: 10px; min-height: 44px;
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.18em; text-transform: uppercase; color: var(--sc-fg-0); text-decoration: none;
    }
    .ev-head:hover .ev-all, .ev-head:focus-visible .ev-all { color: var(--sc-accent); }
    .ev-head:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); border-radius: 8px; }
    .ev-all { color: var(--sc-fg-2); letter-spacing: 0.06em; text-transform: none; font-family: inherit; }
    .ev-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--sc-accent); box-shadow: 0 0 8px color-mix(in srgb, var(--sc-accent) 60%, transparent); }
    .ev-list {
      list-style: none; margin: 0; padding: 0;
      display: grid; gap: var(--news-gap, 12px); align-items: start; /* cards size by content, a text-only event is not stretched to its picture neighbour */
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 240px), 1fr));
    }
    .ev-i { min-width: 0; }
    .ev-a {
      display: flex; flex-direction: column; gap: 4px; height: 100%; box-sizing: border-box;
      padding: 12px 14px; min-height: 44px;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 55%, transparent);
      color: var(--sc-fg-0); text-decoration: none;
      transition: border-color 0.18s, background-color 0.18s;
    }
    a.ev-a:hover { border-color: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); }
    a.ev-a:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring); }
    .ev-i[data-phase='running'] .ev-a { border-color: color-mix(in srgb, var(--sc-accent) 40%, var(--sc-border)); }
    .ev-when {
      display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap;
      font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2);
    }
    .ev-i[data-phase='running'] .ev-when { color: var(--sc-accent); }
    .ev-live { width: 7px; height: 7px; border-radius: 50%; background: currentColor; animation: ev-pulse 2.4s ease-in-out infinite; }
    .ev-est { color: var(--sc-fg-2); }
    .ev-name { font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
    .ev-reward { display: flex; }
    /* An event that hands out free items is the one not to miss: its frame takes the reward colour (ds-new: reward marker). */
    .ev-i.reward:not(.with-media) .ev-a, .ev-i.reward.with-media { border-color: color-mix(in srgb, var(--sc-success) 45%, var(--sc-border)); }
    .ev-kind { font-size: max(0.72rem, var(--sc-fs-floor)); color: var(--sc-fg-2); }
    .ev-sum {
      font-size: max(0.78rem, var(--sc-fs-floor)); color: var(--sc-fg-1); line-height: 1.45;
    }
    /* An event with its official RSI picture: picture and text share one frame, the frame carries the border. */
    .ev-i.with-media {
      position: relative;
      display: flex; flex-direction: column; overflow: hidden;
      border: 1px solid var(--sc-border); border-radius: 8px;
      background: color-mix(in srgb, var(--sc-bg-1) 55%, transparent);
      transition: border-color 0.18s;
    }
    .ev-i.with-media[data-phase='running'] { border-color: color-mix(in srgb, var(--sc-accent) 40%, var(--sc-border)); }
    .ev-i.with-media:has(a:hover) { border-color: color-mix(in srgb, var(--sc-accent) 55%, var(--sc-border)); }
    .ev-i.with-media .ev-a { border: 0; border-radius: 0; background: transparent; flex: 1 1 auto; }
    .ev-img { display: block; line-height: 0; background: var(--sc-bg-0); }
    .ev-img:focus-visible, .ev-i.with-media a.ev-a:focus-visible { outline: 1px solid transparent; box-shadow: var(--sc-focus-ring-inset); }
    .ev-img img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; }
    /* A schedule is a dated plan: shown whole, across the full row, so its dates stay legible. */
    .ev-i[data-img='schedule'] { grid-column: 1 / -1; }
    .ev-i[data-img='schedule'] .ev-img img { object-fit: contain; }
    @media (min-width: 760px) {
      .ev-i[data-img='schedule'] { flex-direction: row; }
      .ev-i[data-img='schedule'] .ev-img { flex: 0 0 min(62%, 760px); }
    }
    /* Upcoming: a "coming soon" tag over the picture / art, so the card reads as future at a glance. */
    .ev-soon {
      position: absolute; top: 8px; left: 8px; z-index: 1; pointer-events: none;
      display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px;
      border: 1px solid color-mix(in srgb, var(--sc-accent) 55%, transparent); border-radius: 999px;
      background: color-mix(in srgb, var(--sc-bg-0) 78%, transparent);
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.12em; text-transform: uppercase; color: var(--sc-accent);
      backdrop-filter: blur(4px);
    }
    /* A small clock face drawn in CSS (ds-ok: decorative glyph, no icon font here). */
    .ev-soon-ico {
      position: relative; width: 8px; height: 8px; border: 1px solid currentColor; border-radius: 50%;
    }
    .ev-soon-ico::after {
      content: ''; position: absolute; left: 50%; top: 1px; width: 1px; height: 3px; background: currentColor;
    }
    .ev-art {
      position: relative; overflow: hidden; aspect-ratio: 16 / 9;
      display: grid; place-items: center;
      background:
        radial-gradient(120% 90% at 85% 115%, color-mix(in srgb, var(--sc-accent) 22%, transparent), transparent 60%),
        radial-gradient(60% 60% at 15% 10%, color-mix(in srgb, var(--sc-accent) 10%, transparent), transparent 70%),
        linear-gradient(180deg, var(--sc-bg-0), color-mix(in srgb, var(--sc-bg-1) 70%, var(--sc-bg-0)));
      border-bottom: 1px solid color-mix(in srgb, var(--sc-accent) 18%, var(--sc-border));
    }
    /* A dashed orbit with a marker on it: the event is still on its way round. */
    .ev-art-orbit {
      position: absolute; width: 150%; aspect-ratio: 1; left: -25%; top: 38%;
      border: 1px dashed color-mix(in srgb, var(--sc-accent) 30%, transparent); border-radius: 50%;
    }
    .ev-art-orbit::after {
      content: ''; position: absolute; top: 3%; left: 33%; width: 8px; height: 8px; border-radius: 50%; transform: translate(-50%, -50%);
      background: var(--sc-accent); box-shadow: 0 0 12px color-mix(in srgb, var(--sc-accent) 70%, transparent);
    }
    .ev-count { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; line-height: 1; }
    /* ds-ok: display numeral of the countdown, deliberately above the text scale. */
    .ev-count-n {
      font-family: var(--sc-font-display); font-weight: 600; font-size: clamp(2.4rem, 5vw, 3.2rem);
      color: var(--sc-fg-0); text-shadow: 0 0 18px color-mix(in srgb, var(--sc-accent) 45%, transparent);
    }
    .ev-count-u {
      font-family: var(--sc-font-display); font-size: max(0.72rem, var(--sc-fs-floor));
      letter-spacing: 0.18em; text-transform: uppercase; color: var(--sc-fg-1);
    }
    .ev-i[data-phase='upcoming'] .ev-when { color: var(--sc-fg-1); }
    .ev-state { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; color: var(--sc-fg-1); font-size: max(0.8rem, var(--sc-fs-floor)); }
    @keyframes ev-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }
    @media (prefers-reduced-motion: reduce) { .ev-live { animation: none; } }
  `],
})
export class EventsTeaserComponent {
  readonly variant = input<EventsTeaserVariant>('news_top');

  readonly svc = inject(VerseEventsService);
  private readonly translate = inject(TranslateService);
  private readonly analytics = inject(AnalyticsService);
  /** The host's feed (news page, hub): its reward-flagged posts add to an event's own reward (feedback #461). */
  readonly news = input<readonly VerseNewsItem[]>([]);
  private readonly lang = toSignal(this.translate.onLangChange, { initialValue: null });

  /** Ticks every ten minutes so "läuft" / "in n Tagen" stay honest on an open tab. */
  private readonly clock = signal(Date.now());

  readonly auth = inject(AuthService);

  private readonly zone = inject(NgZone);
  private clockTimer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    // The timeline is readable for signed-in readers only (RLS); signed out there is nothing to ask for.
    effect(() => {
      if (!this.auth.user()) return;
      void this.svc.load();
      this.startClock();
    });
    inject(DestroyRef).onDestroy(() => clearInterval(this.clockTimer));
  }

  /**
   * Outside the zone: a repeating timer would keep the app from ever turning
   * stable (fixture.whenStable(), the service worker's registration); the
   * signal write still schedules change detection. Signed-in readers only.
   */
  private startClock(): void {
    if (this.clockTimer) return;
    this.clockTimer = this.zone.runOutsideAngular(() => setInterval(() => this.clock.set(Date.now()), 10 * 60 * 1000));
  }

  readonly rows = computed<readonly TeaserRow[]>(() => {
    const now = this.clock();
    this.lang();
    const { running, upcoming } = this.svc.teaser(now);
    const picked: VerseEvent[] =
      this.variant() === 'news_bottom' ? [...upcoming] : [...running.slice(0, 3), ...upcoming.slice(0, 1)];
    const feed = this.news();
    return picked.map((e) => ({ ...this.row(e, now), reward: eventReward(e, feed) }));
  });

  readonly visible = computed(() => this.rows().length > 0 || (!!this.svc.error() && !this.svc.loaded() && !!this.auth.user()));

  retry(): void {
    void this.svc.load(true);
  }

  opened(r: TeaserRow, target: 'post' | 'image'): void {
    this.analytics.track('news:event_open', { surface: this.variant(), phase: r.phase, target });
  }

  summaryOf(e: VerseEvent): string {
    const lang = (this.translate.getCurrentLang() || 'en').slice(0, 2);
    return (lang === 'de' ? e.summary.de : e.summary.en) || e.summary.en;
  }

  private row(e: VerseEvent, now: number): Omit<TeaserRow, 'reward'> {
    const phase = eventPhase(e, now) === 'running' ? 'running' : 'upcoming';
    const kindKey = `news.events.kind.${e.kind}`;
    if (phase === 'running') {
      const left = daysUntil(e.end, now);
      return left <= 0
        ? { event: e, phase, whenKey: 'news.events.endsToday', whenParams: {}, kindKey, days: null }
        : { event: e, phase, whenKey: 'news.events.runningUntil', whenParams: { date: this.day(e.end) }, kindKey, days: null };
    }
    const n = daysUntil(e.start, now);
    // With the countdown on the card (art or tag) the line keeps the date; a picture card has no art, so it keeps "in n days".
    const whenKey = n === 1 ? 'news.events.startsTomorrow' : e.image ? 'news.events.startsIn' : 'news.events.startsOn';
    return { event: e, phase, whenKey, whenParams: { date: this.day(e.start), n }, kindKey, days: Math.max(n, 0) };
  }

  private day(iso: string): string {
    const t = Date.parse(`${iso}T00:00:00Z`);
    if (!Number.isFinite(t)) return iso;
    return new Intl.DateTimeFormat(this.translate.getCurrentLang() || 'en', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(t);
  }
}
