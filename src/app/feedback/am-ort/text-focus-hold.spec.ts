import { holdTextFocus, isTypingKey } from './text-focus-hold';

describe('holdTextFocus (#487)', () => {
  let box: HTMLElement;
  let link: HTMLAnchorElement;
  let field: HTMLTextAreaElement;
  let stop: (() => void) | null = null;

  beforeEach(() => {
    link = document.createElement('a');
    link.href = '/somewhere';
    link.textContent = 'a link';
    box = document.createElement('section');
    const close = document.createElement('button');
    close.textContent = 'x';
    field = document.createElement('textarea');
    field.value = 'typed';
    box.append(close, field);
    document.body.append(link, box);
  });

  afterEach(() => {
    stop?.();
    stop = null;
    link.remove();
    box.remove();
  });

  const tick = () => new Promise((r) => setTimeout(r, 0));

  it('puts the caret at the end of the text box', () => {
    link.focus();
    stop = holdTextFocus(box, 200);
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(field.value.length);
  });

  it('brings focus back when the picked link takes it after the Ctrl+Alt+click', async () => {
    stop = holdTextFocus(box, 200);
    link.focus();
    await tick();
    expect(document.activeElement).toBe(field);
  });

  it('gives the caret back to the field when Ctrl+Alt is let go', () => {
    stop = holdTextFocus(box, 200);
    link.focus();
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', ctrlKey: true, bubbles: true }));
    expect(document.activeElement).toBe(field);
  });

  it('the held Ctrl+Alt repeating, a bare Shift and AltGr do not end the hold (#540)', async () => {
    stop = holdTextFocus(box, 200);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Alt', ctrlKey: true, altKey: true, repeat: true, bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', ctrlKey: true, bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'AltGraph', bubbles: true }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', shiftKey: true, bubbles: true }));
    link.focus();
    await tick();
    expect(document.activeElement).toBe(field);
  });

  it('never undoes a deliberate move: a key or press of the person ends the hold', async () => {
    stop = holdTextFocus(box, 200);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    link.focus();
    await tick();
    expect(document.activeElement).toBe(link);
  });

  it('lets focus move inside the bubble', async () => {
    stop = holdTextFocus(box, 200);
    const close = box.querySelector('button')!;
    close.focus();
    await tick();
    expect(document.activeElement).toBe(close);
  });

  it('focuses the field once the unplaced first frame becomes visible, without waiting for the screenshot (#490)', async () => {
    // The bubble's first frame used to be visibility:hidden: focus() there does nothing.
    // The hold is long and the wait counts frames, not time: a slow (loaded) browser delays
    // frames past a short hold timer, which made this test flaky in CI.
    box.style.visibility = 'hidden';
    stop = holdTextFocus(box, 10_000);
    expect(document.activeElement).not.toBe(field);
    await new Promise((r) => requestAnimationFrame(r));
    box.style.visibility = '';
    for (let i = 0; i < 10 && document.activeElement !== field; i++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(field.value.length);
  });

  it('a typed character before the caret arrived pulls it into the field (#490)', () => {
    stop = holdTextFocus(box, 200);
    link.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    expect(document.activeElement).toBe(field);
  });

  it('tells typing keys from chords and navigation keys', () => {
    expect(isTypingKey(new KeyboardEvent('keydown', { key: 'a' }))).toBe(true);
    expect(isTypingKey(new KeyboardEvent('keydown', { key: ' ' }))).toBe(true);
    expect(isTypingKey(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true }))).toBe(false);
    expect(isTypingKey(new KeyboardEvent('keydown', { key: 'Tab' }))).toBe(false);
    expect(isTypingKey(new KeyboardEvent('keydown', { key: 'Escape' }))).toBe(false);
  });

  it('ends on its own after the hold', async () => {
    stop = holdTextFocus(box, 10);
    await new Promise((r) => setTimeout(r, 30));
    link.focus();
    await tick();
    expect(document.activeElement).toBe(link);
  });
});
