import { holdTextFocus } from './text-focus-hold';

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

  it('brings focus back when the picked link takes it after the Alt+click', async () => {
    stop = holdTextFocus(box, 200);
    link.focus();
    await tick();
    expect(document.activeElement).toBe(field);
  });

  it('gives the caret back to the field when Alt is let go', () => {
    stop = holdTextFocus(box, 200);
    link.focus();
    document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Alt', bubbles: true }));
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

  it('ends on its own after the hold', async () => {
    stop = holdTextFocus(box, 10);
    await new Promise((r) => setTimeout(r, 30));
    link.focus();
    await tick();
    expect(document.activeElement).toBe(link);
  });
});
