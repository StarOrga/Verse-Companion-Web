import { ComponentFixture, TestBed } from '@angular/core/testing';
import { WritableSignal, signal } from '@angular/core';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { ComposerPrefsService } from '../../core/composer-prefs.service';
import { FeedbackDraftService, DraftEntry } from '../../feedback/feedback-draft.service';
import { DraftImageRef } from '../../feedback/feedback-draft.types';
import { PageScreenshotService } from '../../feedback/page-screenshot.service';
import { FeedbackComposerSeedService } from '../../feedback/feedback-composer-seed.service';
import { FeedbackAreaService } from '../../feedback/feedback-area.service';
import { FEEDBACK_AREAS } from '../../feedback/feedback-area.types';
import { ComposerPayload, FeedbackComposerComponent } from './feedback-composer.component';
import { FEEDBACK_MAX_CHARS } from '../../feedback/feedback-limits';
import { ScTooltipDirective } from '../../shared/tooltip/sc-tooltip.directive';
import { provideFakeAttachmentSigner } from '../../feedback/testing/fake-attachment-signer';

/** The app tooltip's text for a native element, via the directive that replaced `title`. */
function tooltipOf(fixture: ComponentFixture<unknown>, native: Element): string | null {
  const de = fixture.debugElement.query((d) => d.nativeElement === native);
  return de?.injector.get(ScTooltipDirective, null)?.scTooltip() ?? null;
}

/**
 * Stand-in for the account-bound draft store: the composer's contract with it is
 * "hand me what is stored, take what I hold, and only remove it when I say so".
 */
class FakeDraftStore {
  readonly map = signal<ReadonlyMap<string, DraftEntry>>(new Map());
  readonly staged: { scope: string; body: string; images: DraftImageRef[] }[] = [];
  readonly flushed: string[] = [];
  readonly discarded: string[] = [];
  readonly cleared: string[] = [];
  uploadUrl: string | null = 'https://db.test/storage/v1/object/public/feedback-images/u/1.jpg';

  readonly entries = this.map.asReadonly();
  readonly late = signal<ReadonlyMap<string, DraftEntry>>(new Map());

  takeLate(): void {
    this.late.set(new Map());
  }

  seed(scope: string, entry: Partial<DraftEntry>): void {
    const next = new Map(this.map());
    next.set(scope, {
      scope,
      feedbackId: null,
      body: '',
      images: [],
      updatedAt: '2026-07-29T10:00:00Z',
      dirty: false,
      failed: false,
      ...entry,
    });
    this.map.set(next);
  }

  ready(): Promise<void> {
    return Promise.resolve();
  }

  entry(scope: string): DraftEntry | null {
    return this.map().get(scope) ?? null;
  }

  stage(scope: string, body: string, images: readonly DraftImageRef[]): void {
    this.staged.push({ scope, body, images: [...images] });
  }

  flush(scope: string): Promise<void> {
    this.flushed.push(scope);
    return Promise.resolve();
  }

  discard(scope: string): Promise<void> {
    this.discarded.push(scope);
    const next = new Map(this.map());
    next.delete(scope);
    this.map.set(next);
    return Promise.resolve();
  }

  clearSent(scope: string): Promise<void> {
    this.cleared.push(scope);
    const next = new Map(this.map());
    next.delete(scope);
    this.map.set(next);
    return Promise.resolve();
  }

  uploadAttachment(): Promise<string | null> {
    return Promise.resolve(this.uploadUrl);
  }
}

let drafts: FakeDraftStore;

/**
 * The chat keyboard contract (feedback aa8d5b18): Enter sends by default,
 * Shift+Enter breaks the line and continues an active list, Ctrl/Cmd+Enter
 * still sends — and each user can mirror the mapping in the settings.
 */
describe('FeedbackComposerComponent — Enter sends', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let cmp: FeedbackComposerComponent;
  let sent: ComposerPayload[];

  async function setup(draft = 'hello', sendOnEnter = true) {
    sent = [];
    drafts = new FakeDraftStore();
    localStorage.setItem('sc.composer.sendOnEnter', sendOnEnter ? '1' : '0');

    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: drafts },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('placeholder', 'adminFeedback.compose.placeholder');
    fixture.componentRef.setInput('sendLabel', 'adminFeedback.compose.send');
    fixture.componentRef.setInput('onSubmit', (p: ComposerPayload) => {
      sent.push(p);
      return Promise.resolve(true);
    });
    fixture.detectChanges();

    cmp = fixture.componentInstance;
    typeInto(draft);
    return cmp;
  }

  /** Write into the real textarea the way a user would, caret at the end. */
  function typeInto(value: string, caret = value.length): HTMLTextAreaElement {
    const el: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    el.value = value;
    el.setSelectionRange(caret, caret);
    cmp.onInput({ target: el } as unknown as Event);
    fixture.detectChanges();
    return el;
  }

  function press(init: Partial<KeyboardEventInit> = {}): KeyboardEvent {
    const e = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true, ...init });
    cmp.onKeydown(e);
    return e;
  }

  afterEach(() => {
    localStorage.removeItem('sc.composer.sendOnEnter');
    TestBed.resetTestingModule();
  });

  it('sends on plain Enter and swallows the newline', async () => {
    await setup('ship it');
    const e = press();
    await fixture.whenStable();

    expect(e.defaultPrevented).toBe(true);
    expect(sent.map((p) => p.text)).toEqual(['ship it']);
    expect(cmp.draft()).toBe('');
  });

  it('sends on Ctrl+Enter and on Cmd+Enter (muscle memory kept)', async () => {
    await setup('via ctrl');
    press({ ctrlKey: true });
    await fixture.whenStable();
    expect(sent.map((p) => p.text)).toEqual(['via ctrl']);

    typeInto('via cmd');
    press({ metaKey: true });
    await fixture.whenStable();
    expect(sent.map((p) => p.text)).toEqual(['via ctrl', 'via cmd']);
  });

  it('does not send on Shift+Enter — the newline stays with the browser', async () => {
    await setup('line one');
    const e = press({ shiftKey: true });
    await fixture.whenStable();

    expect(e.defaultPrevented).toBe(false);
    expect(sent).toEqual([]);
    expect(cmp.draft()).toBe('line one');
  });

  it('continues a bullet list on Shift+Enter instead of sending', async () => {
    await setup('- first');
    const e = press({ shiftKey: true });
    await fixture.whenStable();

    expect(sent).toEqual([]);
    expect(e.defaultPrevented).toBe(true);
    expect(cmp.draft()).toBe('- first\n- ');
  });

  it('continues a numbered list on Shift+Enter and increments the marker', async () => {
    await setup('1. first');
    press({ shiftKey: true });
    await fixture.whenStable();

    expect(sent).toEqual([]);
    expect(cmp.draft()).toBe('1. first\n2. ');
  });

  it('leaves the list when Shift+Enter hits an empty marker line', async () => {
    await setup('- first\n- ');
    press({ shiftKey: true });
    await fixture.whenStable();

    expect(sent).toEqual([]);
    expect(cmp.draft()).toBe('- first\n\n');
  });

  it('never sends an empty or whitespace-only draft', async () => {
    await setup('   \n  ');
    const e = press();
    await fixture.whenStable();

    expect(sent).toEqual([]);
    // Enter is still consumed as "send" — it must not sneak in a newline either.
    expect(e.defaultPrevented).toBe(true);
  });

  it('ignores Enter while an IME composition is open', async () => {
    await setup('こんにち');
    const e = press({ isComposing: true });
    await fixture.whenStable();

    expect(sent).toEqual([]);
    expect(e.defaultPrevented).toBe(false);
  });

  describe('with "Enter sendet" turned off', () => {
    it('does not send on plain Enter — the newline stays with the browser', async () => {
      await setup('line one', false);
      const e = press();
      await fixture.whenStable();

      expect(e.defaultPrevented).toBe(false);
      expect(sent).toEqual([]);
      expect(cmp.draft()).toBe('line one');
    });

    it('still sends on Ctrl/Cmd+Enter', async () => {
      await setup('via ctrl', false);
      press({ ctrlKey: true });
      await fixture.whenStable();
      expect(sent.map((p) => p.text)).toEqual(['via ctrl']);

      typeInto('via cmd');
      press({ metaKey: true });
      await fixture.whenStable();
      expect(sent.map((p) => p.text)).toEqual(['via ctrl', 'via cmd']);
    });

    it('continues a list on plain Enter as well as on Shift+Enter', async () => {
      await setup('- first', false);
      press();
      await fixture.whenStable();
      expect(sent).toEqual([]);
      expect(cmp.draft()).toBe('- first\n- ');

      typeInto('1. first');
      press({ shiftKey: true });
      await fixture.whenStable();
      expect(sent).toEqual([]);
      expect(cmp.draft()).toBe('1. first\n2. ');
    });

    it('names the Ctrl/Cmd mapping in the send button tooltip', async () => {
      await setup('anything', false);
      expect(cmp.sendHintKey()).toBe('adminFeedback.compose.sendHintCtrl');

      TestBed.inject(ComposerPrefsService).setSendOnEnter(true);
      expect(cmp.sendHintKey()).toBe('adminFeedback.compose.sendHint');
    });
  });
});

