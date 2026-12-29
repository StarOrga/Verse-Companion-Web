import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';
import { UndoToastService } from '../../shared/undo-toast/undo-toast.service';
import { AnnotationResult, AttachmentChip, FeedbackAttachmentsComponent } from './feedback-attachments.component';
import type { AnnotationShape } from './image-annotation.util';
import {
  FakeAttachmentSigner,
  provideFakeAttachmentSigner,
} from '../../feedback/testing/fake-attachment-signer';
import de from '../../../../public/i18n/de.json';
import en from '../../../../public/i18n/en.json';
import { fakeSupabase } from '../../testing/fake-supabase';

const IMAGES: AttachmentChip[] = [
  { src: 'https://a.b/one.png', alt: 'first shot' },
  { src: 'https://a.b/two.png', alt: '' },
];

/**
 * Screenshots ride at the end of a message as attachment chips and only get
 * big on demand (feedback a660536a).
 */
describe('FeedbackAttachmentsComponent', () => {
  let fixture: ComponentFixture<FeedbackAttachmentsComponent>;
  let cmp: FeedbackAttachmentsComponent;

  async function setup(
    images: AttachmentChip[] = IMAGES,
    removable = false,
    extra: Record<string, unknown> = {},
    signer: FakeAttachmentSigner = new FakeAttachmentSigner(),
  ) {
    await TestBed.configureTestingModule({
      imports: [FeedbackAttachmentsComponent],
      providers: [fakeSupabase().provider, provideTranslateService({ fallbackLang: 'en' }), provideFakeAttachmentSigner(signer)],
    }).compileComponents();

    // No HTTP loader in the test — mirror the keys the component uses so the
    // labels resolve to real text (and the {{name}} parameter is exercised).
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
      feedbackAttachments: {
        label: 'Attachments',
        image: 'Attachment',
        enlarge: 'Enlarge image',
        enlargeNamed: 'Enlarge image: {{name}}',
        remove: 'Remove image',
        prev: 'Previous image',
        next: 'Next image',
        counter: '{{i}} of {{n}}',
        openFile: 'Open file: {{name}}',
        addImage: 'Attach an image',
        addFile: 'Attach an image or file',
        capture: 'Capture a screenshot of this page',
        annotateTools: 'Annotation tools',
        annotateUnavailable: 'This image cannot be marked up.',
        reset: 'Reset the marks',
        finish: 'Done',
        tool: { pen: 'Pen', rect: 'Rectangle', arrow: 'Arrow', eraser: 'Eraser' },
        color: { magenta: 'Colour magenta', yellow: 'Colour yellow', green: 'Colour green' },
        loading: 'Loading attachment…',
        unavailable: 'Attachment unavailable',
      },
    });
    translate.use('en');

    fixture = TestBed.createComponent(FeedbackAttachmentsComponent);
    fixture.componentRef.setInput('images', images);
    fixture.componentRef.setInput('removable', removable);
    for (const [key, value] of Object.entries(extra)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    cmp = fixture.componentInstance;
    return cmp;
  }

  function thumbs(): HTMLButtonElement[] {
    return Array.from(
      fixture.nativeElement.querySelectorAll('.att-thumb:not(.att-add):not(.att-capture)'),
    );
  }

  function lightbox(): HTMLElement | null {
    return document.querySelector('.lb-backdrop');
  }

  afterEach(() => {
    cmp?.close();
    TestBed.resetTestingModule();
  });

  it('renders one focusable, labelled thumbnail per image', async () => {
    await setup();
    const row = thumbs();
    expect(row.length).toBe(2);
    expect(row.every((b) => b.type === 'button')).toBe(true);
    expect(row[0].getAttribute('aria-label')).toBe('Enlarge image: first shot');
    // A nameless image still gets a label instead of an empty button.
    expect(row[1].getAttribute('aria-label')).toBe('Enlarge image');
    expect(row[1].querySelector('img')?.getAttribute('alt')).toBe('Attachment');
    expect(row[0].querySelector('img')?.getAttribute('src')).toBe('https://a.b/one.png');
  });

  it('renders nothing when the message has no images', async () => {
    await setup([]);
    expect(thumbs().length).toBe(0);
    expect(fixture.nativeElement.querySelector('.att-row')).toBeNull();
  });

  it('opens the clicked image large, and closes again', async () => {
    await setup();
    expect(lightbox()).toBeNull();

    thumbs()[1].click();
    fixture.detectChanges();
    expect(cmp.current()?.src).toBe('https://a.b/two.png');
    expect(lightbox()).not.toBeNull();
    expect(lightbox()?.querySelector('.lb-img')?.getAttribute('src')).toBe('https://a.b/two.png');

    cmp.close();
    fixture.detectChanges();
    expect(cmp.current()).toBeNull();
    expect(lightbox()).toBeNull();
  });

  it('has no close button; a click outside the picture closes, a click inside does not', async () => {
    await setup();
    thumbs()[0].click();
    fixture.detectChanges();
    expect(lightbox()?.querySelector('.lb-close')).toBeNull();

    lightbox()?.querySelector<HTMLElement>('.lb-frame')?.click();
    fixture.detectChanges();
    expect(lightbox()).not.toBeNull();

    lightbox()?.click();
    fixture.detectChanges();
    expect(lightbox()).toBeNull();
  });

  it('closes on ESC', async () => {
    await setup();
    thumbs()[0].click();
    fixture.detectChanges();
    expect(lightbox()).not.toBeNull();

    // The CDK keyboard dispatcher listens on <body>, which is where a real
    // keypress inside the overlay bubbles to.
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(lightbox()).toBeNull();
  });

  /** Several screenshots on one message read as one gallery (feedback 99723afc). */
  describe('paging a multi-image message', () => {
    function press(key: string) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    }

    it('steps to the next/previous image and wraps at both ends', async () => {
      await setup();
      thumbs()[0].click();
      fixture.detectChanges();
      expect(lightbox()?.querySelector('.lb-count')?.textContent?.trim()).toBe('1 of 2');

      press('ArrowRight');
      expect(cmp.current()?.src).toBe('https://a.b/two.png');
      expect(lightbox()?.querySelector('.lb-img')?.getAttribute('src')).toBe('https://a.b/two.png');

      // Wraps rather than dead-ending on the last image.
      press('ArrowRight');
      expect(cmp.current()?.src).toBe('https://a.b/one.png');
      press('ArrowLeft');
      expect(cmp.current()?.src).toBe('https://a.b/two.png');
    });

    it('hides the paging controls for a single image', async () => {
      await setup([IMAGES[0]]);
      thumbs()[0].click();
      fixture.detectChanges();
      expect(lightbox()?.querySelector('.lb-nav')).toBeNull();
    });
  });

  /**
   * The composer renders its pending images through the same row, so an image
   * is one 72px chip from paste to re-read (feedback 99723afc).
   */
  describe('removable (composer strip)', () => {
    it('carries no remove badge by default', async () => {
      await setup();
      expect(fixture.nativeElement.querySelectorAll('.att-remove').length).toBe(0);
    });

    it('reports the position of the chip whose badge was pressed', async () => {
      await setup(IMAGES, true);
      const removed: number[] = [];
      cmp.remove.subscribe((i: number) => removed.push(i));

      const badges: HTMLButtonElement[] = Array.from(
        fixture.nativeElement.querySelectorAll('.att-remove'),
      );
      expect(badges.length).toBe(2);
      expect(badges[1].getAttribute('aria-label')).toBe('Remove image');

      badges[1].click();
      expect(removed).toEqual([1]);
      // Removing must not enlarge the image it sits on.
      expect(lightbox()).toBeNull();
    });
  });
  /**
   * The row is also where you ADD something (admin feedback 312a4acc): the mini
   * image icon button above the field is gone, replaced by a pseudo-thumbnail
   * with a "+" in it — same box, same size, same line as an attachment that is
   * already there.
   */
  describe('add tiles', () => {
    it('shows no tiles on a read-only thread row', async () => {
      await setup();
      expect(fixture.nativeElement.querySelector('.att-add')).toBeNull();
      expect(fixture.nativeElement.querySelector('.att-capture')).toBeNull();
    });

    it('renders the "+" tile in the same row as the thumbnails', async () => {
      await setup(IMAGES, true, { addTile: true });
      const row = fixture.nativeElement.querySelector('.att-row') as HTMLElement;
      const children = Array.from(row.children) as HTMLElement[];
      // Two chips, then the tile — one line, one control.
      expect(children.length).toBe(3);
      expect(children[2].classList.contains('att-add')).toBe(true);
      expect(children[2].classList.contains('att-thumb'), 'the tile is the same box as a thumbnail').toBe(true);
    });

    /**
     * Half size for the composer's send row (admin feedback 187574ed: "die
     * attachments 50% kleiner"), full size everywhere the image IS the content.
     * Measured, not read off the declaration: the size is a custom property and
     * the tiles have to come down with the thumbnails, or "attach" and
     * "attached" stop being one control.
     */
    /** The size everywhere the image IS the content — thread, channel, workflow. */
    const FULL = 72;

    it('renders a chip at the one thread size by default', async () => {
      await setup(IMAGES, true, { addTile: true, captureTile: true });
      expect(thumbs()[0].getBoundingClientRect().width).toBe(FULL);
      expect((fixture.nativeElement.querySelector('.att-add') as HTMLElement).getBoundingClientRect().width).toBe(FULL);
    });

    it('halves every chip in the row when it is dense — thumbnails and tiles alike', async () => {
      await setup(IMAGES, true, { addTile: true, captureTile: true, dense: true });
      const half = thumbs()[0].getBoundingClientRect().width;
      expect(half, 'half of the thread size').toBe(FULL / 2);
      for (const tile of ['.att-add', '.att-capture']) {
        const box = (fixture.nativeElement.querySelector(tile) as HTMLElement).getBoundingClientRect();
        expect(box.width, tile + ' comes down with them').toBe(half);
        expect(box.height, tile + ' stays square').toBe(half);
      }
    });

    it('opens the row even when nothing is attached yet', async () => {
      await setup([], true, { addTile: true, captureTile: true });
      expect(fixture.nativeElement.querySelector('.att-row')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('.att-add')).not.toBeNull();
    });

    it('names what may be attached, per role', async () => {
      await setup([], false, { addTile: true });
      expect(fixture.nativeElement.querySelector('.att-add')?.getAttribute('aria-label')).toBe(
        'Attach an image',
      );

      fixture.componentRef.setInput('addLabelKey', 'feedbackAttachments.addFile');
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.att-add')?.getAttribute('aria-label')).toBe(
        'Attach an image or file',
      );
    });

    it('emits add and capture instead of doing the work itself', async () => {
      await setup([], false, { addTile: true, captureTile: true });
      let added = 0;
      let captured = 0;
      cmp.add.subscribe(() => added++);
      cmp.capture.subscribe(() => captured++);

      (fixture.nativeElement.querySelector('.att-add') as HTMLButtonElement).click();
      (fixture.nativeElement.querySelector('.att-capture') as HTMLButtonElement).click();
      expect(added).toBe(1);
      expect(captured).toBe(1);
    });

    it('refuses a second capture while one is still running', async () => {
      await setup([], false, { captureTile: true, capturing: true });
      const tile = fixture.nativeElement.querySelector('.att-capture') as HTMLButtonElement;
      expect(tile.disabled).toBe(true);
      expect(tile.querySelector('.spin')).not.toBeNull();
    });
  });

  /**
   * Admins may attach any file (admin feedback 312a4acc). A file has no
   * thumbnail to show, so its chip says what it is — and because opening it is
   * a navigation, it is a real anchor, not a button with a click handler.
   */
  describe('file chips', () => {
    const FILE: AttachmentChip = { src: 'https://a.b/crash.log', alt: 'crash.log', kind: 'file' };

    it('renders an uploaded file as an anchor that opens in a new tab', async () => {
      await setup([FILE]);
      const link = fixture.nativeElement.querySelector('a.att-file') as HTMLAnchorElement;
      expect(link).not.toBeNull();
      expect(link.getAttribute('href')).toBe('https://a.b/crash.log');
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      expect(link.getAttribute('aria-label')).toBe('Open file: crash.log');
      expect(link.querySelector('.af-ext')?.textContent?.trim()).toBe('log');
    });

    it('renders an inert box while the upload is still in flight', async () => {
      await setup([{ src: '', alt: 'crash.log', kind: 'file' }]);
      expect(fixture.nativeElement.querySelector('a.att-file')).toBeNull();
      expect(fixture.nativeElement.querySelector('span.att-file')).not.toBeNull();
    });

    it('falls back to a generic label for a name without an extension', async () => {
      await setup([{ src: 'https://a.b/dump', alt: 'dump', kind: 'file' }]);
      expect(fixture.nativeElement.querySelector('.af-ext')?.textContent?.trim()).toBe('file');
    });

    it('never opens the image lightbox for a file', async () => {
      await setup([FILE]);
      expect(fixture.nativeElement.querySelectorAll('.att-thumb button').length).toBe(0);
      expect(lightbox()).toBeNull();
    });
  });

  /**
   * Mark-up (admin feedback 312a4acc, 83b304f8): an enlarged composer image is a
   * drawing surface, pen in hand. Only where the image is still editable — a
   * thread message is a record, not a canvas.
   */
  describe('annotation', () => {
    /** Produced by the browser, not typed out: a hand-written base64 PNG can fail to decode. */
    function png(size: number): string {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      return canvas.toDataURL('image/png');
    }
    const SHOT = png(200);
    const OTHER = png(120);
    const BOX: AnnotationShape = {
      tool: 'rect', color: '#ff00ff', width: 3, points: [{ x: 0, y: 0 }, { x: 90, y: 90 }],
    };

    let results: AnnotationResult[];
    let toast: UndoToastService;

    async function until(check: () => boolean, what: string): Promise<void> {
      for (let i = 0; i < 200; i++) {
        fixture.detectChanges();
        if (check()) return;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`timed out waiting for ${what}`);
    }

    function canvas(): HTMLCanvasElement {
      return lightbox()!.querySelector('canvas.lb-draw') as HTMLCanvasElement;
    }

    async function openEditable(images: AttachmentChip[] = [{ src: SHOT, alt: 'shot', id: 'a' }]): Promise<void> {
      await setup(images, true, { editable: true });
      toast = TestBed.inject(UndoToastService);
      results = [];
      cmp.annotate.subscribe((r) => results.push(r));
      thumbs()[0].click();
      await until(() => cmp.ready() && !!canvas() && canvas().getBoundingClientRect().width > 20, 'the drawing surface');
    }

    function pointer(type: string, x: number, y: number, pointerId = 1): void {
      const r = canvas().getBoundingClientRect();
      canvas().dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, button: type === 'pointermove' ? -1 : 0, clientX: r.left + x * r.width, clientY: r.top + y * r.height }),
      );
    }

    /** Drag from one corner to the other, in fractions of the picture. */
    function drag(from = 0.2, to = 0.8): void {
      pointer('pointerdown', from, from);
      pointer('pointermove', (from + to) / 2, to);
      pointer('pointermove', to, to);
      pointer('pointerup', to, to);
      fixture.detectChanges();
    }

    function button(label: string): HTMLButtonElement {
      return lightbox()!.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement;
    }

    function press(key: string, init: KeyboardEventInit = {}): void {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
      fixture.detectChanges();
    }

    it('offers no mark-up on a read-only message', async () => {
      await setup();
      thumbs()[0].click();
      fixture.detectChanges();
      expect(cmp.canEdit()).toBe(false);
      expect(lightbox()?.querySelector('.lb-tools')).toBeNull();
      expect(lightbox()?.querySelector('canvas')).toBeNull();
    });

    it('opens ready to draw: tools there, pen in hand, magenta', async () => {
      await openEditable();
      expect(lightbox()?.querySelector('.lb-tools')).not.toBeNull();
      expect(button('Pen').getAttribute('aria-pressed')).toBe('true');
      expect(button('Colour magenta').getAttribute('aria-pressed')).toBe('true');

      drag();
      expect(cmp.shapes().length).toBe(1);
      expect(cmp.shapes()[0].tool).toBe('pen');
      expect(cmp.shapes()[0].color).toBe('#ff00ff');
      expect(cmp.shapes()[0].points.length).toBeGreaterThan(2);
    });

    it('does not encode per stroke, and hands the marks over when the view closes', async () => {
      await openEditable();
      drag();
      drag(0.1, 0.5);
      expect(results.length, 'nothing yet').toBe(0);

      cmp.close();
      expect(results.length).toBe(1);
      expect(results[0].index).toBe(0);
      expect(results[0].id).toBe('a');
      expect(results[0].dataUrl?.startsWith('data:image/jpeg')).toBe(true);
      expect(results[0].marks.length).toBe(2);
      expect(toast.current(), 'the toast goes with the view').toBeNull();
    });

    it('hands the marks over when the undo window closes, and not again on close', async () => {
      await openEditable();
      drag();
      toast.flush();
      expect(results.length).toBe(1);
      cmp.close();
      expect(results.length).toBe(1);
    });

    it('keeps a stroke that is still being drawn when the view closes', async () => {
      await openEditable();
      pointer('pointerdown', 0.2, 0.2);
      pointer('pointermove', 0.6, 0.6);
      cmp.close();
      expect(results[0].marks.length).toBe(1);
    });

    it('hands the marks over when the strip is destroyed with the view open', async () => {
      await openEditable();
      drag();
      fixture.destroy();
      expect(results.length).toBe(1);
    });

    it('hands the marks over before paging to the next image', async () => {
      await openEditable([{ src: SHOT, alt: 'one', id: 'a' }, { src: OTHER, alt: 'two', id: 'b' }]);
      drag();
      press('ArrowRight');
      expect(results.map((r) => r.id)).toEqual(['a']);
      expect(cmp.shapes().length, 'the next image starts clean').toBe(0);
      await until(() => cmp.ready(), 'the next image');
    });

    it('offers undo in a toast inside the view after every action', async () => {
      await openEditable();
      drag();
      expect(toast.current()?.messageKey).toBe('feedbackAttachments.marked.pen');
      const undo = lightbox()!.querySelector('sc-undo-toast button.undo') as HTMLButtonElement;
      expect(undo, 'in the lightbox, which covers the shell').not.toBeNull();
      undo.click();
      fixture.detectChanges();
      expect(cmp.shapes().length).toBe(0);
      expect(toast.current()).toBeNull();
      cmp.close();
      expect(results.length, 'back where it started: nothing to hand over').toBe(0);
    });

    it('resets to the unmarked picture, and the reset can be undone', async () => {
      await openEditable();
      expect(button('Reset the marks').disabled).toBe(true);
      drag();
      drag(0.1, 0.5);
      button('Reset the marks').click();
      fixture.detectChanges();
      expect(cmp.shapes().length).toBe(0);
      expect(toast.current()?.messageKey).toBe('feedbackAttachments.marked.reset');
      toast.undo();
      expect(cmp.shapes().length).toBe(2);
    });

    it('walks back through the actions on Ctrl+Z', async () => {
      await openEditable();
      drag();
      drag(0.1, 0.5);
      press('z', { ctrlKey: true });
      expect(cmp.shapes().length).toBe(1);
      expect(toast.current(), 'its toast is spent').toBeNull();
      expect(results.length, 'and nothing is encoded for it').toBe(0);
      press('z', { ctrlKey: true });
      expect(cmp.shapes().length).toBe(0);
      press('z', { ctrlKey: true });
      expect(cmp.shapes().length).toBe(0);
    });

    it('has an eraser once there is something to erase', async () => {
      await openEditable();
      expect(button('Eraser').disabled).toBe(true);
      drag();
      expect(button('Eraser').disabled).toBe(false);
      button('Eraser').click();
      drag();
      const ctx = canvas().getContext('2d')!;
      const paint = ctx.getImageData(0, 0, canvas().width, canvas().height).data.filter((v, i) => i % 4 === 3 && v > 200);
      expect(paint.length, 'the whole stroke was rubbed out').toBe(0);
      expect(toast.current()?.messageKey).toBe('feedbackAttachments.marked.eraser');
    });

    it('reopens a marked image with its marks on the original, ready to reset', async () => {
      await openEditable([{ src: OTHER, original: SHOT, marks: [BOX], alt: 'shot', id: 'a' }]);
      expect(lightbox()?.querySelector('.lb-img')?.getAttribute('src')).toBe(SHOT);
      expect(cmp.shapes()).toEqual([BOX]);
      cmp.reset();
      cmp.close();
      expect(results).toEqual([{ index: 0, id: 'a', dataUrl: null, marks: [] }]);
    });

    it('ignores a second finger and a stray tap with the box tool', async () => {
      await openEditable();
      cmp.tool.set('rect');
      pointer('pointerdown', 0.5, 0.5);
      pointer('pointerdown', 0.9, 0.9, 2);
      pointer('pointermove', 0.9, 0.1, 2);
      pointer('pointerup', 0.9, 0.1, 2);
      pointer('pointerup', 0.5, 0.5);
      expect(cmp.shapes().length).toBe(0);
    });

    it('takes back the running stroke on ESC, then closes on the next', async () => {
      await openEditable();
      pointer('pointerdown', 0.2, 0.2);
      pointer('pointermove', 0.6, 0.6);
      press('Escape');
      expect(lightbox()).not.toBeNull();
      expect(cmp.shapes().length).toBe(0);
      press('Escape');
      expect(lightbox()).toBeNull();
    });

    it('stays open on a near miss beside the picture and closes further out', async () => {
      await openEditable();
      const r = lightbox()!.querySelector('.lb-frame')!.getBoundingClientRect();
      const click = (x: number) => {
        lightbox()!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: r.top + 5 }));
        fixture.detectChanges();
      };
      click(r.left - 8);
      expect(lightbox()).not.toBeNull();
      click(r.left - 60);
      expect(lightbox()).toBeNull();
    });

    it('says so instead of taking marks it could not keep', async () => {
      await setup([{ src: 'data:image/png;base64,not-an-image', alt: 'x' }], true, { editable: true });
      thumbs()[0].click();
      await until(() => cmp.loadFailed(), 'the failed load');
      expect(cmp.ready()).toBe(false);
      expect(lightbox()?.querySelector('canvas')).toBeNull();
      expect(lightbox()?.querySelector('[role="alert"]')?.textContent).toContain('cannot be marked up');
    });
  });
  /**
   * The bucket is private (AUD-115/AUD-351): a bucket URL in a body is only an
   * identifier, and everything that loads it goes through the signer.
   */
  describe('signed URLs', () => {
    const BUCKET = 'https://db.test/storage/v1/object/public/feedback-images';
    const SHOT = `${BUCKET}/u1/shot.jpg`;
    const LOG = `${BUCKET}/u1/crash.log`;
    const SIGNED = new Map([
      ['u1/shot.jpg', 'https://db.test/storage/v1/object/sign/feedback-images/u1/shot.jpg?token=t1'],
      ['u1/crash.log', 'https://db.test/storage/v1/object/sign/feedback-images/u1/crash.log?token=t2'],
    ]);

    it('renders the signed URL in the thumbnail, the lightbox and the file chip', async () => {
      await setup(
        [{ src: SHOT, alt: 'shot' }, { src: LOG, alt: 'crash.log', kind: 'file' }],
        false,
        {},
        new FakeAttachmentSigner(SIGNED),
      );
      const img = fixture.nativeElement.querySelector('.att-thumb img') as HTMLImageElement;
      expect(img.getAttribute('src')).toBe(SIGNED.get('u1/shot.jpg')!);
      const chip = fixture.nativeElement.querySelector('a.att-file') as HTMLAnchorElement;
      expect(chip.getAttribute('href')).toBe(SIGNED.get('u1/crash.log')!);

      thumbs()[0].click();
      fixture.detectChanges();
      const big = document.querySelector('.lb-img') as HTMLImageElement;
      expect(big.getAttribute('src')).toBe(SIGNED.get('u1/shot.jpg')!);
    });

    it('shows a loading placeholder instead of an image while the URL is missing', async () => {
      await setup(
        [{ src: SHOT, alt: 'shot' }, { src: LOG, alt: 'crash.log', kind: 'file' }],
        false,
        {},
        new FakeAttachmentSigner(new Map()),
      );
      expect(fixture.nativeElement.querySelector('.att-thumb img')).toBeNull();
      const box = fixture.nativeElement.querySelector('.att-pending') as HTMLElement;
      expect(box.getAttribute('aria-busy')).toBe('true');
      expect(box.getAttribute('aria-label')).toBe('Loading attachment…');
      // No target yet → the inert chip, not an anchor.
      expect(fixture.nativeElement.querySelector('a.att-file')).toBeNull();
      expect(fixture.nativeElement.querySelector('span.att-file')).not.toBeNull();

      thumbs()[0].click();
      fixture.detectChanges();
      expect(document.querySelector('.lb-img')).toBeNull();
      expect(document.querySelector('.lb-pending')?.textContent?.trim()).toBe('Loading attachment…');
    });

    it('says "unavailable" when signing failed', async () => {
      await setup([{ src: SHOT, alt: 'shot' }], false, {}, new FakeAttachmentSigner(new Map(), new Set(['u1/shot.jpg'])));
      const box = fixture.nativeElement.querySelector('.att-pending') as HTMLElement;
      expect(box.getAttribute('aria-busy')).toBeNull();
      expect(box.getAttribute('aria-label')).toBe('Attachment unavailable');
    });

    it('leaves data URIs and foreign URLs untouched', async () => {
      const data = 'data:image/png;base64,AAAA';
      await setup([{ src: data, alt: '' }, IMAGES[0]], false, {}, new FakeAttachmentSigner(SIGNED));
      const imgs = Array.from(fixture.nativeElement.querySelectorAll('.att-thumb img')) as HTMLImageElement[];
      expect(imgs.map((i) => i.getAttribute('src'))).toEqual([data, IMAGES[0].src]);
    });

    it('offers no drawing surface for a bucket image that is not signed yet', async () => {
      await setup([{ src: SHOT, alt: 'shot' }], true, { editable: true }, new FakeAttachmentSigner(new Map()));
      thumbs()[0].click();
      fixture.detectChanges();
      expect(cmp.ready()).toBe(false);
      expect(document.querySelector('canvas.lb-draw')).toBeNull();
    });
  });

  describe('i18n keys', () => {
    for (const [lang, cat] of [['de', de], ['en', en]] as const) {
      for (const key of ['loading', 'unavailable']) {
        it(`${lang}: feedbackAttachments.${key} is a non-empty string`, () => {
          const value = (cat as { feedbackAttachments: Record<string, unknown> }).feedbackAttachments[key];
          expect(typeof value).toBe('string');
          expect((value as string).length).toBeGreaterThan(0);
        });
      }
    }
  });
});
