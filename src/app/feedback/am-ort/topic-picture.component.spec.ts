import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { FeedbackAttachmentSignerService } from '../feedback-attachment-signer.service';
import { TopicPictureComponent } from './topic-picture.component';

function pointer(type: string, clientX: number, button = 0): PointerEvent {
  return new PointerEvent(type, { bubbles: true, cancelable: true, clientX, button, pointerId: 1 });
}

describe('TopicPictureComponent — Vorher / Jetzt comparison', () => {
  let fixture: ComponentFixture<TopicPictureComponent>;
  let host: HTMLElement;
  let grip: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [TopicPictureComponent],
      providers: [
        provideTranslateService({ fallbackLang: 'de' }),
        { provide: FeedbackAttachmentSignerService, useValue: { urlFor: (ref: string) => `data:image/gif;base64,R0lGODlhAQABAAAAACw=#${ref}`, failed: () => false } },
      ],
    });
    fixture = TestBed.createComponent(TopicPictureComponent);
    fixture.componentRef.setInput('image', 'after.png');
    fixture.componentRef.setInput('before', 'before.png');
    host = fixture.nativeElement as HTMLElement;
    host.style.width = '400px';
    host.style.height = '200px';
    document.body.appendChild(host);
    fixture.detectChanges();
    await fixture.whenStable();
    grip = host.querySelector('.grip') as HTMLElement;
  });

  afterEach(() => host.remove());

  const cut = () => fixture.componentInstance.cut();
  const left = () => host.getBoundingClientRect().left;

  it('renders the cut as a slider with its value', () => {
    expect(grip).toBeTruthy();
    expect(grip.getAttribute('role')).toBe('slider');
    expect(grip.getAttribute('aria-valuenow')).toBe(String(cut()));
  });

  it('keeps the cut still while the pointer only hovers', () => {
    const rest = cut();
    for (const x of [10, 120, 200, 260, 390]) grip.dispatchEvent(pointer('pointermove', left() + x));
    grip.dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(cut()).toBe(rest);
  });

  it('follows the pointer only between press and release', () => {
    grip.dispatchEvent(pointer('pointerdown', left() + 100));
    expect(cut()).toBe(25);
    grip.dispatchEvent(pointer('pointermove', left() + 300));
    expect(cut()).toBe(75);
    grip.dispatchEvent(pointer('pointerup', left() + 300));
    grip.dispatchEvent(pointer('pointermove', left() + 40));
    expect(cut()).toBe(75);
  });

  it('ignores a press with another button', () => {
    const rest = cut();
    grip.dispatchEvent(pointer('pointerdown', left() + 100, 2));
    grip.dispatchEvent(pointer('pointermove', left() + 300, 2));
    expect(cut()).toBe(rest);
  });

  it('moves the cut by the arrow keys, Home and End', () => {
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(cut()).toBe(0);
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    expect(cut()).toBe(5);
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    expect(cut()).toBe(0);
    grip.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    expect(cut()).toBe(100);
    fixture.detectChanges();
    expect(grip.getAttribute('aria-valuenow')).toBe('100');
  });
});
