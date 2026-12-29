import type { Mock } from 'vitest';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { SammlungService } from '../hq/nachschub/sammlung.service';
import { ApplicationRef, signal } from '@angular/core';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { RoleService } from '../auth/role.service';
import { StarscapeComponent } from './starscape.component';
import { StarscapeFilterId, StarscapeService, Wallpaper } from './starscape.service';
import { AuthService } from '../auth/auth.service';
import { StarscapeVotesService } from './starscape-votes.service';
import { By } from '@angular/platform-browser';
import { ScTooltipDirective } from '../shared/tooltip/sc-tooltip.directive';
import { installFrameClock } from '../testing/frames';

function wallpaper(id: string): Wallpaper {
  return {
    imageId: id,
    sourceUrl: `https://media.robertsspaceindustries.com/${id}/source.jpg`,
    previewUrl: `https://media.robertsspaceindustries.com/${id}/cover.jpg`,
    title: `Wallpaper ${id}`,
    series: 'Release Info',
    articleUrl: 'https://robertsspaceindustries.com/comm-link/1',
    publishedAt: '2026-07-01T00:00:00Z',
  };
}

/** Only the surface StarscapeComponent actually reads. */
function serviceStub(wallpapers: Wallpaper[]) {
  return {
    wallpapers: signal(wallpapers),
    total: signal(wallpapers.length),
    loading: signal(false),
    error: signal<string | null>(null),
    timedOut: signal(false),
    filter: signal<StarscapeFilterId>('all'),
    settledView: signal<StarscapeFilterId | null>('all'),
    hasMore: signal(false),
    desktopRelease: signal(null),
    ringReleases: signal([]),
    loadRingReleases: vi.fn().mockName('loadRingReleases').mockResolvedValue(undefined),
    loadDesktopRelease: vi.fn().mockName('loadDesktopRelease').mockResolvedValue(undefined),
    load: vi.fn().mockName('load').mockResolvedValue(undefined),
    setFilter: vi.fn().mockName('setFilter').mockResolvedValue(undefined),
    loadOne: vi.fn().mockName('loadOne').mockResolvedValue(null),
    loadMany: vi.fn().mockName('loadMany').mockResolvedValue([]),
  };
}

/** Only the surface the gallery + the vote button actually read. */
function votesStub(opts: { canVote?: boolean; counts?: Record<string, number>; mine?: string[] } = {}) {
  return {
    counts: signal<ReadonlyMap<string, number>>(new Map(Object.entries(opts.counts ?? {}))),
    mine: signal<ReadonlySet<string>>(new Set(opts.mine ?? [])),
    busy: signal<ReadonlySet<string>>(new Set<string>()),
    topOnly: signal(false),
    topWallpapers: signal<readonly Wallpaper[]>([]),
    topLoading: signal(false),
    topLimit: 7,
    canVote: signal(opts.canVote ?? true),
    syncCounts: vi.fn().mockName('syncCounts').mockResolvedValue(undefined),
    toggle: vi.fn().mockName('toggle').mockResolvedValue(undefined),
    loadTop: vi.fn().mockName('loadTop').mockResolvedValue(undefined),
    loadPreference: vi.fn().mockName('loadPreference').mockResolvedValue(undefined),
    setTopOnly: vi.fn().mockName('setTopOnly').mockResolvedValue(undefined),
  };
}

