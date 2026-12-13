import { ComponentFixture, TestBed } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { FeedbackAttachmentSignerService } from '../../../feedback/feedback-attachment-signer.service';
import { LocaleService } from '../../../core/locale/locale.service';
import { FeedbackRow } from '../feedback.types';
import deCatalog from '../../../../../public/i18n/de.json';
import enCatalog from '../../../../../public/i18n/en.json';
import { AdminTurnService } from './admin-turn.service';
import { TurnItem } from './admin-turn.logic';
import { FeedbackAdminTurnComponent } from './feedback-admin-turn.component';

function review(id: string, seq: number): FeedbackRow {
  return {
    id,
    seq,
    author_id: 'u',
    body: `topic ${seq}`,
    summary: `Titel ${seq}`,
    status: 'shipped',
    reviewed_at: null,
    ship_ref: null,
    processing_note: null,
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-20T10:00:00Z',
    shipped_at: `2026-11-2${seq}T10:00:00Z`,
    processed_at: null,
    author: null,
    review_before_url: null,
    review_after_url: null,
  };
}

describe('FeedbackAdminTurnComponent', () => {
  let fixture: ComponentFixture<FeedbackAdminTurnComponent>;
  const items = signal<TurnItem[]>([]);
  const acceptReview = vi.fn();
  const publishQuestion = vi.fn();
  const release = vi.fn();
  const reopenReview = vi.fn(async () => true);
  const decline = vi.fn(async () => true);

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  const button = (label: string) =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').includes(label),
    ) as HTMLButtonElement | undefined;

  beforeEach(() => {
    items.set([]);
    acceptReview.mockReset();
    publishQuestion.mockReset();
    release.mockReset();
    reopenReview.mockClear();
    decline.mockClear();
    const fake = {
      items,
      reviews: computed(() => items().filter((i) => i.kind === 'review')),
      loaded: signal(true),
      errorKey: signal<string | null>(null),
      busyId: signal<string | null>(null),
      hold: vi.fn(() => () => undefined),
      refresh: vi.fn(),
      acceptReview,
      publishQuestion,
      release,
      reopenReview,
      decline,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTranslateService({ fallbackLang: 'de' }),
        { provide: AdminTurnService, useValue: fake },
        { provide: FeedbackAttachmentSignerService, useValue: { urlFor: (s: string) => s } },
        { provide: LocaleService, useValue: { intlLocale: signal('de-DE') } },
      ],
    });
    const t = TestBed.inject(TranslateService);
    t.setTranslation('de', deCatalog as never);
    t.setTranslation('en', enCatalog as never);
    t.use('de');
    fixture = TestBed.createComponent(FeedbackAdminTurnComponent);
  });

  it('walks the pending reviews "1 von 3" -> "2 von 3" with "Nächste Abnahme"', () => {
    items.set([1, 2, 3].map((n) => ({ kind: 'review', row: review(`r${n}`, n) }) as TurnItem));
    fixture.detectChanges();
    expect(text()).toContain('1 von 3');
    expect(text()).toContain('Titel 1');
    button('Nächste Abnahme')!.click();
    fixture.detectChanges();
    expect(text()).toContain('2 von 3');
    expect(text()).toContain('Titel 2');
    expect(text()).not.toContain('Titel 1');
  });

  it('lists only the items of the "Diese Seite" route when given one', () => {
    const onPage = { ...review('r1', 1), route: '/admin/telemetry?tab=x' };
    const elsewhere = { ...review('r2', 2), route: '/hq' };
    const noSpot = review('r3', 3);
    items.set([onPage, elsewhere, noSpot].map((row) => ({ kind: 'review', row }) as TurnItem));
    fixture.componentRef.setInput('route', '/admin/telemetry');
    fixture.detectChanges();
    expect(text()).toContain('1 von 1');
    expect(text()).toContain('Titel 1');
    fixture.componentRef.setInput('route', null);
    fixture.detectChanges();
    expect(text()).toContain('1 von 3');
  });

  it('says once why a review has no before/after images instead of two empty frames', () => {
    items.set([{ kind: 'review', row: review('r1', 1) }]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.sc-turn-ba')).toBeNull();
    expect(text()).toContain('ohne Stelle gemeldet');
  });

  it('shows the before/after pair when the routine captured images', () => {
    const row = { ...review('r1', 1), route: '/hq', review_before_url: 'https://x/before.png', review_after_url: 'https://x/after.png' };
    items.set([{ kind: 'review', row }]);
    fixture.detectChanges();
    const imgs = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.sc-turn-ba img')].map((i) => i.getAttribute('src'));
    expect(imgs).toEqual(['https://x/before.png', 'https://x/after.png']);
  });

  it('offers no "Nächste Abnahme" for a single review and accepts through the service', () => {
    items.set([{ kind: 'review', row: review('r1', 1) }]);
    fixture.detectChanges();
    expect(button('Nächste Abnahme')).toBeUndefined();
    button('Passt')!.click();
    expect(acceptReview).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }));
  });

  it('sends a routine-drafted question with one click', () => {
    const row = { ...review('q1', 4), status: 'needs_input' as const };
    const draft = { id: 'd1', feedback_id: 'q1', body: 'C8 oder C8X?', options: ['C8', 'C8X'], state: 'draft' as const, created_at: '' };
    items.set([{ kind: 'question', row, draft }]);
    fixture.detectChanges();
    expect(text()).toContain('C8 oder C8X?');
    expect(text()).toContain('C8X');
    button('An Nutzer senden')!.click();
    expect(publishQuestion).toHaveBeenCalledWith(draft);
  });

  it('shows the routine assessment on a release and releases on "Freigeben"', () => {
    const row = { ...review('f1', 5), status: 'open' as const, source: 'user' as const, triaged: false, summary: 'klein, eindeutig' };
    items.set([{ kind: 'release', row }]);
    fixture.detectChanges();
    expect(text()).toContain('klein, eindeutig');
    button('Freigeben')!.click();
    expect(release).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }));
  });
  /** Types into the open note field and presses Enter with the given modifiers. */
  function typeAndPress(value: string, init: KeyboardEventInit): void {
    const ta = (fixture.nativeElement as HTMLElement).querySelector('textarea.sc-turn-note') as HTMLTextAreaElement;
    ta.value = value;
    ta.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    ta.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init }));
  }

  it('sends the "Nachbessern" note on Ctrl+Enter not on plain Enter (#458)', () => {
    items.set([{ kind: 'review', row: review('r1', 1) }]);
    fixture.detectChanges();
    button('Nachbessern')!.click();
    fixture.detectChanges();
    typeAndPress('Abstand größer', {});
    expect(reopenReview).not.toHaveBeenCalled();
    typeAndPress('Abstand größer', { ctrlKey: true });
    expect(reopenReview).toHaveBeenCalledWith(expect.objectContaining({ id: 'r1' }), 'Abstand größer');
  });

  it('sends the "Nachbessern" note on Cmd+Enter too', () => {
    items.set([{ kind: 'review', row: review('r1', 1) }]);
    fixture.detectChanges();
    button('Nachbessern')!.click();
    fixture.detectChanges();
    typeAndPress('Abstand größer', { metaKey: true });
    expect(reopenReview).toHaveBeenCalledTimes(1);
  });

  it('ignores Ctrl+Enter on an empty note', () => {
    items.set([{ kind: 'review', row: review('r1', 1) }]);
    fixture.detectChanges();
    button('Nachbessern')!.click();
    fixture.detectChanges();
    typeAndPress('   ', { ctrlKey: true });
    expect(reopenReview).not.toHaveBeenCalled();
  });

  it('sends the decline note on Ctrl+Enter', () => {
    const row = { ...review('f1', 5), status: 'open' as const, source: 'user' as const, triaged: false };
    items.set([{ kind: 'release', row }]);
    fixture.detectChanges();
    button('Ablehnen')!.click();
    fixture.detectChanges();
    typeAndPress('Schon erledigt', { ctrlKey: true });
    expect(decline).toHaveBeenCalledWith(expect.objectContaining({ id: 'f1' }), 'Schon erledigt');
  });
  it('says what the ship changed before the images, and unfolds a long sentence (#467)', () => {
    const long = 'Die Analyse-Köpfe der klassischen Ansicht kleben beim Scrollen ruhig oben, '.repeat(3).trim();
    const row = { ...review('r1', 1), route: '/hq', review_before_url: 'https://x/before.png', review_after_url: 'https://x/after.png' };
    items.set([{ kind: 'review', row, changed: long }]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const change = el.querySelector('.sc-turn-change')!;
    expect(change.textContent).toContain('Geändert:');
    expect(change.textContent).toContain('kleben beim Scrollen');
    // The change text and the decision stand above the thumbnails.
    const ba = el.querySelector('.sc-turn-ba')!;
    expect(change.compareDocumentPosition(ba) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const more = button('Ganz lesen')!;
    expect(more.getAttribute('aria-expanded')).toBe('false');
    more.click();
    fixture.detectChanges();
    expect(change.classList).toContain('is-open');
    expect(button('Weniger')).toBeDefined();
  });

  it('falls back to the topic summary when no review reply names the change', () => {
    items.set([{ kind: 'review', row: review('r1', 1) }]);
    fixture.detectChanges();
    const change = (fixture.nativeElement as HTMLElement).querySelector('.sc-turn-change')!;
    expect(change.textContent).toContain('Anliegen:');
    expect(change.textContent).toContain('Titel 1');
    expect(button('Ganz lesen')).toBeUndefined();
  });
});