/**
 * Draft persistence: someone wrote a long topic, never pressed send and closed
 * the tab — and it was gone. Everything typed here now lives on the account and
 * only leaves it on a send or an explicit discard.
 */
describe('FeedbackComposerComponent — account-bound drafts', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let cmp: FeedbackComposerComponent;
  let sent: ComposerPayload[];

  const SCOPE = 'admin:new';
  const OTHER = 'admin:workflow:0f1e2d3c-4b5a-6978-8796-a5b4c3d2e1f0';
  const IMG = 'https://db.test/storage/v1/object/public/feedback-images/u/1.jpg';

  async function mount(scope: string | null = SCOPE, ok = true) {
    sent = [];
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: drafts },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('draftScope', scope);
    fixture.componentRef.setInput('onSubmit', (p: ComposerPayload) => {
      sent.push(p);
      return Promise.resolve(ok);
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    cmp = fixture.componentInstance;
  }

  function type(value: string) {
    const el: HTMLTextAreaElement = fixture.nativeElement.querySelector('textarea');
    el.value = value;
    cmp.onInput({ target: el } as unknown as Event);
    fixture.detectChanges();
  }

  beforeEach(() => {
    drafts = new FakeDraftStore();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('restores text and attachments from the store', async () => {
    drafts.seed(SCOPE, { body: 'the long report', images: [{ id: 'i1', name: 'shot', url: IMG }] });
    await mount();

    expect(cmp.draft()).toBe('the long report');
    expect(cmp.attachments().map((a) => a.url)).toEqual([IMG]);
    expect(cmp.draftRestored()).toBe(true);
    // The restored image has no local bytes — the bucket URL is what renders.
    expect(cmp.pendingImages().map((i) => i.src)).toEqual([IMG]);
  });

  it('stages every keystroke and flushes on blur', async () => {
    await mount();
    type('half a th');
    type('half a thought');

    expect(drafts.staged.map((s) => s.body)).toEqual(['half a th', 'half a thought']);
    expect(drafts.staged.every((s) => s.scope === SCOPE)).toBe(true);

    cmp.flushDraft();
    expect(drafts.flushed).toContain(SCOPE);
  });

  it('clears the stored draft after a successful send — and only then', async () => {
    await mount(SCOPE, false);
    type('will not go through');
    await cmp.submit();

    expect(sent.length).toBe(1);
    expect(drafts.cleared).toEqual([]);
    expect(cmp.draft()).toBe('will not go through');
  });

  it('clears the stored draft once the message is persisted', async () => {
    await mount();
    type('this one lands');
    await cmp.submit();

    expect(drafts.cleared).toEqual([SCOPE]);
    expect(cmp.draft()).toBe('');
  });

  /**
   * The ✕ that used to discard a draft is gone (admin feedback 187574ed) —
   * emptying the box IS the discard now. Which means the empty box has to do
   * the whole job the button did, including dropping the stored row; leaving it
   * behind would resurrect deleted text on the next visit.
   */
  it('discards the stored draft when the box is emptied by hand', async () => {
    drafts.seed(SCOPE, { body: 'typed', images: [{ id: 'i1', name: 'shot', url: IMG }] });
    await mount();

    // A screenshot is still attached — the draft is not empty, so it stays.
    type('');
    expect(drafts.discarded, 'an attachment keeps the draft alive').toEqual([]);
    expect(cmp.hasStoredDraft()).toBe(true);

    cmp.removeAt(0);
    expect(drafts.discarded).toEqual([SCOPE]);
    expect(cmp.draft()).toBe('');
    expect(cmp.attachments()).toEqual([]);
    expect(cmp.hasStoredDraft()).toBe(false);
  });

  it('treats whitespace-only text as empty rather than as a draft worth keeping', async () => {
    drafts.seed(SCOPE, { body: 'typed' });
    await mount();

    type('   \n  ');
    expect(drafts.discarded).toEqual([SCOPE]);
    expect(cmp.hasStoredDraft()).toBe(false);
  });

  it('hands the old draft back and pulls the new one when the scope moves on', async () => {
    drafts.seed(SCOPE, { body: 'first topic' });
    drafts.seed(OTHER, { body: 'second topic' });
    await mount();
    expect(cmp.draft()).toBe('first topic');

    fixture.componentRef.setInput('draftScope', OTHER);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(drafts.flushed).toContain(SCOPE);
    expect(cmp.draft()).toBe('second topic');
  });

  it('a send that lands after the reader moved on leaves the next topic\'s draft alone', async () => {
    drafts.seed(SCOPE, { body: 'first topic' });
    drafts.seed(OTHER, { body: 'second topic' });
    await mount();
    let land!: (ok: boolean) => void;
    fixture.componentRef.setInput('onSubmit', () => new Promise<boolean>((r) => (land = r)));
    fixture.detectChanges();
    const sending = cmp.submit();

    fixture.componentRef.setInput('draftScope', OTHER);
    fixture.detectChanges();
    await vi.waitFor(() => expect(cmp.draft()).toBe('second topic'));
    land(true);
    await sending;

    expect(drafts.cleared).toEqual([SCOPE]);
    expect(cmp.draft()).toBe('second topic');
  });

  it('reports the store state in the action row', async () => {
    await mount();
    expect(cmp.draftLabel()).toBeNull();

    drafts.seed(SCOPE, { body: 'x', dirty: true });
    expect(cmp.draftLabel()).toBe('adminFeedback.compose.draftSaving');

    drafts.seed(SCOPE, { body: 'x', dirty: false });
    expect(cmp.draftLabel()).toBe('adminFeedback.compose.draftSaved');

    drafts.seed(SCOPE, { body: 'x', dirty: true, failed: true });
    expect(cmp.draftLabel()).toBe('adminFeedback.compose.draftFailed');
    expect(cmp.draftFailed()).toBe(true);
  });

  it('persists nothing at all without a scope', async () => {
    await mount(null);
    type('ephemeral');

    expect(drafts.staged).toEqual([]);
    expect(cmp.draftLabel()).toBeNull();
    expect(cmp.hasStoredDraft()).toBe(false);
  });
});

/**
 * The character cap (admin feedback 0a0fad31). A topic arrived carrying an
 * unbroken run of ~9.800 characters; nothing on the way in said no. Three
 * guards, because `maxlength` alone is not a cap — it covers typing and
 * pasting, but a DROP walks straight past it, and a draft stored before the cap
 * existed can already be over it.
 */
describe('FeedbackComposerComponent — character limit', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let cmp: FeedbackComposerComponent;

  async function mount(scope: string | null = 'admin:new') {
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: drafts },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('draftScope', scope);
    fixture.componentRef.setInput('placeholder', 'adminFeedback.compose.placeholder');
    fixture.componentRef.setInput('sendLabel', 'adminFeedback.compose.send');
    fixture.componentRef.setInput('onSubmit', () => Promise.resolve(true));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    cmp = fixture.componentInstance;
  }

  const field = (): HTMLTextAreaElement => fixture.nativeElement.querySelector('textarea');

  /** What a drop does: put the text into the element and fire `input`. */
  function drop(value: string): HTMLTextAreaElement {
    const el = field();
    el.value = value;
    el.setSelectionRange(value.length, value.length);
    cmp.onInput({ target: el } as unknown as Event);
    fixture.detectChanges();
    return el;
  }

  beforeEach(() => {
    drafts = new FakeDraftStore();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('tells the browser the cap through maxlength', async () => {
    await mount();
    expect(field().getAttribute('maxlength')).toBe(String(FEEDBACK_MAX_CHARS));
  });

  it('shows the live count on a line of its own UNDER the field', async () => {
    await mount();
    drop('hello');
    const counter: HTMLElement = fixture.nativeElement.querySelector('sc-char-counter');
    expect(counter, 'counter is rendered').not.toBeNull();
    expect(counter.textContent?.trim()).toBe(`5 / ${FEEDBACK_MAX_CHARS}`);
    // Same block as the field, but below it in normal flow (admin feedback
    // d08f1983: "immer sichtbar, aber darunter und nicht abgeschnitten"). It
    // used to be an overlay pinned inside the box - which is exactly what a box
    // that changes height, inside a panel that scrolls, ends up clipping.
    const block = counter.closest('.field');
    expect(block, 'counter lives in the field block').not.toBeNull();
    expect(block!.querySelector('textarea')).toBe(field());
    expect(getComputedStyle(counter).position, 'in flow, not pinned').toBe('static');
  });

  it('renders the count from the very first empty field, not only near the cap', async () => {
    await mount();
    const counter: HTMLElement = fixture.nativeElement.querySelector('sc-char-counter');
    expect(counter.textContent?.trim()).toBe(`0 / ${FEEDBACK_MAX_CHARS}`);
  });

  it('truncates text dropped past the cap — the 9.800-char wall never lands', async () => {
    await mount();
    const el = drop('a'.repeat(9800));

    expect(cmp.draft().length).toBe(FEEDBACK_MAX_CHARS);
    // …and it is gone from the DOM too, not just from the signal.
    expect(el.value.length).toBe(FEEDBACK_MAX_CHARS);
    expect(cmp.overLimit()).toBe(false);
    expect(drafts.staged.at(-1)!.body.length).toBe(FEEDBACK_MAX_CHARS);
  });

  it('leaves anything under the cap exactly as typed', async () => {
    await mount();
    const text = 'a'.repeat(FEEDBACK_MAX_CHARS);
    drop(text);
    expect(cmp.draft()).toBe(text);
    expect(cmp.charCount()).toBe(FEEDBACK_MAX_CHARS);
    expect(cmp.canSend()).toBe(true);
  });

  it('refuses to send a restored draft that is over the cap', async () => {
    // Written before the cap existed: kept, shown, editable — but not sendable.
    drafts.seed('admin:new', { body: 'a'.repeat(FEEDBACK_MAX_CHARS + 1) });
    await mount();

    expect(cmp.draft().length).toBe(FEEDBACK_MAX_CHARS + 1);
    expect(cmp.overLimit()).toBe(true);
    expect(cmp.canSend()).toBe(false);

    // One edit through the field is enough to bring it back under the cap.
    drop(cmp.draft());
    expect(cmp.overLimit()).toBe(false);
    expect(cmp.canSend()).toBe(true);
  });

  it('caps the list-continuation insert as well', async () => {
    await mount();
    const el = drop(`- ${'a'.repeat(FEEDBACK_MAX_CHARS - 2)}`);
    el.setSelectionRange(el.value.length, el.value.length);

    cmp.onKeydown(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, cancelable: true }));
    fixture.detectChanges();

    expect(cmp.draft().length).toBe(FEEDBACK_MAX_CHARS);
    expect(el.value.length).toBe(FEEDBACK_MAX_CHARS);
  });
});

