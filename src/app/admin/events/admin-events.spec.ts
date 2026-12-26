import { approveField, normalizeSheet, publicSheet, setByAdmin } from '../../hq/events/event-sheet';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTranslateService } from '@ngx-translate/core';
import { AuthService } from '../../auth/auth.service';
import { FakeResult, fakeSupabase } from '../../testing/fake-supabase';
import { AdminEventsComponent, fieldSummary, needsReview, rejectField } from './admin-events.component';

const pendingSheet = () =>
  normalizeSheet({ schema: 1, fields: { end: { value: '2026-12-01', confidence: 0.5, source: 'ai', review: 'pending' } } });

describe('admin event review', () => {
  it('F11: a pending field needs a decision and is blank in the public sheet', () => {
    const s = pendingSheet();
    expect(needsReview(s.fields.end)).toBe(true);
    expect(publicSheet(s).fields.end.value).toBeNull();
  });

  it('F11: approve makes the value public, set by hand wins with confidence 1', () => {
    const approved = approveField(pendingSheet(), 'end');
    expect(publicSheet(approved).fields.end.value).toBe('2026-12-01');
    const edited = setByAdmin(pendingSheet(), 'end', '2026-12-05');
    expect(edited.fields.end.confidence).toBe(1);
    expect(edited.fields.end.review).toBe('edited');
    expect(edited.fields.end.source).toBe('admin');
  });

  it('F11: reject keeps the value in the draft but hides it from readers', () => {
    const rejected = rejectField(pendingSheet(), 'end');
    expect(rejected.fields.end.review).toBe('rejected');
    expect(publicSheet(rejected).fields.end.value).toBeNull();
  });

  it('summarises values in one line', () => {
    expect(fieldSummary(null)).toBe('');
    expect(fieldSummary('2026-12-01')).toBe('2026-12-01');
    expect(fieldSummary(['verse'])).toBe('["verse"]');
  });
});

describe('AdminEventsComponent history', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('a late history of the event picked before never lands under the new one', async () => {
    const pending = new Map<unknown, (r: FakeResult) => void>();
    const event = (id: string) => ({ id, name: id, start_date: '2026-12-01', end_date: '2026-12-02', sheet: null });
    const fake = fakeSupabase({
      answer: (call) => {
        if (call.target === 'sc_events') return { data: [event('a'), event('b')] };
        if (call.target !== 'sc_event_sheet_history') return { data: [] };
        const id = call.chain.find(([m]) => m === 'eq')![1][1];
        return new Promise((resolve) => pending.set(id, resolve));
      },
    });
    TestBed.configureTestingModule({
      imports: [AdminEventsComponent],
      providers: [provideRouter([]), provideTranslateService({ fallbackLang: 'en' }), fake.provider, { provide: AuthService, useValue: { user: () => null } }],
    });
    const f = TestBed.createComponent(AdminEventsComponent);
    const tick = async () => { await new Promise((r) => setTimeout(r)); f.detectChanges(); };
    const el = f.nativeElement as HTMLElement;
    await tick();
    const rows = el.querySelectorAll<HTMLButtonElement>('.row');
    const line = (note: string): FakeResult => ({ data: [{ id: 1, actor_kind: 'ai', created_at: '2026-12-01T10:00:00Z', note }] });
    rows[0].click();
    await tick();
    rows[1].click();
    await tick();
    pending.get('b')!(line('note of b'));
    await tick();
    pending.get('a')!(line('note of a'));
    await tick();
    expect(el.querySelector('.hist')!.textContent).toContain('note of b');
    expect(el.querySelector('.hist')!.textContent).not.toContain('note of a');
  });
});