describe('StarscapeComponent', () => {
  const first = wallpaper('abc123');

  const signedIn = signal(true);
  const newSammlung = () => ({ load: async () => undefined, gallery: signal<ReadonlySet<string>>(new Set<string>()), loaded: signal(true) });
  let sammlungStub = newSammlung();
  beforeEach(() => {
    sammlungStub = newSammlung();
  });

  function configure(
    svc: ReturnType<typeof serviceStub>,
    queryParams: Record<string, string> = {},
    votes: ReturnType<typeof votesStub> = votesStub(),
  ): void {
    signedIn.set(true);
    TestBed.configureTestingModule({
      imports: [StarscapeComponent],
      providers: [
        provideTranslateService(),
        provideNoopAnimations(),
        { provide: StarscapeService, useValue: svc },
        { provide: StarscapeVotesService, useValue: votes },
        { provide: SammlungService, useValue: sammlungStub },
        { provide: RoleService, useValue: { role: signal('viewer') } },
        { provide: AuthService, useValue: { isAuthenticated: signedIn, user: signal(null) } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(queryParams) } },
        },
      ],
    });
  }

  function setup(
    svc = serviceStub([first]),
    queryParams: Record<string, string> = {},
    votes: ReturnType<typeof votesStub> = votesStub(),
  ): ComponentFixture<StarscapeComponent> {
    configure(svc, queryParams, votes);
    const f = TestBed.createComponent(StarscapeComponent);
    f.detectChanges();
    return f;
  }

  // Chrome on Windows implements Web Share, so `navigator.share` lives on the
  // prototype and cannot be deleted — the "no share sheet" cases have to shadow
  // it with an own `undefined` property instead.
  const stubbed: string[] = [];
  function stubNavigator(key: 'share' | 'clipboard', value: unknown): void {
    Object.defineProperty(navigator, key, { value, configurable: true });
    if (!stubbed.includes(key)) stubbed.push(key);
  }

  afterEach(() => {
    for (const key of stubbed.splice(0)) {
      delete (navigator as unknown as Record<string, unknown>)[key];
    }
    TestBed.resetTestingModule();
  });

  it('pins the light post variant for phones via a <picture> source', () => {
    const f = setup();
    const source = f.nativeElement.querySelector('.tile picture source') as HTMLSourceElement;
    expect(source).not.toBeNull();
    // A `sizes` hint is multiplied by the device pixel ratio, so it cannot keep a
    // DPR-3 phone off the 1140w cover — only an explicit media source can.
    //
    // The pin stops at 480px: past it a tile is 350-608px wide on DPR-2 hardware,
    // where the 500w post is under 1x CSS density and looks soft. Widening it back
    // to the 900px it used to be re-blurs every tablet (feedback 4e54ad2c).
    expect(source.media).toBe('(max-width: 480px)');
    expect(source.getAttribute('srcset')).toBe(
      'https://media.robertsspaceindustries.com/abc123/post.jpg',
    );
    f.destroy();
  });

  it('sizes the tile slot as the single full-width phone column it now is', () => {
    const f = setup();
    const img = f.nativeElement.querySelector('.tile picture img') as HTMLImageElement;
    // 95vw, not the 48vw of the two-column phone grid that rendered every
    // ultrawide wallpaper as a ~75px stripe (feedback 4e54ad2c).
    expect(img.getAttribute('sizes')).toBe('(max-width: 640px) 95vw, (max-width: 900px) 46vw, 300px');
    f.destroy();
  });

  it('shapes loading placeholders by aspect ratio so they match the column width', () => {
    const f = setup();
    const c = f.componentInstance;
    // A ratio, never a pixel height: a fixed height tuned for a 260px desktop
    // column painted a 200-340px block in a phone column and then snapped down to
    // the real ~150px image, reflowing the whole page on every decode.
    const ratios = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => Number(c.skelRatio(i)));
    for (const r of ratios) expect(r).toBeGreaterThan(1); // landscape art, always
    expect(ratios[10]).toBe(ratios[0]); // cycles
    f.destroy();
  });

  it('builds a deep link to the wallpaper for sharing', () => {
    const f = setup();
    expect(f.componentInstance.shareUrl(first)).toBe(
      `${location.origin}/verse/gallery?image=abc123`,
    );
    f.destroy();
  });

  it('reopens a shared wallpaper from ?image=', fakeAsync(() => {
    const other = wallpaper('deep42');
    const svc = serviceStub([first]);
    svc.loadOne.mockResolvedValue(other);
    const f = setup(svc, { image: 'deep42' });
    tick();
    f.detectChanges();
    expect(svc.loadOne).toHaveBeenCalledWith('deep42');
    expect(f.componentInstance.active()).toEqual(other);
    f.destroy();
  }));

  it('hands the wallpaper to the native share sheet when one exists', async () => {
    const f = setup();
    const share = vi.fn().mockName('share').mockResolvedValue(undefined);
    stubNavigator('share', share);
    await f.componentInstance.share(first);
    expect(share).toHaveBeenCalledWith({
      title: 'Wallpaper abc123',
      url: `${location.origin}/verse/gallery?image=abc123`,
    });
    // The native sheet is its own confirmation — no inline hint.
    expect(f.componentInstance.shareHint()).toBeNull();
    f.destroy();
  });

  it('falls back to the clipboard with a localized confirmation', async () => {
    const f = setup();
    stubNavigator('share', undefined);
    const writeText = vi.fn().mockName('writeText').mockResolvedValue(undefined);
    stubNavigator('clipboard', { writeText });
    await f.componentInstance.share(first);
    expect(writeText).toHaveBeenCalledWith(`${location.origin}/verse/gallery?image=abc123`);
    expect(f.componentInstance.shareHint()).toBe('starscape.share.copied');
    f.destroy();
  });

  it('reports a failed copy instead of claiming success', async () => {
    const f = setup();
    stubNavigator('share', undefined);
    stubNavigator('clipboard', { writeText: () => Promise.reject(new Error('denied')) });
    await f.componentInstance.share(first);
    expect(f.componentInstance.shareHint()).toBe('starscape.share.failed');
    f.destroy();
  });

  it('says so when there is neither a share sheet nor a clipboard', async () => {
    const f = setup();
    stubNavigator('share', undefined);
    stubNavigator('clipboard', undefined);
    await f.componentInstance.share(first);
    expect(f.componentInstance.shareHint()).toBe('starscape.share.failed');
    f.destroy();
  });

  /* ---------------------------------------------------------------- *
   * "Ich sehe nur graue blaue balken" (admin feedback 4e54ad2c round 3).
   *
   * Every one of these pins the same rule: a shimmering placeholder may
   * never be the page's final state. Whatever goes wrong — the request,
   * one preview, or all of them — the grid has to end up saying so and
   * offering a way out.
   * ---------------------------------------------------------------- */

  it('offers a retry instead of leaving a failed page load as a dead end', () => {
    const svc = serviceStub([]);
    svc.error.set('errors.network');
    const f = setup(svc);
    const card = f.nativeElement.querySelector('.err') as HTMLElement;
    expect(card).not.toBeNull();
    // The translated kind of failure, never the raw message.
    expect(card.querySelector('.err-detail')?.textContent).toContain('errors.network');
    (card.querySelector('button') as HTMLButtonElement).click();
    expect(svc.load).toHaveBeenCalledWith(true);
    f.destroy();
  });

  it('does not print our own deadline marker as if it were a server message', () => {
    const svc = serviceStub([]);
    svc.error.set('errors.timeout');
    svc.timedOut.set(true);
    const f = setup(svc);
    // The localized headline carries the meaning; an untranslated internal
    // string has no business on screen.
    expect(f.nativeElement.querySelector('.err-detail')).toBeNull();
    expect(f.nativeElement.querySelector('.err')).not.toBeNull();
    f.destroy();
  });

  it('asks for the failed page again instead of shrinking the wall to its first one', () => {
    const svc = serviceStub([wallpaper('a'), wallpaper('b')]);
    svc.error.set('errors.network');
    const f = setup(svc);
    svc.load.mockClear();
    f.componentInstance.reload();
    expect(svc.load).toHaveBeenLastCalledWith(false);
    svc.wallpapers.set([]);
    f.componentInstance.reload();
    expect(svc.load).toHaveBeenLastCalledWith(true);
    f.destroy();
  });

  it('keeps a broken preview visible as a stated failure with a retry', () => {
    const f = setup();
    const c = f.componentInstance;
    c.onBroken('abc123');
    f.detectChanges();
    const failed = f.nativeElement.querySelector('.tile-failed') as HTMLElement;
    expect(failed).not.toBeNull();

    const before = c.lowResFor(first.previewUrl, first.imageId);
    const ev = new MouseEvent('click', { cancelable: true, bubbles: true });
    (failed.querySelector('.tf-retry') as HTMLButtonElement).dispatchEvent(ev);
    f.detectChanges();

    // The tile is an anchor to the CDN original — a retry must not navigate.
    expect(ev.defaultPrevented).toBe(true);
    expect(c.broken().has('abc123')).toBe(false);
    // A changed url is what makes the browser re-run its selection; a fragment
    // does that without altering the request the CDN actually receives.
    expect(c.lowResFor(first.previewUrl, first.imageId)).not.toBe(before);
    expect(c.lowResFor(first.previewUrl, first.imageId).split('#')[0]).toBe(before);
    f.destroy();
  });

  it('never demotes a tile that already painted to "broken"', () => {
    const f = setup();
    const c = f.componentInstance;
    c.onLoad('abc123');
    c.onBroken('abc123');
    expect(c.broken().has('abc123')).toBe(false);
    f.destroy();
  });

  it('says the pictures are not arriving once the rows have waited long enough', fakeAsync(() => {
    const f = setup();
    expect(f.componentInstance.imagesStalled()).toBe(false);
    tick(21000);
    f.detectChanges();
    expect(f.componentInstance.imagesStalled()).toBe(true);
    expect(f.nativeElement.querySelector('.stalled')).not.toBeNull();
    f.destroy();
  }));

  it('stays quiet when a preview did arrive, however slowly', fakeAsync(() => {
    const f = setup();
    f.componentInstance.onLoad('abc123');
    tick(21000);
    f.detectChanges();
    expect(f.componentInstance.imagesStalled()).toBe(false);
    expect(f.nativeElement.querySelector('.stalled')).toBeNull();
    f.destroy();
  }));

  /* ---------------------------------------------------------------- *
   * Thumbs-up + "Top 7 only" (admin feedback 058468f7).
   * ---------------------------------------------------------------- */

  it('moves focus into the lightbox and hands it back to the tile on close (AUD-156)', () => {
    const clock = installFrameClock();
    const f = setup();
    const tile = f.nativeElement.querySelector('a.tile') as HTMLAnchorElement;
    tile.focus();
    expect(document.activeElement).toBe(tile);

    f.componentInstance.open(first);
    f.detectChanges();
    // The page keeps timers running (fill, arrival watchdog), so whenStable never
    // settles here; a tick runs the directive's afterNextRender directly.
    TestBed.inject(ApplicationRef).tick();
    const box = f.nativeElement.querySelector('sc-lightbox [role="dialog"]') as HTMLElement;
    expect(document.activeElement, 'container focus, so the name is read first').toBe(box);
    expect(box.getAttribute('aria-label')).toBeTruthy();

    f.componentInstance.close();
    f.detectChanges();
    clock.runFrame();
    expect(document.activeElement).toBe(tile);
    f.destroy();
  });

  it('puts the thumbs-up NEXT TO the tile link, never inside it', () => {
    const f = setup();
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    expect(button).not.toBeNull();
    // A <button> nested in the tile's <a> would be invalid HTML and would eat
    // the anchor's middle-click / "open in new tab" behaviour.
    expect(button.closest('a')).toBeNull();
    expect(button.closest('.tile-wrap')).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    f.destroy();
  });

  it('votes on click without following the tile link', () => {
    const votes = votesStub();
    const f = setup(serviceStub([first]), {}, votes);
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    const ev = new MouseEvent('click', { cancelable: true, bubbles: true });
    button.dispatchEvent(ev);
    expect(votes.toggle).toHaveBeenCalledWith('abc123');
    expect(ev.defaultPrevented).toBe(true);
    f.destroy();
  });

  it('shows the public tally to a signed-out visitor but disables the vote', () => {
    const votes = votesStub({ canVote: false, counts: { abc123: 3 } });
    const f = setup(serviceStub([first]), {}, votes);
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-label')).toContain('starscape.vote.signedOut');
    expect(button.textContent).toContain('3');
    f.destroy();
  });

  it('marks a cast vote as pressed so it reads as state, not decoration', () => {
    const votes = votesStub({ counts: { abc123: 1 }, mine: ['abc123'] });
    const f = setup(serviceStub([first]), {}, votes);
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.classList).toContain('voted');
    // Kept visible on desktop too - otherwise you cannot see what you liked
    // without hovering every tile.
    expect((button.closest('sc-vote-button') as HTMLElement).classList).toContain('is-voted');
    f.destroy();
  });

  /* ---------------------------------------------------------------- *
   * The tally is EVERYBODY'S (admin feedback bfd2149a).
   * ---------------------------------------------------------------- */

  it('shows the public tally even at zero, so a missing count cannot pass for none', () => {
    const f = setup(serviceStub([first]), {}, votesStub({ counts: {} }));
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    expect(button.querySelector('.vote-count')).not.toBeNull();
    expect(button.textContent).toContain('0');
    expect(button.getAttribute('aria-label')).toContain('starscape.vote.totalNone');
    f.destroy();
  });

  it("says the number is everyone's total, and separately that the caller voted", () => {
    const votes = votesStub({ counts: { abc123: 5 }, mine: ['abc123'] });
    const f = setup(serviceStub([first]), {}, votes);
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    const label = button.getAttribute('aria-label') ?? '';
    // The count phrase and the "your vote is included" phrase are distinct: the
    // whole complaint was that one bare digit cannot say which of the two it is.
    expect(label).toContain('starscape.vote.total');
    expect(label).toContain('starscape.vote.mine');
    // Hover has no touch equivalent, so the number itself stays on the button.
    expect(button.textContent).toContain('5');
    // The app tooltip mirrors aria-label - it is the desktop surface for it. It sits on
    // the wrapper: a disabled button (signed out, busy) gets no pointer events.
    const wrap = f.debugElement.query(By.css('sc-vote-button .vote-wrap'));
    expect(wrap.injector.get(ScTooltipDirective).scTooltip()).toBe(label);
    expect(button.hasAttribute('title')).toBe(false);
    f.destroy();
  });

  it("singular tally does not read '1 votes'", () => {
    const f = setup(serviceStub([first]), {}, votesStub({ counts: { abc123: 1 } }));
    const button = f.nativeElement.querySelector('sc-vote-button .vote') as HTMLButtonElement;
    expect(button.getAttribute('aria-label')).toContain('starscape.vote.totalOne');
    f.destroy();
  });

  it('keeps the ranking tallies visible without hover in the Community Top view', () => {
    const svc = serviceStub([wallpaper('top001')]);
    svc.filter.set('top');
    const f = setup(svc, {}, votesStub({ counts: { top001: 4 } }));
    const host = f.nativeElement.querySelector('sc-vote-button.tile-vote') as HTMLElement;
    expect(host.classList).toContain('always-on');
    expect(host.textContent).toContain('4');
    f.destroy();
  });

  /** The four views are one app-styled segment in the page head (concept 20261115-2122 d1-segment). */
  function segmentsOf(host: HTMLElement): HTMLButtonElement[] {
    return Array.from(host.querySelectorAll<HTMLButtonElement>('header sc-starscape-filter-segment .seg-btn'));
  }

  it('offers exactly the four views as a segment in the head, no dropdown row and no Sammlung strip', () => {
    const f = setup();
    const host = f.nativeElement as HTMLElement;
    const segs = segmentsOf(host);
    expect(segs.length).toBe(4);
    expect(segs[0].getAttribute('aria-checked')).toBe('true');
    expect(segs.map((b) => b.textContent?.trim())).toEqual([
      'starscape.filter.all', 'starscape.filter.newest', 'starscape.filter.top', 'starscape.filter.sammlung',
    ]);
    expect(host.textContent).not.toContain('starscape.filter.mine');
    expect(host.querySelector('.top-toggle')).toBeNull();
    expect(host.querySelector('sc-select')).toBeNull();
    expect(host.querySelector('.controls')).toBeNull();
    expect(host.querySelector('sc-sammlung-strip')).toBeNull();
    f.destroy();
  });

  it('picks a view by its stable id; Sammlung is the "mine" view', () => {
    const svc = serviceStub([first]);
    const f = setup(svc);
    const host = f.nativeElement as HTMLElement;
    segmentsOf(host)[2].click();
    expect(svc.setFilter).toHaveBeenCalledWith('top');
    segmentsOf(host)[3].click();
    expect(svc.setFilter).toHaveBeenCalledWith('mine');
    f.destroy();
  });

  it('keeps Sammlung visible but not pickable while signed out', () => {
    const svc = serviceStub([first]);
    configure(svc);
    signedIn.set(false);
    const f = TestBed.createComponent(StarscapeComponent);
    f.detectChanges();
    const mine = segmentsOf(f.nativeElement as HTMLElement)[3];
    expect(mine.getAttribute('aria-disabled')).toBe('true');
    mine.click();
    expect(svc.setFilter).not.toHaveBeenCalled();
    f.destroy();
  });

  it('falls back to All when the user signs out inside the Sammlung', () => {
    const svc = serviceStub([first]);
    svc.filter.set('mine');
    const f = setup(svc);
    signedIn.set(false);
    f.detectChanges();
    expect(svc.setFilter).toHaveBeenCalledWith('all');
    f.destroy();
  });

  it('says what an empty Sammlung means instead of the generic empty text', () => {
    const svc = serviceStub([]);
    svc.filter.set('mine');
    const f = setup(svc);
    expect(f.nativeElement.querySelector('.empty')?.textContent).toContain('starscape.filter.emptySammlung');
    f.destroy();
  });

  it('holds the old tiles through a view switch - no skeleton, no empty flash - then fades the new wall in', () => {
    const svc = serviceStub([first, wallpaper('def456')]);
    const f = setup(svc);
    const host = f.nativeElement as HTMLElement;
    // What StarscapeService.setFilter does synchronously: new id, rows dropped, request running.
    svc.filter.set('top');
    svc.settledView.set(null);
    svc.wallpapers.set([]);
    svc.loading.set(true);
    f.detectChanges();
    expect(host.querySelectorAll('.wall .tile').length).toBe(2);
    expect(host.querySelector('.wall')!.classList).toContain('switching');
    expect(host.querySelector('.skel-tile')).toBeNull();
    expect(host.querySelector('.empty')).toBeNull();
    // The new view's first page lands.
    svc.wallpapers.set([wallpaper('top001')]);
    svc.settledView.set('top');
    svc.loading.set(false);
    f.detectChanges();
    const wall = host.querySelector('.wall')!;
    expect(wall.classList).not.toContain('switching');
    expect(wall.classList).toContain('arrive');
    expect(host.querySelectorAll('.wall .tile').length).toBe(1);
    f.destroy();
  });

  it('a switch to a view that turns out empty ends on its empty state, not on the held tiles', () => {
    const svc = serviceStub([first]);
    const f = setup(svc);
    const host = f.nativeElement as HTMLElement;
    svc.filter.set('mine');
    svc.settledView.set(null);
    svc.wallpapers.set([]);
    svc.loading.set(true);
    f.detectChanges();
    expect(host.querySelectorAll('.wall .tile').length).toBe(1);
    svc.settledView.set('mine');
    svc.loading.set(false);
    f.detectChanges();
    expect(host.querySelectorAll('.wall .tile').length).toBe(0);
    expect(host.querySelector('.empty')?.textContent).toContain('starscape.filter.emptySammlung');
    f.destroy();
  });

  it('stages a cold first load: announced Neu in der Galerie, announced Sammlung, then the rest', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      const svc = serviceStub([]);
      svc.loading.set(true);
      sammlungStub.gallery.set(new Set(['mine01']));
      const f = setup(svc);
      const host = f.nativeElement as HTMLElement;
      const fresh = { ...wallpaper('new001'), publishedAt: new Date(Date.now() - 86_400_000).toISOString() };
      svc.wallpapers.set([fresh, wallpaper('mine01'), wallpaper('old001')]);
      svc.loading.set(false);
      f.detectChanges();
      expect(host.querySelector('.wall-stage')!.classList).toContain('stg');
      const words = Array.from(host.querySelectorAll('.sc-nr-veil .sc-nr-word')).map((w) => w.textContent?.trim());
      expect(words).toEqual(['verse.reveal.gallery', 'starscape.stage.sammlung']);
      const wraps = Array.from(host.querySelectorAll<HTMLElement>('.tile-wrap'));
      const delay = (el: HTMLElement) => parseFloat(el.style.getPropertyValue('--sc-nr-d'));
      expect(wraps.every((w) => w.classList.contains('sc-nr-item'))).toBe(true);
      expect(wraps[0].classList).toContain('sc-nr-mark');
      expect(wraps[1].classList).toContain('sc-nr-mark');
      expect(wraps[2].classList).not.toContain('sc-nr-mark');
      expect(delay(wraps[0])).toBeLessThan(delay(wraps[1]));
      expect(delay(wraps[1])).toBeLessThan(delay(wraps[2]));
      // One-shot: the staging class is gone once the timeline has played.
      vi.advanceTimersByTime(5000);
      f.detectChanges();
      expect(host.querySelector('.wall-stage')!.classList).not.toContain('stg');
      expect(host.querySelector('.sc-nr-veil')).toBeNull();
      f.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not replay the staged load when the rows were already there (coming back to the page)', () => {
    const svc = serviceStub([first]);
    const f = setup(svc);
    expect((f.nativeElement as HTMLElement).querySelector('.wall-stage')!.classList).not.toContain('stg');
    f.destroy();
  });

  it('pitches the desktop app nowhere inside the Verse gallery', () => {
    configure(serviceStub([first]));
    const f = TestBed.createComponent(StarscapeComponent);
    f.componentRef.setInput('embedded', true);
    f.detectChanges();
    expect(f.nativeElement.querySelector('sc-starscape-app-promo')).toBeNull();
    expect(f.nativeElement.querySelector('sc-app-download-menu')).toBeNull();
    f.destroy();
  });

  it('lays the wall out as a grid that continues downwards, not as balanced columns', () => {
    const f = setup();
    const wall = f.nativeElement.querySelector('.wall') as HTMLElement;
    expect(getComputedStyle(wall).display).toBe('grid');
    f.destroy();
  });

  it('auto-loads the next page when the scroll marker comes into view, once at a time', () => {
    const observers: { cb: IntersectionObserverCallback; disconnect: Mock }[] = [];
    const Original = window.IntersectionObserver;
    (window as unknown as { IntersectionObserver: unknown }).IntersectionObserver = class {
      disconnect = vi.fn().mockName('disconnect');
      constructor(public cb: IntersectionObserverCallback) {
        observers.push(this);
      }
      observe(): void {}
      unobserve(): void {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    };
    try {
      const svc = serviceStub([first]);
      svc.hasMore.set(true);
      const f = setup(svc);
      const fire = () =>
        observers[observers.length - 1].cb(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        );
      svc.load.mockClear();
      fire();
      expect(svc.load).toHaveBeenCalledTimes(1);
      // While a page is in flight, further hits are ignored.
      svc.loading.set(true);
      fire();
      expect(svc.load).toHaveBeenCalledTimes(1);
      // ...and so is a failed state (no endless retry loop).
      svc.loading.set(false);
      svc.error.set('errors.network');
      fire();
      expect(svc.load).toHaveBeenCalledTimes(1);
      // The button stays as the fallback.
      expect(f.nativeElement.querySelector('button.more')).not.toBeNull();
      const marker = observers[observers.length - 1];
      f.destroy();
      // Only the scroll marker's own observer: the skeleton tiles' page-wide observer (scNeuroField's registry) lives
      // for the whole page by design and lands in this mock only when this test happens to run first (random order).
      expect(vi.mocked(marker.disconnect)).toHaveBeenCalled();
    } finally {
      window.IntersectionObserver = Original;
    }
  });

  /* ---------------------------------------------------------------- *
   * Coming back to the tab must not stutter (admin feedback 2bf4ab11).
   *
   * The gallery's rows live in a root service, so re-entering the page
   * re-renders every page the visitor had paged in. Both halves of the
   * fix are pinned here: the wall is built a page per frame, and a tile
   * that already decoded is not rebuilt from its skeleton.
   * ---------------------------------------------------------------- */

  it('opens the wall a page at a time instead of building every loaded page at once', fakeAsync(() => {
    const svc = serviceStub(Array.from({ length: 60 }, (_, i) => wallpaper(`w${i}`)));
    const f = setup(svc);
    const painted = (): number => f.nativeElement.querySelectorAll('.tile-wrap').length;

    // First frame: the shell and one page. Six "load more" clicks used to mean
    // ~144 tiles built between two frames before anything could be shown.
    expect(painted()).toBe(24);

    tick(16);
    f.detectChanges();
    expect(painted()).toBe(48);

    tick(16);
    f.detectChanges();
    expect(painted()).toBe(60);

    // ...and the fill stops there rather than queueing frames forever.
    tick(16);
    f.detectChanges();
    expect(painted()).toBe(60);
    f.destroy();
  }));

  it('does not restart the fill from the top when "load more" appends a page', fakeAsync(() => {
    const svc = serviceStub(Array.from({ length: 24 }, (_, i) => wallpaper(`w${i}`)));
    const f = setup(svc);
    const painted = (): number => f.nativeElement.querySelectorAll('.tile-wrap').length;
    expect(painted()).toBe(24);

    svc.wallpapers.set([
      ...svc.wallpapers(),
      ...Array.from({ length: 24 }, (_, i) => wallpaper(`x${i}`)),
    ]);
    f.detectChanges();
    tick(16);
    f.detectChanges();
    // The page that was already on screen keeps its tiles; only the new one is
    // staged. Restarting at 24 would re-create every tile the user is looking at.
    expect(painted()).toBe(48);
    f.destroy();
  }));

  it('keeps a decoded tile decoded across leaving the page and coming back', () => {
    const svc = serviceStub([first]);
    const f = setup(svc);
    // Before the preview lands, the skeleton holds the box — and a skeleton is a
    // <canvas> with two observers and an rAF loop (scNeuroField).
    expect(f.nativeElement.querySelector('.tile-skel')).not.toBeNull();
    f.componentInstance.onLoad('abc123', {
      naturalWidth: 1920,
      naturalHeight: 1080,
    } as HTMLImageElement);
    f.detectChanges();
    expect(f.nativeElement.querySelector('.tile-skel')).toBeNull();
    // The image ARRIVING is what earns the one-shot acquisition flash.
    expect((f.nativeElement.querySelector('.tile') as HTMLElement).classList).toContain('loaded');
    f.destroy();

    // Switching tabs destroys the component; the rows survive in the root
    // service, and so must the decode state — otherwise every tile that already
    // painted rebuilds its canvas skeleton on the way back in.
    const back = TestBed.createComponent(StarscapeComponent);
    back.detectChanges();
    expect(back.nativeElement.querySelector('.tile-skel')).toBeNull();
    const img = back.nativeElement.querySelector('.tile-img') as HTMLImageElement;
    expect(img.classList).toContain('ready');
    // The tile reserves the exact box it decoded to, so the cached bytes landing
    // again cannot reflow the wall.
    expect(Number(back.componentInstance.tileRatio('abc123'))).toBeCloseTo(16 / 9, 3);
    expect(img.style.aspectRatio).not.toBe('');
    // ...but a page merely OPENING is not an arrival: replaying the box-shadow
    // flash on every tile at once would be a stutter of its own.
    expect((back.nativeElement.querySelector('.tile') as HTMLElement).classList)
      .not.toContain('loaded');
    back.destroy();
  });
});