/**
 * Attachments (admin feedback 312a4acc): who may attach what, where the "add"
 * control lives, and what a page capture turns into.
 */
describe('FeedbackComposerComponent — attachments', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let cmp: FeedbackComposerComponent;
  let screenshots: FakeScreenshots;

  class FakeScreenshots {
    readonly busy = signal(false);
    result: File | null = null;
    error: Error | null = null;
    calls = 0;

    async capture(): Promise<File> {
      this.calls++;
      if (this.error) throw this.error;
      return this.result ?? (await imageFile('screenshot.png'));
    }
  }

  /**
   * A real, browser-produced PNG. Deliberately not a hand-typed base64 literal:
   * one of those decodes in an <img> even with a byte out of place and then
   * fails in createImageBitmap, which is what the composer decodes with.
   */
  async function imageFile(name = 'shot.png'): Promise<File> {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 8;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context in this browser');
    ctx.fillStyle = '#3366ff';
    ctx.fillRect(0, 0, 8, 8);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/png');
    });
    return new File([blob], name, { type: 'image/png' });
  }

  function textFile(name = 'crash.log'): File {
    return new File(['boom'], name, { type: 'text/plain' });
  }

  async function mount(allowFiles = false) {
    drafts = new FakeDraftStore();
    screenshots = new FakeScreenshots();
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: drafts },
        { provide: PageScreenshotService, useValue: screenshots },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('draftScope', 'admin:new');
    fixture.componentRef.setInput('allowFiles', allowFiles);
    fixture.componentRef.setInput('onSubmit', () => Promise.resolve(true));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    cmp = fixture.componentInstance;
  }

  /** Feed files in the way the picker does, then wait for the async processing. */
  function pick(...files: File[]): void {
    cmp.onFileInput({ target: { files, value: '' } } as unknown as Event);
  }

  async function until(check: () => boolean, label: string): Promise<void> {
    const started = Date.now();
    while (!check()) {
      if (Date.now() - started > 3000) {
        throw new Error(`timed out waiting for ${label} (error: ${cmp.errorMsg()})`);
      }
      await new Promise((r) => setTimeout(r, 10));
      fixture.detectChanges();
    }
  }

  afterEach(() => TestBed.resetTestingModule());

  it('replaced the mini icon button with a "+" tile inside the attachment row', async () => {
    await mount();
    // The old control is gone for good — this is the whole point of the item.
    expect(fixture.nativeElement.querySelector('button.attach')).toBeNull();
    expect(fixture.nativeElement.querySelector('.att-add')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('.att-capture')).not.toBeNull();
  });

  it('restricts the picker to images unless files are allowed', async () => {
    await mount(false);
    const input = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
    expect(input.getAttribute('accept')).toBe('image/*');

    fixture.componentRef.setInput('allowFiles', true);
    fixture.detectChanges();
    expect(input.getAttribute('accept')).toBeNull();
  });

  // The "what you may attach" hint under the field is gone (feedback d08f1983):
  // the attachment row itself already shows a "+" tile and a capture tile, and
  // pasting is universal. What may be attached is enforced by the picker's
  // `accept` (covered by the test above) and by the refusal message below.

  it('keeps the field free of an explainer line', async () => {
    await mount(false);
    expect(fixture.nativeElement.querySelector('.foot .hint')).toBeNull();
  });

  it('refuses a non-image with a sentence when files are not allowed', async () => {
    await mount(false);
    pick(textFile());
    await until(() => cmp.errorMsg() !== null, 'the refusal');
    expect(cmp.attachments().length).toBe(0);
    expect(cmp.errorMsg()).toBe('adminFeedback.compose.imagesOnly');
  });

  it('keeps taking images from a viewer', async () => {
    await mount(false);
    pick(await imageFile());
    await until(() => cmp.attachments().length === 1, 'the image');
    expect(cmp.errorMsg()).toBeNull();
    expect(cmp.pendingImages()[0].kind).toBe('image');
  });

  it('accepts an arbitrary file on an admin composer and chips it as a file', async () => {
    await mount(true);
    pick(textFile());
    await until(() => cmp.attachments().length === 1, 'the file');
    const att = cmp.attachments()[0];
    expect(att.name).toBe('crash.log');
    expect(att.mime).toBe('text/plain');
    // The bytes ride along untouched — a log must not go through the JPEG
    // re-encoder that images do.
    expect(att.file instanceof File).toBe(true);
    expect(att.dataUrl).toBe('');
    expect(cmp.pendingImages()[0].kind).toBe('file');
  });

  it('refuses a file past the bucket ceiling before it is uploaded', async () => {
    await mount(true);
    const big = new File([new Uint8Array(6 * 1024 * 1024)], 'dump.bin', {
      type: 'application/octet-stream',
    });
    pick(big);
    await until(() => cmp.errorMsg() !== null, 'the size refusal');
    expect(cmp.attachments().length).toBe(0);
  });

  it('turns a page capture into an ordinary image attachment', async () => {
    await mount(false);
    await cmp.captureScreenshot();
    await until(() => cmp.attachments().length === 1, 'the screenshot');

    expect(screenshots.calls).toBe(1);
    const att = cmp.attachments()[0];
    expect(att.name).toBe('screenshot.png');
    // Re-encoded like everything else, so one path handles every image.
    expect(att.dataUrl.startsWith('data:image/jpeg')).toBe(true);
    expect(cmp.pendingImages()[0].kind).toBe('image');
  });

  it('says so when the capture fails instead of attaching nothing silently', async () => {
    await mount(false);
    screenshots.error = new Error('nope');
    await cmp.captureScreenshot();
    expect(cmp.attachments().length).toBe(0);
    expect(cmp.errorMsg()).toBe('adminFeedback.compose.captureError');
  });

  const MARK = { tool: 'pen', color: '#ff00ff', width: 4, points: [{ x: 1, y: 1 }] } as const;

  it('puts the original back, upload included, when its last mark is gone', async () => {
    await mount(false);
    pick(await imageFile());
    await until(() => !!cmp.attachments()[0]?.url, 'the cached upload');
    const before = cmp.attachments()[0];

    cmp.onAnnotated({ index: 0, id: before.id, dataUrl: 'data:image/jpeg;base64,QUJD', marks: [MARK] });
    expect(cmp.pendingImages()[0].original, 'the lightbox still draws on the original').toBe(before.dataUrl);
    expect(cmp.pendingImages()[0].marks).toEqual([MARK]);

    cmp.onAnnotated({ index: 0, id: before.id, dataUrl: null, marks: [] });
    const after = cmp.attachments()[0];
    expect(after.dataUrl).toBe(before.dataUrl);
    expect(after.url).toBe(before.url);
    expect(after.marks).toBeUndefined();
  });

  it('never puts the upload of an older version on a newer one', async () => {
    await mount(false);
    pick(await imageFile());
    await until(() => !!cmp.attachments()[0]?.url, 'the cached upload');
    const drafts = (cmp as unknown as { drafts: { uploadAttachment: (a: { dataUrl: string }) => Promise<string | null> } }).drafts;
    const pending: (() => void)[] = [];
    vi.spyOn(drafts, 'uploadAttachment').mockImplementation(
      (a) => new Promise((resolve) => pending.push(() => resolve(`https://bucket.test/${a.dataUrl.slice(-4)}`))),
    );

    cmp.onAnnotated({ index: 0, dataUrl: 'data:image/jpeg;base64,AAAA', marks: [MARK] });
    cmp.onAnnotated({ index: 0, dataUrl: 'data:image/jpeg;base64,BBBB', marks: [MARK, MARK] });
    pending[0]();
    await new Promise((r) => setTimeout(r));
    expect(cmp.attachments()[0].url, 'the first upload is outdated').toBeUndefined();
    pending[1]();
    await until(() => !!cmp.attachments()[0].url, 'the second upload');
    expect(cmp.attachments()[0].url).toBe('https://bucket.test/BBBB');
  });

  it('replaces the image with its marked-up version and re-uploads it', async () => {
    await mount(false);
    pick(await imageFile());
    await until(() => cmp.attachments().length === 1, 'the image');
    await until(() => !!cmp.attachments()[0].url, 'the cached upload');

    const id = cmp.attachments()[0].id;
    cmp.onAnnotated({ index: 0, dataUrl: 'data:image/jpeg;base64,QUJD', marks: [MARK] });

    const marked = cmp.attachments()[0];
    expect(marked.id, 'same chip, new bytes').toBe(id);
    expect(marked.dataUrl).toBe('data:image/jpeg;base64,QUJD');
    // The cached object described the UNMARKED image, so its URL cannot stand.
    expect(cmp.attachments().length).toBe(1);
    await until(() => !!cmp.attachments()[0].url, 'the re-upload');
  });

  it('ignores an annotation for a chip that is no longer there', async () => {
    await mount(false);
    expect(() => cmp.onAnnotated({ index: 3, dataUrl: 'data:image/jpeg;base64,QUJD', marks: [MARK] })).not.toThrow();
    expect(cmp.attachments().length).toBe(0);
  });

  // Admin feedback #468: after Ctrl+V or a page capture the writer types on, at the end of the text.
  describe('focus after an image arrives (#468)', () => {
    function field(): HTMLTextAreaElement {
      return fixture.nativeElement.querySelector('textarea');
    }

    // Focus needs the box in the live document.
    async function mountAttached(): Promise<void> {
      await mount(false);
      document.body.appendChild(fixture.nativeElement);
    }

    afterEach(() => fixture?.nativeElement.remove());

    async function caretAtEnd(): Promise<void> {
      await until(() => document.activeElement === field(), 'the field focus');
      const ta = field();
      expect(ta.selectionStart).toBe(ta.value.length);
      expect(ta.selectionEnd).toBe(ta.value.length);
    }

    it('focuses the field with the caret at the end after a pasted image', async () => {
      await mountAttached();
      cmp.draft.set('Pins are cut off');
      fixture.detectChanges();
      const ta = field();
      ta.focus();
      ta.setSelectionRange(0, 0);
      const data = new DataTransfer();
      data.items.add(await imageFile('pasted.png'));
      const paste = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
      ta.dispatchEvent(paste);
      expect(paste.defaultPrevented).toBe(true);
      await until(() => cmp.attachments().length === 1, 'the pasted image');
      await caretAtEnd();
      expect(ta.value).toBe('Pins are cut off');
    });

    it('hands focus back to the field, caret at the end, after the page capture', async () => {
      await mountAttached();
      cmp.draft.set('Look here');
      fixture.detectChanges();
      (fixture.nativeElement.querySelector('.att-capture') as HTMLElement).focus();
      await cmp.captureScreenshot();
      await until(() => cmp.attachments().length === 1, 'the screenshot');
      await caretAtEnd();
    });

    it('stays quiet when the box is closed while the page capture is running (#573)', async () => {
      await mountAttached();
      const shot = await imageFile('screenshot.png');
      let deliver!: (file: File) => void;
      vi.spyOn(screenshots, 'capture').mockReturnValue(new Promise<File>((resolve) => (deliver = resolve)));
      const capture = cmp.captureScreenshot();
      fixture.destroy();
      deliver(shot);
      await capture;
      // The image went through, so the focus step was reached; its NG0911 would show as captureError.
      expect(cmp.attachments().length).toBe(1);
      expect(cmp.errorMsg()).toBeNull();
    });
  });
});

