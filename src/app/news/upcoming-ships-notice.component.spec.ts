import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { signal } from '@angular/core';

import { UpcomingShip, UpcomingShipsService } from '../codex/upcoming-ships.service';
import { UpcomingShipsNoticeComponent } from './upcoming-ships-notice.component';
import { PatchNewShipsService } from './patch-new-ships.service';
import { PatchNewShips } from './patch-new-ships';

const ship = (id: string, over: Partial<UpcomingShip> = {}): UpcomingShip => ({
  id, name: `Ship ${id}`, manufacturer: null, manufacturerCode: null, productionStatus: null,
  type: null, focus: null, rsiUrl: null, thumbnail: null, thumbnails: [], ...over,
} as UpcomingShip);

class FakeUpcoming {
  readonly added = signal<UpcomingShip[]>([]);
  readonly wishedUpdates = signal<UpcomingShip[]>([]);
  readonly wished = signal<ReadonlySet<string>>(new Set());
  readonly feed = signal<object | null>({ ships: [] });
  readonly diff = () => ({ added: this.added(), wishedUpdates: this.wishedUpdates() });
  readonly notificationCount = () => this.added().length + this.wishedUpdates().length;
  readonly refresh = vi.fn().mockName('refresh').mockResolvedValue(undefined);
  readonly acknowledge = vi.fn().mockName('acknowledge');
  isWished(id: string): boolean {
    return this.wished().has(id);
  }
}

class FakePatchShips {
  readonly data = signal<PatchNewShips | null>(null);
  readonly seen = signal(false);
  readonly unseen = () => (this.seen() || !this.data()?.ships.length ? null : this.data());
  readonly ensureLoaded = vi.fn().mockName('ensureLoaded').mockResolvedValue(undefined);
  readonly acknowledge = vi.fn().mockName('acknowledge').mockImplementation(() => this.seen.set(true));
}

describe('UpcomingShipsNoticeComponent', () => {
  let svc: FakeUpcoming;
  let patchSvc: FakePatchShips;

  beforeEach(() => {
    svc = new FakeUpcoming();
    patchSvc = new FakePatchShips();
    TestBed.configureTestingModule({
      imports: [UpcomingShipsNoticeComponent],
      providers: [provideRouter([]), provideTranslateService({}), { provide: UpcomingShipsService, useValue: svc },
        { provide: PatchNewShipsService, useValue: patchSvc }],
    });
  });

  function render() {
    const f = TestBed.createComponent(UpcomingShipsNoticeComponent);
    f.detectChanges();
    return f;
  }
  const $ = (f: { nativeElement: HTMLElement }, sel: string) => f.nativeElement.querySelector<HTMLElement>(sel);

  it('renders nothing without a delta — no empty box', () => {
    const f = render();
    expect($(f, '.notice')).toBeNull();
  });

  it('loads the feed silently when it has none yet, and not when it has', () => {
    svc.feed.set(null);
    render();
    expect(svc.refresh).toHaveBeenCalledTimes(1);
    expect(svc.refresh).toHaveBeenCalledWith(true);
    svc.refresh.mockClear();
    svc.feed.set({ ships: [] });
    render();
    expect(svc.refresh).not.toHaveBeenCalled();
  });

  it('lists added ships, marks wished ships, and links to the upcoming list', () => {
    svc.added.set([ship('a'), ship('b')]);
    svc.wished.set(new Set(['b']));
    const f = render();
    expect($(f, '.notice')!.textContent).toContain('news.upcomingShips.addedMany');
    const names = Array.from(f.nativeElement.querySelectorAll('.ship .nm')).map((n) => (n as HTMLElement).textContent!.trim());
    expect(names).toEqual(['Ship a', 'Ship b']);
    expect(f.nativeElement.querySelectorAll('.ship.wish').length).toBe(1);
    expect($(f, 'a.cta')!.getAttribute('href')).toBe('/codex/upcoming');
  });

  it('uses the singular key for one ship', () => {
    svc.added.set([ship('a')]);
    expect($(render(), '.notice')!.textContent).toContain('news.upcomingShips.addedOne');
  });

  it('collapses beyond six names into a "+N more" entry', () => {
    svc.added.set(Array.from({ length: 9 }, (_, i) => ship(`s${i}`)));
    const f = render();
    expect(f.nativeElement.querySelectorAll('.ship:not(.more)').length).toBe(6);
    expect($(f, '.ship.more')!.textContent).toContain('news.upcomingShips.more');
  });

  it('shows wished-ship status updates with a translated status label', () => {
    svc.wishedUpdates.set([ship('a', { productionStatus: 'flight-ready' })]);
    const f = render();
    expect($(f, '.notice')!.textContent).toContain('news.upcomingShips.wishedUpdated');
    expect($(f, '.st')!.textContent!.trim()).toBe('codex.upcoming.status.flightReady');
  });

  it('acknowledges through the dismiss button', () => {
    svc.added.set([ship('a')]);
    const f = render();
    const btn = (f.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.head button')!;
    expect(btn.getAttribute('aria-label')).toBe('news.upcomingShips.dismiss');
    btn.click();
    expect(svc.acknowledge).toHaveBeenCalled();
  });

  describe('the new ships of the patch (#510)', () => {
    const fivePointOh: PatchNewShips = {
      patch: '5.0.0',
      ships: [
        { className: 'ANVL_Auxilia', name: 'Anvil HM6 Auxilia' },
        { className: 'GRIN_MFC', name: 'Greycat MFC' },
        { className: 'MISC_Raptor_Cargo', name: 'MISC PELICAN' },
        { className: 'MISC_Raptor', name: 'MISC RAPTOR' },
        { className: 'ORIG_m60', name: 'Origin M60' },
      ],
      editions: 7,
    };

    it('loads them silently on init', () => {
      render();
      expect(patchSvc.ensureLoaded).toHaveBeenCalledTimes(1);
    });

    it('lists every new ship as a Codex link, under the patch title, with the edition count', () => {
      patchSvc.data.set(fivePointOh);
      const f = render();
      expect($(f, 'h2')!.textContent).toContain('news.upcomingShips.titlePatch');
      expect($(f, '.notice')!.textContent).toContain('news.upcomingShips.patchMany');
      const links = Array.from((f.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a.ship'));
      expect(links.map((a) => a.textContent!.trim())).toEqual(fivePointOh.ships.map((s) => s.name));
      expect(links[4].getAttribute('href')).toBe('/codex/ship/ORIG_m60');
      expect($(f, '.line.sub')!.textContent).toContain('news.upcomingShips.patchEditions');
    });

    it('does not repeat a patch ship that the cached matrix delta still lists', () => {
      patchSvc.data.set(fivePointOh);
      svc.added.set([ship('m60', { name: 'M60' }), ship('raptor', { name: 'RAPTOR' }), ship('arr', { name: 'Arrastra' })]);
      const f = render();
      const names = Array.from(f.nativeElement.querySelectorAll('li.ship .nm')).map((n) => (n as HTMLElement).textContent!.trim());
      expect(names).toEqual(['Arrastra']);
      expect($(f, '.notice')!.textContent).toContain('news.upcomingShips.addedOne');
    });

    it('dismiss acknowledges both parts and hides the notice', () => {
      patchSvc.data.set(fivePointOh);
      const f = render();
      f.nativeElement.querySelector('.head button').click();
      f.detectChanges();
      expect(patchSvc.acknowledge).toHaveBeenCalled();
      expect(svc.acknowledge).toHaveBeenCalled();
      expect($(f, '.notice')).toBeNull();
    });
  });
});
