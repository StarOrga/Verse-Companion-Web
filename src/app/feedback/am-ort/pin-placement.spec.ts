import {
  besideOthers,
  PIN_EDGE,
  dockBubbleX,
  locateSpot,
  naturalHeight,
  pinPoint,
  pinSize,
  pinViewport,
  placeBubble,
  placePin,
  selectorFor,
  spotOf,
} from './pin-placement';

describe('pin placement', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement('main');
    host.innerHTML = `
      <section><h2>Holotisch</h2></section>
      <section data-feedback-name="Loadout">
        <div class="row"><span>S5</span></div>
        <div class="row"><span id="target">S4</span></div>
      </section>
      <section><ul><li>a</li><li><button>b</button></li></ul></section>`;
    document.body.appendChild(host);
  });

  afterEach(() => host.remove());

  it('finds an element again by its selector', () => {
    const btn = host.querySelector('button')!;
    const sel = selectorFor(btn);
    expect(document.querySelector(sel)).toBe(btn);
  });

  it('prefers what the page names itself', () => {
    const span = host.querySelector('[data-feedback-name] .row:nth-of-type(1) span')!;
    expect(selectorFor(span).startsWith('[data-feedback-name="Loadout"]')).toBe(true);
    expect(selectorFor(host.querySelector('#target')!)).toBe('#target');
  });

  it('anchors a pin while its element is on the page', () => {
    const spot = spotOf(host.querySelector('button')!, 'b', window);
    const where = placePin(spot, document);
    expect(where.kind).toBe('anchored');
  });

  it('falls back to the page top when the spot is gone (A9)', () => {
    const btn = host.querySelector('button')!;
    const spot = spotOf(btn, 'b', window);
    btn.remove();
    expect(placePin(spot, document)).toEqual({ kind: 'top', reason: 'gone' });
  });

  it('treats hidden elements, broken selectors and missing spots as not placeable', () => {
    const btn = host.querySelector('button')!;
    const spot = spotOf(btn, 'b', window);
    btn.style.display = 'none';
    expect(locateSpot(spot, document)).toBeNull();
    expect(placePin({ ...spot, selector: 'div[[' }, document)).toEqual({ kind: 'top', reason: 'gone' });
    expect(placePin(null, document)).toEqual({ kind: 'top', reason: 'none' });
  });

  it('keeps an anchored pin on screen', () => {
    expect(pinPoint({ x: 1270, y: -40, w: 20, h: 60 }, { w: 1280, h: 800 })).toEqual({ x: 1246, y: 6, visible: true });
    expect(pinPoint({ x: 10, y: 900, w: 20, h: 20 }, { w: 1280, h: 800 }).visible).toBe(false);
  });

  // Admin feedback #468: a pin on the header's avatar slid under the page scrollbar and lost its edge.
  it('keeps the whole pin, ring included, inside the visible area at every edge', () => {
    const vp = { w: 1268, h: 790 };
    for (const draft of [false, true]) {
      const size = pinSize(draft);
      for (const rect of [
        { x: 1230, y: 10, w: 36, h: 36 }, // top-right corner (the avatar)
        { x: -20, y: -20, w: 30, h: 30 }, // top-left, partly off screen
        { x: 1250, y: 770, w: 18, h: 18 }, // bottom-right
      ]) {
        const p = pinPoint(rect, vp, size);
        expect(p.x).toBeGreaterThanOrEqual(PIN_EDGE);
        expect(p.y).toBeGreaterThanOrEqual(PIN_EDGE);
        expect(p.x + size.w).toBeLessThanOrEqual(vp.w - PIN_EDGE);
        expect(p.y + size.h).toBeLessThanOrEqual(vp.h - PIN_EDGE);
      }
    }
  });

  it('measures the viewport without the page scrollbar', () => {
    const vp = pinViewport(document);
    expect(vp.w).toBe(document.documentElement.clientWidth);
    expect(vp.w).toBeLessThanOrEqual(window.innerWidth);
    expect(vp.h).toBeLessThanOrEqual(window.innerHeight);
  });

  it('sizes a draft pin as its speech bubble, a numbered pin as 28px', () => {
    expect(pinSize(true)).toEqual({ w: 34, h: 30 });
    expect(pinSize(false)).toEqual({ w: 28, h: 28 });
    expect(pinSize(false, true)).toEqual({ w: 36, h: 36 });
  });
});