/**
 * The box the admin actually writes in (admin feedback d08f1983): "sollte drei
 * zeilen haben und sich einfach vertikal ausbauen mit jeder zeile".
 *
 * Both surfaces - the new-topic box and the compact reply box - start at the
 * same three rows and grow from there; growth is capped so a long message
 * cannot push the send button off a phone screen, and past the cap the box
 * scrolls inside itself instead of clipping the text.
 *
 * The growing is CSS (a hidden replica sizes one grid cell), so these are
 * layout assertions on a really rendered component, not signal assertions.
 */
describe('FeedbackComposerComponent - a field that grows with what is typed', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let cmp: FeedbackComposerComponent;
  let host: HTMLElement;

  async function mount(compact: boolean, width = '420px'): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: new FakeDraftStore() },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('compact', compact);
    fixture.componentRef.setInput('placeholder', 'adminFeedback.compose.placeholder');
    fixture.componentRef.setInput('sendLabel', 'adminFeedback.compose.send');
    fixture.componentRef.setInput('onSubmit', () => Promise.resolve(true));
    // A real column to lay out in - the detached fixture host has no width.
    host = fixture.nativeElement as HTMLElement;
    host.style.width = width;
    document.body.appendChild(host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    cmp = fixture.componentInstance;
  }

  const ta = (): HTMLTextAreaElement => host.querySelector('textarea')!;

  function type(value: string): void {
    const el = ta();
    el.value = value;
    el.setSelectionRange(value.length, value.length);
    cmp.onInput({ target: el } as unknown as Event);
    fixture.detectChanges();
  }

  /** One rendered line of the field, from its own metrics. */
  function lineHeight(): number {
    const cs = getComputedStyle(ta());
    return parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5;
  }

  /** Vertical padding of the field, which is not typing room. */
  function padding(): number {
    const cs = getComputedStyle(ta());
    return parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  }

  afterEach(() => {
    host?.remove();
    TestBed.resetTestingModule();
  });

  for (const compact of [false, true]) {
    const name = compact ? 'the reply box' : 'the new-topic box';

    it('opens ' + name + ' at three rows', async () => {
      await mount(compact);
      const rows = (ta().clientHeight - padding()) / lineHeight();
      expect(rows, name + ': visible rows while empty').toBeGreaterThan(2.6);
      expect(rows, name + ': visible rows while empty').toBeLessThan(3.6);
    });

    it('grows ' + name + ' by a row per added line', async () => {
      await mount(compact);
      const start = ta().clientHeight;
      type('one\ntwo\nthree\nfour');
      const four = ta().clientHeight;
      expect(four, name + ': a fourth line makes it taller').toBeGreaterThan(start);
      expect(four - start, name + ': one line, not a jump').toBeLessThan(lineHeight() * 2);

      type('one\ntwo\nthree\nfour\nfive\nsix');
      expect(ta().clientHeight, name + ': keeps growing').toBeGreaterThan(four);
    });

    it('stops ' + name + ' growing and scrolls instead once it is long', async () => {
      await mount(compact);
      type(Array.from({ length: 80 }, (_, i) => 'line ' + i).join('\n'));
      const el = ta();
      expect(el.clientHeight, name + ': capped').toBeLessThan(500);
      expect(el.scrollHeight, name + ': the text is still all there').toBeGreaterThan(el.clientHeight);
      // Scrollable, not clipped: the caret can always be brought back into view.
      expect(getComputedStyle(el).overflowY).toBe('auto');
    });

    it('keeps the counter visible under ' + name + ' however long the text is', async () => {
      await mount(compact);
      type(Array.from({ length: 80 }, (_, i) => 'line ' + i).join('\n'));
      const counter = host.querySelector('sc-char-counter') as HTMLElement;
      const box = counter.getBoundingClientRect();
      expect(box.height, name + ': counter has a box').toBeGreaterThan(0);
      expect(box.top, name + ': below the field').toBeGreaterThanOrEqual(ta().getBoundingClientRect().bottom - 1);
      // Inside the composer's own frame, so no ancestor overflow can eat it.
      const frame = (host.querySelector('.composer') as HTMLElement).getBoundingClientRect();
      expect(box.bottom, name + ': inside the composer frame').toBeLessThanOrEqual(frame.bottom + 1);
    });

    it('keeps ' + name + ' whole on a 375px phone', async () => {
      // The narrowest viewport the board is used on, minus the panel's own
      // padding: the readout must still be inside the frame on every side,
      // not pushed past the right edge or under the send row.
      await mount(compact, '339px');
      type('a sentence long enough to wrap more than once on a phone screen');
      const counter = host.querySelector('sc-char-counter') as HTMLElement;
      const box = counter.getBoundingClientRect();
      const frame = (host.querySelector('.composer') as HTMLElement).getBoundingClientRect();
      expect(box.width, name + ': counter is rendered').toBeGreaterThan(0);
      expect(box.right, name + ': not past the right edge').toBeLessThanOrEqual(frame.right + 1);
      expect(box.left, name + ': not past the left edge').toBeGreaterThanOrEqual(frame.left - 1);
      const foot = (host.querySelector('.foot') as HTMLElement).getBoundingClientRect();
      expect(box.bottom, name + ': above the send row, not under it').toBeLessThanOrEqual(foot.top + 1);
    });
  }
});

