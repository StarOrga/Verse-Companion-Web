import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import type { FeedbackSpot } from '../feedback-context';
import { FeedbackComposerSeedService } from '../feedback-composer-seed.service';
import { PanelNavigationService } from '../panel-navigation.service';
import { SpotJumpService, TopicPlace } from './spot-jump.service';

@Component({ template: '', changeDetection: ChangeDetectionStrategy.OnPush })
class BlankPage {}

const spot: FeedbackSpot = { selector: '#jump-t', label: 'X', rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 } };
const place = (over: Partial<TopicPlace> = {}): TopicPlace => ({ id: 'a', route: '/hq', shipRoute: null, view: null, spot, ...over });

describe('SpotJumpService: „Hingehen“ of the classic board (#549)', () => {
  let page: HTMLElement;
  let svc: SpotJumpService;
  const track = vi.fn();
  const flash = () => document.querySelector<HTMLElement>('sc-spot-layer .spot');

  beforeEach(async () => {
    track.mockClear();
    page = document.createElement('main');
    page.innerHTML = '<div style="height:3000px"></div><p id="jump-t" style="height:40px;margin:0"></p><div style="height:3000px"></div>';
    document.body.prepend(page);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'admin/feedback', component: BlankPage }, { path: 'hq', component: BlankPage }, { path: 'closed', canActivate: [() => false], component: BlankPage }]),
        { provide: AnalyticsService, useValue: { track } },
      ],
    });
    await TestBed.inject(Router).navigateByUrl('/admin/feedback');
    svc = TestBed.inject(SpotJumpService);
    // A busy runner holds frames back: a timer stands in for the frame.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => window.setTimeout(() => cb(performance.now()), 0));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    page.remove();
    window.scrollTo(0, 0);
  });

  it('scrolls to the spot and blinks it without the dock, and keeps the topic for the next board', async () => {
    const seeds = TestBed.inject(FeedbackComposerSeedService);
    svc.go(place(), false);
    expect(track).toHaveBeenCalledWith('feedback:spot_open', { has_spot: true });
    expect([flash(), seeds.pendingTopic()]).toEqual([null, null]);
    await TestBed.inject(Router).navigateByUrl('/hq');
    expect(seeds.pendingTopic()).toBe('a');
    expect(seeds.panelRequests()).toBe(0);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(flash()).not.toBeNull();
    }, { timeout: 5000 });
    const r = document.querySelector('#jump-t')!.getBoundingClientRect();
    expect(r.top).toBeGreaterThan(0);
    expect(r.bottom).toBeLessThan(window.innerHeight);
    svc.end();
    TestBed.tick();
    expect(flash()).toBeNull();
  });

  it('folds the corner panel, and brings its topic back when the page does not open', async () => {
    const seeds = TestBed.inject(FeedbackComposerSeedService);
    svc.go(place({ route: '/closed' }), true);
    expect(TestBed.inject(PanelNavigationService).spotJumps()).toBe(1);
    await TestBed.inject(Router).navigateByUrl('/closed');
    expect([seeds.pendingTopic(), seeds.panelRequests()]).toEqual(['a', 1]);
    expect(svc.arrivedJump()).toBeNull();
  });

  it('has no link for a topic about the panel itself or one without a page', () => {
    expect(svc.linkOf(place())).toEqual({ path: '/hq', query: {} });
    expect(svc.linkOf(place({ route: null, shipRoute: '/codex' }))?.path).toBe('/codex');
    expect(svc.linkOf(place({ panel: true }))).toBeNull();
    expect(svc.linkOf(place({ route: null }))).toBeNull();
  });
});
