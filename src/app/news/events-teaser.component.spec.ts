import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { signal } from '@angular/core';

import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from '../auth/auth.service';
import { ConsentService } from '../core/consent.service';
import { EVENTS_NOTICE_DISMISSED_KEY, EventsTeaserComponent, type EventsTeaserVariant } from './events-teaser.component';
import { eventTeaser, utcDay, type VerseEvent } from './news-events';
import { VerseEventsService } from './verse-events.service';

const DAY = 86_400_000;
const day = (offset: number) => utcDay(Date.now() + offset * DAY);
const ev = (id: string, start: number, end: number): VerseEvent => ({
  id, kind: 'seasonal', name: id, start: day(start), end: day(end), dateStatus: 'confirmed', freeFly: false,
  url: '', summary: { en: '', de: '' }, image: null,
});

class FakeEvents {
  readonly events = signal<readonly VerseEvent[]>([]);
  readonly error = signal<string | null>(null);
  readonly loaded = signal(true);
  readonly loading = signal(false);
  readonly load = vi.fn().mockResolvedValue(undefined);
  teaser(now: number) {
    return eventTeaser(this.events(), now);
  }
}

describe('EventsTeaserComponent as the news notice (admin feedback #513)', () => {
  let events: FakeEvents;
  let analytics: { track: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    localStorage.removeItem(EVENTS_NOTICE_DISMISSED_KEY);
    events = new FakeEvents();
    analytics = { track: vi.fn() };
    TestBed.configureTestingModule({
      imports: [EventsTeaserComponent],
      providers: [
        provideRouter([]), provideTranslateService({}),
        { provide: VerseEventsService, useValue: events },
        { provide: AuthService, useValue: { user: signal({ id: 'u' }) } },
        { provide: AnalyticsService, useValue: analytics },
        { provide: ConsentService, useValue: { preferencesAllowed: () => true } },
      ],
    });
  });
  afterEach(() => localStorage.removeItem(EVENTS_NOTICE_DISMISSED_KEY));

  function render(variant: EventsTeaserVariant = 'news_top') {
    const f = TestBed.createComponent(EventsTeaserComponent);
    f.componentRef.setInput('variant', variant);
    f.detectChanges();
    return f;
  }
  const el = (f: { nativeElement: HTMLElement }) => f.nativeElement as HTMLElement;

  it('frames the events in the dismissible notice, its head linking to the Events filter', () => {
    events.events.set([ev('Luminalia', -2, 5), ev('Red Festival', 10, 20)]);
    const f = render();
    expect(el(f).querySelectorAll('sc-news-notice .ev-i').length).toBe(2);
    expect(el(f).querySelector('.nn-title')!.getAttribute('href')).toBe('/verse/news?filter=events');
    expect(el(f).querySelector('.ev-prog')).not.toBeNull();
  });

  it('clicks away until the set of events changes', () => {
    events.events.set([ev('Luminalia', -2, 5)]);
    const f = render();
    el(f).querySelector<HTMLButtonElement>('.nn-x')!.click();
    f.detectChanges();
    expect(el(f).querySelector('sc-news-notice')).toBeNull();
    expect(localStorage.getItem(EVENTS_NOTICE_DISMISSED_KEY)).toBeTruthy();
    expect(analytics.track).toHaveBeenCalledWith('news:notice_close', { notice: 'events', count: 1 });

    expect(el(render()).querySelector('sc-news-notice')).toBeNull();
    events.events.set([ev('Luminalia', -2, 5), ev('Red Festival', 10, 20)]);
    const again = render();
    expect(el(again).querySelector('sc-news-notice')).not.toBeNull();
  });

  it('keeps the calendar under the stream without a dismiss', () => {
    events.events.set([ev('Red Festival', 10, 20)]);
    const f = render('news_bottom');
    expect(el(f).querySelector('.ev-i')).not.toBeNull();
    expect(el(f).querySelector('.nn-x')).toBeNull();
  });
});
