import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AnalyticsService } from '../core/analytics.service';
import { AuthService } from '../auth/auth.service';
import { StarscapeFilterId, StarscapeService } from './starscape.service';
import { StarscapeViewCycleComponent, VIEW_CYCLE_COMMIT_MS } from './starscape-view-cycle.component';

describe('StarscapeViewCycleComponent', () => {
  function setup(signedIn = true) {
    const filter = signal<StarscapeFilterId>('all');
    const picks: StarscapeFilterId[] = [];
    const events: unknown[] = [];
    TestBed.configureTestingModule({
      imports: [StarscapeViewCycleComponent],
      providers: [
        provideTranslateService(),
        {
          provide: StarscapeService,
          useValue: {
            filter,
            setFilter: async (id: StarscapeFilterId) => {
              picks.push(id);
              filter.set(id);
            },
          },
        },
        { provide: AuthService, useValue: { isAuthenticated: signal(signedIn) } },
        { provide: AnalyticsService, useValue: { track: (...a: unknown[]) => events.push(a) } },
      ],
    });
    const f: ComponentFixture<StarscapeViewCycleComponent> = TestBed.createComponent(StarscapeViewCycleComponent);
    f.detectChanges();
    const button = f.nativeElement.querySelector('button.cycle') as HTMLButtonElement;
    return { f, button, picks, events, filter };
  }

  const settle = () => new Promise((r) => setTimeout(r, VIEW_CYCLE_COMMIT_MS + 60));

  it('is one button that shows only the current view, one dot per view', () => {
    const { f, button } = setup();
    expect(f.nativeElement.querySelectorAll('button').length).toBe(1);
    expect(button.querySelector('.label')?.textContent?.trim()).toBe('starscape.filter.all');
    expect(button.querySelectorAll('.dot').length).toBe(4);
    expect(button.querySelectorAll('.dot.on').length).toBe(1);
    expect(button.getAttribute('aria-label')).toBeTruthy();
    f.destroy();
  });

  it('steps through the views at once but loads only the last one after the quiet time', async () => {
    const { f, button, picks, events } = setup();
    button.click();
    button.click();
    f.detectChanges();
    expect(button.querySelector('.label')?.textContent?.trim()).toBe('starscape.filter.top');
    expect(picks).toEqual([]);
    await settle();
    expect(picks).toEqual(['top']);
    expect(events.length).toBe(1);
    f.destroy();
  });

  it('wraps, goes back with Shift or ArrowLeft, and leaves the Sammlung out while signed out', async () => {
    const { f, button, picks } = setup(false);
    expect(button.querySelectorAll('.dot').length).toBe(3);
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    f.detectChanges();
    expect(button.querySelector('.label')?.textContent?.trim()).toBe('starscape.filter.top');
    button.click();
    f.detectChanges();
    expect(button.querySelector('.label')?.textContent?.trim()).toBe('starscape.filter.all');
    button.dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }));
    f.detectChanges();
    expect(button.querySelector('.label')?.textContent?.trim()).toBe('starscape.filter.top');
    await settle();
    expect(picks).toEqual(['top']);
    f.destroy();
  });
});
