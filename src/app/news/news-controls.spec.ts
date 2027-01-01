import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { useBeta } from '../testing/use-beta';
import { NewsListComponent } from './news-list.component';
import { NewsService, VerseFeed, VerseNewsItem } from './news.service';
import { ConsentService } from '../core/consent.service';
import { UpcomingShipsService } from '../codex/upcoming-ships.service';
import { PatchNewShipsService } from './patch-new-ships.service';
import { AuthService } from '../auth/auth.service';
import { SammlungService } from '../hq/nachschub/sammlung.service';
import { signal } from '@angular/core';

/**
 * The controls of the Verse News entry, after the 2026-08-23 polish pass:
 *
 * - "42 Beiträge" (a count pill) and "★ Favoriten (0)" (a starred text button)
 *   named the same kind of thing in two unrelated shapes, and the number rode in
 *   brackets. They are one segmented control now, both halves label + badge.
 * - "Merken", "Gemerkt" and "Favoriten" were three names for one state. There is
 *   one wording and one glyph now, on the stage, the tile and the detail view.
 * - The detail overlay lost its stylesheet in the 2026-08-20 rewrite and opened
 *   as a full-bleed image with its actions cut off below the fold. It is sized
 *   to the viewport again — everything visible, nothing to scroll to.
 * - Saving the article on the stage wrote into the same store as every other
 *   item and then fell out of both the count and the list, so "Gemerkt" read 0
 *   next to a lit star (eda0e19b). The saved half is scoped by "is it saved",
 *   never by "is it on the stage".
 */

function item(over: Partial<VerseNewsItem> & Pick<VerseNewsItem, 'id'>): VerseNewsItem {
  return {
    title: `Item ${over.id}`,
    url: `https://robertsspaceindustries.com/${over.id}`,
    publishedAt: new Date().toISOString(),
    channel: 'comm-link',
    source: 'comm-link',
    summary: 'A summary long enough to occupy a line or two of the detail view.',
    thumbnail: `https://example.test/${over.id}.jpg`,
    ...over,
  } as VerseNewsItem;
}

function feed(): VerseFeed {
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  return {
    status: null,
    fetchedAt: new Date().toISOString(),
    news: [
      item({ id: 'stage', channel: 'youtube', source: 'youtube', publishedAt: hoursAgo(1) }),
      item({ id: 'a1', publishedAt: hoursAgo(20) }),
      item({ id: 'a2', publishedAt: hoursAgo(40) }),
      item({ id: 'a3', publishedAt: hoursAgo(60) }),
    ],
  } as VerseFeed;
}

/** The account's Sammlung, in memory: collecting updates the set at once, like the real one. */
function fakeSammlung() {
  const news = signal<ReadonlySet<string>>(new Set());
  return {
    news,
    load: async () => undefined,
    collectNews: async (id: string) => { news.update((s) => new Set([...s, id])); return true; },
    uncollectNews: async (id: string) => { news.update((s) => new Set([...s].filter((x) => x !== id))); return true; },
  };
}

