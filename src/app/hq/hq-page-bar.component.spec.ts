import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { BetaService } from '../core/beta.service';
import { useViewport } from '../testing/viewport';
import { EventHqService } from './events/event-hq.service';
import { HqPageBarComponent } from './hq-page-bar.component';
import { HqPageNavService } from './hq-page-nav.service';
import { HQ_PAGES, hqPageHref } from './hq-routes';
import { HqAppConnectionService } from './now/hq-app-connection.service';

describe('HqPageBarComponent', () => {
  const gameLive = signal(false);
  const active = signal('start');
  const go = vi.fn();

  function setup(shell: boolean) {
    gameLive.set(false);
    active.set('start');
    go.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideTranslateService(),
        { provide: BetaService, useValue: { state: signal({ verse: true, codex: true, shell }), isEnabled: () => () => shell } },
        { provide: HqPageNavService, useValue: { pages: HQ_PAGES, href: hqPageHref, go, active } },
        { provide: HqAppConnectionService, useValue: { gameLive } },
        { provide: EventHqService, useValue: { hasOpen: signal(false), ensure: () => undefined } },
      ],
    });
    const f = TestBed.createComponent(HqPageBarComponent);
    f.detectChanges();
    return f;
  }
  const tabs = (el: HTMLElement) => Array.from(el.querySelectorAll('a.tab')) as HTMLAnchorElement[];

  // The test window is 1280px wide, wider than the 720px phone query that moves the bar, so the
  // stacking itself (bottom offset above the docked fusion bar) cannot be measured here; it was
  // measured in a 390px phone viewport. What the spec pins is the switch that selects that rule.
  it('stacks above the docked fusion bar only with the beta shell (class switch)', () => {
    expect((setup(true).nativeElement as HTMLElement).classList).toContain('above-bar');
    TestBed.resetTestingModule();
    expect((setup(false).nativeElement as HTMLElement).classList).not.toContain('above-bar');
  });

  it('five tabs, each a real anchor to its page route and named for assistive tech', () => {
    const list = tabs(setup(true).nativeElement);
    expect(list.map((a) => a.getAttribute('href'))).toEqual(['/hq', '/hq/storage', '/hq/now', '/hq/plan', '/hq/stats']);
    expect(list.every((a) => !!a.getAttribute('aria-label'))).toBe(true);
  });

  it('aria-current="page" follows the route; a click goes through the page navigation', () => {
    const f = setup(true);
    const el = f.nativeElement as HTMLElement;
    expect(tabs(el).map((a) => a.getAttribute('aria-current'))).toEqual(['page', null, null, null, null]);
    active.set('inventar');
    f.detectChanges();
    expect(tabs(el).map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page', null, null, null]);
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true });
    tabs(el)[3].addEventListener('click', (e) => e.preventDefault(), { once: true });
    tabs(el)[3].dispatchEvent(ev);
    expect(go).toHaveBeenCalledWith(ev, 'planen');
  });

  it('the Now tab carries the green live dot only while the game sends live data', () => {
    const f = setup(true);
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('.livedot')).toBeNull();
    gameLive.set(true);
    f.detectChanges();
    const dot = el.querySelector('.livedot');
    expect(dot?.closest('a')?.getAttribute('href')).toBe('/hq/now');
    expect(el.querySelectorAll('.livedot').length).toBe(1);
  });

  describe('in the phone bottom lane (390px)', () => {
    useViewport(390, 844);
    const root = document.documentElement;
    const pageRow = () => root.style.getPropertyValue('--sc-lane-page-h');
    // The lane's tokens live in styles.scss, which a spec does not load: give the bar its offset here.
    beforeEach(() => root.style.setProperty('--sc-lane-page-bottom', '80px'));
    afterEach(() => {
      TestBed.resetTestingModule();
      for (const v of ['--sc-lane-page-bottom', '--sc-lane-page-h', '--sc-lane-shell-h', '--sc-lane-transient-h', '--sc-lane-reserve', '--sc-lane-page-end']) root.style.removeProperty(v);
    });

    it('docks into the page row at the offset the lane gives it, and gives the row back while hidden and when it leaves', () => {
      const f = setup(true);
      const el = f.nativeElement as HTMLElement;
      document.body.appendChild(el);
      TestBed.tick();
      expect(getComputedStyle(el).position).toBe('sticky');
      expect(getComputedStyle(el).bottom).toBe('80px');
      expect(el.offsetHeight).toBeGreaterThan(40);
      expect(pageRow()).toBe(`${el.offsetHeight + 8}px`);
      f.componentInstance.hidden.set(true);
      f.detectChanges();
      expect(pageRow()).toBe('0px');
      f.componentInstance.hidden.set(false);
      f.detectChanges();
      expect(pageRow()).toBe(`${el.offsetHeight + 8}px`);
      f.destroy();
      expect(pageRow()).toBe('0px');
    });
  });
});
