import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { of, throwError } from 'rxjs';
import { ConsentService } from '../../core/consent.service';
import { NewsService } from '../../news/news.service';
import { VerseNewsItemComponent } from './verse-news-item.component';

describe('VerseNewsItemComponent', () => {
  it('a direct load whose feed fails shows an error state with retry, not a blank page', async () => {
    const get = vi.fn().mockName('get').mockReturnValue(throwError(() => new Error('offline')));
    TestBed.configureTestingModule({
      imports: [VerseNewsItemComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        NewsService,
        { provide: HttpClient, useValue: { get } },
        { provide: ConsentService, useValue: { preferencesAllowed: () => false, statisticsAllowed: () => false } },
      ],
    });
    const fixture = TestBed.createComponent(VerseNewsItemComponent);
    fixture.componentRef.setInput('id', 'missing');
    fixture.detectChanges();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[role=alert]'), 'error state').not.toBeNull();
    expect(el.querySelector('.miss'), 'not the "item missing" note').toBeNull();
    const calls = vi.mocked(get).mock.calls.length;
    el.querySelector<HTMLButtonElement>('.retry')!.click();
    expect(vi.mocked(get).mock.calls.length).toBe(calls + 1);
    fixture.destroy();
  });

  it('turns a running reward to ended while the view stays open', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'], now: Date.parse('2026-12-22T23:59:30Z') });
    try {
      const news = [{
        id: 'lum', title: 'Luminalia 2956 - Glow & Behold', url: 'https://robertsspaceindustries.com/x', publishedAt: '2026-12-09T12:00:00Z',
        channel: 'comm-link', source: 'comm-link', reward: 'both', rewardWindow: { start: '2026-12-10', end: '2026-12-22' },
      }];
      TestBed.configureTestingModule({
        imports: [VerseNewsItemComponent],
        providers: [
          provideTranslateService(),
          provideRouter([]),
          NewsService,
          { provide: HttpClient, useValue: { get: () => of({ status: null, fetchedAt: '2026-12-22T23:59:00Z', news }) } },
          { provide: ConsentService, useValue: { preferencesAllowed: () => false, statisticsAllowed: () => false } },
        ],
      });
      const fixture = TestBed.createComponent(VerseNewsItemComponent);
      fixture.componentRef.setInput('id', 'lum');
      fixture.detectChanges();
      for (let i = 0; i < 4; i++) await Promise.resolve();
      fixture.detectChanges();
      const phase = () => (fixture.nativeElement as HTMLElement).querySelector('.run')?.getAttribute('data-phase');
      expect(phase()).toBe('running');
      vi.advanceTimersByTime(60_000);
      fixture.detectChanges();
      expect(phase()).toBe('past');
      fixture.destroy();
    } finally {
      vi.useRealTimers();
    }
  });
});
