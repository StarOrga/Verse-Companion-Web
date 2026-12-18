import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useViewport } from '../testing/viewport';

/**
 * Phone, beta shell: the route line is fixed at the top, so styles.scss keeps its strip free on
 * <main id="sc-main">. The page's first line starts below the measured route line plus the frame's
 * own gap, never under it (feedback #489: the Feedback-Board h1 ran under the route line).
 * The global stylesheet is loaded in the test page.
 */
describe('phone route line offset (#sc-main)', () => {
  useViewport(384, 800);

  const root = document.documentElement;
  let main: HTMLElement;
  let wrap: HTMLElement;
  const padTop = (): number => parseFloat(getComputedStyle(main).paddingTop);

  beforeEach(() => {
    root.setAttribute('data-sc-bar', 'app');
    wrap = document.createElement('div');
    wrap.setAttribute('data-layout', 'content');
    main = document.createElement('main');
    main.id = 'sc-main';
    main.className = 'sc-frame';
    wrap.appendChild(main);
    document.body.appendChild(wrap);
  });
  afterEach(() => {
    wrap.remove();
    root.removeAttribute('data-sc-bar');
    root.style.removeProperty('--sc-route-h');
  });

  const gapHead = (): number => parseFloat(getComputedStyle(main).getPropertyValue('--sc-gap-head'));

  it('starts below a route line taller than 48px, plus the frame gap', () => {
    root.style.setProperty('--sc-route-h', '72px');
    expect(gapHead()).toBeGreaterThan(0);
    expect(padTop()).toBe(72 + gapHead());
  });

  it('keeps the account row free before the route line is measured', () => {
    expect(padTop()).toBe(52 + gapHead());
  });

  it('leaves a staged bar (hero) to the page', () => {
    root.setAttribute('data-sc-bar', 'stage');
    root.style.setProperty('--sc-route-h', '72px');
    expect(padTop()).toBe(gapHead());
  });
});