/**
 * THE SEND ROW (admin feedback 187574ed).
 *
 * The box used to spend three bands on everything that is not writing: a draft
 * line ABOVE the field, a band of 72px thumbnails under it, and a row that held
 * nothing but the send button. On the opened topic's sheet that added up to
 * more screen than the thread it belongs to.
 *
 * One row now: chips on the left, the projected topic action and the button on
 * the right — and the draft state one line up, beside the character count
 * (round 2 of the same feedback). The assertions are geometric on purpose —
 * "does not take room above the field" is a measurement, and a stylesheet is
 * the only place it can go wrong.
 */
describe('FeedbackComposerComponent - the send row', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let host: HTMLElement;

  async function mount(inputs: Record<string, unknown> = {}, storedDraft = false): Promise<void> {
    const store = new FakeDraftStore();
    if (storedDraft) store.seed('sheet:t1', { body: 'half a thought' });

    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: store },
      ],
    }).compileComponents();

    // Real sentences for the keys under test — an uninterpolated placeholder is
    // exactly the failure the last case here is looking for.
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      adminFeedback: {
        compose: {
          placeholder: 'What could be better?',
          draftRestored: 'Draft restored',
          sendHint: 'Enter = send · Shift+Enter = new line',
          sendHintCtrl: 'Ctrl/Cmd+Enter = send · Enter = new line',
          sendKey: '⏎',
          sendKeyCtrl: 'Ctrl+⏎',
        },
        thread: { reply: 'Reply', replyPlaceholderNo: 'Reply to #{{no}} - "{{title}}"' },
      },
    });
    translate.use('en');

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('placeholder', 'adminFeedback.compose.placeholder');
    fixture.componentRef.setInput('sendLabel', 'adminFeedback.thread.reply');
    if (storedDraft) fixture.componentRef.setInput('draftScope', 'sheet:t1');
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    host = fixture.nativeElement as HTMLElement;
    host.style.width = '420px';
    document.body.appendChild(host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const q = (sel: string): HTMLElement | null => host.querySelector(sel);
  const box = (sel: string): DOMRect => q(sel)!.getBoundingClientRect();

  afterEach(() => {
    host?.remove();
    TestBed.resetTestingModule();
  });

  it('carries the attachment chips and the send button on ONE line', async () => {
    await mount();
    const row = q('.foot .att-row');
    expect(row, 'the chips live in the send row').not.toBeNull();

    const chips = box('.foot .att-row');
    const send = box('.foot .send');
    // Left of the button, not above it - in both media branches, because the
    // row never turns into a column any more.
    expect(chips.right, 'chips end before the button starts').toBeLessThanOrEqual(send.left + 1);
    expect(Math.abs(chips.top - send.top), 'same line').toBeLessThan(Math.max(chips.height, send.height));
  });

  it('leaves nothing at all above the field - the draft notice included', async () => {
    await mount({}, true);
    const flag = q('.draft-flag');
    expect(flag, 'a restored draft still says so').not.toBeNull();
    // No ✕ any more (admin feedback 187574ed) - emptying the box is the discard.
    expect(q('.draft-clear'), 'no discard control in this panel').toBeNull();

    const field = box('textarea');
    // The notice is BELOW the writing room, on the readout line.
    expect(box('.draft-flag').top, 'draft state sits under the field, not over it').toBeGreaterThanOrEqual(field.bottom - 1);
    expect(q('.draft-flag')!.closest('.meta'), 'on the readout line').not.toBeNull();

    // Nothing between the top of the box and the field but the box's own padding.
    const frame = box('.composer');
    const padTop = parseFloat(getComputedStyle(q('.composer')!).paddingTop);
    expect(field.top - frame.top, 'the field opens the box').toBeLessThanOrEqual(padTop + 2);
  });

  /**
   * Admin feedback 187574ed: "Entwurf gesichert kann gern direkt links neben
   * der zeichenzähleranzeige". Both are quiet readouts about the text above
   * them, so they share one line — and the draft state is the one on the left.
   * The 1280px test window is the desktop side; this row never turns into a
   * column on either side.
   */
  it('puts the draft state directly left of the character counter', async () => {
    await mount({}, true);
    const flag = box('.draft-flag');
    const counter = box('sc-char-counter');

    expect(flag.right, 'left of the count').toBeLessThanOrEqual(counter.left + 1);
    expect(Math.abs(flag.top - counter.top), 'same line').toBeLessThan(Math.max(flag.height, counter.height));
  });

  /**
   * The send button in the opened topic wears the key that triggers it instead
   * of a word (same feedback). A bare glyph with no name would be unreadable to
   * a screen reader, so the word survives as the accessible name.
   */
  it('labels the icon-send button with the sending key and keeps its name', async () => {
    localStorage.setItem('sc.composer.sendOnEnter', '1');
    await mount({ iconSend: true });
    const send = q('.foot .send')!;

    expect(send.textContent?.trim(), 'the key, not the word').toBe('⏎');
    expect(send.getAttribute('aria-label')).toBe('Reply');
    expect(tooltipOf(fixture, send), 'the mapping in words').toContain('Enter');
  });

  it('names Ctrl+Enter on the icon-send button when Enter does not send', async () => {
    localStorage.setItem('sc.composer.sendOnEnter', '0');
    await mount({ iconSend: true });
    expect(q('.foot .send')!.textContent?.trim()).toBe('Ctrl+⏎');
    localStorage.setItem('sc.composer.sendOnEnter', '1');
  });

  it('drops its own frame where the surface around it already draws one', async () => {
    await mount({ frameless: true });
    const cs = getComputedStyle(q('.composer')!);
    expect(cs.borderTopWidth, 'no second border').toBe('0px');
    expect(parseFloat(cs.paddingTop), 'no second padding').toBe(0);
    // The field itself keeps its border - that one says "type here".
    expect(getComputedStyle(q('textarea')!).borderTopWidth).not.toBe('0px');
  });

  it('keeps its frame where it is a surface of its own', async () => {
    await mount();
    expect(parseFloat(getComputedStyle(q('.composer')!).borderTopWidth)).toBeGreaterThan(0);
  });

  it('names the topic a reply will land in', async () => {
    await mount({
      placeholder: 'adminFeedback.thread.replyPlaceholderNo',
      placeholderParams: { no: 211, title: 'the composer is too tall' },
    });
    const ta = q('textarea') as HTMLTextAreaElement;
    // Interpolated, not the raw key and not an unresolved {{no}}.
    expect(ta.placeholder).toContain('211');
    expect(ta.placeholder).toContain('the composer is too tall');
    expect(ta.getAttribute('aria-label')).toBe(ta.placeholder);
  });
});

