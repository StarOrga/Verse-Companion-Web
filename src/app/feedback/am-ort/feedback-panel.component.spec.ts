import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Component, input, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { Router, provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import deCatalog from '../../../../public/i18n/de.json';
import { AdminTurnService } from '../../admin/feedback/am-ort/admin-turn.service';
import { TurnItem } from '../../admin/feedback/am-ort/admin-turn.logic';
import { FeedbackComposerComponent } from '../../admin/feedback/feedback-composer.component';
import type { FeedbackMessage, FeedbackRow } from '../../admin/feedback/feedback.types';
import { HeartbeatState, RoutineHeartbeatService } from '../../admin/feedback/routine-heartbeat.service';
import { RoleService } from '../../auth/role.service';
import { AnalyticsService } from '../../core/analytics.service';
import { BetaService } from '../../core/beta.service';
import { LocaleService } from '../../core/locale/locale.service';
import { ScConfirmService } from '../../shared/dialog/sc-confirm.service';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { FeedbackAttachmentSignerService } from '../feedback-attachment-signer.service';
import { FeedbackDraftService } from '../feedback-draft.service';
import { PageScreenshotService } from '../page-screenshot.service';
import { UserFeedbackService } from '../user-feedback.service';
import type { AuthorFeedbackRow } from '../user-feedback.types';
import { FeedbackDockService } from './feedback-dock.service';
import { FeedbackPanelComponent } from './feedback-panel.component';
import { FeedbackPinsLayerComponent } from './feedback-pins-layer.component';
import { boardTopics } from './panel-topics';
import { TopicCardComponent } from './topic-card.component';
import type { TurnPeople } from './turn-groups';

/** The text box has its own spec; here only the card around it counts. */
@Component({ selector: 'sc-feedback-composer', template: '' })
class ComposerStubComponent {
  readonly draftScope = input<unknown>();
  readonly frameless = input<unknown>();
  readonly compact = input<unknown>();
  readonly onSubmit = input<unknown>();
  readonly placeholder = input<unknown>();
  readonly sendLabel = input<unknown>();
  readonly focusOnOpen = input<unknown>();
  readonly allowFiles = input<unknown>();
  readonly complexToggle = input<unknown>();
  readonly complexStart = input<unknown>();
  readonly busy = input<unknown>();
}

function row(id: string, seq: number, over: Partial<FeedbackRow> = {}): FeedbackRow {
  return {
    id, seq, author_id: 'u', body: `topic ${seq}`, summary: `Titel ${seq}`, status: 'shipped', reviewed_at: null, ship_ref: null, processing_note: null,
    created_at: '2026-11-20T10:00:00Z', updated_at: '2026-11-20T10:00:00Z', shipped_at: `2026-11-2${seq}T10:00:00Z`, processed_at: null, author: null, ...over,
  } as FeedbackRow;
}
const review = (id: string, seq: number, over: Partial<FeedbackRow> = {}): TurnItem => ({ kind: 'review', row: row(id, seq, over) });

describe('FeedbackPanelComponent', () => {
  let fixture: ComponentFixture<FeedbackPanelComponent>;
  let dock: FeedbackDockService;
  const items = signal<TurnItem[]>([]);
  const rows = signal<FeedbackRow[]>([]);
  const own = signal<AuthorFeedbackRow[]>([]);
  const people = signal<TurnPeople>({ me: { id: 'b', username: 'Bea', display_name: null }, admins: [{ id: 'a', username: 'Ada', display_name: 'ada.mail' }, { id: 'z', username: 'Zoe', display_name: null }] });
  const heartbeat = { state: signal<HeartbeatState>('online'), checkedAt: signal(Date.now()) };
  const board = {
    boardRows: rows, boardThreads: signal(new Map()),
    busyId: signal<string | null>(null), acceptReview: vi.fn(async () => true), release: vi.fn(async () => true), decline: vi.fn(async () => true),
    reopenReview: vi.fn(async () => true), reopenTopic: vi.fn(async () => true), comment: vi.fn(async () => true), answer: vi.fn(async () => true), publishQuestion: vi.fn(async () => true), dismissDraft: vi.fn(async () => true),
  };
  const answerQuestion = vi.fn(async () => true);

  const el = () => fixture.nativeElement as HTMLElement;
  const text = () => el().textContent!.replace(/\s+/g, ' ');
  const button = (label: string) => [...el().querySelectorAll('button')].find((b) => b.textContent!.includes(label))!;
  const render = () => fixture.detectChanges();
  /** What the title's tooltip says: the page and what a click does. */
  const titleHint = () => fixture.debugElement.query(By.css('sc-topic-card h4 a')).injector.get(ScTooltipDirective).scTooltip();

  beforeEach(() => {
    items.set([]);
    rows.set([]);
    own.set([]);
    vi.clearAllMocks();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        provideTranslateService({ fallbackLang: 'de' }),
        { provide: AdminTurnService, useValue: board },
        { provide: FeedbackAttachmentSignerService, useValue: { urlFor: () => null, failed: () => false } },
        { provide: LocaleService, useValue: { intlLocale: signal('de-DE'), language: signal('de'), region: signal('DE') } },
        { provide: RoutineHeartbeatService, useValue: heartbeat },
        { provide: FeedbackDraftService, useValue: { entries: signal(new Map()), loaded: signal(true), ready: () => Promise.resolve(), flush: () => Promise.resolve() } },
        {
          provide: UserFeedbackService,
          useValue: {
            topics: own, loaded: signal(true), error: signal(null), refresh: () => Promise.resolve(), answerQuestion,
            messagesFor: () => [{ id: 'm', feedback_id: 'o', from_admin: true, is_question: true, body: 'Welches Schiff?', created_at: '', answer_options: ['C8', 'C8X'] }],
          },
        },
        { provide: PageScreenshotService, useValue: {} },
        { provide: AnalyticsService, useValue: { track: vi.fn() } },
        { provide: BetaService, useValue: { state: () => ({}) } },
        { provide: RoleService, useValue: { isAdmin: signal(true) } },
        { provide: ScConfirmService, useValue: { confirm: async () => true } },
      ],
    });
    TestBed.overrideComponent(TopicCardComponent, { remove: { imports: [FeedbackComposerComponent] }, add: { imports: [ComposerStubComponent] } });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('de', deCatalog as never);
    t.use('de');
    dock = TestBed.inject(FeedbackDockService);
    fixture = TestBed.createComponent(FeedbackPanelComponent);
    fixture.componentRef.setInput('admin', true);
  });

  /** The admin's dock: the board feeds the panel. */
  function showBoard(threads: ReadonlyMap<string, FeedbackMessage[]> = new Map()): void {
    const topics = boardTopics([...items().map((i) => i.row), ...rows()], threads, items());
    dock.setTopicSource({ topics: signal(topics), loaded: signal(true), error: signal(null), people, refresh: vi.fn() });
    dock.show('topics');
    render();
  }

  it('stacks the waiting topics: one card in front, the next three with their titles below', () => {
    items.set([1, 2, 3, 4, 5].map((n) => review(`r${n}`, n)));
    showBoard();
    expect(el().querySelector('sc-topic-card h4')!.textContent).toBe('Titel 1');
    expect([...el().querySelectorAll('.peek strong')].map((s) => s.textContent)).toEqual(['Titel 2', 'Titel 3', 'Titel 4']);
    expect(el().querySelectorAll('.drops button').length).toBe(4);
    (el().querySelectorAll('.peek')[1] as HTMLElement).click();
    render();
    expect(el().querySelector('sc-topic-card h4')!.textContent).toBe('Titel 3');
    button('Später').click();
    render();
    expect(el().querySelector('sc-topic-card h4')!.textContent).toBe('Titel 4');
    expect(el().querySelector('.drops .is-cur')!.getAttribute('aria-label')).toBe('Abnahme: Titel 4');
  });

  describe('whose topics the open "Du bist dran" tab shows (#539)', () => {
    const by = (id: string, role: string, name: string): Partial<FeedbackRow> =>
      ({ origin: 'human', source: 'admin', author_id: id, author: { display_name: name, username: null, role } }) as Partial<FeedbackRow>;
    const tab = () => el().querySelector<HTMLButtonElement>('.is-you .go')!;
    const said = () => el().querySelector('[role="status"].sc-sr-only')!.textContent!.trim();
    const titles = () => [...el().querySelectorAll('sc-topic-card h4, .peek strong')].map((h) => h.textContent);
    const step = () => {
      tab().click();
      render();
    };
    const five = () => [
      review('r1', 1, by('v', 'viewer', 'Vic')), review('r2', 2, by('b', 'admin', 'Bea')), review('r3', 3, by('a', 'admin', 'Ada')),
      review('r4', 4, by('c', 'collaborator', 'Cleo')), review('r5', 5, by('a', 'admin', 'Ada')),
    ];

    it('steps through me, the other admins, collaborators, viewers and back to everyone, seen and said', () => {
      items.set(five());
      showBoard();
      expect([tab().getAttribute('aria-label'), said()]).toEqual(['Team ist dran 5', '']);
      const seen: unknown[] = [];
      for (let i = 0; i < 5; i++) {
        step();
        seen.push([el().querySelector('.who small')!.textContent, el().querySelector('.who small')!.className, tab().getAttribute('aria-label'), said(), titles()]);
        expect(el().querySelector('.who')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(el().querySelector('.head')!.getBoundingClientRect().bottom);
      }
      expect(seen).toEqual([
        ['Bea', 'r-admin', 'Team ist dran 1, nur Bea (Admin)', 'nur Bea (Admin), 1', ['Titel 2']],
        ['Ada', 'r-admin', 'Team ist dran 2, nur Ada (Admin)', 'nur Ada (Admin), 2', ['Titel 3', 'Titel 5']],
        ['Zoe', 'r-admin', 'Team ist dran 0, nur Zoe (Admin)', 'nur Zoe (Admin), 0', []],
        ['Collaborator', 'r-collaborator', 'Team ist dran 1, nur Collaborator', 'nur Collaborator, 1', ['Titel 4']],
        ['Viewer', 'r-viewer', 'Team ist dran 1, nur Viewer', 'nur Viewer, 1', ['Titel 1']],
      ]);
      step();
      expect(el().querySelector('.who')).toBeNull();
      expect([tab().getAttribute('aria-label'), said(), titles().length]).toEqual(['Team ist dran 5', 'alle Themen', 4]);
    });

    it('shows the count of a group like the count of everyone: drops and "+N", else the plain number', () => {
      items.set([1, 2, 3, 4, 5, 6].map((n) => review(`r${n}`, n, by('b', 'admin', 'Bea'))));
      showBoard();
      const count = () => {
        const more = el().querySelector('.drops > small')!;
        const { fontSize, fontWeight, color, backgroundColor } = getComputedStyle(more);
        return [el().querySelectorAll('.drops button').length, more.textContent, getComputedStyle(tab().querySelector('b')!).display, fontSize, fontWeight, color, backgroundColor];
      };
      const everyone = count();
      expect(everyone.slice(0, 3)).toEqual([4, '+2', 'none']);
      step();
      expect(el().querySelector('.who small')!.textContent).toBe('Bea');
      expect(count()).toEqual(everyone);
      step(); // Ada: nothing waits
      expect([el().querySelector('.drops'), tab().querySelector('b')!.textContent, tab().querySelector('.who b')]).toEqual([null, '0', null]);
    });

    it('speaks to the person, not the team, over their own topics', () => {
      fixture.componentRef.setInput('admin', false);
      dock.show('topics');
      render();
      expect(tab().getAttribute('aria-label')).toBe('Du bist dran 0');
    });

    it('stays with the group, and says it is empty, when its last topic is settled', () => {
      const topics = signal(boardTopics(five().map((i) => i.row), new Map(), five()));
      dock.setTopicSource({ topics, loaded: signal(true), error: signal(null), people, refresh: vi.fn() });
      dock.show('topics');
      render();
      step();
      expect(titles()).toEqual(['Titel 2']);
      topics.update((all) => all.filter((t) => t.id !== 'r2'));
      render();
      expect([tab().getAttribute('aria-label'), said()]).toEqual(['Team ist dran 0, nur Bea (Admin)', 'nur Bea (Admin), 0']);
      expect(el().querySelector('.empty')!.textContent).toBe('Bea: Hier wartet gerade nichts.');
      expect(el().querySelector('.list')).toBeNull();
    });

    it('forgets the group when another tab opens', () => {
      items.set(five());
      showBoard();
      step();
      el().querySelector<HTMLButtonElement>('.tab:not(.is-you) .go')!.click();
      render();
      expect(said()).toBe('');
      step();
      expect([dock.station(), dock.turnGroup(), said()]).toEqual(['turn', null, '']);
    });

    it('steps on when one admin filed everything', () => {
      items.set([review('r1', 1, by('a', 'admin', 'Ada')), review('r2', 2, by('a', 'admin', 'Ada'))]);
      showBoard();
      step();
      expect([dock.turnGroup()?.name, titles()]).toEqual(['Bea', []]);
      step();
      expect([dock.turnGroup()?.name, titles()]).toEqual(['Ada', ['Titel 1', 'Titel 2']]);
    });
  });

  it('offers no "Später" with a single card, signs a review off, and says what changed', () => {
    items.set([{ ...review('r1', 1, { route: '/hq' }), changed: 'Die Köpfe kleben ruhig oben.' }]);
    showBoard();
    expect(button('Später')).toBeUndefined();
    expect(text()).toContain('Die Köpfe kleben ruhig oben.');
    expect(el().querySelector<HTMLAnchorElement>('sc-topic-card h4 a')!.getAttribute('href')).toBe('/hq');
    button('Passt').click();
    expect(board.acceptReview).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('says that a review without a spot has no pictures', () => {
    items.set([review('r1', 1)]);
    showBoard();
    expect(text()).toContain('ohne Stelle gemeldet');
  });

  it('sends a routine question with one click', () => {
    const draft = { id: 'd1', feedback_id: 'q1', body: 'C8 oder C8X?', options: ['C8', 'C8X'], state: 'draft' as const, created_at: '' };
    items.set([{ kind: 'question', row: row('q1', 4, { status: 'needs_input' }), draft }]);
    showBoard();
    expect(text()).toContain('C8 oder C8X?');
    button('Senden').click();
    expect(board.publishQuestion).toHaveBeenCalledWith(draft);
  });

  it('shows what the routine waits for and answers it with one tap or in the composer', async () => {
    const held = row('h1', 4, { status: 'in_progress', ship_ref: 'https://github.com/o/r/pull/1' });
    items.set([{ kind: 'answer', row: held, ask: { body: 'Bereit: **PR 1**', options: ['Mergen', 'Noch nicht'], at: '2026-11-21T10:00:00Z' } }]);
    showBoard();
    expect(text()).toContain('Rückfrage');
    expect(el().querySelector('sc-topic-card .md strong')!.textContent).toBe('PR 1');
    button('Mergen').click();
    expect(board.answer).toHaveBeenCalledWith(expect.objectContaining({ id: 'h1' }), { text: 'Mergen', images: [] }, 'option');
    await fixture.whenStable();
    render();
    expect(el().querySelector('sc-feedback-composer')).toBeNull();
    button('Antworten').click();
    render();
    const composer = fixture.debugElement.query(By.directive(ComposerStubComponent)).componentInstance as ComposerStubComponent;
    const payload = { text: 'Erst den Test', images: [] };
    expect(await (composer.onSubmit() as (p: typeof payload) => Promise<boolean>)(payload)).toBe(true);
    expect(board.answer).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'h1' }), payload, 'text');
  });

  it('releases a topic, or declines it with a canned reason', () => {
    items.set([{ kind: 'release', row: row('f1', 5, { status: 'open', source: 'user', triaged: false }) }]);
    showBoard();
    button('Freigeben').click();
    expect(board.release).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }));
    button('Ablehnen').click();
    render();
    button('Duplikat').click();
    render();
    button('Nicht umsetzen').click();
    expect(board.decline).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }), expect.stringContaining('schon einmal'));
  });

  it('says why a released topic of a non-admin has no "Freigeben", and still lets the admin decline it (#570)', () => {
    rows.set([
      row('c1', 5, { status: 'open', source: 'user', triaged: true, author: { display_name: null, username: 'cleo', role: 'collaborator' } }),
      row('a1', 4, { status: 'open', source: 'admin' }),
    ]);
    showBoard();
    dock.openTopic('a1');
    render();
    expect(text()).not.toContain('Keine Freigabe nötig');
    expect(button('Ablehnen')).toBeUndefined();
    dock.openTopic('c1');
    render();
    expect(text()).toContain('Keine Freigabe nötig');
    expect(button('Freigeben')).toBeUndefined();
    expect(button('Kommentieren')).toBeDefined();
    button('Ablehnen').click();
    render();
    button('Duplikat').click();
    render();
    button('Nicht umsetzen').click();
    expect(board.decline).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1' }), expect.stringContaining('schon einmal'));
  });

  it('writes "Nachbessern" in the full composer: files, Komplex from the topic, payload to the board (#498)', async () => {
    items.set([review('r1', 1, { complex: true })]);
    showBoard();
    button('Nachbessern').click();
    render();
    const composer = fixture.debugElement.query(By.directive(ComposerStubComponent)).componentInstance as ComposerStubComponent;
    expect(composer.allowFiles()).toBe(true);
    expect(composer.complexToggle()).toBe(true);
    expect(composer.complexStart()).toBe(true);
    expect(composer.draftScope()).toBe('admin:thread:r1');
    const payload = { text: 'Abstand größer', images: [], complex: false };
    const submit = composer.onSubmit() as (p: typeof payload) => Promise<boolean>;
    expect(await submit(payload)).toBe(true);
    expect(board.reopenReview).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), payload);
    render();
    expect(fixture.debugElement.query(By.directive(ComposerStubComponent))).toBeNull();
  });

  it('closes the "Nachbessern" form on Escape without sending', () => {
    items.set([review('r1', 1)]);
    showBoard();
    button('Nachbessern').click();
    render();
    el().querySelector('sc-feedback-composer')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    render();
    expect(el().querySelector('sc-feedback-composer')).toBeNull();
    expect(board.reopenReview).not.toHaveBeenCalled();
  });

  it('lists the other steps as rows with a hint, and opens one as a card', () => {
    rows.set([row('o1', 1, { status: 'open', source: 'admin' }), row('o2', 2, { status: 'in_progress' })]);
    showBoard();
    button('Eingegangen').click();
    render();
    expect(el().querySelectorAll('.row').length).toBe(1);
    expect(text()).toContain('Noch nicht angefangen.');
    (el().querySelector('.row') as HTMLElement).click();
    render();
    expect(el().querySelector('sc-topic-card h4')!.textContent).toBe('Titel 1');
    // #516: the way back is an icon control in the meta line, not a row of its own below the text.
    const back = el().querySelector<HTMLButtonElement>('sc-topic-card .meta button.back')!;
    expect(back.getAttribute('aria-label')).toBe('Zur Liste');
    expect(el().querySelector('sc-topic-card .acts')?.textContent ?? '').not.toContain('Zur Liste');
    back.click();
    render();
    expect(el().querySelector('sc-topic-card')).toBeNull();
  });

  it('names the author in the meta line and lays the picture behind the whole card (#516)', () => {
    const shot = '![screenshot-2026-12-22T10-14-38.png](https://x/object/public/feedback-images/u/screenshot.png)';
    rows.set([row('o1', 1, { status: 'open', source: 'admin', author_id: 'someone', author: { display_name: 'Ada' } as FeedbackRow['author'], body: `Text ${shot}` })]);
    showBoard();
    button('Eingegangen').click();
    render();
    (el().querySelector('.row') as HTMLElement).click();
    render();
    const card = el().querySelector<HTMLElement>('sc-topic-card')!;
    const meta = card.querySelector('.meta')!.textContent!.replace(/\s+/g, ' ');
    expect(meta).toContain('Von Ada');
    // Filed and shown at the same moment: the time stands once.
    expect(meta).not.toContain('eingereicht');
    expect(card.querySelector('p.by')).toBeNull();
    expect(card.classList).toContain('is-backdrop');
    dock.toggleLarge();
    render();
    expect(card.classList).not.toContain('is-backdrop');
  });

  it('lets the admin comment on a received topic in the composer, and offers no comment elsewhere (#515)', async () => {
    rows.set([row('o1', 1, { status: 'open', source: 'admin' }), row('o2', 2, { status: 'in_progress' })]);
    showBoard();
    button('Eingegangen').click();
    render();
    (el().querySelector('.row') as HTMLElement).click();
    render();
    button('Kommentieren').click();
    render();
    const composer = fixture.debugElement.query(By.directive(ComposerStubComponent)).componentInstance as ComposerStubComponent;
    expect(composer.draftScope()).toBe('admin:thread:o1');
    expect(composer.allowFiles()).toBe(true);
    const payload = { text: 'Bitte auch mobil', images: [] };
    const submit = composer.onSubmit() as (p: typeof payload) => Promise<boolean>;
    expect(await submit(payload)).toBe(true);
    expect(board.comment).toHaveBeenCalledWith(expect.objectContaining({ id: 'o1' }), payload);
    render();
    expect(fixture.debugElement.query(By.directive(ComposerStubComponent))).toBeNull();
    el().querySelector<HTMLButtonElement>('sc-topic-card button.back')!.click();
    render();
    button('Arbeit').click();
    render();
    (el().querySelector('.row') as HTMLElement).click();
    render();
    expect(button('Kommentieren')).toBeUndefined();
  });

  it('lets the admin reopen a finished Live topic in the composer, and offers it on no other step (#525)', async () => {
    rows.set([
      row('l1', 1, { reviewed_at: '2026-11-25T10:00:00Z', shipped_at: '2026-11-24T10:00:00Z' }),
      row('o1', 2, { status: 'open', source: 'admin' }),
    ]);
    showBoard();
    button('Live').click();
    render();
    (el().querySelector('.row') as HTMLElement).click();
    render();
    button('Wieder öffnen').click();
    render();
    const composer = fixture.debugElement.query(By.directive(ComposerStubComponent)).componentInstance as ComposerStubComponent;
    expect(composer.draftScope()).toBe('admin:thread:l1');
    const payload = { text: 'Bitte nochmal ansehen', images: [] };
    const submit = composer.onSubmit() as (p: typeof payload) => Promise<boolean>;
    expect(await submit(payload)).toBe(true);
    expect(board.reopenTopic).toHaveBeenCalledWith(expect.objectContaining({ id: 'l1' }), payload);
    expect(board.reopenReview).not.toHaveBeenCalled();
    render();
    expect(fixture.debugElement.query(By.directive(ComposerStubComponent))).toBeNull();
    el().querySelector<HTMLButtonElement>('sc-topic-card button.back')!.click();
    render();
    button('Eingegangen').click();
    render();
    (el().querySelector('.row') as HTMLElement).click();
    render();
    expect(button('Wieder öffnen')).toBeUndefined();
  });

  it('says so when nothing waits', () => {
    showBoard();
    expect(text()).toContain('Gerade wartet nichts.');
  });

  it('leads from the card to its place, and says so when that is gone (#549, #554)', () => {
    items.set([review('r1', 1, { route: '/hq?tab=a', view: 'hq=classic' })]);
    showBoard();
    const link = el().querySelector<HTMLAnchorElement>('sc-topic-card h4 a')!;
    expect(link.getAttribute('href')).toBe('/hq?tab=a&view=classic');
    expect(el().querySelector('sc-topic-card')!.textContent).not.toContain('Hingehen');
    dock.lostSpot.set('r1');
    render();
    expect(el().querySelector('h4 + .lost')!.textContent).toContain('Stelle nicht mehr da');
    const go = vi.spyOn(dock, 'goToSpot');
    link.click();
    expect(go).toHaveBeenCalledWith('r1');
  });

  it('makes the title the link to the place, a plain title without one (#549)', () => {
    items.set([review('r1', 1, { route: '/hq?tab=a' }), review('r2', 2)]);
    showBoard();
    const title = el().querySelector<HTMLAnchorElement>('sc-topic-card h4 a')!;
    expect([title.getAttribute('href'), title.textContent]).toEqual(['/hq?tab=a', 'Titel 1']);
    const go = vi.spyOn(dock, 'goToSpot').mockImplementation(() => undefined);
    const swallow = (ev: Event) => ev.preventDefault();
    document.addEventListener('click', swallow);
    title.dispatchEvent(new MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true }));
    document.removeEventListener('click', swallow);
    expect(go).not.toHaveBeenCalled();
    title.click();
    expect(go).toHaveBeenCalledWith('r1');
    dock.openTopic('r2');
    render();
    expect(el().querySelector('sc-topic-card h4')!.textContent).toBe('Titel 2');
    expect(el().querySelector('sc-topic-card :is(h4 a, .lost)')).toBeNull();
  });

  it('leads a topic without a stored page to the one its ship changed; its tile still opens the card (#549)', async () => {
    items.set([review('r1', 1)]);
    showBoard(new Map([['r1', [{
      id: 'm', feedback_id: 'r1', author_id: null, is_system: true, created_at: '2026-11-22T10:00:00Z', author: null,
      body: 'Live seit 14:05 auf `https://versecompanion-alpha.vercel.app/hq/storage` — das',
    }]]]));
    const hrefs = [...el().querySelectorAll('sc-topic-card a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toEqual(['/hq/storage']);
    expect(titleHint()).toMatch(/^HQ · Lager: /);
    dock.show('pages');
    render();
    expect(el().querySelector('.tile')!.tagName).toBe('BUTTON');
    dock.goToSpot('r1');
    await TestBed.inject(Router).navigateByUrl('/hq/storage');
    expect([dock.shownView(), dock.spotTopic()?.id]).toEqual(['pins', 'r1']);
  });

  it('leads a topic about the panel itself into the panel, by name, link and tile (#561)', () => {
    items.set([review('r1', 1, { route: '/hq/storage', target: { route: '/', panel: true } })]);
    showBoard();
    const links = [...el().querySelectorAll<HTMLAnchorElement>('sc-topic-card a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/?feedback=r1']);
    expect(titleHint()).toContain('Feedback-Panel');
    expect(text()).not.toContain('HQ · Lager');
    expect(text()).not.toContain('ohne Stelle gemeldet');
    dock.pointed.set(true);
    render();
    el().querySelector('.hit')!.dispatchEvent(new Event('animationend'));
    render();
    expect([dock.pointed(), el().querySelector('.hit')]).toEqual([false, null]);
    dock.show('pages');
    render();
    const tile = el().querySelector<HTMLButtonElement>('button.tile')!;
    expect(tile.textContent).toContain('Feedback-Panel');
    tile.click();
    expect([dock.shownView(), dock.shownTopic()?.id]).toEqual(['topics', 'r1']);
  });

  it('has the way to its place on every row of a list, a finished topic included (#554)', () => {
    const done = { reviewed_at: '2026-11-25T10:00:00Z' };
    rows.set([row('l1', 1, { ...done, route: '/hq/storage?bestand=alles' }), row('l2', 2, done)]);
    showBoard();
    button('Live').click();
    render();
    expect(el().querySelectorAll('.row').length).toBe(2);
    const links = [...el().querySelectorAll<HTMLAnchorElement>('a.to')];
    expect(links.map((a) => [a.getAttribute('href'), a.getAttribute('aria-label')])).toEqual([['/hq/storage?bestand=alles', 'Hingehen: Titel 1']]);
    expect(text()).toContain('HQ · Lager');
  });

  it('opens a topic in a bubble at its pin, decides it there, and takes a half-written reason along (#554)', async () => {
    const spot = { selector: '#bubble-spot', label: 'X', rect: { x: 0, y: 0, w: 200, h: 40 }, viewport: { w: 1280, h: 720 } };
    const page = document.createElement('main');
    page.innerHTML = '<div id="bubble-spot" style="width:200px;height:40px"></div>';
    document.body.prepend(page);
    items.set([{ kind: 'release', row: row('r1', 1, { status: 'open', route: '/', spot }) }]);
    showBoard();
    button('Ablehnen').click();
    render();
    const note = el().querySelector<HTMLTextAreaElement>('textarea')!;
    note.value = 'Gibt es schon';
    note.dispatchEvent(new Event('input'));
    const layer = TestBed.createComponent(FeedbackPinsLayerComponent);
    try {
      layer.detectChanges();
      el().querySelector<HTMLAnchorElement>('sc-topic-card h4 a')!.click();
      expect(dock.spotTopic()?.id).toBe('r1');
      const bubble = () => (layer.nativeElement as HTMLElement).querySelector<HTMLElement>('sc-topic-bubble');
      await vi.waitFor(() => {
        layer.detectChanges();
        expect(bubble()?.querySelector('h4')?.textContent).toBe('Titel 1');
      });
      expect(bubble()!.querySelector(':is(h4 a, .way)')).toBeNull();
      expect(bubble()!.querySelector('textarea')!.value).toBe('Gibt es schon');
      expect(dock.note()).toBeNull();
      bubble()!.querySelector<HTMLButtonElement>('.go')!.click();
      expect(board.decline).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), 'Gibt es schon');
      bubble()!.querySelector<HTMLButtonElement>('[aria-label="Schließen"]')!.click();
      layer.detectChanges();
      expect([bubble(), dock.shownView()]).toEqual([null, 'pins']);
    } finally {
      layer.destroy();
      page.remove();
    }
  });

  it('offers no way to a topic without a page', () => {
    items.set([review('r1', 1)]);
    showBoard();
    expect(el().querySelector('sc-topic-card .way')).toBeNull();
  });

  it('pages the long Live list', () => {
    rows.set(Array.from({ length: 40 }, (_, i) => row(`l${i}`, i + 1, { reviewed_at: '2026-11-25T10:00:00Z', shipped_at: '2026-11-24T10:00:00Z' })));
    showBoard();
    button('Live').click();
    render();
    expect(el().querySelectorAll('.row').length).toBe(30);
    button('10 weitere').click();
    render();
    expect(el().querySelectorAll('.row').length).toBe(40);
  });

  it('shows every page with open topics as a link that switches to its pins', () => {
    rows.set([row('o1', 1, { status: 'open', source: 'admin', route: '/hq' }), row('o2', 2, { status: 'open', source: 'admin' })]);
    showBoard();
    dock.show('pages');
    render();
    expect([...el().querySelectorAll('.cap')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['HQ 1 Thema', 'Ohne Stelle 1 Thema']);
    expect(el().querySelector('a.tile')!.getAttribute('href')).toBe('/hq');
    const go = vi.spyOn(dock, 'goToPage');
    el().querySelector<HTMLAnchorElement>('a.tile')!.click();
    expect(go).toHaveBeenCalledWith(expect.objectContaining({ path: '/hq' }));
  });

  it('narrows the pages to the tab picked above them, and shows every page again from the same tab (#484)', () => {
    items.set([review('r1', 1, { route: '/verse' })]);
    rows.set([row('o1', 2, { status: 'open', source: 'admin', route: '/hq' }), row('o2', 3, { status: 'open', source: 'admin', route: '/hq?tab=a' })]);
    showBoard();
    dock.show('pages');
    render();
    const caps = () => [...el().querySelectorAll('.cap')].map((c) => c.textContent!.replace(/\s+/g, ' ').trim());
    const tab = (label: string) => [...el().querySelectorAll<HTMLButtonElement>('.go')].find((b) => b.textContent!.includes(label))!;
    expect(caps()).toEqual(['Verse 1 Thema', 'HQ 2 Themen']);
    tab('Team ist dran').click();
    render();
    expect(caps()).toEqual(['Verse 1 Thema']);
    expect(tab('Team ist dran').getAttribute('aria-pressed')).toBe('true');
    expect(dock.shownView()).toBe('pages');
    tab('Live').click();
    render();
    expect(el().querySelectorAll('.tile').length).toBe(0);
    expect(text()).toContain('Auf keiner Seite hängt ein Thema aus „Live“.');
    button('Alle Seiten zeigen').click();
    render();
    expect(caps()).toEqual(['Verse 1 Thema', 'HQ 2 Themen']);
    tab('Eingegangen').click();
    tab('Eingegangen').click();
    render();
    expect([dock.pageStation(), caps().length]).toEqual([null, 2]);
  });

  it('counts the pins of a step in one bubble on its filter chip, switched on and off (#486)', () => {
    rows.set([1, 2, 3, 4].map((n) => row(`o${n}`, n, { status: 'open', source: 'admin', route: '/' })));
    showBoard();
    dock.show('pins');
    render();
    const chips = () => [...el().querySelectorAll<HTMLButtonElement>('.chip')];
    expect(chips().length).toBe(1);
    const [chip] = chips();
    expect(chip.querySelectorAll('.drop').length).toBe(0);
    expect(chip.querySelector('.num')!.textContent!.trim()).toBe('4');
    expect(chip.getAttribute('aria-label')).toBe('Eingegangen, 4 Themen');
    chip.click();
    render();
    expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
    expect(chips()[0].querySelector('.num')!.textContent!.trim()).toBe('4');
  });

  describe('what is on its way when nothing waits (#558)', () => {
    const NOW = new Date(2026, 11, 30, 14, 10);
    const ago = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
    /** Eight topics that took three hours each. */
    const history = () => [1, 2, 3, 4, 5, 6, 7, 8].map((n) => row(`h${n}`, n, { reviewed_at: ago(1), created_at: ago(24 + n), shipped_at: ago(21 + n) }));
    const nextUp = () => el().querySelector('sc-next-up')!;
    const lines = () => [...nextUp().querySelectorAll('p')].map((p) => p.textContent!.trim());
    const links = () => [...nextUp().querySelectorAll('a')];

    beforeEach(() => {
      heartbeat.state.set('online');
      heartbeat.checkedAt.set(NOW.getTime());
      rows.set([
        ...history(), row('w', 9, { status: 'in_progress', shipped_at: null, created_at: ago(1), summary: 'Geheimer Titel' }),
        row('q', 10, { status: 'open', shipped_at: null, created_at: ago(0.5) }),
      ]);
    });

    it('says how many come, when to look again, and offers that time for the calendar without naming a topic', () => {
      showBoard();
      expect(lines()).toEqual(['Schon eingereicht, geht ohne dich weiter: 1 in Arbeit, 1 in der Warteschlange', 'Schau gegen 16:30 noch mal rein, dann ist das nächste Thema wahrscheinlich hier.']);
      expect(links().map((a) => [a.textContent!.trim(), a.target, a.rel])).toEqual([['Google', '_blank', 'noopener noreferrer'], ['Outlook', '_blank', 'noopener noreferrer']]);
      const start = new Date(2026, 11, 30, 16, 30).toISOString().slice(0, 19);
      expect(decodeURIComponent(links()[0].href)).toContain(start.replace(/[-:]/g, ''));
      expect(decodeURIComponent(links()[1].href)).toContain(start);
      for (const a of links()) expect(decodeURIComponent(a.href)).not.toContain('Geheim');
    });

    it('opens a coming topic', () => {
      showBoard();
      nextUp().querySelector<HTMLButtonElement>('.row')!.click();
      render();
      expect([dock.station(), dock.detail()?.id]).toEqual(['in_progress', 'w']);
    });

    it('gives no time and no calendar while the routine is paused or not seen, or with too little history', () => {
      heartbeat.state.set('paused');
      showBoard();
      expect(lines()[1]).toBe('Die Routine pausiert gerade, deshalb gibt es keine Zeitschätzung.');
      heartbeat.state.set('offline');
      render();
      expect(lines()[1]).toBe('Die Routine meldet sich gerade nicht, deshalb gibt es keine Zeitschätzung.');
      heartbeat.state.set('running');
      rows.update((all) => all.slice(3));
      render();
      expect(lines()[1]).toBe('Für eine Zeitschätzung sind noch zu wenige Themen fertig.');
      expect(nextUp().querySelector('.cal')).toBeNull();
    });

    it('stays calm with nothing on its way, and is not there over a person\'s own topics', () => {
      rows.set(history());
      showBoard();
      expect(lines()).toEqual(['Auch in Arbeit ist gerade nichts.']);
      expect(nextUp().querySelector('ul, .cal')).toBeNull();
      fixture.componentRef.setInput('admin', false);
      render();
      expect(el().querySelector('sc-next-up')).toBeNull();
    });
  });

  it('opens the tile without a page on its one topic', () => {
    rows.set([row('r', 1, { status: 'open', shipped_at: null })]);
    showBoard();
    dock.show('pages');
    render();
    el().querySelector<HTMLButtonElement>('button.tile')!.click();
    render();
    expect([dock.shownView(), dock.detail()?.id]).toEqual(['topics', 'r']);
  });

  it('shows an author why their topic was declined, formatted instead of raw markup', () => {
    own.set([{ id: 'd', body: 'Werte fehlen', created_at: '2026-11-28T00:00:00Z', updated_at: '2026-11-28T00:00:00Z', decision_note: '**Gibt es schon** im [Codex](https://example.com/codex)', author_status: 'declined', user_status: 'declined' }]);
    fixture.componentRef.setInput('admin', false);
    dock.show('topics');
    dock.openTopic('d');
    render();
    const note = el().querySelector<HTMLElement>('sc-topic-card .md')!;
    expect(note.querySelector('strong')!.textContent).toBe('Gibt es schon');
    expect(note.querySelector('a')!.getAttribute('href')).toBe('https://example.com/codex');
    expect(text()).not.toContain('**');
  });

  it('lets an author answer the question of the team, without the admin way to the board', () => {
    own.set([{ id: 'o', body: 'Werte fehlen', created_at: '2026-11-28T00:00:00Z', updated_at: '2026-11-28T00:00:00Z', decision_note: null, author_status: 'question', user_status: 'waiting' }]);
    fixture.componentRef.setInput('admin', false);
    dock.show('topics');
    render();
    expect(text()).toContain('Welches Schiff?');
    expect(el().querySelector('.board')).toBeNull();
    button('C8X').click();
    expect(answerQuestion).toHaveBeenCalledWith('o', 'C8X', 'option');
  });
});
