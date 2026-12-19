import { SCROLL_QUIET_MS, resetScrollActivity, scrollingNow, watchScrollActivity } from './scroll-activity';

describe('scrollingNow', () => {
  beforeEach(() => {
    watchScrollActivity();
    resetScrollActivity();
  });

  it('is false before any scroll', () => {
    expect(scrollingNow()).toBe(false);
  });

  it('is true right after a scroll or wheel event and false once the quiet time has passed', () => {
    window.dispatchEvent(new Event('scroll'));
    const t = performance.now();
    expect(scrollingNow(t)).toBe(true);
    expect(scrollingNow(t + SCROLL_QUIET_MS + 1)).toBe(false);
    resetScrollActivity();
    window.dispatchEvent(new WheelEvent('wheel'));
    expect(scrollingNow()).toBe(true);
  });
});
