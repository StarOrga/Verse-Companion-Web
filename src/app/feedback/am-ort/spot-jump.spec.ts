import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NavigationCancel, NavigationCancellationCode, NavigationEnd, NavigationError } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import type { FeedbackSpot } from '../feedback-context';
import { FeedbackDockService } from './feedback-dock.service';
import { FeedbackPinsLayerComponent } from './feedback-pins-layer.component';
import { SpotJump, coversSpot, jumpAfter, visibleBox } from './spot-jump';

const spot = (selector: string): FeedbackSpot => ({ selector, label: 'X', rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 } });
const jump = (over: Partial<SpotJump> = {}): SpotJump => ({ topicId: 'a', route: '/hq?tab=a', spot: spot('#t'), page: null, redirecting: false, ...over });

describe('jumpAfter', () => {
  const end = (url: string, after = url) => new NavigationEnd(1, url, after);
  const cancel = (code: NavigationCancellationCode) => new NavigationCancel(1, '/hq', '', code);

  it('arrives on the page, also where a route or a guard sent it', () => {
    expect(jumpAfter(jump(), end('/hq?tab=a'))?.page).toBe('/hq');
    expect(jumpAfter(jump(), end('/hq?tab=a', '/hq/hangar'))?.page).toBe('/hq/hangar');
    const sent = jumpAfter(jump(), cancel(NavigationCancellationCode.Redirect))!;
    expect(jumpAfter(sent, end('/login'))?.page).toBe('/login');
  });

  it('ends on another page, a refused and a failed one, not on a double click', () => {
    expect(jumpAfter(jump(), end('/verse'))).toBeNull();
    expect(jumpAfter(jump({ page: '/hq' }), end('/verse'))).toBeNull();
    expect(jumpAfter(jump(), cancel(NavigationCancellationCode.GuardRejected))).toBeNull();
    expect(jumpAfter(jump(), new NavigationError(1, '/hq', new Error('x')))).toBeNull();
    expect(jumpAfter(jump(), cancel(NavigationCancellationCode.SupersededByNewNavigation))).not.toBeNull();
  });
});

describe('spot boxes', () => {
  const vp = { w: 1000, h: 800 };

  it('cuts the frame to the view', () => {
    expect(visibleBox({ x: -20, y: 700, w: 100, h: 300 }, vp, 4)).toEqual({ x: 0, y: 696, w: 84, h: 104 });
    expect(visibleBox({ x: 0, y: 900, w: 100, h: 100 }, vp)).toBeNull();
  });

  it('knows when the panel hides the spot', () => {
    const panel = { x: 400, y: 300, w: 600, h: 500 };
    expect(coversSpot(panel, { x: 700, y: 380, w: 100, h: 40 }, vp)).toBe(true);
    expect(coversSpot(panel, { x: 0, y: 100, w: 1000, h: 600 }, vp)).toBe(false);
    expect(coversSpot(panel, { x: 100, y: 380, w: 100, h: 40 }, vp)).toBe(false);
  });
});

describe('the pins layer after „Hingehen“ (#549)', () => {
  let fixture: ComponentFixture<FeedbackPinsLayerComponent>;
  let page: HTMLElement;
  const arrivedJump = signal<SpotJump | null>(null);
  const lostSpot = signal<string | null>(null);
  const flash = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('.spot');

  beforeEach(() => {
    arrivedJump.set(null);
    lostSpot.set(null);
    page = document.createElement('main');
    page.innerHTML = '<div style="height:3000px"></div><div class="box" style="height:200px;overflow:auto"><div style="height:900px"></div></div><div style="height:3000px"></div>';
    // The observer watches the first <main> of the document.
    document.body.prepend(page);
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: FeedbackDockService, useValue: { arrivedJump, lostSpot, shownPins: signal([]), shownView: signal('topics'), stepAside: vi.fn(), endJump: () => arrivedJump.set(null) } },
      ],
    });
    fixture = TestBed.createComponent(FeedbackPinsLayerComponent);
    fixture.autoDetectChanges();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fixture.destroy();
    page.remove();
    window.scrollTo(0, 0);
  });

  it('waits for a late element inside a scroll box, scrolls to it, frames it, and lets go', async () => {
    // A busy runner holds frames back longer than the waits below: a timer stands in for the frame.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => window.setTimeout(() => cb(performance.now()), 0));
    arrivedJump.set(jump());
    await fixture.whenStable();
    expect(flash()).toBeNull();
    const late = document.createElement('p');
    late.id = 't';
    late.style.cssText = 'height:40px;margin:0';
    page.querySelector('.box')!.append(late);
    await vi.waitFor(() => expect(flash()).not.toBeNull(), { timeout: 5000 });
    await vi.waitFor(() => {
      const r = late.getBoundingClientRect();
      const f = flash()!.getBoundingClientRect();
      expect(r.top).toBeGreaterThan(0);
      expect(r.bottom).toBeLessThan(window.innerHeight);
      expect(Math.abs(f.top - (r.top - 4))).toBeLessThan(2);
    });
    expect(lostSpot()).toBeNull();
    arrivedJump.set(null);
    await vi.waitFor(() => expect(flash()).toBeNull());
  });

  it('says so when the element does not come, and frames nothing', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      arrivedJump.set(jump({ spot: spot('#never') }));
      TestBed.tick();
      vi.advanceTimersByTime(6000);
      TestBed.tick();
      expect(lostSpot()).toBe('a');
      expect(flash()).toBeNull();
      vi.advanceTimersByTime(2000);
      expect(arrivedJump()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a topic without a spot leads to the page only', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      arrivedJump.set(jump({ spot: null }));
      TestBed.tick();
      vi.advanceTimersByTime(2000);
      TestBed.tick();
      expect([lostSpot(), flash(), arrivedJump()]).toEqual([null, null, null]);
    } finally {
      vi.useRealTimers();
    }
  });
});
