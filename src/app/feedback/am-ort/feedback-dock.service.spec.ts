import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { RoleService } from '../../auth/role.service';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { FeedbackAreaService } from '../feedback-area.service';
import { DraftEntry, FeedbackDraftService } from '../feedback-draft.service';
import { PageScreenshotService } from '../page-screenshot.service';
import { UserFeedbackService } from '../user-feedback.service';
import type { AuthorFeedbackRow } from '../user-feedback.types';
import { FeedbackComposerSeedService } from '../feedback-composer-seed.service';
import { FeedbackDockService } from './feedback-dock.service';

const PIN = 'user:pin:3f2a1b0c-0000-4000-8000-00000000abcd';
const SPOT = { selector: '#x', label: 'X', rect: { x: 0, y: 0, w: 1, h: 1 }, viewport: { w: 1, h: 1 } };

describe('FeedbackDockService (dock state)', () => {
  let entries: ReturnType<typeof signal<ReadonlyMap<string, DraftEntry>>>;
  let topics: ReturnType<typeof signal<AuthorFeedbackRow[]>>;
  let track: ReturnType<typeof vi.fn>;
  let placed: unknown[];
  let svc: FeedbackDockService;

  beforeEach(() => {
    entries = signal<ReadonlyMap<string, DraftEntry>>(new Map());
    topics = signal<AuthorFeedbackRow[]>([]);
    track = vi.fn();
    placed = [];
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        {
          provide: FeedbackDraftService,
          useValue: {
            entries,
            ready: () => Promise.resolve(),
            flush: () => Promise.resolve(),
            discard: () => Promise.resolve(),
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
        { provide: FeedbackAreaService, useValue: { currentView: signal(null) } },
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

  it('has no pins view on a page without topics; a draft alone does not bring one', async () => {
    entries.set(new Map([[PIN, draft()]]));
    topics.set([topic('x', { route: '/hq' })]);
    await svc.expand('pins');
    expect(svc.hasPins()).toBe(false);
    expect(svc.shownView()).toBeNull();
    expect(shown()).toEqual([`draft:${PIN}`]);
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
    svc.openPin(svc.pin('topic:a')!, null);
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

  it('a page link switches to the pins view and leaves the topic to point out', () => {
    topics.set([topic('a')]);
    svc.show('topics');
    svc.toggleStation('in_progress');
    svc.goToSpot('a');
    expect([svc.shownView(), svc.pendingSpot(), svc.hiddenStations().size]).toEqual(['pins', 'a', 0]);
  });

  it('restores stored drafts as pins and reports the restore once', async () => {
    entries.set(new Map([[PIN, draft()]]));
    await svc.expand();
    await svc.expand();
    expect(svc.pins().map((p) => p.id)).toEqual([`draft:${PIN}`]);
    expect(track.mock.calls.filter((c) => c[0] === 'feedback:draft_restore')).toEqual([['feedback:draft_restore', { count: 1 }]]);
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
    expect(b.fresh).toBe(true);
    expect(b.scope!.startsWith('user:pin:')).toBe(true);
    expect(b.spot?.label).toBe('Knopf');
    // #464: the author's β switches travel with the spot, so the review capture opens the same view.
    expect(b.spot?.beta).toEqual({ verse: true, codex: true, shell: true, feedback: true });
    expect(b.docked).toBe(false);
    expect(placed.length).toBe(1);
    // A3: the page screenshot is planted as the composer's first attachment.
    expect(TestBed.inject(FeedbackComposerSeedService).pendingScopes().has(b.scope!)).toBe(true);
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
    expect(b.fresh).toBe(true);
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
    expect(TestBed.inject(FeedbackComposerSeedService).pendingScopes().has(b.scope!)).toBe(true);
  });

  it('a modifier click picks straight from the folded dock: unfolds it, closes the panel, replaces the open bubble', async () => {
    entries.set(new Map([[PIN, draft()]]));
    svc.show('topics');
    svc.minimize();
    svc.openPin(svc.pin(`draft:${PIN}`)!, null);
    expect(svc.expanded()).toBe(false);

    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf', 'modifier_click');
    el.remove();
    expect(svc.expanded()).toBe(true);
    expect(svc.shownView()).toBeNull();
    expect(svc.bubble()?.fresh).toBe(true);
    expect(svc.bubble()?.scope).not.toBe(PIN);
    expect(track).toHaveBeenCalledWith('feedback:spot_select', { via: 'modifier_click' });
  });

  it('folds the bubble into its pin on click away, and tracks pin_open', () => {
    entries.set(new Map([[PIN, draft()]]));
    const pin = svc.pin(`draft:${PIN}`)!;
    svc.openPin(pin, null);
    expect(svc.bubble()?.scope).toBe(PIN);
    expect(track).toHaveBeenCalledWith('feedback:pin_open', { state: 'draft' });
    svc.collapse();
    expect(svc.bubble()).toBeNull();
    expect(svc.pins().length).toBe(1);
  });
});
