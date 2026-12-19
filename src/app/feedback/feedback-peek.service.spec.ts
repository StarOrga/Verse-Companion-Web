import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { FeedbackPeekService, PEEK_DELAY_MS } from './feedback-peek.service';
import { FeedbackSpotService } from './feedback-spot.service';

describe('FeedbackPeekService (hold Shift to dissolve the panel)', () => {
  let peek: FeedbackPeekService;
  let spots: FeedbackSpotService;
  let detachListeners: () => void;
  let detachComposer: (() => void) | null;
  let panel: HTMLElement;

  const key = (type: 'keydown' | 'keyup', k: string, init: KeyboardEventInit = {}) =>
    document.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, ...init }));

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

  it('dissolves only after the bare Shift was held a short moment', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS - 10);
    expect(peek.peeking()).toBe(false);
    tick(10);
    expect(peek.peeking()).toBe(true);
  }));

  it('a key repeat does not restart the wait', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS - 50);
    key('keydown', 'Shift', { shiftKey: true, repeat: true });
    tick(50);
    expect(peek.peeking()).toBe(true);
  }));

  it('holding Ctrl does nothing: Ctrl+click is not the capture gesture (#482)', fakeAsync(() => {
    key('keydown', 'Control', { ctrlKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Control');
  }));

  it('is cancelled by any other key (Shift+Tab)', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(60);
    key('keydown', 'Tab', { shiftKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores when another key arrives while dissolved (a capital letter)', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keydown', 'A', { shiftKey: true });
    expect(peek.peeking()).toBe(false);
  }));

  it('Ctrl pressed on top of a held Shift restores and stays restored until a fresh Shift', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keydown', 'Control', { ctrlKey: true, shiftKey: true });
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Control', { shiftKey: true });
    tick(PEEK_DELAY_MS * 3);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Shift');
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
  }));

  it('does not fire for AltGr (Ctrl+Alt while typing @ or the euro sign)', fakeAsync(() => {
    key('keydown', 'Control', { ctrlKey: true, altKey: true });
    key('keydown', 'AltGraph', { ctrlKey: true, altKey: true });
    key('keydown', '@', { ctrlKey: true, altKey: true });
    key('keyup', 'AltGraph', { ctrlKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('holding Alt does nothing: Alt+click is no longer the capture gesture (#496)', fakeAsync(() => {
    key('keydown', 'Alt', { altKey: true });
    tick(PEEK_DELAY_MS * 2);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Alt');
  }));

  it('a held Shift does not dissolve before the delay that typing a capital letter takes', () => {
    // Shift is a typing key: a capital letter holds it for a moment before the letter arrives.
    expect(PEEK_DELAY_MS).toBeGreaterThanOrEqual(300);
  });

  it('a Ctrl-reported Alt press (AltGr on Windows) does not arm', fakeAsync(() => {
    key('keydown', 'Alt', { ctrlKey: true, altKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores on key release', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    key('keyup', 'Shift');
    expect(peek.peeking()).toBe(false);
  }));

  it('a release before the delay cancels the pending dissolve', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(50);
    key('keyup', 'Shift');
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores on the click and on window blur (Alt+Tab)', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Shift');

    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    window.dispatchEvent(new Event('blur'));
    expect(peek.peeking()).toBe(false);
  }));

  it('a hidden tab restores', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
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
    key('keydown', 'Shift', { shiftKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
    key('keyup', 'Shift');

    detachComposer = spots.attachTarget({ insertReferenceLine: () => undefined });
    spots.setPanel('admin', null, 'admin-new');
    key('keydown', 'Shift', { shiftKey: true });
    tick(500);
    expect(peek.peeking()).toBe(false);
  }));

  it('restores when the composer closes while dissolved', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    detachComposer?.();
    detachComposer = null;
    expect(peek.peeking()).toBe(false);
  }));

  it('does not dissolve again from key repeats after the pick', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(PEEK_DELAY_MS);
    expect(peek.peeking()).toBe(true);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
    expect(peek.peeking()).toBe(false);
    key('keydown', 'Shift', { shiftKey: true, repeat: true });
    key('keydown', 'Shift', { shiftKey: true, repeat: true });
    tick(PEEK_DELAY_MS * 3);
    expect(peek.peeking()).toBe(false);
  }));

  it('repeats during the wait change nothing; a fresh press after keyup dissolves again', fakeAsync(() => {
    key('keydown', 'Shift', { shiftKey: true });
    tick(60);
    key('keydown', 'Shift', { shiftKey: true, repeat: true });
    tick(PEEK_DELAY_MS - 60);
    expect(peek.peeking()).toBe(true);
    key('keydown', 'Shift', { shiftKey: true, repeat: true });
    expect(peek.peeking()).toBe(true);
    key('keyup', 'Shift');
    expect(peek.peeking()).toBe(false);
    key('keydown', 'Shift', { shiftKey: true });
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
      key('keydown', 'Shift', { shiftKey: true });
      tick(500);
      expect(peek.peeking()).toBe(false);
      key('keyup', 'Shift');
    }));

    it('dissolves with the pointer outside the panel', fakeAsync(() => {
      moveTo(20, 20);
      key('keydown', 'Shift', { shiftKey: true });
      tick(PEEK_DELAY_MS);
      expect(peek.peeking()).toBe(true);
      key('keyup', 'Shift');
    }));

    it('a pointer moving onto the panel during the wait cancels the dissolve', fakeAsync(() => {
      moveTo(20, 20);
      key('keydown', 'Shift', { shiftKey: true });
      tick(50);
      moveTo(150, 150);
      tick(500);
      expect(peek.peeking()).toBe(false);
      key('keyup', 'Shift');
    }));

    it('keyboard only (no pointer yet): focus inside the panel keeps it, focus outside does not', fakeAsync(() => {
      const field = document.createElement('textarea');
      panel.appendChild(field);
      field.focus();
      key('keydown', 'Shift', { shiftKey: true });
      tick(500);
      expect(peek.peeking()).toBe(false);
      key('keyup', 'Shift');

      field.blur();
      key('keydown', 'Shift', { shiftKey: true });
      tick(PEEK_DELAY_MS);
      expect(peek.peeking()).toBe(true);
      key('keyup', 'Shift');
    }));

    it('with a pointer outside, the pointer decides even while typing in the panel', fakeAsync(() => {
      const field = document.createElement('textarea');
      panel.appendChild(field);
      field.focus();
      moveTo(20, 20);
      key('keydown', 'Shift', { shiftKey: true });
      tick(PEEK_DELAY_MS);
      expect(peek.peeking()).toBe(true);
      key('keyup', 'Shift');
    }));
  });
});
