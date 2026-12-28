import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { NewsListComponent } from './news-list.component';
import { NewsService, VerseFeed } from './news.service';
import { ConsentService } from '../core/consent.service';
import { UpcomingShipsService } from '../codex/upcoming-ships.service';
import { PatchNewShipsService } from './patch-new-ships.service';
import { AuthService } from '../auth/auth.service';
import { SammlungService } from '../hq/nachschub/sammlung.service';

/**
 * Skeleton → feed (2026-12-13): the blocks that take the skeleton's place used to start their
 * entrance from opacity 0 again, so the page went blank for a moment between skeleton and content.
 * Once a skeleton was on screen, the feed lands with a short fade and no stagger (`.landed`).
 */
describe('Verse News — landing after the skeleton', () => {
  let fixture: ComponentFixture<NewsListComponent>;
  let reply: Subject<VerseFeed>;

  const feed = (): VerseFeed => ({
    status: null,
    fetchedAt: new Date().toISOString(),
    news: [{
      id: 'a1',
      title: 'Item',
      url: 'https://robertsspaceindustries.com/a1',
      publishedAt: new Date().toISOString(),
      channel: 'comm-link',
      source: 'comm-link',
      summary: 'Summary',
    }],
  }) as unknown as VerseFeed;

  const page = (): HTMLElement => fixture.nativeElement.querySelector('.news-page') as HTMLElement;
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
    fixture.detectChanges();
  };

  beforeEach(() => {
    localStorage.clear();
    reply = new Subject<VerseFeed>();
    TestBed.configureTestingModule({
      imports: [NewsListComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        NewsService,
        { provide: HttpClient, useValue: { get: () => reply } },
        { provide: ConsentService, useValue: { preferencesAllowed: () => false, statisticsAllowed: () => false } },
        { provide: AuthService, useValue: { user: signal(null) } },
        { provide: SammlungService, useValue: { news: signal(new Set()), load: async () => undefined } },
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
  });

  afterEach(() => {
    fixture.destroy();
    localStorage.clear();
  });

  it('marks the page landed once the feed replaces a skeleton that was on screen', async () => {
    fixture = TestBed.createComponent(NewsListComponent);
    fixture.detectChanges();
    await settle();
    expect(page().querySelector('.stage.skel'), 'the skeleton shows while the feed loads').not.toBeNull();
    expect(page().classList.contains('landed')).toBe(false);

    reply.next(feed());
    reply.complete();
    await settle();
    expect(page().querySelector('.stage.skel')).toBeNull();
    expect(page().classList.contains('landed')).toBe(true);
    const stage = page().querySelector('.stage.sc-enter') as HTMLElement;
    expect(getComputedStyle(stage).animationName, 'a fade, not the staggered rise').toBe('sc-enter-fade');
    expect(getComputedStyle(stage).animationDelay).toBe('0s');
  });

  it('keeps the normal entrance when the feed was there before the page drew', async () => {
    TestBed.inject(NewsService).feed.set(feed());
    fixture = TestBed.createComponent(NewsListComponent);
    fixture.detectChanges();
    await settle();
    expect(page().querySelector('.stage.skel')).toBeNull();
    expect(page().classList.contains('landed')).toBe(false);
  });
});
