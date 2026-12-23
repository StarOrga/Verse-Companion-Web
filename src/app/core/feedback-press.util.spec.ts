import { FEEDBACK_KEY, isFeedbackPress, isFeedbackUi, trackFeedbackKey } from './feedback-press.util';
import { closesBubble } from '../feedback/am-ort/feedback-bubble.component';

describe('feedback presses (#479)', () => {
  const made: Element[] = [];
  let stop: () => void;

  beforeEach(() => {
    stop = trackFeedbackKey();
  });
  afterEach(() => {
    stop();
    for (const el of made.splice(0)) el.remove();
  });

  function mount(html: string): HTMLElement {
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    document.body.appendChild(wrap);
    made.push(wrap);
    return wrap;
  }

  /** A press while F2 is held: the capture gesture. */
  function pointAt(target: Element): PointerEvent {
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: FEEDBACK_KEY, bubbles: true }));
    return pressOn(target);
  }

  function pressOn(target: Element, init: PointerEventInit = {}): PointerEvent {
    const ev = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, ...init });
    let seen: PointerEvent = ev;
    const grab = (e: Event) => (seen = e as PointerEvent);
    document.addEventListener('pointerdown', grab, { once: true });
    target.dispatchEvent(ev);
    return seen;
  }

  it('isFeedbackUi: the dock, the bubble inside it, a FAB and a hidden-from-capture part; not the page', () => {
    const w = mount(
      '<sc-feedback-dock data-sc-capture-hide><div class="bubble"><textarea></textarea></div></sc-feedback-dock>' +
        '<sc-feedback-fab><button></button></sc-feedback-fab><p class="page">x</p>',
    );
    expect(isFeedbackUi(w.querySelector('textarea'))).toBe(true);
    expect(isFeedbackUi(w.querySelector('sc-feedback-fab button'))).toBe(true);
    expect(isFeedbackUi(w.querySelector('.page'))).toBe(false);
    expect(isFeedbackUi(w.querySelector('.page')!.firstChild)).toBe(false);
    expect(isFeedbackUi(null)).toBe(false);
  });

  it('isFeedbackPress: a press in the feedback UI or the capture gesture, never a plain press on the page', () => {
    const w = mount('<sc-feedback-dock data-sc-capture-hide><button class="new"></button></sc-feedback-dock><p class="page">x</p><a class="link" href="/x">l</a>');
    const page = w.querySelector('.page')!;
    expect(isFeedbackPress(pressOn(w.querySelector('.new')!))).toBe(true);
    // Shift+click is the browser's and the page's own again (#540).
    expect(isFeedbackPress(pressOn(page, { shiftKey: true }))).toBe(false);
    // Alt+click is no longer the gesture (#496): on a link it is the browser's download.
    expect(isFeedbackPress(pressOn(page, { altKey: true }))).toBe(false);
    expect(isFeedbackPress(pressOn(page))).toBe(false);
    // Ctrl+click is the browser's (a new tab on a link), never the capture gesture (#482).
    expect(isFeedbackPress(pressOn(page, { ctrlKey: true }))).toBe(false);
    expect(isFeedbackPress(pressOn(w.querySelector('.link')!, { ctrlKey: true }))).toBe(false);
    // Ctrl+Alt is AltGr on a German keyboard.
    expect(isFeedbackPress(pressOn(page, { altKey: true, ctrlKey: true }))).toBe(false);
    expect(isFeedbackPress(pointAt(page))).toBe(true);
    expect(isFeedbackPress(pointAt(w.querySelector('.link')!))).toBe(true);
  });

  it('closesBubble: only a plain left press beside the bubble closes it, so F2+click re-aims it', () => {
    const p = mount('<p>x</p>').querySelector('p')!;
    expect(closesBubble(pressOn(p))).toBe(true);
    expect(closesBubble(pressOn(p, { shiftKey: true }))).toBe(false);
    expect(closesBubble(pressOn(p, { ctrlKey: true }))).toBe(false);
    expect(closesBubble(pressOn(p, { metaKey: true }))).toBe(false);
    expect(closesBubble(pressOn(p, { button: 2 }))).toBe(false);
    expect(closesBubble(pointAt(p))).toBe(false);
  });
});
