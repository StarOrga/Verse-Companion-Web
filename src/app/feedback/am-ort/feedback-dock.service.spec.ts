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

  it('restores stored drafts as pins and reports the restore once', async () => {
    entries.set(new Map([[PIN, draft()]]));
    await svc.expand();
    await svc.expand();
    expect(svc.pins().map((p) => p.id)).toEqual([`draft:${PIN}`]);
    expect(svc.counts().drafts).toBe(1);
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

  it('a modifier click picks straight from the folded dock: unfolds it, closes the sheet, replaces the open bubble', async () => {
    entries.set(new Map([[PIN, draft()]]));
    svc.openOverview();
    svc.minimize();
    svc.openPin(svc.pin(`draft:${PIN}`)!, null);
    expect(svc.expanded()).toBe(false);

    const el = document.createElement('button');
    document.body.appendChild(el);
    await svc.pick(el, 'Knopf', 'modifier_click');
    el.remove();
    expect(svc.expanded()).toBe(true);
    expect(svc.overviewOpen()).toBe(false);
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

  it('reports the overview scope', () => {
    svc.openOverview();
    svc.setOverviewScope('all');
    expect(track).toHaveBeenCalledWith('feedback:overview_open', { scope: 'page' });
    expect(track).toHaveBeenCalledWith('feedback:overview_open', { scope: 'all' });
  });
});
