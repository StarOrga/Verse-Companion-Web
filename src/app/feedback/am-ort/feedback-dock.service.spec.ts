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
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { FeedbackDockService } from './feedback-dock.service';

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

  it('shows pins only while the dock is open (A8)', async () => {
    expect(svc.pinsVisible()).toBe(false);
    await svc.expand();
    expect(svc.pinsVisible()).toBe(true);
    svc.pinsShown.set(false);
    expect(svc.pinsVisible()).toBe(false);
    svc.pinsShown.set(true);
    svc.minimize();
    expect(svc.pinsVisible()).toBe(false);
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

  it('a modifier click picks straight from the folded dock: unfolds it and closes the sheet', async () => {
    svc.openOverview();
    svc.minimize();
    expect(svc.expanded()).toBe(false);

    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf', 'modifier_click');
    el.remove();
    expect(svc.expanded()).toBe(true);
    expect(svc.overviewOpen()).toBe(false);
    expect(svc.bubble()?.scope?.startsWith('user:pin:')).toBe(true);
    expect(track).toHaveBeenCalledWith('feedback:spot_select', { via: 'modifier_click' });
  });

  it('carries the text along when the bubble is re-aimed or the page changes (#480)', async () => {
    const a = document.createElement('button');
    const c = document.createElement('button');
    document.body.append(a, c);
    await svc.pick(a, 'A');
    const scope = svc.bubble()!.scope!;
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
    // Alt/Ctrl+click while the bubble is open re-aims too.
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
    const scope = svc.bubble()!.scope!;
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
    const scope = svc.bubble()!.scope!;
    entries.set(new Map([[scope, draft({ scope, body: '', images: [{ id: 'i', name: 'shot', url: 'u' }] })]]));
    svc.collapse();
    el.remove();
    expect(discarded).toEqual([scope]);
    expect(TestBed.inject(UndoToastService).current()).toBeNull();
  });

  it('a topic bubble closes on another page and tracks pin_open', () => {
    topics.set([{ id: 't1', body: 'Thema', created_at: '2026-11-28T00:00:00Z', updated_at: '2026-11-28T00:00:00Z', decision_note: null, author_status: 'in_progress', route: '/' } as AuthorFeedbackRow]);
    svc.openPin(svc.pin('topic:t1')!, null);
    expect(svc.bubble()?.topicId).toBe('t1');
    expect(track).toHaveBeenCalledWith('feedback:pin_open', { state: 'in_progress' });
    svc.followRoute();
    expect(svc.bubble()).toBeNull();
  });

  it('reports the overview scope', () => {
    svc.openOverview();
    svc.setOverviewScope('all');
    expect(track).toHaveBeenCalledWith('feedback:overview_open', { scope: 'page' });
    expect(track).toHaveBeenCalledWith('feedback:overview_open', { scope: 'all' });
  });
});