describe('Verse News — harmonised controls', () => {
  let fixture: ComponentFixture<NewsListComponent>;
  let svc: NewsService;

  async function mount(): Promise<void> {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [NewsListComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        NewsService,
        { provide: HttpClient, useValue: { get: () => of(feed()) } },
        { provide: ConsentService, useValue: { preferencesAllowed: () => false, statisticsAllowed: () => false } },
        { provide: AuthService, useValue: { user: signal(null) } },
        { provide: SammlungService, useValue: fakeSammlung() },
        { provide: PatchNewShipsService, useValue: { data: () => null, unseen: () => null, ensureLoaded: async () => undefined, acknowledge: () => undefined } },
        {
          provide: UpcomingShipsService,
          useValue: {
            diff: () => ({ added: [], favoriteUpdates: [] }),
            notificationCount: () => 0,
            feed: () => ({ ships: [] }),
            refresh: async () => undefined,
            isFavorite: () => false,
            acknowledge: () => undefined,
          },
        },
      ],
    });
    fixture = TestBed.createComponent(NewsListComponent);
    svc = TestBed.inject(NewsService);
    fixture.detectChanges();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    fixture.detectChanges();
  }

  beforeEach(mount);

  afterEach(() => {
    fixture.componentInstance.closeDetail();
    fixture.destroy();
    localStorage.clear();
  });

  function el<T extends HTMLElement>(selector: string): T | null {
    return fixture.nativeElement.querySelector(selector) as T | null;
  }
  function all(selector: string): HTMLElement[] {
    return Array.from(fixture.nativeElement.querySelectorAll(selector));
  }

  // ── The stream toggle ────────────────────────────────────────────────────

  const chips = () => all('.stream-head .chip');
  const EVENTS = 5;
  const INGAME = 6;
  const REWARDS = 7;
  const SAVED = 8;

  it('renders the nine category chips as toggle buttons', () => {
    expect(chips().length).toBe(9);
    expect(chips().every((c) => c.tagName === 'BUTTON' && c.hasAttribute('aria-pressed'))).toBe(true);
    expect(el('.stream-head h2'), 'feed has no own heading').toBeNull();
  });

  it('states its numbers without brackets', () => {
    const nums = all('.stream-head .chip .chip-num').map((n) => n.textContent!.trim());
    expect(nums.length).toBe(9);
    for (const n of nums) expect(n, n).toMatch(/^\d+$/);
  });

  it('keeps the hero out of the feed and shows the newest item as an h2', () => {
    expect(el('.stage h2')!.textContent).toContain('Item stage');
    expect(el('.stage h1')).toBeNull();
    expect(all('.cards .card').length).toBe(3);
  });

  it('marks exactly one chip as pressed and filters the feed by source', () => {
    expect(chips()[0].getAttribute('aria-pressed')).toBe('true');
    chips()[1].click(); // Comm-Link
    fixture.detectChanges();
    expect(chips().filter((c) => c.getAttribute('aria-pressed') === 'true').length).toBe(1);
    expect(all('.cards .card').length).toBe(3);
    chips()[2].click(); // YouTube - only the hero is a video, it never repeats in the feed
    fixture.detectChanges();
    expect(all('.cards .card').length).toBe(0);
    expect(el('.sc-card.empty')).not.toBeNull();
    expect(el('.stage'), 'hero is untouched by the filter').not.toBeNull();
  });

  it('gathers the reward posts, the running one first, and says when each runs', () => {
    const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
    const old = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
    svc.feed.set({
      ...feed(),
      news: [
        ...feed().news,
        item({ id: 'calendar', title: 'Luminalia 2956 - Glow & Behold', publishedAt: old(300), reward: 'both', rewardWindow: { start: day(-13), end: day(-1) } }),
        item({ id: 'drops', title: 'Twitch Drops: Luminalia 2956', publishedAt: old(500), reward: 'account', rewardWindow: { start: day(-13), end: day(5) } }),
      ],
    });
    chips()[REWARDS].click();
    fixture.detectChanges();
    expect(all('.cards .card h3').map((h) => h.textContent!.trim())).toEqual(['Twitch Drops: Luminalia 2956', 'Luminalia 2956 - Glow & Behold']);
    expect(all('.cards .card .run').map((r) => r.getAttribute('data-phase'))).toEqual(['running', 'past']);
    expect(all('.cards .card .run')[1].textContent).toContain('news.events.endedOn');
  });

  it('keeps an event that is not played in the game out of the in-game category', () => {
    svc.feed.set({
      ...feed(),
      news: [
        ...feed().news,
        item({ id: 'calendar', title: 'Luminalia 2956 - Glow & Behold', publishedAt: '2026-12-09T12:00:00Z', reward: 'both' }),
        item({ id: 'month', title: 'Star Citizen | RSI Discovery Month Event', publishedAt: '2026-10-09T12:00:00Z', reward: 'ingame' }),
      ],
    });
    const titles = (chip: number) => {
      chips()[chip].click();
      fixture.detectChanges();
      return all('.cards .card h3').map((h) => h.textContent!.trim());
    };
    expect(titles(INGAME)).toEqual(['Star Citizen | RSI Discovery Month Event']);
    expect(titles(EVENTS)).toContain('Luminalia 2956 - Glow & Behold');
  });

  it('switches on the saved slice', () => {
    chips()[SAVED].click();
    fixture.detectChanges();
    expect(svc.favoritesOnly()).toBe(true);
    expect(chips()[SAVED].getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the counts on the unfiltered pool, so the numbers never move under the filter', () => {
    const before = all('.stream-head .chip .chip-num').map((n) => n.textContent!.trim());
    chips()[SAVED].click();
    fixture.detectChanges();
    const after = all('.stream-head .chip .chip-num').map((n) => n.textContent!.trim());
    expect(after).toEqual(before);
  });

  // ── Saving the hero (feedback eda0e19b) ──────────────────────────────────

  it('counts the staged article as saved — the star and the badge tell one story', () => {
    // Reported as: "the hero is starred and Gemerkt still reads 0". The stage is
    // a presentation surface, not a category, so it cannot scope the saved half.
    const staged = fixture.componentInstance.hero()!;
    svc.toggleFavorite(staged.id);
    fixture.detectChanges();
    expect(svc.favoriteCount()).toBe(1);
    expect(svc.streamCount(), 'the unfiltered half is unchanged').toBe(feed().news.length - 1);
  });

  it('opens the staged article under the saved half, marked as the one on the stage', () => {
    const staged = fixture.componentInstance.hero()!;
    svc.toggleFavorite(staged.id);
    chips()[SAVED].click();
    fixture.detectChanges();

    expect(svc.stream().map((n) => n.id)).toEqual([staged.id]);
    const cards = all('.cards .card');
    expect(cards.length, 'the saved hero is reachable as a tile').toBe(1);
    expect(cards[0].querySelector('.stage-tag'), 'the tile says why it repeats the hero').not.toBeNull();
    expect(el('.sc-card.empty'), 'no empty state next to "Gemerkt 1"').toBeNull();
  });

  it('never promises more saved items than the saved list renders', () => {
    for (const n of feed().news) svc.toggleFavorite(n.id);
    chips()[SAVED].click();
    fixture.detectChanges();

    const badge = Number(all('.stream-head .chip .chip-num')[SAVED].textContent!.trim());
    expect(badge).toBe(feed().news.length);
    expect(all('.cards .card').length).toBe(badge);
  });

  it('drops a tile out of the saved half when it is unsaved again', () => {
    const staged = fixture.componentInstance.hero()!;
    svc.toggleFavorite(staged.id);
    chips()[SAVED].click();
    fixture.detectChanges();
    expect(svc.favoriteCount()).toBe(1);

    svc.toggleFavorite(staged.id);
    fixture.detectChanges();
    expect(svc.favoriteCount()).toBe(0);
    // Emptying the saved half strands nobody: the service falls back to "all".
    expect(svc.favoritesOnly()).toBe(false);
  });

  it('only tags the tile that mirrors the stage', () => {
    for (const n of feed().news) svc.toggleFavorite(n.id);
    chips()[SAVED].click();
    fixture.detectChanges();
    expect(all('.cards .card .stage-tag').length).toBe(1);
  });

  // ── One wording, one glyph ───────────────────────────────────────────────

  it('uses the same label for the saved state on the stage, the tile and the detail view', () => {
    const c = fixture.componentInstance;
    const unsaved = feed().news[1];
    expect(c.favLabel(unsaved)).toBe('news.favorite.save');
    svc.toggleFavorite(unsaved.id);
    expect(c.favLabel(unsaved)).toBe('news.favorite.saved');
  });

  it('draws the same star everywhere, as markup rather than a text character', () => {
    const glyphs = all('.act.fav .ic').map((n) => n.innerHTML);
    expect(glyphs.length, 'stage + tiles').toBeGreaterThan(1);
    for (const g of glyphs) expect(g).toContain('<svg');
    // The bare ★/☆ characters the page used to print are gone from the controls.
    for (const btn of all('.act.fav')) expect(btn.textContent).not.toContain('☆');
  });

  it('gives every surface the same share control', () => {
    const share = all('.act.share');
    expect(share.length, 'stage + every tile').toBeGreaterThan(1);
    for (const btn of share) expect(btn.querySelector('.ic svg')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('⤴');
  });

  // ── The detail overlay ───────────────────────────────────────────────────

  describe('detail overlay', () => {
    let panel: HTMLElement;

    beforeEach(async () => {
      // The overlay is the kill-switch view; live, an item opens on its own route /verse/news/:id.
      fixture.destroy();
      TestBed.resetTestingModule();
      useBeta({ shell: false });
      await mount();
      fixture.componentInstance.openDetail(feed().news[1]);
      fixture.detectChanges();
      panel = document.querySelector('sc-popup .scp-frame') as HTMLElement;
      expect(panel, 'overlay panel').not.toBeNull();
    });

    it('closes through the scaffold ✕ — one close control, no own back link', () => {
      const x = panel.querySelector<HTMLElement>('.scp-x');
      expect(x, 'close control').not.toBeNull();
      expect(panel.querySelector('.nd-back'), 'old back link').toBeNull();

      x!.click();
      fixture.detectChanges();
      expect(fixture.componentInstance.selected()).toBeNull();
      expect(document.querySelector('sc-popup .scp-frame')).toBeNull();
    });

    it('fits inside the viewport', () => {
      const r = panel.getBoundingClientRect();
      expect(r.height, 'panel laid out').toBeGreaterThan(0);
      expect(r.top, 'top edge on screen').toBeGreaterThanOrEqual(-1);
      expect(r.bottom, 'bottom edge on screen').toBeLessThanOrEqual(window.innerHeight + 1);
      expect(r.right).toBeLessThanOrEqual(window.innerWidth + 1);
    });

    it('shows the actions without a scroll — that was the whole complaint', () => {
      const actions = panel.querySelector<HTMLElement>('.scp-f')!;
      const r = actions.getBoundingClientRect();
      expect(r.height, 'actions laid out').toBeGreaterThan(0);
      expect(r.bottom).toBeLessThanOrEqual(window.innerHeight + 1);

      const body = panel.querySelector<HTMLElement>('.scp-b')!;
      expect(body.scrollHeight - body.clientHeight, 'no hidden overflow in the body').toBeLessThanOrEqual(1);
    });

    it('carries the same two controls as the rest of the page', () => {
      const labels = Array.from(panel.querySelectorAll('.scp-f .sc-action'));
      expect(labels.length).toBe(3);
      for (const btn of labels.slice(1, 3)) {
        expect(btn.querySelector('.ic svg'), btn.textContent!).not.toBeNull();
      }
    });
  });
});
