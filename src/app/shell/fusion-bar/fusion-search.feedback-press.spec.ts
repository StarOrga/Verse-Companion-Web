import { FEEDBACK_KEY, trackFeedbackKey } from '../../core/feedback-press.util';
import { fakeEngine, fxGroup, fxHit, setupFusionSearch } from './fusion-search.testing';

/**
 * Admin feedback #479: the admin opens the search, types, F2+clicks the panel to mark it
 * for feedback and then clicks into the "Feedback am Ort" dock ("Neues Thema", the
 * composer). None of these presses is a "click outside": the search and its query stay.
 */
describe('FusionSearchComponent: feedback presses keep the panel open (#479)', () => {
  const ships = fxGroup('ship', [fxHit('ship', 'AEGS_Reclaimer', 'Aegis Reclaimer')], 1);
  let dock: HTMLElement | null = null;
  let stop: () => void;

  beforeEach(() => {
    stop = trackFeedbackKey();
  });
  afterEach(() => {
    stop();
    dock?.remove();
    dock = null;
    (document.activeElement as HTMLElement | null)?.blur?.();
  });

  function press(target: Element, init: PointerEventInit = {}): void {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, ...init }));
  }

  function holdKey(on: Element): void {
    on.dispatchEvent(new KeyboardEvent('keydown', { key: FEEDBACK_KEY, bubbles: true, cancelable: true }));
  }

  function openWithQuery() {
    const s = setupFusionSearch(fakeEngine({ groups: [ships] }));
    s.type('aegis');
    expect(s.cmp.open()).toBe(true);
    return s;
  }

  it('a press in the feedback dock (its button, its composer) leaves the search open with its query', () => {
    const s = openWithQuery();
    dock = document.createElement('sc-feedback-dock');
    dock.setAttribute('data-sc-capture-hide', '');
    dock.innerHTML = '<button type="button" class="new">Neues Thema</button><textarea></textarea>';
    document.body.appendChild(dock);
    press(dock.querySelector('.new')!);
    press(dock.querySelector('textarea')!);
    expect(s.cmp.open()).toBe(true);
    expect(s.field.value).toBe('aegis');
  });

  it('the capture gesture beside the panel (F2+click) leaves it open', () => {
    const s = openWithQuery();
    holdKey(s.field);
    press(document.body);
    expect(s.cmp.open()).toBe(true);
  });

  it('a Shift+press beside it is no capture gesture any more (#540) and closes it like any press', () => {
    const s = openWithQuery();
    press(document.body, { shiftKey: true });
    expect(s.cmp.open()).toBe(false);
  });

  it('a Ctrl+press beside it is no capture gesture (#482) and closes it like any press', () => {
    const s = openWithQuery();
    press(document.body, { ctrlKey: true });
    expect(s.cmp.open()).toBe(false);
  });

  it('an F2+click on the panel itself leaves it open', () => {
    const s = openWithQuery();
    holdKey(s.field);
    press(s.field);
    expect(s.cmp.open()).toBe(true);
  });

  it('a plain press beside it still closes it', () => {
    const s = openWithQuery();
    press(document.body);
    expect(s.cmp.open()).toBe(false);
  });
});
