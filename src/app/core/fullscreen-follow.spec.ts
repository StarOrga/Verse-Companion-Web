import { followFullscreen } from './fullscreen-follow';

/**
 * Admin feedback #496: the feedback dock follows an element into full screen (the gallery
 * lightbox) and comes back to its place when full screen ends. A spec cannot enter real full
 * screen (it needs a user gesture), so `document.fullscreenElement` is stubbed and the
 * `fullscreenchange` event dispatched by hand.
 */
describe('followFullscreen (#496)', () => {
  let wrap: HTMLElement;
  let shell: HTMLElement;
  let guest: HTMLElement;
  let stage: HTMLElement;
  let current: Element | null = null;
  let stop: (() => void) | null = null;

  const goFullscreen = (el: Element | null) => {
    current = el;
    document.dispatchEvent(new Event('fullscreenchange'));
  };

  beforeEach(() => {
    current = null;
    vi.spyOn(document, 'fullscreenElement', 'get').mockImplementation(() => current);
    wrap = document.createElement('div');
    wrap.innerHTML = '<div class="shell"><i class="before"></i><sc-feedback-dock></sc-feedback-dock><i class="after"></i></div><div class="stage"></div>';
    document.body.appendChild(wrap);
    shell = wrap.querySelector('.shell')!;
    guest = wrap.querySelector('sc-feedback-dock')!;
    stage = wrap.querySelector('.stage')!;
  });

  afterEach(() => {
    stop?.();
    stop = null;
    vi.restoreAllMocks();
    wrap.remove();
  });

  it('moves into the fullscreen element, out of the flow, and back to the same spot', () => {
    stop = followFullscreen(guest);
    expect(guest.parentElement).toBe(shell);

    goFullscreen(stage);
    expect(guest.parentElement).toBe(stage);
    expect(guest.style.position).toBe('fixed');
    expect(guest.style.width).toBe('0px');

    goFullscreen(null);
    expect(guest.parentElement).toBe(shell);
    expect(guest.previousElementSibling?.className).toBe('before');
    expect(guest.nextElementSibling?.className).toBe('after');
    expect(guest.getAttribute('style') ?? '').toBe('');
    // The marker comment is gone again.
    expect(Array.from(shell.childNodes).some((n) => n.nodeType === Node.COMMENT_NODE)).toBe(false);
  });

  it('stays where it is when the fullscreen element already holds it, or cannot hold children', () => {
    stop = followFullscreen(guest);
    goFullscreen(shell);
    expect(guest.parentElement).toBe(shell);
    expect(guest.style.position).toBe('');

    const video = document.createElement('video');
    wrap.appendChild(video);
    goFullscreen(video);
    expect(guest.parentElement).toBe(shell);
  });

  it('follows an element that is already in full screen when it starts, and goes home on stop', () => {
    current = stage;
    stop = followFullscreen(guest);
    expect(guest.parentElement).toBe(stage);
    stop();
    stop = null;
    expect(guest.parentElement).toBe(shell);
  });

  it('comes home when the fullscreen element is torn down while it holds the guest', () => {
    stop = followFullscreen(guest);
    goFullscreen(stage);
    stage.remove();
    goFullscreen(null);
    expect(guest.parentElement).toBe(shell);
  });
});
