import { findFragmentTarget, fragmentDrift, scrollToFragmentWhenReady } from './fragment-scroll';

describe('fragment scroll', () => {
  let host: HTMLElement;
  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });
  afterEach(() => host.remove());

  it('finds an id, an encoded id and a named anchor', () => {
    host.innerHTML = '<h2 id="a b">x</h2><a name="named"></a><p id="plain"></p>';
    expect(findFragmentTarget(document, 'plain')?.id).toBe('plain');
    expect(findFragmentTarget(document, 'a%20b')?.id).toBe('a b');
    expect(findFragmentTarget(document, 'named')?.tagName).toBe('A');
    expect(findFragmentTarget(document, 'missing')).toBeNull();
    expect(findFragmentTarget(document, '')).toBeNull();
  });

  it('scrolls at once when the target exists', () => {
    host.innerHTML = '<h2 id="now">x</h2>';
    const el = host.firstElementChild as HTMLElement;
    const spy = vi.spyOn(el, 'scrollIntoView').mockImplementation(() => undefined);
    const cancel = scrollToFragmentWhenReady(window, 'now');
    expect(spy).toHaveBeenCalledTimes(1);
    cancel();
  });

  it('waits for a target that renders late', async () => {
    let cancel: () => void = () => undefined;
    // end the settle phase as soon as the first scroll lands: that scroll is what matters.
    // A fixed 300 ms cancel raced the observer's animation frame on a loaded CI runner.
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => queueMicrotask(() => cancel()));
    // A busy CI page may hold animation frames back for seconds (main went red on this, 2026-12-03):
    // the frame only batches observer callbacks, so a macrotask stands in for it here.
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(
      (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 0) as unknown as number,
    );
    const settled = new Promise<boolean>((res) => {
      cancel = scrollToFragmentWhenReady(window, 'late', (found) => res(found));
      setTimeout(() => {
        host.innerHTML = '<section id="late">later</section>';
      }, 30);
      setTimeout(() => cancel(), 3000);
    });
    // the cancel ends the settle phase early: a cancel is not "found"
    expect(await settled).toBe(false);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('gives up silently when the reader scrolls first', () => {
    const settle = vi.fn();
    scrollToFragmentWhenReady(window, 'never', settle);
    window.dispatchEvent(new Event('wheel'));
    expect(settle).toHaveBeenCalledWith(true);
  });

  it('reports "not found" and stops listening when cancelled by a new navigation', () => {
    const settle = vi.fn();
    const cancel = scrollToFragmentWhenReady(window, 'never', settle);
    cancel();
    expect(settle).toHaveBeenCalledExactlyOnceWith(false);
    window.dispatchEvent(new Event('wheel'));
    cancel();
    expect(settle).toHaveBeenCalledTimes(1);
  });

  describe('fragmentDrift', () => {
    afterEach(() => document.documentElement.style.removeProperty('scroll-padding-top'));

    it('is the distance of the element top from the scroll padding', () => {
      document.documentElement.style.scrollPaddingTop = '60px';
      host.innerHTML = '<h2 id="d">x</h2>';
      const el = host.firstElementChild as HTMLElement;
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect);
      expect(fragmentDrift(el, window)).toBe(40);
    });

    it('treats a missing scroll padding as 0 and keeps a negative drift', () => {
      host.innerHTML = '<h2 id="d">x</h2>';
      const el = host.firstElementChild as HTMLElement;
      const rect = vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: -12 } as DOMRect);
      expect(fragmentDrift(el, window)).toBe(-12);
      rect.mockReturnValue({ top: 0 } as DOMRect);
      expect(fragmentDrift(el, window)).toBe(0);
    });

    it('ignores an unparsable scroll padding', () => {
      document.documentElement.style.scrollPaddingTop = 'auto';
      host.innerHTML = '<h2 id="d">x</h2>';
      const el = host.firstElementChild as HTMLElement;
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top: 8 } as DOMRect);
      expect(fragmentDrift(el, window)).toBe(8);
    });
  });
});
