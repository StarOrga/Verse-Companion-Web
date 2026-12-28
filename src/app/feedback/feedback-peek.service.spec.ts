import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FeedbackPeekService, PEEK_DELAY_MS } from './feedback-peek.service';
import { FeedbackSpotService } from './feedback-spot.service';

describe('FeedbackPeekService (hold Ctrl+Alt to dissolve the panel)', () => {
  let peek: FeedbackPeekService;
  let spots: FeedbackSpotService;
  let detachListeners: () => void;
  let detachComposer: (() => void) | null;
  let panel: HTMLElement;

  const key = (type: 'keydown' | 'keyup', k: string, init: KeyboardEventInit = {}) =>
    document.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, ...init }));
  const BOTH = { ctrlKey: true, altKey: true };
  const hold = () => {
    key('keydown', 'Control', { ctrlKey: true });
    key('keydown', 'Alt', BOTH);
  };
  const repeat = () => key('keydown', 'Alt', { ...BOTH, repeat: true });
  const release = () => {
    key('keyup', 'Alt', { ctrlKey: true });
    key('keyup', 'Control');
  };

  beforeEach(() => {
    TestBed.configureTestingModule({});
    peek = TestBed.inject(FeedbackPeekService);
    spots = TestBed.inject(FeedbackSpotService);
    panel = document.createElement('div');
    spots.setPanel('admin', panel, 'admin-new');
    detachComposer = spots.attachTarget({ insertReferenceLine: () => undefined });
    detachListeners = peek.listen();
  });

  afterEach(() => {
    detachListeners();
    detachComposer?.();
    spots.setPanel('admin', null, 'admin-new');
  });

  it('dissolves only after Ctrl+Alt was held a short moment', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS - 10);
    expect(peek.peeking()).toBe(false);
    tick(10);
    expect(peek.peeking()).toBe(true);
  }));

  it('a key repeat does not restart the wait', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS - 50);
    repeat();
    tick(50);
    expect(peek.peeking()).toBe(true);
  }));

  it('holding only Ctrl does nothing: Ctrl+click is not the capture gesture (#482)', fakeAsync(() => {
    key('keydown', 'Control', { ctrlKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Control');
  }));

  it('is cancelled by any other key (Tab)', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS / 2);
    key('keydown', 'Tab');
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores when another key arrives while dissolved (a letter)', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keydown', 'a');
    expect(peek.peeking()).toBe(false);
  }));

  it('Alt first, then Ctrl dissolves too, and so does ⌘+⌥ on a Mac', fakeAsync(() => {
    key('keydown', 'Alt', { altKey: true });
    key('keydown', 'Control', BOTH);
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    release();
    key('keydown', 'Meta', { metaKey: true });
    key('keydown', 'Alt', { metaKey: true, altKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keyup', 'Alt', { metaKey: true });
    expect(peek.peeking()).toBe(false);
  }));

  it('Shift pressed on top of a held Ctrl+Alt restores and stays restored until a fresh press', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keydown', 'Shift', { ...BOTH, shiftKey: true });
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Shift', BOTH);
    tick(PEEK_DELAY_MS * 3);
    expect(peek.peeking()).toBe(false);
    release();
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
  }));

  it('does not fire for AltGr, however long it is held (typing @ or the euro sign)', fakeAsync(() => {
    // Windows sends a Control of its own before AltGraph, and repeats both.
    key('keydown', 'Control', { ctrlKey: true });
    key('keydown', 'AltGraph', BOTH);
    key('keydown', 'Control', { ...BOTH, repeat: true });
    key('keydown', 'AltGraph', { ...BOTH, repeat: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
    key('keydown', '@', BOTH);
    key('keyup', 'AltGraph', { ctrlKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('holding only Alt does nothing: Alt+click is no longer the capture gesture (#496)', fakeAsync(() => {
    key('keydown', 'Alt', { altKey: true });
    tick(PEEK_DELAY_MS * 2);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Alt');
  }));

  it('holding Shift does nothing: Shift+click is the browser\'s again (#540)', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(1000);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Shift');
  }));

  it('restores as soon as one of the two keys is released', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keyup', 'Control', { altKey: true });
    expect(peek.peeking()).toBe(false);
  }));

  it('a release before the delay cancels the pending dissolve', fakeAsync(() => {
    hold();
    tick(50);
    release();
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores on the click and on window blur (Alt+Tab)', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(peek.peeking()).toBe(false);
    release();

    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(peek.peeking()).toBe(false);
  }));

  it('a hidden tab restores', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(peek.peeking()).toBe(false);
    vis.mockRestore();
  }));

  it('stays out of it without an open composer or an open admin panel', fakeAsync(() => {
    detachComposer?.();
    detachComposer = null;
    hold();
    tick(500);
    expect(peek.peeking()).toBe(false);
    release();

    detachComposer = spots.attachTarget({ insertReferenceLine: () => undefined });
    spots.setPanel('admin', null, 'admin-new');
    hold();
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores when the composer closes while dissolved', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    detachComposer?.();
    detachComposer = null;
    expect(peek.peeking()).toBe(false);
  }));

  it('does not dissolve again from key repeats after the pick', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(peek.peeking()).toBe(false);
    repeat();
    repeat();
    tick(PEEK_DELAY_MS * 3);
    expect(peek.peeking()).toBe(false);
  }));

  it('repeats during the wait change nothing; a fresh press after keyup dissolves again', fakeAsync(() => {
    hold();
    tick(PEEK_DELAY_MS / 2);
    repeat();
    tick(PEEK_DELAY_MS / 2);
    expect(peek.peeking()).toBe(true);
    repeat();
    expect(peek.peeking()).toBe(true);
    release();
    expect(peek.peeking()).toBe(false);
    hold();
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
  }));

  describe('only from outside the launcher (admin feedback #327)', () => {
    beforeEach(() => {
      panel.style.cssText = 'position:fixed;left:100px;top:100px;width:200px;height:200px;';
      document.body.appendChild(panel);
    });

    afterEach(() => panel.remove());

    const moveTo = (x: number, y: number) =>
      document.dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }));

    it('does nothing while the pointer is over the panel', fakeAsync(() => {
      moveTo(150, 150);
      hold();
      tick(500);
      expect(peek.peeking()).toBe(false);
      release();
    }));

    it('dissolves with the pointer outside the panel', fakeAsync(() => {
      moveTo(20, 20);
      hold();
      tick(PEEK_DELAY_MS);
      expect(peek.peeking()).toBe(true);
      release();
    }));

    it('a pointer moving onto the panel during the wait cancels the dissolve', fakeAsync(() => {
      moveTo(20, 20);
      hold();
      tick(50);
      moveTo(150, 150);
      tick(500);
      expect(peek.peeking()).toBe(false);
      release();
    }));

    it('keyboard only (no pointer yet): focus inside the panel keeps it, focus outside does not', fakeAsync(() => {
      const field = document.createElement('textarea');
      panel.appendChild(field);
      field.focus();
      hold();
      tick(500);
      expect(peek.peeking()).toBe(false);
      release();

      field.blur();
      hold();
      tick(PEEK_DELAY_MS);
      expect(peek.peeking()).toBe(true);
      release();
    }));

    it('with a pointer outside, the pointer decides even while typing in the panel', fakeAsync(() => {
      const field = document.createElement('textarea');
      panel.appendChild(field);
      field.focus();
      moveTo(20, 20);
      hold();
      tick(PEEK_DELAY_MS);
      expect(peek.peeking()).toBe(true);
      release();
    }));
  });
});