/**
 * THE "KOMPLEX" OPT-IN (admin feedback 423e5130).
 *
 * "links neben dem senden button eine checkbox für 'complex'" — a marker the
 * admin sets on a NEW topic to say that the routine should work it at a raised
 * reasoning level. Three things are load-bearing and each of them is a way this
 * can silently be wrong: it must be a REAL checkbox (keyboard + screen reader),
 * it must sit LEFT of the send button, and its state must actually reach the
 * payload the parent persists — a checkbox that renders but sends nothing looks
 * perfect in a screenshot.
 */
describe('FeedbackComposerComponent - the complex opt-in', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let host: HTMLElement;
  let sent: ComposerPayload[];

  async function mount(inputs: Record<string, unknown> = {}): Promise<void> {
    sent = [];
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: new FakeDraftStore() },
      ],
    }).compileComponents();

    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      adminFeedback: {
        compose: {
          placeholder: 'What could be better?',
          send: 'Send',
          complex: 'Complex',
          complexHint: 'Bigger than usual - the routine works this topic at a raised reasoning level',
        },
      },
    });
    translate.use('en');

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('placeholder', 'adminFeedback.compose.placeholder');
    fixture.componentRef.setInput('sendLabel', 'adminFeedback.compose.send');
    fixture.componentRef.setInput('onSubmit', (p: ComposerPayload) => {
      sent.push(p);
      return Promise.resolve(true);
    });
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    host = fixture.nativeElement as HTMLElement;
    host.style.width = '560px';
    document.body.appendChild(host);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const q = (sel: string): HTMLElement | null => host.querySelector(sel);
  const cb = (): HTMLInputElement => host.querySelector('.foot .complex input')!;

  function type(value: string): void {
    const el: HTMLTextAreaElement = host.querySelector('textarea')!;
    el.value = value;
    fixture.componentInstance.onInput({ target: el } as unknown as Event);
    fixture.detectChanges();
  }

  afterEach(() => {
    host?.remove();
    TestBed.resetTestingModule();
  });

  it('is absent on a composer that is not a new-topic box', async () => {
    await mount();
    expect(q('.foot .complex'), 'a reply inherits its topic').toBeNull();
  });

  it('is a real checkbox with a name, not a styled div', async () => {
    await mount({ complexToggle: true });
    const input = cb();
    expect(input.type).toBe('checkbox');
    expect(input.checked, 'opt-in, so it starts off').toBe(false);

    // The label wraps the input, which is what makes the words the hit area and
    // gives the control its accessible name without an id/for pair to drift.
    const label = input.closest('label');
    expect(label, 'wrapped in its label').not.toBeNull();
    expect(label!.textContent?.trim()).toBe('Complex');
    expect(tooltipOf(fixture, label!), 'what it means, in words').toContain('reasoning');
  });

  it('sits left of the send button, on the same line', async () => {
    await mount({ complexToggle: true });
    const label = q('.foot .complex')!.getBoundingClientRect();
    const send = q('.foot .send')!.getBoundingClientRect();

    expect(label.width, 'rendered').toBeGreaterThan(0);
    expect(label.right, 'left of the button').toBeLessThanOrEqual(send.left + 1);
    expect(Math.abs(label.top - send.top), 'same line').toBeLessThan(Math.max(label.height, send.height));
  });

  it('sends false while the box is untouched and true once it is ticked', async () => {
    await mount({ complexToggle: true });
    type('an ordinary ask');
    await fixture.componentInstance.submit();
    expect(sent.map((p) => p.complex)).toEqual([false]);

    type('a big one');
    cb().checked = true;
    cb().dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(fixture.componentInstance.complex()).toBe(true);

    await fixture.componentInstance.submit();
    expect(sent.map((p) => p.complex)).toEqual([false, true]);
  });

  it('clears itself after a send - the next topic is ordinary again', async () => {
    await mount({ complexToggle: true });
    type('a big one');
    cb().checked = true;
    cb().dispatchEvent(new Event('change'));
    fixture.detectChanges();

    await fixture.componentInstance.submit();
    fixture.detectChanges();
    expect(fixture.componentInstance.complex()).toBe(false);
    expect(cb().checked, 'and the box shows it').toBe(false);
  });

  it('has no opinion at all where the checkbox is not shown', async () => {
    await mount();
    type('a thread reply');
    await fixture.componentInstance.submit();
    expect(sent[0].complex).toBeUndefined();
  });
});

