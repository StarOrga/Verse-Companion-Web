import { CAPTURE_HIDE_ATTR, inputSlicer, isHidden, isPictureSource, offscreenTest, shiftFixed, standardProperties } from './page-screenshot.service';

/**
 * The rules that decide whether a page screenshot is usable at all (admin
 * feedback 312a4acc, a00bd850):
 *
 * - the feedback launcher and its panel must NOT be in the picture — the shot
 *   exists to show the page, and the panel is only on screen because the user
 *   is filing a report about it;
 * - a `<picture>`'s `<source>` children must not reach the clone: they outrank
 *   the inlined `<img>` and point at a remote url the isolated SVG image
 *   context cannot load, so every tile of the Starscape wall came out as a
 *   broken-image glyph (admin feedback a00bd850);
 * - `position: fixed` chrome must land where it is on screen. The capture root
 *   is translated by the scroll offset, and a fixed element's containing block
 *   in the clone is that translated root — so without the correction the header
 *   renders `scrollY` pixels too high, which on a scrolled page means "not in
 *   the picture at all".
 */
describe('page screenshot helpers', () => {
  describe('isHidden', () => {
    it('drops a subtree marked as capture-hidden', () => {
      const el = document.createElement('div');
      el.setAttribute(CAPTURE_HIDE_ATTR, '');
      expect(isHidden(el)).toBe(true);
    });

    it('drops the CDK overlay container, where the panel portals its lightboxes', () => {
      const el = document.createElement('div');
      el.className = 'cdk-overlay-container';
      expect(isHidden(el)).toBe(true);
    });

    it('keeps ordinary page content', () => {
      const el = document.createElement('section');
      el.className = 'sc-card';
      expect(isHidden(el)).toBe(false);
    });

    it('keeps text nodes — they are not elements and carry no marker', () => {
      expect(isHidden(document.createTextNode('hello'))).toBe(false);
    });
  });

  describe('isPictureSource', () => {
    const source = (media: string | null, parent: string): Node => {
      const el = document.createElement(parent);
      const src = document.createElement('source');
      if (media !== null) src.media = media;
      src.srcset = 'https://media.robertsspaceindustries.com/abc/post.jpg';
      el.appendChild(src);
      return src;
    };

    it('drops a phone-only <picture> source, which would otherwise blank the image', () => {
      expect(isPictureSource(source('(max-width: 480px)', 'picture'))).toBe(true);
    });

    it('drops a <picture> source regardless of its media query — the clone renders in a narrow viewport', () => {
      expect(isPictureSource(source(null, 'picture'))).toBe(true);
    });

    it('keeps the <img> inside the picture — it carries the inlined data url', () => {
      const pic = document.createElement('picture');
      const img = document.createElement('img');
      pic.appendChild(img);
      expect(isPictureSource(img)).toBe(false);
    });

    it('leaves a <source> that is not a picture source alone', () => {
      expect(isPictureSource(source(null, 'video'))).toBe(false);
    });

    it('ignores non-element nodes', () => {
      expect(isPictureSource(document.createTextNode('x'))).toBe(false);
    });
  });

  describe('shiftFixed', () => {
    it('adds the scroll offset back onto a fixed element', () => {
      const el = document.createElement('header');
      el.style.position = 'fixed';
      el.style.top = '0px';
      el.style.left = '0px';
      shiftFixed(el, 12, 400);
      expect(el.style.top).toBe('400px');
      expect(el.style.left).toBe('12px');
    });

    it('releases bottom/right so the corrected box is not over-constrained', () => {
      const el = document.createElement('div');
      el.style.position = 'fixed';
      el.style.top = '600px';
      el.style.left = '300px';
      el.style.bottom = '24px';
      el.style.right = '24px';
      shiftFixed(el, 0, 100);
      expect(el.style.bottom).toBe('auto');
      expect(el.style.right).toBe('auto');
      expect(el.style.top).toBe('700px');
    });

    it('leaves an `auto` edge alone instead of writing NaN into it', () => {
      const el = document.createElement('div');
      el.style.position = 'fixed';
      el.style.top = 'auto';
      shiftFixed(el, 0, 300);
      expect(el.style.top).toBe('auto');
    });

    it('does not touch anything that is not fixed', () => {
      const el = document.createElement('div');
      el.style.position = 'absolute';
      el.style.top = '10px';
      shiftFixed(el, 0, 300);
      expect(el.style.top).toBe('10px');
    });

    it('ignores non-element nodes', () => {
      expect(() => shiftFixed(document.createTextNode('x'), 0, 10)).not.toThrow();
    });
  });
});

/** #463: the clone loop hands the thread back between slices, so typing never freezes. */
describe('inputSlicer', () => {
  it('stays synchronous inside a slice and yields once the slice is used up', async () => {
    let t = 0;
    const slice = inputSlicer(8, () => t);
    expect(slice()).toBeUndefined();
    t = 9;
    const pending = slice();
    expect(pending).toBeInstanceOf(Promise);
    await pending;
    t = 12;
    expect(slice()).toBeUndefined();
  });
});

describe('standardProperties (#488)', () => {
  it('lists the standard properties and leaves the custom properties out', () => {
    document.documentElement.style.setProperty('--cx-test-token', '4px');
    const names = standardProperties(window);
    document.documentElement.style.removeProperty('--cx-test-token');
    expect(names).toContain('color');
    expect(names).toContain('height');
    expect(names.some((n) => n.startsWith('--'))).toBe(false);
  });
});

describe('offscreenTest (#488)', () => {
  const box = (top: number, style = ''): HTMLElement => {
    const el = document.createElement('div');
    el.style.cssText = `position: absolute; left: 0; top: ${top}px; width: 100px; height: 50px; ${style}`;
    document.body.appendChild(el);
    return el;
  };

  it('marks an element wholly outside the window, keeps one inside or crossing its edge', () => {
    const inside = box(10);
    const below = box(5000);
    const edge = box(780);
    const test = offscreenTest(document, 1280, 800);
    expect(test(inside)).toBe(false);
    expect(test(below)).toBe(true);
    expect(test(edge)).toBe(false);
    [inside, below, edge].forEach((e) => e.remove());
  });

  it('keeps the ancestor of a fixed element, a box-less element and the body', () => {
    const below = box(5000);
    const fixed = document.createElement('div');
    fixed.style.cssText = 'position: fixed; top: 0; left: 0; width: 10px; height: 10px;';
    below.appendChild(fixed);
    const contents = document.createElement('div');
    contents.style.display = 'contents';
    document.body.appendChild(contents);
    const test = offscreenTest(document, 1280, 800);
    expect(test(below)).toBe(false);
    expect(test(contents)).toBe(false);
    expect(test(document.body)).toBe(false);
    expect(test(null)).toBe(false);
    below.remove();
    contents.remove();
  });
});

