import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { TranslateService, TranslationObject, provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { ConsentService } from '../core/consent.service';
import { fakeSupabase } from '../testing/fake-supabase';
import { installFrameClock } from '../testing/frames';
import { NewsService, VerseFeed, VerseNewsItem } from './news.service';
import { PatchDossierComponent, sectionOrder } from './patch-dossier.component';
import type { PatchOutline } from './patch-outline';
import type { RoadmapPayload } from './roadmap';
import { RoadmapService } from './roadmap.service';
import { ChannelBuildVotesService } from './channel-build-votes.service';
import deCatalog from '../../../public/i18n/de.json';

/**
 * The dossier as rendered (rethink Ⓚ): four question-named sections behind a
 * table of contents, the note's build facts as preparation tiles, the roadmap
 * cards carrying the note's matching bullets, the in-patch search with an
 * honest coverage line, and the cycle axis with its two bars.
 */

function note(id: string, title: string, publishedAt: string): VerseNewsItem {
  return {
    id,
    title,
    url: `https://robertsspaceindustries.com/spectrum/community/SC/forum/190048/thread/${id}`,
    publishedAt,
    channel: 'patch',
    source: 'patch-notes',
  };
}

const FEED = {
  status: null,
  fetchedAt: new Date().toISOString(),
  news: [
    note('l410', 'Star Citizen Alpha 4.10 LIVE Release Notes', '2026-08-27T18:00:00Z'),
    note('h410', 'Star Citizen Alpha 4.10 LIVE - Hotfix Central (Updated 9.3.2026)', '2026-09-03T12:00:00Z'),
    note('p410a', '[All Waves] Star Citizen Alpha 4.10 PTU Patch Notes 12479687', '2026-08-03T10:00:00Z'),
    note('p410b', '[All Waves] Star Citizen Alpha 4.10 PTU Patch Notes 12490000', '2026-08-10T10:00:00Z'),
    note('p410c', '[All Waves] Star Citizen Alpha 4.10 PTU Patch Notes 12504217', '2026-08-25T10:00:00Z'),
    note('l49', 'Star Citizen Alpha 4.9 LIVE Release Notes', '2026-07-09T18:00:00Z'),
    note('p49', '[Wave 1] Star Citizen Alpha 4.9 PTU Patch Notes 12107679', '2026-06-18T10:00:00Z'),
    note('l48', 'Star Citizen Alpha 4.8 LIVE Release Notes', '2026-06-12T18:00:00Z'),
  ],
} as unknown as VerseFeed;

const ROADMAP: RoadmapPayload = {
  current: { id: 'c', name: '4.10', quarter: 'Q3 2026', status: 'released', patchLine: '4.10', cards: [
    { id: 'orison', slug: 'orison', name: 'Siege of Orison', description: 'The event returns as V2.', body: 'Long text about Orison.', status: 'released', category: 'Gameplay', thumbnail: null },
    { id: 'fuel', slug: 'fuel', name: 'Fuel Tanks and Consumption Rebalance', description: '', body: '', status: 'released', category: 'Gameplay', thumbnail: null },
  ] },
  next: null,
  later: [],
  liveVersion: '4.10',
  ptuVersion: '',
  boardUrl: 'https://robertsspaceindustries.com/roadmap',
  updatedAt: '',
};

/** 4.12 exists on the roadmap only: announced for a quarter, no build posted. */
const ROADMAP_ANNOUNCED: RoadmapPayload = {
  ...ROADMAP,
  next: { id: 'n', name: '4.12', quarter: 'Q3 2026', status: 'committed', patchLine: '4.12', cards: [] },
};

const LIVE_OUTLINE: PatchOutline = {
  slug: 'l410', subject: 'Star Citizen Alpha 4.10 LIVE Release Notes', truncated: false, bulletCount: 6,
  nodes: [
    { kind: 'heading', text: 'Star Citizen Alpha Patch 4.10 LIVE', depth: 0 },
    { kind: 'subheading', text: 'Important Build Info', depth: 0 },
    { kind: 'bullet', text: 'Long Term Persistence: Preserved', depth: 0 },
    { kind: 'bullet', text: 'Starting aUEC: 20,000', depth: 0 },
    { kind: 'heading', text: 'Features and Gameplay', depth: 0 },
    { kind: 'subheading', text: 'Gameplay', depth: 0 },
    { kind: 'bullet', text: 'Siege of Orison V2', depth: 0 },
    { kind: 'bullet', text: 'Loot Generation & Drop Rates', depth: 0 },
    { kind: 'subheading', text: 'Ships & Vehicles', depth: 0 },
    { kind: 'bullet', text: 'Hydrogen & Quantum Fuel Rebalance', depth: 0 },
    { kind: 'heading', text: 'Bug Fixes', depth: 0 },
    { kind: 'subheading', text: 'Ships', depth: 0 },
    { kind: 'bullet', text: 'Fixed a crash when stowing a weapon', depth: 0 },
    { kind: 'heading', text: 'Known Issues', depth: 0 },
    { kind: 'bullet', text: 'Quantum travel may desync in a party of 4+', depth: 0 },
  ],
};

/** 4.9 is the superseded line; its note gives that dossier a preparation section. */
const PAST_OUTLINE: PatchOutline = {
  slug: 'l49', subject: 'Star Citizen Alpha 4.9 LIVE Release Notes', truncated: false, bulletCount: 2,
  nodes: [
    { kind: 'heading', text: 'Star Citizen Alpha Patch 4.9 LIVE', depth: 0 },
    { kind: 'subheading', text: 'Important Build Info', depth: 0 },
    { kind: 'bullet', text: 'Long Term Persistence: Preserved', depth: 0 },
    { kind: 'bullet', text: 'Starting aUEC: 20,000', depth: 0 },
  ],
};

function roadmapStub(payload: RoadmapPayload | null) {
  const outlines = signal<ReadonlyMap<string, PatchOutline>>(new Map([['l410', LIVE_OUTLINE], ['l49', PAST_OUTLINE]]));
  const requested: string[][] = [];
  return {
    requested,
    roadmap: signal(payload),
    loading: signal(false),
    unavailable: signal(payload === null),
    outlines,
    pending: signal<ReadonlySet<string>>(new Set()),
    hasRoadmap: () => payload !== null,
    loadedOutlineCount: () => outlines().size,
    loadRoadmap: () => Promise.resolve(),
    requestOutlines: (slugs: string[]) => { requested.push([...slugs]); },
    hasOutline: (slug: string) => outlines().has(slug),
    outlineFor: (slug: string) => outlines().get(slug) ?? null,
    isPending: () => false,
    isMissing: () => false,
  };
}

describe('Patch dossier — one patch, opened (rethink Ⓚ)', () => {
  let fixture: ComponentFixture<PatchDossierComponent>;
  let stub: ReturnType<typeof roadmapStub>;
  let de: TranslationObject;

  beforeAll(() => {
    de = deCatalog;
  });

  const user = signal<{ id: string } | null>({ id: 'a' });
  const ensureBuilds = vi.fn();
  let feed: VerseFeed = FEED;

  // `q` defaults to undefined on purpose: that is what the router binds for a
  // missing query param, and it overrides the input's own default of ''.
  async function render(line: string, q: string | undefined = undefined, roadmap: RoadmapPayload | null = ROADMAP, focus: string | undefined = undefined, noteId: string | undefined = undefined): Promise<void> {
    localStorage.clear();
    TestBed.resetTestingModule();
    stub = roadmapStub(roadmap);
    TestBed.configureTestingModule({
      imports: [PatchDossierComponent],
      providers: [
        provideTranslateService(),
        provideRouter([]),
        fakeSupabase({}).provider,
        NewsService,
        { provide: HttpClient, useValue: { get: () => of(feed) } },
        { provide: ConsentService, useValue: { preferencesAllowed: () => false, statisticsAllowed: () => false } },
        { provide: RoadmapService, useValue: stub },
        // The dossier asks the cloud for running test builds (RPC patch_channel_build_vote_state); the spec has none.
        { provide: ChannelBuildVotesService, useValue: { ensure: ensureBuilds, forLine: () => [] } },
        { provide: AuthService, useValue: { user, realUser: user, ready: () => true, session: () => null, isAuthenticated: () => true } },
      ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('de', de);
    translate.use('de');
    // The feed is what the dossier resolves its line against.
    await TestBed.inject(NewsService).refresh();
    fixture = TestBed.createComponent(PatchDossierComponent);
    fixture.componentRef.setInput('line', line);
    fixture.componentRef.setInput('q', q);
    fixture.componentRef.setInput('focus', focus);
    fixture.componentRef.setInput('note', noteId);
    fixture.detectChanges();
    for (let i = 0; i < 4; i++) await Promise.resolve();
    fixture.detectChanges();
  }

  afterEach(() => {
    feed = FEED;
    fixture?.destroy();
    document.body.style.overflow = '';
    localStorage.clear();
  });

  const root = () => fixture.nativeElement as HTMLElement;
  const text = (sel: string) => root().querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('asks for the build votes again when the account changes', async () => {
    ensureBuilds.mockClear();
    await render('4.10');
    expect(ensureBuilds).toHaveBeenCalledTimes(1);
    user.set({ id: 'b' });
    TestBed.tick();
    expect(ensureBuilds).toHaveBeenCalledTimes(2);
  });

  it('renders the live patch in ONE order: contents, then first steps, next, search', async () => {
    await render('4.10');
    expect(text('.scp-title')).toBe('Alpha 4.10');
    expect(text('.hero .status')).toBe('Live');
    const ids = (Array.from(root().querySelectorAll('.col > section')) as HTMLElement[]).map((el) => el.id);
    // Stability is no longer first; the preparation for the next major patch lives inside 'next'.
    expect(ids[0]).toBe('pd-contents');
    expect(ids.filter((i) => ['pd-contents', 'pd-first', 'pd-next', 'pd-fixed'].includes(i))).toEqual(['pd-contents', 'pd-first', 'pd-next', 'pd-fixed']);
    expect(text('.toc a.stop .full')).toBe('Was steckt drin?');
    expect(text('#pd-first h3')).toContain('Erste Schritte in diesem Patch');
    // Opening the overlay locks the page behind it.
    expect(document.body.style.overflow).toBe('hidden');
  });

  it('has one section order for every patch, stability right behind the contents', () => {
    expect(sectionOrder()).toEqual(['contents', 'stabilitaet', 'community', 'urteil', 'builds', 'first', 'next', 'fixed']);
  });

  it('first steps show the note facts; known issues sit under the contents, the general advice under "next"', async () => {
    await render('4.10');
    const tiles = (Array.from(root().querySelectorAll('#pd-first .prep li')) as HTMLElement[]);
    expect(tiles.map((t) => t.querySelector('.pk-label')?.textContent)).toEqual(['Long Term Persistence', 'Starting aUEC']);
    expect(tiles[0].getAttribute('data-tone')).toBe('kept');
    expect(text('#pd-first')).not.toContain('Gilt für jeden Patch');
    expect(text('#pd-contents #pd-known-list')).toContain('Bekannte Probleme');
    expect(text('#pd-contents #pd-known-list')).toContain('Quantum travel may desync');
    expect(text('#pd-contents #pd-fixed-list')).toContain('Behoben');
    expect(text('#pd-contents #pd-fixed-list')).toContain('Fixed a crash when stowing a weapon');
    expect(text('#pd-next')).toContain('Vorbereitung auf den nächsten Hauptpatch');
    expect(root().querySelector('.wipe-tag')).toBeNull();
  });

  it('a tile without a picture runs text over the full width; the RSI link stays', async () => {
    await render('4.10');
    const cards = Array.from(root().querySelectorAll('#pd-contents .fc')) as HTMLElement[];
    expect(cards.every((c) => c.classList.contains('noimg') && !c.querySelector('.img'))).toBe(true);
    const rsi = root().querySelector('#pd-contents a.src-line') as HTMLAnchorElement;
    expect(rsi.getAttribute('rel')).toBe('noopener noreferrer');
    expect(rsi.href).toContain('/thread/l410');
  });

  it('puts the note bullets ON the matching roadmap cards and keeps the rest in a leftover line', async () => {
    await render('4.10');
    const cards = (Array.from(root().querySelectorAll('#pd-contents .fc')) as HTMLElement[]);
    expect(cards.length).toBe(2);
    expect(cards[0].textContent).toContain('Siege of Orison V2');
    expect(cards[1].textContent).toContain('Hydrogen & Quantum Fuel Rebalance');
    expect(text('#pd-contents .leftover summary')).toContain('(1)');
    expect(text('#pd-contents .leftover')).toContain('Loot Generation');
    // Long text opens per card.
    (cards[0].querySelector('.more') as HTMLButtonElement | null)!.click();
    fixture.detectChanges();
    expect(cards[0].textContent).toContain('Long text about Orison.');
  });

  /**
   * Feedback fdaad6b7: "wenn man auf ein bildchen dort schon draufklickt
   * sollte sofort das spezifische roadmap icon geöffnet werden bzw. dort
   * hingescrollt werden." The board's teaser links carry `?focus=<card id>`.
   *
   * The reveal waits a frame for the section to render; the spec says when
   * that frame is, rather than waiting on the browser's (testing/frames.ts).
   */
  it('opens, lights and scrolls to the ONE roadmap card the board linked to', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockReturnValue(undefined as never);
    const frames = installFrameClock();
    await render('4.10', undefined, ROADMAP, 'orison');
    frames.runFrame();
    fixture.detectChanges();

    const cards = Array.from(root().querySelectorAll('#pd-contents .fc')) as HTMLElement[];
    const [orison, fuel] = cards;
    expect(orison.dataset['card'], 'the card is addressable at all').toBe('orison');
    expect(orison.classList.contains('open'), 'opened, not just scrolled to').toBe(true);
    expect(orison.textContent).toContain('Long text about Orison.');
    expect(orison.classList.contains('flash'), 'and it says "here I am"').toBe(true);
    expect(fuel.classList.contains('open'), 'only that one').toBe(false);
    expect(scroll).toHaveBeenCalled();
    expect(vi.mocked(scroll).mock.contexts.at(-1)).toBe(orison);
  });

  it('ignores a focus that names no card of this release', async () => {
    const frames = installFrameClock();
    await render('4.10', undefined, ROADMAP, 'not-a-card');
    frames.runFrame();
    fixture.detectChanges();
    const cards = Array.from(root().querySelectorAll('#pd-contents .fc')) as HTMLElement[];
    expect(cards.length).toBe(2);
    expect(cards.some((c) => c.classList.contains('open') || c.classList.contains('flash'))).toBe(false);
  });

  it('search inside the patch: hits in context, honest coverage, and a way to load the rest', async () => {
    await render('4.10', 'quantum');
    const hits = (Array.from(root().querySelectorAll('#pd-fixed .hits li')) as HTMLElement[]);
    expect(hits.length).toBe(2);
    expect(hits[0].textContent).toContain('Features and Gameplay › Ships & Vehicles');
    expect(root().querySelector('#pd-fixed mark')).not.toBeNull();
    expect(text('#pd-fixed .coverage')).toContain('1 von 5 Notes');
    (root().querySelector('#pd-fixed .coverage .pill-btn') as HTMLButtonElement | null)!.click();
    expect(stub.requested.some((s) => s.length === 5), 'load-the-rest asks for every note of the line').toBe(true);
    // Every note stays reachable underneath, the three waves folded into one row.
    expect(text('#pd-fixed .all-notes summary')).toContain('Alle Notes (5)');
    expect(text('#pd-fixed .wave summary')).toContain('3 Build-Wellen');
  });

  it('draws the cycle from one anchor: a usual bar behind, the real bar in front, and keeps the old charts folded away', async () => {
    await render('4.10');
    const axis = root().querySelector('#pd-next .axis')!;
    expect(axis.querySelector('.bar.real:not(.lead)')).not.toBeNull();
    expect(axis.querySelector('.bar.usual:not(.lead)'), 'a live line projects the usual next release').not.toBeNull();
    expect(axis.querySelector('.bar.real.lead'), 'the test phase is measured retrospectively').not.toBeNull();
    // The fixture's dates are fixed while "now" is the real clock, so whether
    // today falls before or after the projected usual release depends on the
    // day the suite runs — only the fixed points have a fixed order.
    const keys = (Array.from(axis.querySelectorAll('.pt')) as HTMLElement[]).map((p) => p.getAttribute('data-key'));
    expect(keys.slice(0, 5)).toEqual(['prevLive', 'firstTest', 'leadUsual', 'live', 'hotfix']);
    expect([...keys.slice(5)].sort()).toEqual(['now', 'usual']);
    expect(text('#pd-next .sentence')).toContain('ist seit');
    expect(text('#pd-next .facts')).toContain('Test → Live: 24 Tage');
    expect(text('#pd-next .facts')).toContain('1 Hotfix seit Live');
    const charts = root().querySelector('#pd-next details.charts') as HTMLDetailsElement | null;
    expect(charts!.open).toBe(false);
    expect(charts!.querySelector('sc-patch-cadence')).not.toBeNull();
  });

  it('the panel keeps empty room below the last section, so any section can reach the top', async () => {
    await render('4.10');
    const tail = root().querySelector('.tail') as HTMLElement | null;
    expect(tail).not.toBeNull();
    expect(tail!.getBoundingClientRect().height).toBeGreaterThan(200);
  });

  it('picking a section from the table of contents lights it up', async () => {
    const frames = installFrameClock();
    await render('4.10');
    const link = root().querySelector('.toc a[href="#pd-next"]') as HTMLAnchorElement;
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    fixture.detectChanges();
    frames.runFrame();
    fixture.detectChanges();
    expect(root().querySelector('#pd-next')!.classList.contains('flash')).toBe(true);
  });

  it('first steps appear only when the note has something to do', async () => {
    await render('4.8');
    expect(root().querySelector('#pd-first')).toBeNull();
    expect(root().querySelector('#pd-prep')).toBeNull();
  });

  it('a superseded line is a finished stretch ending on its successor, with no usual marker and no today', async () => {
    await render('4.9');
    expect(text('.hero .status')).toBe('Abgelöst');
    const keys = (Array.from(root().querySelectorAll('#pd-next .pt')) as HTMLElement[]).map((p) => p.getAttribute('data-key'));
    expect(keys).toContain('nextLive');
    expect(keys).not.toContain('usual');
    expect(keys).not.toContain('now');
    expect(text('#pd-next .sentence')).toContain('von Alpha 4.10 abgelöst');
    // No roadmap for 4.9 → the note itself is what the contents section holds.
    expect(root().querySelector('#pd-contents sc-patch-note-detail')).not.toBeNull();
    // Superseded: both questions are past tense, in the TOC and in the heading.
    const toc = (Array.from(root().querySelectorAll('.toc a.stop .full')) as HTMLElement[]).map((a) => a.textContent?.trim());
    expect(toc).toContain('Was kam danach?');
    expect(toc).toContain('Was war zu beachten?');
    expect(toc).not.toContain('Wann kommt der nächste?');
    expect(text('#pd-next h3')).toBe('Was kam danach?');
    expect(text('#pd-first h3')).toContain('Was war zu beachten?');
  });

  it('an announced line without a build leads with a section that answers in words, not with an axis', async () => {
    await render('4.12', '', ROADMAP_ANNOUNCED);
    // "Wann kommt dieser Patch?" is there for a patch that is not out yet (one order for all, so not first any more) …
    expect(root().querySelector('#pd-next h3')?.textContent).toContain('Wann kommt dieser Patch?');
    // … and it says something: the planned quarter, the projection, the caveat.
    const sentence = text('#pd-next .sentence');
    expect(sentence).toContain('Alpha 4.12 ist für Q3 2026 geplant.');
    expect(sentence).toContain('Noch kein Testbuild');
    // The caveat is still said — one click away, under the (i) (feedback 01df732d).
    expect(text('#pd-next sc-info-note .pop')).toContain('Median-Schätzungen');
    expect((root().querySelector('#pd-next sc-info-note .pop') as HTMLElement).hidden).toBe(true);
    expect(text('#pd-next .facts')).toContain('Live → Live:');
    // No real stretch exists, so nothing is drawn — a borrowed axis would lie.
    expect(root().querySelector('#pd-next .axis')).toBeNull();
    expect(root().querySelector('#pd-next details.charts')).not.toBeNull();
  });

  it('a query carried in from the board opens the dossier on the hit list', async () => {
    // The hit list leads instead of being scrolled to, so it is the first
    // section in both the table of contents and the DOM.
    await render('4.10', 'quantum');
    expect(text('.toc a[aria-current] .full')).toBe('Haben sie … gefixt?');
    expect((Array.from(root().querySelectorAll('.col > section')) as HTMLElement[])[0].id).toBe('pd-fixed');
    // Without a query the reading position stays at the first section.
    await render('4.10');
    expect(text('.toc a[aria-current] .full')).toBe('Was steckt drin?');
  });

  it('an unknown line does not crash — it says so and offers the way back', async () => {
    await render('3.0');
    expect(text('.hero .state')).toContain('keine Patch-Daten');
    expect(root().querySelector('.scp-x')).not.toBeNull();
  });

  it('a version row picked on the board opens THAT note, framed by its main line (feedback #317)', async () => {
    await render('4.10', undefined, ROADMAP, undefined, 'p410c');
    // Its changes lead; the main line's roadmap cards step aside for the note itself.
    expect(root().querySelector('.col > section')?.id).toBe('pd-contents');
    expect(root().querySelectorAll('#pd-contents .fc').length).toBe(0);
    expect(text('#pd-contents .muted')).toContain('12504217');
    expect(stub.requested.flat()).toContain('p410c');
    // The hero keeps Alpha 4.10 as the frame, names the note and leads back to the whole patch.
    expect(text('.scp-title')).toBe('Alpha 4.10');
    expect(text('.hero .sel')).toContain('12504217');
    expect(text('.hero .sel a.src')).toBe('Ganzen Patch 4.10 ansehen');
    expect((root().querySelector('.hero .state a.src') as HTMLAnchorElement).href).toContain('/thread/p410c');
  });

  it('ignores a note id that belongs to no note of this line', async () => {
    await render('4.10', undefined, ROADMAP, undefined, 'l49');
    expect(root().querySelector('.hero .sel')).toBeNull();
    expect(root().querySelectorAll('#pd-contents .fc').length).toBe(2);
  });

  it('the release notes of an x.0 line are the patch itself, never "part of" it', async () => {
    const news = [note('l50', 'Star Citizen Alpha 5.0 LIVE Release Notes', '2026-12-18T18:00:00Z'), ...FEED.news];
    feed = { ...FEED, news } as VerseFeed;
    await render('5.0', undefined, ROADMAP, undefined, 'l50');
    expect(text('.hero .sel')).toContain('Star Citizen Alpha 5.0 LIVE Release Notes');
    expect(text('.hero .sel')).not.toContain('Teil von');
  });
});