/**
 * A page hands the box a pre-filled topic (`FeedbackComposerSeedService`):
 * the telemetry page's "report as topic". The seed is a starting point the
 * admin edits and sends — it must land in the box, take the area with it,
 * attach its files through the normal path, and never cost a draft.
 */
describe('FeedbackComposerComponent - seeded from a page', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;
  let cmp: FeedbackComposerComponent;
  let seeds: FeedbackComposerSeedService;

  let areaFake: { current: WritableSignal<string>; options: WritableSignal<readonly string[]>; currentView: WritableSignal<string | null> };
  let submitted: ComposerPayload[];

  async function mount(
    scope: string | null = 'admin:new',
    beforeCreate: (s: FeedbackComposerSeedService) => void = () => {},
  ) {
    drafts = new FakeDraftStore();
    areaFake = { current: signal('admin'), options: signal(FEEDBACK_AREAS), currentView: signal(null) };
    submitted = [];
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        // Drafts carry bucket URLs — never sign against the real Storage API.
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: drafts },
        // The box sits on /admin/telemetry: the router says "admin", the seed
        // says "desktop", and the seed has to win.
        { provide: FeedbackAreaService, useValue: areaFake },
      ],
    }).compileComponents();
    seeds = TestBed.inject(FeedbackComposerSeedService);
    beforeCreate(seeds);

    fixture = TestBed.createComponent(FeedbackComposerComponent);
    fixture.componentRef.setInput('draftScope', scope);
    fixture.componentRef.setInput('allowFiles', true);
    fixture.componentRef.setInput('areaPicker', true);
    fixture.componentRef.setInput('onSubmit', (p: ComposerPayload) => {
      submitted.push(p);
      return Promise.resolve(true);
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    cmp = fixture.componentInstance;
  }

  async function settle(check: () => boolean, label: string): Promise<void> {
    const started = Date.now();
    while (!check()) {
      if (Date.now() - started > 3000) throw new Error(`timed out waiting for ${label}`);
      await new Promise((r) => setTimeout(r, 10));
      fixture.detectChanges();
    }
  }

  afterEach(() => TestBed.resetTestingModule());

  it('sends the Codex view the chip shows (admin feedback #241)', async () => {
    await mount();
    areaFake.current.set('codex');
    areaFake.currentView.set('classic');
    fixture.detectChanges();
    expect(cmp.area()).toBe('codex');
    cmp.draft.set('Die Hardpoint-Liste ist zu eng');
    await cmp.submit();
    expect(submitted.at(-1)?.area).toBe('codex');
    expect(submitted.at(-1)?.view).toBe('classic');
  });

  it('sends no view under another tag or off a ship page', async () => {
    await mount();
    areaFake.current.set('codex');
    fixture.detectChanges();
    cmp.draft.set('Codex-Liste');
    await cmp.submit();
    expect(submitted.at(-1)?.view).toBeNull();

    areaFake.currentView.set('holo');
    fixture.detectChanges();
    // Pinned by hand to another area: the Holotable is not what it is about.
    cmp.area.set('hangar');
    cmp.areaPinned.set(true);
    fixture.detectChanges();
    cmp.draft.set('Hangar-Frage');
    await cmp.submit();
    expect(submitted.at(-1)?.area).toBe('hangar');
    expect(submitted.at(-1)?.view).toBeNull();
  });

  it('takes a seed planted BEFORE it mounted: text, area, file', async () => {
    await mount('admin:new', (s) =>
      s.plant('admin:new', {
        body: 'Uploader logged 2 warnings',
        area: 'desktop',
        files: [new File(['+00:01 [warn] x'], 'run.log', { type: 'text/plain' })],
      }),
    );
    await settle(() => cmp.attachments().length === 1, 'the seeded file');

    expect(cmp.draft()).toBe('Uploader logged 2 warnings');
    expect(cmp.area()).toBe('desktop');
    // Pinned: the picker's route detection (this box sits on /admin/…) must
    // not flip the tag back.
    expect(cmp.areaPinned()).toBe(true);
    expect(cmp.attachments()[0].name).toBe('run.log');
    expect(cmp.attachments()[0].mime).toBe('text/plain');
    // Persisted like anything typed: the file went to the bucket and the
    // draft was staged with it.
    expect(drafts.staged.at(-1)?.body).toBe('Uploader logged 2 warnings');
    expect(drafts.staged.at(-1)?.images.map((i) => i.name)).toEqual(['run.log']);
    // One-shot — nothing left for a second composer with the same scope.
    expect(seeds.pendingScopes().has('admin:new')).toBe(false);
  });

  // #468: the dock's page screenshot arrives as a seed after „Melden“ — the field gets focus back.
  it('focuses the field at the end once a screenshot seed lands while focus is elsewhere', async () => {
    await mount();
    document.body.appendChild(fixture.nativeElement);
    cmp.draft.set('Typed before the shot');
    fixture.detectChanges();
    (document.activeElement as HTMLElement | null)?.blur();
    const shot = new File(['x'], 'shot.log', { type: 'text/plain' });
    seeds.plant('admin:new', { body: '', files: [shot] });
    await settle(() => cmp.attachments().length === 1, 'the seeded shot');
    const ta = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    await settle(() => document.activeElement === ta, 'the field focus');
    expect(ta.value).toBe('Typed before the shot');
    expect(ta.selectionStart).toBe(ta.value.length);
    fixture.nativeElement.remove();
  });

  it('leaves the caret of a writer typing in the field alone when the seed lands', async () => {
    await mount();
    document.body.appendChild(fixture.nativeElement);
    cmp.draft.set('abc def');
    fixture.detectChanges();
    const ta = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    ta.focus();
    ta.setSelectionRange(3, 3);
    seeds.plant('admin:new', { body: '', files: [new File(['x'], 'shot.log', { type: 'text/plain' })] });
    await settle(() => cmp.attachments().length === 1, 'the seeded shot');
    fixture.detectChanges();
    expect(document.activeElement).toBe(ta);
    expect(ta.selectionStart).toBe(3);
    fixture.nativeElement.remove();
  });

  it('takes a seed planted while it is already on screen', async () => {
    await mount();
    seeds.plant('admin:new', { body: 'late seed', area: 'desktop' });
    await settle(() => cmp.draft() === 'late seed', 'the late seed');
    expect(cmp.area()).toBe('desktop');
  });

  it('does not throw when the box is closed while the draft store is loading (#573)', async () => {
    await mount();
    let loaded!: () => void;
    vi.spyOn(drafts, 'ready').mockReturnValue(new Promise<void>((resolve) => (loaded = resolve)));
    seeds.plant('admin:new', { body: 'late seed' });
    const applied = cmp['applySeed']('admin:new');
    fixture.destroy();
    loaded();
    await expect(applied).resolves.toBeUndefined();
    expect(cmp.draft()).toBe('late seed');
  });

  it('keeps what the box already held below the seed', async () => {
    await mount();
    drafts.seed('admin:new', { body: 'half-typed thought' });
    cmp.draft.set('half-typed thought');
    seeds.plant('admin:new', { body: 'Seeded prompt' });
    await settle(() => cmp.draft().startsWith('Seeded prompt'), 'the merge');
    expect(cmp.draft()).toBe('Seeded prompt\n\nhalf-typed thought');
  });

  it('ignores a seed for a different scope', async () => {
    await mount('admin:thread:11111111-1111-4111-8111-111111111111');
    seeds.plant('admin:new', { body: 'not for you' });
    await new Promise((r) => setTimeout(r, 30));
    fixture.detectChanges();
    expect(cmp.draft()).toBe('');
    expect(seeds.pendingScopes().has('admin:new')).toBe(true);
  });
});