describe('bubble placement (A1: edge flip, never clipped)', () => {
  const vp = { w: 1280, h: 800 };
  const size = { w: 392, h: 300 };

  it('opens below the anchor when there is room', () => {
    const p = placeBubble({ x: 600, y: 100, w: 80, h: 20 }, size, vp);
    expect(p.side).toBe('below');
    expect(p.top).toBe(134);
    expect(p.left).toBe(444);
  });

  it('flips above near the bottom edge', () => {
    const p = placeBubble({ x: 600, y: 700, w: 80, h: 20 }, size, vp);
    expect(p.side).toBe('above');
    expect(p.top + Math.min(size.h, p.maxHeight)).toBeLessThanOrEqual(700 - 14);
  });

  it('clamps into the viewport at the side edges and keeps the tail on the anchor', () => {
    const p = placeBubble({ x: 1260, y: 100, w: 20, h: 20 }, size, vp);
    expect(p.left + size.w).toBeLessThanOrEqual(vp.w - 8);
    expect(p.tailX).toBeGreaterThan(size.w / 2);
  });

  it('caps the height so a tall bubble scrolls instead of being cut off', () => {
    const p = placeBubble({ x: 600, y: 380, w: 80, h: 20 }, { w: 392, h: 2000 }, vp);
    expect(p.maxHeight).toBeLessThan(800);
    expect(p.top).toBeGreaterThanOrEqual(8);
  });

  it('never gets wider than a phone', () => {
    const p = placeBubble({ x: 100, y: 100, w: 20, h: 20 }, size, { w: 360, h: 700 });
    expect(p.left).toBe(8);
  });

  it('lays the bubble over an anchor that fills the view instead of squeezing it to a slit (#463)', () => {
    const p = placeBubble({ x: 300, y: 40, w: 700, h: 740 }, size, vp);
    expect(p.side).toBe('over');
    expect(p.maxHeight).toBeGreaterThanOrEqual(size.h);
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + size.h).toBeLessThanOrEqual(vp.h - 8);
  });

  it('keeps a bubble above the usable bottom edge the caller passes (the dock)', () => {
    const p = placeBubble({ x: 600, y: 300, w: 80, h: 20 }, size, { w: 1280, h: 700 });
    expect(p.top + Math.min(size.h, p.maxHeight)).toBeLessThanOrEqual(700 - 8);
  });
});

describe('bubble height (#466: no scrollbar for a few pixels)', () => {
  it('counts the border, so a bubble that fits gets a cap it fits under', () => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;box-sizing:border-box;width:200px;border:1px solid red;padding:12px;overflow:auto';
    el.innerHTML = '<div style="height:300px"></div>';
    document.body.appendChild(el);
    try {
      const h = naturalHeight(el);
      expect(h).toBe(326);
      el.style.maxHeight = `${h}px`;
      expect(el.scrollHeight).toBeLessThanOrEqual(el.clientHeight);
      // Read through an active cap too: still the full need, not the capped box.
      el.style.maxHeight = '100px';
      expect(naturalHeight(el)).toBe(326);
    } finally {
      el.remove();
    }
  });

  it('a placement below with exactly the needed room does not cap the bubble', () => {
    const vp = { w: 1280, h: 800 };
    const anchor = { x: 600, y: 100, w: 80, h: 20 };
    const need = vp.h - (anchor.y + anchor.h) - 14 - 8;
    const p = placeBubble(anchor, { w: 392, h: need }, vp);
    expect(p.side).toBe('below');
    expect(p.maxHeight).toBeGreaterThanOrEqual(need);
  });
});

describe('dock bubble (#463: „Melden“ rises out of its button)', () => {
  it('starts just left of the button and points its tail at the button centre', () => {
    const x = dockBubbleX({ x: 700, y: 740, w: 100, h: 36 }, 392, 1280);
    expect(x.left).toBe(688);
    expect(x.tailX).toBe(62);
  });

  it('is clamped into the viewport near the right edge, tail still on the button', () => {
    const x = dockBubbleX({ x: 1100, y: 740, w: 100, h: 36 }, 392, 1280);
    expect(x.left + 392).toBeLessThanOrEqual(1280 - 8);
    expect(x.left + x.tailX).toBe(1150);
  });
});

describe('besideOthers', () => {
  const size = { w: 36, h: 36 };

  it('leaves a free place alone and moves a taken one to the left', () => {
    expect(besideOthers({ x: 500, y: 40 }, size, [{ x: 100, y: 40 }])).toEqual({ x: 500, y: 40 });
    expect(besideOthers({ x: 500, y: 40 }, size, [{ x: 500, y: 40 }, { x: 458, y: 40 }])).toEqual({ x: 416, y: 40 });
  });

  it('starts a new line at the left edge', () => {
    expect(besideOthers({ x: 30, y: 40 }, size, [{ x: 30, y: 40 }])).toEqual({ x: 30, y: 82 });
  });
});
