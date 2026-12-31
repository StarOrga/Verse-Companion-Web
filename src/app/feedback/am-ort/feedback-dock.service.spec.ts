import { TestBed } from '@angular/core/testing';
import { DestroyRef, Signal, signal } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { RoleService } from '../../auth/role.service';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { PageModesService } from '../../core/page-modes.service';
import { DraftEntry, FeedbackDraftService } from '../feedback-draft.service';
import { PageScreenshotService } from '../page-screenshot.service';
import { UserFeedbackService } from '../user-feedback.service';
import type { AuthorFeedbackRow } from '../user-feedback.types';
import { FeedbackComposerSeedService } from '../feedback-composer-seed.service';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { FeedbackDockService, TopicSource } from './feedback-dock.service';
import { PanelTopic, ownTopics, pageTiles } from './panel-topics';

const PIN = 'user:pin:3f2a1b0c-0000-4000-8000-00000000abcd';
const SPOT = { selector: '#x', label: 'X', rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 } };

describe('FeedbackDockService (dock state)', () => {
  let entries: ReturnType<typeof signal<ReadonlyMap<string, DraftEntry>>>;
  let topics: ReturnType<typeof signal<AuthorFeedbackRow[]>>;
  let track: ReturnType<typeof vi.fn>;
  let placed: unknown[];
  let released: string[];
  let discarded: string[];
  let restored: DraftEntry[];
  let removedUploads: unknown[];
  let svc: FeedbackDockService;

  beforeEach(() => {
    entries = signal<ReadonlyMap<string, DraftEntry>>(new Map());
    topics = signal<AuthorFeedbackRow[]>([]);
    track = vi.fn();
    placed = [];
    released = [];
    discarded = [];
    restored = [];
    removedUploads = [];
    const drop = (scope: string) => {
      const next = new Map(entries());
      next.delete(scope);
      entries.set(next);
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        {
          provide: FeedbackDraftService,
          useValue: {
            entries,
            loaded: signal(true),
            entry: (scope: string) => entries().get(scope) ?? null,
            ready: () => Promise.resolve(),
            flush: () => Promise.resolve(),
            discard: (scope: string) => {
              discarded.push(scope);
              drop(scope);
              return Promise.resolve();
            },
            release: (scope: string) => {
              const e = entries().get(scope) ?? null;
              released.push(scope);
              drop(scope);
              return Promise.resolve(e);
            },
            restore: (e: DraftEntry) => {
              restored.push(e);
              entries.set(new Map(entries()).set(e.scope, e));
            },
            removeUploads: (images: unknown) => {
              removedUploads.push(images);
              return Promise.resolve();
            },
            placePin: (...args: unknown[]) => placed.push(args),
          },
        },
        {
          provide: UserFeedbackService,
          useValue: { topics, loaded: signal(true), refresh: () => Promise.resolve(), submitAtSpot: vi.fn(() => Promise.resolve(true)) },
        },
        { provide: PageScreenshotService, useValue: { capture: () => Promise.resolve(new File(['x'], 'page.jpg')) } },
        { provide: AnalyticsService, useValue: { track } },
        { provide: BetaService, useValue: { state: () => ({ verse: true, codex: true, shell: true, feedback: true }) } },
        { provide: RoleService, useValue: { isAdmin: signal(false) } },
      ],
    });
    svc = TestBed.inject(FeedbackDockService);
  });

  const draft = (over: Partial<DraftEntry> = {}): DraftEntry => ({
    scope: PIN, feedbackId: null, body: 'Entwurf', images: [], updatedAt: '2026-11-29T00:00:00Z', dirty: false, failed: false,
    route: '/', spot: SPOT, ...over,
  });

  const topic = (id: string, over: Partial<AuthorFeedbackRow> = {}): AuthorFeedbackRow => ({
    id, body: `Thema ${id}`, created_at: '2026-11-28T00:00:00Z', updated_at: '2026-11-28T00:00:00Z', decision_note: null,
    author_status: 'in_progress', user_status: 'in_progress', route: '/', spot: SPOT, ...over,
  });
  const shown = () => svc.shownPins().map((p) => p.id);

  it('shows every pin of the page in the pins view, and only while the dock is open (A8)', async () => {
    topics.set([topic('a'), topic('w', { user_status: 'waiting' }), topic('x', { route: '/hq' }), topic('l', { user_status: 'live' })]);
    expect(shown()).toEqual([]);
    await svc.expand('pins');
    expect(svc.shownView()).toBe('pins');
    expect(shown().sort()).toEqual(['topic:a', 'topic:w']);
    svc.toggleStation('turn');
    expect(shown()).toEqual(['topic:a']);
    svc.minimize();
    expect(shown()).toEqual([]);
  });

  it('sends the modes and β switches the page had when the spot was picked, not those of the page it is sent from (#552)', async () => {
    const mode = signal('chart');
    TestBed.inject(PageModesService).publish('hq', mode, TestBed.inject(DestroyRef));
    await svc.pick(document.body, 'Lager', 'page');
    mode.set('classic');
    await svc.submit(svc.bubble()!, { text: 'x', images: [] });
    const ctx = vi.mocked(TestBed.inject(UserFeedbackService).submitAtSpot).mock.calls[0][1];
    expect(ctx).toMatchObject({ view: 'hq=chart', device: { beta: { shell: true } }, spot: { beta: { shell: true } } });
  });

  it('has no pins view on a page without topics; unsent text alone does not bring one', async () => {
    entries.set(new Map([[PIN, draft()]]));
    topics.set([topic('x', { route: '/hq' })]);
    await svc.expand('pins');
    expect(svc.hasPins()).toBe(false);
    expect(svc.shownView()).toBeNull();
    expect(shown()).toEqual([]);
  });

  it('switches views directly, and the active one closes', async () => {
    topics.set([topic('a'), topic('w', { user_status: 'waiting' })]);
    await svc.expand();
    svc.toggleView('topics');
    expect([svc.shownView(), svc.station(), svc.front()?.id]).toEqual(['topics', 'turn', 'w']);
    svc.toggleView('pages');
    expect(svc.shownView()).toBe('pages');
    svc.toggleView('pages');
    expect(svc.shownView()).toBeNull();
    expect(track).toHaveBeenCalledWith('feedback:panel_view_select', { view: 'topics', station: 'turn' });
    expect(track).toHaveBeenCalledWith('feedback:panel_view_select', { view: 'pages' });
  });

  it('shows the pin of the card in front, and no other topic', () => {
    topics.set([topic('a'), topic('w', { user_status: 'waiting' }), topic('v', { user_status: 'waiting', updated_at: '2026-11-29T00:00:00Z' })]);
    svc.show('topics');
    expect(shown()).toEqual(['topic:w']);
    svc.nextCard();
    expect(svc.front()?.id).toBe('v');
    expect(shown()).toEqual(['topic:v']);
    svc.nextCard();
    expect(svc.front()?.id).toBe('w');
  });

  it('hands the place of a settled card to the next one', () => {
    const three = ['a', 'b', 'c'].map((id, i) => topic(id, { user_status: 'waiting', updated_at: `2026-11-2${i}T00:00:00Z` }));
    topics.set(three);
    svc.openTopic('b');
    topics.set([three[0], three[2]]);
    expect(svc.front()?.id).toBe('c');
    topics.set([three[0]]);
    expect(svc.front()?.id).toBe('a');
    topics.set([]);
    expect(svc.front()).toBeNull();
  });

  it('opens a topic of a list as a card and steps back with Escape: large, card, list, closed', () => {
    topics.set([topic('a')]);
    svc.openPin(svc.pin('topic:a')!);
    expect(track).toHaveBeenCalledWith('feedback:pin_open', { state: 'in_progress' });
    expect([svc.station(), svc.shownTopic()?.id]).toEqual(['in_progress', 'a']);
    svc.toggleLarge();
    expect(svc.large()).toBe(true);
    svc.back();
    expect([svc.large(), svc.detailId()]).toEqual([false, 'a']);
    svc.back();
    expect([svc.shownView(), svc.detailId()]).toEqual(['topics', null]);
    svc.back();
    expect(svc.shownView()).toBeNull();
  });

  describe('the way to a topic\'s place (#549, #554)', () => {
    const tiles = () => pageTiles(svc.topics(), svc.route(), svc.pageStation());

    it('opens the pins view with the topic\'s bubble, at once on the page itself', () => {
      topics.set([topic('a'), topic('b')]);
      svc.toggleStation('in_progress');
      svc.openTopic('a');
      svc.goToSpot('a');
      expect([svc.shownView(), svc.spotTopic()?.id, svc.arrivedJump()?.topicId, svc.hiddenStations().size]).toEqual(['pins', 'a', 'a', 0]);
      expect(shown().sort()).toEqual(['topic:a', 'topic:b']);
      expect(track).toHaveBeenCalledWith('feedback:spot_open', { has_spot: true });
      svc.back();
      expect([svc.shownView(), svc.spotTopic()]).toEqual(['pins', null]);
    });

    it('waits for the page, ends when the reader goes on, and has the bubble back when they return', async () => {
      const router = TestBed.inject(Router);
      topics.set([topic('a', { route: '/codex/ship/idris?view=holo' })]);
      svc.openTopic('a');
      svc.goToSpot('a');
      expect([svc.arrivedJump(), svc.spotTopic()]).toEqual([null, null]);
      await router.navigateByUrl('/codex/ship/idris?view=holo');
      expect([svc.arrivedJump()?.page, svc.spotTopic()?.id]).toEqual(['/codex/ship/idris', 'a']);
      await router.navigateByUrl('/codex/ship/idris?view=classic');
      expect(svc.arrivedJump()).not.toBeNull();
      await router.navigateByUrl('/hq');
      expect([svc.arrivedJump(), svc.spotTopic()]).toEqual([null, null]);
      await router.navigateByUrl('/codex/ship/idris?view=holo');
      expect(svc.spotTopic()?.id).toBe('a');
    });

    it('shows the pin of a finished topic too, also where its old address leads elsewhere', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: 'old', redirectTo: 'new' }, { path: '**', children: [] }]);
      topics.set([topic('l', { route: '/old', user_status: 'live' })]);
      svc.openTopic('l');
      svc.goToSpot('l');
      await router.navigateByUrl('/old');
      expect([svc.route(), svc.shownView(), svc.spotTopic()?.id, ...shown()]).toEqual(['/new', 'pins', 'l', 'topic:l']);
      svc.show('topics');
      expect(shown()).toEqual([]);
    });

    it('brings the card back when the page does not open', async () => {
      const router = TestBed.inject(Router);
      router.resetConfig([{ path: 'shut', canActivate: [() => false], children: [] }, { path: '**', children: [] }]);
      topics.set([topic('a', { route: '/shut' })]);
      svc.openTopic('a');
      svc.goToSpot('a');
      await router.navigateByUrl('/shut');
      expect([svc.shownTopic()?.id, svc.arrivedJump()]).toEqual(['a', null]);
    });

    it('goes nowhere for a topic without a route', () => {
      topics.set([topic('a', { route: null })]);
      svc.openTopic('a');
      svc.goToSpot('a');
      expect([svc.arrivedJump(), svc.shownTopic()?.id]).toEqual([null, 'a']);
      expect(track).not.toHaveBeenCalledWith('feedback:spot_open', expect.anything());
    });

    describe('about the panel itself (#561)', () => {
      const boardOf = (...ids: string[]): PanelTopic[] => ids.map((id) => ({ ...ownTopics([topic(id, { route: '/' })])[0], panel: true, spot: null }));
      const source = (from: Signal<readonly PanelTopic[]>): TopicSource => ({
        topics: from, loaded: signal(true), error: signal(null), people: signal({ me: null, admins: null }), refresh: () => undefined,
      });

      beforeEach(() => TestBed.inject(Router).resetConfig([{ path: '', pathMatch: 'full', redirectTo: 'verse' }, { path: '**', children: [] }]));

      it('opens the panel on its card, also from the page the reader is on already', async () => {
        const router = TestBed.inject(Router);
        svc.setTopicSource(source(signal(boardOf('a', 'b'))));
        await router.navigateByUrl('/verse');
        svc.openTopic('a');
        svc.goToSpot('a');
        expect([svc.shownView(), svc.arrivedJump()]).toEqual(['topics', null]);
        expect(track).toHaveBeenCalledWith('feedback:spot_open', { has_spot: false });
        for (let turn = 0; turn < 2; turn++) {
          const link = svc.linkOf(svc.topics()[0])!;
          expect(link).toEqual({ path: '/', query: { feedback: 'a' } });
          await router.navigate([link.path], { queryParams: link.query });
          expect(router.url).toBe('/verse?feedback=a');
          svc.takeLink();
          TestBed.tick();
          expect([svc.shownTopic()?.id, svc.pointed()]).toEqual(['a', true]);
          svc.pointed.set(false);
          await vi.waitFor(() => expect(router.url).toBe('/verse'));
        }
      });

      it('in a new tab waits for the topics; what the reader does meanwhile wins', async () => {
        const router = TestBed.inject(Router);
        const late = signal<readonly PanelTopic[]>([]);
        svc.setTopicSource(source(late));
        await router.navigateByUrl('/?feedback=b');
        svc.takeLink();
        TestBed.tick();
        expect([svc.shownView(), svc.shownTopic()]).toEqual(['topics', null]);
        late.set(boardOf('a', 'b'));
        TestBed.tick();
        expect(svc.shownTopic()?.id).toBe('b');
        await vi.waitFor(() => expect(router.url).toBe('/verse'));

        late.set([]);
        await router.navigateByUrl('/?feedback=a');
        svc.takeLink();
        svc.minimize();
        late.set(boardOf('a'));
        TestBed.tick();
        expect([svc.expanded(), svc.pointed()]).toEqual([false, false]);
      });
    });

    it('a page tile leads to its topic\'s pin with every step on, the bubble stays closed', () => {
      topics.set([topic('a'), topic('w', { user_status: 'waiting' })]);
      svc.show('pages');
      svc.toggleStation('in_progress');
      svc.goToPage(tiles()[0]);
      expect([svc.shownView(), svc.hiddenStations().size, svc.spotTopic(), svc.arrivedJump()?.topicId]).toEqual(['pins', 0, null, 'w']);
      expect(track).toHaveBeenLastCalledWith('feedback:panel_view_select', { view: 'pins' });
    });

    it('a pin opens its bubble in the pins view, the same pin closes it, another one takes over', async () => {
      topics.set([topic('a'), topic('b')]);
      await svc.expand('pins');
      const pin = (id: string) => svc.pin(`topic:${id}`)!;
      svc.openPin(pin('a'));
      expect([svc.shownView(), svc.spotTopic()?.id, svc.lastTopicId()]).toEqual(['pins', 'a', 'a']);
      svc.openPin(pin('b'));
      expect(svc.spotTopic()?.id).toBe('b');
      // Its step switched off: the pin the bubble hangs on stays.
      svc.toggleStation('in_progress');
      expect(shown()).toEqual(['topic:b']);
      svc.openPin(pin('b'));
      expect([svc.spotTopic(), svc.shownView()]).toEqual([null, 'pins']);
    });
  });

  it('reopens text left from an earlier session as one bubble, never as pins (#480)', async () => {
    const OLD = 'user:pin:3f2a1b0c-0000-4000-8000-00000000aaaa';
    const SHOT = 'user:pin:3f2a1b0c-0000-4000-8000-00000000bbbb';
    entries.set(new Map([
      [PIN, draft({ updatedAt: '2026-11-30T00:00:00Z' })],
      [OLD, draft({ scope: OLD, body: 'Älter' })],
      [SHOT, draft({ scope: SHOT, body: '  ', images: [{ id: 'i', name: 'shot', url: 'u' }] })],
    ]));
    await svc.expand();
    await svc.expand();
    expect(svc.pins()).toEqual([]);
    const b = svc.bubble()!;
    expect(b.scope).toBe(PIN);
    expect(b.docked).toBe(true);
    expect(b.spot).toEqual(SPOT);
    // The older text joins below the newest; the screenshot-only row is cleaned up.
    expect(released).toEqual([OLD]);
    expect(discarded).toEqual([SHOT]);
    expect(restored.at(-1)?.body).toBe('Entwurf\n\nÄlter');
    expect(track.mock.calls.filter((c) => c[0] === 'feedback:draft_restore')).toEqual([['feedback:draft_restore', { count: 2 }]]);
  });

  it('aims, cancels, and picks into a fresh bubble with the spot fixed on the account', async () => {
    svc.startAim();
    expect(svc.mode()).toBe('aiming');
    svc.cancelAim();
    expect(svc.mode()).toBe('idle');

    const el = document.createElement('button');
    document.body.appendChild(el);
    svc.startAim();
    await svc.pick(el, 'Knopf');
    el.remove();
    expect(svc.mode()).toBe('idle');
    const b = svc.bubble()!;
    expect(b.scope.startsWith('user:pin:')).toBe(true);
    expect(b.spot?.label).toBe('Knopf');
    // #464: the author's β switches travel with the spot, so the review capture opens the same view.
    expect(b.spot?.beta).toEqual({ verse: true, codex: true, shell: true, feedback: true });
    expect(b.docked).toBe(false);
    expect(placed.length).toBe(1);
    // A3: the page screenshot is planted as the composer's first attachment.
    expect(TestBed.inject(FeedbackComposerSeedService).pendingScopes().has(b.scope)).toBe(true);
  });

  it('„Melden“ opens the bubble for the whole page at once, before the screenshot is ready (#463)', async () => {
    let finish!: (f: File) => void;
    let started!: () => void;
    const captureStarted = new Promise<void>((r) => (started = r));
    const shots = TestBed.inject(PageScreenshotService) as unknown as { capture: () => Promise<File> };
    shots.capture = () => {
      started();
      return new Promise<File>((r) => (finish = r));
    };
    const button = document.createElement('button');
    document.body.appendChild(button);
    const done = svc.report('Ganze Seite', button);
    const b = svc.bubble()!;
    expect(b.anchor).toBe(button);
    // The whole page: the bubble stands on the dock, rising out of „Melden“.
    expect(b.docked).toBe(true);
    expect(b.spot?.label).toBe('Ganze Seite');
    expect(svc.capturing()).toBe(true);
    expect(track).toHaveBeenCalledWith('feedback:spot_select', { via: 'page' });
    // The capture waits for the bubble's first paint and an idle moment.
    await captureStarted;
    finish(new File(['x'], 'page.jpg'));
    await done;
    button.remove();
    expect(svc.capturing()).toBe(false);
    expect(TestBed.inject(FeedbackComposerSeedService).pendingScopes().has(b.scope)).toBe(true);
  });

  it('a failed page screenshot after a Ctrl+Alt+click says so in the bubble, with a translated key (#488)', async () => {
    const shots = TestBed.inject(PageScreenshotService) as unknown as { capture: () => Promise<File> };
    shots.capture = () => Promise.reject(new Error('screenshot timed out'));
    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf', 'modifier_click');
    el.remove();
    expect(svc.capturing()).toBe(false);
    expect(svc.captureError()).toMatch(/^errors\./);
    expect(TestBed.inject(FeedbackComposerSeedService).pendingScopes().has(svc.bubble()!.scope)).toBe(false);
    // The next pick starts clean.
    shots.capture = () => Promise.resolve(new File(['x'], 'page.jpg'));
    const again = document.createElement('button');
    document.body.appendChild(again);
    await svc.pick(again, 'Knopf', 'modifier_click');
    again.remove();
    expect(svc.captureError()).toBeNull();
  });

  it('a modifier click picks straight from the folded dock: unfolds it and closes the panel', async () => {
    svc.show('topics');
    svc.minimize();
    expect(svc.expanded()).toBe(false);

    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf', 'modifier_click');
    el.remove();
    expect(svc.expanded()).toBe(true);
    expect(svc.shownView()).toBeNull();
    expect(svc.bubble()?.scope.startsWith('user:pin:')).toBe(true);
    expect(track).toHaveBeenCalledWith('feedback:spot_select', { via: 'modifier_click' });
  });

  it('carries the text along when the bubble is re-aimed or the page changes (#480)', async () => {
    const a = document.createElement('button');
    const c = document.createElement('button');
    document.body.append(a, c);
    await svc.pick(a, 'A');
    const scope = svc.bubble()!.scope;
    entries.set(new Map([[scope, draft({ scope, body: 'Halb getippt' })]]));

    // The crosshair: the bubble steps aside, cancelling brings it back.
    svc.startAim();
    expect(svc.bubble()).toBeNull();
    svc.cancelAim();
    expect(svc.bubble()?.scope).toBe(scope);

    // Re-aim onto another element: same text scope, new spot.
    svc.startAim();
    await svc.pick(c, 'C');
    expect(svc.bubble()?.scope).toBe(scope);
    expect(svc.bubble()?.spot?.label).toBe('C');
    // Ctrl+Alt+click while the bubble is open re-aims too.
    await svc.pick(a, 'A again', 'modifier_click');
    expect(svc.bubble()?.scope).toBe(scope);

    // Another page: the bubble goes along, standing on the dock.
    svc.followRoute();
    expect(svc.bubble()?.scope).toBe(scope);
    expect(svc.bubble()?.docked).toBe(true);
    expect(svc.bubble()?.anchor).toBeNull();
    expect(released).toEqual([]);
    a.remove();
    c.remove();
  });

  it('closing the bubble drops the text with an undo toast that brings it back (#480)', async () => {
    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf');
    const scope = svc.bubble()!.scope;
    const typed = draft({ scope, body: 'Nicht verlieren', images: [{ id: 'i', name: 'shot', url: 'u' }] });
    entries.set(new Map([[scope, typed]]));

    svc.collapse();
    expect(svc.bubble()).toBeNull();
    expect(released).toEqual([scope]);
    const undo = TestBed.inject(UndoToastService);
    expect(undo.current()?.messageKey).toBe('feedbackDock.bubble.discarded');

    undo.undo();
    expect(restored).toEqual([typed]);
    expect(svc.bubble()?.scope).toBe(scope);
    expect(removedUploads).toEqual([]);

    // Closed again and the window runs out: only now do the uploads go.
    svc.collapse();
    undo.flush();
    expect(removedUploads).toEqual([typed.images]);
    el.remove();
  });

  it('a bubble with nothing typed just closes, no undo toast', async () => {
    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf');
    const scope = svc.bubble()!.scope;
    entries.set(new Map([[scope, draft({ scope, body: '', images: [{ id: 'i', name: 'shot', url: 'u' }] })]]));
    svc.collapse();
    el.remove();
    expect(discarded).toEqual([scope]);
    expect(TestBed.inject(UndoToastService).current()).toBeNull();
  });

  it('the panel takes the place of the text: a view, a topic and a crosshair still out all offer it back (#480)', async () => {
    topics.set([topic('a')]);
    const undo = TestBed.inject(UndoToastService);
    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf');
    const scope = svc.bubble()!.scope;
    entries.set(new Map([[scope, draft({ scope, body: 'Halb getippt' })]]));

    for (const open of [() => svc.show('topics'), () => svc.openPin(svc.pin('topic:a')!)]) {
      svc.startAim();
      open();
      expect([svc.mode(), svc.bubble(), svc.shownView()]).toEqual(['idle', null, 'topics']);
      undo.undo();
      expect(svc.bubble()?.scope).toBe(scope);
      expect(svc.shownView()).toBeNull();
    }
    el.remove();
  });

  it('leftover text waits while topics are on show and comes with the next unfold', async () => {
    entries.set(new Map([[PIN, draft()]]));
    svc.show('topics');
    await svc.expand();
    expect([svc.bubble(), svc.shownView()]).toEqual([null, 'topics']);
    svc.minimize();
    await svc.expand('pins');
    expect(svc.bubble()?.scope).toBe(PIN);
  });

  describe('an image in the clipboard (#531)', () => {
    let read: ReturnType<typeof vi.fn>;
    let capture: ReturnType<typeof vi.fn>;
    let revoke: { mock: { calls: unknown[][] } };
    let el: HTMLElement;

    const clip = (bytes: number[]) => [
      { types: ['image/png'], getType: async () => new Blob([new Uint8Array(bytes)], { type: 'image/png' }) },
    ];
    const seeded = (scope: string) => TestBed.inject(FeedbackComposerSeedService).take(scope)?.files?.map((f) => f.name) ?? [];
    const settled = (check: () => void) => vi.waitFor(check, { timeout: 5000 });

    beforeEach(() => {
      read = vi.fn(async () => clip([1, 2, 3]));
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read } });
      Object.defineProperty(navigator, 'permissions', { configurable: true, value: { query: async () => ({ state: 'granted' }) } });
      capture = vi.fn(async () => new File(['x'], 'page.jpg'));
      (TestBed.inject(PageScreenshotService) as unknown as { capture: unknown }).capture = capture;
      revoke = vi.spyOn(URL, 'revokeObjectURL');
      el = document.createElement('button');
      document.body.appendChild(el);
    });

    afterEach(() => {
      el.remove();
      // The own properties shadow the browser's getters on Navigator.prototype.
      delete (navigator as unknown as Record<string, unknown>)['clipboard'];
      delete (navigator as unknown as Record<string, unknown>)['permissions'];
      vi.restoreAllMocks();
    });

    it('is offered instead of the page screenshot, and attached on a yes', async () => {
      await svc.pick(el, 'Knopf');
      const scope = svc.bubble()!.scope;
      const offer = svc.clipboardOffer()!;
      expect(offer.scope).toBe(scope);
      expect(svc.capturing()).toBe(false);
      expect(capture).not.toHaveBeenCalled();
      expect(seeded(scope)).toEqual([]);

      svc.acceptClipboardOffer();
      expect(seeded(scope)).toEqual(['clipboard.png']);
      expect(svc.clipboardOffer()).toBeNull();
      expect(revoke.mock.calls).toEqual([[offer.url]]);
      expect(track).toHaveBeenCalledWith('feedback:clipboard_offer_answer', { answer: 'attach' });

      // Re-aimed: the topic has its picture, so neither the question nor a screenshot comes.
      await svc.pick(el, 'Knopf');
      expect(svc.clipboardOffer()).toBeNull();
      expect(capture).not.toHaveBeenCalled();
    });

    it('turned down: no screenshot for this topic, the caret goes back, the next topic gets its screenshot', async () => {
      await svc.pick(el, 'Knopf');
      const scope = svc.bubble()!.scope;
      const ticks = svc.focusTick();
      svc.dismissClipboardOffer();
      expect(svc.clipboardOffer()).toBeNull();
      expect(svc.focusTick()).toBe(ticks + 1);
      expect(seeded(scope)).toEqual([]);
      expect(capture).not.toHaveBeenCalled();
      expect(track).toHaveBeenCalledWith('feedback:clipboard_offer_answer', { answer: 'dismiss' });

      svc.collapse();
      await svc.pick(el, 'Knopf');
      expect(svc.clipboardOffer()).toBeNull();
      expect(capture).toHaveBeenCalledTimes(1);

      // Another image is a new question.
      svc.collapse();
      read.mockResolvedValue(clip([9]));
      await svc.pick(el, 'Knopf');
      expect(svc.clipboardOffer()).not.toBeNull();
    });

    it('pasted by hand: the question goes without attaching it a second time', async () => {
      await svc.pick(el, 'Knopf');
      svc.clipboardPasted();
      expect(svc.clipboardOffer()).toBeNull();
      expect(seeded(svc.bubble()!.scope)).toEqual([]);
      expect(revoke.mock.calls.length).toBe(1);
    });

    it('tells pages that link their topics once one was sent (#533)', async () => {
      const seeds = TestBed.inject(FeedbackComposerSeedService);
      const before = seeds.created();
      await svc.pick(el, 'Knopf');
      await svc.submit(svc.bubble()!, { text: 'Text', images: [] });
      expect(seeds.created()).toBe(before + 1);
    });

    it('sending or closing with the question open attaches nothing and frees the thumbnail', async () => {
      await svc.pick(el, 'Knopf');
      const b = svc.bubble()!;
      expect(await svc.submit(b, { text: 'Text', images: [] })).toBe(true);
      expect([svc.bubble(), svc.clipboardOffer()]).toEqual([null, null]);
      expect(seeded(b.scope)).toEqual([]);

      // Unanswered is no no: the next topic asks again.
      await svc.pick(el, 'Knopf');
      expect(svc.clipboardOffer()).not.toBeNull();
      svc.collapse();
      expect(svc.clipboardOffer()).toBeNull();
      expect(revoke.mock.calls.length).toBe(2);
    });

    it('closed while the clipboard is read: neither a question nor a screenshot', async () => {
      let answer!: (items: unknown[]) => void;
      read.mockReturnValue(new Promise((r) => (answer = r)));
      const done = svc.pick(el, 'Knopf');
      await settled(() => expect(read).toHaveBeenCalled());
      svc.collapse();
      answer(clip([1]));
      await done;
      expect([svc.clipboardOffer(), svc.capturing()]).toEqual([null, false]);
      expect(capture).not.toHaveBeenCalled();
    });

    it('re-aimed while the clipboard is read: only the newer pick asks', async () => {
      let answer!: (items: unknown[]) => void;
      read.mockReturnValueOnce(new Promise((r) => (answer = r)));
      const first = svc.pick(el, 'A');
      await settled(() => expect(read).toHaveBeenCalled());
      await svc.pick(el, 'B');
      const offer = svc.clipboardOffer();
      expect(offer).not.toBeNull();
      answer(clip([7]));
      await first;
      expect(svc.clipboardOffer()).toBe(offer);
      expect(capture).not.toHaveBeenCalled();
    });

    it('a permission prompt still open does not hold back sending; without an image the screenshot follows', async () => {
      let answer!: (items: unknown[]) => void;
      read.mockReturnValue(new Promise((r) => (answer = r)));
      const done = svc.pick(el, 'Knopf');
      expect(svc.capturing()).toBe(true);
      await settled(() => expect(svc.capturing()).toBe(false));
      expect(capture).not.toHaveBeenCalled();
      answer([]);
      await done;
      expect(capture).toHaveBeenCalledTimes(1);
      expect(seeded(svc.bubble()!.scope)).toEqual(['page.jpg']);
    });
  });
});
