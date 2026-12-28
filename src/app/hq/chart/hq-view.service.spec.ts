import { TestBed } from '@angular/core/testing';
import { type ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { HQ_VIEW_KEY, HqViewService } from './hq-view.service';

describe('HqViewService: star chart or the previous view', () => {
  const track = vi.fn();
  const navigate = vi.fn().mockResolvedValue(true);
  const make = () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: AnalyticsService, useValue: { track } }, { provide: Router, useValue: { navigate } }] });
    return TestBed.inject(HqViewService);
  };
  const link = (view?: string) => ({ snapshot: { queryParamMap: convertToParamMap(view ? { view } : {}) } }) as unknown as ActivatedRoute;
  beforeEach(() => { localStorage.removeItem(HQ_VIEW_KEY); track.mockClear(); navigate.mockClear(); });
  afterAll(() => localStorage.removeItem(HQ_VIEW_KEY));

  it('opens on the chart, switches both ways and remembers the choice', () => {
    const svc = make();
    expect(svc.view()).toBe('chart');
    svc.toggle();
    expect(svc.view()).toBe('classic');
    expect(track).toHaveBeenCalledWith('hq:view_select', { view: 'classic' });
    expect(make().view()).toBe('classic');
    svc.toggle();
    expect(make().view()).toBe('chart');
  });

  it('a link picks the view once and leaves the address clean; anything else is ignored', () => {
    const svc = make();
    svc.adopt(link('nonsense'));
    svc.adopt(link());
    expect(navigate).not.toHaveBeenCalled();
    svc.adopt(link('classic'));
    expect(svc.view()).toBe('classic');
    expect(navigate.mock.calls[0][1].queryParams).toEqual({ view: null });
    expect(track).not.toHaveBeenCalled();
  });
});