describe('FeedbackComposerComponent - focus on open (admin feedback #327)', () => {
  let fixture: ComponentFixture<FeedbackComposerComponent>;

  async function mount(focusOnOpen: boolean, storedBody?: string): Promise<HTMLTextAreaElement> {
    drafts = new FakeDraftStore();
    if (storedBody !== undefined) drafts.seed('user:new', { body: storedBody });
    await TestBed.configureTestingModule({
      imports: [FeedbackComposerComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'en' }),
        provideFakeAttachmentSigner(),
        { provide: FeedbackDraftService, useValue: drafts },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(FeedbackComposerComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.componentRef.setInput('placeholder', 'adminFeedback.compose.placeholder');
    fixture.componentRef.setInput('sendLabel', 'adminFeedback.compose.send');
    if (focusOnOpen) fixture.componentRef.setInput('focusOnOpen', true);
    if (storedBody !== undefined) fixture.componentRef.setInput('draftScope', 'user:new');
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture.nativeElement.querySelector('textarea');
  }

  afterEach(() => {
    fixture?.nativeElement.remove();
    TestBed.resetTestingModule();
  });

  it('puts the caret in the textarea as soon as the new-topic box is on screen', async () => {
    const ta = await mount(true);
    expect(document.activeElement).toBe(ta);
  });

  // #472 / #468: „Melden“ opens the box ready to type on — after what a stored draft already holds.
  it('puts the caret at the END of a restored draft when it opens focused', async () => {
    const ta = await mount(true, 'Half a report');
    const started = Date.now();
    while (ta.value !== 'Half a report' || ta.selectionStart !== ta.value.length) {
      if (Date.now() - started > 3000) break;
      await new Promise((r) => setTimeout(r, 10));
      fixture.detectChanges();
    }
    expect(document.activeElement).toBe(ta);
    expect(ta.value).toBe('Half a report');
    expect(ta.selectionStart).toBe(ta.value.length);
  });

  it('adds a stored draft that arrives after the box opened below the typed text, caret kept', async () => {
    const ta = await mount(true, '');
    ta.value = 'New words';
    ta.dispatchEvent(new Event('input'));
    ta.setSelectionRange(3, 3);
    const stored: DraftEntry = {
      scope: 'user:new', feedbackId: null, body: 'Saved earlier', images: [], updatedAt: '2026-07-29T10:00:00Z', dirty: false, failed: false,
    };
    drafts.late.set(new Map([['user:new', stored]]));
    fixture.detectChanges();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(ta.value).toBe('New words\n\nSaved earlier');
      expect(ta.selectionStart).toBe(3);
    });
    expect(drafts.staged.at(-1)?.body).toBe('New words\n\nSaved earlier');
    expect(drafts.late().size).toBe(0);
  });

  it('leaves focus alone by default (a reply box must not steal it)', async () => {
    const ta = await mount(false);
    expect(document.activeElement).not.toBe(ta);
  });
});
