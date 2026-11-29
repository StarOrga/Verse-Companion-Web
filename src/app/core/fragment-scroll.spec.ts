import { findFragmentTarget, scrollToFragmentWhenReady } from './fragment-scroll';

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
    const spy = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const settled = new Promise<boolean>((res) => {
      const cancel = scrollToFragmentWhenReady(window, 'late', (found) => {
        res(found);
        cancel();
      });
      setTimeout(() => {
        host.innerHTML = '<section id="late">later</section>';
      }, 30);
      // end the settle phase early: the first scroll is what matters
      setTimeout(() => cancel(), 300);
    });
    expect(await settled).toBe(true);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('gives up silently when the reader scrolls first', () => {
    const settle = vi.fn();
    scrollToFragmentWhenReady(window, 'never', settle);
    window.dispatchEvent(new Event('wheel'));
    expect(settle).toHaveBeenCalledWith(true);
  });
});
